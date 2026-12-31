import hashlib
import json
from pathlib import Path


def write_json(path: Path, payload: dict) -> tuple[int, str]:
    path.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(
        payload, allow_nan=False, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    path.write_bytes(encoded)
    return len(encoded), hashlib.sha256(encoded).hexdigest()
