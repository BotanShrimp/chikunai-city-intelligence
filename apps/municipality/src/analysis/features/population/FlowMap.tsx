import { QuadrantPlot, plotAxis } from "./QuadrantPlot";
import { useState } from "react";
import type { Flow, Measure } from "../../lib/api";
type Props = {
  labels: Record<Measure, string>;
  all: Flow[];
  history: Flow[];
  row: Flow;
  select: (code: string) => void;
  name: (r: Flow) => string;
  value: (r: Flow, k: Measure) => number | null;
  show: (r: Flow, k: Measure) => string;
  moves: boolean;
  setMoves: (b: boolean) => void;
  trail: boolean;
  setTrail: (b: boolean) => void;
  unit: string;
  cityCode: string;
  isMonth: boolean;
};
export function FlowMap({
  labels,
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
  cityCode,
  isMonth,
}: Props) {
  const [hover, setHover] = useState<Flow>();
  const xKey = moves ? "external" : "social",
    yKey = moves ? "internal" : "natural";
  const horizontal = moves ? "市外移動差" : "社会増減",
    vertical = moves ? "市内移動差" : "自然増減";
  const rows = all.filter((r) => r.period === row.period);
  const wards = rows.filter((r) => r.geography_code !== cityCode);
  const covered = wards.filter((r) => r.natural < 0 && r.total >= 0);
  const focus = hover && rows.includes(hover) ? hover : row;
  // Fixed bounds across periods. City totals can be much larger than any ward.
  const scope = all.filter((r) => r.geography_code !== cityCode);
  function axis(k: Measure, start: number, end: number) {
    const values = scope.map((r) => value(r, k)).filter((n): n is number => n != null);
    return plotAxis(values, start, end);
  }
  const x = axis(xKey, 38, 340),
    y = axis(yKey, 239, 14);
  const point = (r: Flow | undefined) => {
    if (!r) return null;
    const a = value(r, xKey),
      b = value(r, yKey);
    return a == null || b == null || a < x.min || a > x.max || b < y.min || b > y.max
      ? null
      : [x.scale(a), y.scale(b)];
  };
  const choose = (r: Flow) => {
    setHover(undefined);
    select(r.geography_code);
  };
  return (
    <>
      <section className="flow-panel">
        <div className="switches">
          {[false, true].map((m) => (
            <button key={String(m)} aria-pressed={moves === m} onClick={() => setMoves(m)}>
              {m ? "市外移動 × 市内移動" : "社会増減 × 自然増減"}
            </button>
          ))}
        </div>
        <p>
          {moves
            ? "斜線は市外と市内の移動差の合計がゼロになる線です。その他増減は含みません。"
            : "斜線より上は人口増、下は人口減です。自然減を社会増で補えた区は" +
              covered.length +
              "区です。"}
        </p>
        <label>
          <input type="checkbox" checked={trail} onChange={(e) => setTrail(e.target.checked)} />{" "}
          選択地域の軌跡（最大{isMonth ? "12か月" : "10年"}）
        </label>
        {!moves && covered.length > 0 && (
          <details>
            <summary>自然減を補えた区を表示</summary>
            <p>{covered.map(name).join("、")}</p>
          </details>
        )}
        <div className="flow-map">
          <div>
            <b>
              ↑ {vertical}（{unit}）
            </b>
            <QuadrantPlot
              title="人口動態の散布図"
              balance
              x={x}
              y={y}
              rows={rows}
              history={history}
              row={row}
              focus={focus}
              cityCode={cityCode}
              trail={trail}
              point={point}
              name={name}
              describe={(r) =>
                name(r) + " " + horizontal + show(r, xKey) + " " + vertical + show(r, yKey)
              }
              color={(r) => (r[yKey] != null && r[xKey] + r[yKey] >= 0 ? "#007c79" : "#be531e")}
              setHover={setHover}
              choose={choose}
            />

            <div style={{ textAlign: "right" }}>
              <b>{horizontal} →</b>
            </div>
            <p>
              <span className="gain">● 増・均衡</span> ／ <span className="loss">● 減</span> ／
              紺は市全体
              {!point(rows.find((r) => r.geography_code === cityCode))
                ? "（範囲外のため表に表示）"
                : ""}
            </p>
          </div>
          <aside aria-live="polite">
            <h3>
              {name(focus)} · {focus.period}
            </h3>
            <p>{unit}</p>
            {([xKey, yKey, "other", "natural", "social", "total"] as Measure[])
              .filter((k, i, a) => a.indexOf(k) === i)
              .map((k) => (
                <div key={k}>
                  {labels[k]}
                  <b>{show(focus, k)}</b>
                </div>
              ))}
            {trail && history.some(point) && (
              <p>
                紫の線は{history[0].period}から{row.period}
                までの変化です。新しいほど濃く表示します。
              </p>
            )}
          </aside>
        </div>
      </section>
      <section className="flow-panel">
        <h3>地域別の増減（{unit}）</h3>
        <p>地域名を選ぶとグラフと詳細が切り替わります。人口増減の多い順です。</p>
        <table>
          <thead>
            <tr>
              <th>地域</th>
              <th>{horizontal}</th>
              <th>{vertical}</th>
              <th>人口増減</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .sort((a, b) => (value(b, "total") ?? -Infinity) - (value(a, "total") ?? -Infinity))
              .map((r) => (
                <tr key={r.geography_code} className={row === r ? "picked" : ""}>
                  <th>
                    <button
                      aria-pressed={row === r}
                      onClick={() => {
                        choose(r);
                        document.querySelector(".flow-map")?.scrollIntoView({ block: "center" });
                      }}
                    >
                      {name(r)}
                    </button>
                  </th>
                  <td>{show(r, xKey)}</td>
                  <td>{show(r, yKey)}</td>
                  <td className={r.total >= 0 ? "gain" : "loss"}>{show(r, "total")}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
