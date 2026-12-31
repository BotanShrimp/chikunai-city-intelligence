"""Exercise publication and rollback against local, immutable snapshots."""

import json
import sqlite3
from pathlib import Path

from pipelines.jobs.local_snapshot import verify
from pipelines.jobs.municipal_snapshot import Baseline, prepare, verify_snapshot
from pipelines.jobs.production import preflight
from pipelines.jobs.publish_release import active, publish, restore
from pipelines.jobs.release_monitor import encode
from pipelines.validation.release import MARTS, require, snapshot


class MemoryStore:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(Path("migrations/0005_municipal_snapshots.sql").read_text())
        self.objects = {}

    def execute(self, statement):
        if isinstance(statement, str):
            return self.db.execute(statement)
        return self.db.execute(statement["sql"], statement["params"])

    def sql(self, query):
        return [dict(r) for r in self.execute(query)]

    def read(self, key):
        return self.objects.get(key)

    def write(self, key, blob):
        self.objects[key] = blob

    def batch(self, statements):
        with self.db:
            for sql in statements:
                self.execute(sql)


def check_rollback():
    current = snapshot()[0]
    store = MemoryStore()
    ids = sorted(
        d.name
        for d in (MARTS / "releases").iterdir()
        if d.is_dir()
        and d.name < current
        and (d / "manifest.json").is_file()
        and json.loads((d / "manifest.json").read_bytes()).get("municipality_code") == "141003"
    )
    require(ids, "Need a previous version")
    for revision, rid in enumerate([ids[-1], current], 1):
        verify(rid)
        root = MARTS / "releases" / rid
        objects = {
            f"releases/{rid}/{f.relative_to(root)}": f.read_bytes() for f in root.rglob("*.json")
        }
        release = (rid, None, objects, None)
        if revision == 2:
            previous = verify_snapshot(store, ids[-1])
            # Exercise a real partial update without altering the on-disk release.
            key = f"releases/{rid}/manifest.json"
            manifest = json.loads(objects[key])
            manifest["datasets"] = [e for e in manifest["datasets"] if e["domain"] == "population"]
            objects[key] = encode(manifest)
            plan = prepare(release, previous, {"population"})
            require(len(plan.objects) == 5, "Unexpected partial upload")
            publish(store, plan, rid, ids[-1])
            continue
        plan = prepare(release, Baseline(0, {}, {}), {"finance", "population"})
        publish(store, plan, rid, None)
        verify_snapshot(store, rid)
    preflight(store, current)
    restore(store, current, ids[-1])
    require(active(store) == ids[-1], "Restore failed")


if __name__ == "__main__":
    check_rollback()
