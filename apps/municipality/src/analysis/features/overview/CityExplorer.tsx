import { useCity } from "../../lib/cityContext";
import { sourceDate } from "../../lib/sourceDate";
import { monthlyBasis, monthlyLabel } from "../../lib/populationBasis";
import { EChartPanel } from "../../components/EChartPanel";
import type { PopulationWardMonthlyPayload } from "../../lib/api";
import { buildPath, navigate } from "../../lib/routing";

type Metric = "population" | "households";
const format = (n: number | null | undefined) => n?.toLocaleString("ja-JP") ?? "欠測";
const month = (date: string) => date.slice(0, 7).replace("-", "年") + "月";

export default function CityExplorer({
  data,
  params,
  route = "overview",
}: {
  data: PopulationWardMonthlyPayload;
  route?: "overview" | "regions" | "population";
  params: URLSearchParams;
}) {
  const city = useCity();
  const rows = data.series_by_geography;
  const selected =
    rows.find((r) => r.geography_code === params.get("ward")) ?? rows.find((r) => r.is_city);
  const metric: Metric = params.get("metric") === "households" ? "households" : "population";
  const label = metric === "population" ? "推計人口" : "世帯数";
  const unit = data.unit[metric];
  const end = data.dates.indexOf(data.latest_date);
  const basis = monthlyBasis(data);
  const start = basis ? data.dates.findIndex((d) => d >= basis.since) : end;
  if (!selected || start < 0 || end < start) return <p>比較できる月別データがありません。</p>;

  const name = selected.geography_name;
  const dates = data.dates.slice(start, end + 1);
  const values = selected[metric].slice(start, end + 1);
  const field = metric === "population" ? "population_total" : "households";
  const latest = data.latest_summary.find((r) => r.geography_code === selected.geography_code)?.[
    field
  ];
  const lastYear = Number(data.latest_date.slice(0, 4)) - 1;
  const previous = values[dates.indexOf(lastYear + data.latest_date.slice(4))];
  const change = latest == null || previous == null ? null : latest - previous;
  const wards = data.latest_summary
    .filter((r) => !r.is_city)
    .map((r) => ({
      code: r.geography_code,
      name: r.geography_name,
      value: r[field],
    }))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const max = wards[0]?.value;
  const choose = (ward: string, key: Metric = metric) => {
    const next = buildPath(city, route, { ward, metric: key });
    if (route === "regions") {
      window.location.assign(next);
      return;
    }
    navigate(next);
  };
  const explanation =
    change == null
      ? "同じ国勢調査基準の数値がそろわないため、前年同月とは比較できません。"
      : change === 0
        ? "前年同月と同じです。"
        : `前年同月の${format(previous)}${unit}から${format(Math.abs(change))}${unit}${change > 0 ? "増えました" : "減りました"}。`;

  return (
    <section className="explore" aria-label="地域別の人口と世帯">
      <div className="explore-tools">
        {city.wards.length > 0 && (
          <select
            aria-label="地域を選択"
            value={selected.geography_code}
            onChange={(e) => choose(e.target.value)}
          >
            {rows.map((r) => (
              <option key={r.geography_code} value={r.geography_code}>
                {r.geography_name}
              </option>
            ))}
          </select>
        )}
        <div>
          {(["population", "households"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === metric}
              onClick={() => choose(selected.geography_code, key)}
            >
              {key === "population" ? "推計人口" : "世帯数"}
            </button>
          ))}
        </div>
        <small>
          {data.latest_date} 現在・{monthlyLabel(data)}
        </small>
      </div>
      <div className="explore-layout">
        <div className="trend-card">
          <h2>
            {name}の{label}
          </h2>
          <div className="trend-stats">
            <strong>
              {format(latest)}
              <small>{unit}</small>
            </strong>
            <div>
              前年同月差
              <b>
                {change == null ? "比較不可" : `${change > 0 ? "+" : ""}${format(change)}${unit}`}
              </b>
            </div>
            <div>
              前年同月<b>{previous == null ? "比較不可" : format(previous) + unit}</b>
            </div>
          </div>
          <EChartPanel
            title={`${name}の${label}の推移`}
            height={240}
            unit={unit}
            period={`${dates[0]} 〜 ${data.latest_date}`}
            geographyLevel={name}
            sourceName={data.source_name}
            sourceUrl={data.source_url}
            licenseId={data.license_id}
            licenseUrl={data.license_url}
            sourceDateLabel={sourceDate(data)}
            subtitle="各月1日現在。変化を見やすくするため縦軸を拡大しています。"
            option={{
              animation: false,
              grid: { top: 16, bottom: 12, left: 0, right: 30, containLabel: true },
              tooltip: {
                trigger: "axis",
                confine: true,
                valueFormatter: (v) => (v == null ? "欠測" : format(Number(v)) + unit),
              },
              xAxis: {
                type: "category",
                boundaryGap: false,
                data: dates.map((d) => d.slice(0, 7)),
                axisLabel: { hideOverlap: true },
                axisTick: { show: false },
                axisLine: { show: false },
              },
              yAxis: {
                type: "value",
                scale: true,
                minInterval: 1,
                splitNumber: 4,
                splitLine: { lineStyle: { color: "#dce7f1", type: "dashed" } },
              },
              series: [
                {
                  name: label,
                  type: "line",
                  data: values,
                  symbolSize: 6,
                  lineStyle: { width: 3 },
                  itemStyle: { color: "#0067bc" },
                  areaStyle: {
                    color: {
                      type: "linear",
                      x: 0,
                      y: 0,
                      x2: 0,
                      y2: 1,
                      colorStops: [
                        { offset: 0, color: "#99cdf9" },
                        { offset: 1, color: "#f4faff" },
                      ],
                    },
                  },
                },
              ],
            }}
            tableFallback={
              <dl>
                {dates.map((date, i) => (
                  <div className="flex justify-between py-1" key={date}>
                    <dt>{date}</dt>
                    <dd>
                      {format(values[i])} {unit}
                    </dd>
                  </div>
                ))}
              </dl>
            }
          />
          <div className="reading" aria-live="polite">
            <h3>
              {name}の{label}は、一年でどう変わった？
            </h3>
            <p>
              {month(data.latest_date)}1日現在、{explanation}
            </p>
            {route === "overview" && !selected.is_city && (
              <a
                className="block"
                href={buildPath(city, "regions", { ward: selected.geography_code, metric })}
              >
                {name}のプロフィール →
              </a>
            )}
            <a href={buildPath(city, "population", { ward: selected.geography_code })}>
              {name}の人口分析へ →
            </a>
          </div>
        </div>
        {city.wards.length > 0 && (
          <aside className="ward-bars">
            <h2>
              {city.wards.length}区の{label}
            </h2>
            <p>
              {month(data.latest_date)}1日・{unit}。区を選ぶと推移を表示
            </p>
            {wards.map((w) => (
              <button
                key={w.code}
                type="button"
                aria-pressed={w.code === selected.geography_code}
                onClick={(e) => {
                  choose(w.code);
                  const tools = e.currentTarget
                    .closest(".explore")
                    ?.querySelector(".explore-tools");
                  if (tools && tools.getBoundingClientRect().top < 0) {
                    tools.scrollIntoView({ block: "start" });
                    tools.querySelector("select")?.focus({ preventScroll: true });
                  }
                }}
              >
                {w.name}
                <span>
                  {w.value != null && max != null && max > 0 && (
                    <i style={{ width: (100 * w.value) / max + "%" }} />
                  )}
                </span>
                <b>{format(w.value)}</b>
              </button>
            ))}
            <a href={data.source_url}>出典：{city.name}統計情報課 ↗</a>
          </aside>
        )}
      </div>
    </section>
  );
}
