"""Shared administrative geography registry."""

import json
from datetime import UTC, datetime
from pathlib import Path

from pipelines.common.geography_validation import MUNICIPALITIES, active, validate

GEOGRAPHIES = validate(
    json.loads((Path(__file__).resolve().parents[2] / "schemas/geographies.json").read_bytes())
)


def municipality_members(key, rows=GEOGRAPHIES, day=None, *, prefecture_id=None):
    day = day or datetime.now(UTC).date().isoformat()
    members = [g for g in validate(rows, day) if active(g, day)]
    matches = [
        g
        for g in members
        if g["level"] in MUNICIPALITIES
        and (g["id"] == key or g["slug"] == key)
        and (prefecture_id is None or g["parent_id"] == prefecture_id)
    ]
    if len(matches) != 1:
        raise ValueError(f"Unknown or ambiguous municipality: {key}")
    city = matches[0]
    return [
        city,
        *sorted(
            (g for g in members if g["parent_id"] == city["id"]), key=lambda g: g["display_order"]
        ),
    ]
