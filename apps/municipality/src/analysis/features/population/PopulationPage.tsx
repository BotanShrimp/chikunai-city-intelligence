import { MigrationView } from "./MigrationView";
import { PopulationNotes, PopulationTiming } from "../../components/PopulationNotes";
import { DynamicsView } from "./DynamicsView";
import type { Dynamics } from "../../lib/api";
import { useCity } from "../../lib/cityContext";
import { sourceDate } from "../../lib/sourceDate";
import { ageTiming, annualTiming, monthlyTiming } from "../../lib/populationBasis";
import { useEffect, useMemo, useState } from "react";
import type { ChartOption } from "../../lib/echarts";
import { EChartPanel } from "../../components/EChartPanel";
import { buildPath, syncParams } from "../../lib/routing";
import type {
  PopulationAgeWardPayload,
  PopulationCityAnnualPayload,
  PopulationWardMonthlyPayload,
} from "../../lib/api";

interface PopulationPageProps {
  dynamics?: Dynamics;
  params?: URLSearchParams;
  cityAnnual: PopulationCityAnnualPayload;
  wardMonthly: PopulationWardMonthlyPayload;
  ageWard: PopulationAgeWardPayload;
  initialView?: string | null;
  initialWardCode?: string | null;
}

function formatNumber(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return val.toLocaleString("ja-JP");
}

