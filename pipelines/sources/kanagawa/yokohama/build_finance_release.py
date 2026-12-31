"""Build validated municipal finance JSON artifacts using DuckDB."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import duckdb

from pipelines.common.artifacts import write_json
from pipelines.common.duckdb import insert_rows
from pipelines.common.http import fetch_resource
from pipelines.sources.kanagawa.yokohama.finance import (
    GENERAL_EXPENDITURE_URL,
    GENERAL_REVENUE_URL,
    MUNICIPAL_DEBT_URL,
    ORDINARY_EXPENDITURE_URL,
    ORDINARY_REVENUE_URL,
    TOKEISHO_19_PORTAL_URL,
    parse_general_expenditure_csv,
    parse_general_revenue_csv,
    parse_municipal_debt_csv,
    parse_ordinary_expenditure_csv,
    parse_ordinary_revenue_csv,
)
from pipelines.sources.kanagawa.yokohama.wards import CITY_CODE

ENTERPRISE_ACCOUNTS = frozenset(
    {
        "下水道事業",
        "埋立事業",
        "水道事業",
        "工業用水道事業",
        "自動車事業",
        "高速鉄道事業",
        "病院事業",
        "電気事業",
    }
)


SPECIAL_ACCOUNTS = frozenset(
    {
        "みどり保全創造事業費",
        "中央と畜場費",
        "中央卸売市場費",
        "介護保険事業費",
        "公共事業用地費",
        "市街地開発事業費",
        "新墓園事業費",
        "横浜市立大学費",
        "母子父子寡婦福祉資金",
        "港湾整備事業費",
        "自動車駐車場事業費",
        "風力発電事業費",
    }
)

# Reconciled against t190701.csv: public total minus all detail rows, in thousand yen.
# Do not broaden the normal ±1 tolerance or correct the original amounts.
REVIEWED_DEBT_DIFFERENCES = {1992: 2, 1999: -2, 2001: -2, 2003: 2, 2006: 2, 2007: 2}


def reconcile_debt(year: int, accounts: dict[str, float | None]) -> dict:
    if not {"総額", "一般"} <= accounts.keys() or any(v is None for v in accounts.values()):
        raise ValueError(f"Missing municipal debt amount in FY{year}")
    unknown = accounts.keys() - ENTERPRISE_ACCOUNTS - SPECIAL_ACCOUNTS - {"一般", "総額"}
    if unknown:
        raise ValueError(f"Unclassified municipal debt account in FY{year}: {sorted(unknown)}")
    amounts = {name: Decimal(str(value)) for name, value in accounts.items()}
    if not all(value.is_finite() for value in amounts.values()):
        raise ValueError(f"Invalid municipal debt amount in FY{year}")

    def subtotal(group: frozenset[str]) -> Decimal:
        values = [amounts[name] for name in group if name in amounts]
        if not values:
            raise ValueError(f"Missing municipal debt group in FY{year}")
        return sum(values, Decimal(0))

    enterprise = subtotal(ENTERPRISE_ACCOUNTS)
    special = subtotal(SPECIAL_ACCOUNTS)
    difference = amounts["総額"] - amounts["一般"] - enterprise - special
    if abs(difference) > 1 and difference != REVIEWED_DEBT_DIFFERENCES.get(year):
        raise ValueError(f"Unreviewed municipal debt difference in FY{year}: {difference}")
    return {
        "fiscal_year": year,
        "total": accounts["総額"],
        "general_account": accounts["一般"],
        "enterprise_accounts": float(enterprise),
        "special_accounts": float(special),
        "difference_thousand_yen": float(difference),
    }


def _validate_and_build_ordinary(
    con: duckdb.DuckDBPyConnection,
    release_id: str,
    generated_at: str,
) -> dict:
    # Verify ordinary revenue totals match sum of components (tolerance 1.0 thousand yen)
    rev_mismatches = con.execute(
        """
        SELECT fiscal_year, total_val, sum_val, abs(total_val - sum_val) AS diff
        FROM (
            SELECT
                fiscal_year,
                max(CASE WHEN category = '総額' THEN amount_thousand_yen END) AS total_val,
                sum(CASE WHEN category != '総額' THEN COALESCE(amount_thousand_yen, 0) ELSE 0 END)
                    AS sum_val
            FROM ord_rev
            GROUP BY fiscal_year
        )
        WHERE total_val IS NOT NULL AND abs(total_val - sum_val) > 1.0
        ORDER BY fiscal_year
        """
    ).fetchall()
    if rev_mismatches:
        raise ValueError(f"Ordinary revenue total mismatch: {rev_mismatches[:3]}")

    # Verify ordinary expenditure totals separately for '目的別' and '性質別'
    for cls_type in ("目的別", "性質別"):
        exp_mismatches = con.execute(
            """
            SELECT fiscal_year, total_val, sum_val, abs(total_val - sum_val) AS diff
            FROM (
                SELECT
                    fiscal_year,
                    max(CASE WHEN category = '総数' THEN amount_thousand_yen END) AS total_val,
                    sum(
                        CASE
                            WHEN category != '総数'
                            THEN COALESCE(amount_thousand_yen, 0)
                            ELSE 0
                        END
                    ) AS sum_val
                FROM ord_exp
                WHERE classification_type = ?
                GROUP BY fiscal_year
            )
            WHERE total_val IS NOT NULL AND abs(total_val - sum_val) > 1.0
            ORDER BY fiscal_year
            """,
            [cls_type],
        ).fetchall()
        if exp_mismatches:
            raise ValueError(
                f"Ordinary expenditure ({cls_type}) total mismatch: {exp_mismatches[:3]}"
            )

    years = [
        r[0]
        for r in con.execute(
            "SELECT DISTINCT fiscal_year FROM ord_rev ORDER BY fiscal_year"
        ).fetchall()
    ]

    totals_rows = con.execute(
        """
        SELECT
            r.fiscal_year,
            max(CASE WHEN r.category = '総額' THEN r.amount_thousand_yen END) AS rev_total,
            max(CASE WHEN e.classification_type = '目的別' AND e.category = '総数'
                THEN e.amount_thousand_yen END) AS exp_total
        FROM ord_rev r
        LEFT JOIN ord_exp e ON e.fiscal_year = r.fiscal_year
        GROUP BY r.fiscal_year
        ORDER BY r.fiscal_year
        """
    ).fetchall()
    annual_totals = [
        {
            "fiscal_year": int(fy),
            "revenue_total": rev,
            "expenditure_total": exp,
            "balance": (round(rev - exp, 3) if (rev is not None and exp is not None) else None),
        }
        for fy, rev, exp in totals_rows
    ]

    revenue_by_year: dict[str, list[dict]] = {}
    for fy, cat, amt in con.execute(
        """
        SELECT fiscal_year, category, amount_thousand_yen
        FROM ord_rev
        WHERE category != '総額'
        ORDER BY fiscal_year ASC, amount_thousand_yen DESC NULLS LAST
        """
    ).fetchall():
        revenue_by_year.setdefault(str(fy), []).append(
            {"category": cat, "amount_thousand_yen": amt}
        )

    purpose_by_year: dict[str, list[dict]] = {}
    nature_by_year: dict[str, list[dict]] = {}
    for fy, cls_type, cat, amt in con.execute(
        """
        SELECT fiscal_year, classification_type, category, amount_thousand_yen
        FROM ord_exp
        WHERE category != '総数'
        ORDER BY fiscal_year ASC, amount_thousand_yen DESC NULLS LAST
        """
    ).fetchall():
        target = purpose_by_year if cls_type == "目的別" else nature_by_year
        target.setdefault(str(fy), []).append({"category": cat, "amount_thousand_yen": amt})

    return {
        "dataset_id": "yokohama_ordinary_account",
        "release_id": release_id,
        "municipality_code": CITY_CODE,
        "generated_at": generated_at,
        "accounting_scope": "普通会計（総務省「地方財政状況調査」基準・決算額）",
        "source_name": "横浜市統計書 第19章 財政 5-(1)(2) 普通会計決算額",
        "source_url": TOKEISHO_19_PORTAL_URL,
        "source_last_updated": None,
        "license_id": "CC-BY-4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        "geography_level": "city",
        "period": f"FY{years[0]}..FY{years[-1]}",
        "latest_fiscal_year": int(years[-1]),
        "unit": "千円",
        "sankey_policy": (
            "地方税・地方交付税等の一般財源は一括プールされ個別の歳出科目に1対1で紐付かないため、"
            "根拠なき歳入→歳出 Sankey 図は作成せず、"
            "歳入構成・歳出構成の並列対比と経年推移で可視化しています。"
        ),
        "limitations": [
            "「普通会計」は自治体間・経年比較用の統計会計区分であり、横浜市の「一般会計」とは総額・内訳が異なります。",
            "「目的別」歳出と「性質別」歳出は同一総額の異なる切り口であり、両者を合算してはいけません。",
            "市全体の決算額であり、18区別の歳出内訳は存在しません（人口比等での按分も行いません）。",
        ],
        "annual_totals": annual_totals,
        "revenue_by_year": revenue_by_year,
        "expenditure_purpose_by_year": purpose_by_year,
        "expenditure_nature_by_year": nature_by_year,
    }


def _validate_and_build_general(
    con: duckdb.DuckDBPyConnection,
    release_id: str,
    generated_at: str,
) -> dict:
    # Verify General Account revenue top-level sum (avoid double counting sub-hierarchies)
    rev_mismatches = con.execute(
        """
        SELECT fiscal_year, total_val, sum_val, abs(total_val - sum_val) AS diff
        FROM (
            SELECT
                fiscal_year,
                max(CASE WHEN category = '歳入総額' AND sub_category = '総数'
                    THEN amount_thousand_yen END) AS total_val,
                sum(CASE WHEN category != '歳入総額' AND sub_category = '総数'
                    THEN COALESCE(amount_thousand_yen, 0) ELSE 0 END) AS sum_val
            FROM gen_rev
            WHERE item = '収入済額'
            GROUP BY fiscal_year
        )
        WHERE total_val IS NOT NULL AND abs(total_val - sum_val) > 1.0
        ORDER BY fiscal_year
        """
    ).fetchall()
    if rev_mismatches:
        raise ValueError(f"General account revenue total mismatch: {rev_mismatches[:3]}")

    # Verify General Account expenditure sum
    exp_mismatches = con.execute(
        """
        SELECT fiscal_year, total_val, sum_val, abs(total_val - sum_val) AS diff
        FROM (
            SELECT
                fiscal_year,
                max(CASE WHEN category = '歳出総額' THEN amount_thousand_yen END) AS total_val,
                sum(CASE WHEN category != '歳出総額'
                    THEN COALESCE(amount_thousand_yen, 0) ELSE 0 END) AS sum_val
            FROM gen_exp
            WHERE item = '支出済額'
            GROUP BY fiscal_year
        )
        WHERE total_val IS NOT NULL AND abs(total_val - sum_val) > 1.0
        ORDER BY fiscal_year
        """
    ).fetchall()
    if exp_mismatches:
        raise ValueError(f"General account expenditure total mismatch: {exp_mismatches[:3]}")

    totals_rows = con.execute(
        """
        WITH all_years AS (
            SELECT DISTINCT fiscal_year FROM gen_exp
            UNION
            SELECT DISTINCT fiscal_year FROM gen_rev
        ),
        r AS (
            SELECT
                fiscal_year,
                max(CASE WHEN item = '予算現額' AND sub_item = '当初予算額'
                    THEN amount_thousand_yen END) AS rev_initial_budget,
                max(CASE WHEN item = '収入済額'
                    THEN amount_thousand_yen END) AS rev_actual
            FROM gen_rev
            WHERE category = '歳入総額' AND sub_category = '総数'
            GROUP BY fiscal_year
        ),
        e AS (
            SELECT
                fiscal_year,
                max(CASE WHEN item = '予算現額' AND sub_item = '当初予算額'
                    THEN amount_thousand_yen END) AS exp_initial_budget,
                max(CASE WHEN item = '支出済額'
                    THEN amount_thousand_yen END) AS exp_actual
            FROM gen_exp
            WHERE category = '歳出総額'
            GROUP BY fiscal_year
        )
        SELECT
            y.fiscal_year,
            r.rev_initial_budget,
            r.rev_actual,
            e.exp_initial_budget,
            e.exp_actual
        FROM all_years y
        LEFT JOIN r ON r.fiscal_year = y.fiscal_year
        LEFT JOIN e ON e.fiscal_year = y.fiscal_year
        ORDER BY y.fiscal_year
        """
    ).fetchall()

    annual_totals = [
        {
            "fiscal_year": int(fy),
            "revenue_initial_budget": r_bud,
            "revenue_actual": r_act,
            "expenditure_initial_budget": e_bud,
            "expenditure_actual": e_act,
        }
        for fy, r_bud, r_act, e_bud, e_act in totals_rows
    ]

    rev_cats_by_year: dict[str, list[dict]] = {}
    for fy, cat, amt in con.execute(
        """
        SELECT fiscal_year, category, amount_thousand_yen
        FROM gen_rev
        WHERE item = '収入済額'
          AND category != '歳入総額'
          AND sub_category = '総数'
        ORDER BY fiscal_year ASC, amount_thousand_yen DESC NULLS LAST
        """
    ).fetchall():
        rev_cats_by_year.setdefault(str(fy), []).append(
            {"category": cat, "amount_thousand_yen": amt}
        )

    # Top-level city tax items only (exclude '市民税のうち...' to prevent double counting)
    city_tax_by_year: dict[str, list[dict]] = {}
    for fy, sub_cat, amt in con.execute(
        """
        SELECT fiscal_year, sub_category, amount_thousand_yen
        FROM gen_rev
        WHERE item = '収入済額'
          AND category = '市税'
          AND sub_category NOT IN ('総数', '市民税のうち個人市民税', '市民税のうち法人市民税')
        ORDER BY fiscal_year ASC, amount_thousand_yen DESC NULLS LAST
        """
    ).fetchall():
        city_tax_by_year.setdefault(str(fy), []).append(
            {"category": sub_cat, "amount_thousand_yen": amt}
        )

    exp_cats_by_year: dict[str, list[dict]] = {}
    for fy, cat, amt in con.execute(
        """
        SELECT fiscal_year, category, amount_thousand_yen
        FROM gen_exp
        WHERE item = '支出済額'
          AND category != '歳出総額'
        ORDER BY fiscal_year ASC, amount_thousand_yen DESC NULLS LAST
        """
    ).fetchall():
        exp_cats_by_year.setdefault(str(fy), []).append(
            {"category": cat, "amount_thousand_yen": amt}
        )

    min_fy = annual_totals[0]["fiscal_year"]
    max_fy = annual_totals[-1]["fiscal_year"]

    return {
        "dataset_id": "yokohama_general_account",
        "release_id": release_id,
        "municipality_code": CITY_CODE,
        "generated_at": generated_at,
        "accounting_scope": "一般会計（横浜市各会計歳入歳出決算書・予算現額と決算実績を分離保持）",
        "source_name": "横浜市統計書 第19章 財政 2-(1)(2) 一般会計決算（歳入・歳出）",
        "source_url": TOKEISHO_19_PORTAL_URL,
        "source_last_updated": None,
        "license_id": "CC-BY-4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        "geography_level": "city",
        "period": f"FY{min_fy}..FY{max_fy}",
        "latest_fiscal_year": int(max_fy),
        "unit": "千円",
        "limitations": [
            "歳入は FY2000 以降、歳出は FY1998 以降のデータを収録しています。",
            "当初予算額（予算）と収入済額・支出済額（決算実績）は別系列として厳密に分離しています。",
            "一般会計の歳出款科目は横浜市の局編成に基づくため、局再編により過去年度と科目が連続しない場合があります（長期比較は普通会計をご利用ください）。",
        ],
        "annual_totals": annual_totals,
        "revenue_categories_by_year": rev_cats_by_year,
        "city_tax_breakdown_by_year": city_tax_by_year,
        "expenditure_categories_by_year": exp_cats_by_year,
    }


def _build_municipal_debt(
    con: duckdb.DuckDBPyConnection,
    release_id: str,
    generated_at: str,
) -> dict:
    rows = con.execute(
        """
        SELECT fiscal_year, account_name, amount_thousand_yen
        FROM debt_raw
        ORDER BY fiscal_year ASC, account_name ASC
        """
    ).fetchall()

    by_year: dict[int, dict[str, float | None]] = {}
    for fy, name, amount in rows:
        accounts = by_year.setdefault(int(fy), {})
        if name in accounts:
            raise ValueError(f"Duplicate municipal debt account in FY{fy}: {name}")
        accounts[name] = amount
    annual_by_group = [reconcile_debt(year, by_year[year]) for year in sorted(by_year)]

    latest_fy = annual_by_group[-1]["fiscal_year"]
    latest_accounts = [
        {
            "account_name": acc,
            "account_group": (
                "一般会計"
                if acc == "一般"
                else ("公営企業会計" if acc in ENTERPRISE_ACCOUNTS else "特別会計")
            ),
            "amount_thousand_yen": amt,
        }
        for acc, amt in con.execute(
            """
            SELECT account_name, amount_thousand_yen
            FROM debt_raw
            WHERE fiscal_year = ?
              AND account_name != '総額'
              AND amount_thousand_yen > 0
            ORDER BY amount_thousand_yen DESC
            """,
            [latest_fy],
        ).fetchall()
    ]

    min_fy = annual_by_group[0]["fiscal_year"]
    return {
        "dataset_id": "yokohama_municipal_debt_by_account",
        "release_id": release_id,
        "municipality_code": CITY_CODE,
        "generated_at": generated_at,
        "accounting_scope": "全会計（一般会計・特別会計・公営企業会計別の年度末市債現在高）",
        "source_name": "横浜市統計書 第19章 財政 7-(1) 市債現在高（会計別）",
        "source_url": TOKEISHO_19_PORTAL_URL,
        "source_last_updated": None,
        "license_id": "CC-BY-4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        "geography_level": "city",
        "period": f"FY{min_fy}..FY{latest_fy}",
        "latest_fiscal_year": int(latest_fy),
        "unit": "千円",
        "limitations": [
            "総額は市の公表値です。内訳の合計と一致しない年度があります。普通会計ベースの地方債現在高とは定義が異なります。",
            "年度末（3月31日）現在の残高です。",
        ],
        "annual_by_group": annual_by_group,
        "latest_year_accounts": latest_accounts,
    }


def build_finance_artifacts(
    release_id: str,
    raw_dir: Path,
    output_dir: Path,
    *,
    refresh: bool = False,
    fetch=fetch_resource,
) -> list[dict]:
    """Fetch, validate in DuckDB, and write finance release JSON files.

    Returns manifest dataset entries for the generated finance artifacts.
    """
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    fin_out_dir = output_dir / "releases" / release_id / "finance"
    fin_out_dir.mkdir(parents=True, exist_ok=True)

    gen_rev_res = fetch(GENERAL_REVENUE_URL, raw_dir / "t190201.csv", refresh=refresh)
    gen_exp_res = fetch(GENERAL_EXPENDITURE_URL, raw_dir / "t190202.csv", refresh=refresh)
    ord_rev_res = fetch(ORDINARY_REVENUE_URL, raw_dir / "t190501.csv", refresh=refresh)
    ord_exp_res = fetch(ORDINARY_EXPENDITURE_URL, raw_dir / "t190502.csv", refresh=refresh)
    debt_res = fetch(MUNICIPAL_DEBT_URL, raw_dir / "t190701.csv", refresh=refresh)

    gen_rev_rows = parse_general_revenue_csv(gen_rev_res.content)
    gen_exp_rows = parse_general_expenditure_csv(gen_exp_res.content)
    ord_rev_rows = parse_ordinary_revenue_csv(ord_rev_res.content)
    ord_exp_rows = parse_ordinary_expenditure_csv(ord_exp_res.content)
    debt_rows = parse_municipal_debt_csv(debt_res.content)

    con = duckdb.connect(":memory:")
    con.execute(
        """
        CREATE TABLE gen_rev (
            fiscal_year INTEGER, era_label VARCHAR, category VARCHAR,
            sub_category VARCHAR, item VARCHAR, sub_item VARCHAR,
            unit VARCHAR, amount_thousand_yen DOUBLE
        )
        """
    )
    insert_rows(
        con,
        "gen_rev",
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
            for r in gen_rev_rows
        ],
    )

    con.execute(
        """
        CREATE TABLE gen_exp (
            fiscal_year INTEGER, era_label VARCHAR, category VARCHAR,
            item VARCHAR, sub_item VARCHAR, unit VARCHAR, amount_thousand_yen DOUBLE
        )
        """
    )
    insert_rows(
        con,
        "gen_exp",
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
            for r in gen_exp_rows
        ],
    )

    con.execute(
        """
        CREATE TABLE ord_rev (
            fiscal_year INTEGER, era_label VARCHAR, category VARCHAR,
            unit VARCHAR, amount_thousand_yen DOUBLE
        )
        """
    )
    insert_rows(
        con,
        "ord_rev",
        [
            (r["fiscal_year"], r["era_label"], r["category"], r["unit"], r["amount_thousand_yen"])
            for r in ord_rev_rows
        ],
    )

    con.execute(
        """
        CREATE TABLE ord_exp (
            fiscal_year INTEGER, era_label VARCHAR, classification_type VARCHAR,
            category VARCHAR, unit VARCHAR, amount_thousand_yen DOUBLE
        )
        """
    )
    insert_rows(
        con,
        "ord_exp",
        [
            (
                r["fiscal_year"],
                r["era_label"],
                r["classification_type"],
                r["category"],
                r["unit"],
                r["amount_thousand_yen"],
            )
            for r in ord_exp_rows
        ],
    )

    con.execute(
        """
        CREATE TABLE debt_raw (
            fiscal_year INTEGER, era_label VARCHAR, account_name VARCHAR,
            unit VARCHAR, amount_thousand_yen DOUBLE
        )
        """
    )
    insert_rows(
        con,
        "debt_raw",
        [
            (
                r["fiscal_year"],
                r["era_label"],
                r["account_name"],
                r["unit"],
                r["amount_thousand_yen"],
            )
            for r in debt_rows
        ],
    )

    ord_payload = _validate_and_build_ordinary(con, release_id, generated_at)
    gen_payload = _validate_and_build_general(con, release_id, generated_at)
    debt_payload = _build_municipal_debt(con, release_id, generated_at)
    con.close()

    ord_payload["source_fetched_at"] = max(ord_rev_res.fetched_at, ord_exp_res.fetched_at)
    gen_payload["source_fetched_at"] = max(gen_rev_res.fetched_at, gen_exp_res.fetched_at)
    debt_payload["source_fetched_at"] = debt_res.fetched_at

    ord_bytes, ord_sha = write_json(fin_out_dir / "finance_ordinary_account.json", ord_payload)
    gen_bytes, gen_sha = write_json(fin_out_dir / "finance_general_account.json", gen_payload)
    debt_bytes, debt_sha = write_json(fin_out_dir / "finance_municipal_debt.json", debt_payload)

    return [
        {
            "dataset_id": "yokohama_ordinary_account",
            "domain": "finance",
            "path": "finance/finance_ordinary_account.json",
            "format": "json",
            "schema_version": "1.0",
            "source_url": TOKEISHO_19_PORTAL_URL,
            "license_id": "CC-BY-4.0",
            "period": ord_payload["period"],
            "geography_level": ["city"],
            "row_count": len(ord_payload["annual_totals"]),
            "size_bytes": ord_bytes,
            "sha256": ord_sha,
            "source_files": [ord_rev_res.to_audit_dict(), ord_exp_res.to_audit_dict()],
            "status": "published",
        },
        {
            "dataset_id": "yokohama_general_account",
            "domain": "finance",
            "path": "finance/finance_general_account.json",
            "format": "json",
            "schema_version": "1.0",
            "source_url": TOKEISHO_19_PORTAL_URL,
            "license_id": "CC-BY-4.0",
            "period": gen_payload["period"],
            "geography_level": ["city"],
            "row_count": len(gen_payload["annual_totals"]),
            "size_bytes": gen_bytes,
            "sha256": gen_sha,
            "source_files": [gen_rev_res.to_audit_dict(), gen_exp_res.to_audit_dict()],
            "status": "published",
        },
        {
            "dataset_id": "yokohama_municipal_debt_by_account",
            "domain": "finance",
            "path": "finance/finance_municipal_debt.json",
            "format": "json",
            "schema_version": "1.0",
            "source_url": TOKEISHO_19_PORTAL_URL,
            "license_id": "CC-BY-4.0",
            "period": debt_payload["period"],
            "geography_level": ["city"],
            "row_count": len(debt_payload["annual_by_group"]),
            "size_bytes": debt_bytes,
            "sha256": debt_sha,
            "source_files": [debt_res.to_audit_dict()],
            "status": "published",
        },
    ]
