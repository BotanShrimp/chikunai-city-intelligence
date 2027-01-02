import { useState } from "react";
import { useCity } from "../../lib/cityContext";
import { QuadrantPlot, plotAxis } from "./QuadrantPlot";
import { type MigrationRow, bandsFor, formatMove, measureBand } from "./migrationRates";

const presets = [
  ["30-39", "0-5", "乳幼児と30代"],
  ["30-39", "0-14", "子どもと30代"],
  ["40-49", "6-14", "学齢期と40代"],
  ["20-29", "30-39", "20代と30代"],
];
type Props = {
  series: MigrationRow[];
  bands: ReturnType<typeof bandsFor>;
  axes: string[];
  setAxes: (a: string[]) => void;
  year: string;
  code: string;
  select: (c: string) => void;
  name: (id: string) => string;
  trail: boolean;
  setTrail: (v: boolean) => void;
  reference: boolean;
  setReference: (v: boolean) => void;
};
export function AgeMap({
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
}: Props) {
  const city = useCity();
  const [hover, setHover] = useState<string>();
  const pair = axes.map((key) => bands.find((b) => b.key === key)!);
  const all = series.map((r) => ({ ...r, coords: pair.map((b) => measureBand(r, b)) }));
  type Row = (typeof all)[number];
  const rows = all.filter((r) => r.period === year);
  const row = rows.find((r) => r.geography_code === code)!;
  const benchmark = rows.find((r) => r.geography_code === city.code);
  const focus = rows.find((r) => r.geography_code === hover) ?? row;
  const history = all
    .filter((r) => r.geography_code === code && r.period <= year)
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-10);
  const range = (i: number) => all.flatMap((r) => r.coords[i].rate ?? []);
  const x = plotAxis(range(0), 38, 340),
    y = plotAxis(range(1), 239, 14);
  const point = (r: Row) => {
    const [a, b] = r.coords;
    return a.rate === null || b.rate === null ? null : [x.scale(a.rate), y.scale(b.rate)];
  };
  const label = (r: Row) => name(r.geography_code);
  const show = (r: Row, i: number) => formatMove(r.coords[i].rate, true, true);
  const choose = (r: Row) => {
    setHover(undefined);
    select(r.geography_code);
  };
  // 象限は丸め前の人数の符号で判定し、ゼロと分母欠損は分ける。
  const categories = ["両方増", "横増・縦減", "横減・縦増", "両方減", "境界上", "算出不可"];
  const counts = categories.map(() => 0);
  for (const r of rows) {
    if (r.geography_code === city.code) continue;
    const [a, b] = r.coords.map((c) => c.net);
    const index = !point(r) ? 5 : a === 0 || b === 0 ? 4 : (a < 0 ? 2 : 0) + (b < 0 ? 1 : 0);
    counts[index]++;
  }
  const showTrail = trail && (reference || code !== city.code) && history.some(point);
  const visible = rows.filter((r) => reference || r.geography_code !== city.code);
  const matches = presets.filter((p) =>
    p.slice(0, 2).every((key) => bands.some((b) => b.key === key)),
  );
  const widgets = ["横軸", "縦軸"];
  const change = (i: number, key: string) => {
    const next = [...axes];
    if (next[1 - i] === key) next[1 - i] = next[i];
    next[i] = key;
    setAxes(next);
  };
  return (
    <section className="flow-panel age-map">
      <h3>{year}年の社会増減率 ｜ 年齢別の4象限比較</h3>
      <p>
        各年齢の年初人口1,000人当たり。右ほど横軸の社会増、上ほど縦軸の社会増が大きくなります。年齢から家族構成や移動理由は判定できません。
      </p>
      <div className="switches">
        {matches.map(([a, b, title]) => (
          <button
            key={title}
            aria-pressed={axes[0] === a && axes[1] === b}
            onClick={() => setAxes([a, b])}
          >
            {title}
          </button>
        ))}
      </div>
      <div className="axis-pickers">
        {widgets.map((l, i) => (
          <label key={l}>
            {l}
            <select value={axes[i]} onChange={(e) => change(i, e.target.value)}>
              {bands.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label>
        <input type="checkbox" checked={trail} onChange={(e) => setTrail(e.target.checked)} />
        選択地域の軌跡（最大10年）
      </label>
      <label>
        <input
          type="checkbox"
          checked={reference}
          onChange={(e) => setReference(e.target.checked)}
        />
        ◆ {city.name}全体の参考点
      </label>
      <div className="age-groups">
        {categories.map((c, i) =>
          i < 4 || counts[i] ? (
            <span key={c}>
              {c} <b>{counts[i]}区</b>
            </span>
          ) : null,
        )}
      </div>
      <div className="flow-map">
        <div>
          <b>↑ {pair[1].label}</b>
          <QuadrantPlot
            title="年齢別社会増減率の散布図"
            x={x}
            y={y}
            rows={visible}
            history={history}
            row={row}
            focus={focus}
            cityCode={city.code}
            trail={showTrail}
            point={point}
            name={label}
            describe={(r) =>
              label(r) + " " + pair.map((b, i) => b.label + " " + show(r, i)).join(" ")
            }
            color={(r) =>
              r.coords.every((c) => c.net > 0)
                ? "#00766c"
                : r.coords.every((c) => c.net < 0)
                  ? "#b74918"
                  : "#1765b1"
            }
            setHover={(r) => setHover(r?.geography_code)}
            choose={choose}
          />
          <div style={{ textAlign: "right" }}>
            <b>{pair[0].label} →</b>
          </div>
          <p>緑は両方増、橙は両方減、青は増減の方向が異なる地域または境界上です。</p>
        </div>
        <aside aria-live="polite">
          <h3>
            {label(focus)}・{year}年
          </h3>
          {pair.map((b, i) => {
            const c = focus.coords[i];
            const valid = all
              .filter((r) => r.geography_code === focus.geography_code && r.period <= year)
              .slice(-10)
              .filter((r) => r.coords[i].rate !== null);
            return (
              <section key={b.key}>
                <div>
                  {b.label}
                  <b>{show(focus, i)}</b>
                </div>
                <p>
                  社会増減 {formatMove(c.net)}人<br />
                  年初人口 {formatMove(c.pop, false)}人
                </p>
                {reference && benchmark && focus !== benchmark && (
                  <p>
                    {city.name}全体 {show(benchmark, i)}
                  </p>
                )}
                {valid.length > 0 && (
                  <p>
                    直近の算出可能な{valid.length}年中、社会減は
                    {valid.filter((r) => r.coords[i].net < 0).length}年
                  </p>
                )}
              </section>
            );
          })}
          {showTrail && (
            <p>
              紫の軌跡は{history[0].period}～{year}年。新しいほど濃く表示します。
            </p>
          )}
        </aside>
      </div>
      {rows.some((r) => !point(r)) && <p>分母を確認できない地域は「—」とし、点を表示しません。</p>}
      <table>
        <thead>
          <tr>
            <th>地域</th>
            {pair.map((b) => (
              <th key={b.key}>{b.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.geography_code} className={r === row ? "picked" : ""}>
              <th>
                <button
                  aria-pressed={r === row}
                  onClick={() => {
                    choose(r);
                    document
                      .querySelector(".age-map .flow-map")
                      ?.scrollIntoView({ block: "center" });
                  }}
                >
                  {label(r)}
                </button>
              </th>
              {pair.map((b, i) => (
                <td key={b.key}>{show(r, i)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
