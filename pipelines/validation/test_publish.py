import hashlib
import json
import sqlite3
from pathlib import Path

import pytest

from pipelines.jobs.municipal_snapshot import Baseline, prepare, snapshot_key, verify_snapshot
from pipelines.jobs.publish_release import active, restore
from pipelines.jobs.update_data import update, verify_public
from pipelines.validation.release import DATASETS, check_id, validate_sources, verify_bytes

FIRST = "20261228T000000Z-aaaaaaaa"
NEXT = "20261228T000001Z-bbbbbbbb"


class Store:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(Path("migrations/0005_municipal_snapshots.sql").read_text())
        self.objects = {}

    def execute(self, statement):
        if isinstance(statement, str):
            return self.db.execute(statement)
        return self.db.execute(statement["sql"], statement["params"])

    def sql(self, query):
        return [dict(row) for row in self.execute(query)]

    def batch(self, statements):
        self.db.execute("SAVEPOINT publication")
        try:
            for statement in statements:
                self.execute(statement)
        except Exception:
            self.db.execute("ROLLBACK TO publication")
            raise
        finally:
            self.db.execute("RELEASE publication")

    def read(self, key):
        return self.objects.get(key)

    def write(self, key, blob):
        self.objects[key] = blob


def release(rid):
    pointer = json.dumps({"release_id": rid}).encode()
    return rid, "2026-12-28T00:00:00Z", {f"releases/{rid}/manifest.json": pointer}, pointer


def test_reject_invalid_inputs():
    for bad in ["../", "poc-2026-12-20", "2026-12-20", "'"]:
        with pytest.raises(ValueError):
            check_id(bad)
    with pytest.raises(ValueError, match="Integrity"):
        verify_bytes(b"changed", {"path": "data", "size_bytes": 7, "sha256": "0" * 64})
    with pytest.raises(ValueError, match="License"):
        validate_sources(
            {"dataset_id": "x", "source_files": [{"url": "x"}]}, {"x": {"status": "deferred"}}, {}
        )


def verified_release(rid):
    manifest = {
        "release_id": rid,
        "is_fixture": False,
        "municipality_code": "141003",
        "generated_at": rid[:16],
        "datasets": [
            {
                "path": path,
                "sha256": "1" * 64,
                "period": "FY1998..FY2025",
                "row_count": 28,
                "source_files": [{"url": path, "sha256": "a" * 64}],
            }
            for path in DATASETS
        ],
    }
    candidate = release(rid)
    candidate[2][f"releases/{rid}/manifest.json"] = json.dumps(manifest).encode()
    return candidate


def full_release(rid, changed=(), domain="all"):
    result = verified_release(rid)
    root = f"releases/{rid}/"
    manifest = json.loads(result[2][root + "manifest.json"])
    entries = []
    for entry in manifest["datasets"]:
        path = entry["path"]
        part = path.split("/")[0]
        if domain not in ("all", part):
            continue
        dataset_id = "yokohama_" + DATASETS[path][0]
        blob = json.dumps(
            dict(dataset_id=dataset_id, release_id=rid, municipality_code="141003"),
            separators=(",", ":"),
        ).encode()
        result[2][root + path] = blob
        entry.update(
            status="published",
            dataset_id=dataset_id,
            domain=part,
            size_bytes=len(blob),
            sha256=hashlib.sha256(blob).hexdigest(),
        )
        if part in changed:
            entry["source_files"][0]["sha256"] = "b" * 64
        entries.append(entry)
    manifest["datasets"] = entries
    result[2][root + "manifest.json"] = json.dumps(manifest).encode()
    return result


def published_store(monkeypatch):
    monkeypatch.setattr(
        "pipelines.jobs.update_data.validate_dataset",
        lambda entry, blob, *args, **kwargs: verify_bytes(blob, entry),
    )
    store = Store()
    store.db.execute("PRAGMA foreign_keys=ON")
    first = full_release(FIRST)
    plan = prepare(first, Baseline(0, {}, {}), {"population", "finance"})
    store.objects.update(plan.objects)
    store.batch(
        [
            *plan.statements,
            "INSERT INTO snapshot_history(geography,revision,snapshot_id) "
            f"VALUES ('jp-141003',1,'{FIRST}')",
        ]
    )
    return store


