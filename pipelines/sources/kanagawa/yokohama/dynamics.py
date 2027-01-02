"""Yokohama publishes one ZIP per completed year and individual recent CSVs."""

import csv
import io
import re
import zipfile
from urllib.parse import urljoin

from pipelines.common.artifacts import write_json
from pipelines.common.dynamics import FIELDS, annual_flows

from .migration import build_migration
from .population import SUIKEI01_INDEX_URL, _decode_csv
from .wards import CITY_CODE, YOKOHAMA_GEOGRAPHIES, validate_geography_code

URL = urljoin(SUIKEI01_INDEX_URL, "jinko-dotai-tsuki.html")
HEADER = (
    "年月,全国地方公共団体コード,市区名,市外転入,市外転出,市外移動増減,"
    "市内転入,市内転出,市内移動増減,その他増減,社会増減,出生,死亡,自然増減,人口増減"
).split(",")
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def period(value):
    if re.fullmatch(r"[A-Za-z]{3}-[0-9]{2}", value):
        value = value[4:] + "-" + value[:3]
    if re.fullmatch(r"\d{2}-[A-Za-z]{3}", value):
        return f"20{value[:2]}-{MONTHS.index(value[3:]) + 1:02}"
    if re.fullmatch(r"20\d\d-(0[1-9]|1[012])", value):
        return value
    raise ValueError(f"Unknown flow month {value}")


def parse_month(blob):
    reader = csv.reader(io.StringIO(_decode_csv(blob)))
    if next(reader) != HEADER:
        raise ValueError("Unexpected population dynamics header")
    rows = {}
    dates = set()
    for line in reader:
        if not line:
            continue
        date, code, name, *numbers = line
        dates.add(period(date))
        if code == CITY_CODE and name in ("横浜市（男）", "横浜市（女）"):
            continue
        geo = validate_geography_code(code, name.removesuffix("（総数）"))
        if code in rows:
            raise ValueError(f"Duplicate {code}")
        rows[code] = dict(
            geography_code=geo.code,
            period=period(date),
            **dict(zip(FIELDS, map(int, numbers), strict=True)),
        )
    if len(dates) != 1 or rows.keys() != YOKOHAMA_GEOGRAPHIES.keys():
        raise ValueError(f"Incomplete flow month {dates} {rows.keys()}")
    return dates.pop(), list(rows.values())


def build_dynamics(raw_dir, out, release_id, generated_at, fetch, refresh):
    root = raw_dir / "dynamics"
    page = fetch(URL, root / "dynamics_index.html", refresh=refresh)
    names = set(
        re.findall(r'jinko-dotai-tsuki\.files/(20\d{2}\.zip|20\d{4}\.csv)"', page.content.decode())
    )
    months = {}
    sources = []
    for name in sorted(names):
        if int(name[:4]) < 2016 or (name.endswith(".csv") and name[:4] + ".zip" in names):
            continue
        resource = fetch(
            urljoin(URL, "jinko-dotai-tsuki.files/" + name), root / name, refresh=refresh
        )
        sources.append(resource.to_audit_dict())
        if name.endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(resource.content)) as archive:
                blobs = [archive.read(f) for f in archive.namelist() if f.lower().endswith(".csv")]
                if len(blobs) != 12:
                    raise ValueError(name)
        else:
            blobs = [resource.content]
        for blob in blobs:
            date, rows = parse_month(blob)
            if date in months or not date.replace("-", "").startswith(name.split(".")[0]):
                raise ValueError(f"{date} in {name}")
            months[date] = rows
    dates = sorted(months)
    if not dates or dates != [f"{2016 + i // 12}-{i % 12 + 1:02}" for i in range(len(dates))]:
        raise ValueError("Incomplete flow history")
    records = [row for date in dates for row in months[date]]
    meta = dict(
        dataset_id="yokohama_population_dynamics",
        license_id="CC-BY-4.0",
        source_url=URL,
        period=dates[0] + ".." + dates[-1],
    )
    migration, books = build_migration(raw_dir / "migration", fetch, refresh)
    sources.extend(books)
    payload = dict(
        migration=migration,
        **meta,
        release_id=release_id,
        municipality_code=CITY_CODE,
        generated_at=generated_at,
        source_name="横浜市「人口動態（月次）－行政区」",
        source_fetched_at=max(s["fetched_at"] for s in sources),
        license_url="https://creativecommons.org/licenses/by/4.0/legalcode.ja",
        unit="人",
        file_count=len(sources),
        definition="届出に基づく月間増減。社会増減は市外・市内移動差とその他増減の合計。年計は暦年12か月の合計。",
        records=records,
        annual=annual_flows(records),
    )
    size, digest = write_json(out / "population_dynamics.json", payload)
    return dict(
        **meta,
        domain="population",
        path="population/population_dynamics.json",
        format="json",
        schema_version="1.0",
        geography_level=["city", "ward"],
        row_count=len(records),
        size_bytes=size,
        sha256=digest,
        source_files=sources,
        status="published",
    )
