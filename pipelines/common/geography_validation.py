"""Shared administrative geography registry, independent of source adapters."""

import re
from datetime import UTC, date, datetime

MUNICIPALITIES = {"city", "town", "village", "special_ward"}
RESERVED = {
    "prefecture",
    "compare",
    "municipalities",
    "themes",
    "data",
    "api",
    "about",
    "search",
    "assets",
    "_astro",
}


def active(g, day):
    return (g["valid_from"] is None or g["valid_from"] <= day) and (
        g["valid_to"] is None or day < g["valid_to"]
    )


def validate(rows, day=None):
    day = day or datetime.now(UTC).date().isoformat()
    if date.fromisoformat(day).isoformat() != day:
        raise ValueError(day)
    by_id = {g["id"]: g for g in rows}
    for field in ("id", "code"):
        if len({g[field] for g in rows}) != len(rows):
            raise ValueError(f"Duplicate geography {field}")
    slugs = set()
    orders = {}
    for g in rows:
        code = g["code"]
        if not re.fullmatch(r"[0-9]{6}", code):
            raise ValueError(code)
        check = (11 - sum(int(n) * (6 - i) for i, n in enumerate(code[:5])) % 11) % 10
        if check != int(code[-1]):
            raise ValueError(f"Invalid check digit: {code}")
        parent = by_id.get(g["parent_id"])
        if not isinstance(g["id"], str) or not g["id"] or type(g["display_order"]) is not int:
            raise ValueError(code)
        if g["level"] == "prefecture":
            if g["parent_id"] is not None or g["display_order"] != 0:
                raise ValueError(code)
        elif g["level"] in MUNICIPALITIES:
            if (
                not parent
                or parent["level"] != "prefecture"
                or g["display_order"] != 0
                or (g["level"] == "special_ward" and parent["code"] != "130001")
            ):
                raise ValueError(code)
        elif (
            g["level"] != "ward"
            or not parent
            or parent["level"] != "city"
            or g["display_order"] <= 0
        ):
            raise ValueError(code)
        start, end = (
            date.fromisoformat(g[k]) if g[k] is not None else None
            for k in ("valid_from", "valid_to")
        )
        if start and end and start >= end:
            raise ValueError(code)
        if any(d and d.isoformat() != g[k] for d, k in ((start, "valid_from"), (end, "valid_to"))):
            raise ValueError(code)
        if parent and (
            parent["code"][:2] != code[:2]
            or (parent["valid_from"] and (not start or g["valid_from"] < parent["valid_from"]))
            or (parent["valid_to"] and (not end or g["valid_to"] > parent["valid_to"]))
        ):
            raise ValueError(f"Outside parent scope: {code}")
        slug = g["slug"]
        if (
            not re.fullmatch("[a-z][a-z0-9-]*", slug)
            or (g["level"] in MUNICIPALITIES and slug in RESERVED)
            or (g["level"] == "ward" and slug == "compare")
        ):
            raise ValueError(slug)
        key = (g["parent_id"], slug)
        if key in slugs:
            raise ValueError(f"Duplicate slug: {slug}")
        slugs.add(key)
        if g["level"] == "ward":
            order = (g["parent_id"], g["display_order"])
            orders.setdefault(order, []).append((start or date.min, end))
    for periods in orders.values():
        previous = date.min
        for start, end in sorted(periods, key=lambda p: p[0]):
            if previous is None or start < previous:
                raise ValueError("Overlapping ward display order")
            previous = end
    return rows
