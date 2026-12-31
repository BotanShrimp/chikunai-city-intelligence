"""Parsers and URL discoverers for City of Yokohama population open data (CC BY 4.0)."""

from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from datetime import date
from pathlib import Path
from urllib.parse import urljoin

from pipelines.sources.kanagawa.yokohama.wards import validate_geography_code

CENSUS_BASES = json.loads(
    (
        Path(__file__).resolve().parents[4]
        / "schemas/datasets/kanagawa/yokohama/population-bases.json"
    ).read_text()
)


def age_basis(year: int) -> dict:
    matches = [b for b in CENSUS_BASES["age"] if b["from"] <= year <= b["through"]]
    if len(matches) != 1:
        raise ValueError(f"Verify age census basis for {year} in suikei03 before publication")
    return matches[0]


MISSING_MARKERS = frozenset({"", "-", "―", "…", "...", "x", "X", "*"})

CITY_ANNUAL_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "opendata/jinko-setai-suii.files/jinkosetai-sui.csv"
)
SUIKEI01_INDEX_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "opendata/suikei01.html"
)
SUIKEI03_INDEX_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "opendata/suikei03.html"
)


def _decode_csv(raw_bytes: bytes) -> str:
    try:
        return raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw_bytes.decode("cp932")


def _normalize_header(header: str) -> str:
    """Normalize full-width/half-width brackets, slashes, and digits in CSV headers."""
    text = header.strip()
    trans = str.maketrans(
        {
            "［": "[",
            "］": "]",
            "／": "/",
            "１": "1",
            "（": "(",
            "）": ")",
            "　": "",
            " ": "",
        }
    )
    return text.translate(trans)


def _parse_optional_int(raw: str, field_name: str, row_context: str) -> int | None:
    cleaned = raw.strip().replace(",", "")
    if cleaned in MISSING_MARKERS:
        return None
    try:
        return int(cleaned)
    except ValueError as exc:
        raise ValueError(f"Invalid integer for {field_name} ({raw!r}) in {row_context}") from exc


def _parse_optional_float(raw: str, field_name: str, row_context: str) -> float | None:
    cleaned = raw.strip().replace(",", "")
    if cleaned in MISSING_MARKERS:
        return None
    try:
        return float(cleaned)
    except ValueError as exc:
        raise ValueError(f"Invalid float for {field_name} ({raw!r}) in {row_context}") from exc


def _normalize_iso_date(raw: str) -> str:
    """Normalize 'YYYY-MM-DD' and 'YYYY/M/D' to ISO 'YYYY-MM-DD'."""
    cleaned = raw.strip().replace("/", "-")
    parts = cleaned.split("-")
    if len(parts) != 3:
        raise ValueError(f"Unrecognized date format: {raw!r}")
    year, month, day = (int(p) for p in parts)
    return date(year, month, day).isoformat()


def parse_city_annual_csv(raw_bytes: bytes) -> list[dict]:
    """Parse jinkosetai-sui.csv (1889–present annual city totals)."""
    text = _decode_csv(raw_bytes)
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("Empty CSV header in city annual population file")

    header_map = {h: _normalize_header(h) for h in reader.fieldnames}
    rows: list[dict] = []
    seen_years: set[int] = set()

    for idx, raw_row in enumerate(reader, start=2):
        norm = {header_map[k]: (v or "") for k, v in raw_row.items() if k is not None}
        year_raw = norm.get("年(西暦)", "").strip()
        if not year_raw:
            continue
        year = int(year_raw)
        if year in seen_years:
            raise ValueError(f"Duplicate year detected in city annual population CSV: {year}")
        seen_years.add(year)

        ctx = f"city_annual row {idx} (year={year})"
        rows.append(
            {
                "year": year,
                "reference_date": f"{year}-01-01",
                "era_label": norm.get("年(和暦)", "").strip(),
                "households": _parse_optional_int(norm.get("世帯数[世帯]", ""), "households", ctx),
                "population": _parse_optional_int(norm.get("人口[人]", ""), "population", ctx),
            }
        )

    if not rows:
        raise ValueError("No data rows parsed from city annual population CSV")
    return sorted(rows, key=lambda r: r["year"])


def discover_suikei01_urls(index_html: str) -> list[str]:
    """Extract all monthly ward population CSV URLs from suikei01.html."""
    matches = re.findall(r'href="(suikei01\.files/e1yokohama\d{4}\.csv)"', index_html)
    unique = sorted(set(matches))
    if not unique:
        raise ValueError("No suikei01 monthly CSV links discovered")
    return [urljoin(SUIKEI01_INDEX_URL, rel) for rel in unique]


