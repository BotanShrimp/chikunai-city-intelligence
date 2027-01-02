import { PopulationNotes } from "../../components/PopulationNotes";
import { monthlyTiming } from "../../lib/populationBasis";
import { useEffect, useState } from "react";
import { useCity } from "../../lib/cityContext";
import { syncParams } from "../../lib/routing";
import { EChartPanel } from "../../components/EChartPanel";
import type { ChartOption } from "../../lib/echarts";
import type { Dynamics, Flow, Measure, PopulationWardMonthlyPayload } from "../../lib/api";
import { FlowMap } from "./FlowMap";
import "./dynamics.css";

const labels: Record<Measure, string> = {
  natural: "自然増減",
  social: "社会増減",
  total: "人口増減",
  external: "市外移動差",
  internal: "市内移動差",
  other: "その他増減",
  births: "出生",
  deaths: "死亡",
  external_in: "市外転入",
  external_out: "市外転出",
  internal_in: "市内転入",
  internal_out: "市内転出",
};
const counts: Measure[] = [
  "births",
  "deaths",
  "external_in",
  "external_out",
  "internal_in",
  "internal_out",
];
const breakdown: Measure[] = ["natural", "external", "internal", "other"];
const fmt = (n: number | null, rate = false, signed = true) =>
  n == null
    ? "—"
    : n.toLocaleString("ja-JP", {
        signDisplay: signed ? "exceptZero" : "auto",
        minimumFractionDigits: rate ? 2 : 0,
        maximumFractionDigits: rate ? 2 : 0,
      });
