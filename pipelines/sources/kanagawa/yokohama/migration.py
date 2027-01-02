"""横浜市の暦年人口動態 第6〜8表。移動以外の増減も含む。"""

import io
import re
import unicodedata
import zipfile
from pathlib import Path
from urllib.parse import urljoin
from xml.etree import ElementTree as ET

from .wards import CITY_CODE, YOKOHAMA_GEOGRAPHIES, normalize_ward_name

INDEX = "https://www.city.yokohama.lg.jp/city-info/yokohamashi/tokei-chosa/portal/jinko/dotai/nen/"


def workbooks(root: Path, fetch, refresh):
    def read(path):
        return fetch(urljoin(INDEX, path), root / Path(path).name, refresh=refresh)

    index = read("index.html").content.decode()
    pages = {}
    for era, number in re.findall(r'/([hr])(\d+)dotai\.html"', index):
        year = (1988 if era == "h" else 2018) + int(number)
        if year >= 2016:
            pages[year] = f"{era}{number}dotai"
    if sorted(pages) != list(range(2016, max(2025, max(pages, default=0)) + 1)):
        raise ValueError("Incomplete annual migration archive")
    for year, page in sorted(pages.items()):
        html = read(page + ".html").content.decode()
        # 新しい年の公開条件が変わった場合は、自動公開前に確認する。
        if "creativecommons.org/licenses/by/4.0/" not in html:
            raise ValueError(f"Unverified migration license {year}")
        files = re.findall(r'href="([^"]+\.xlsx)"[^>]*>([^<]+)', html)
        tables = []
        for label in ("転入者数", "転出者数", "社会増加数"):
            (path,) = [
                p for p, title in files if "行政区" in title and "年齢" in title and label in title
            ]
            if not re.fullmatch(page + r"\.files/\d{2}_hyo0[678]\.xlsx", path):
                raise ValueError(path)
            tables.append(read(path))
        yield year, tables


def sheet(blob):
    # ふりがな（rPh）を本文に混ぜない。空欄のある表なので列記号で読む。
    with zipfile.ZipFile(io.BytesIO(blob)) as book:
        strings = [
            "".join(t.text or "" for t in item.findall("{*}t") + item.findall("{*}r/{*}t"))
            for item in ET.fromstring(book.read("xl/sharedStrings.xml"))
        ]
        rows = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
        return [
            {
                cell.get("r").rstrip("0123456789"): strings[int(v)] if cell.get("t") == "s" else v
                for cell in row.findall("{*}c")
                if (v := cell.findtext("{*}v")) is not None
            }
            for row in rows.findall(".//{*}row")
        ]


AGES = [(0, 5), (6, 14), (15, 19), (20, 29), (30, 39), (40, 49), (50, 64), (65, 74), (75, None)]
COLUMNS = "DEGHIJKMN"


def parse(blob, year, label):
    def clean(s):
        return "".join(unicodedata.normalize("NFKC", s).split())

    rows = sheet(blob)
    title = clean("".join(rows[0].values()))
    era = f"平成{year - 1988}" if year <= 2018 else f"令和{year - 2018}"
    if label not in title or (
        era + "年" not in title
        and not (year == 2019 and ("平成31年" in title or "令和元年" in title))
    ):
        raise ValueError(title)
    if not any("市外移動+市内移動+その他増減" in clean(r.get("A", "")) for r in rows):
        raise ValueError(f"Unknown movement scope {year}")
    # 2021年以前は上下限が2行。総数行で見出しの終端を決める。
    start = next(i for i, r in enumerate(rows) if clean(r.get("A", "")) == "総数")
    for col, (lo, hi) in zip(COLUMNS, AGES, strict=True):
        header = clean("".join(r.get(col, "") for r in rows[start - 2 : start]))
        expected = f"{lo}~{hi}歳" if hi else f"{lo}歳以上"
        if not header.endswith(expected):
            raise ValueError((year, col, header))
    codes = {normalize_ward_name(clean(g.name_ja)): g.code for g in YOKOHAMA_GEOGRAPHIES.values()}
    groups = {}
    for r in rows[start:]:
        name = normalize_ward_name(clean(r.get("A", "")))
        if name in ("総数", "男", "女"):
            if name in groups:
                raise ValueError(f"Duplicate group {year} {name}")
            group = groups[name] = {}
            code = CITY_CODE
        elif name.endswith("区"):
            code = codes[name]
        else:
            continue
        values = [int(r[c]) for c in COLUMNS]
        if code in group or sum(values) != int(r["B"]):
            raise ValueError((year, name, label))
        group[code] = values
    for group in groups.values():
        if group.keys() != YOKOHAMA_GEOGRAPHIES.keys():
            raise ValueError(f"Missing ward {year}")
    for code, totals in groups["総数"].items():
        if totals != [x + y for x, y in zip(groups["男"][code], groups["女"][code], strict=True)]:
            raise ValueError((year, code, label))
    return groups


def build_migration(root, fetch, refresh):
    records = []
    sources = []
    for year, books in workbooks(root, fetch, refresh):
        sources.extend(b.to_audit_dict() for b in books)
        tables = [
            parse(b.content, year, label)
            for b, label in zip(books, ("転入", "転出", "社会増加"), strict=True)
        ]
        for sex, group in tables[0].items():
            for code in group:
                values = list(zip(*(t[sex][code] for t in tables), strict=True))
                if any(i < 0 or o < 0 or i - o != s for i, o, s in values):
                    raise ValueError((year, sex, code))
                if sex == "総数":
                    records.append(dict(period=str(year), geography_code=code, values=values))
    return dict(
        source_url=INDEX,
        source_name="横浜市「各年の人口動態」第6〜8表",
        definition="市外移動・市内移動・その他増減を含む男女計。転入等から転出等を引いた値が社会増減です。",
        ages=AGES,
        fields=["inflow", "outflow", "social"],
        records=records,
    ), sources
