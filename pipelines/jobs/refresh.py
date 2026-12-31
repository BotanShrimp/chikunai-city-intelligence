"""Build only requested domains in an isolated workspace, without cloud credentials."""

import argparse
import secrets
from datetime import UTC, datetime
from pathlib import Path

from pipelines.jobs.build_release import build_unified_release
from pipelines.validation.release import snapshot

STAGING = Path("data/staging/refresh")
DOMAINS = ("all", "population", "finance")


def build(domain):
    rid = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ-") + secrets.token_hex(4)
    manifest = build_unified_release(rid, Path("data/raw"), STAGING, refresh=True, domain=domain)
    snapshot(STAGING, domain=domain)
    print(f"Validated {rid}: {len(manifest['datasets'])} datasets ({domain})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--domain", choices=DOMAINS, required=True)
    build(parser.parse_args().domain)
