"""Build validated population release JSON artifacts using DuckDB."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import duckdb

from pipelines.common.artifacts import write_json
from pipelines.common.duckdb import insert_rows
from pipelines.common.dynamics import attach_age_bases
from pipelines.common.http import fetch_resource
from pipelines.sources.kanagawa.yokohama.population import (
    CENSUS_BASES,
    CITY_ANNUAL_URL,
    SUIKEI01_INDEX_URL,
    SUIKEI03_INDEX_URL,
    discover_suikei01_urls,
    discover_suikei03_urls,
    parse_age_ward_zip,
    parse_city_annual_csv,
    parse_ward_monthly_csv,
)
from pipelines.sources.kanagawa.yokohama.wards import CITY_CODE, YOKOHAMA_GEOGRAPHIES

from .dynamics import build_dynamics
from .migration import AGES


def _age_group_5y(age_int: int) -> str:
    if age_int >= 100:
        return "100歳以上"
    low = (age_int // 5) * 5
    return f"{low}〜{low + 4}歳"


def aggregate_age_records_with_duckdb(
    con: duckdb.DuckDBPyConnection,
) -> tuple[list[dict], list[dict]]:
    """Aggregate age records into 3-group annual series and latest 5-year city pyramid."""
    # Check for duplicates
    dup_count = con.execute(
        """
        SELECT COUNT(*) FROM (
            SELECT reference_date, geography_code, age_label, COUNT(*) AS c
            FROM age_raw
            GROUP BY 1, 2, 3
            HAVING c > 1
        )
        """
    ).fetchone()[0]
    if dup_count > 0:
        raise ValueError(f"Detected {dup_count} duplicate keys in age_raw")

    summary_rows = con.execute(
        """
        SELECT
            year,
            reference_date,
            geography_code,
            geography_name,
            bool_or(is_city) AS is_city,
            bool_or(is_provisional) AS is_provisional,
            max(census_base_year) AS census_base_year,
            max(CASE WHEN age_label = '総数' THEN total END) AS total_reported,
            max(CASE WHEN age_label = '年齢不詳' THEN total END) AS unknown_age,
            sum(
                CASE
                    WHEN age_label NOT IN ('総数', '年齢不詳')
                     AND CAST(age_label AS INTEGER) BETWEEN 0 AND 14
                    THEN total
                END
            ) AS age_0_14,
            sum(
                CASE
                    WHEN age_label NOT IN ('総数', '年齢不詳')
                     AND CAST(age_label AS INTEGER) BETWEEN 15 AND 64
                    THEN total
                END
            ) AS age_15_64,
            sum(
                CASE
                    WHEN age_label NOT IN ('総数', '年齢不詳')
                     AND CAST(age_label AS INTEGER) >= 65
                    THEN total
                END
            ) AS age_65_plus,
            sum(
                CASE
                    WHEN age_label NOT IN ('総数', '年齢不詳')
                     AND CAST(age_label AS INTEGER) >= 75
                    THEN total
                END
            ) AS age_75_plus,
            sum(CASE WHEN age_label NOT IN ('総数', '年齢不詳') THEN total END) AS known_age_total
        FROM age_raw
        GROUP BY year, reference_date, geography_code, geography_name
        ORDER BY year ASC, geography_code ASC
        """
    ).fetchall()

    annual_series: list[dict] = []
    for row in summary_rows:
        (
            year,
            ref_date,
            geo_code,
            geo_name,
            is_city,
            is_provisional,
            census_base_year,
            total_reported,
            unknown_age,
            age_0_14,
            age_15_64,
            age_65_plus,
            age_75_plus,
            known_age_total,
        ) = row

        aging_rate = (
            round((age_65_plus / known_age_total) * 100.0, 2)
            if (age_65_plus is not None and known_age_total)
            else None
        )
        young_rate = (
            round((age_0_14 / known_age_total) * 100.0, 2)
            if (age_0_14 is not None and known_age_total)
            else None
        )
        working_rate = (
            round((age_15_64 / known_age_total) * 100.0, 2)
            if (age_15_64 is not None and known_age_total)
            else None
        )
        unknown_share = (
            round((unknown_age / total_reported) * 100.0, 2)
            if (unknown_age is not None and total_reported)
            else None
        )
        annual_series.append(
            {
                "year": int(year),
                "reference_date": ref_date,
                "geography_code": geo_code,
                "geography_name": geo_name,
                "is_city": bool(is_city),
                "is_provisional": bool(is_provisional),
                "census_base_year": int(census_base_year),
                "total_reported": int(total_reported) if total_reported is not None else None,
                "unknown_age": int(unknown_age) if unknown_age is not None else None,
                "known_age_total": int(known_age_total) if known_age_total is not None else None,
                "age_0_14": int(age_0_14) if age_0_14 is not None else None,
                "age_15_64": int(age_15_64) if age_15_64 is not None else None,
                "age_65_plus": int(age_65_plus) if age_65_plus is not None else None,
                "age_75_plus": int(age_75_plus) if age_75_plus is not None else None,
                "young_rate_pct": young_rate,
                "working_rate_pct": working_rate,
                "aging_rate_pct": aging_rate,
                "unknown_age_share_pct": unknown_share,
            }
        )

    latest_date = con.execute("SELECT max(reference_date) FROM age_raw").fetchone()[0]
    pyramid_raw = con.execute(
        """
        SELECT
            CAST(age_label AS INTEGER) AS age_int,
            male,
            female,
            total
        FROM age_raw
        WHERE reference_date = ?
          AND geography_code = ?
          AND age_label NOT IN ('総数', '年齢不詳')
        ORDER BY age_int ASC
        """,
        [latest_date, CITY_CODE],
    ).fetchall()

    buckets: dict[str, dict] = {}
    for age_int, male, female, total in pyramid_raw:
        label = _age_group_5y(int(age_int))
        order = min((int(age_int) // 5) * 5, 100)
        if label not in buckets:
            buckets[label] = {
                "age_group": label,
                "sort_order": order,
                "male": 0,
                "female": 0,
                "total": 0,
            }
        if male is not None:
            buckets[label]["male"] += int(male)
        if female is not None:
            buckets[label]["female"] += int(female)
        if total is not None:
            buckets[label]["total"] += int(total)

    pyramid = sorted(buckets.values(), key=lambda x: x["sort_order"])
    return annual_series, pyramid


def population_artifacts(
    release_id: str,
    raw_dir: Path,
    output_dir: Path,
    *,
    refresh: bool = False,
    fetch=fetch_resource,
) -> dict:
    """Fetch official population files, validate/aggregate in DuckDB, and write release JSON."""
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    release_dir = output_dir / "releases" / release_id
    pop_out_dir = release_dir / "population"
    pop_out_dir.mkdir(parents=True, exist_ok=True)

    # 1. City annual trend (jinkosetai-sui.csv)
    city_annual_res = fetch(CITY_ANNUAL_URL, raw_dir / "jinkosetai-sui.csv", refresh=refresh)
    city_annual_rows = parse_city_annual_csv(city_annual_res.content)

    # 2. Ward monthly trend (suikei01)
    suikei01_html = fetch(
        SUIKEI01_INDEX_URL, raw_dir / "suikei01_index.html", refresh=refresh
    ).content.decode("utf-8", errors="replace")
    suikei01_urls = discover_suikei01_urls(suikei01_html)
    ward_monthly_rows: list[dict] = []
    ward_monthly_sources: list[dict[str, str | int]] = []
    for url in suikei01_urls:
        filename = url.rsplit("/", 1)[-1]
        res = fetch(url, raw_dir / "suikei01" / filename, refresh=refresh)
        ward_monthly_sources.append(res.to_audit_dict())
        ward_monthly_rows.extend(parse_ward_monthly_csv(res.content, source_label=filename))

    # 3. Age by ward annual (suikei03)
    suikei03_html = fetch(
        SUIKEI03_INDEX_URL, raw_dir / "suikei03_index.html", refresh=refresh
    ).content.decode("utf-8", errors="replace")
    suikei03_urls = discover_suikei03_urls(suikei03_html)
    age_rows: list[dict] = []
    age_sources: list[dict[str, str | int]] = []
    for url in suikei03_urls:
        filename = url.rsplit("/", 1)[-1]
        res = fetch(url, raw_dir / "suikei03" / filename, refresh=refresh)
        age_sources.append(res.to_audit_dict())
        age_rows.extend(parse_age_ward_zip(res.content, source_label=filename))

    # Load into DuckDB for validation and aggregation
    con = duckdb.connect(":memory:")
    con.execute(
        """
        CREATE TABLE city_annual (
            year INTEGER,
            reference_date VARCHAR,
            era_label VARCHAR,
            households INTEGER,
            population INTEGER
        )
        """
    )
    insert_rows(
        con,
        "city_annual",
        [
            (r["year"], r["reference_date"], r["era_label"], r["households"], r["population"])
            for r in city_annual_rows
        ],
    )

    con.execute(
        """
        CREATE TABLE ward_monthly (
            reference_date VARCHAR,
            geography_code VARCHAR,
            geography_name VARCHAR,
            geography_name_en VARCHAR,
            is_city BOOLEAN,
            area_km2 DOUBLE,
            households INTEGER,
            population_total INTEGER,
            population_male INTEGER,
            population_female INTEGER,
            persons_per_household DOUBLE,
            density_per_km2 DOUBLE,
            mom_household_change INTEGER,
            mom_population_change INTEGER
        )
        """
    )
    insert_rows(
        con,
        "ward_monthly",
        [
            (
                r["reference_date"],
                r["geography_code"],
                r["geography_name"],
                r["geography_name_en"],
                r["is_city"],
                r["area_km2"],
                r["households"],
                r["population_total"],
                r["population_male"],
                r["population_female"],
                r["persons_per_household"],
                r["density_per_km2"],
                r["mom_household_change"],
                r["mom_population_change"],
            )
            for r in ward_monthly_rows
        ],
    )

    # Validate no duplicates in ward_monthly
    dup_monthly = con.execute(
        """
        SELECT COUNT(*) FROM (
            SELECT reference_date, geography_code, COUNT(*) AS c
            FROM ward_monthly
            GROUP BY 1, 2
            HAVING c > 1
        )
        """
    ).fetchone()[0]
    if dup_monthly > 0:
        raise ValueError(f"Detected {dup_monthly} duplicate keys in ward_monthly")

    # Validate city total matches sum of 18 wards on the latest month
    latest_month = con.execute("SELECT max(reference_date) FROM ward_monthly").fetchone()[0]
    city_pop_latest, ward_sum_latest, ward_count_latest = con.execute(
        """
        SELECT
            max(CASE WHEN is_city THEN population_total END),
            sum(CASE WHEN NOT is_city THEN population_total END),
            count(CASE WHEN NOT is_city THEN 1 END)
        FROM ward_monthly
        WHERE reference_date = ?
        """,
        [latest_month],
    ).fetchone()
    expected_wards = len(YOKOHAMA_GEOGRAPHIES) - 1
    if ward_count_latest != expected_wards:
        raise ValueError(
            f"Expected {expected_wards} wards, {latest_month}, got {ward_count_latest}"
        )
    if city_pop_latest != ward_sum_latest:
        raise ValueError(
            f"City total mismatch on {latest_month}: "
            f"city={city_pop_latest}, sum_wards={ward_sum_latest}"
        )

    # Compute YoY comparison for latest month vs 12 months earlier
    latest_date_obj = datetime.strptime(latest_month, "%Y-%m-%d").date()
    prev_year_month = f"{latest_date_obj.year - 1:04d}-{latest_date_obj.month:02d}-01"
    basis = CENSUS_BASES["monthly"]
    if not basis["since"] <= latest_month <= basis["verifiedThrough"]:
        raise ValueError(f"Verify suikei01 census basis for {latest_month} before publication")
    if prev_year_month < basis["since"]:
        prev_year_month = None
    latest_summary_rows = con.execute(
        """
        SELECT
            curr.geography_code,
            curr.geography_name,
            curr.geography_name_en,
            curr.is_city,
            curr.area_km2,
            curr.households,
            curr.population_total,
            curr.population_male,
            curr.population_female,
            curr.persons_per_household,
            curr.density_per_km2,
            curr.mom_household_change,
            curr.mom_population_change,
            prev.population_total AS prev_year_population,
            curr.population_total - prev.population_total AS yoy_population_change,
            CASE
                WHEN prev.population_total IS NOT NULL AND prev.population_total > 0
                THEN round(
                    (CAST(curr.population_total - prev.population_total AS DOUBLE)
                     / prev.population_total) * 100.0,
                    2
                )
                ELSE NULL
            END AS yoy_population_change_pct
        FROM ward_monthly curr
        LEFT JOIN ward_monthly prev
          ON prev.geography_code = curr.geography_code
         AND prev.reference_date = ?
        WHERE curr.reference_date = ?
        ORDER BY curr.geography_code ASC
        """,
        [prev_year_month, latest_month],
    ).fetchall()

    latest_summary = [
        {
            "geography_code": r[0],
            "geography_name": r[1],
            "geography_name_en": r[2],
            "is_city": bool(r[3]),
            "display_order": YOKOHAMA_GEOGRAPHIES[r[0]].display_order,
            "area_km2": r[4],
            "households": int(r[5]) if r[5] is not None else None,
            "population_total": int(r[6]) if r[6] is not None else None,
            "population_male": int(r[7]) if r[7] is not None else None,
            "population_female": int(r[8]) if r[8] is not None else None,
            "persons_per_household": r[9],
            "density_per_km2": r[10],
            "mom_household_change": int(r[11]) if r[11] is not None else None,
            "mom_population_change": int(r[12]) if r[12] is not None else None,
            "prev_year_date": prev_year_month if r[13] is not None else None,
            "yoy_population_change": int(r[14]) if r[14] is not None else None,
            "yoy_population_change_pct": float(r[15]) if r[15] is not None else None,
        }
        for r in latest_summary_rows
    ]
    latest_summary.sort(key=lambda x: x["display_order"])

    # Monthly series grouped by geography code for compact JSON delivery
    monthly_series_rows = con.execute(
        """
        SELECT geography_code, reference_date, population_total, households
        FROM ward_monthly
        ORDER BY geography_code ASC, reference_date ASC
        """
    ).fetchall()
    monthly_dates = sorted({r[1] for r in monthly_series_rows})
    date_index = {d: i for i, d in enumerate(monthly_dates)}
    series_by_geo: dict[str, dict] = {}
    for geo_code, ref_date, pop, hh in monthly_series_rows:
        if geo_code not in series_by_geo:
            entry = YOKOHAMA_GEOGRAPHIES[geo_code]
            series_by_geo[geo_code] = {
                "geography_code": geo_code,
                "geography_name": entry.name_ja,
                "is_city": entry.is_city,
                "population": [None] * len(monthly_dates),
                "households": [None] * len(monthly_dates),
            }
        idx = date_index[ref_date]
        series_by_geo[geo_code]["population"][idx] = int(pop) if pop is not None else None
        series_by_geo[geo_code]["households"][idx] = int(hh) if hh is not None else None

    # Load age_raw into DuckDB
    con.execute(
        """
        CREATE TABLE age_raw (
            year INTEGER,
            reference_date VARCHAR,
            geography_code VARCHAR,
            geography_name VARCHAR,
            is_city BOOLEAN,
            age_label VARCHAR,
            total INTEGER,
            male INTEGER,
            female INTEGER,
            is_provisional BOOLEAN,
            census_base_year INTEGER
        )
        """
    )
    insert_rows(
        con,
        "age_raw",
        [
            (
                r["year"],
                r["reference_date"],
                r["geography_code"],
                r["geography_name"],
                r["is_city"],
                r["age_label"],
                r["total"],
                r["male"],
                r["female"],
                r["is_provisional"],
                r["census_base_year"],
            )
            for r in age_rows
        ],
    )
    age_annual_series, age_pyramid_latest = aggregate_age_records_with_duckdb(con)
    latest_age_date = max(r["reference_date"] for r in age_annual_series)
    con.close()

    # Build JSON payloads with full provenance metadata
    city_annual_payload = {
        "dataset_id": "yokohama_population_household_annual_city",
        "release_id": release_id,
        "municipality_code": CITY_CODE,
        "generated_at": generated_at,
        "source_name": "横浜市 政策経営局 統計情報課「人口と世帯数の推移」",
        "source_url": "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/opendata/jinko-setai-suii.html",
        "source_last_updated": None,
        "source_fetched_at": city_annual_res.fetched_at,
        "license_id": "CC-BY-4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        "geography_level": "city",
        "period": (
            f"{city_annual_rows[0]['reference_date']}..{city_annual_rows[-1]['reference_date']}"
        ),
        "unit": {"population": "人", "households": "世帯"},
        "limitations": [
            "各年1月1日現在の横浜市全域の数値です（行政区別・年齢別の内訳は含まれません）。",
            "1889年以降の市域拡張（周辺町村の編入）および調査基準変遷を含みます。",
        ],
        "records": city_annual_rows,
    }

    ward_monthly_payload = {
        "dataset_id": "yokohama_population_household_monthly_ward",
        "release_id": release_id,
        "municipality_code": CITY_CODE,
        "generated_at": generated_at,
        "source_name": "横浜市 政策経営局 統計情報課「男女別人口及び世帯数－行政区」",
        "source_url": SUIKEI01_INDEX_URL,
        "source_last_updated": None,
        "source_fetched_at": max(s["fetched_at"] for s in ward_monthly_sources),
        "license_id": "CC-BY-4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        "geography_level": "ward",
        "period": f"{monthly_dates[0]}..{monthly_dates[-1]}",
        "latest_date": latest_month,
        "census_basis": {"year": basis["year"], "since": basis["since"]},
        "file_count": len(suikei01_urls),
        "unit": {
            "population": "人",
            "households": "世帯",
            "area_km2": "平方キロメートル",
            "density_per_km2": "人/平方キロメートル",
        },
        "limitations": [
            "国勢調査結果を基礎とした「推計人口」であり、住民基本台帳人口とは一致しません。",
            "2025年10月〜2026年9月分は2025年国勢調査確定値を基礎に遡及改定済み（2026年10月7日更新）。",
        ],
        "dates": monthly_dates,
        "latest_summary": latest_summary,
        "series_by_geography": sorted(
            series_by_geo.values(),
            key=lambda x: YOKOHAMA_GEOGRAPHIES[x["geography_code"]].display_order,
        ),
    }

    # 月次の最新基準を過去の元日に遡って適用しない。
    bases = {**basis["history"], basis["since"]: basis["year"]}

    def monthly_basis_at(date):
        return bases.get(max((start for start in bases if start <= date), default=""))

    attach_age_bases(age_annual_series, AGES, age_rows, ward_monthly_payload, monthly_basis_at)
    age_ward_payload = {
        "migration_ages": AGES,
        "dataset_id": "yokohama_population_by_age_annual_ward",
        "release_id": release_id,
        "municipality_code": CITY_CODE,
        "generated_at": generated_at,
        "source_name": "横浜市 政策経営局 統計情報課「年齢、男女別人口－行政区」",
        "source_url": SUIKEI03_INDEX_URL,
        "source_last_updated": None,
        "source_fetched_at": max(s["fetched_at"] for s in age_sources),
        "license_id": "CC-BY-4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        "geography_level": "ward",
        "period": f"{age_annual_series[0]['reference_date']}..{latest_age_date}",
        "latest_date": latest_age_date,
        "latest_is_provisional": any(
            r["is_provisional"] for r in age_annual_series if r["reference_date"] == latest_age_date
        ),
        "latest_census_base_year": max(
            r["census_base_year"]
            for r in age_annual_series
            if r["reference_date"] == latest_age_date
        ),
        "file_count": len(suikei03_urls),
        "unit": {"population": "人", "rate": "%"},
        "aging_rate_definition": "（65歳以上人口 ÷ 年齢不詳を除く年齢確定人口合計）× 100",
        "limitations": [
            "年齢別人口は月次推計人口と国勢調査の基準年や改定時期が異なる場合があります。各年の基準年と暫定値の区別をご確認ください。",
            "国勢調査由来の「年齢不詳」行が存在するため、高齢化率・年少人口比率・生産年齢人口比率は「年齢不詳を除く年齢確定人口合計」を分母として算出し、年齢不詳人数も併記しています。",
        ],
        "annual_series": age_annual_series,
        "pyramid_latest_city": age_pyramid_latest,
    }

    city_bytes, city_sha = write_json(
        pop_out_dir / "population_city_annual.json", city_annual_payload
    )
    monthly_bytes, monthly_sha = write_json(
        pop_out_dir / "population_ward_monthly.json", ward_monthly_payload
    )
    age_bytes, age_sha = write_json(pop_out_dir / "population_age_ward.json", age_ward_payload)

    manifest = {
        "release_id": release_id,
        "schema_version": "1.0",
        "generated_at": generated_at,
        "is_fixture": False,
        "description": (
            "Verified official population datasets built with Python + DuckDB "
            "from City of Yokohama Open Data (CC BY 4.0)."
        ),
        "datasets": [
            {
                "dataset_id": "yokohama_population_household_annual_city",
                "domain": "population",
                "path": "population/population_city_annual.json",
                "format": "json",
                "schema_version": "1.0",
                "source_url": city_annual_payload["source_url"],
                "license_id": "CC-BY-4.0",
                "period": city_annual_payload["period"],
                "geography_level": ["city"],
                "row_count": len(city_annual_rows),
                "size_bytes": city_bytes,
                "sha256": city_sha,
                "source_files": [city_annual_res.to_audit_dict()],
                "status": "published",
            },
            {
                "dataset_id": "yokohama_population_household_monthly_ward",
                "domain": "population",
                "path": "population/population_ward_monthly.json",
                "format": "json",
                "schema_version": "1.0",
                "source_url": SUIKEI01_INDEX_URL,
                "license_id": "CC-BY-4.0",
                "period": ward_monthly_payload["period"],
                "geography_level": ["city", "ward"],
                "row_count": len(ward_monthly_rows),
                "size_bytes": monthly_bytes,
                "sha256": monthly_sha,
                "source_files": ward_monthly_sources,
                "status": "published",
            },
            {
                "dataset_id": "yokohama_population_by_age_annual_ward",
                "domain": "population",
                "path": "population/population_age_ward.json",
                "format": "json",
                "schema_version": "1.1",
                "source_url": SUIKEI03_INDEX_URL,
                "license_id": "CC-BY-4.0",
                "period": age_ward_payload["period"],
                "geography_level": ["city", "ward"],
                "row_count": len(age_annual_series),
                "size_bytes": age_bytes,
                "sha256": age_sha,
                "source_files": age_sources,
                "status": "published",
            },
        ],
    }

    manifest["datasets"].append(
        build_dynamics(raw_dir, pop_out_dir, release_id, generated_at, fetch, refresh)
    )
    return manifest
