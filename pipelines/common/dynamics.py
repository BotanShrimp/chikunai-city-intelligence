"""Monthly demographic flows. Keep published totals distinct from stock changes."""

from collections import defaultdict

FIELDS = (
    "external_in",
    "external_out",
    "external",
    "internal_in",
    "internal_out",
    "internal",
    "other",
    "social",
    "births",
    "deaths",
    "natural",
    "total",
)


INTERNAL = ("internal_in", "internal_out", "internal")


def validate_flow(row, *, has_wards=True):
    # Municipalities without wards have no inter-ward measure.
    if not has_wards and any(row[k] is not None for k in INTERNAL):
        raise ValueError("Unexpected inter-ward flow")
    required = [k for k in FIELDS if has_wards or k not in INTERNAL]
    if any(type(row[k]) is not int for k in required):
        raise ValueError("Missing flow")
    if min(
        row[k] for k in required if k.endswith(("_in", "_out")) or k in ("births", "deaths")
    ) < 0 or (
        row["external_in"] - row["external_out"] != row["external"]
        or (has_wards and row["internal_in"] - row["internal_out"] != row["internal"])
        or sum(row[k] for k in ("external", "internal", "other") if k in required) != row["social"]
        or row["births"] - row["deaths"] != row["natural"]
        or row["natural"] + row["social"] != row["total"]
    ):
        raise ValueError(f"Inconsistent flows: {row}")


def annual_flows(records, *, has_wards=True):
    groups = defaultdict(list)
    for row in records:
        validate_flow(row, has_wards=has_wards)
        groups[row["period"][:4], row["geography_code"]].append(row)
    annual = []
    for (year, code), rows in sorted(groups.items()):
        periods = {r["period"] for r in rows}
        if len(periods) != len(rows):
            raise ValueError(f"Duplicate flow: {year} {code}")
        if periods == {f"{year}-{m:02}" for m in range(1, 13)}:
            annual.append(
                dict(
                    period=year,
                    geography_code=code,
                    **{
                        k: sum(r[k] for r in rows) if has_wards or k not in INTERNAL else None
                        for k in FIELDS
                    },
                )
            )
    return annual


def validate_migration(data, annual, city, codes):
    """年齢区分は自治体別。月次から積み上げた同じ暦年の社会増減と照合する。"""
    ages = data["ages"]
    lower = 0
    for lo, hi in ages:
        if lo != lower or (hi is not None and hi < lo):
            raise ValueError("Invalid age bands")
        lower = hi + 1 if hi is not None else None
    if lower is not None or data["fields"] != ["inflow", "outflow", "social"]:
        raise ValueError("Incomplete age bands")
    totals = {(r["period"], r["geography_code"]): r["social"] for r in annual}
    groups = defaultdict(dict)
    for r in data["records"]:
        year, code, values = r["period"], r["geography_code"], r["values"]
        if code in groups[year] or len(values) != len(ages):
            raise ValueError("Duplicate or incomplete age series")
        for i, o, s in values:
            if any(type(x) is not int for x in (i, o, s)) or min(i, o) < 0 or i - o != s:
                raise ValueError("Invalid migration balance")
        if sum(v[2] for v in values) != totals.get((year, code)):
            raise ValueError(f"Monthly series mismatch {year} {code}")
        groups[year][code] = values
    if not groups or sorted(map(int, groups)) != list(
        range(int(min(groups)), int(max(groups)) + 1)
    ):
        raise ValueError("Missing migration year")
    for year, group in groups.items():
        if group.keys() != codes:
            raise ValueError(f"Incomplete migration coverage {year}")
        if len(codes) > 1:
            for k, row in enumerate(group[city]):
                for j, n in enumerate(row):
                    if n != sum(group[c][k][j] for c in codes - {city}):
                        raise ValueError(f"Ward totals mismatch {year}")


def attach_age_bases(series, ages, raw, monthly, basis_at):
    """同じ元日に公表された各歳人口を集計する。年齢不詳はどの階級にも配分しない。"""
    totals = {
        (s["geography_code"], date): n
        for s in monthly["series_by_geography"]
        for date, n in zip(monthly["dates"], s["population"], strict=True)
        if date.endswith("-01-01")
    }
    indexed = defaultdict(dict)
    for r in raw:
        if str(r["age_label"]).isdigit():
            indexed[r["geography_code"], r["reference_date"]][int(r["age_label"])] = r["total"]
    for r in series:
        date = r["reference_date"]
        key = (r["geography_code"], date)
        # 基準改定が片方だけ先行した年は、人数を残したまま率だけを保留する。
        if (
            date != f"{r['year']}-01-01"
            or not r["total_reported"]
            or totals.get(key) != r["total_reported"]
            or not r["census_base_year"]
            or basis_at(date) != r["census_base_year"]
        ):
            r["migration_population"] = None
            continue
        single = indexed[key]
        counts = []
        for lo, hi in ages:
            values = [single.get(i) for i in range(lo, (hi if hi is not None else max(single)) + 1)]
            counts.append(sum(values) if values and None not in values else None)
        if None not in counts and sum(counts) != r["known_age_total"]:
            raise ValueError(f"Invalid migration population {key}")
        r["migration_population"] = counts