const tone = (n: number) => (n > 0 ? "gain" : n < 0 ? "loss" : "");
type Props = {
  data: Dynamics;
  monthly: PopulationWardMonthlyPayload;
  code: string;
  select: (s: string) => void;
  view: "dynamics" | "quadrant";
  switchView: (s: "dynamics" | "quadrant") => void;
  params?: URLSearchParams;
};
export function DynamicsView({ data, monthly, code, select, view, switchView, params }: Props) {
  const city = useCity();
  const compare = view === "quadrant";
  const [grain, setGrain] = useState(params?.get("grain") === "month" ? "month" : "year");
  const [period, setPeriod] = useState(params?.get("period") ?? params?.get("year") ?? "");
  const [unitChoice, setRate] = useState(
    params?.has("unit") ? params.get("unit") === "rate" : undefined,
  );
  const rate = unitChoice ?? compare;
  const [moves, setMoves] = useState(params?.get("axes") === "moves");
  const [trail, setTrail] = useState(params?.get("trail") === "10");
  const [copy, setCopy] = useState("");
  const isMonth = grain === "month";
  const all = isMonth ? data.records : data.annual;
  const places = monthly.latest_summary;
  const place = (id: string) => places.find((p) => p.geography_code === id)!;
  const name = (r: Flow) => place(r.geography_code).geography_name;
  const series = all.filter((r) => r.geography_code === code);
  const row = series.find((r) => r.period === period) ?? series.at(-1);
  const active = row?.period;
  const unit = rate ? "人口1,000人当たり" : "人";
  const stocks = new Map(monthly.series_by_geography.map((s) => [s.geography_code, s.population]));
  const dates = new Map(monthly.dates.map((d, i) => [d, i]));
  const base = (r: Flow) => dates.get(r.period + (isMonth ? "-01" : "-01-01"));
  function value(r: Flow, key: Measure) {
    const amount = r[key];
    if (!rate || amount == null) return amount;
    const pop = stocks.get(r.geography_code)?.[base(r) ?? -1];
    return pop && pop > 0 ? (amount * 1000) / pop : null;
  }
  const show = (r: Flow, k: Measure) => fmt(value(r, k), rate, !counts.includes(k));
  useEffect(() => {
    syncParams(city, "population", {
      view,
      ward: code,
      grain,
      period: active,
      unit: rate ? "rate" : "count",
      axes: compare && moves ? "moves" : null,
      trail: compare && trail ? 10 : null,
    });
    setCopy("");
  }, [city, code, view, grain, active, rate, moves, trail, compare]);
  if (!row) return <p>集計できる期間がありません。</p>;
  const index = series.indexOf(row);
  const history = series.slice(Math.max(0, index - (isMonth ? 11 : 9)), index + 1);
  const start = base(row);
  const stock = stocks.get(code);
  const before = start == null ? null : stock?.[start];
  const [year, month] = row.period.split("-").map(Number);
  const endDate = new Date(Date.UTC(year, isMonth ? month : 12, 1)).toISOString().slice(0, 10);
  const after = stock?.[dates.get(endDate) ?? -1];
  const applicable = (k: Measure) => city.wards.length > 0 || !k.startsWith("internal");
  const gap = before != null && after != null ? after - before - row.total : null;
  const latest = place(code);
  const keys = ["total", "natural", "social"] as const;
  const factors = breakdown.flatMap((k) => {
    const n = row[k];
    return applicable(k) && n !== null ? [{ k, n }] : [];
  });
  const max = Math.max(1, ...factors.map(({ n }) => Math.abs(n)));
  const narrative =
    row.natural < 0 && row.social > 0
      ? row.total > 0
        ? "社会増が自然減を上回りました。"
        : row.total === 0
          ? "社会増と自然減がつり合いました。"
          : "社会増でも自然減を補いきれませんでした。"
      : "";
  function chart(title: string, fields: Measure[], bars = false) {
    const option: ChartOption = {
      tooltip: {
        trigger: "axis",
        valueFormatter: (v) => (typeof v === "number" ? fmt(v, rate, false) : "—"),
      },
      legend: { top: 0, itemWidth: 14, textStyle: { fontSize: 11 } },
      grid: { left: 4, right: 14, top: 54, bottom: 8, containLabel: true },
      xAxis: {
        type: "category",
        data: history.map((r) => r.period),
        axisLabel: { hideOverlap: true },
      },
      yAxis: { type: "value", splitNumber: 4 },
      series: fields.map((k, i) => ({
        name: labels[k],
        type: bars && i < 2 ? ("bar" as const) : ("line" as const),
        stack: bars && i < 2 ? "flow" : undefined,
        itemStyle: { color: ["#007c79", "#bb551d", "#14365d"][i] },
        data: history.map((r) => value(r, k)),
      })),
    };
    return (
      <EChartPanel
        key={title}
        title={title}
        height={265}
        option={option}
        period={history[0].period + " 〜 " + row!.period}
        geographyLevel={name(row!)}
        unit={unit}
        sourceName={data.source_name}
        sourceUrl={data.source_url}
        sourceDateLabel={"取得 " + data.source_fetched_at?.slice(0, 10)}
        licenseId={data.license_id}
        licenseUrl={data.license_url}
        tableFallback={
          <table>
            <thead>
              <tr>
                <th>期間</th>
                {fields.map((k) => (
                  <th key={k}>{labels[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.period}>
                  <th>{r.period}</th>
                  {fields.map((k) => (
                    <td key={k}>{show(r, k)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        }
      />
    );
  }
  return (
    <section className="flows">
      <div className="flow-tools">
        <label>
          地域
          <select value={code} onChange={(e) => select(e.target.value)}>
            {places.map((p) => (
              <option key={p.geography_code} value={p.geography_code}>
                {p.geography_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          集計
          <select
            value={grain}
            onChange={(e) => {
              setGrain(e.target.value);
              setPeriod("");
            }}
          >
            <option value="year">暦年</option>
            <option value="month">月次</option>
          </select>
        </label>
        <label>
          対象期間
          <select value={active} onChange={(e) => setPeriod(e.target.value)}>
            {series
              .slice()
              .reverse()
              .map((r) => (
                <option key={r.period}>{r.period}</option>
              ))}
          </select>
        </label>
        <label>
          単位
          <select
            value={rate ? "rate" : "count"}
            onChange={(e) => setRate(e.target.value === "rate")}
          >
            <option value="count">人数</option>
            <option value="rate">人口1,000人当たり</option>
          </select>
        </label>
        <button
          className="action"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href);
              setCopy("コピーしました");
            } catch {
              setCopy("アドレス欄から共有");
            }
          }}
        >
          {copy || "URLをコピー"}
        </button>
      </div>
      <div>
        <h2>
          {name(row)} · {active?.replace("-", "年")}
          {isMonth ? "月" : "年"}の人口動態
        </h2>
        <p>
          人口動態は毎月更新（最新は{data.period.split("..")[1]}分）。
          {!isMonth && "年計は1〜12月がそろった年のみ表示します。"}
        </p>
        <p>
          最新の推計人口 {latest.population_total?.toLocaleString("ja-JP") ?? "—"}人（
          {monthlyTiming(monthly)}）
        </p>
        {rate && (
          <p>
            期首（{active}
            {isMonth ? "-01" : "-01-01"}）の推計人口 {before?.toLocaleString("ja-JP") ?? "—"}
            人を分母にした1,000人当たりの値です。{isMonth && "月次は年換算していません。"}
          </p>
        )}
      </div>
      <div className="flow-kpi">
        {keys.map((k) => (
          <div key={k}>
            <span>{labels[k]}</span>
            <strong className={tone(row[k])}>
              {show(row, k)}
              {!rate && <small>人</small>}
            </strong>
            {rate && <small>{fmt(row[k])}人</small>}
          </div>
        ))}
      </div>
      <div>
        <b>
          {narrative}届出による人口増減は{fmt(row.total)}人です。
        </b>
        {gap != null && gap !== 0 && (
          <p>
            期首と期末の推計人口の差は{fmt(row.total + gap)}人です。届出による増減と{fmt(gap)}
            人の差があります。国勢調査の基準切り替えなどで差が生じます。
          </p>
        )}
      </div>
      <PopulationNotes monthly={monthly} />
      {compare ? (
        <FlowMap
          {...{
            all,
            history,
            row,
            select,
            name,
            value,
            show,
            moves,
            setMoves,
            trail,
            setTrail,
            unit,
            isMonth,
          }}
          labels={labels}
          cityCode={city.code}
        />
      ) : (
        <>
          <section className="flow-panel">
            <h3>人口増減の内訳（{unit}）</h3>
            {factors.map(({ k, n }) => (
              <div className="flow-bar" key={k}>
                <span>{labels[k]}</span>
                <div>
                  <i
                    className={tone(n)}
                    style={{
                      width: (50 * Math.abs(n)) / max + "%",
                      [n < 0 ? "right" : "left"]: "50%",
                    }}
                  />
                </div>
                <b>{show(row, k)}</b>
              </div>
            ))}
            <p>
              自然増減は出生と死亡の差です。社会増減には市外
              {city.wards.length > 0 ? "・市内他区" : ""}との移動差に加えて、その他増減も含みます。
            </p>
            <div className="flow-counts">
              {counts.filter(applicable).map((k) => (
                <div key={k}>
                  {labels[k]} <b>{show(row, k)}</b>
                </div>
              ))}
            </div>
          </section>
          {chart("自然増減・社会増減と人口増減", ["natural", "social", "total"], true)}
          {chart("出生と死亡", ["births", "deaths"])}
          {chart("市外との転入・転出", ["external_in", "external_out"])}
          {city.wards.length > 0 &&
            chart("市内他区との転入・転出", ["internal_in", "internal_out"])}
        </>
      )}
      {city.wards.length >= 2 && (
        <button
          className="action"
          onClick={() => {
            switchView(compare ? "dynamics" : "quadrant");
            document.getElementById("main-heading")?.scrollIntoView();
          }}
        >
          {compare ? "選択した地域の要因と推移を見る" : "地域別に比較する"} →
        </button>
      )}
      <footer>
        <p>
          {data.definition} {data.period.replace("..", " 〜 ")}。欠測は「—」。
        </p>
        <a href={data.source_url}>{data.source_name}</a>・
        <a href={monthly.source_url}>{monthly.source_name}</a> を加工（
        <a href={data.license_url}>{data.license_id}</a>）
        <p>
          人口動態の版 {data.release_id} ／ 取得日 {data.source_fetched_at?.slice(0, 10)}
        </p>
      </footer>
    </section>
  );
}
