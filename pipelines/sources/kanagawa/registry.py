"""Explicit registrations for Kanagawa. No publishing credentials or pointer writes."""

from pipelines.common.adapters import Adapter

from .yokohama.build_finance_release import build_finance_artifacts
from .yokohama.build_population_release import population_artifacts

DYNAMICS = "population/population_dynamics.json"
DATASETS = {
    DYNAMICS: ("population_dynamics", "records"),
    "population/population_city_annual.json": ("population_household_annual_city", "records"),
    "population/population_ward_monthly.json": ("population_household_monthly_ward", "dates"),
    "population/population_age_ward.json": ("population_by_age_annual_ward", "annual_series"),
    "finance/finance_ordinary_account.json": ("ordinary_account", "annual_totals"),
    "finance/finance_general_account.json": ("general_account", "annual_totals"),
    "finance/finance_municipal_debt.json": ("municipal_debt_by_account", "annual_by_group"),
}


LEGACY_PATHS = frozenset(DATASETS) - {DYNAMICS}


def population(**kwargs):
    return population_artifacts(**kwargs)["datasets"]


YOKOHAMA = Adapter(
    geography_id="jp-141003",
    prefecture_id="jp-140007",
    description=(
        "Unified population and municipal finance release built with Python + DuckDB "
        "from City of Yokohama Open Data (CC BY 4.0)."
    ),
    builders={"population": population, "finance": build_finance_artifacts},
    datasets=DATASETS,
    source_groups={
        f"yokohama_{account}_account": (
            f"yokohama_{account}_account_revenue",
            f"yokohama_{account}_account_expenditure",
        )
        for account in ("general", "ordinary")
    },
    catalogs=("population_by_age", "population_by_ward", "finance_settlement"),
    license_id="CC-BY-4.0",
)

ADAPTERS = (YOKOHAMA,)