def parse_ward_monthly_csv(raw_bytes: bytes, source_label: str = "") -> list[dict]:
    """Parse one monthly suikei01 CSV file (Yokohama city + 18 wards)."""
    text = _decode_csv(raw_bytes)
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError(f"Empty CSV header in {source_label or 'ward monthly CSV'}")

    header_map = {h: _normalize_header(h) for h in reader.fieldnames}
    rows: list[dict] = []
    seen_keys: set[tuple[str, str]] = set()

    for idx, raw_row in enumerate(reader, start=2):
        norm = {header_map[k]: (v or "") for k, v in raw_row.items() if k is not None}
        date_raw = norm.get("年月日", "").strip()
        code_raw = norm.get("全国地方公共団体コード", "").strip()
        name_raw = norm.get("市区名", "").strip()
        if not date_raw and not code_raw:
            continue

        ref_date = _normalize_iso_date(date_raw)
        geo = validate_geography_code(code_raw, name_raw)
        key = (ref_date, geo.code)
        if key in seen_keys:
            raise ValueError(f"Duplicate (date, code) key {key} in {source_label or 'CSV'}")
        seen_keys.add(key)

        ctx = f"{source_label} row {idx} ({ref_date}, {geo.code})"
        rows.append(
            {
                "reference_date": ref_date,
                "geography_code": geo.code,
                "geography_name": geo.name_ja,
                "geography_name_en": geo.name_en,
                "is_city": geo.is_city,
                "area_km2": _parse_optional_float(
                    norm.get("面積[平方キロメートル]", ""), "area_km2", ctx
                ),
                "households": _parse_optional_int(norm.get("世帯数[世帯]", ""), "households", ctx),
                "population_total": _parse_optional_int(
                    norm.get("人口総数[人]", ""), "population_total", ctx
                ),
                "population_male": _parse_optional_int(
                    norm.get("男[人]", ""), "population_male", ctx
                ),
                "population_female": _parse_optional_int(
                    norm.get("女[人]", ""), "population_female", ctx
                ),
                "persons_per_household": _parse_optional_float(
                    norm.get("1世帯当たり人員[人]", ""), "persons_per_household", ctx
                ),
                "density_per_km2": _parse_optional_float(
                    norm.get("人口密度[人/平方キロメートル]", ""), "density_per_km2", ctx
                ),
                "mom_household_change": _parse_optional_int(
                    norm.get("届出による前月比増減の世帯数[世帯]", ""),
                    "mom_household_change",
                    ctx,
                ),
                "mom_population_change": _parse_optional_int(
                    norm.get("届出による前月比増減の人口[人]", ""),
                    "mom_population_change",
                    ctx,
                ),
            }
        )

    if not rows:
        raise ValueError(f"No data rows parsed from {source_label or 'ward monthly CSV'}")
    return rows


def discover_suikei03_urls(index_html: str) -> list[str]:
    """Extract all annual age-by-ward ZIP URLs from suikei03.html."""
    matches = re.findall(r'href="(suikei03\.files/e3yokohama\d{4}\.zip)"', index_html)
    unique = sorted(set(matches))
    if not unique:
        raise ValueError("No suikei03 annual ZIP links discovered")
    return [urljoin(SUIKEI03_INDEX_URL, rel) for rel in unique]


def parse_age_ward_zip(raw_bytes: bytes, source_label: str = "") -> list[dict]:
    """Parse one suikei03 ZIP archive containing city total + 18 ward CSV files."""
    rows: list[dict] = []
    seen_keys: set[tuple[str, str, str]] = set()

    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        csv_names = sorted(name for name in zf.namelist() if name.lower().endswith(".csv"))
        if not csv_names:
            raise ValueError(f"No CSV entries found in ZIP {source_label}")

        for entry_name in csv_names:
            text = _decode_csv(zf.read(entry_name))
            reader = csv.DictReader(io.StringIO(text))
            if not reader.fieldnames:
                raise ValueError(f"Empty CSV header in {source_label}:{entry_name}")
            header_map = {h: _normalize_header(h) for h in reader.fieldnames}

            for idx, raw_row in enumerate(reader, start=2):
                norm = {header_map[k]: (v or "") for k, v in raw_row.items() if k is not None}
                date_raw = norm.get("年月日", "").strip()
                code_raw = norm.get("全国地方公共団体コード", "").strip()
                name_raw = norm.get("市区名", "").strip()
                age_label = norm.get("年齢[歳]", "").strip()
                if not date_raw and not code_raw:
                    continue

                ref_date = _normalize_iso_date(date_raw)
                geo = validate_geography_code(code_raw, name_raw)
                key = (ref_date, geo.code, age_label)
                if key in seen_keys:
                    raise ValueError(
                        f"Duplicate age record key {key} in {source_label}:{entry_name}"
                    )
                seen_keys.add(key)

                year = int(ref_date[:4])
                basis = age_basis(year)
                is_provisional = basis["provisional"]
                census_base_year = basis["year"]

                ctx = f"{source_label}:{entry_name} row {idx} ({key})"
                rows.append(
                    {
                        "year": year,
                        "reference_date": ref_date,
                        "geography_code": geo.code,
                        "geography_name": geo.name_ja,
                        "is_city": geo.is_city,
                        "age_label": age_label,
                        "total": _parse_optional_int(norm.get("人口総数[人]", ""), "total", ctx),
                        "male": _parse_optional_int(norm.get("男[人]", ""), "male", ctx),
                        "female": _parse_optional_int(norm.get("女[人]", ""), "female", ctx),
                        "is_provisional": is_provisional,
                        "census_base_year": census_base_year,
                    }
                )

    if not rows:
        raise ValueError(f"No rows parsed from ZIP {source_label}")
    return rows
