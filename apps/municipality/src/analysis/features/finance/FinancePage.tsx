import { useCity } from "../../lib/cityContext";
import { sourceDate } from "../../lib/sourceDate";
import { AmountTable, CategoryTable } from "./AmountTable";
import { useEffect, useMemo, useState } from "react";
import type { ChartOption } from "../../lib/echarts";
import { EChartPanel } from "../../components/EChartPanel";
import { syncParams } from "../../lib/routing";
import type {
  FinanceCategoryItem,
  FinanceGeneralAccountPayload,
  FinanceMunicipalDebtPayload,
  FinanceOrdinaryAccountPayload,
} from "../../lib/api";

interface FinancePageProps {
  ordinary: FinanceOrdinaryAccountPayload;
  general: FinanceGeneralAccountPayload;
  debt: FinanceMunicipalDebtPayload;
  initialAccount?: string | null;
  initialYear?: string | null;
  initialAxis?: string | null;
}

const natureCategories = ["扶助費", "人件費", "物件費", "公債費", "普通建設事業費"];
const natureColumns = [...natureCategories, "その他"];

type AccountView = "ordinary" | "general";
type OrdinaryExpAxis = "purpose" | "nature";

function parseAccountView(raw?: string | null): AccountView {
  return raw === "general" ? "general" : "ordinary";
}

function parseOrdinaryExpAxis(raw?: string | null): OrdinaryExpAxis {
  return raw === "nature" ? "nature" : "purpose";
}

function toOkuYen(thousandYen: number | null | undefined): number | null {
  if (thousandYen === null || thousandYen === undefined) return null;
  return Number((thousandYen / 100000).toFixed(1));
}

function formatOku(thousandYen: number | null | undefined): string {
  if (thousandYen === null || thousandYen === undefined) return "—";
  const oku = thousandYen / 100000;
  return `${oku.toLocaleString("ja-JP", { maximumFractionDigits: 1 })} 億円`;
}

function formatThousandYen(thousandYen: number | null | undefined): string {
  if (thousandYen === null || thousandYen === undefined) return "—";
  return thousandYen.toLocaleString("ja-JP", { maximumFractionDigits: 3 });
}

function topNWithOther(items: FinanceCategoryItem[], topN = 10): FinanceCategoryItem[] {
  const positive = items.filter((i) => (i.amount_thousand_yen ?? 0) > 0);
  if (positive.length <= topN) return positive;
  const head = positive.slice(0, topN);
  const restSum = positive
    .slice(topN)
    .reduce((acc, item) => acc + (item.amount_thousand_yen ?? 0), 0);
  return [...head, { category: "その他", amount_thousand_yen: restSum }];
}

