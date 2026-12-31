"""Direct Python clients for Cloudflare R2 (S3-compatible SigV4) and D1 REST API.

Eliminates Node.js / wrangler subprocess overhead from Python batch jobs.
Uses only Python standard library + httpx so no extra dependencies are required.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlsplit

import httpx

DEFAULT_TIMEOUT_SECONDS = 120.0
EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
S3_XML_NS = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"}


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _hmac_sha256(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()


def _sigv4_signing_key(secret_key: str, date_stamp: str, region: str, service: str) -> bytes:
    k_date = _hmac_sha256(f"AWS4{secret_key}".encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, service)
    return _hmac_sha256(k_service, "aws4_request")


def _encode_uri_path(path: str) -> str:
    return "/".join(quote(segment, safe="-_.~") for segment in path.split("/"))


def _canonical_query(params: dict[str, str]) -> str:
    if not params:
        return ""
    return "&".join(
        f"{quote(k, safe='-_.~')}={quote(params[k], safe='-_.~')}" for k in sorted(params)
    )


def sign_s3_request(
    *,
    method: str,
    url: str,
    access_key_id: str,
    secret_access_key: str,
    region: str = "auto",
    service: str = "s3",
    query_params: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
    payload: bytes = b"",
    now: datetime | None = None,
) -> dict[str, str]:
    """Compute AWS Signature Version 4 headers for an S3-compatible R2 request."""
    parsed = urlsplit(url)
    host = parsed.netloc
    path = _encode_uri_path(parsed.path or "/")
    params = query_params or {}
    timestamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    amz_date = timestamp.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = timestamp.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(payload).hexdigest() if payload else EMPTY_SHA256

    canonical_headers_map = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if headers:
        for key, value in headers.items():
            canonical_headers_map[key.lower().strip()] = " ".join(value.strip().split())

    sorted_header_names = sorted(canonical_headers_map)
    canonical_headers = "".join(
        f"{name}:{canonical_headers_map[name]}\n" for name in sorted_header_names
    )
    signed_headers = ";".join(sorted_header_names)

    canonical_request = "\n".join(
        [
            method.upper(),
            path,
            _canonical_query(params),
            canonical_headers,
            signed_headers,
            payload_hash,
        ]
    )
    credential_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    signing_key = _sigv4_signing_key(secret_access_key, date_stamp, region, service)
    signature = hmac.new(signing_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    result = dict(headers or {})
    result["x-amz-date"] = amz_date
    result["x-amz-content-sha256"] = payload_hash
    result["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={access_key_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    return result


class R2Client:
    """Minimal S3-compatible R2 client supporting get, put, head, and list."""

    def __init__(
        self,
        *,
        endpoint: str,
        bucket: str,
        access_key_id: str,
        secret_access_key: str,
        region: str = "auto",
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        client: httpx.Client | None = None,
    ) -> None:
        self.endpoint = endpoint.rstrip("/")
        self.bucket = bucket
        self.access_key_id = access_key_id
        self.secret_access_key = secret_access_key
        self.region = region
        self.timeout = timeout
        self._client = client

    @classmethod
    def from_env(
        cls,
        *,
        bucket: str,
        endpoint_env: str = "R2_ENDPOINT",
        access_key_env: str = "R2_ACCESS_KEY_ID",
        secret_key_env: str = "R2_SECRET_ACCESS_KEY",
    ) -> R2Client:
        endpoint = os.getenv(endpoint_env)
        if not endpoint:
            account_id = os.getenv("CLOUDFLARE_ACCOUNT_ID")
            _require(bool(account_id), f"Missing {endpoint_env} or CLOUDFLARE_ACCOUNT_ID")
            endpoint = f"https://{account_id}.r2.cloudflarestorage.com"
        access_key_id = os.getenv(access_key_env, "")
        secret_access_key = os.getenv(secret_key_env, "")
        _require(
            bool(access_key_id and secret_access_key),
            f"Missing R2 credentials ({access_key_env}, {secret_key_env})",
        )
        return cls(
            endpoint=endpoint,
            bucket=bucket,
            access_key_id=access_key_id,
            secret_access_key=secret_access_key,
        )

    def _object_url(self, key: str) -> str:
        clean = key.lstrip("/")
        return f"{self.endpoint}/{self.bucket}/{clean}"

    def _request(
        self,
        method: str,
        url: str,
        *,
        query_params: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
        content: bytes = b"",
    ) -> httpx.Response:
        signed_headers = sign_s3_request(
            method=method,
            url=url,
            access_key_id=self.access_key_id,
            secret_access_key=self.secret_access_key,
            region=self.region,
            query_params=query_params,
            headers=headers,
            payload=content,
        )
        if self._client is not None:
            return self._client.request(
                method,
                url,
                params=query_params,
                headers=signed_headers,
                content=content if method in ("PUT", "POST") else None,
                timeout=self.timeout,
            )
        with httpx.Client(timeout=self.timeout) as client:
            return client.request(
                method,
                url,
                params=query_params,
                headers=signed_headers,
                content=content if method in ("PUT", "POST") else None,
            )

    def read(self, key: str) -> bytes | None:
        response = self._request("GET", self._object_url(key))
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return response.content

    def write(
        self,
        key: str,
        blob: bytes,
        *,
        content_type: str = "application/json",
    ) -> None:
        response = self._request(
            "PUT",
            self._object_url(key),
            headers={"content-type": content_type},
            content=blob,
        )
        response.raise_for_status()

    def head(self, key: str) -> dict[str, str] | None:
        response = self._request("HEAD", self._object_url(key))
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return dict(response.headers)

    def list(self, prefix: str = "") -> list[str]:
        keys: list[str] = []
        continuation_token: str | None = None
        url = f"{self.endpoint}/{self.bucket}"
        while True:
            params: dict[str, str] = {"list-type": "2"}
            if prefix:
                params["prefix"] = prefix
            if continuation_token:
                params["continuation-token"] = continuation_token
            response = self._request("GET", url, query_params=params)
            response.raise_for_status()
            root = ET.fromstring(response.content)
            for node in root.findall("s3:Contents/s3:Key", S3_XML_NS):
                if node.text:
                    keys.append(node.text)
            truncated = root.findtext("s3:IsTruncated", default="false", namespaces=S3_XML_NS)
            if truncated.lower() != "true":
                break
            continuation_token = root.findtext("s3:NextContinuationToken", namespaces=S3_XML_NS)
            if not continuation_token:
                break
        return keys


class CloudflareStore:
    """Publication store backed directly by Cloudflare D1 REST API and R2 S3 API."""

    def __init__(
        self,
        *,
        account_id: str,
        api_token: str,
        database_id: str,
        database_name: str,
        r2: R2Client,
        d1_endpoint: str = "https://api.cloudflare.com/client/v4",
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        client: httpx.Client | None = None,
    ) -> None:
        self.account_id = account_id
        self.api_token = api_token
        self.database_id = database_id
        self.database_name = database_name
        self.r2 = r2
        self.d1_endpoint = d1_endpoint.rstrip("/")
        self.timeout = timeout
        self._client = client

    @classmethod
    def from_env(
        cls,
        *,
        bucket: str,
        db_name: str,
        targets_path: Path = Path("ops/targets.json"),
    ) -> CloudflareStore:
        target = json.loads(targets_path.read_text())["municipality"]["d1_databases"][0]
        _require(target["database_name"] == db_name, "Mismatched publication database")
        account_id = os.environ["CLOUDFLARE_ACCOUNT_ID"]
        api_token = os.environ["CLOUDFLARE_API_TOKEN"]
        r2 = R2Client.from_env(bucket=bucket)
        return cls(
            account_id=account_id,
            api_token=api_token,
            database_id=target["database_id"],
            database_name=db_name,
            r2=r2,
        )

    def sql(self, statement: str | dict) -> list[dict]:
        return self.batch([statement])[0]["results"]

    def batch(self, statements: list[str | dict]) -> list[dict]:
        """Send a single D1 batch; commit the index and revision together."""
        url = f"{self.d1_endpoint}/accounts/{self.account_id}/d1/database/{self.database_id}/query"
        headers = {"Authorization": f"Bearer {self.api_token}"}
        payload = {
            "batch": [{"sql": stmt} if isinstance(stmt, str) else stmt for stmt in statements]
        }
        if self._client is not None:
            response = self._client.post(url, headers=headers, json=payload, timeout=self.timeout)
        else:
            response = httpx.post(url, headers=headers, json=payload, timeout=self.timeout)
        response.raise_for_status()
        body = response.json()
        _require(
            body["success"]
            and len(body["result"]) == len(statements)
            and all(item["success"] for item in body["result"]),
            "D1 publication batch failed",
        )
        return body["result"]

    def read(self, key: str) -> bytes | None:
        return self.r2.read(key)

    def write(self, key: str, blob: bytes) -> None:
        self.r2.write(key, blob, content_type="application/json")
