import { AgeMap } from "./AgeMap";
import { formatMove, migrationSeries, bandsFor } from "./migrationRates";
import { useEffect, useState } from "react";
import { useCity } from "../../lib/cityContext";
import { syncParams } from "../../lib/routing";
import type { AgeMigration, Dynamics, PopulationAgeWardPayload } from "../../lib/api";
import { EChartPanel } from "../../components/EChartPanel";
import "./migration.css";

const metrics = ["in", "out", "net"];
const labels = ["転入等", "転出等", "社会増減"];
const tone = (n: number | null) => (n === null ? "" : n > 0 ? "gain" : n < 0 ? "loss" : "");
type Props = {
  data: AgeMigration;
  meta: Dynamics;
  population: PopulationAgeWardPayload;
  code: string;
  select: (code: string) => void;
  params?: URLSearchParams;
};

export function MigrationView({ data, meta, population, code, select, params }: Props) {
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
  const series = migrationSeries(data, population);
  const bands = bandsFor(data.ages);
  const canMap = city.wards.length >= 2 && bands.length >= 2;
  const [map, setMap] = useState(canMap && params?.get("table") === "map");
  const [rate, setRate] = useState(params?.get("unit") === "rate");
  const [trail, setTrail] = useState(params?.get("trail") === "10");
  const [reference, setReference] = useState(params?.get("ref") !== "off");
  const [axes, setAxes] = useState(() => {
    const x = bands.find((b) => b.key === (params?.get("x") ?? "30-39")) ?? bands[0];
    const y =
      bands.find((b) => b.key !== x.key && b.key === params?.get("y")) ??
      bands.find((b) => b.key !== x.key);
    return [x.key, y?.key ?? x.key];
  });
  const unit = rate ? "同年齢人口1,000人当たり" : "人";
  const fmt = (n: number | null, signed = true) => formatMove(n, signed, rate);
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
      unit: rate ? "rate" : null,
      x: map ? axes[0] : null,
      y: map ? axes[1] : null,
      trail: map && trail ? "10" : null,
      ref: map && !reference ? "off" : null,
      table: map ? "map" : matrix ? "matrix" : "rank",
    });
    setCopy("");
  }, [city, code, year, data, age, key, compare.key, matrix, map, rate, axes, trail, reference]);
  const byPeriod = new Map(series.map((r) => [r.period + "/" + r.geography_code, r]));
  const current = byPeriod.get(year + "/" + code)!;
  const values = (id: string, y = year) => {
    const r = byPeriod.get(y + "/" + id)!;
    return rate ? r.rates : r.values;
  };
  const rows = values(code);
  const net = current.values.reduce((s, v) => s + v[2], 0);
  const max = Math.max(1, ...rows.map((v) => Math.abs(v[metric] ?? 0)));
  const ranking = city.wards
    .map((w) => ({ ...w, row: values(w.code) }))
    .sort((a, b) => (b.row[age][metric] ?? -Infinity) - (a.row[age][metric] ?? -Infinity));
  const scale = Math.max(1, ...ranking.flatMap((w) => w.row.map((v) => Math.abs(v[metric] ?? 0))));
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
      const up = l.data.filter((n) => n !== null && n > 0).length;
      const down = l.data.filter((n) => n !== null && n < 0).length;
      const valid = l.data.filter((n) => n !== null).length;
      return (
        l.name.replace(/ 社会増減$/, "") +
        "は社会増" +
        up +
        "年・社会減" +
        down +
        "年" +
        (up + down < valid ? "・増減なし" + (valid - up - down) + "年" : "") +
        (valid < history.length ? "・算出不可" + (history.length - valid) + "年" : "")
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
        <p>
          {year}年1月～12月・毎年更新 ｜ {map ? "同年齢人口1,000人当たり" : unit}
        </p>
        <p>{data.definition}</p>
        {canMap && (
          <div className="switches">
            <button aria-pressed={!map} onClick={() => setMap(false)}>
              年齢別の増減
            </button>
            <button aria-pressed={map} onClick={() => setMap(true)}>
              年齢別の4象限比較
            </button>
          </div>
        )}
        {!map && (
          <nav aria-label="年齢別人口移動の目次">
            <a href="#age-trend">年別の推移へ</a>
            {ranking.length >= 2 && <a href="#age-ranking">地域比較へ</a>}
          </nav>
        )}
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
        {!map && (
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
        )}{" "}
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
      {!map && (
        <div className="switches">
          <button aria-pressed={!rate} onClick={() => setRate(false)}>
            実数
          </button>
          <button aria-pressed={rate} onClick={() => setRate(true)}>
            同年齢人口1,000人当たり
          </button>
        </div>
      )}
      {(rate || map) && (
        <section className="basis-note">
          <p>
            {year}年1月1日の同年齢の推計人口を使用{current.base?.is_provisional ? "（暫定値）" : ""}
            。実数を年初人口で割り、1,000倍しています。
          </p>
          {current.counts.some((n) => !n) && (
            <p role="status">
              年初人口の未公表・基準の相違・分母ゼロなどで率を算出できない項目は「—」です。実数は引き続き確認できます。
            </p>
          )}
          <details>
            <summary>算出方法・人口基準と出典</summary>
            <p>
              {name(code)} ｜{" "}
              {current.base?.census_base_year
                ? current.base.census_base_year + "年国勢調査基準"
                : "基準未確認"}
              。年齢不詳 {formatMove(current.base?.unknown_age ?? null, false)}
              人は各年齢に配分しません。年齢の繰り上がりを含む人口の増減率や定着率とは異なります。
            </p>
            <p>
              <a href={population.source_url}>年齢別推計人口</a>・
              <a href={data.source_url}>{data.source_name}</a>（{meta.license_id}） 公開版{" "}
              {meta.release_id}
            </p>
          </details>
        </section>
      )}
      {map ? (
        <AgeMap
          {...{
            series,
            bands,
            axes,
            setAxes,
            year,
            code,
            select,
            name,
            trail,
            setTrail,
            reference,
            setReference,
          }}
        />
      ) : (
        <>
          <section className="flow-panel">
            <h3>
              {year}年の{labels[metric]}（{unit}）
            </h3>
            <p>
              全年齢の社会増減 <b className={tone(net)}>{formatMove(net)}人</b> ｜
              年齢を選ぶと推移と比較対象が変わります。
            </p>
            {rows.map((v, i) => {
              const n = v[metric],
                width = (Math.abs(n ?? 0) / max) * 50;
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
                      style={{
                        left: (n !== null && n < 0 ? 50 - width : 50) + "%",
                        width: width + "%",
                      }}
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
              {rate && (
                <p>
                  年初人口 {formatMove(current.counts[age], false)}人 ｜ 社会増減{" "}
                  {formatMove(current.values[age][2])}人
                </p>
              )}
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
            unit={unit}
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
              tooltip: {
                trigger: "axis",
                confine: true,
                valueFormatter: (v: unknown) =>
                  typeof v === "number" ? fmt(v, metric === 2 && compare.key !== "flows") : "—",
              },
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
                        <td key={l.name}>
                          {fmt(l.data[i], compare.key !== "flows" && metric === 2)}
                        </td>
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
                {year}年・{ages[age]}の{labels[metric]}（{unit}）
              </h3>
              <p>
                {rate
                  ? "各地域の同年齢の年初人口で比較しています。"
                  : "人口規模の影響を受ける実数です。"}
                地域名で分析対象を切り替えられます。
              </p>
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
                  年齢見出しで降順に並べ替え。色が濃いほど絶対値が大きく、緑は
                  {metric === 2 ? "増加、橙は減少" : "値の大きさ"}を表します。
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
                            {!matrix && w.row[age][metric] !== null && i + 1 + "　"}
                            {w.name}
                          </button>
                        </th>
                        {matrix ? (
                          w.row.map((v, j) => {
                            const n = v[metric];
                            if (n === null) return <td key={j}>—</td>;
                            return (
                              <td
                                key={j}
                                style={{
                                  backgroundColor:
                                    "rgba(" +
                                    (n < 0 ? "211,88,21" : "0,139,119") +
                                    "," +
                                    0.5 * Math.sqrt(Math.abs(n ?? 0) / scale) +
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
        </>
      )}{" "}
    </div>
  );
}
