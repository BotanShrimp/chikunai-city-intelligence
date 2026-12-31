"""Compatibility CLI for the Yokohama source adapter."""

import argparse
from pathlib import Path

from pipelines.sources.kanagawa.yokohama.build_finance_release import build_finance_artifacts


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Yokohama CI finance release artifacts.")
    parser.add_argument("--release-id", default="2026-12-20", help="Immutable release ID")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw/finance"))
    parser.add_argument("--output-dir", type=Path, default=Path("data/marts"))
    parser.add_argument("--refresh", action="store_true", help="Re-download raw files")
    args = parser.parse_args()

    entries = build_finance_artifacts(
        release_id=args.release_id,
        raw_dir=args.raw_dir,
        output_dir=args.output_dir,
        refresh=args.refresh,
    )
    print(f"Built {len(entries)} finance artifacts for release '{args.release_id}':")
    for ds in entries:
        print(
            f"  - {ds['dataset_id']}: period={ds['period']}, "
            f"rows={ds['row_count']}, size={ds['size_bytes']}B, sha256={ds['sha256'][:12]}..."
        )


if __name__ == "__main__":
    main()
