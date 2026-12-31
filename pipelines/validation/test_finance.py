"""Unit tests for Yokohama municipal finance parsers and DuckDB validation."""

from __future__ import annotations

import duckdb
import pytest

from pipelines.sources.kanagawa.yokohama.build_finance_release import (
    _validate_and_build_general,
    _validate_and_build_ordinary,
)
from pipelines.sources.kanagawa.yokohama.finance import (
    parse_general_expenditure_csv,
    parse_general_revenue_csv,
    parse_ordinary_expenditure_csv,
    parse_ordinary_revenue_csv,
)


def test_general_expenditure_fills_missing_unit_column() -> None:
    raw = (
        "年度（和暦）,年度（西暦）,科目,項目,項目_2,額\n"
        "令和７,2025,歳出総額,支出済額,,1000\n"
        "令和７,2025,教育費,支出済額,,600\n"
        "令和７,2025,総務費,支出済額,,400\n"
    ).encode("utf-8-sig")
    rows = parse_general_expenditure_csv(raw)
    assert len(rows) == 3
    assert all(r["unit"] == "千円" for r in rows)
    assert rows[0]["fiscal_year"] == 2025


def test_general_revenue_avoids_hierarchy_double_counting() -> None:
    raw_rev = (
        "年度（和暦）,年度（西暦）,科目,科目_2,項目,項目_2,単位,額\n"
        "令和７,2025,歳入総額,総数,収入済額,,千円,1000\n"
        "令和７,2025,市税,総数,収入済額,,千円,700\n"
        "令和７,2025,市税,市民税,収入済額,,千円,400\n"
        "令和７,2025,市税,市民税のうち個人市民税,収入済額,,千円,300\n"
        "令和７,2025,市税,固定資産税,収入済額,,千円,300\n"
        "令和７,2025,国庫支出金,総数,収入済額,,千円,300\n"
    ).encode("utf-8-sig")
    raw_exp = (
        "年度（和暦）,年度（西暦）,科目,項目,項目_2,額\n"
        "令和７,2025,歳出総額,支出済額,,900\n"
        "令和７,2025,教育費,支出済額,,900\n"
    ).encode("utf-8-sig")

    con = duckdb.connect(":memory:")
    con.execute(
        "CREATE TABLE gen_rev (fiscal_year INTEGER, era_label VARCHAR, category VARCHAR, "
        "sub_category VARCHAR, item VARCHAR, sub_item VARCHAR, unit VARCHAR, "
        "amount_thousand_yen DOUBLE)"
    )
    con.executemany(
        "INSERT INTO gen_rev VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                r["fiscal_year"],
                r["era_label"],
                r["category"],
                r["sub_category"],
                r["item"],
                r["sub_item"],
                r["unit"],
                r["amount_thousand_yen"],
            )
            for r in parse_general_revenue_csv(raw_rev)
        ],
    )
    con.execute(
        "CREATE TABLE gen_exp (fiscal_year INTEGER, era_label VARCHAR, category VARCHAR, "
        "item VARCHAR, sub_item VARCHAR, unit VARCHAR, amount_thousand_yen DOUBLE)"
    )
    con.executemany(
        "INSERT INTO gen_exp VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
            (
                r["fiscal_year"],
                r["era_label"],
                r["category"],
                r["item"],
                r["sub_item"],
                r["unit"],
                r["amount_thousand_yen"],
            )
            for r in parse_general_expenditure_csv(raw_exp)
        ],
    )

    payload = _validate_and_build_general(con, "test-rel", "2026-12-20T00:00:00Z")
    assert payload["revenue_categories_by_year"]["2025"] == [
        {"category": "市税", "amount_thousand_yen": 700.0},
        {"category": "国庫支出金", "amount_thousand_yen": 300.0},
    ]
    assert payload["city_tax_breakdown_by_year"]["2025"] == [
        {"category": "市民税", "amount_thousand_yen": 400.0},
        {"category": "固定資産税", "amount_thousand_yen": 300.0},
    ]