def test_update_skips_unchanged_and_publishes_correction(monkeypatch):
    store = published_store(monkeypatch)
    original = store.objects.copy()
    candidate = full_release(NEXT)
    assert "Skipped" in update(candidate, store)
    assert store.objects == original
    key = f"releases/{NEXT}/manifest.json"
    candidate[2][key] = candidate[2][key].replace(b"a" * 64, b"b" * 64, 1)
    monkeypatch.setattr(
        "pipelines.jobs.update_data.public_manifest",
        lambda: json.loads(original[snapshot_key(FIRST)]),
    )
    assert "Preview" in update(candidate)
    assert active(store) == FIRST
    monkeypatch.setattr(
        "pipelines.jobs.update_data.public_manifest",
        lambda: json.loads(store.objects[snapshot_key(NEXT)]),
    )
    assert "Published" in update(candidate, store)
    event = json.loads(store.objects[snapshot_key(NEXT)])["history"][0]
    assert event["previous"] == FIRST and event["release_id"] == NEXT
    assert len(event["changes"]) == 1 and event["changes"][0]["files_changed"] == 1
    with pytest.raises(ValueError, match="Stale candidate"):
        update(verified_release(FIRST), store)
    assert active(store) == NEXT


@pytest.mark.parametrize(
    "field,value",
    [
        ("period", "FY1999..FY2025"),
        ("period", "FY1998..FY2024"),
        ("row_count", 27),
        ("source_files", []),
    ],
)
def test_update_blocks_regression(field, value, monkeypatch):
    store = published_store(monkeypatch)
    original = store.objects.copy()
    candidate = verified_release(NEXT)
    key = f"releases/{NEXT}/manifest.json"
    manifest = json.loads(candidate[2][key])
    manifest["datasets"][-1][field] = value
    candidate[2][key] = json.dumps(manifest).encode()
    with pytest.raises(ValueError, match="Coverage shrank|Source removed"):
        update(candidate, store)
    assert active(store) == FIRST
    assert store.objects == original


def test_restore(monkeypatch):
    store = published_store(monkeypatch)
    monkeypatch.setattr("pipelines.jobs.update_data.verify_public", lambda rid: None)
    monkeypatch.setattr(
        "pipelines.jobs.publish_release.validate_dataset",
        lambda entry, blob, *args, **kwargs: verify_bytes(blob, entry),
    )
    update(full_release(NEXT, {"finance"}), store)
    before = store.objects.copy()
    with pytest.raises(ValueError, match="Active release changed"):
        restore(store, FIRST, NEXT)
    restore(store, NEXT, FIRST)
    assert verify_snapshot(store, FIRST).revision == 3
    assert before == store.objects


def test_public_verification_waits_for_new_release(monkeypatch):
    versions = iter([FIRST, FIRST, NEXT])
    monkeypatch.setattr("pipelines.jobs.update_data.time.sleep", lambda _: None)
    monkeypatch.setattr(
        "pipelines.jobs.update_data.public_manifest", lambda: {"release_id": next(versions)}
    )
    verify_public(NEXT)
    monkeypatch.setattr("pipelines.jobs.update_data.public_manifest", lambda: {"release_id": FIRST})
    with pytest.raises(RuntimeError, match="not confirmed"):
        verify_public(NEXT)


def test_partial_refresh_blocks_invalid_scope_and_corrupt_inherited_file(monkeypatch):
    store = published_store(monkeypatch)
    candidate = full_release(NEXT, {"finance"}, "finance")
    with pytest.raises(ValueError, match="scope"):
        update(candidate, store, domain="population")
    key = next(k for k in store.objects if "/population/" in k and not k.endswith("manifest.json"))
    store.objects[key] = b"corrupt"
    with pytest.raises(ValueError, match="Integrity"):
        update(candidate, store, domain="finance")
    assert active(store) == FIRST
    assert snapshot_key(NEXT) not in store.objects


