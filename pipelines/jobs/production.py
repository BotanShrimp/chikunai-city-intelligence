"""Production data workflow. Preview by default. Never enable writes in verification CI.

Uses direct Python Cloudflare R2 (S3-compatible) and D1 REST API clients via CloudflareStore,
removing Node.js / wrangler subprocess dependencies from batch updates.
"""

import argparse
import os
from pathlib import Path

from pipelines.common.cloudflare_store import CloudflareStore
from pipelines.jobs.municipal_snapshot import YOKOHAMA, query, verify_snapshot
from pipelines.jobs.publish_release import BUCKET, DB, active, replace_v1, restore
from pipelines.jobs.refresh import DOMAINS, STAGING
from pipelines.jobs.update_data import update, verify_public
from pipelines.validation.release import check_id, require, snapshot


def authorize():
    expected = {
        "GITHUB_ACTIONS": "true",
        "GITHUB_REPOSITORY": "BotanShrimp/chikunai-city-intelligence",
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1",
        "CHIKUNAI_DATA_WRITES": "true",
    }
    require(all(os.getenv(k) == v for k, v in expected.items()), "Data publishing disabled")
    require(
        os.getenv("GITHUB_EVENT_NAME") in ("workflow_dispatch", "schedule"), "Unexpected trigger"
    )
    require(
        os.getenv("CLOUDFLARE_ACCOUNT_ID") and os.getenv("CLOUDFLARE_API_TOKEN"),
        "Missing credentials",
    )


def create_store() -> CloudflareStore:
    return CloudflareStore.from_env(bucket=BUCKET, db_name=DB)


def preflight(store, expected, adapter=YOKOHAMA):
    check_id(expected)
    require(active(store, adapter) == expected, "Active release changed")
    for row in store.sql(
        query(
            "SELECT DISTINCT snapshot_id FROM snapshot_history WHERE geography=?",
            adapter.geography_id,
        )
    ):
        verify_snapshot(store, row["snapshot_id"], historical=True, adapter=adapter)
    verify_snapshot(store, expected, adapter=adapter)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--domain", choices=DOMAINS, default="all")
    parser.add_argument("--summary", type=Path)
    parser.add_argument("--output", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--publish", action="store_true")
    group.add_argument("--restore", nargs=2)
    group.add_argument("--preflight")
    group.add_argument("--bootstrap-v2", metavar="EXPECTED_OLD_RELEASE")
    args = parser.parse_args()
    if args.preflight is not None:
        require(os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "Manual preflight only")
        preflight(create_store(), args.preflight)
        return
    os.environ["CHIKUNAI_PUBLIC_READ"] = "1"
    store = None
    if args.bootstrap_v2 is not None:
        authorize()
        require(
            os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch" and args.domain == "all",
            "Manual full cutover only",
        )
        release = snapshot(STAGING, domain="all")
        print("Published v2:", replace_v1(create_store(), release, args.bootstrap_v2))
        return
    if args.publish or args.restore is not None:
        authorize()
        store = create_store()
        if args.restore is not None:
            require(
                os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "Manual recovery only"
            )
            restore(store, *args.restore)
            verify_public(args.restore[1])
            return
    release = snapshot(STAGING, domain=args.domain)
    alerts = []
    result = update(release, store, domain=args.domain, alerts=alerts)
    for message in alerts:
        print("::warning title=Data freshness::" + message)
    if args.output:
        with args.output.open("a") as output:
            print("stale=" + str(bool(alerts)).lower(), file=output)
    if args.summary:
        with args.summary.open("a") as summary:
            print(result, *alerts, sep="\n", file=summary)
    print(result)


if __name__ == "__main__":
    main()
