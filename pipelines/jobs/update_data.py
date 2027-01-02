"""Compare verified upstream files, then optionally publish an immutable release."""

import json
import os
import time
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx

from pipelines.jobs.municipal_snapshot import Baseline, prepare, verify_snapshot
from pipelines.jobs.publish_release import active, publish
from pipelines.jobs.refresh import DOMAINS
from pipelines.jobs.release_monitor import encode, overdue
from pipelines.sources.kanagawa.registry import DYNAMICS, LEGACY_PATHS
from pipelines.validation.release import (
    DATASETS,
    check_id,
    require,
    source_registry,
    validate_dataset,
)


def changes(previous, candidate):
    def index(manifest, allowed):
        datasets = manifest["datasets"]
        require(sorted(d["path"] for d in datasets) == sorted(allowed), "Dataset list changed")
        return {d["path"]: d for d in datasets}

    paths = {d["path"] for d in previous["datasets"]}
    before = index(previous, LEGACY_PATHS if paths == LEGACY_PATHS else DATASETS)
    expected = set(DATASETS)
    if paths == LEGACY_PATHS and not any(d["path"] == DYNAMICS for d in candidate["datasets"]):
        expected = paths  # Finance refresh before the first dynamics publication.
    changed = []
    for path, new in index(candidate, expected).items():
        if path == DYNAMICS and path not in before:
            changed.append(path)
            continue
        old = before[path]
        start, end = old["period"].split("..")
        first, last = new["period"].split("..")
        # Both ISO dates and FYyyyy sort chronologically within their own series.
        require(
            first <= start and end <= last and new["row_count"] >= old["row_count"],
            f"Coverage shrank: {path}",
        )
        sources = {s["url"]: s["sha256"] for s in old["source_files"]}
        fresh = {s["url"]: s["sha256"] for s in new["source_files"]}
        removed = sources.keys() - fresh.keys()
        if path == DYNAMICS:
            # The publisher replaces monthly CSVs with an annual ZIP after December.
            removed = {u for u in removed if not (u.endswith(".csv") and u[:-6] + ".zip" in fresh)}
        require(sources and not removed, f"Source removed: {path}")
        # 原資料が同じでも、公開項目を追加した版は初回だけ更新する。
        if sources != fresh or old.get("schema_version") != new.get("schema_version"):
            changed.append(path)
    return changed


def endpoint():
    if os.environ.get("CHIKUNAI_PUBLIC_READ") == "1":
        return "https://kanagawa.chikunai.jp/yokohama"
    return "http://127.0.0.1:4392"


def public_manifest():
    response = httpx.get(endpoint() + "/api/v1/releases/current", timeout=30)
    response.raise_for_status()
    data = response.json()
    require(
        data["release"]["status"] == "active"
        and data["release"]["release_id"] == data["manifest"]["release_id"]
        and data["manifest"]["schema_version"] == "2.0",
        "Invalid public release",
    )
    return data["manifest"]


def verify_public(rid):
    # The current-release endpoint can serve a cached pointer for 60 seconds.
    for attempt in range(9):
        try:
            if public_manifest()["release_id"] == rid:
                return
        except httpx.HTTPError:
            if attempt == 8:
                raise
        if attempt < 8:
            time.sleep(15)
    raise RuntimeError(f"Published {rid} but public API has not confirmed it. Check before retry.")


def update(release, store=None, *, domain="all", alerts=None, bootstrap=False):
    rid, _, objects, _ = release
    candidate = json.loads(objects[f"releases/{rid}/manifest.json"])
    require(domain == "all" or domain in DOMAINS, "Invalid refresh scope")
    expected = sorted(p for p in DATASETS if domain == "all" or p.startswith(domain + "/"))
    require(sorted(d["path"] for d in candidate["datasets"]) == expected, "Invalid refresh scope")
    if store is None:
        previous = public_manifest()
        old = previous["release_id"]
    else:
        old = active(store, allow_empty=True)
        baseline = verify_snapshot(store, old) if old else Baseline(0, {}, {})
        previous = baseline.manifest
        require(not bootstrap or old is None, "Bootstrap requires empty publication history")
    if previous:
        check_id(old)
        require(
            previous["release_id"] == old and previous["is_fixture"] is False, "Invalid baseline"
        )
        if store is not None:
            require(candidate["generated_at"] > previous["generated_at"], "Stale candidate")
        # Compare the full logical view without rewriting or copying inherited JSON.
        supplied = {d["path"]: d for d in candidate["datasets"]}
        merged = {
            **candidate,
            "datasets": list(({d["path"]: d for d in previous["datasets"]} | supplied).values()),
        }
        diff = changes(previous, merged)
    else:
        require(domain == "all", "First publication requires all domains")
        merged = candidate
        diff = expected
    if alerts is not None:
        today = datetime.now(ZoneInfo("Asia/Tokyo")).date()
        alerts.extend(overdue(merged["datasets"], today))
    print(f"Active: {old}, candidate: {rid}, changed: {diff}", flush=True)
    if not diff:
        return "No source changes. Skipped publication."
    if store is None:
        return "Preview only. Changed: " + ", ".join(diff)
    changed = {path.split("/")[0] for path in diff}
    if previous:
        registry = source_registry()
        for entry in previous["datasets"]:
            if entry["domain"] not in changed:
                validate_dataset(
                    entry, baseline.files[entry["path"]], entry["release_id"], registry, raw=None
                )
    key = f"releases/{rid}/manifest.json"
    candidate["datasets"] = [d for d in candidate["datasets"] if d["path"].split("/")[0] in changed]
    objects = {**objects, key: encode(candidate)}
    plan = prepare((rid, release[1], objects, release[3]), baseline, changed)
    publish(store, plan, rid, old)
    if not bootstrap:
        verify_public(rid)
    return f"Published {rid}. Changed: " + ", ".join(diff)
