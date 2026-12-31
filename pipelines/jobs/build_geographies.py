"""Generate the shared registry without reading its previous version."""

import argparse
import json
from pathlib import Path

from pipelines.common.geography_validation import validate

SCHEMAS = Path(__file__).resolve().parents[2] / "schemas"


def generate(directory):
    rows = []
    for path in sorted(directory.glob("*.json")):
        group = validate(json.loads(path.read_bytes()))
        (root,) = [g for g in group if g["level"] == "prefecture"]
        if (
            root["slug"] != path.stem
            or root["code"][2:5] != "000"
            or not 1 <= int(root["code"][:2]) <= 47
        ):
            raise ValueError(f"Invalid prefecture file: {path}")
        rows.extend(group)
    if not rows:
        raise ValueError("Missing prefecture files")
    return json.dumps(validate(rows), ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    output = SCHEMAS / "geographies.json"
    content = generate(SCHEMAS / "geographies")
    if args.check:
        if output.read_bytes() != content.encode():
            raise SystemExit("Regenerate schemas/geographies.json")
    else:
        output.write_text(content, encoding="utf-8")
