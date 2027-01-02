import { sitePath } from "./base";
export interface HealthResponse {
  status: "ok" | "degraded";
  checks?: {
    d1: "ok" | "error";
    r2: "ok" | "missing" | "error";
  };
  timestamp?: string;
}

export interface DatasetEntry {
  dataset_id: string;
  domain: string;
  release_id: string;
  path: string;
  role: string;
  label: string;
  detailPath: string;
  href: string;
  status: string;
  source_url?: string;
  format?: string;
  license_id?: string;
  geography_level?: string[];
  period?: string;
}
export interface IndicatorEntry {
  indicator_id: string;
  domain: string;
  display_name_ja: string;
  display_name_en: string;
  definition_ja: string;
  numerator_ja: string | null;
  denominator_ja: string | null;
  unit: string;
  geography_grain: string;
  time_grain: string;
  source_dataset_ids: string[];
  calculation_method_ja: string;
  limitations_ja: string;
  last_verified_at: string;
}

export interface CatalogResponse {
  count: number;
  datasets: DatasetEntry[];
}

export interface IndicatorsResponse {
  count: number;
  indicators: IndicatorEntry[];
}

export interface CurrentReleaseResponse {
  release: {
    release_id: string;
    status: string;
    geography: string;
    generated_at: string;
  };
  manifest: {
    release_id: string;
    schema_version: "2.0";
    geography: string;
    municipality_code: string;
    generated_at: string;
    is_fixture: boolean;
    history: Array<{
      release_id: string;
      previous: string;
      generated_at: string;
      changes: Array<{
        path: string;
        before: string | null;
        after: string;
        files_changed: number;
        row_delta: number;
      }>;
    }>;
    datasets: Array<{
      dataset_id: string;
      domain: string;
      path: string;
      release_id: string;
      period: string;
      license_id: string;
      status: string;
      row_count?: number;
      size_bytes?: number;
      sha256?: string;
      source_files?: Array<{
        url: string;
        sha256: string;
        size_bytes: number;
        fetched_at: string;
      }>;
    }>;
  };
}

export interface CityAnnualRecord {
  year: number;
  reference_date: string;
  era_label: string;
  households: number | null;
  population: number | null;
}

export interface PopulationCityAnnualPayload {
  dataset_id: string;
  release_id: string;
  generated_at: string;
  source_name: string;
  source_url: string;
  source_last_updated: string | null;
  source_fetched_at?: string;
  license_id: string;
  license_url: string;
  geography_level: string;
  period: string;
  unit: { population: string; households: string };
  limitations: string[];
  records: CityAnnualRecord[];
}

export interface WardLatestSummary {
  geography_code: string;
  geography_name: string;
  geography_name_en: string;
  is_city: boolean;
  display_order: number;
  area_km2: number | null;
  households: number | null;
  population_total: number | null;
  population_male: number | null;
  population_female: number | null;
  persons_per_household: number | null;
  density_per_km2: number | null;
  mom_household_change: number | null;
  mom_population_change: number | null;
  prev_year_date: string | null;
  yoy_population_change: number | null;
  yoy_population_change_pct: number | null;
}

export type Measure =
  | "external_in"
  | "external_out"
  | "external"
  | "internal_in"
  | "internal_out"
  | "internal"
  | "other"
  | "social"
  | "births"
  | "deaths"
  | "natural"
  | "total";
type InternalMeasure = Extract<Measure, `internal${string}`>;
export type Flow = Record<Exclude<Measure, InternalMeasure>, number> &
  Record<InternalMeasure, number | null> & { period: string; geography_code: string };
export interface AgeMigration {
  ages: [number, number | null][];
  records: {
    period: string;
    geography_code: string;
    values: [inflow: number, outflow: number, social: number][];
  }[];
  definition: string;
  source_name: string;
  source_url: string;
}

export type Dynamics = Pick<
  PopulationWardMonthlyPayload,
  | "release_id"
  | "source_name"
  | "source_url"
  | "license_id"
  | "license_url"
  | "period"
  | "source_fetched_at"
> & { migration?: AgeMigration; records: Flow[]; annual: Flow[]; definition: string };
export const fetchDynamics = fetchJson<Dynamics>;

export interface WardMonthlySeries {
  geography_code: string;
  geography_name: string;
  is_city: boolean;
  population: Array<number | null>;
  households: Array<number | null>;
}

export interface PopulationWardMonthlyPayload {
  census_basis?: { year: number; since: string };
  dataset_id: string;
  release_id: string;
  generated_at: string;
  source_name: string;
  source_url: string;
  source_last_updated: string | null;
  source_fetched_at?: string;
  license_id: string;
  license_url: string;
  geography_level: string;
  period: string;
  latest_date: string;
  file_count: number;
  unit: {
    population: string;
    households: string;
    area_km2: string;
    density_per_km2: string;
  };
  limitations: string[];
  dates: string[];
  latest_summary: WardLatestSummary[];
  series_by_geography: WardMonthlySeries[];
}

export interface AgeAnnualRecord {
  migration_population?: (number | null)[] | null;
  year: number;
  reference_date: string;
  geography_code: string;
  geography_name: string;
  is_city: boolean;
  is_provisional: boolean;
  census_base_year: number;
  total_reported: number | null;
  unknown_age: number | null;
  known_age_total: number | null;
  age_0_14: number | null;
  age_15_64: number | null;
  age_65_plus: number | null;
  age_75_plus: number | null;
  young_rate_pct: number | null;
  working_rate_pct: number | null;
  aging_rate_pct: number | null;
  unknown_age_share_pct: number | null;
}

