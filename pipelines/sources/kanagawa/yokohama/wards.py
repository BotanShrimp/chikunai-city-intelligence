"""Official geography codes for Yokohama City and its 18 wards."""

from __future__ import annotations

from dataclasses import dataclass

from pipelines.common.geography import municipality_members


@dataclass(frozen=True)
class GeographyEntry:
    code: str
    name_ja: str
    name_en: str
    is_city: bool
    display_order: int


_members = municipality_members("jp-141003")
CITY_CODE = _members[0]["code"]
YOKOHAMA_GEOGRAPHIES = {
    g["code"]: GeographyEntry(
        g["code"], g["name_ja"], g["name_en"], g["level"] == "city", g["display_order"]
    )
    for g in _members
}

WARD_CODES: frozenset[str] = frozenset(
    code for code, entry in YOKOHAMA_GEOGRAPHIES.items() if not entry.is_city
)


def normalize_ward_name(name: str) -> str:
    """Normalize minor katakana variants (e.g. 保土ヶ谷区 -> 保土ケ谷区)."""
    return name.strip().replace("ヶ", "ケ")


def validate_geography_code(code: str, name: str) -> GeographyEntry:
    """Validate an official 6-digit municipality/ward code and name."""
    cleaned_code = code.strip()
    if cleaned_code not in YOKOHAMA_GEOGRAPHIES:
        raise ValueError(f"Unknown Yokohama geography code: {cleaned_code!r} ({name!r})")
    entry = YOKOHAMA_GEOGRAPHIES[cleaned_code]
    cleaned_name = normalize_ward_name(name)
    if cleaned_name != entry.name_ja:
        raise ValueError(
            f"Geography name mismatch for code {cleaned_code}: "
            f"expected {entry.name_ja!r}, got {name!r}"
        )
    return entry