def test_production_is_locked_by_default(monkeypatch):
    from pipelines.jobs.production import authorize

    for key, value in {
        "GITHUB_ACTIONS": "true",
        "GITHUB_REPOSITORY": "BotanShrimp/chikunai-city-intelligence",
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
    }.items():
        monkeypatch.setenv(key, value)
    monkeypatch.delenv("CHIKUNAI_DATA_WRITES", raising=False)
    with pytest.raises(ValueError, match="disabled"):
        authorize()
    monkeypatch.setenv("CHIKUNAI_DATA_WRITES", "true")
    monkeypatch.setenv("GITHUB_RUN_ATTEMPT", "2")
    with pytest.raises(ValueError, match="disabled"):
        authorize()
    monkeypatch.setenv("GITHUB_RUN_ATTEMPT", "1")
    monkeypatch.setenv("GITHUB_REF", "refs/heads/feature")
    with pytest.raises(ValueError, match="disabled"):
        authorize()


def test_preflight_rejects_missing_download_without_writing(monkeypatch):
    from pipelines.jobs.production import preflight

    store = published_store(monkeypatch)
    preflight(store, FIRST)
    del store.objects[next(iter(store.objects))]
    before = store.objects.copy()
    with pytest.raises(ValueError, match="Missing"):
        preflight(store, FIRST)
    assert before == store.objects


@pytest.mark.parametrize("domain", ["population", "finance", "all"])
def test_snapshot_refresh(monkeypatch, domain):
    store = published_store(monkeypatch)
    monkeypatch.setattr("pipelines.jobs.update_data.verify_public", lambda rid: None)
    changed = {"population", "finance"} if domain == "all" else {domain}
    initial = store.objects.copy()
    update(full_release(NEXT, changed, domain), store, domain=domain)
    state = verify_snapshot(store, NEXT)
    assert len(store.objects) - len(initial) == 1 + sum(
        5 if d == "population" else 4 for d in changed
    )
    assert state.revision == 2 and active(store) == NEXT
    for part, version in state.versions.items():
        assert version == (NEXT if part in changed else FIRST)
        assert (f"releases/jp-14/jp-141003/{part}/{NEXT}/manifest.json" in store.objects) == (
            part in changed
        )
    assert all(store.read(k) == v for k, v in initial.items())
    assert len(store.sql("SELECT * FROM snapshot_files")) == 14


@pytest.mark.parametrize("fault", ["missing", "digest", "pointer", "batch", "upload"])
def test_municipal_failure_preserves_history(monkeypatch, fault):
    store = published_store(monkeypatch)
    if fault == "missing":
        del store.objects[snapshot_key(FIRST)]
    elif fault == "digest":
        store.sql("UPDATE domain_files SET digest='invalid'")
    elif fault == "pointer":
        store.sql("DELETE FROM snapshot_history")
    elif fault == "batch":
        store.sql("""CREATE TRIGGER reject_snapshot BEFORE INSERT ON snapshot_history
            BEGIN SELECT RAISE(ABORT,'reject snapshot'); END""")
    else:
        write = store.write

        def corrupt(key, blob):
            write(key, b"invalid" if key.startswith("snapshots/") else blob)

        store.write = corrupt
    history = store.sql("SELECT * FROM snapshot_history")
    changed = {"finance"} if fault in ("upload", "batch") else set()
    with pytest.raises(
        (ValueError, sqlite3.IntegrityError),
        match="manifest|index|municipal pointer|reject snapshot|verification",
    ):
        update(full_release(NEXT, changed), store)
    if fault != "pointer":
        assert active(store) == FIRST
    assert store.sql("SELECT * FROM snapshot_history") == history
    assert len(store.sql("SELECT * FROM snapshots")) == 1


