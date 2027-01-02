import type { Municipality } from "@chikunai/domain";
import { download, type ManifestEntry, type State, type Storage } from "./snapshot-store.ts";

export interface SummaryRow {
  label: string;
  period: string;
  value: string;
  note?: string;
  timing?: string;
}

function formatValue(value: number | null, unit: string): string {
  return Number.isFinite(value) ? value!.toLocaleString("ja-JP") + unit : "不明";
}

function addSummaryRow(
  rows: SummaryRow[],
  label: string,
  period: string,
  value: number | null,
  unit: string,
  note?: string,
  timing?: string,
) {
  rows.push({
    label,
    period,
    value: formatValue(value, unit),
    note,
    timing,
  });
}

/** Build latest summary rows from verified R2 JSON payloads for SSR HTML and Markdown. */
export async function buildSummaryRows(
  env: Storage,
  site: Municipality,
  state: State | undefined,
  visibleEntries: ManifestEntry[],
  basePath: string,
  areaCode: string,
  compareQuery: string | null,
): Promise<SummaryRow[]> {
  if (!state) return [];
  if (["/data/", "/themes/", "/regions/", "/about/"].includes(basePath)) return [];
  if (basePath.startsWith("/data/")) return [];

  const rows: SummaryRow[] = [];
  const geo = site.geographyId;
  const snapshotId = state.release.release_id;
  const cityName = site.city.name_ja;
  const isCompare = basePath === "/regions/compare/";
  const compareFilter = compareQuery ? compareQuery.split(",") : null;
  const hasMonthly = visibleEntries.some((entry) => entry.role === "monthly");

  for (const entry of visibleEntries) {
    // Only point-in-time series belong in the latest population summary.
    if (
      entry.role === "dynamics" ||
      (entry.role === "annual" && (hasMonthly || areaCode !== site.city.code))
    )
      continue;

    const { data } = await download(env, geo, snapshotId, entry);

    if (entry.role === "monthly") {
      const targetRegions = site.regions.filter((region) =>
        isCompare
          ? region.level === "ward" && (!compareFilter || compareFilter.includes(region.code))
          : region.code === areaCode,
      );
      for (const region of targetRegions) {
        const series = data.series_by_geography.find(
          (item: { geography_code: string }) => item.geography_code === region.code,
        );
        if (!series) throw Error("Missing region");
        const lastIndex = data.latest_date
          ? data.dates.indexOf(data.latest_date)
          : data.dates.length - 1;
        if (lastIndex < 0) throw Error("Missing latest reference date");
        const censusYear = data.census_basis?.year;
        const note = Number.isInteger(censusYear)
          ? censusYear + "年国勢調査基準"
          : "統計の定義・基準年は原資料を参照";
        addSummaryRow(
          rows,
          region.name_ja + "の人口",
          data.dates[lastIndex],
          series.population[lastIndex],
          "人",
          "月次推計人口・" + note,
          "毎月更新",
        );
        addSummaryRow(
          rows,
          region.name_ja + "の世帯数",
          data.dates[lastIndex],
          series.households[lastIndex],
          "世帯",
          note,
          "毎月更新",
        );
      }
      continue;
    }

    if (entry.role === "annual") {
      const latest = data.records.at(-1);
      addSummaryRow(
        rows,
        cityName + "の人口（年次）",
        latest.reference_date,
        latest.population,
        "人",
        undefined,
        "年1回更新",
      );
      continue;
    }

    if (entry.role === "age") {
      const codes = isCompare
        ? site.regions
            .filter(
              (region) =>
                region.level === "ward" && (!compareFilter || compareFilter.includes(region.code)),
            )
            .map((region) => region.code)
        : [areaCode];
      for (const code of codes) {
        const latest = data.annual_series.findLast(
          (record: { geography_code: string }) => record.geography_code === code,
        );
        if (!latest) continue;
        const regionLabel =
          site.regions.find((region) => region.code === code)?.name_ja ?? cityName;
        const timing = latest.is_provisional ? "年1回更新・暫定値" : "年1回更新";
        const note = [
          Number.isInteger(latest.census_base_year)
            ? latest.census_base_year + "年国勢調査基準"
            : "基準年は原資料を参照",
          latest.is_provisional ? "暫定値" : null,
        ]
          .filter(Boolean)
          .join("・");
        addSummaryRow(
          rows,
          regionLabel + "・年齢不詳",
          latest.reference_date,
          latest.unknown_age,
          "人",
          note,
          timing,
        );
        addSummaryRow(
          rows,
          regionLabel + "・高齢化率（65歳以上）",
          latest.reference_date,
          latest.aging_rate_pct,
          "%",
          note + "・分母は年齢確定人口合計",
          timing,
        );
      }
      continue;
    }

    const latest = (data.annual_totals ?? data.annual_by_group).at(-1);
    const amount =
      entry.role === "general"
        ? latest.expenditure_actual
        : entry.role === "ordinary"
          ? latest.expenditure_total
          : latest.total;
    addSummaryRow(
      rows,
      cityName + "全体・" + entry.label + (entry.role === "debt" ? "（全会計）" : "・歳出決算"),
      latest.fiscal_year + "年度",
      amount,
      "千円",
    );
  }

  return rows;
}
