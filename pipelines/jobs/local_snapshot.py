"""Check local input against the registered raw sources before any storage write."""

import hashlib
import json
import sys
from pathlib import Path

from pipelines.validation.release import (
    DATASETS,
    check_id,
    raw_files,
    require,
    source_registry,
    validate_dataset,
)


def verify(rid):
    check_id(rid)
    root = Path("data/marts/production/releases") / rid
    content = (root / "manifest.json").read_bytes()
    manifest = json.loads(content)
    require(
        manifest["release_id"] == rid
        and manifest["is_fixture"] is False
        and manifest.get("municipality_code") == "141003"
        and manifest["schema_version"] == "1.0"
        and sorted(d["path"] for d in manifest["datasets"]) == sorted(DATASETS),
        "Unexpected release",
    )
    raw = raw_files(Path("data/raw"), ("population", "finance"))
    registry = source_registry()
    for entry in manifest["datasets"]:
        blob = (root / entry["path"]).read_bytes()
        validate_dataset(entry, blob, rid, registry, raw)
    return hashlib.sha256(content).hexdigest()


if __name__ == "__main__":
    print(verify(sys.argv[1]))
