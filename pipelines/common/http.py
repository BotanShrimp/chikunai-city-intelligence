"""HTTP fetch helper with timeout, retries, backoff, caching, and SHA-256 audit metadata."""

from __future__ import annotations

import hashlib
import json
import os
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import httpx

from pipelines.common.raw_store import RawArchiveStore, resolve_raw_store

DEFAULT_USER_AGENT = "yokohama-ci-pipeline/0.1 (+https://www.chikunai.jp/)"
DEFAULT_TIMEOUT_SECONDS = 30.0
DEFAULT_MAX_RETRIES = 3


@dataclass(frozen=True)
class FetchedResource:
    """Raw upstream resource paired with reproducibility audit metadata."""

    url: str
    content: bytes
    sha256: str
    size_bytes: int
    fetched_at: str

    def to_audit_dict(self) -> dict[str, str | int]:
        return {
            "url": self.url,
            "sha256": self.sha256,
            "size_bytes": self.size_bytes,
            "fetched_at": self.fetched_at,
        }


def _build_resource(url: str, content: bytes, fetched_at: str) -> FetchedResource:
    return FetchedResource(
        url=url,
        content=content,
        sha256=hashlib.sha256(content).hexdigest(),
        size_bytes=len(content),
        fetched_at=fetched_at,
    )


def _relative_raw_key(cache_path: Path) -> str:
    parts = cache_path.parts
    if "raw" in parts:
        idx = len(parts) - 1 - parts[::-1].index("raw")
        if idx + 1 < len(parts):
            return "/".join(parts[idx + 1 :])
    return cache_path.as_posix().lstrip("/")


def fetch_resource(
    url: str,
    cache_path: Path | None = None,
    *,
    refresh: bool = False,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_retries: int = DEFAULT_MAX_RETRIES,
    raw_store: RawArchiveStore | None = None,
) -> FetchedResource:
    """Fetch raw bytes from URL with SHA-256 audit metadata, optionally caching locally or in R2."""
    cached = None
    validators = {}
    meta = cache_path.with_name(cache_path.name + ".http.json") if cache_path else None
    store = raw_store
    relative_key = _relative_raw_key(cache_path) if cache_path else None
    if store is None and cache_path is not None and os.getenv("CHIKUNAI_RAW_BUCKET", "").strip():
        store = resolve_raw_store(cache_path)

    if cache_path and cache_path.is_file():
        content = cache_path.read_bytes()
        stamp = datetime.fromtimestamp(cache_path.stat().st_mtime, tz=timezone.utc)
        cached = _build_resource(url, content, stamp.strftime("%Y-%m-%dT%H:%M:%SZ"))
        if meta.is_file():
            try:
                record = json.loads(meta.read_bytes())
                if record["url"] != url or record["sha256"] != cached.sha256:
                    cached = None
                else:
                    datetime.fromisoformat(record["fetched_at"])
                    cached = _build_resource(url, content, record["fetched_at"])
                    for name, header in [
                        ("etag", "If-None-Match"),
                        ("modified", "If-Modified-Since"),
                    ]:
                        if record.get(name):
                            validators[header] = record[name]
            except KeyError, ValueError, TypeError:
                cached = None
                validators.clear()
        if cached and not refresh:
            return cached
    elif (
        store is not None and relative_key is not None and os.environ.get("CHIKUNAI_OFFLINE") != "1"
    ):
        loaded = store.load(relative_key)
        if loaded is not None:
            content, record = loaded
            built = _build_resource(
                url, content, datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            )
            try:
                if record["url"] == url and record["sha256"] == built.sha256:
                    datetime.fromisoformat(record["fetched_at"])
                    cached = _build_resource(url, content, record["fetched_at"])
                    for name, header in [
                        ("etag", "If-None-Match"),
                        ("modified", "If-Modified-Since"),
                    ]:
                        if record.get(name):
                            validators[header] = record[name]
            except KeyError, ValueError, TypeError:
                cached = None
                validators.clear()
            if cached and not refresh:
                if cache_path and not cache_path.is_files():
                    cache_path.parent.mkdir(parents=True, exist_ok=True)
                    cache_path.write_bytes(cached.content)
                return cached

    if os.environ.get("CHIKUNAI_OFFLINE") == "1":
        raise FileNotFoundError(f"No verified local source: {cache_path}")

    last_error: Exception | None = None
    headers = {"User-Agent": DEFAULT_USER_AGENT}

    with httpx.Client(timeout=timeout, follow_redirects=True, headers=headers) as client:
        for attempt in range(1, max_retries + 1):
            try:
                response = client.get(url, headers=validators)
                if response.status_code == 304 and cached and validators:
                    print(f"HTTP 304: {cache_path.name}")
                    if cache_path and not cache_path.is_file():
                        cache_path.parent.mkdir(parents=True, exist_ok=True)
                        cache_path.write_bytes(cached.content)
                    return cached
                if response.status_code == 412 and validators:
                    validators.clear()
                    response = client.get(url)
                response.raise_for_status()
                if response.status_code != 200 or not response.content:
                    raise ValueError(f"Unexpected response for {url}")
                result = _build_resource(
                    url, response.content, datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                )
                if cache_path:
                    cache_path.parent.mkdir(parents=True, exist_ok=True)
                    record = {
                        **result.to_audit_dict(),
                        "etag": response.headers.get("etag"),
                        "modified": response.headers.get("last-modified"),
                    }
                    for target, blob in [
                        (cache_path, result.content),
                        (meta, json.dumps(record).encode()),
                    ]:
                        temp = target.with_name(target.name + ".part")
                        temp.write_bytes(blob)
                        temp.replace(target)
                    if store is not None and relative_key is not None:
                        store.save(relative_key, result.content, record, unchanged=False)
                return result
            except (httpx.HTTPError, OSError) as exc:
                last_error = exc
                if attempt < max_retries:
                    time.sleep(1.5 * attempt)

    raise RuntimeError(f"Failed to fetch {url} after {max_retries} attempts: {last_error}")


def fetch_bytes(
    url: str,
    cache_path: Path | None = None,
    *,
    refresh: bool = False,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_retries: int = DEFAULT_MAX_RETRIES,
) -> bytes:
    """Fetch raw bytes from URL, optionally caching to local disk."""
    return fetch_resource(
        url,
        cache_path,
        refresh=refresh,
        timeout=timeout,
        max_retries=max_retries,
    ).content
