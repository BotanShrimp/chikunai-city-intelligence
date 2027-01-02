"""Operational freshness thresholds and bounded, public release metadata."""

import json
from datetime import date


def overdue(datasets, today):
    """Local review deadlines, not promised publication dates of the source agency."""
    alerts = []
    for ds in datasets:
        path = ds["path"]
        end = ds["period"].split("..")[-1]
        if path.endswith("/population_dynamics.json"):
            last = date.fromisoformat(end + "-01")
            deadline = date(last.year + (last.month + 1) // 12, (last.month + 1) % 12 + 1, 21)
        elif path.startswith("finance/"):
            deadline = date(int(end.removeprefix("FY")) + 3, 1, 1)
        else:
            last = date.fromisoformat(end)
            if path.endswith("monthly.json"):
                deadline = date(last.year + last.month // 12, last.month % 12 + 1, 21)
            else:
                deadline = date(last.year + 1, 6 if path.endswith("city_annual.json") else 3, 1)
        if today >= deadline:
            alerts.append(f"{path} / latest {end} / review from {deadline}")
    return alerts


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def record_history(previous, candidate):
    old = {d["path"]: d for d in previous["datasets"]}
    changes = []
    for ds in candidate["datasets"]:
        prior = old.get(ds["path"], {"source_files": [], "period": None, "row_count": 0})
        sources = {s["url"]: s["sha256"] for s in prior["source_files"]}
        fresh = {s["url"]: s["sha256"] for s in ds["source_files"]}
        count = sum(sources.get(k) != fresh.get(k) for k in sources.keys() | fresh.keys())
        # 原資料が同じ場合も公開スキーマの更新を履歴に残す。
        if (
            count
            or prior.get("schema_version") != ds.get("schema_version")
            or prior["period"] != ds["period"]
            or prior["row_count"] != ds["row_count"]
        ):
            changes.append(
                {
                    "path": ds["path"],
                    "before": prior["period"],
                    "after": ds["period"],
                    "files_changed": count,
                    "row_delta": ds["row_count"] - prior["row_count"],
                }
            )
    event = {
        "release_id": candidate["release_id"],
        "generated_at": candidate["generated_at"],
        "previous": previous["release_id"],
        "changes": changes,
    }
    return [event, *previous.get("history", [])[:19]]
