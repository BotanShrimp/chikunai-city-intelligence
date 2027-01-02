"""Materialize one shared analytical schema from compatible, immutable JSON releases."""

import argparse
import hashlib
import json
import re
from pathlib import Path

import duckdb

from pipelines.common.dynamics import FIELDS as FLOW_FIELDS
from pipelines.common.geography import GEOGRAPHIES, municipality_members, validate

ROOT = Path(__file__).resolve().parents[2]
FIELDS = {
    "population_dynamics": FLOW_FIELDS,
    "population_city_annual": ("population", "households"),
    "population_age_ward": (
        "total_reported",
        "unknown_age",
        "known_age_total",
        "age_0_14",
        "age_15_64",
        "age_65_plus",
        "age_75_plus",
        "aging_rate_pct",
    ),
    "finance_general_account": (
        "revenue_initial_budget",
        "revenue_actual",
        "expenditure_initial_budget",
        "expenditure_actual",
    ),
    "finance_ordinary_account": ("revenue_total", "expenditure_total", "balance"),
    "finance_municipal_debt": (
        "total",
        "general_account",
        "enterprise_accounts",
        "special_accounts",
    ),
}
ACCOUNTS = {
    "finance_general_account": "general",
    "finance_ordinary_account": "ordinary",
    "finance_municipal_debt": "all",
}


def observations(kind, data, members):
    city = members[0]
    lookup = {g["code"]: g for g in members}
    if data.get("municipality_code", city["code"]) != city["code"]:
        raise ValueError("Wrong municipality")

    def row(geo, period, field, value, year=None, provisional=None):
        account = ACCOUNTS.get(kind)
        unit = "千円" if account else {"households": "世帯", "aging_rate_pct": "%"}.get(field, "人")
        return [
            data["release_id"],
            data["dataset_id"],
            geo["id"],
            period,
            kind.removesuffix("_ward").removesuffix("_city") + "." + field,
            unit,
            value,
            year,
            provisional,
            account,
        ]

    def region(item):
        geo = lookup[item["geography_code"]]
        if geo["name_ja"] != item["geography_name"] or item["is_city"] != (geo == city):
            raise ValueError("Region mismatch")
        return geo

    if kind == "population_dynamics":
        for item in data["records"]:
            for field in FLOW_FIELDS:
                yield row(lookup[item["geography_code"]], item["period"], field, item[field])
        return
    if kind == "population_ward_monthly":
        basis = data.get("census_basis")
        series = data["series_by_geography"]
        if {s["geography_code"] for s in series} != set(lookup):
            raise ValueError("Incomplete geography coverage")
        for s in series:
            geo = region(s)
            for field in ("population", "households"):
                for day, value in zip(data["dates"], s[field], strict=True):
                    year = basis["year"] if basis and day >= basis["since"] else None
                    yield row(geo, day, field, value, year)
        return
    if kind in ACCOUNTS and data["unit"] != "千円":
        raise ValueError("Unexpected currency unit")
    key = {
        "population_city_annual": "records",
        "population_age_ward": "annual_series",
        "finance_municipal_debt": "annual_by_group",
    }.get(kind, "annual_totals")
    for item in data[key]:
        geo = region(item) if kind == "population_age_ward" else city
        period = f"FY{item['fiscal_year']}" if kind in ACCOUNTS else item["reference_date"]
        for field in FIELDS[kind]:
            yield row(
                geo,
                period,
                field,
                item[field],
                item.get("census_base_year"),
                item.get("is_provisional"),
            )


def create_schema(con, regions=GEOGRAPHIES):
    con.execute((ROOT / "schemas/analytics.sql").read_text())
    con.executemany(
        "INSERT INTO dim_geography VALUES (?,?,?,?,?,?,?)",
        [
            [
                g[k]
                for k in ("id", "code", "name_ja", "level", "parent_id", "valid_from", "valid_to")
            ]
            for g in validate(regions)
        ],
    )


def ingest(con, directory, manifest, slug):
    members = municipality_members(slug)
    slug = members[0]["slug"]
    if manifest.get("municipality_code", members[0]["code"]) != members[0]["code"]:
        raise ValueError("Wrong manifest scope")
    rows = []
    for entry in manifest["datasets"]:
        path = Path(entry["path"])
        kind = path.stem
        if (
            kind not in {*FIELDS, "population_ward_monthly"}
            or path.as_posix() != f"{kind.split('_')[0]}/{kind}.json"
        ):
            raise ValueError(path)
        blob = (directory / path).read_bytes()
        data = json.loads(blob)
        if (
            hashlib.sha256(blob).hexdigest() != entry["sha256"]
            or data["release_id"] != manifest["release_id"]
            or data["dataset_id"] != entry["dataset_id"]
            or entry["status"] != "published"
            or not data["dataset_id"].startswith(slug + "_")
        ):
            raise ValueError(path)
        rows.extend(observations(kind, data, members))
    if not rows:
        raise ValueError("No observations")
    con.execute(
        """INSERT INTO fact_observation
        SELECT r->>0,r->>1,r->>2,r->>3,r->>4,r->>5,r->>6,r->>7,r->>8,r->>9
        FROM (SELECT value AS r FROM json_each(?))""",
        [json.dumps(rows, allow_nan=False)],
    )
    return len(rows)


def build(directory, manifest, slug, output, additional=()):
    output.mkdir(parents=True, exist_ok=True)
    with duckdb.connect() as con:
        create_schema(con)
        count = ingest(con, directory, manifest, slug)
        for extra in additional:
            count += ingest(con, *extra)
        for table in ("dim_geography", "fact_observation"):
            con.table(table).write_parquet(str(output / (table + ".parquet")))
    return count


def current(root, slug):
    pointer = json.loads((root / "current.json").read_bytes())
    rid = pointer["release_id"]
    if (
        not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", rid)
        or pointer["manifest_path"] != f"releases/{rid}/manifest.json"
    ):
        raise ValueError("Invalid release pointer")
    file = root / pointer["manifest_path"]
    manifest = json.loads(file.read_bytes())
    if manifest["release_id"] != rid or manifest["is_fixture"] is not False:
        raise ValueError("Invalid release")
    return file.parent, manifest, slug


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path("data/marts/production"))
    parser.add_argument("--city", default="jp-141003")
    parser.add_argument("--include", nargs=2, action="append", default=[], metavar=("CITY", "ROOT"))
    args = parser.parse_args()
    primary = current(args.root, args.city)
    others = [current(Path(root), slug) for slug, root in args.include]
    if len({municipality_members(item[2])[0]["id"] for item in [primary, *others]}) != 1 + len(
        others
    ):
        raise ValueError("Duplicate municipality")
    output = Path("data/staging/analytics") / primary[1]["release_id"]
    print(build(*primary, output, others), "observations")
