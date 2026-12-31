"""Offline integration checks for regional source and publication boundaries."""

import json
from dataclasses import replace
from pathlib import Path

import pytest

from pipelines.common.adapters import Adapter, SourceBatch, resolve_adapter
from pipelines.common.geography import GEOGRAPHIES
from pipelines.common.http import fetch_resource
from pipelines.jobs.build_release import build_unified_release
from pipelines.sources.kanagawa.registry import YOKOHAMA
from pipelines.validation.datasets import raw_files


def test_region_can_register_without_changing_kanagawa(tmp_path):
    rows = GEOGRAPHIES + json.loads(Path("data/fixtures/phase2/saitama.json").read_bytes())

    def local(**kwargs):
        return [kwargs["fetch"]("https://example.org/sample", kwargs["path"]).content]

    second = Adapter(
        geography_id="jp-111007",
        prefecture_id="jp-110001",
        description="test",
        builders={"population": local},
        datasets={"population/population_city_annual.json": ("annual", "records")},
        source_groups={"saitama_annual": ("regional",)},
        catalogs=("shared/annual",),
        license_id="test",
    )
    groups = [("kanagawa", (YOKOHAMA,)), ("saitama", (second,))]
    assert resolve_adapter(YOKOHAMA.geography_id, groups=groups, rows=rows) is YOKOHAMA
    selected = resolve_adapter(second.geography_id, groups=groups, rows=rows)
    assert selected.domains("all") == ("population",)
    with pytest.raises(ValueError, match="Unknown domain"):
        selected.domains("finance")
    folder = tmp_path / "saitama/shared"
    folder.mkdir(parents=True)
    source = {
        "dataset_id": "regional",
        "status": "verified",
        "license_id": "test",
        "redistribution_allowed": True,
        "transformation_allowed": True,
    }
    info = {"registry_group_id": "annual", "domain": "population", "datasets": [source]}
    path = folder / "annual.json"
    path.write_text(json.dumps(info))
    assert selected.catalog(tmp_path, rows=rows) == {"regional": source}
    assert selected.builders["population"](fetch=SourceBatch(), path=path) == [path.read_bytes()]
    source["status"] = "deferred"
    path.write_text(json.dumps(info))
    with pytest.raises(ValueError, match="Unapproved"):
        selected.catalog(tmp_path, rows=rows)
    with pytest.raises(ValueError):
        resolve_adapter(second.geography_id, groups=[("kanagawa", (second,))], rows=rows)


@pytest.mark.parametrize(
    "other",
    [
        YOKOHAMA,
        replace(YOKOHAMA, datasets={"population/../file": ("id", "rows")}),
        replace(YOKOHAMA, prefecture_id="jp-110001"),
        replace(YOKOHAMA, source_groups={"unknown": ()}),
    ],
)
def test_invalid_registration(other):
    with pytest.raises(ValueError):
        resolve_adapter(
            "jp-141003", groups=[("kanagawa", (other, YOKOHAMA) if other is YOKOHAMA else (other,))]
        )


def test_registration_checked_before_fetch_or_pointer_write(tmp_path):
    def unexpected(*args, **kwargs):
        pytest.fail("fetch before validation")

    for options in [
        {"domain": "other"},
        {"geography_id": "jp-141097"},
        {"geography_id": "unknown"},
    ]:
        with pytest.raises(ValueError):
            build_unified_release(
                "test", tmp_path, tmp_path, batch=SourceBatch(unexpected), **options
            )
    assert not list(tmp_path.iterdir())


def test_shared_original_success_and_failure(tmp_path):
    calls = []

    def local(url, path, *, refresh):
        calls.append(url)
        if url.endswith("/bad"):
            raise ValueError("unreadable")
        return fetch_resource(url, path)

    batch = SourceBatch(local)
    path = tmp_path / "original"
    path.write_bytes(b"source")
    url = "https://example.org/original"
    first = batch(url, path)
    assert batch(url, tmp_path / "other") is first
    assert batch.audit(url) == first.to_audit_dict()
    with pytest.raises(ValueError, match="collision"):
        batch(url + "/bad", path)
    for _ in range(2):
        with pytest.raises(ValueError, match="unreadable"):
            batch(url + "/bad", tmp_path / "bad")
    assert batch(url, path) is first
    assert calls == [url, url + "/bad"]


def test_raw_lookup_ignores_other_regions(tmp_path):
    for sub in ("population", "jp-111007/population"):
        (tmp_path / sub).mkdir(parents=True)
        (tmp_path / sub / "same.csv").touch()
    assert raw_files(tmp_path, ["population"]) == {"same.csv": tmp_path / "population/same.csv"}
