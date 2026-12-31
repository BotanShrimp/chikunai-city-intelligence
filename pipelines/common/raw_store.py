"""Raw source archive abstraction supporting local disk and private R2 storage.

Key layout (ADR 0010):
- Mutable latest cache (for HTTP conditional GET):
    raw/{prefecture}/{geography_id}/{domain}/latest/{filename}
    raw/{prefecture}/{geography_id}/{domain}/latest/{filename}.http.json
- Immutable audit archive:
    raw/{prefecture}/{geography_id}/{domain}/by-sha256/{sha256}/{filename}
    raw/{prefecture}/{geography_id}/{domain}/by-sha256/{sha256}/{filename}.http.json
"""

from __future__ import annotations

import json
import mimetypes
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from pipelines.common.cloudflare_store import R2Client


class RawArchiveStore(Protocol):
    """Interface for persisting and retrieving verified raw upstream files."""

    def load(self, relative_key: str) -> tuple[bytes, dict] | None: ...

    def save(
        self,
        relative_key: str,
        content: bytes,
        metadata: dict,
        *,
        unchanged: bool = False,
    ) -> None: ...


@dataclass(frozen=True)
class RawKeyParts:
    prefecture: str
    geography_id: str
    domain: str
    filename: str


def split_raw_key(relative_key: str) -> RawKeyParts:
    parts = [part for part in relative_key.strip("/").split("/") if part]
    if len(parts) == 2:
        domain, filename = parts
        return RawKeyParts(
            prefecture=os.getenv("CHIKUNAI_PREFECTURE", "kanagawa"),
            geography_id=os.getenv("CHIKUNAI_GEOGRAPHY_ID", "jp-141003"),
            domain=domain,
            filename=filename,
        )
    if len(parts) >= 3:
        geography_id, domain = parts[0], parts[1]
        filename = "/".join(parts[2:])
        return RawKeyParts(
            prefecture=os.getenv("CHIKUNAI_PREFECTURE", "kanagawa"),
            geography_id=geography_id,
            domain=domain,
            filename=filename,
        )
    return RawKeyParts(
        prefecture=os.getenv("CHIKUNAI_PREFECTURE", "kanagawa"),
        geography_id=os.getenv("CHIKUNAI_GEOGRAPHY_ID", "jp-141003"),
        domain="misc",
        filename=relative_key.lstrip("/"),
    )


def latest_key(parts: RawKeyParts) -> str:
    return f"raw/{parts.prefecture}/{parts.geography_id}/{parts.domain}/latest/{parts.filename}"


def archive_key(parts: RawKeyParts, sha256: str) -> str:
    return (
        f"raw/{parts.prefecture}/{parts.geography_id}/{parts.domain}"
        f"/by-sha256/{sha256}/{parts.filename}"
    )


def _content_type(filename: str) -> str:
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


class LocalRawStore:
    """Default local filesystem store rooted at data/raw (no credentials required)."""

    def __init__(self, root: Path) -> None:
        self.root = root

    def _resolve(self, relative_key: str) -> tuple[Path, Path]:
        target = self.root / relative_key
        meta = target.with_name(target.name + ".http.json")
        return target, meta

    def load(self, relative_key: str) -> tuple[bytes, dict] | None:
        target, meta = self._resolve(relative_key)
        if not target.is_file():
            return None
        content = target.read_bytes()
        record: dict = {}
        if meta.is_file():
            try:
                record = json.loads(meta.read_bytes())
            except ValueError, TypeError:
                record = {}
        return content, record

    def save(
        self,
        relative_key: str,
        content: bytes,
        metadata: dict,
        *,
        unchanged: bool = False,
    ) -> None:
        if unchanged:
            return
        target, meta = self._resolve(relative_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        meta_bytes = json.dumps(metadata, ensure_ascii=False).encode("utf-8")
        for path, blob in ((target, content), (meta, meta_bytes)):
            temp = path.with_name(path.name + ".part")
            temp.write_bytes(blob)
            temp.replace(path)


class R2RawStore:
    """Private R2 raw archive store following ADR 0010 key conventions."""

    def __init__(self, client: R2Client) -> None:
        self.client = client

    def load(self, relative_key: str) -> tuple[bytes, dict] | None:
        parts = split_raw_key(relative_key)
        key = latest_key(parts)
        content = self.client.read(key)
        if content is None:
            return None
        meta_bytes = self.client.read(key + ".http.json")
        record: dict = {}
        if meta_bytes is not None:
            try:
                record = json.loads(meta_bytes)
            except ValueError, TypeError:
                record = {}
        return content, record

    def save(
        self,
        relative_key: str,
        content: bytes,
        metadata: dict,
        *,
        unchanged: bool = False,
    ) -> None:
        if unchanged:
            return
        parts = split_raw_key(relative_key)
        sha256 = metadata["sha256"]
        enriched = {
            **metadata,
            "prefecture": parts.prefecture,
            "geography_id": parts.geography_id,
            "domain": parts.domain,
        }
        meta_bytes = json.dumps(enriched, ensure_ascii=False).encode("utf-8")
        mime = _content_type(parts.filename)

        # Immutable archive entry is written once (skip if already present).
        immutable = archive_key(parts, sha256)
        if self.client.head(immutable) is None:
            self.client.write(immutable, content, content_type=mime)
            self.client.write(immutable + ".http.json", meta_bytes, content_type="application/json")

        # Mutable latest pointer supports conditional GET on subsequent runs.
        mutable = latest_key(parts)
        self.client.write(mutable, content, content_type=mime)
        self.client.write(mutable + ".http.json", meta_bytes, content_type="application/json")


def resolve_raw_store(cache_path: Path | None = None) -> RawArchiveStore | None:
    """Return R2RawStore when CHIKUNAI_RAW_BUCKET is configured, else LocalRawStore."""
    bucket = os.getenv("CHIKUNAI_RAW_BUCKET", "").strip()
    if bucket:
        client = R2Client.from_env(
            bucket=bucket,
            endpoint_env="R2_RAW_ENDPOINT",
            access_key_env="R2_RAW_ACCESS_KEY_ID",
            secret_key_env="R2_RAW_SECRET_ACCESS_KEY",
        )
        return R2RawStore(client)
    if cache_path is None:
        return None
    return LocalRawStore(Path("data/raw"))
