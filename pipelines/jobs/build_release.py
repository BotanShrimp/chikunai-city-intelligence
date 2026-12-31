"""Build unified population + finance release manifest and JSON artifacts."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

from pipelines.common.adapters import SourceBatch, resolve_adapter
from pipelines.common.geography import municipality_members
from pipelines.jobs.build_analytics import build as build_analytics
from pipelines.validation.datasets import require, validate_dataset


def build_unified_release(
    release_id: str,
    raw_root: Path,
    output_dir: Path,
    *,
    refresh: bool = False,
    domain: str = "all",
    geography_id: str = "jp-141003",
    batch: SourceBatch | None = None,
) -> dict:
    adapter = resolve_adapter(geography_id)
    owner = municipality_members(geography_id)[0]
    domains = adapter.domains(domain)
    catalog = adapter.catalog(domain=domain)
    batch = batch or SourceBatch()
    if not release_id or Path(release_id).name != release_id or release_id == "..":
        raise ValueError("Invalid release ID")
    # Retain the original Yokohama staging layout used by production and local verification.
    if geography_id != "jp-141003":
        raw_root = raw_root / geography_id
        output_dir = output_dir / geography_id
    release_dir = output_dir / "releases" / release_id
    datasets = []
    for selected in domains:
        entries = adapter.builders[selected](
            release_id=release_id,
            raw_dir=raw_root / selected,
            output_dir=output_dir,
            refresh=refresh,
            fetch=batch,
        )
        expected = [path for path in adapter.datasets if path.startswith(selected + "/")]
        require(sorted(ds["path"] for ds in entries) == sorted(expected), "Unexpected outputs")
        for entry in entries:
            entry["source_dataset_ids"] = list(
                adapter.source_groups.get(entry["dataset_id"], (entry["dataset_id"],))
            )
            blob = (release_dir / entry["path"]).read_bytes()
            validate_dataset(entry, blob, release_id, catalog, None, adapter=adapter)
            for source in entry["source_files"]:
                require(batch.audit(source["url"]) == source, "Source audit mismatch")
        datasets.extend(entries)

    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    unified_manifest = {
        "release_id": release_id,
        "schema_version": "1.0",
        "municipality_code": owner["code"],
        "generated_at": generated_at,
        "is_fixture": False,
        "description": adapter.description,
        "datasets": datasets,
    }

    build_analytics(
        release_dir, unified_manifest, geography_id, output_dir / "analytics" / release_id
    )
    manifest_path = release_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(unified_manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    current_pointer = {
        "release_id": release_id,
        "manifest_path": f"releases/{release_id}/manifest.json",
        "updated_at": generated_at,
        "is_fixture": False,
    }
    (output_dir / "current.json").write_text(
        json.dumps(current_pointer, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return unified_manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a registered municipal release.")
    parser.add_argument("--geography-id", default="jp-141003")
    parser.add_argument("--domain", default="all")
    parser.add_argument("--release-id", default="2026-12-20", help="Immutable release ID")
    parser.add_argument("--raw-root", type=Path, default=Path("data/raw"))
    parser.add_argument("--output-dir", type=Path, default=Path("data/marts"))
    parser.add_argument("--refresh", action="store_true", help="Re-download raw files")
    args = parser.parse_args()

    manifest = build_unified_release(
        release_id=args.release_id,
        geography_id=args.geography_id,
        domain=args.domain,
        raw_root=args.raw_root,
        output_dir=args.output_dir,
        refresh=args.refresh,
    )
    print(
        f"Built unified release '{manifest['release_id']}' "
        f"with {len(manifest['datasets'])} datasets:"
    )
    for ds in manifest["datasets"]:
        print(
            f"  - [{ds['domain']}] {ds['dataset_id']}: period={ds['period']}, "
            f"rows={ds['row_count']}, size={ds['size_bytes']}B, sha256={ds['sha256'][:12]}..."
        )


if __name__ == "__main__":
    main()
