import { useCity } from "../../lib/cityContext";
import { sourceDate } from "../../lib/sourceDate";
import { ageLabel, monthlyLabel } from "../../lib/populationBasis";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChartOption } from "../../lib/echarts";
import { EChartPanel } from "../../components/EChartPanel";
import { buildPath, syncParams } from "../../lib/routing";
import type { PopulationAgeWardPayload, PopulationWardMonthlyPayload } from "../../lib/api";

interface WardComparisonPageProps {
  hasDynamics?: boolean;
  wardMonthly: PopulationWardMonthlyPayload;
  ageWard: PopulationAgeWardPayload;
  initialCompare?: string | null;
  initialMetric?: string | null;
}

type ChartMetric = "population" | "aging_rate" | "density" | "yoy_pct";

function parseChartMetric(raw?: string | null): ChartMetric {
  if (raw === "population" || raw === "aging_rate" || raw === "density" || raw === "yoy_pct") {
    return raw;
  }
  return "population";
}

interface CombinedWardRow {
  code: string;
  name: string;
  population: number | null;
  households: number | null;
  density: number | null;
  yoyPct: number | null;
  agingRate: number | null;
  unknownAge: number | null;
}

function formatNumber(val: number | null): string {
  if (val === null || val === undefined) return "—";
  return val.toLocaleString("ja-JP");
}

