import hashlib
import json
from pathlib import Path

import duckdb
import pytest

from pipelines.common.geography import GEOGRAPHIES, municipality_members, validate
from pipelines.jobs.build_analytics import create_schema, ingest, observations

SAMPLE = json.loads(Path("data/fixtures/analytics.json").read_bytes())
MEMBERS = municipality_members("yokohama")


def test_registry():
    assert len(MEMBERS) == 19
    assert MEMBERS[0]["code"] == "141003"
    with pytest.raises(ValueError):
        validate([*GEOGRAPHIES, GEOGRAPHIES[0]])
    for override in (
        {"parent_id": None},
        {"slug": "compare"},
        {"slug": MEMBERS[2]["slug"]},
        {"code": "141012"},
    ):
        with pytest.raises(ValueError):
            validate([{**g, **override} if g == MEMBERS[1] else g for g in GEOGRAPHIES])


def test_facts(tmp_path):
    manifest = {"datasets": [], "municipality_code": MEMBERS[0]["code"]}
    for path, data in SAMPLE.items():
        if "monthly" in path:
            continue
        file = tmp_path / path
        file.parent.mkdir()
        blob = json.dumps(data).encode()
        file.write_bytes(blob)
        manifest["release_id"] = data["release_id"]
        manifest["datasets"].append(
            {
                "path": path,
                "dataset_id": data["dataset_id"],
                "status": "published",
                "sha256": hashlib.sha256(blob).hexdigest(),
            }
        )
    with duckdb.connect() as con:
        create_schema(con)
        assert ingest(con, tmp_path, manifest, "yokohama") == 12
        assert con.sql("""SELECT DISTINCT code,census_year,provisional
            FROM fact_observation JOIN dim_geography ON geography_id=id
            WHERE account IS NULL""").fetchall() == [("141178", 2020, True)]
        assert con.sql("""SELECT DISTINCT level FROM fact_observation
            JOIN dim_geography ON geography_id=id WHERE account='general'""").fetchall() == [
            ("city",)
        ]
        assert con.execute(
            "SELECT count(*) FROM fact_observation WHERE amount IS NULL"
        ).fetchone() == (2,)
        with pytest.raises(duckdb.ConstraintException):
            ingest(con, tmp_path, manifest, "yokohama")
        with pytest.raises(ValueError):
            ingest(con, tmp_path, {**manifest, "release_id": "wrong"}, "yokohama")


def test_reject_mixed_geography():
    data = SAMPLE["population/population_age_ward.json"]
    with pytest.raises(ValueError):
        list(
            observations(
                "population_age_ward", {**data, "municipality_code": MEMBERS[1]["code"]}, MEMBERS
            )
        )
