import json
import subprocess
from pathlib import Path

import duckdb
import pytest

from pipelines.common.geography import municipality_members, validate
from pipelines.jobs.build_analytics import create_schema
from pipelines.jobs.build_geographies import generate
from pipelines.validation.release import DATASETS


def test_shared_region_ids():
    output = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            "import {sites} from '@chikunai/domain';console.log(JSON.stringify(sites))",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    registered = json.loads(output.stdout)
    assert any(site["geographyId"] == "jp-141003" for site in registered)
    for site in registered:
        assert site["regions"] == municipality_members(site["city"]["id"])


FIXTURE = json.loads(Path("data/fixtures/geographies.json").read_text())


def registry(rows, day):
    return subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            """
        import {registry} from "@chikunai/domain";
        import {readFileSync} from "node:fs";
        const {rows,day}=JSON.parse(readFileSync(0,"utf8"));
        const configs=rows.filter(r=>!["prefecture","ward"].includes(r.level)).map(r=>({
          geographyId:r.id,hostname:r.id+".chikunai.jp",features:[],series:{},extensions:[]
        }));
        console.log(JSON.stringify(registry(configs,rows,day)));
        """,
        ],
        input=json.dumps({"rows": rows, "day": day}),
        capture_output=True,
        text=True,
        check=True,
    )


@pytest.mark.parametrize("day,last", [("2029-12-31", "west"), ("2030-01-01", "south")])
def test_geography_parity(day, last):
    sites = json.loads(registry(FIXTURE, day).stdout)
    assert [s["city"]["level"] for s in sites] == [
        "city",
        "town",
        "village",
        "city",
        "special_ward",
        "city",
    ]
    assert [r["slug"] for r in sites[3]["regions"]] == ["harbor", "east", last]
    with duckdb.connect() as con:
        create_schema(con, FIXTURE)
        for site in sites:
            root = site["city"]
            members = municipality_members(root["id"], FIXTURE, day)
            assert site["regions"] == members
            result = con.execute(
                """SELECT id,code,level,parent_id FROM active_geographies(?::DATE)
              WHERE id=? OR parent_id=? ORDER BY code""",
                [day, root["id"], root["id"]],
            ).fetchall()
            assert result == sorted(
                (r["id"], r["code"], r["level"], r["parent_id"]) for r in members
            )


@pytest.mark.parametrize(
    "change",
    [
        {"parent_id": FIXTURE[1]["id"]},
        {"parent_id": FIXTURE[2]["id"]},
        {"parent_id": None},
        {"code": "141012"},
        {"slug": "compare"},
        {"display_order": 2},
        {"valid_from": "2030-02-30"},
    ],
)
def test_invalid_ward(change):
    rows = [*FIXTURE]
    rows[4] = {**rows[4], **change}
    with pytest.raises(ValueError):
        validate(rows, "2029-12-31")
    with pytest.raises(subprocess.CalledProcessError):
        registry(rows, "2029-12-31")


def test_yokohama_series_match_reviewed_contract():
    config = json.loads(Path("municipalities/kanagawa/yokohama/municipality.json").read_text())
    roles = {
        "monthly": "population_ward_monthly",
        "dynamics": "population_dynamics",
        "annual": "population_city_annual",
        "age": "population_age_ward",
        "general": "finance_general_account",
        "ordinary": "finance_ordinary_account",
        "debt": "finance_municipal_debt",
    }
    assert config["series"] == {
        role: "yokohama_" + DATASETS[f"{stem.split('_')[0]}/{stem}.json"][0]
        for role, stem in roles.items()
    }
    assert len(roles) == len(DATASETS)


def test_generated_registry():
    assert (
        generate(Path("schemas/geographies")).encode()
        == Path("schemas/geographies.json").read_bytes()
    )


def test_scoped_names():
    with pytest.raises(ValueError):
        municipality_members("plain", FIXTURE)
    for i in (0, 10):
        assert municipality_members("plain", FIXTURE, prefecture_id=FIXTURE[i]["parent_id"]) == [
            FIXTURE[i]
        ]
    with pytest.raises(ValueError):
        municipality_members("central", FIXTURE, prefecture_id=FIXTURE[7]["id"])


@pytest.mark.parametrize(
    "index,change",
    [
        (0, {"parent_id": None}),
        (0, {"parent_id": FIXTURE[8]["id"]}),
        (0, {"parent_id": "missing"}),
        (0, {"slug": "prefecture"}),
        (1, {"slug": "plain"}),
        (7, {"parent_id": FIXTURE[3]["id"]}),
        (7, {"valid_to": "2040-01-01"}),
        (7, {"slug": "tokyo"}),
        (1, {"level": "special_ward"}),
        (0, {"code": FIXTURE[1]["code"]}),
        (0, {"id": FIXTURE[1]["id"]}),
        (6, {"valid_from": "2029-12-31", "display_order": 2}),
    ],
)
def test_invalid_hierarchy(index, change):
    rows = list(FIXTURE)
    rows[index] = {**rows[index], **change}
    with pytest.raises(ValueError):
        validate(rows)
    with pytest.raises(subprocess.CalledProcessError):
        registry(rows, "2031-01-01")
    with duckdb.connect() as con, pytest.raises(ValueError):
        create_schema(con, rows)


def test_yokohama_scope():
    members = municipality_members("jp-141003")
    assert members[0]["parent_id"] == "jp-140007"
    assert [g["display_order"] for g in members] == list(range(19))
    assert [g["code"] for g in members] == (
        "141003 141011 141020 141038 141046 141054 141119 141062 141127 141071 "
        "141089 141097 141135 141178 141186 141101 141151 141160 141143"
    ).split()
    assert all(g["id"] == "jp-" + g["code"] for g in members)
    with duckdb.connect() as con:
        create_schema(con)
        assert con.sql("""
            SELECT count(*) FROM dim_geography AS w
            JOIN dim_geography AS c ON w.parent_id=c.id
            JOIN dim_geography AS p ON c.parent_id=p.id
            WHERE p.id='jp-140007' AND c.id='jp-141003' AND w.level='ward'
        """).fetchall() == [(18,)]


def test_generation_rejects_wrong_file(tmp_path):
    (tmp_path / "wrong.json").write_bytes(Path("schemas/geographies/kanagawa.json").read_bytes())
    with pytest.raises(ValueError, match="Invalid prefecture file"):
        generate(tmp_path)


def test_generation_combines_files_in_name_order(tmp_path):
    tokyo = [g for g in FIXTURE if g["code"].startswith("13")]
    (tmp_path / "tokyo.json").write_text(json.dumps(tokyo))
    kanagawa = Path("schemas/geographies/kanagawa.json").read_bytes()
    (tmp_path / "kanagawa.json").write_bytes(kanagawa)
    assert json.loads(generate(tmp_path)) == json.loads(kanagawa) + tokyo
