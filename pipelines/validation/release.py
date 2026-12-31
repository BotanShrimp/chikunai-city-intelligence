"""Validate and snapshot the exact bytes eligible for publication."""

import json
from datetime import datetime
from pathlib import Path

from pipelines.sources.kanagawa.registry import DATASETS as DATASETS
from pipelines.sources.kanagawa.registry import YOKOHAMA
from pipelines.sources.kanagawa.yokohama.wards import CITY_CODE
from pipelines.validation import datasets
from pipelines.validation.datasets import check_id, raw_files, require
from pipelines.validation.datasets import verify_bytes as verify_bytes

MARTS = Path("data/marts/production")


def source_registry():
    return YOKOHAMA.catalog()


def validate_sources(ds, registry, raw):
    return datasets.validate_sources(ds, registry, raw, adapter=YOKOHAMA)


def validate_dataset(ds, blob, rid, registry, raw):
    return datasets.validate_dataset(ds, blob, rid, registry, raw, adapter=YOKOHAMA)


def snapshot(root=MARTS, *, domain="all"):
    pointer = (root / "current.json").read_bytes()
    current = json.loads(pointer)
    rid = current["release_id"]
    check_id(rid)
    prefix = f"releases/{rid}/"
    key = prefix + "manifest.json"
    manifest = (root / key).read_bytes()
    m = json.loads(manifest)
    require(
        current["manifest_path"] == key
        and current["is_fixture"] is False
        and m["release_id"] == rid
        and m["is_fixture"] is False
        and m.get("municipality_code", CITY_CODE) == CITY_CODE
        and m["schema_version"] == "1.0"
        and current["updated_at"] == m["generated_at"],
        "Invalid manifest or pointer",
    )
    datetime.strptime(m["generated_at"], "%Y-%m-%dT%H:%M:%SZ")
    expected = [p for p in DATASETS if domain == "all" or p.startswith(domain + "/")]
    require(
        expected and sorted(d["path"] for d in m["datasets"]) == sorted(expected),
        "Unexpected dataset list",
    )
    registry = source_registry()
    raw = raw_files(Path("data/raw"), YOKOHAMA.builders)
    objects = {}
    for ds in m["datasets"]:
        path = ds["path"]
        blob = (root / prefix / path).read_bytes()
        validate_dataset(ds, blob, rid, registry, raw)
        objects[prefix + path] = blob
    objects[key] = manifest
    return rid, m["generated_at"], objects, pointer
