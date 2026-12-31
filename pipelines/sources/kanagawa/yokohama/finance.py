"""Parsers for City of Yokohama Statistical Yearbook Ch.19 Finance CSVs (CC BY 4.0)."""

from __future__ import annotations

import csv
import io

MISSING_MARKERS = frozenset({"", "-", "―", "…", "...", "x", "X", "*"})

TOKEISHO_19_PORTAL_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/tokeisho/19.html"
)
GENERAL_REVENUE_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "tokeisho/19.files/t190201.csv"
)
GENERAL_EXPENDITURE_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "tokeisho/19.files/t190202.csv"
)
ORDINARY_REVENUE_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "tokeisho/19.files/t190501.csv"
)
ORDINARY_EXPENDITURE_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "tokeisho/19.files/t190502.csv"
)
MUNICIPAL_DEBT_URL = (
    "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/"
    "tokeisho/19.files/t190701.csv"
)


def _decode_csv(raw_bytes: bytes) -> str:
    try:
        return raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw_bytes.decode("cp932")


def _parse_optional_float(raw: str, field_name: str, row_context: str) -> float | None:
    cleaned = raw.strip().replace(",", "")
    if cleaned in MISSING_MARKERS:
        return None
    try:
        return float(cleaned)
    except ValueError as exc:
        raise ValueError(f"Invalid number for {field_name} ({raw!r}) in {row_context}") from exc


def _parse_fiscal_year(raw: str, row_context: str) -> int:
    cleaned = raw.strip()
    try:
        year = int(cleaned)
    except ValueError as exc:
        raise ValueError(f"Invalid fiscal year ({raw!r}) in {row_context}") from exc
    if year < 1900 or year > 2100:
        raise ValueError(f"Fiscal year out of range ({year}) in {row_context}")
    return year


def parse_general_revenue_csv(raw_bytes: bytes) -> list[dict]:
    """Parse t190201.csv (Yokohama General Account revenue, FY2000–present)."""
    reader = csv.DictReader(io.StringIO(_decode_csv(raw_bytes)))
    if not reader.fieldnames:
        raise ValueError("Empty CSV header in t190201.csv")

    rows: list[dict] = []
    for idx, row in enumerate(reader, start=2):
        fy_raw = (row.get("年度（西暦）") or "").strip()
        if not fy_raw:
            continue
        ctx = f"t190201 row {idx}"
        fy = _parse_fiscal_year(fy_raw, ctx)
        unit = (row.get("単位") or "").strip() or "千円"
        rows.append(
            {
                "fiscal_year": fy,
                "era_label": (row.get("年度（和暦）") or "").strip(),
                "category": (row.get("科目") or "").strip(),
                "sub_category": (row.get("科目_2") or "").strip(),
                "item": (row.get("項目") or "").strip(),
                "sub_item": (row.get("項目_2") or "").strip(),
                "unit": unit,
                "amount_thousand_yen": _parse_optional_float(row.get("額") or "", "額", ctx),
            }
        )
    if not rows:
        raise ValueError("No rows parsed from t190201.csv")
    return rows


def parse_general_expenditure_csv(raw_bytes: bytes) -> list[dict]:
    """Parse t190202.csv (Yokohama General Account expenditure, FY1998–present).

    Note: The source CSV omits a '単位' column; values are in thousand yen (千円),
    matching t190201.csv and the companion Excel workbook.
    """
    reader = csv.DictReader(io.StringIO(_decode_csv(raw_bytes)))
    if not reader.fieldnames:
        raise ValueError("Empty CSV header in t190202.csv")

    rows: list[dict] = []
    for idx, row in enumerate(reader, start=2):
        fy_raw = (row.get("年度（西暦）") or "").strip()
        if not fy_raw:
            continue
        ctx = f"t190202 row {idx}"
        fy = _parse_fiscal_year(fy_raw, ctx)
        rows.append(
            {
                "fiscal_year": fy,
                "era_label": (row.get("年度（和暦）") or "").strip(),
                "category": (row.get("科目") or "").strip(),
                "item": (row.get("項目") or "").strip(),
                "sub_item": (row.get("項目_2") or "").strip(),
                "unit": (row.get("単位") or "").strip() or "千円",
                "amount_thousand_yen": _parse_optional_float(row.get("額") or "", "額", ctx),
            }
        )
    if not rows:
        raise ValueError("No rows parsed from t190202.csv")
    return rows


