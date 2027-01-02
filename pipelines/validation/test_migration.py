from pathlib import Path

import pytest

from pipelines.common.dynamics import attach_age_bases, validate_migration
from pipelines.sources.kanagawa.yokohama.dynamics import parse_month


def test_age_balance_and_coverage():
    # 月次テスト資料を単一区分にまとめ、区のない自治体でも同じ検査を通す。
    _, rows = parse_month(Path("data/fixtures/population/dynamics.csv").read_bytes())
    rows = [dict(r, period=r["period"][:4]) for r in rows]
    city = rows[0]["geography_code"]
    codes = {r["geography_code"] for r in rows}
    records = []
    for r in rows:
        i = r["external_in"] + r["internal_in"]
        records.append(
            dict(
                period=r["period"],
                geography_code=r["geography_code"],
                values=[[i, i - r["social"], r["social"]]],
            )
        )
    data = dict(ages=[[0, None]], fields=["inflow", "outflow", "social"], records=records)
    validate_migration(data, rows, city, codes)
    validate_migration(dict(data, records=records[:1]), rows[:1], city, {city})
    with pytest.raises(ValueError, match="age bands"):
        validate_migration(dict(data, ages=[[1, None]]), rows, city, codes)
    with pytest.raises(ValueError, match="coverage"):
        validate_migration(dict(data, records=records[:-1]), rows, city, codes)
    with pytest.raises(ValueError, match="Duplicate"):
        validate_migration(dict(data, records=records * 2), rows, city, codes)
    records[0]["values"][0][0] += 1
    with pytest.raises(ValueError, match="balance"):
        validate_migration(data, rows, city, codes)
    records[0]["values"][0][1] += 1
    with pytest.raises(ValueError, match="Ward totals"):
        validate_migration(data, rows, city, codes)


def test_january_basis_and_unknown_age():
    _, rows = parse_month(Path("data/fixtures/population/dynamics.csv").read_bytes())
    row = rows[0]
    code = row["geography_code"]
    date = "2025-01-01"
    known = row["births"] + row["deaths"]
    total = known + row["social"]
    record = dict(
        year=2025,
        reference_date=date,
        geography_code=code,
        total_reported=total,
        known_age_total=known,
        census_base_year=2020,
    )
    raw = [dict(record, age_label=str(i), total=row[k]) for i, k in enumerate(("births", "deaths"))]
    monthly = {
        "dates": [date],
        "series_by_geography": [dict(geography_code=code, population=[total])],
    }

    def run(basis):
        attach_age_bases([record], [(0, 0), (1, None)], raw, monthly, lambda _: basis)
        return record["migration_population"]

    assert run(2020) == [row["births"], row["deaths"]]
    assert run(2025) is None
    monthly["series_by_geography"][0]["population"] = [known]
    assert run(2020) is None
