from pathlib import Path

import pytest

from pipelines.common.dynamics import annual_flows
from pipelines.jobs.update_data import changes
from pipelines.sources.kanagawa.registry import DATASETS, DYNAMICS
from pipelines.sources.kanagawa.yokohama.dynamics import parse_month, period


@pytest.mark.parametrize("raw", ["2025-03", "Mar-25", "25-Mar"])
def test_period(raw):
    assert period(raw) == "2025-03"


def test_month_and_year_checks():
    blob = Path("data/fixtures/population/dynamics.csv").read_bytes()
    _, rows = parse_month(blob)
    assert len(rows) == 19
    assert not annual_flows(rows)
    city = dict(rows[0], internal_in=None, internal_out=None, internal=None)
    year = [dict(city, period=f"2025-{m:02}") for m in range(1, 13)]
    result = annual_flows(year, has_wards=False)[0]
    assert result["internal"] is None
    assert result["social"] == city["social"] * 12
    with pytest.raises(ValueError, match="Missing"):
        annual_flows(year)
    with pytest.raises(ValueError, match="Duplicate"):
        annual_flows(rows + rows)
    with pytest.raises(ValueError, match="Incomplete"):
        parse_month(b"\n".join(blob.splitlines()[:-1]))
    with pytest.raises(ValueError, match="Inconsistent"):
        annual_flows([{**rows[0], "social": rows[0]["social"] + 1}])


def test_transition_to_dynamics_and_annual_archives():
    def manifest(paths, filename):
        return {
            "datasets": [
                {
                    "path": path,
                    "period": "2025-01..2025-12",
                    "row_count": 1,
                    "source_files": [
                        {"url": filename if path == DYNAMICS else path, "sha256": "digest"}
                    ],
                }
                for path in paths
            ]
        }

    previous = manifest(set(DATASETS) - {DYNAMICS}, "")
    current = manifest(DATASETS, "202512.csv")
    assert changes(previous, current) == [DYNAMICS]
    revised = manifest(DATASETS, "202512.csv")
    age = next(d for d in revised["datasets"] if d["path"].endswith("population_age_ward.json"))
    age["schema_version"] = "1.1"
    assert changes(current, revised) == [age["path"]]
    assert changes(revised, revised) == []
    assert changes(current, manifest(DATASETS, "2025.zip")) == [DYNAMICS]
    with pytest.raises(ValueError, match="Source removed"):
        changes(current, manifest(DATASETS, "2026.zip"))
    with pytest.raises(ValueError, match="Dataset list changed"):
        changes(current, previous)