function formatPct(val: number | null, signed = false): string {
  if (val === null || val === undefined) return "—";
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(2)}%`;
}

export function WardComparisonPage({
  hasDynamics,
  wardMonthly,
  ageWard,
  initialMetric,
  initialCompare,
}: WardComparisonPageProps) {
  const city = useCity();
  const [chartMetric, setChartMetric] = useState<ChartMetric>(() =>
    parseChartMetric(initialMetric),
  );

  const tableRef = useRef<HTMLTableElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  const wardRows = useMemo<CombinedWardRow[]>(() => {
    const ageByCode = new Map(
      ageWard.annual_series
        .filter((r) => !r.is_city && r.reference_date === ageWard.latest_date)
        .map((r) => [r.geography_code, r]),
    );
    return wardMonthly.latest_summary
      .filter((w) => !w.is_city)
      .map((w) => {
        const age = ageByCode.get(w.geography_code);
        return {
          code: w.geography_code,
          name: w.geography_name,
          population: w.population_total,
          households: w.households,
          density: w.density_per_km2,
          yoyPct: w.yoy_population_change_pct,
          agingRate: age?.aging_rate_pct ?? null,
          unknownAge: age?.unknown_age ?? null,
        };
      });
  }, [wardMonthly, ageWard]);

  // Wire sortable-table using native invoker commands with feature-detected click fallback

  const [chosen, setChosen] = useState(() =>
    [...new Set(initialCompare?.split(","))]
      .filter((code) => wardRows.some((r) => r.code === code))
      .slice(0, 4),
  );
  useEffect(() => {
    syncParams(city, "wards", { metric: chartMetric, compare: chosen.join(",") });
  }, [chosen, chartMetric]);
  useEffect(() => {
    const table = tableRef.current;
    const tbody = tbodyRef.current;
    const status = statusRef.current;
    if (!table || !tbody || !status) return;

    const collator = new Intl.Collator("ja", {
      numeric: true,
      sensitivity: "base",
    });

    const sortRows = (
      rows: HTMLTableRowElement[],
      cellIndex: number,
      dataType: string | undefined,
      direction: "ascending" | "descending",
    ) => {
      const factor = direction === "ascending" ? 1 : -1;
      const keyed = rows.map((row) => {
        const cell = row.cells[cellIndex];
        const raw = cell?.dataset.value ?? cell?.textContent?.trim() ?? "";
        return { row, raw };
      });
      keyed.sort((a, b) => {
        if (dataType === "number") {
          const aEmpty = a.raw === "";
          const bEmpty = b.raw === "";
          if (aEmpty && bEmpty) return 0;
          if (aEmpty) return 1;
          if (bEmpty) return -1;
          return factor * (Number(a.raw) - Number(b.raw));
        }
        return factor * collator.compare(a.raw, b.raw);
      });
      return keyed.map((item) => item.row);
    };

    const reorder = (orderedRows: HTMLTableRowElement[]) => {
      const moveFn = (
        tbody as HTMLTableSectionElement & {
          moveBefore?: (node: Node, child: Node | null) => void;
        }
      ).moveBefore;
      for (const row of orderedRows) {
        if (typeof moveFn === "function") {
          moveFn.call(tbody, row, null);
        } else {
          tbody.appendChild(row);
        }
      }
    };

    const sortBy = (button: HTMLButtonElement) => {
      const th = button.closest("th");
      const headerRow = table.tHead?.rows[0];
      if (!th || !headerRow) return;

      const direction: "ascending" | "descending" =
        th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";

      for (const cell of Array.from(headerRow.cells)) {
        cell.removeAttribute("aria-sort");
      }
      th.setAttribute("aria-sort", direction);

      const currentRows = Array.from(tbody.rows);
      const ordered = sortRows(currentRows, th.cellIndex, th.dataset.type, direction);
      reorder(ordered);

      const dirLabel = direction === "ascending" ? "昇順" : "降順";
      status.textContent = `${button.textContent?.trim() ?? ""} で${dirLabel}に並べ替えました（${ordered.length}件）`;
    };

    const onCommand = (event: Event) => {
      const cmdEvent = event as Event & { command?: string; source?: Element };
      if (cmdEvent.command === "--sort" && cmdEvent.source instanceof HTMLButtonElement) {
        sortBy(cmdEvent.source);
      }
    };

    table.addEventListener("command", onCommand);

    const fallbackHandlers: Array<{ button: HTMLButtonElement; handler: () => void }> = [];
    if (!("commandForElement" in HTMLButtonElement.prototype)) {
      const buttons = table.querySelectorAll<HTMLButtonElement>('thead button[command="--sort"]');
      for (const button of buttons) {
        const handler = () => sortBy(button);
        button.addEventListener("click", handler);
        fallbackHandlers.push({ button, handler });
      }
    }

    return () => {
      table.removeEventListener("command", onCommand);
      for (const { button, handler } of fallbackHandlers) {
        button.removeEventListener("click", handler);
      }
    };
  }, [wardRows]);

  const metricConfig = useMemo<
    Record<
      ChartMetric,
      {
        label: string;
        unit: string;
        period: string;
        getValue: (r: CombinedWardRow) => number | null;
      }
    >
  >(
    () => ({
      population: {
        label: "推計人口総数",
        unit: "人",
        period: wardMonthly.latest_date,
        getValue: (r) => r.population,
      },
      aging_rate: {
        label: "高齢化率（65歳以上・年齢不詳除く）",
        unit: "%",
        period: `${ageWard.latest_date}（${ageLabel(ageWard)}）`,
        getValue: (r) => r.agingRate,
      },
      density: {
        label: "人口密度",
        unit: "人/km²",
        period: wardMonthly.latest_date,
        getValue: (r) => r.density,
      },
      yoy_pct: {
        label: "前年同月比 人口増減率",
        unit: "%",
        period: `${wardMonthly.latest_date}（対前年同月）`,
        getValue: (r) => r.yoyPct,
      },
    }),
    [wardMonthly.latest_date, ageWard],
  );

  const barOption = useMemo<ChartOption>(() => {
    const cfg = metricConfig[chartMetric];
    const sorted = wardRows
      .filter((r) => !chosen.length || chosen.includes(r.code))
      .sort((a, b) => (cfg.getValue(a) ?? -Infinity) - (cfg.getValue(b) ?? -Infinity));
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
      },
      grid: { left: 75, right: 68, top: 20, bottom: 36 },
      xAxis: {
        type: "value",
        axisLabel: { hideOverlap: true },
      },
      yAxis: {
        type: "category",
        data: sorted.map((r) => r.name),
      },
      series: [
        {
          name: cfg.label,
          type: "bar",
          itemStyle: {
            color: (params) => {
              const val = Number(params.value ?? 0);
              if (chartMetric === "yoy_pct" && val < 0) return "#b45309";
              return "#0067bc";
            },
          },
          barMaxWidth: 32,
          label: {
            show: true,
            position: "right",
            formatter: (p) => Number(p.value).toLocaleString("ja-JP"),
          },
          data: sorted.map((r) => cfg.getValue(r)),
        },
      ],
    };
  }, [wardRows, chartMetric, metricConfig, chosen]);

  const activeCfg = metricConfig[chartMetric];

  return (
    <div className="space-y-8">
      <h1 id="main-heading" tabIndex={-1}>
        {city.wards.length}区を比較する
      </h1>
      {hasDynamics && (
        <a
          className="action"
          href={buildPath(city, "population", { view: "quadrant", ward: chosen[0] })}
        >
          自然増減と社会増減を比較する →
        </a>
      )}
      <section>
        <div className="lineup">
          <h2>比較する区を選択（最大4区）</h2>
          <button type="button" className="action" onClick={() => setChosen([])}>
            全区に戻す
          </button>
        </div>
        <div className="switches ward-choices">
          {wardRows.map((r) => (
            <button
              key={r.code}
              type="button"
              aria-pressed={chosen.includes(r.code)}
              disabled={chosen.length >= 4 && !chosen.includes(r.code)}
              onClick={() =>
                setChosen(
                  chosen.includes(r.code)
                    ? chosen.filter((c) => c !== r.code)
                    : [...chosen, r.code],
                )
              }
            >
              {r.name}
            </button>
          ))}
        </div>
        <p className="hint">
          推計人口・世帯数・人口密度は{wardMonthly.latest_date}現在。高齢化率は{ageWard.latest_date}
          現在（{ageLabel(ageWard)}）です。指標ごとに基準日が異なります。
        </p>
        {chosen.length > 0 && (
          <div className="places">
            {wardRows
              .filter((r) => chosen.includes(r.code))
              .map((r) => (
                <a key={r.code} href={buildPath(city, "regions", { ward: r.code })}>
                  {r.name} →
                  <small>
                    {activeCfg.label} {formatNumber(activeCfg.getValue(r))} {activeCfg.unit}
                  </small>
                </a>
              ))}
          </div>
        )}
      </section>
      <EChartPanel
        title={`${chosen.length ? "選択した" + chosen.length + "区" : city.wards.length + "区"} ${activeCfg.label} 比較`}
        subtitle={
          chartMetric === "aging_rate"
            ? activeCfg.period
            : wardMonthly.latest_date + " 現在（" + monthlyLabel(wardMonthly) + "）"
        }
        option={barOption}
        height={chosen.length ? 250 : 530}
        unit={activeCfg.unit}
        period={activeCfg.period}
        geographyLevel={city.wards.length + "行政区"}
        sourceName={chartMetric === "aging_rate" ? ageWard.source_name : wardMonthly.source_name}
        sourceUrl={chartMetric === "aging_rate" ? ageWard.source_url : wardMonthly.source_url}
        sourceDateLabel={
          chartMetric === "aging_rate" ? sourceDate(ageWard) : sourceDate(wardMonthly)
        }
        licenseId="CC-BY-4.0"
        licenseUrl="https://creativecommons.org/licenses/by/4.0/legalcode.ja"
        notes={
          chartMetric === "aging_rate"
            ? [`高齢化率の定義: ${ageWard.aging_rate_definition}`, ...ageWard.limitations]
            : wardMonthly.limitations
        }
        controls={
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="比較指標">
            {(
              [
                { id: "population", label: "人口総数" },
                { id: "aging_rate", label: "高齢化率" },
                { id: "density", label: "人口密度" },
                { id: "yoy_pct", label: "前年同月比(%)" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                aria-pressed={chartMetric === btn.id}
                onClick={() => setChartMetric(btn.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                  chartMetric === btn.id
                    ? "bg-[#14365d] text-white border-[#14365d]"
                    : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        }
      />

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#14365d]">
          {city.wards.length}区 指標一覧テーブル（列見出しクリックで並べ替え）
        </h2>
        <div ref={statusRef} role="status" className="visually-hidden" />
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="ward-comparison-caption"
          className="table-wrapper"
        >
          <table ref={tableRef} id="ward-comparison-table" className="sortable-table">
            <caption id="ward-comparison-caption">
              {city.name}
              {city.wards.length}区 人口指標比較（推計人口・世帯数・密度・前年比:{" "}
              {wardMonthly.latest_date} ／ 高齢化率・年齢不詳: {ageWard.latest_date}{" "}
              {ageWard.latest_is_provisional ? "暫定値" : ""}）
            </caption>
            <thead>
              <tr>
                <th scope="col" data-type="string" aria-sort="ascending">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    行政区
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" data-type="number" className="text-end">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    推計人口（人）
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" data-type="number" className="text-end">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    世帯数（世帯）
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" data-type="number" className="text-end">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    人口密度（人/km²）
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" data-type="number" className="text-end">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    前年同月比（%）
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" data-type="number" className="text-end">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    高齢化率*（%）
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" data-type="number" className="text-end">
                  <button
                    type="button"
                    aria-description="Sortable"
                    {...({
                      commandfor: "ward-comparison-table",
                      command: "--sort",
                    } as Record<string, string>)}
                  >
                    年齢不詳*（人）
                    <span className="sort-icon" aria-hidden="true" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody ref={tbodyRef}>
              {wardRows.map((row) => (
                <tr key={row.code} className={chosen.includes(row.code) ? "picked" : ""}>
                  <th scope="row" data-value={row.code}>
                    <a href={buildPath(city, "regions", { ward: row.code })}>{row.name}</a>
                    <span className="font-mono text-xs text-slate-600 ms-1 font-normal">
                      ({row.code})
                    </span>
                  </th>
                  <td className="text-end tabular-nums" data-value={row.population ?? ""}>
                    {formatNumber(row.population)}
                  </td>
                  <td className="text-end tabular-nums" data-value={row.households ?? ""}>
                    {formatNumber(row.households)}
                  </td>
                  <td className="text-end tabular-nums" data-value={row.density ?? ""}>
                    {formatNumber(row.density)}
                  </td>
                  <td className="text-end tabular-nums" data-value={row.yoyPct ?? ""}>
                    {formatPct(row.yoyPct, true)}
                  </td>
                  <td className="text-end tabular-nums" data-value={row.agingRate ?? ""}>
                    {formatPct(row.agingRate)}
                  </td>
                  <td className="text-end tabular-nums" data-value={row.unknownAge ?? ""}>
                    {formatNumber(row.unknownAge)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-600">
          * 高齢化率および年齢不詳は <span className="font-mono">{ageWard.latest_date}</span> 現在（
          {ageLabel(ageWard)}）。欠損値がある場合は「—」で表示し、ゼロとは区別します。
        </p>
      </section>
    </div>
  );
}