def test_ordinary_expenditure_keeps_purpose_and_nature_separate() -> None:
    raw_rev = (
        "年度（和暦）,年度（西暦）,区分,単位,決算額\n"
        "令和７,2025,総額,千円,1000\n"
        "令和７,2025,地方税,千円,1000\n"
    ).encode("utf-8-sig")
    raw_exp = (
        "年度（和暦）,年度（西暦）,種別,区分,単位,決算額\n"
        "令和７,2025,目的別,総数,千円,900\n"
        "令和７,2025,目的別,民生費,千円,900\n"
        "令和７,2025,性質別,総数,千円,900\n"
        "令和７,2025,性質別,扶助費,千円,500\n"
        "令和７,2025,性質別,人件費,千円,400\n"
    ).encode("utf-8-sig")

    con = duckdb.connect(":memory:")
    con.execute(
        "CREATE TABLE ord_rev (fiscal_year INTEGER, era_label VARCHAR, category VARCHAR, "
        "unit VARCHAR, amount_thousand_yen DOUBLE)"
    )
    con.executemany(
        "INSERT INTO ord_rev VALUES (?, ?, ?, ?, ?)",
        [
            (r["fiscal_year"], r["era_label"], r["category"], r["unit"], r["amount_thousand_yen"])
            for r in parse_ordinary_revenue_csv(raw_rev)
        ],
    )
    con.execute(
        "CREATE TABLE ord_exp (fiscal_year INTEGER, era_label VARCHAR, "
        "classification_type VARCHAR, category VARCHAR, unit VARCHAR, amount_thousand_yen DOUBLE)"
    )
    con.executemany(
        "INSERT INTO ord_exp VALUES (?, ?, ?, ?, ?, ?)",
        [
            (
                r["fiscal_year"],
                r["era_label"],
                r["classification_type"],
                r["category"],
                r["unit"],
                r["amount_thousand_yen"],
            )
            for r in parse_ordinary_expenditure_csv(raw_exp)
        ],
    )

    payload = _validate_and_build_ordinary(con, "test-rel", "2026-12-20T00:00:00Z")
    assert payload["annual_totals"][0]["expenditure_total"] == 900.0
    assert len(payload["expenditure_purpose_by_year"]["2025"]) == 1
    assert len(payload["expenditure_nature_by_year"]["2025"]) == 2


def test_ordinary_revenue_rejects_mismatched_total() -> None:
    raw_rev = (
        "年度（和暦）,年度（西暦）,区分,単位,決算額\n"
        "令和７,2025,総額,千円,1000\n"
        "令和７,2025,地方税,千円,800\n"
    ).encode("utf-8-sig")
    raw_exp = (
        "年度（和暦）,年度（西暦）,種別,区分,単位,決算額\n"
        "令和７,2025,目的別,総数,千円,800\n"
        "令和７,2025,目的別,民生費,千円,800\n"
    ).encode("utf-8-sig")

    con = duckdb.connect(":memory:")
    con.execute(
        "CREATE TABLE ord_rev (fiscal_year INTEGER, era_label VARCHAR, category VARCHAR, "
        "unit VARCHAR, amount_thousand_yen DOUBLE)"
    )
    con.executemany(
        "INSERT INTO ord_rev VALUES (?, ?, ?, ?, ?)",
        [
            (r["fiscal_year"], r["era_label"], r["category"], r["unit"], r["amount_thousand_yen"])
            for r in parse_ordinary_revenue_csv(raw_rev)
        ],
    )
    con.execute(
        "CREATE TABLE ord_exp (fiscal_year INTEGER, era_label VARCHAR, "
        "classification_type VARCHAR, category VARCHAR, unit VARCHAR, amount_thousand_yen DOUBLE)"
    )
    con.executemany(
        "INSERT INTO ord_exp VALUES (?, ?, ?, ?, ?, ?)",
        [
            (
                r["fiscal_year"],
                r["era_label"],
                r["classification_type"],
                r["category"],
                r["unit"],
                r["amount_thousand_yen"],
            )
            for r in parse_ordinary_expenditure_csv(raw_exp)
        ],
    )

    with pytest.raises(ValueError, match="Ordinary revenue total mismatch"):
        _validate_and_build_ordinary(con, "test-rel", "2026-12-20T00:00:00Z")


def test_debt_preserves_source_total_and_checks_signed_difference():
    from pipelines.sources.kanagawa.yokohama.build_finance_release import reconcile_debt

    accounts = {"総額": 102, "一般": 75, "水道事業": 20, "介護保険事業費": 5}
    result = reconcile_debt(1992, accounts)
    assert result["total"] == 102
    assert result["difference_thousand_yen"] == 2
    with pytest.raises(ValueError, match="Unreviewed"):
        reconcile_debt(1999, accounts)
    with pytest.raises(ValueError, match="Unreviewed"):
        reconcile_debt(2025, accounts)
    with pytest.raises(ValueError, match="Missing"):
        reconcile_debt(1992, {**accounts, "一般": None})
    with pytest.raises(ValueError, match="Unclassified"):
        reconcile_debt(1992, {**accounts, "未分類": 0})
