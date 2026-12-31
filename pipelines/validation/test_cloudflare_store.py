"""Unit tests for direct Cloudflare R2/D1 clients and raw archive store (ADR 0010)."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest

from pipelines.common.cloudflare_store import CloudflareStore, R2Client, sign_s3_request
from pipelines.common.http import fetch_resource
from pipelines.common.raw_store import (
    LocalRawStore,
    R2RawStore,
    archive_key,
    latest_key,
    split_raw_key,
)


def test_sigv4_signature_is_deterministic():
    now = datetime(2026, 12, 31, 12, 0, 0, tzinfo=timezone.utc)
    headers = sign_s3_request(
        method="GET",
        url="https://acct.r2.cloudflarestorage.com/chikunai-ci-data/test.json",
        access_key_id="AKIAEXAMPLE",
        secret_access_key="SECRETEXAMPLE",
        now=now,
    )
    assert headers["x-amz-date"] == "20261231T120000Z"
    assert headers["Authorization"].startswith(
        "AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20261231/auto/s3/aws4_request"
    )
    assert "SignedHeaders=host;x-amz-content-sha256;x-amz-date" in headers["Authorization"]


def test_r2_client_read_write_head_list():
    objects: dict[str, tuple[bytes, str]] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/chikunai-ci-data")
        if request.method == "PUT":
            objects[path.lstrip("/")] = (
                request.content,
                request.headers.get("content-type", "application/octet-stream"),
            )
            return httpx.Response(200)
        if request.method == "GET" and request.url.params.get("list-type") == "2":
            prefix = request.url.params.get("prefix", "")
            keys = sorted(k for k in objects if k.startswith(prefix))
            items = "".join(f"<Contents><Key>{k}</Key></Contents>" for k in keys)
            xml = (
                '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
                f"{items}<IsTruncated>false</IsTruncated></ListBucketResult>"
            )
            return httpx.Response(200, content=xml.encode("utf-8"))
        key = path.lstrip("/")
        if key not in objects:
            return httpx.Response(404)
        blob, ctype = objects[key]
        if request.method == "HEAD":
            return httpx.Response(200, headers={"content-type": ctype})
        return httpx.Response(200, content=blob, headers={"content-type": ctype})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    r2 = R2Client(
        endpoint="https://acct.r2.cloudflarestorage.com",
        bucket="chikunai-ci-data",
        access_key_id="id",
        secret_access_key="secret",
        client=client,
    )

    assert r2.read("missing.json") is None
    assert r2.head("missing.json") is None
    r2.write("releases/jp-14/jp-141003/a.json", b'{"ok":true}')
    assert r2.read("releases/jp-14/jp-141003/a.json") == b'{"ok":true}'
    assert r2.head("releases/jp-14/jp-141003/a.json") is not None
    assert r2.list("releases/") == ["releases/jp-14/jp-141003/a.json"]


def test_cloudflare_store_d1_batch_and_sql():
    captured: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            body = json.loads(request.content)
            captured.append(body)
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "result": [{"success": True, "results": [{"snapshot_id": "s1"}]}]
                    * len(body["batch"]),
                },
            )
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    r2 = R2Client(
        endpoint="https://acct.r2.cloudflarestorage.com",
        bucket="chikunai-ci-data",
        access_key_id="id",
        secret_access_key="secret",
        client=client,
    )
    store = CloudflareStore(
        account_id="acct",
        api_token="token",
        database_id="db-id",
        database_name="chikunai-ci-db",
        r2=r2,
        client=client,
    )
    rows = store.sql({"sql": "SELECT ? AS snapshot_id", "params": ["s1"]})
    assert rows == [{"snapshot_id": "s1"}]
    assert captured[0]["batch"] == [{"sql": "SELECT ? AS snapshot_id", "params": ["s1"]}]


def test_raw_store_local_and_r2_archive(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHIKUNAI_PREFECTURE", "kanagawa")
    monkeypatch.setenv("CHIKUNAI_GEOGRAPHY_ID", "jp-141003")

    local = LocalRawStore(tmp_path)
    meta = {
        "url": "https://example.invalid/pop.csv",
        "sha256": hashlib.sha256(b"v1").hexdigest(),
        "size_bytes": 2,
        "fetched_at": "2026-12-31T00:00:00Z",
        "etag": '"e1"',
        "modified": None,
    }
    assert local.load("population/pop.csv") is None
    local.save("population/pop.csv", b"v1", meta)
    assert local.load("population/pop.csv") == (b"v1", meta)

    objects: dict[str, bytes] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        key = request.url.path.removeprefix("/chikunai-ci-raw-archive/")
        if request.method == "PUT":
            objects[key] = request.content
            return httpx.Response(200)
        if key not in objects:
            return httpx.Response(404)
        if request.method == "HEAD":
            return httpx.Response(200)
        return httpx.Response(200, content=objects[key])

    r2 = R2Client(
        endpoint="https://acct.r2.cloudflarestorage.com",
        bucket="chikunai-ci-raw-archive",
        access_key_id="id",
        secret_access_key="secret",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    archive = R2RawStore(r2)
    archive.save("population/pop.csv", b"v1", meta)
    parts = split_raw_key("population/pop.csv")
    assert latest_key(parts) in objects
    assert archive_key(parts, meta["sha256"]) in objects
    loaded = archive.load("population/pop.csv")
    assert loaded is not None and loaded[0] == b"v1"
    assert loaded[1]["geography_id"] == "jp-141003"


def test_fetch_resource_reuses_r2_304(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHIKUNAI_PREFECTURE", "kanagawa")
    monkeypatch.setenv("CHIKUNAI_GEOGRAPHY_ID", "jp-141003")

    payload = b"hello"
    sha = hashlib.sha256(payload).hexdigest()
    store_data: dict[str, tuple[bytes, dict]] = {
        "population/sample.csv": (
            payload,
            {
                "url": "https://example.invalid/sample.csv",
                "sha256": sha,
                "size_bytes": len(payload),
                "fetched_at": "2026-12-30T00:00:00Z",
                "etag": '"abc"',
                "modified": None,
            },
        )
    }

    class FakeStore:
        def __init__(self) -> None:
            self.saved = 0

        def load(self, relative_key: str):
            return store_data.get(relative_key)

        def save(self, relative_key: str, content: bytes, metadata: dict, *, unchanged=False):
            if not unchanged:
                self.saved += 1

    fake = FakeStore()

    class NotModifiedClient:
        def __init__(self, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url, headers=None):
            assert headers and headers.get("If-None-Match") == '"abc"'
            return httpx.Response(304, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "Client", NotModifiedClient)
    res = fetch_resource(
        "https://example.invalid/sample.csv",
        tmp_path / "raw/population/sample.csv",
        refresh=True,
        raw_store=fake,
    )
    assert res.content == payload
    assert res.sha256 == sha
    assert fake.saved == 0