function formatSigned(val: number | null | undefined, suffix = ""): string {
  if (val === null || val === undefined) return "—";
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toLocaleString("ja-JP")}${suffix}`;
}

export function PopulationPage({
  dynamics,
  params,
  cityAnnual,
  wardMonthly,
  ageWard,
  initialWardCode,
  initialView,
}: PopulationPageProps) {
  const city = useCity();
  const validGeoCodes = useMemo(
    () => new Set(wardMonthly.series_by_geography.map((g) => g.geography_code)),
    [wardMonthly],
  );
  const [selectedGeoCode, setSelectedGeoCode] = useState<string>(() =>
    initialWardCode && validGeoCodes.has(initialWardCode) ? initialWardCode : city.code,
  );

  const [view, setView] = useState(
    (dynamics &&
      (initialView === "dynamics" || (initialView === "quadrant" && city.wards.length >= 2))) ||
      (dynamics?.migration && initialView === "migration") ||
      initialView === "age" ||
      initialView === "city"
      ? initialView
      : "monthly",
  );
  useEffect(() => {
    if (view === "migration" || view === "dynamics" || view === "quadrant") return;
    syncParams(city, "population", { ward: selectedGeoCode, view });
  }, [selectedGeoCode, view]);
  const monthly = wardMonthly.latest_summary.find(
    (row) => row.geography_code === (view === "city" ? city.code : selectedGeoCode),
  );
  const cityLatestAge = useMemo(
    () =>
      ageWard.annual_series.find((r) => r.is_city && r.reference_date === ageWard.latest_date) ??
      null,
    [ageWard],
  );

  const selectedMonthlySeries = useMemo(
    () =>
      wardMonthly.series_by_geography.find((s) => s.geography_code === selectedGeoCode) ??
      wardMonthly.series_by_geography[0],
    [wardMonthly, selectedGeoCode],
  );

  const selectedAgeSeries = useMemo(
    () =>
      ageWard.annual_series
        .filter((r) => r.geography_code === selectedGeoCode)
        .sort((a, b) => a.year - b.year),
    [ageWard, selectedGeoCode],
  );

  const selectedLatestAge =
    selectedAgeSeries.find((row) => row.reference_date === ageWard.latest_date) ?? null;

  const cityAnnualOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis" },
      legend: { data: ["人口総数（人）", "世帯数（世帯）"], top: 0 },
      grid: { left: 72, right: 72, top: 44, bottom: 40 },
      xAxis: {
        type: "category",
        data: cityAnnual.records.map((r) => `${r.year}`),
      },
      yAxis: [
        {
          type: "value",
          name: "人口（人）",
          axisLabel: {
            formatter: (v: number) => `${(v / 10000).toFixed(0)}万`,
          },
        },
        {
          type: "value",
          name: "世帯数（世帯）",
          axisLabel: {
            formatter: (v: number) => `${(v / 10000).toFixed(0)}万`,
          },
        },
      ],
      series: [
        {
          name: "人口総数（人）",
          type: "line",
          yAxisIndex: 0,
          showSymbol: false,
          lineStyle: { color: "#14365d", width: 2.5 },
          itemStyle: { color: "#14365d" },
          data: cityAnnual.records.map((r) => r.population),
        },
        {
          name: "世帯数（世帯）",
          type: "line",
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { color: "#0f766e", width: 2, type: "dashed" },
          itemStyle: { color: "#0f766e" },
          data: cityAnnual.records.map((r) => r.households),
        },
      ],
    }),
    [cityAnnual],
  );

  const wardMonthlyOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis" },
      legend: { data: ["推計人口（人）", "世帯数（世帯）"], top: 0 },
      grid: { left: 76, right: 76, top: 44, bottom: 48 },
      xAxis: {
        type: "category",
        data: wardMonthly.dates.map((d) => d.slice(0, 7)),
      },
      yAxis: [
        {
          type: "value",
          name: "人口（人）",
          scale: true,
          axisLabel: { formatter: (v: number) => v.toLocaleString("ja-JP") },
        },
        {
          type: "value",
          name: "世帯数（世帯）",
          scale: true,
          axisLabel: { formatter: (v: number) => v.toLocaleString("ja-JP") },
        },
      ],
      series: [
        {
          name: "推計人口（人）",
          type: "line",
          yAxisIndex: 0,
          showSymbol: false,
          lineStyle: { color: "#14365d", width: 2.5 },
          itemStyle: { color: "#14365d" },
          data: selectedMonthlySeries?.population ?? [],
        },
        {
          name: "世帯数（世帯）",
          type: "line",
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { color: "#0f766e", width: 2 },
          itemStyle: { color: "#0f766e" },
          data: selectedMonthlySeries?.households ?? [],
        },
      ],
    }),
    [wardMonthly, selectedMonthlySeries],
  );

  const ageStackOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: {
        data: ["0〜14歳", "15〜64歳", "65歳以上", "年齢不詳"],
        top: 0,
      },
      grid: { left: 76, right: 24, top: 78, bottom: 40 },
      xAxis: {
        type: "category",
        data: selectedAgeSeries.map((r) => `${r.year}年`),
      },
      yAxis: {
        type: "value",
        name: "人口（人）",
        axisLabel: {
          formatter: (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(0)}万` : `${v}`),
        },
      },
      series: [
        {
          name: "0〜14歳",
          type: "bar",
          stack: "age",
          itemStyle: { color: "#3b82f6" },
          data: selectedAgeSeries.map((r) => r.age_0_14),
        },
        {
          name: "15〜64歳",
          type: "bar",
          stack: "age",
          itemStyle: { color: "#64748b" },
          data: selectedAgeSeries.map((r) => r.age_15_64),
        },
        {
          name: "65歳以上",
          type: "bar",
          stack: "age",
          itemStyle: { color: "#14365d" },
          data: selectedAgeSeries.map((r) => r.age_65_plus),
        },
        {
          name: "年齢不詳",
          type: "bar",
          stack: "age",
          itemStyle: { color: "#cbd5e1" },
          data: selectedAgeSeries.map((r) => r.unknown_age),
        },
      ],
    }),
    [selectedAgeSeries],
  );

  const pyramidOption = useMemo<ChartOption>(() => {
    const categories = ageWard.pyramid_latest_city.map((b) => b.age_group);
    const maxVal = Math.max(
      ...ageWard.pyramid_latest_city.flatMap((b) => [b.male, b.female]),
      1000,
    );
    const bound = Math.ceil(maxVal / 10000) * 10000;
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return "";
          const label = String((items[0] as { axisValue?: string }).axisValue ?? "");
          const lines = items.map((item) => {
            const p = item as { seriesName?: string; value?: number };
            return `${p.seriesName}: ${Math.abs(Number(p.value ?? 0)).toLocaleString("ja-JP")} 人`;
          });
          return `<strong>${label}</strong><br/>${lines.join("<br/>")}`;
        },
      },
      legend: { data: ["男性", "女性"], top: 0 },
      grid: { left: 82, right: 32, top: 44, bottom: 36 },
      xAxis: {
        type: "value",
        min: -bound,
        max: bound,
        axisLabel: {
          formatter: (v: number) => `${Math.abs(v / 10000).toFixed(0)}万`,
        },
      },
      yAxis: {
        type: "category",
        data: categories,
        axisTick: { show: false },
      },
      series: [
        {
          name: "男性",
          type: "bar",
          stack: "total",
          itemStyle: { color: "#1d4ed8" },
          data: ageWard.pyramid_latest_city.map((b) => -b.male),
        },
        {
          name: "女性",
          type: "bar",
          stack: "total",
          itemStyle: { color: "#be123c" },
          data: ageWard.pyramid_latest_city.map((b) => b.female),
        },
      ],
    };
  }, [ageWard]);

  const geoSelector = (
    <div className="flex items-center gap-2 text-xs sm:text-sm">
      <label htmlFor="pop-ward-select" className="font-semibold text-slate-700">
        表示対象:
      </label>
      <select
        id="pop-ward-select"
        value={selectedGeoCode}
        onChange={(e) => setSelectedGeoCode(e.target.value)}
        className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
      >
        {wardMonthly.series_by_geography.map((g) => (
          <option key={g.geography_code} value={g.geography_code}>
            {g.geography_name}（{g.geography_code}）
          </option>
        ))}
      </select>
    </div>
  );

  const navigation = (
    <>
      <h1 id="main-heading" tabIndex={-1}>
        人口と世帯
      </h1>
      <div className="switches">
        {(["monthly", "age", "city"] as const).map((key, i) => (
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
            {["月別推移", "年齢構成", "市全体の長期推移・人口ピラミッド"][i]}
          </button>
        ))}
        {dynamics && (
          <button
            type="button"
            aria-pressed={view === "dynamics"}
            onClick={() => setView("dynamics")}
          >
            人口増減の要因
          </button>
        )}
        {dynamics && city.wards.length >= 2 && (
          <button
            type="button"
            aria-pressed={view === "quadrant"}
            onClick={() => setView("quadrant")}
          >
            増減の地域比較
          </button>
        )}
        {dynamics?.migration && (
          <button
            type="button"
            aria-pressed={view === "migration"}
            onClick={() => setView("migration")}
          >
            年齢別人口移動
          </button>
        )}
      </div>
    </>
  );
  if (dynamics?.migration && view === "migration") {
    return (
      <div className="space-y-8">
        {navigation}
        <MigrationView
          data={dynamics.migration}
          population={ageWard}
          meta={dynamics}
          code={selectedGeoCode}
          select={setSelectedGeoCode}
          params={params}
        />
      </div>
    );
  }
  if (dynamics && (view === "dynamics" || view === "quadrant")) {
    return (
      <div className="space-y-8">
        {navigation}
        <DynamicsView
          data={dynamics}
          monthly={wardMonthly}
          code={selectedGeoCode}
          select={setSelectedGeoCode}
          view={view}
          params={params}
          switchView={setView}
        />
      </div>
    );
  }
  return (
    <div className="space-y-8">
      {navigation}
      {view === "city" ? (
        <section className="rounded-lg border border-slate-300 bg-white p-4">
          <h2>{city.name}の推計人口</h2>
          <p className="text-2xl font-bold tabular-nums">
            {formatNumber(monthly?.population_total)}人
          </p>
          <p className="text-sm">
            <PopulationTiming label={monthlyTiming(wardMonthly)} />
          </p>
        </section>
      ) : (
        <>
          <div className="lineup">
            {city.wards.length > 0 && geoSelector}
            <a className="action" href={buildPath(city, "regions", { ward: selectedGeoCode })}>
              地域プロフィール →
            </a>
          </div>
          <section
            aria-label="主要指標サマリー"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-600">
                {monthly?.geography_name} 推計人口（最新）
              </div>
              <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                {formatNumber(monthly?.population_total)}
                <span className="text-sm font-normal ms-1">人</span>
              </div>
              <div className="text-xs text-slate-500">
                <PopulationTiming label={monthlyTiming(wardMonthly)} />
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-600">
                {monthly?.geography_name} 世帯数（最新）
              </div>
              <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                {formatNumber(monthly?.households)}
                <span className="text-sm font-normal ms-1">世帯</span>
              </div>
              <div className="text-xs text-slate-500">
                <PopulationTiming label={monthlyTiming(wardMonthly)} />
                <br />
                1世帯当たり: {monthly?.persons_per_household?.toFixed(2) ?? "—"} 人
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-600">前年同月比（推計人口）</div>
              <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                {formatSigned(monthly?.yoy_population_change, " 人")}
              </div>
              <div className="text-xs text-slate-500">
                <PopulationTiming label={monthlyTiming(wardMonthly)} />
                <br />
                増減率: {formatSigned(monthly?.yoy_population_change_pct, "%")}
                （対 {monthly?.prev_year_date ?? "—"}）
              </div>
            </div>

            <div className="rounded-lg border border-amber-300 bg-amber-50/60 p-4 space-y-1">
              <div className="text-xs font-semibold text-slate-700">
                高齢化率（65歳以上・年齢不詳除く）
              </div>
              <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                {selectedLatestAge?.aging_rate_pct !== null &&
                selectedLatestAge?.aging_rate_pct !== undefined
                  ? `${selectedLatestAge.aging_rate_pct.toFixed(2)}%`
                  : "—"}
              </div>
              <div className="text-xs text-amber-900">
                <PopulationTiming label={ageTiming(ageWard)} />
                <br />
                （年齢不詳 {formatNumber(selectedLatestAge?.unknown_age)}人）
              </div>
            </div>
          </section>

          <div className="reading">
            <h2>
              {monthly?.geography_name}の{view === "age" ? "年齢構成" : "人口の変化"}
            </h2>
            <p>
              {view === "age"
                ? "高齢化率は65歳以上の人口を、年齢不詳を除いた人口で割った割合です。月別の推計人口とは基準日が異なります。"
                : monthly?.yoy_population_change == null
                  ? "前年同月と比較できる値がありません。"
                  : monthly.yoy_population_change === 0
                    ? "推計人口は前年同月と同じです。"
                    : "推計人口は前年同月から" +
                      formatNumber(Math.abs(monthly.yoy_population_change)) +
                      "人" +
                      (monthly.yoy_population_change > 0 ? "増えました。" : "減りました。")}
            </p>
          </div>
        </>
      )}
      <PopulationNotes monthly={wardMonthly} age={ageWard} />
      {view === "monthly" && (
        <EChartPanel
          title={`月次推計人口・世帯数の推移（${selectedMonthlySeries?.geography_name ?? city.name}）`}
          subtitle={monthlyTiming(wardMonthly) + "。各月1日現在の推計値です。"}
          option={wardMonthlyOption}

          unit="人 / 世帯"
          period={wardMonthly.period}
          geographyLevel={city.name + "全域 / " + city.wards.length + "行政区"}
          sourceName={wardMonthly.source_name}
          sourceUrl={wardMonthly.source_url}
          sourceDateLabel={sourceDate(wardMonthly)}
          licenseId={wardMonthly.license_id}
          licenseUrl={wardMonthly.license_url}

          tableFallback={
            <table className="w-full border-collapse">
              <caption className="sr-only">月次推計人口と世帯数（直近12か月）</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="p-1.5 text-start">
                    基準日
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    推計人口（人）
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    世帯数（世帯）
                  </th>
                </tr>
              </thead>
              <tbody>
                {wardMonthly.dates
                  .slice(-12)
                  .reverse()
                  .map((d, idx) => {
                    const realIdx = wardMonthly.dates.length - 1 - idx;
                    return (
                      <tr key={d} className="border-b border-slate-200">
                        <th scope="row" className="p-1.5 text-start font-mono">
                          {d}
                        </th>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatNumber(selectedMonthlySeries?.population[realIdx])}
                        </td>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatNumber(selectedMonthlySeries?.households[realIdx])}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          }
        />
      )}
      {view === "age" && (
        <EChartPanel
          title={`年齢3区分・年齢不詳人口の推移（${selectedLatestAge?.geography_name ?? city.name}）`}
          subtitle={`年齢別統計（${ageTiming(ageWard)}）の高齢化率（年齢不詳除く）: ${
            selectedLatestAge?.aging_rate_pct?.toFixed(2) ?? "—"
          }% ／ 年齢不詳: ${formatNumber(selectedLatestAge?.unknown_age)} 人（${
            selectedLatestAge?.unknown_age_share_pct?.toFixed(2) ?? "—"
          }%）`}
          option={ageStackOption}

          unit="人"
          period={ageWard.period}
          geographyLevel={city.name + "全域 / " + city.wards.length + "行政区"}
          sourceName={ageWard.source_name}
          sourceUrl={ageWard.source_url}
          sourceDateLabel={sourceDate(ageWard)}
          licenseId={ageWard.license_id}
          licenseUrl={ageWard.license_url}
          notes={[`高齢化率の定義: ${ageWard.aging_rate_definition}`, ...ageWard.limitations]}
          tableFallback={
            <table className="w-full border-collapse">
              <caption className="sr-only">年齢3区分と年齢不詳</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className="p-1.5 text-start">
                    年
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    0〜14歳
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    15〜64歳
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    65歳以上
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    年齢不詳
                  </th>
                  <th scope="col" className="p-1.5 text-end">
                    高齢化率(%)
                  </th>
                </tr>
              </thead>
              <tbody>
                {selectedAgeSeries
                  .slice()
                  .reverse()
                  .map((r) => (
                    <tr key={r.year} className="border-b border-slate-200">
                      <th scope="row" className="p-1.5 text-start font-mono">
                        {r.year}
                        {r.is_provisional ? "*" : ""}
                      </th>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(r.age_0_14)}</td>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(r.age_15_64)}</td>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(r.age_65_plus)}</td>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(r.unknown_age)}</td>
                      <td className="p-1.5 text-end tabular-nums">
                        {r.aging_rate_pct !== null ? `${r.aging_rate_pct.toFixed(2)}%` : "—"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          }
        />
      )}
      {view === "city" && (
        <>
          <p>
            以下は{city.name}
            全体の統計です。長期推移は各年1月1日の公表値です。月次推計人口とは基準日や改定時期が異なります。
          </p>
          <EChartPanel
            title={city.name + " 人口・世帯数の長期推移（明治22年〜現在）"}
            subtitle={
              annualTiming(cityAnnual.records.at(-1)?.reference_date ?? "—") +
              "。各年1月1日の人口（左軸）と世帯数（右軸）。"
            }
            option={cityAnnualOption}
            unit="人 / 世帯"
            period={cityAnnual.period}
            geographyLevel={city.name + "全域"}
            sourceName={cityAnnual.source_name}
            sourceUrl={cityAnnual.source_url}
            sourceDateLabel={sourceDate(cityAnnual)}
            licenseId={cityAnnual.license_id}
            licenseUrl={cityAnnual.license_url}
            notes={cityAnnual.limitations}
            tableFallback={
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-300">
                    <th scope="col" className="p-1.5 text-start">
                      年
                    </th>
                    <th scope="col" className="p-1.5 text-start">
                      和暦
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      人口（人）
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      世帯数（世帯）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cityAnnual.records
                    .slice(-15)
                    .reverse()
                    .map((r) => (
                      <tr key={r.year} className="border-b border-slate-200">
                        <th scope="row" className="p-1.5 text-start font-mono">
                          {r.year}
                        </th>
                        <td className="p-1.5">{r.era_label}</td>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatNumber(r.population)}
                        </td>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatNumber(r.households)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            }
          />

          <EChartPanel
            title={`${city.name} 5歳階級別 人口ピラミッド（年齢確定人口）`}
            subtitle={`${ageTiming(ageWard)}。年齢不詳（${city.name}計 ${formatNumber(cityLatestAge?.unknown_age)}人）はピラミッドの階級には含まれません。`}
            option={pyramidOption}
            height={460}
            unit="人"
            period={ageWard.latest_date}
            geographyLevel={city.name + "全域"}
            sourceName={ageWard.source_name}
            sourceUrl={ageWard.source_url}
            sourceDateLabel={sourceDate(ageWard)}
            licenseId={ageWard.license_id}
            licenseUrl={ageWard.license_url}
            notes={ageWard.limitations}
            tableFallback={
              <table className="w-full border-collapse">
                <caption className="sr-only">{city.name}の人口と世帯数（直近15年）</caption>
                <thead>
                  <tr className="border-b border-slate-300">
                    <th scope="col" className="p-1.5 text-start">
                      年齢階級
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      男性（人）
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      女性（人）
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      合計（人）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ageWard.pyramid_latest_city.map((b) => (
                    <tr key={b.age_group} className="border-b border-slate-200">
                      <th scope="row" className="p-1.5 text-start">
                        {b.age_group}
                      </th>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(b.male)}</td>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(b.female)}</td>
                      <td className="p-1.5 text-end tabular-nums">{formatNumber(b.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          />
        </>
      )}
    </div>
  );
}