export interface AgePyramidBucket {
  age_group: string;
  sort_order: number;
  male: number;
  female: number;
  total: number;
}

export interface PopulationAgeWardPayload {
  migration_ages?: AgeMigration["ages"];
  dataset_id: string;
  release_id: string;
  generated_at: string;
  source_name: string;
  source_url: string;
  source_last_updated: string | null;
  source_fetched_at?: string;
  license_id: string;
  license_url: string;
  geography_level: string;
  period: string;
  latest_date: string;
  latest_is_provisional: boolean;
  latest_census_base_year: number;
  file_count: number;
  unit: { population: string; rate: string };
  aging_rate_definition: string;
  limitations: string[];
  annual_series: AgeAnnualRecord[];
  pyramid_latest_city: AgePyramidBucket[];
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(sitePath(path), { signal });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }
  return (await res.json()) as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return fetchJson<HealthResponse>("/api/v1/health", signal);
}

export function fetchCatalog(
  domain?: string,
  signal?: AbortSignal,
  version?: string,
): Promise<CatalogResponse> {
  const params = new URLSearchParams();
  if (domain) params.set("domain", domain);
  if (version) params.set("release_id", version);
  return fetchJson<CatalogResponse>("/api/v1/catalog" + (params.size ? "?" + params : ""), signal);
}

export function fetchIndicators(
  domain?: string,
  signal?: AbortSignal,
  version?: string,
): Promise<IndicatorsResponse> {
  const params = new URLSearchParams();
  if (domain) params.set("domain", domain);
  if (version) params.set("release_id", version);
  return fetchJson<IndicatorsResponse>(
    "/api/v1/indicators" + (params.size ? "?" + params : ""),
    signal,
  );
}

export function fetchCurrentRelease(
  signal?: AbortSignal,
  id = "current",
): Promise<CurrentReleaseResponse> {
  return fetchJson<CurrentReleaseResponse>("/api/v1/releases/" + encodeURIComponent(id), signal);
}

export const fetchPopulationCityAnnual = fetchJson<PopulationCityAnnualPayload>;

export const fetchPopulationWardMonthly = fetchJson<PopulationWardMonthlyPayload>;

export const fetchPopulationAgeWard = fetchJson<PopulationAgeWardPayload>;

export interface FinanceCategoryItem {
  category: string;
  amount_thousand_yen: number | null;
}

export interface FinanceOrdinaryAccountPayload {
  dataset_id: string;
  release_id: string;
  generated_at: string;
  accounting_scope: string;
  source_name: string;
  source_url: string;
  source_last_updated: string | null;
  source_fetched_at?: string;
  license_id: string;
  license_url: string;
  geography_level: string;
  period: string;
  latest_fiscal_year: number;
  unit: string;
  sankey_policy: string;
  limitations: string[];
  annual_totals: Array<{
    fiscal_year: number;
    revenue_total: number | null;
    expenditure_total: number | null;
    balance: number | null;
  }>;
  revenue_by_year: Record<string, FinanceCategoryItem[]>;
  expenditure_purpose_by_year: Record<string, FinanceCategoryItem[]>;
  expenditure_nature_by_year: Record<string, FinanceCategoryItem[]>;
}

export interface FinanceGeneralAccountPayload {
  dataset_id: string;
  release_id: string;
  generated_at: string;
  accounting_scope: string;
  source_name: string;
  source_url: string;
  source_last_updated: string | null;
  source_fetched_at?: string;
  license_id: string;
  license_url: string;
  geography_level: string;
  period: string;
  latest_fiscal_year: number;
  unit: string;
  limitations: string[];
  annual_totals: Array<{
    fiscal_year: number;
    revenue_initial_budget: number | null;
    revenue_actual: number | null;
    expenditure_initial_budget: number | null;
    expenditure_actual: number | null;
  }>;
  revenue_categories_by_year: Record<string, FinanceCategoryItem[]>;
  city_tax_breakdown_by_year: Record<string, FinanceCategoryItem[]>;
  expenditure_categories_by_year: Record<string, FinanceCategoryItem[]>;
}

export interface FinanceMunicipalDebtPayload {
  dataset_id: string;
  release_id: string;
  generated_at: string;
  accounting_scope: string;
  source_name: string;
  source_url: string;
  source_last_updated: string | null;
  source_fetched_at?: string;
  license_id: string;
  license_url: string;
  geography_level: string;
  period: string;
  latest_fiscal_year: number;
  unit: string;
  limitations: string[];
  annual_by_group: Array<{
    fiscal_year: number;
    total: number | null;
    general_account: number;
    enterprise_accounts: number;
    special_accounts: number;
    difference_thousand_yen?: number;
  }>;
  latest_year_accounts: Array<{
    account_name: string;
    account_group: string;
    amount_thousand_yen: number;
  }>;
}

export const fetchFinanceOrdinaryAccount = fetchJson<FinanceOrdinaryAccountPayload>;

export const fetchFinanceGeneralAccount = fetchJson<FinanceGeneralAccountPayload>;

export const fetchFinanceMunicipalDebt = fetchJson<FinanceMunicipalDebtPayload>;
