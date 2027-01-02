import { useEffect, useState } from "react";
import { useCity } from "../../lib/cityContext";
import { syncParams } from "../../lib/routing";
import type { AgeMigration, Dynamics } from "../../lib/api";
import { EChartPanel } from "../../components/EChartPanel";
import "./migration.css";

const metrics = ["in", "out", "net"];
const labels = ["転入等", "転出等", "社会増減"];
const fmt = (n: number, signed = true) =>
  n.toLocaleString("ja-JP", { signDisplay: signed ? "exceptZero" : "auto" });
const tone = (n: number) => (n > 0 ? "gain" : n < 0 ? "loss" : "");
type Props = {
  data: AgeMigration;
  meta: Dynamics;
  code: string;
  select: (code: string) => void;
  params?: URLSearchParams;
};

export function MigrationView({ data, meta, code, select, params }: Props) {
  const city = useCity();
  const places = [city, ...city.wards];
  const name = (id: string) => places.find((p) => p.code === id)!.name;
  const ages = data.ages.map(([a, b]) => (b === null ? a + "歳以上" : a + "～" + b + "歳"));
  const years = [...new Set(data.records.map((r) => r.period))].sort();
  const [year, setYear] = useState(years.find((y) => y === params?.get("year")) ?? years.at(-1)!);
  const [age, setAge] = useState(
    Math.max(
      0,
      data.ages.findIndex(([a]) => String(a) === (params?.get("age") ?? "20")),
    ),
  );
  const requested = metrics.indexOf(params?.get("metric") ?? "net");
  const [metric, setMetric] = useState(requested < 0 ? 2 : requested);
  const [matrix, setMatrix] = useState(params?.get("table") === "matrix");
  const [copy, setCopy] = useState("");
  // 年齢比較と地域比較は片方の軸だけ変え、同じ年の別集団を追跡調査と混同させない。
  const choices = [
    { key: "none", label: "比較なし", id: code, index: age },
    { key: "flows", label: "転入等と転出等", id: code, index: age },
    ...ages
      .map((label, index) => ({ key: "age-" + data.ages[index][0], label, id: code, index }))
      .filter((x) => x.index !== age),
    ...places
      .filter((p) => p.code !== code)
      .map((p) => ({ key: p.code, label: p.name, id: p.code, index: age })),
  ];
  const [choice, setChoice] = useState(params?.get("compare") ?? "age-30");
  const compare = choices.find((c) => c.key === choice) ?? choices[0];
  const key = metrics[metric];
  useEffect(() => {
    syncParams(city, "population", {
      view: "migration",
      ward: code,
      year,
      age: data.ages[age][0],
      metric: key,
      compare: compare.key,
      table: matrix ? "matrix" : "rank",
    });
    setCopy("");
  }, [city, code, year, data, age, key, compare.key, matrix]);
  const byPeriod = new Map(data.records.map((r) => [r.period + "/" + r.geography_code, r.values]));
  const values = (id: string, y = year) => byPeriod.get(y + "/" + id)!;
  const rows = values(code);
  const net = rows.reduce((s, v) => s + v[2], 0);
  const max = Math.max(1, ...rows.map((v) => Math.abs(v[metric])));
  const ranking = city.wards
    .map((w) => ({ ...w, row: values(w.code) }))
    .sort((a, b) => b.row[age][metric] - a.row[age][metric]);
  const scale = Math.max(1, ...ranking.flatMap((w) => w.row.map((v) => Math.abs(v[metric]))));
  const history = years.slice(-10);
  const line = (id: string, i: number, m: number) => ({
    name: name(id) + " " + ages[i] + " " + labels[m],
    type: "line" as const,
    data: history.map((y) => values(id, y)[i][m]),
  });
  const lines =
    compare.key === "flows"
      ? [line(code, age, 0), line(code, age, 1)]
      : [
          line(code, age, metric),
          ...(compare.key === "none" ? [] : [line(compare.id, compare.index, metric)]),
        ];
  const summary = lines
    .map((l) => {
      const up = l.data.filter((n) => n > 0).length;
      const down = l.data.filter((n) => n < 0).length;
      return (
        l.name.replace(/ 社会増減$/, "") +
        "は社会増" +
        up +
        "年・社会減" +
        down +
        "年" +
        (up + down < history.length ? "・増減なし" + (history.length - up - down) + "年" : "")
      );
    })
    .join("。");
  const picker = (
    <select aria-label="年齢区分" value={age} onChange={(e) => setAge(Number(e.target.value))}>
      {ages.map((a, i) => (
        <option key={a} value={i}>
          {a}
        </option>
      ))}
    </select>
  );
  return (
    <div className="flows migration">
      <section>
        <h2 className="text-xl font-bold">{name(code)}の年齢別人口移動</h2>
        <p>{year}年1月～12月・毎年更新 ｜ 単位は人</p>
        <p>{data.definition}</p>
        <nav aria-label="年齢別人口移動の目次">
          <a href="#age-trend">年別の推移へ</a>
          {ranking.length >= 2 && <a href="#age-ranking">地域比較へ</a>}
        </nav>
      </section>
      <div className="flow-tools">
        <label>
          地域
          <select value={code} onChange={(e) => select(e.target.value)}>
            {places.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          暦年
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            {[...years].reverse().map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label>
          指標
          <select value={metric} onChange={(e) => setMetric(Number(e.target.value))}>
            {[2, 0, 1].map((i) => (
              <option key={i} value={i}>
                {labels[i]}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href);
              setCopy("コピーしました");
            } catch {
              setCopy("アドレス欄から共有");
            }
          }}
        >
          {copy || "共有URLをコピー"}
        </button>
      </div>
      <section className="flow-panel">
        <h3>
          {year}年の{labels[metric]}（人）
        </h3>
        <p>
          全年齢の社会増減 <b className={tone(net)}>{fmt(net)}人</b> ｜
          年齢を選ぶと推移と比較対象が変わります。
        </p>
        {rows.map((v, i) => {
          const n = v[metric],
            width = (Math.abs(n) / max) * 50;
          return (
            <button
              key={i}
              className="flow-bar"
              aria-pressed={age === i}
              onClick={() => setAge(i)}
              title={labels.map((l, j) => l + " " + fmt(v[j], j === 2)).join(" / ")}
            >
              <span>{ages[i]}</span>
              <div>
                <i
                  className={tone(n)}
                  style={{ left: (n < 0 ? 50 - width : 50) + "%", width: width + "%" }}
                />
              </div>
              <b className={tone(n)}>{fmt(n, metric === 2)}</b>
            </button>
          );
        })}
        <aside aria-live="polite">
          <strong>{ages[age]}</strong>
          {labels.map((l, j) => (
            <span key={l}>
              {l} {fmt(rows[age][j], j === 2)}人{" "}
            </span>
          ))}
        </aside>
        <details>
          <summary>全年齢区分の数値表</summary>
          <table>
            <thead>
              <tr>
                <th>年齢</th>
                {labels.map((l) => (
                  <th key={l}>{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((v, i) => (
                <tr key={i}>
                  <th>{ages[i]}</th>
                  {v.map((n, j) => (
                    <td key={j}>{fmt(n, j === 2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
      <div id="age-trend" className="flow-tools">
        <label>年齢区分{picker}</label>
        <label>
          推移の比較対象
          <select value={compare.key} onChange={(e) => setChoice(e.target.value)}>
            {choices.map((c) => (
              <option value={c.key} key={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <EChartPanel
        title={name(code) + "・" + ages[age] + "の推移"}
        subtitle={
          (metric === 2 && compare.key !== "flows" ? summary + "。" : "") +
          "各年の年齢層を比較しています。同じ人を追跡した定着率や、転居の理由は分かりません。"
        }
        height={300}
        unit="人"
        period={history[0] + "～" + history.at(-1) + "年"}
        geographyLevel={name(code)}
        sourceName={data.source_name}
        sourceUrl={data.source_url}
        sourceDateLabel={"公開版 " + meta.release_id}
        licenseId={meta.license_id}
        licenseUrl={meta.license_url}
        option={{
          grid: { left: 10, right: 12, top: 72, bottom: 12, containLabel: true },
          legend: { top: 0, orient: "vertical", left: 0 },
          tooltip: { trigger: "axis", confine: true },
          xAxis: {
            type: "category",
            data: history,
            axisLabel: { showMaxLabel: true, hideOverlap: true },
          },
          yAxis: { type: "value" },
          series: lines,
        }}
        tableFallback={
          <table>
            <thead>
              <tr>
                <th>年</th>
                {lines.map((l) => (
                  <th key={l.name}>{l.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.map((y, i) => (
                <tr key={y} className={year === y ? "picked" : ""}>
                  <th>{y}</th>
                  {lines.map((l) => (
                    <td key={l.name}>{fmt(l.data[i], compare.key !== "flows" && metric === 2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        }
      />
      {ranking.length >= 2 && (
        <section className="flow-panel" id="age-ranking">
          <h3>
            {year}年・{ages[age]}の{labels[metric]}（人）
          </h3>
          <p>人口規模の影響を受ける実数です。地域名で分析対象を切り替えられます。</p>
          <div className="switches">
            <button aria-pressed={!matrix} onClick={() => setMatrix(false)}>
              ランキング
            </button>
            <button aria-pressed={matrix} onClick={() => setMatrix(true)}>
              ヒートマップ
            </button>
          </div>
          {matrix && (
            <p>
              年齢見出しで降順に並べ替え。色が濃いほど人数が多く、緑は
              {metric === 2 ? "増加、橙は減少" : "人数"}を表します。
            </p>
          )}
          <div className="migration-scroll">
            <table className={matrix ? "matrix" : ""}>
              <thead>
                <tr>
                  <th>地域</th>
                  {matrix ? (
                    ages.map((a, i) => (
                      <th key={a} aria-sort={age === i ? "descending" : undefined}>
                        <button onClick={() => setAge(i)}>
                          {a}
                          {age === i ? " ↓" : ""}
                        </button>
                      </th>
                    ))
                  ) : (
                    <th>{labels[metric]}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {ranking.map((w, i) => (
                  <tr key={w.code} className={w.code === code ? "picked" : ""}>
                    <th>
                      <button aria-pressed={w.code === code} onClick={() => select(w.code)}>
                        {!matrix && i + 1 + "　"}
                        {w.name}
                      </button>
                    </th>
                    {matrix ? (
                      w.row.map((v, j) => {
                        const n = v[metric];
                        return (
                          <td
                            key={j}
                            style={{
                              backgroundColor:
                                "rgba(" +
                                (n < 0 ? "211,88,21" : "0,139,119") +
                                "," +
                                0.5 * Math.sqrt(Math.abs(n) / scale) +
                                ")",
                            }}
                          >
                            {fmt(n, metric === 2)}
                          </td>
                        );
                      })
                    ) : (
                      <td className={tone(w.row[age][metric])}>
                        {fmt(w.row[age][metric], metric === 2)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