export function FinancePage({
  ordinary,
  general,
  debt,
  initialAccount,
  initialYear,
  initialAxis,
}: FinancePageProps) {
  const city = useCity();
  const ordYearSet = useMemo(
    () => new Set(ordinary.annual_totals.map((r) => r.fiscal_year)),
    [ordinary],
  );
  const genYearSet = useMemo(
    () => new Set(general.annual_totals.map((r) => r.fiscal_year)),
    [general],
  );

  const parsedInitialYear = initialYear ? Number(initialYear) : NaN;

  const [accountView, setAccountView] = useState<AccountView>(() =>
    parseAccountView(initialAccount),
  );
  const [ordYear, setOrdYear] = useState<number>(() =>
    parseAccountView(initialAccount) === "ordinary" && ordYearSet.has(parsedInitialYear)
      ? parsedInitialYear
      : ordinary.latest_fiscal_year,
  );
  const [ordAxis, setOrdAxis] = useState<OrdinaryExpAxis>(() => parseOrdinaryExpAxis(initialAxis));
  const [genYear, setGenYear] = useState<number>(() =>
    parseAccountView(initialAccount) === "general" && genYearSet.has(parsedInitialYear)
      ? parsedInitialYear
      : general.latest_fiscal_year,
  );

  // The parent keys this component by the query, so URL changes re-run the state initializers.
  useEffect(() => {
    syncParams(city, "finance", {
      account: accountView,
      year: accountView === "ordinary" ? ordYear : genYear,
      axis: accountView === "ordinary" ? ordAxis : null,
    });
  }, [accountView, ordYear, genYear, ordAxis]);

  const firstOrd = ordinary.annual_totals[0];
  const latestOrd = ordinary.annual_totals[ordinary.annual_totals.length - 1];
  const firstDebt = debt.annual_by_group[0];
  const latestDebt = debt.annual_by_group[debt.annual_by_group.length - 1];
  const ordYearCount = ordinary.annual_totals.length;
  const debtYearCount = debt.annual_by_group.length;

  const ordYears = useMemo(
    () =>
      ordinary.annual_totals
        .map((r) => r.fiscal_year)
        .slice()
        .reverse(),
    [ordinary],
  );
  const genYears = useMemo(
    () =>
      general.annual_totals
        .map((r) => r.fiscal_year)
        .slice()
        .reverse(),
    [general],
  );

  // --- Ordinary Account Charts ---
  const ordTrendOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis" },
      legend: { data: ["普通会計 歳入決算額", "普通会計 歳出決算額"], top: 0 },
      grid: { left: 72, right: 24, top: 44, bottom: 40 },
      xAxis: {
        type: "category",
        data: ordinary.annual_totals.map((r) => `FY${r.fiscal_year}`),
      },
      yAxis: {
        type: "value",
        name: "億円",
        axisLabel: {
          formatter: (v: number) => `${(v / 10000).toFixed(1)}兆`,
        },
      },
      series: [
        {
          name: "普通会計 歳入決算額",
          type: "line",
          lineStyle: { color: "#0f766e", width: 2.5 },
          itemStyle: { color: "#0f766e" },
          data: ordinary.annual_totals.map((r) => toOkuYen(r.revenue_total)),
        },
        {
          name: "普通会計 歳出決算額",
          type: "line",
          lineStyle: { color: "#14365d", width: 2.5 },
          itemStyle: { color: "#14365d" },
          data: ordinary.annual_totals.map((r) => toOkuYen(r.expenditure_total)),
        },
      ],
    }),
    [ordinary],
  );

  const ordRevItems = useMemo(
    () => topNWithOther(ordinary.revenue_by_year[String(ordYear)] ?? [], 10),
    [ordinary, ordYear],
  );
  const ordExpItems = useMemo(() => {
    const source =
      ordAxis === "purpose"
        ? (ordinary.expenditure_purpose_by_year[String(ordYear)] ?? [])
        : (ordinary.expenditure_nature_by_year[String(ordYear)] ?? []);
    return topNWithOther(source, 10);
  }, [ordinary, ordYear, ordAxis]);

  const ordRevBarOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 120, right: 44, top: 16, bottom: 32 },
      xAxis: { type: "value", name: "億円" },
      yAxis: {
        type: "category",
        inverse: true,
        data: ordRevItems.map((i) => i.category),
      },
      series: [
        {
          name: "歳入決算額（億円）",
          type: "bar",
          itemStyle: { color: "#0f766e" },
          data: ordRevItems.map((i) => toOkuYen(i.amount_thousand_yen)),
        },
      ],
    }),
    [ordRevItems],
  );

  const ordExpBarOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 120, right: 44, top: 16, bottom: 32 },
      xAxis: { type: "value", name: "億円" },
      yAxis: {
        type: "category",
        inverse: true,
        data: ordExpItems.map((i) => i.category),
      },
      series: [
        {
          name: `歳出決算額（${ordAxis === "purpose" ? "目的別" : "性質別"}・億円）`,
          type: "bar",
          itemStyle: { color: "#14365d" },
          data: ordExpItems.map((i) => toOkuYen(i.amount_thousand_yen)),
        },
      ],
    }),
    [ordExpItems, ordAxis],
  );

  const natureRows = useMemo(
    () =>
      ordinary.annual_totals.map(({ fiscal_year }) => {
        const items = ordinary.expenditure_nature_by_year[String(fiscal_year)] ?? [];
        const rest = items.filter((item) => !natureCategories.includes(item.category));
        const other =
          rest.length && rest.every((item) => item.amount_thousand_yen != null)
            ? rest.reduce((sum, item) => sum + Number(item.amount_thousand_yen), 0)
            : null;
        const amounts = natureCategories.map(
          (category) =>
            items.find((item) => item.category === category)?.amount_thousand_yen ?? null,
        );
        return { label: `FY${fiscal_year}`, amounts: [...amounts, other] };
      }),
    [ordinary],
  );

  const ordNatureTrendOption = useMemo<ChartOption>(() => {
    const colors: Record<string, string> = {
      扶助費: "#14365d",
      人件費: "#3b82f6",
      物件費: "#0f766e",
      公債費: "#b45309",
      普通建設事業費: "#64748b",
      その他: "#cbd5e1",
    };

    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { data: natureColumns, top: 0 },
      grid: { left: 72, right: 24, top: 48, bottom: 40 },
      xAxis: { type: "category", data: natureRows.map((row) => row.label) },
      yAxis: {
        type: "value",
        name: "億円",
        axisLabel: { formatter: (v: number) => `${(v / 10000).toFixed(1)}兆` },
      },
      series: natureColumns.map((cat, index) => ({
        name: cat,
        type: "bar",
        stack: "nature",
        itemStyle: { color: colors[cat] },
        data: natureRows.map((row) => toOkuYen(row.amounts[index])),
      })),
    };
  }, [natureRows]);

  // --- General Account Charts ---
  const genTrendOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis" },
      legend: {
        data: ["歳入（収入済額・決算）", "歳出（支出済額・決算）", "歳出（当初予算額）"],
        top: 0,
      },
      grid: { left: 72, right: 24, top: 48, bottom: 40 },
      xAxis: {
        type: "category",
        data: general.annual_totals.map((r) => `FY${r.fiscal_year}`),
      },
      yAxis: {
        type: "value",
        name: "億円",
        axisLabel: { formatter: (v: number) => `${(v / 10000).toFixed(1)}兆` },
      },
      series: [
        {
          name: "歳入（収入済額・決算）",
          type: "line",
          lineStyle: { color: "#0f766e", width: 2.5 },
          itemStyle: { color: "#0f766e" },
          data: general.annual_totals.map((r) => toOkuYen(r.revenue_actual)),
        },
        {
          name: "歳出（支出済額・決算）",
          type: "line",
          lineStyle: { color: "#14365d", width: 2.5 },
          itemStyle: { color: "#14365d" },
          data: general.annual_totals.map((r) => toOkuYen(r.expenditure_actual)),
        },
        {
          name: "歳出（当初予算額）",
          type: "line",
          lineStyle: { color: "#64748b", width: 1.8, type: "dashed" },
          itemStyle: { color: "#64748b" },
          data: general.annual_totals.map((r) => toOkuYen(r.expenditure_initial_budget)),
        },
      ],
    }),
    [general],
  );

  const genExpItems = useMemo(
    () => topNWithOther(general.expenditure_categories_by_year[String(genYear)] ?? [], 12),
    [general, genYear],
  );
  const genTaxItems = useMemo(
    () => topNWithOther(general.city_tax_breakdown_by_year[String(genYear)] ?? [], 10),
    [general, genYear],
  );

  const genExpBarOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 132, right: 44, top: 16, bottom: 32 },
      xAxis: { type: "value", name: "億円" },
      yAxis: {
        type: "category",
        inverse: true,
        data: genExpItems.map((i) => i.category),
      },
      series: [
        {
          name: "一般会計 歳出支出済額（億円）",
          type: "bar",
          itemStyle: { color: "#14365d" },
          data: genExpItems.map((i) => toOkuYen(i.amount_thousand_yen)),
        },
      ],
    }),
    [genExpItems],
  );

  const genTaxBarOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 120, right: 44, top: 16, bottom: 32 },
      xAxis: { type: "value", name: "億円" },
      yAxis: {
        type: "category",
        inverse: true,
        data: genTaxItems.map((i) => i.category),
      },
      series: [
        {
          name: "市税 収入済額（億円）",
          type: "bar",
          itemStyle: { color: "#0f766e" },
          data: genTaxItems.map((i) => toOkuYen(i.amount_thousand_yen)),
        },
      ],
    }),
    [genTaxItems],
  );

  // --- Municipal Debt Chart ---
  const debtOption = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { data: ["一般会計", "公営企業会計", "特別会計"], top: 0 },
      grid: { left: 72, right: 24, top: 44, bottom: 40 },
      xAxis: {
        type: "category",
        data: debt.annual_by_group.map((r) => `FY${r.fiscal_year}`),
      },
      yAxis: {
        type: "value",
        name: "億円",
        axisLabel: { formatter: (v: number) => `${(v / 10000).toFixed(1)}兆` },
      },
      series: [
        {
          name: "一般会計",
          type: "bar",
          stack: "debt",
          itemStyle: { color: "#14365d" },
          data: debt.annual_by_group.map((r) => toOkuYen(r.general_account)),
        },
        {
          name: "公営企業会計",
          type: "bar",
          stack: "debt",
          itemStyle: { color: "#0f766e" },
          data: debt.annual_by_group.map((r) => toOkuYen(r.enterprise_accounts)),
        },
        {
          name: "特別会計",
          type: "bar",
          stack: "debt",
          itemStyle: { color: "#64748b" },
          data: debt.annual_by_group.map((r) => toOkuYen(r.special_accounts)),
        },
      ],
    }),
    [debt],
  );

  const isOrd = accountView === "ordinary";
  const year = isOrd ? ordYear : genYear;
  const ord = ordinary.annual_totals.find((r) => r.fiscal_year === year);
  const gen = general.annual_totals.find((r) => r.fiscal_year === year);
  const balance = debt.annual_by_group.find((r) => r.fiscal_year === year);
  const income = isOrd ? ord?.revenue_total : gen?.revenue_actual;
  const spending = isOrd ? ord?.expenditure_total : gen?.expenditure_actual;
  const previous = isOrd
    ? ordinary.annual_totals.find((r) => r.fiscal_year === year - 1)?.expenditure_total
    : general.annual_totals.find((r) => r.fiscal_year === year - 1)?.expenditure_actual;
  const delta = spending == null || previous == null ? null : spending - previous;
  const account = isOrd ? "普通会計" : "一般会計";
  function switchAccount() {
    if (isOrd) setGenYear(genYearSet.has(year) ? year : Math.max(...genYearSet));
    else setOrdYear(ordYearSet.has(year) ? year : Math.max(...ordYearSet));
    setAccountView(isOrd ? "general" : "ordinary");
  }
  return (
    <div className="space-y-8">
      <h1 id="main-heading" tabIndex={-1}>
        {city.name}の財政
      </h1>
      <div className="lineup">
        <div className="switches">
          <button type="button" aria-pressed={isOrd} onClick={() => !isOrd && switchAccount()}>
            普通会計
          </button>
          <button type="button" aria-pressed={!isOrd} onClick={() => isOrd && switchAccount()}>
            一般会計
          </button>
        </div>
        {isOrd ? (
          <div className="flex items-center gap-2">
            <label htmlFor="ord-year-select" className="font-semibold text-slate-700">
              年度:
            </label>
            <select
              id="ord-year-select"
              value={ordYear}
              onChange={(e) => setOrdYear(Number(e.target.value))}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-900"
            >
              {ordYears.map((y) => (
                <option key={y} value={y}>
                  {y}年度
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <label htmlFor="gen-year-select" className="font-semibold text-slate-700">
              年度:
            </label>
            <select
              id="gen-year-select"
              value={genYear}
              onChange={(e) => setGenYear(Number(e.target.value))}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-900"
            >
              {genYears.map((y) => (
                <option key={y} value={y}>
                  {y}年度
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <section className="finance-stats" aria-label="主要財政指標サマリー">
        <div>
          {year}年度・{account} 歳入決算<strong>{formatOku(income)}</strong>
          {!isOrd && <small>当初予算 {formatOku(gen?.revenue_initial_budget)}</small>}
        </div>
        <div>
          {year}年度・{account} 歳出決算<strong>{formatOku(spending)}</strong>
          {!isOrd && <small>当初予算 {formatOku(gen?.expenditure_initial_budget)}</small>}
        </div>
        <div>
          {year}年度末・全会計の市債残高<strong>{formatOku(balance?.total)}</strong>
          <small>うち一般会計 {formatOku(balance?.general_account)}</small>
        </div>
      </section>
      <div className="reading" aria-live="polite">
        <h2>
          {year}年度、{city.name}の歳出はどう変わった？
        </h2>
        <p>
          {account}の歳出決算額は
          {delta == null
            ? "前年度と比較できません。"
            : delta === 0
              ? "前年度と同額でした。"
              : "前年度から" +
                (Math.abs(delta) < 10000
                  ? formatThousandYen(Math.abs(delta)) + " 千円"
                  : formatOku(Math.abs(delta))) +
                (delta > 0 ? "増えました。" : "減りました。")}
        </p>
        <p>
          {isOrd
            ? "普通会計は自治体間の比較に使う共通の会計区分です。目的別は何のための支出か、性質別はどんな種類の支出かを示します。"
            : "一般会計は市の基本的な行政サービスを扱います。当初予算と実際の決算を分けて表示しています。"}
        </p>
        <details>
          <summary>市全体の集計範囲と歳入・歳出の関係</summary>
          <p>{ordinary.sankey_policy}</p>
          <p>市全体の金額を区に按分していません。</p>
        </details>
      </div>
      {accountView === "ordinary" && (
        <div className="space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-[#14365d]">歳入と歳出の内訳（FY{ordYear}）</h2>
              <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                <div className="switches" role="group" aria-label="歳出分類軸">
                  <button
                    type="button"
                    aria-pressed={ordAxis === "purpose"}
                    onClick={() => setOrdAxis("purpose")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                      ordAxis === "purpose"
                        ? "bg-[#14365d] text-white border-[#14365d]"
                        : "bg-white text-slate-800 border-slate-300"
                    }`}
                  >
                    目的別
                  </button>
                  <button
                    type="button"
                    aria-pressed={ordAxis === "nature"}
                    onClick={() => setOrdAxis("nature")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                      ordAxis === "nature"
                        ? "bg-[#14365d] text-white border-[#14365d]"
                        : "bg-white text-slate-800 border-slate-300"
                    }`}
                  >
                    性質別
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <EChartPanel
                title={`普通会計 歳入内訳（FY${ordYear}）`}
                subtitle="上位10区分を表示（残りは「その他」に集約）。"
                option={ordRevBarOption}
                tableFallback={
                  <CategoryTable title={`普通会計 歳入内訳（FY${ordYear}）`} items={ordRevItems} />
                }
                height={380}
                unit="億円（原単位: 千円）"
                period={`FY${ordYear}`}
                geographyLevel={city.name + "全域"}
                sourceName={ordinary.source_name}
                sourceUrl={ordinary.source_url}
                sourceDateLabel={sourceDate(ordinary)}
                licenseId={ordinary.license_id}
                licenseUrl={ordinary.license_url}
              />
              <EChartPanel
                title={`普通会計 歳出内訳・${ordAxis === "purpose" ? "目的別" : "性質別"}（FY${ordYear}）`}
                subtitle="一般財源はプールされるため左の歳入区分とは1対1に対応しません。"
                option={ordExpBarOption}
                tableFallback={
                  <CategoryTable
                    title={`普通会計 歳出内訳・${ordAxis === "purpose" ? "目的別" : "性質別"}（FY${ordYear}）`}
                    items={ordExpItems}
                  />
                }
                height={380}
                unit="億円（原単位: 千円）"
                period={`FY${ordYear}`}
                geographyLevel={city.name + "全域"}
                sourceName={ordinary.source_name}
                sourceUrl={ordinary.source_url}
                sourceDateLabel={sourceDate(ordinary)}
                licenseId={ordinary.license_id}
                licenseUrl={ordinary.license_url}
              />
            </div>
          </div>

          <EChartPanel
            title={`普通会計 歳入・歳出決算額の推移（FY${firstOrd.fiscal_year}〜FY${latestOrd.fiscal_year}）`}
            subtitle={`総務省「地方財政状況調査」基準に基づく${ordYearCount}年間の決算推移（グラフ表示は億円換算、原単位は千円）。`}
            option={ordTrendOption}
            unit="億円（原単位: 千円）"
            period={ordinary.period}
            geographyLevel={city.name + "全域"}
            sourceName={ordinary.source_name}
            sourceUrl={ordinary.source_url}
            sourceDateLabel={sourceDate(ordinary)}
            licenseId={ordinary.license_id}
            licenseUrl={ordinary.license_url}
            notes={ordinary.limitations}
            tableFallback={
              <table className="w-full border-collapse">
                <caption className="sr-only">年度別の金額（千円）</caption>
                <thead>
                  <tr className="border-b border-slate-300">
                    <th scope="col" className="p-1.5 text-start">
                      年度
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      歳入決算額（千円）
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      歳出決算額（千円）
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      歳入歳出差引（千円）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ordinary.annual_totals
                    .slice()
                    .reverse()
                    .map((r) => (
                      <tr key={r.fiscal_year} className="border-b border-slate-200">
                        <th scope="row" className="p-1.5 text-start font-mono">
                          FY{r.fiscal_year}
                        </th>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatThousandYen(r.revenue_total)}
                        </td>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatThousandYen(r.expenditure_total)}
                        </td>
                        <td className="p-1.5 text-end tabular-nums">
                          {formatThousandYen(r.balance)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            }
          />

          <EChartPanel
            title={`普通会計 性質別歳出の${ordYearCount}年構造変化（FY${firstOrd.fiscal_year}〜FY${latestOrd.fiscal_year}）`}
            subtitle="扶助費・人件費・物件費・公債費・普通建設事業費およびその他への配分推移。"
            option={ordNatureTrendOption}
            tableFallback={
              <AmountTable title="普通会計 性質別歳出" columns={natureColumns} rows={natureRows} />
            }
            height={400}
            unit="億円（原単位: 千円）"
            period={ordinary.period}
            geographyLevel={city.name + "全域"}
            sourceName={ordinary.source_name}
            sourceUrl={ordinary.source_url}
            sourceDateLabel={sourceDate(ordinary)}
            licenseId={ordinary.license_id}
            licenseUrl={ordinary.license_url}
            notes={ordinary.limitations}
          />
        </div>
      )}

      {accountView === "general" && (
        <div className="space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-[#14365d]">
                一般会計 歳出款別・市税税目別内訳（FY{genYear}）
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <EChartPanel
                title={`一般会計 歳出款別 支出済額（FY${genYear}）`}
                subtitle={
                  city.name + "の局編成に基づく款科目（局再編に伴い過去年度と非連続の場合あり）。"
                }
                option={genExpBarOption}
                tableFallback={
                  <CategoryTable title={`一般会計 支出済額（FY${genYear}）`} items={genExpItems} />
                }
                height={400}
                unit="億円（原単位: 千円）"
                period={`FY${genYear}`}
                geographyLevel={city.name + "全域"}
                sourceName={general.source_name}
                sourceUrl={general.source_url}
                sourceDateLabel={sourceDate(general)}
                licenseId={general.license_id}
                licenseUrl={general.license_url}
              />
              <EChartPanel
                title={`一般会計 市税 税目別 収入済額（FY${genYear}）`}
                subtitle="市民税の内訳（個人/法人）の重複を避けたトップレベル税目別構成。"
                option={genTaxBarOption}
                tableFallback={
                  <CategoryTable
                    title={`一般会計 市税収入済額（FY${genYear}）`}
                    items={genTaxItems}
                  />
                }
                height={400}
                unit="億円（原単位: 千円）"
                period={`FY${genYear}`}
                geographyLevel={city.name + "全域"}
                sourceName={general.source_name}
                sourceUrl={general.source_url}
                sourceDateLabel={sourceDate(general)}
                licenseId={general.license_id}
                licenseUrl={general.license_url}
                notes={
                  genTaxItems.length === 0
                    ? ["FY2000 以前は歳入 CSV（t190201.csv）に収録されていません。"]
                    : undefined
                }
              />
            </div>
          </div>
          <EChartPanel
            title="一般会計 決算額と当初予算額の推移"
            subtitle="歳入（収入済額）・歳出（支出済額）の実績と、歳出の当初予算額（破線）を明確に分離して表示しています。"
            option={genTrendOption}
            tableFallback={
              <AmountTable
                title="一般会計 決算と当初予算"
                columns={["収入済額", "支出済額", "歳出当初予算額"]}
                rows={general.annual_totals.map((r) => ({
                  label: `FY${r.fiscal_year}`,
                  amounts: [r.revenue_actual, r.expenditure_actual, r.expenditure_initial_budget],
                }))}
              />
            }
            unit="億円（原単位: 千円）"
            period={general.period}
            geographyLevel={city.name + "全域"}
            sourceName={general.source_name}
            sourceUrl={general.source_url}
            sourceDateLabel={sourceDate(general)}
            licenseId={general.license_id}
            licenseUrl={general.license_url}
            notes={general.limitations}
          />
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-[#14365d]">
          市債現在高の推移（FY{firstDebt.fiscal_year}〜FY{latestDebt.fiscal_year}末・{debtYearCount}
          年間）
        </h2>
        <EChartPanel
          title="会計区分別 市債現在高（年度末残高）"
          subtitle="一般会計・公営企業会計（下水道・水道・高速鉄道・病院等）・特別会計の積み上げ推移。"
          option={debtOption}
          height={400}
          unit="億円（原単位: 千円）"
          period={debt.period}
          geographyLevel={city.name + "全域"}
          sourceName={debt.source_name}
          sourceUrl={debt.source_url}
          sourceDateLabel={sourceDate(debt)}
          licenseId={debt.license_id}
          licenseUrl={debt.license_url}
          notes={[
            ...debt.limitations.filter((note) => !note.includes("単純合計")),
            "照合差は市の公表総額から内訳合計を引いた値です。年度別の差は表で確認できます。",
          ]}
          tableFallback={
            <>
              <AmountTable
                title="年度末市債残高"
                columns={["一般会計", "公営企業会計", "特別会計", "公表総額", "照合差"]}
                rows={debt.annual_by_group.map((r) => {
                  const parts = [r.general_account, r.enterprise_accounts, r.special_accounts];
                  const difference =
                    r.total == null || parts.some((n) => n == null)
                      ? null
                      : Number(
                          (
                            r.total -
                            r.general_account -
                            r.enterprise_accounts -
                            r.special_accounts
                          ).toFixed(3),
                        );
                  return {
                    label: `FY${r.fiscal_year}`,
                    amounts: [...parts, r.total, r.difference_thousand_yen ?? difference],
                  };
                })}
              />
              <table className="w-full border-collapse">
                <caption className="sr-only">直近年度の市債残高（千円）</caption>
                <thead>
                  <tr className="border-b border-slate-300">
                    <th scope="col" className="p-1.5 text-start">
                      会計名（FY{debt.latest_fiscal_year}末）
                    </th>
                    <th scope="col" className="p-1.5 text-start">
                      区分
                    </th>
                    <th scope="col" className="p-1.5 text-end">
                      残高（千円）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {debt.latest_year_accounts.map((a) => (
                    <tr key={a.account_name} className="border-b border-slate-200">
                      <th scope="row" className="p-1.5 text-start">
                        {a.account_name}
                      </th>
                      <td className="p-1.5">{a.account_group}</td>
                      <td className="p-1.5 text-end tabular-nums">
                        {formatThousandYen(a.amount_thousand_yen)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          }
        />
      </section>
    </div>
  );
}