def test_concurrent_revision_rejects_publication(monkeypatch):
    store = published_store(monkeypatch)
    original = store.batch

    def concurrent(statements):
        store.db.execute(
            "INSERT INTO snapshot_history(geography,revision,snapshot_id) VALUES (?,?,?)",
            ("jp-141003", 2, FIRST),
        )
        original(statements)

    store.batch = concurrent
    with pytest.raises(sqlite3.IntegrityError):
        update(full_release(NEXT, {"population"}, "population"), store, domain="population")
    assert active(store) == FIRST
    assert store.sql("SELECT revision,snapshot_id FROM current_snapshots") == [
        {"revision": 2, "snapshot_id": FIRST}
    ]
    assert len(store.sql("SELECT * FROM domain_releases")) == 2


def test_repeated_partial_publication_and_immutable_uploads(monkeypatch):
    store = published_store(monkeypatch)
    monkeypatch.setattr("pipelines.jobs.update_data.verify_public", lambda rid: None)
    update(full_release(NEXT, {"finance"}, "finance"), store, domain="finance")
    third = "20261228T000002Z-cccccccc"
    release = full_release(third, domain="finance")
    key = f"releases/{third}/manifest.json"
    release[2][key] = release[2][key].replace(b"a" * 64, b"c" * 64)
    blocked = snapshot_key(third)
    store.objects[blocked] = b"reserved"
    with pytest.raises(ValueError, match="Existing immutable"):
        update(release, store, domain="finance")
    assert active(store) == NEXT and store.read(blocked) == b"reserved"
    assert not store.sql(f"SELECT * FROM snapshots WHERE snapshot_id='{third}'")
    fourth = "20261228T000003Z-dddddddd"
    update(full_release(fourth, domain="finance"), store, domain="finance")
    state = verify_snapshot(store, fourth)
    assert state.versions == {"finance": fourth, "population": FIRST}
    assert len(state.manifest["history"]) == 2
    assert all(
        k.startswith(("releases/jp-14/jp-141003/", "snapshots/jp-14/jp-141003/"))
        for k in store.objects
    )


def test_same_revision_for_two_municipalities(monkeypatch):
    from dataclasses import replace

    from pipelines.jobs.municipal_snapshot import YOKOHAMA, query
    from pipelines.jobs.publish_release import publish

    store = published_store(monkeypatch)
    region = json.loads(Path("data/fixtures/geographies.json").read_text())[1]
    sample = json.loads(Path("data/fixtures/storage.json").read_text())["population"]
    path = sample["path"]
    adapter = replace(
        YOKOHAMA,
        geography_id=region["id"],
        datasets={path: ("monthly", "dates")},
        builders={"population": YOKOHAMA.builders["population"]},
    )

    def candidate(rid):
        root = f"releases/{rid}/"
        code = region["code"]
        dataset_id = region["slug"] + "_monthly"
        blob = json.dumps(
            dict(release_id=rid, municipality_code=code, dataset_id=dataset_id, **sample["sample"])
        ).encode()
        entry = dict(
            source_files=[],
            row_count=len(sample["sample"]["dates"]),
            period=sample["sample"]["dates"][0],
            domain="population",
            status="published",
            dataset_id=dataset_id,
            path=path,
            size_bytes=len(blob),
            sha256=hashlib.sha256(blob).hexdigest(),
        )
        manifest = dict(
            release_id=rid,
            municipality_code=code,
            is_fixture=False,
            generated_at=rid[:16],
            datasets=[entry],
        )
        return (
            rid,
            None,
            {root + path: blob, root + "manifest.json": json.dumps(manifest).encode()},
            None,
        )

    first = prepare(candidate(FIRST), Baseline(0, {}, {}), {"population"}, adapter=adapter)
    assert all(
        region["id"] not in s["sql"] and region["id"] in s["params"] for s in first.statements
    )
    store.objects.update(first.objects)
    store.batch(
        [
            *first.statements,
            query(
                "INSERT INTO snapshot_history(geography,revision,snapshot_id) VALUES (?,1,?)",
                region["id"],
                FIRST,
            ),
        ]
    )
    baseline = verify_snapshot(store, FIRST, adapter=adapter)
    plan = prepare(candidate(NEXT), baseline, {"population"}, adapter=adapter)
    publish(store, plan, NEXT, FIRST)
    assert active(store, adapter) == NEXT
    assert active(store) == FIRST
    with pytest.raises(ValueError, match="Wrong baseline owner"):
        prepare(candidate(NEXT), verify_snapshot(store, FIRST), {"population"}, adapter=adapter)


