"""Compatibility CLI for the Yokohama source adapter."""

import argparse
from pathlib import Path

from pipelines.common.artifacts import write_json
from pipelines.sources.kanagawa.yokohama.build_population_release import population_artifacts


def build_population_release(release_id, raw_dir, output_dir, *, refresh=False):
    manifest = population_artifacts(release_id, raw_dir, output_dir, refresh=refresh)
    generated_at = manifest["generated_at"]
    release_dir = output_dir / "releases" / release_id
    write_json(release_dir / "manifest.json", manifest)
    current_pointer = {
        "release_id": release_id,
        "manifest_path": f"releases/{release_id}/manifest.json",
        "updated_at": generated_at,
        "is_fixture": False,
    }
    write_json(output_dir / "current.json", current_pointer)
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Yokohama CI population release artifacts.")
    parser.add_argument("--release-id", default="2026-12-20", help="Immutable release ID")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw/population"))
    parser.add_argument("--output-dir", type=Path, default=Path("data/marts"))
    parser.add_argument("--refresh", action="store_true", help="Re-download raw files")
    args = parser.parse_args()

    manifest = build_population_release(
        release_id=args.release_id,
        raw_dir=args.raw_dir,
        output_dir=args.output_dir,
        refresh=args.refresh,
    )
    print(
        f"Built population release '{manifest['release_id']}' "
        f"with {len(manifest['datasets'])} datasets:"
    )
    for ds in manifest["datasets"]:
        print(
            f"  - {ds['dataset_id']}: period={ds['period']}, "
            f"rows={ds['row_count']}, size={ds['size_bytes']}B, sha256={ds['sha256'][:12]}..."
        )


if __name__ == "__main__":
    main()
