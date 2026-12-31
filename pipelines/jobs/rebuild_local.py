"""Rebuild the six published series offline and report source changes without switching D1."""

import argparse
import json
import os
import secrets
import shutil
from datetime import UTC, datetime
from pathlib import Path

from pipelines.jobs.build_release import build_unified_release
from pipelines.jobs.update_data import changes
from pipelines.validation.release import MARTS, snapshot


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--install",
        action="store_true",
        help="Install a new verified local staging release, without changing D1",
    )
    args = parser.parse_args()
    os.environ["CHIKUNAI_OFFLINE"] = "1"
    rid = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ-") + secrets.token_hex(4)
    stage = Path("data/staging/rebuild")
    candidate = build_unified_release(rid, Path("data/raw"), stage)
    snapshot(stage)
    pointer_path = MARTS / "current.json"
    if pointer_path.exists():
        pointer = json.loads(pointer_path.read_bytes())
        before = json.loads((MARTS / pointer["manifest_path"]).read_bytes())
        changed = changes(before, candidate)
    else:
        changed = [e["path"] for e in candidate["datasets"]]
    if args.install:
        target = MARTS / "releases" / rid
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(stage / "releases" / rid, target)
        temporary = MARTS / (".current-" + rid + ".json")
        temporary.write_bytes((stage / "current.json").read_bytes())
        temporary.replace(pointer_path)
    print(f"Validated {rid}: {len(candidate['datasets'])} datasets, changes: {changed}")


if __name__ == "__main__":
    main()
