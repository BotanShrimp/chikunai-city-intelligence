"""Verify shared storage names."""

import json
import sqlite3
from pathlib import Path

from pipelines.jobs.publish_release import BUCKET, DB


def test_storage_targets():
    reader = json.loads(Path("ops/targets.json").read_text())["municipality"]
    assert reader["d1_databases"][0]["database_name"] == DB == "chikunai-ci-db"
    assert reader["r2_buckets"][0]["bucket_name"] == BUCKET == "chikunai-ci-data"
    assert reader["d1_databases"][0]["database_id"] == "bfe00d2e-f9c6-4815-bc97-bf40cf68397b"


def test_retire_legacy_tables_preserves_publication():
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    for migration in sorted(Path("migrations").glob("000[1-5]_*.sql")):
        db.executescript(migration.read_text())
    rid = json.loads(Path("data/fixtures/storage.json").read_text())["versions"][0]
    db.execute(
        "INSERT INTO releases(release_id,status,manifest_path,generated_at) "
        "VALUES (?, 'active','manifest.json',CURRENT_TIMESTAMP)",
        (rid,),
    )
    db.execute("INSERT INTO release_files VALUES (?, 'jp-141003','path','key','digest')", (rid,))
    db.execute("INSERT INTO snapshots VALUES ('jp-141003',?,'digest')", (rid,))
    db.execute(
        "INSERT INTO snapshot_history(geography,revision,snapshot_id) VALUES ('jp-141003',1,?)",
        (rid,),
    )
    db.executescript(Path("migrations/0006_drop_legacy_releases.sql").read_text())
    assert not db.execute(
        "SELECT name FROM sqlite_master WHERE tbl_name IN ('releases','release_files')"
    ).fetchall()
    assert db.execute("SELECT * FROM current_snapshots").fetchall() == [("jp-141003", 1, rid)]
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    db.close()
