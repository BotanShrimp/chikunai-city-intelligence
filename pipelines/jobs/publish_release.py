"""Only snapshot_history makes a verified release visible."""

from pipelines.jobs.municipal_snapshot import (
    YOKOHAMA,
    Baseline,
    Publication,
    active,
    checked_manifest,
    prepare,
    query,
    snapshot_key,
    verify_snapshot,
)
from pipelines.validation.datasets import check_id, require, validate_dataset

BUCKET = "chikunai-ci-data"
DB = "chikunai-ci-db"


def publish(store, plan, rid, old):
    require(active(store, plan.adapter, allow_empty=True) == old, "Active release changed")
    upload(store, plan)
    plan.commit(store, rid, old)
    verify_snapshot(store, rid, adapter=plan.adapter)


def upload(store, plan):
    for key, blob in plan.objects.items():
        require(store.read(key) is None, f"Existing immutable object: {key}")
        store.write(key, blob)
        require(store.read(key) == blob, f"R2 verification failed: {key}")


def restore(store, expected, rid, *, adapter=YOKOHAMA):
    check_id(expected)
    check_id(rid)
    require(expected != rid and active(store, adapter) == expected, "Active release changed")
    current = verify_snapshot(store, expected, adapter=adapter)
    target = verify_snapshot(store, rid, historical=True, adapter=adapter)
    registry = adapter.catalog()
    for entry in target.manifest["datasets"]:
        validate_dataset(
            entry,
            target.files[entry["path"]],
            entry["release_id"],
            registry,
            raw=None,
            adapter=adapter,
        )
    Publication({}, [], current.revision + 1, adapter).commit(store, rid, expected)
    verify_snapshot(store, rid, adapter=adapter)


def replace_v1(store, release, expected, *, adapter=YOKOHAMA):
    """Explicit cutover only. Preserve immutable R2/domain objects; retire old snapshot pointers."""
    geo = adapter.geography_id
    check_id(expected)
    require(active(store, adapter) == expected, "Active release changed")
    rows = store.sql(
        query(
            "SELECT c.revision,s.manifest_digest FROM current_snapshots c "
            "JOIN snapshots s USING(geography,snapshot_id) "
            "WHERE c.geography=? AND c.snapshot_id=?",
            geo,
            expected,
        )
    )
    require(len(rows) == 1, "Missing municipal pointer")
    old = checked_manifest(store, snapshot_key(expected, adapter), rows[0]["manifest_digest"])
    require(
        old.get("geography") == geo
        and old.get("release_id") == expected
        and "publication" in old
        and old.get("schema_version") != "2.0",
        "Expected a legacy snapshot",
    )
    rid = release[0]
    plan = prepare(release, Baseline(0, {}, {}), set(adapter.builders), adapter=adapter)
    upload(store, plan)
    # The expected history row must still be current. If it changed, revision 1
    # remains occupied, so the entire batch (including inserts) fails.
    reset = [
        query(
            """DELETE FROM snapshot_history WHERE geography=?
          AND EXISTS (SELECT 1 FROM current_snapshots
            WHERE geography=? AND snapshot_id=? AND revision=?)""",
            geo,
            geo,
            expected,
            rows[0]["revision"],
        ),
        query(
            "DELETE FROM snapshot_releases WHERE geography=? "
            "AND NOT EXISTS (SELECT 1 FROM snapshot_history WHERE geography=?)",
            geo,
            geo,
        ),
        query(
            "DELETE FROM snapshots WHERE geography=? "
            "AND NOT EXISTS (SELECT 1 FROM snapshot_history WHERE geography=?)",
            geo,
            geo,
        ),
    ]
    plan.statements = [*reset, *plan.statements]
    plan.commit(store, rid, None)
    verify_snapshot(store, rid, adapter=adapter)
    return rid