def parse_ordinary_revenue_csv(raw_bytes: bytes) -> list[dict]:
    """Parse t190501.csv (Yokohama Ordinary Account revenue, FY1998–present)."""
    reader = csv.DictReader(io.StringIO(_decode_csv(raw_bytes)))
    if not reader.fieldnames:
        raise ValueError("Empty CSV header in t190501.csv")

    rows: list[dict] = []
    for idx, row in enumerate(reader, start=2):
        fy_raw = (row.get("年度（西暦）") or "").strip()
        if not fy_raw:
            continue
        ctx = f"t190501 row {idx}"
        fy = _parse_fiscal_year(fy_raw, ctx)
        rows.append(
            {
                "fiscal_year": fy,
                "era_label": (row.get("年度（和暦）") or "").strip(),
                "category": (row.get("区分") or "").strip(),
                "unit": (row.get("単位") or "").strip() or "千円",
                "amount_thousand_yen": _parse_optional_float(
                    row.get("決算額") or "", "決算額", ctx
                ),
            }
        )
    if not rows:
        raise ValueError("No rows parsed from t190501.csv")
    return rows


def parse_ordinary_expenditure_csv(raw_bytes: bytes) -> list[dict]:
    """Parse t190502.csv (Ordinary Account expenditure by Purpose and by Nature)."""
    reader = csv.DictReader(io.StringIO(_decode_csv(raw_bytes)))
    if not reader.fieldnames:
        raise ValueError("Empty CSV header in t190502.csv")

    rows: list[dict] = []
    for idx, row in enumerate(reader, start=2):
        fy_raw = (row.get("年度（西暦）") or "").strip()
        if not fy_raw:
            continue
        ctx = f"t190502 row {idx}"
        fy = _parse_fiscal_year(fy_raw, ctx)
        cls_type = (row.get("種別") or "").strip()
        if cls_type not in ("目的別", "性質別"):
            raise ValueError(f"Unexpected classification type {cls_type!r} in {ctx}")
        rows.append(
            {
                "fiscal_year": fy,
                "era_label": (row.get("年度（和暦）") or "").strip(),
                "classification_type": cls_type,
                "category": (row.get("区分") or "").strip(),
                "unit": (row.get("単位") or "").strip() or "千円",
                "amount_thousand_yen": _parse_optional_float(
                    row.get("決算額") or "", "決算額", ctx
                ),
            }
        )
    if not rows:
        raise ValueError("No rows parsed from t190502.csv")
    return rows


def parse_municipal_debt_csv(raw_bytes: bytes) -> list[dict]:
    """Parse t190701.csv (Outstanding municipal bonds by account, FY1986–present)."""
    reader = csv.DictReader(io.StringIO(_decode_csv(raw_bytes)))
    if not reader.fieldnames:
        raise ValueError("Empty CSV header in t190701.csv")

    rows: list[dict] = []
    for idx, row in enumerate(reader, start=2):
        fy_raw = (row.get("年度末（西暦）") or "").strip()
        if not fy_raw:
            continue
        ctx = f"t190701 row {idx}"
        fy = _parse_fiscal_year(fy_raw, ctx)
        rows.append(
            {
                "fiscal_year": fy,
                "era_label": (row.get("年度末（和暦）") or "").strip(),
                "account_name": (row.get("会計名") or "").strip(),
                "unit": (row.get("単位") or "").strip() or "千円",
                "amount_thousand_yen": _parse_optional_float(row.get("額") or "", "額", ctx),
            }
        )
    if not rows:
        raise ValueError("No rows parsed from t190701.csv")
    return rows