def test_cloudflare_store_binds_parameters_without_interpolation(monkeypatch):
    from unittest.mock import Mock

    from pipelines.common.cloudflare_store import CloudflareStore, R2Client
    from pipelines.jobs.municipal_snapshot import query

    post = Mock()
    monkeypatch.setattr("pipelines.common.cloudflare_store.httpx.post", post)
    result = {"success": True, "results": [{"value": "a'b"}]}
    post.return_value.json.return_value = {"success": True, "result": [result]}
    store = CloudflareStore(
        account_id="test",
        api_token="test",
        database_id="db-id",
        database_name="chikunai-ci-db",
        r2=R2Client(
            endpoint="https://acct.r2.cloudflarestorage.com",
            bucket="chikunai-ci-data",
            access_key_id="id",
            secret_access_key="secret",
        ),
    )
    statement = query("SELECT ? AS value", "a'b")
    assert store.sql(statement) == result["results"]
    assert post.call_args.kwargs["json"] == {
        "batch": [{"sql": "SELECT ? AS value", "params": ["a'b"]}]
    }


def test_first_publish_and_domain_bytes(monkeypatch):
    monkeypatch.setattr("pipelines.jobs.update_data.verify_public", lambda rid: None)
    monkeypatch.setattr(
        "pipelines.jobs.update_data.validate_dataset",
        lambda entry, blob, *args, **kwargs: verify_bytes(blob, entry),
    )
    store = Store()
    with pytest.raises(ValueError, match="all domains"):
        update(full_release(FIRST, {"population"}, "population"), store, domain="population")
    update(full_release(FIRST), store, bootstrap=True)
    assert active(store) == FIRST
    update(full_release(NEXT, {"finance"}, "finance"), store, domain="finance")
    state = verify_snapshot(store, NEXT)
    assert state.manifest["schema_version"] == "2.0"
    assert "publication" not in state.manifest
    for entry in state.manifest["datasets"]:
        body = state.files[entry["path"]]
        assert json.loads(body)["release_id"] == entry["release_id"]
        verify_bytes(body, entry)
        if entry["domain"] == "population":
            assert entry["release_id"] == FIRST


def test_explicit_v2_cutover_retains_old_objects_and_domain_files(monkeypatch):
    from pipelines.jobs.publish_release import replace_v1

    store = published_store(monkeypatch)
    initial = json.loads(store.read(snapshot_key(FIRST)))
    legacy = dict(
        geography="jp-141003", release_id=FIRST, publication=initial, datasets=initial["datasets"]
    )
    legacy_bytes = json.dumps(legacy).encode()
    store.write(snapshot_key(FIRST), legacy_bytes)
    store.db.execute(
        "UPDATE snapshots SET manifest_digest=?", (hashlib.sha256(legacy_bytes).hexdigest(),)
    )
    before = store.objects.copy()
    with pytest.raises(ValueError, match="Active release changed"):
        replace_v1(store, full_release(NEXT), NEXT)
    assert store.objects == before
    replace_v1(store, full_release(NEXT), FIRST)
    assert active(store) == NEXT
    assert verify_snapshot(store, NEXT).revision == 1
    assert len(store.sql("SELECT * FROM snapshot_history")) == 1
    assert len(store.sql("SELECT * FROM snapshots")) == 1
    assert all(store.read(k) == v for k, v in before.items())
    assert len(store.sql("SELECT * FROM domain_releases")) == 4
    with pytest.raises(ValueError, match="legacy snapshot"):
        replace_v1(store, full_release(FIRST), NEXT)
