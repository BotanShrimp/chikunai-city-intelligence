"""Unit tests for Yokohama population parsers and DuckDB aggregation."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import duckdb
import pytest

from pipelines.sources.kanagawa.yokohama.build_population_release import (
    aggregate_age_records_with_duckdb,
)
from pipelines.sources.kanagawa.yokohama.population import (
    parse_age_ward_zip,
    parse_city_annual_csv,
    parse_ward_monthly_csv,
)

FIXTURE_DIR = Path(__file__).resolve().parents[2] / "data" / "fixtures" / "population"


def test_city_annual_preserves_missing_as_none() -> None:
    raw = (FIXTURE_DIR / "city_annual_sample.csv").read_bytes()
    rows = parse_city_annual_csv(raw)
    assert len(rows) == 2
    assert rows[0]["year"] == 2025
    assert rows[0]["households"] == 1819315
    assert rows[1]["year"] == 2026
    assert rows[1]["households"] is None
    assert rows[1]["population"] == 3752321


def test_city_annual_rejects_duplicate_years() -> None:
    dup_csv = (
        "年（和暦）,年（西暦）,世帯数［世帯］,人口［人］\n令和7,2025,100,200\n令和7,2025,101,201\n"
    ).encode("utf-8-sig")
    with pytest.raises(ValueError, match="Duplicate year"):
        parse_city_annual_csv(dup_csv)


def test_ward_monthly_normalizes_2014_and_2026_formats() -> None:
    rows_2014 = parse_ward_monthly_csv(
        (FIXTURE_DIR / "ward_monthly_2014_sample.csv").read_bytes(),
        source_label="2014",
    )
    rows_2026 = parse_ward_monthly_csv(
        (FIXTURE_DIR / "ward_monthly_2026_sample.csv").read_bytes(),
        source_label="2026",
    )
    assert rows_2014[0]["reference_date"] == "2014-06-01"
    assert rows_2014[0]["density_per_km2"] == 8522.0
    assert rows_2014[1]["geography_code"] == "141011"

    assert rows_2026[0]["reference_date"] == "2026-12-01"
    assert rows_2026[0]["density_per_km2"] == 8563.0
    assert rows_2026[1]["geography_name"] == "保土ケ谷区"


def test_ward_monthly_rejects_unknown_geography_code() -> None:
    bad_csv = (
        "年月日,全国地方公共団体コード,市区名,面積［平方キロメートル］,世帯数［世帯］,"
        "人口総数［人］,男［人］,女［人］,１世帯当たり人員［人］,"
        "人口密度［人／平方キロメートル］,届出による前月比増減の世帯数［世帯］,"
        "届出による前月比増減の人口［人］\n"
        "2026/12/1,999999,架空区,10.0,100,200,100,100,2.0,20,0,0\n"
    ).encode("utf-8-sig")
    with pytest.raises(ValueError, match="Unknown Yokohama geography code"):
        parse_ward_monthly_csv(bad_csv)


def test_age_aggregation_excludes_unknown_age_from_denominator_and_retains_it() -> None:
    csv_body = (
        "年月日,全国地方公共団体コード,市区名,年齢［歳］,人口総数［人］,男［人］,女［人］\n"
        "2026-01-01,141003,横浜市,総数,1100,550,550\n"
        "2026-01-01,141003,横浜市,0,100,50,50\n"
        "2026-01-01,141003,横浜市,30,600,300,300\n"
        "2026-01-01,141003,横浜市,70,250,120,130\n"
        "2026-01-01,141003,横浜市,100,50,20,30\n"
        "2026-01-01,141003,横浜市,年齢不詳,100,60,40\n"
    ).encode("utf-8-sig")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("e3yokohama.csv", csv_body)

    rows = parse_age_ward_zip(buf.getvalue(), source_label="sample.zip")
    assert all(r["is_provisional"] is True for r in rows)
    assert all(r["census_base_year"] == 2020 for r in rows)

    con = duckdb.connect(":memory:")
    con.execute(
        """
        CREATE TABLE age_raw (
            year INTEGER, reference_date VARCHAR, geography_code VARCHAR,
            geography_name VARCHAR, is_city BOOLEAN, age_label VARCHAR,
            total INTEGER, male INTEGER, female INTEGER,
            is_provisional BOOLEAN, census_base_year INTEGER
        )
        """
    )
    con.executemany(
        "INSERT INTO age_raw VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
            for r in rows
        ],
    )
    series, pyramid = aggregate_age_records_with_duckdb(con)
    assert len(series) == 1
    city = series[0]
    assert city["total_reported"] == 1100
    assert city["unknown_age"] == 100
    assert city["known_age_total"] == 1000
    assert city["age_65_plus"] == 300
    assert city["aging_rate_pct"] == 30.0
    assert city["unknown_age_share_pct"] == 9.09
    assert any(b["age_group"] == "100歳以上" and b["total"] == 50 for b in pyramid)


def test_fetch_resource_records_sha256_and_metadata_from_cache(tmp_path: Path) -> None:
    import hashlib

    from pipelines.common.http import fetch_resource

    sample_bytes = b"year,value\n2026,42\n"
    cache_file = tmp_path / "sample.csv"
    cache_file.write_bytes(sample_bytes)

    res = fetch_resource("https://example.com/sample.csv", cache_file, refresh=False)
    audit = res.to_audit_dict()

    assert audit["url"] == "https://example.com/sample.csv"
    assert audit["size_bytes"] == len(sample_bytes)
    assert audit["sha256"] == hashlib.sha256(sample_bytes).hexdigest()
    assert isinstance(audit["fetched_at"], str)
    assert audit["fetched_at"].endswith("Z")


def test_reviewed_age_basis():
    from pipelines.sources.kanagawa.yokohama.population import age_basis

    assert age_basis(2026)["year"] == 2020
    assert age_basis(2026)["provisional"]
    assert not age_basis(2025)["provisional"]
    with pytest.raises(ValueError, match="Verify"):
        age_basis(9999)
