from datetime import date, timedelta

import httpx
import pytest

from pipelines.common.http import fetch_resource
from pipelines.jobs.release_monitor import overdue, record_history


@pytest.mark.parametrize("status", [304, 412, 200])
def test_conditional_download(tmp_path, monkeypatch, status):
    path = tmp_path / "source.csv"
    url = "https://example.invalid/source.csv"
    calls = []

    def get(client, target, headers=None):
        calls.append(headers)
        code = status if len(calls) == 2 else 200
        return httpx.Response(
            code,
            request=httpx.Request("GET", target),
            headers={"ETag": '"v1"', "Last-Modified": "Tue, 01 Dec 2026 00:00:00 GMT"},
            content=b"first" if len(calls) == 1 else b"changed",
        )

    monkeypatch.setattr(httpx.Client, "get", get)
    # The HTTP method is mocked; transport selection must not depend on a host proxy.
    for key in ("ALL_PROXY", "HTTPS_PROXY", "HTTP_PROXY", "all_proxy", "https_proxy", "http_proxy"):
        monkeypatch.delenv(key, raising=False)
    first = fetch_resource(url, path, refresh=True)
    second = fetch_resource(url, path, refresh=True)
    assert second.content == (first.content if status == 304 else b"changed")
    assert path.read_bytes() == second.content
    if status == 304:
        assert second.fetched_at == first.fetched_at
        assert calls[1]["If-None-Match"] == '"v1"'
        assert "If-Modified-Since" in calls[1]
    if status == 412:
        assert len(calls) == 3 and not calls[-1]
    path.write_bytes(b"broken")
    fetch_resource(url, path, refresh=True)
    assert not calls[-1] and path.read_bytes() == b"changed"


@pytest.mark.parametrize(
    "path,end,deadline",
    [
        ("population/population_ward_monthly.json", "2026-12-01", date(2027, 1, 21)),
        ("population/population_age_ward.json", "2026-01-01", date(2027, 3, 1)),
        ("population/population_city_annual.json", "2026-01-01", date(2027, 6, 1)),
        ("finance/finance_general_account.json", "FY2025", date(2028, 1, 1)),
    ],
)
def test_freshness_threshold(path, end, deadline):
    data = [{"path": path, "period": end + ".." + end}]
    assert not overdue(data, deadline - timedelta(days=1))
    assert path in overdue(data, deadline)[0]


def test_history_retention():
    before = {"release_id": "old", "datasets": [], "history": [{}] * 20}
    after = {"release_id": "new", "datasets": [], "generated_at": "2026-12-01T00:00:00Z"}
    history = record_history(before, after)
    assert len(history) == 20 and history[0]["previous"] == "old"
