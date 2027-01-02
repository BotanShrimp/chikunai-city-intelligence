"""Validate source permissions, audit data and outputs independently of publication."""

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

from pipelines.common.dynamics import annual_flows, validate_migration
from pipelines.common.geography import municipality_members


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_id(rid):
    require(re.fullmatch(r"[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}", rid), "Invalid production release ID")


def verify_bytes(blob, info):
    require(
        len(blob) > 0
        and len(blob) == info["size_bytes"]
        and hashlib.sha256(blob).hexdigest() == info["sha256"],
        f"Integrity error: {info.get('path') or info.get('url')}",
    )


def validate_sources(ds, registry, raw, *, adapter):
    name = ds["dataset_id"]
    names = adapter.source_groups.get(name, (name,))
    require(
        ds.get("source_dataset_ids", list(names)) == list(names),
        f"Source dataset IDs: {name}",
    )
    sources = ds["source_files"]
    require(sources and len({s["url"] for s in sources}) == len(sources), name)
    remaining = {s["url"] for s in sources}
    for key in names:
        entry = registry[key]
        require(
            entry["status"] == "verified"
            and entry["redistribution_allowed"] is True
            and entry["transformation_allowed"] is True
            and entry["license_id"] == ds["license_id"] == adapter.license_id
            and entry["portal_url"] == ds["source_url"],
            f"License/source: {key}",
        )
        pattern = (
            re.escape(entry["resource_url_pattern"])
            .replace(r"\{FLOWFILE\}", r"(?:20[0-9]{2}\.zip|20[0-9]{4}\.csv)")
            .replace(r"\{YYMM\}", r"[0-9]{4}")
            .replace(r"\{YY\}", r"[0-9]{2}")
        )
        matches = {url for url in remaining if re.fullmatch(pattern, url)}
        require(matches, f"Missing source: {key}")
        remaining -= matches
        # 旧公開版には年齢表がない。新しい原資料も台帳に登録したURLだけ許可する。
        if annual := entry.get("annual_age_format"):
            pattern = (
                re.escape(annual["portal_url"] + annual["resource_url_pattern"])
                .replace(r"\{ERA\}", r"[hr][0-9]+")
                .replace(r"\{YY\}", r"[0-9]{2}")
                .replace(r"\{TABLE\}", r"[678]")
            )
            remaining = {url for url in remaining if not re.fullmatch(pattern, url)}
    require(not remaining, f"Unexpected source: {name}")
    for source in sources:
        datetime.fromisoformat(source["fetched_at"])
        if raw is not None:
            verify_bytes(raw[Path(source["url"]).name].read_bytes(), source)


def raw_files(root, domains):
    result = {}
    for domain in domains:
        for path in (root / domain).rglob("*"):
            if path.is_file():
                if path.name in result:
                    raise ValueError(f"Ambiguous source file: {path.name}")
                result[path.name] = path
    return result


def validate_dataset(ds, blob, rid, registry, raw, *, adapter):
    path = ds["path"]
    name, field = adapter.datasets[path]
    members = municipality_members(adapter.geography_id)
    owner = members[0]
    require(
        ds["dataset_id"] == owner["slug"] + "_" + name
        and ds["domain"] == path.split("/")[0]
        and ds["status"] == "published"
        and ds["format"] == "json",
        path,
    )
    validate_sources(ds, registry, raw, adapter=adapter)
    verify_bytes(blob, ds)
    data = json.loads(blob)
    require(
        data["release_id"] == rid
        and data.get("municipality_code", owner["code"]) == owner["code"]
        and data.get("is_fixture", False) is False
        and all(ds[k] == data[k] for k in ("dataset_id", "license_id", "source_url", "period")),
        path,
    )
    if "file_count" in data:
        require(len(ds["source_files"]) == data["file_count"], path)
    rows = len(data[field])
    if name == "population_dynamics":
        records = data["records"]
        periods = {r["period"] for r in records}
        codes = {m["code"] for m in members}
        require(
            {r["geography_code"] for r in records} == codes
            and rows == len(periods) * len(codes)
            and data["annual"] == annual_flows(records, has_wards=len(members) > 1),
            f"Incomplete coverage or invalid calendar totals: {path}",
        )
        spec = registry[ds["dataset_id"]].get("annual_age_format")
        books = [s for s in ds["source_files"] if spec and s["url"].startswith(spec["portal_url"])]
        if books or "migration" in data:
            migration = data["migration"]
            years = {r["period"] for r in migration["records"]}
            require(
                spec
                and migration["source_url"] == spec["portal_url"]
                and len(books) == spec["tables_per_year"] * len(years),
                path,
            )
            validate_migration(migration, data["annual"], owner["code"], codes)
    if name == "population_by_age_annual_ward" and ds.get("schema_version") == "1.1":
        # 過去版ではこの系列がない。新しい版では保留と欠落を区別する。
        ages = data["migration_ages"]
        for record in data[field]:
            counts = record["migration_population"]
            if counts is None:
                continue
            require(
                len(counts) == len(ages)
                and all(n is None or (type(n) is int and n >= 0) for n in counts),
                path,
            )
            if None not in counts:
                require(sum(counts) == record["known_age_total"], path)
    if field == "dates":
        series = data["series_by_geography"]
        require(
            len(series) == len(members)
            and {s["geography_code"] for s in series} == {g["code"] for g in members}
            and all(len(s["population"]) == len(s["households"]) == rows for s in series),
            path,
        )
        if "latest_summary" in data or "latest_date" in data:
            summary = {r["geography_code"]: r for r in data["latest_summary"]}
            require(
                data["latest_date"] == max(data["dates"]) == data["dates"][-1]
                and len(summary) == len(data["latest_summary"]) == len(series)
                and all(
                    s["geography_code"] in summary
                    and summary[s["geography_code"]]["population_total"] == s["population"][-1]
                    and summary[s["geography_code"]]["households"] == s["households"][-1]
                    for s in series
                ),
                f"Monthly summary and latest series disagree: {path}",
            )
        rows *= len(series)
    require(rows == ds["row_count"] > 0, path)
    return data
