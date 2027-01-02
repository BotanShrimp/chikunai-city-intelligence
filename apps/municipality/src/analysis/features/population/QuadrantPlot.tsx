// 全期間に共通の軸を使い、年を切り替えたときの点の移動を比較可能にする。
export function plotAxis(values: number[], start: number, end: number) {
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values);
  const step = 10 ** Math.floor(Math.log10(Math.max(high - low, 0.01) / 4));
  const min = Math.floor(low / step - 0.5) * step,
    max = Math.ceil(high / step + 0.5) * step;
  return { min, max, scale: (v: number) => start + ((v - min) * (end - start)) / (max - min) };
}

type Props<T> = {
  title: string;
  x: ReturnType<typeof plotAxis>;
  y: ReturnType<typeof plotAxis>;
  rows: T[];
  history: T[];
  row: T;
  focus: T;
  cityCode: string;
  trail: boolean;
  point: (r: T) => number[] | null;
  name: (r: T) => string;
  describe: (r: T) => string;
  color: (r: T) => string;
  setHover: (r?: T) => void;
  choose: (r: T) => void;
  balance?: boolean;
};
export function QuadrantPlot<T extends { geography_code: string; period: string }>({
  title,
  x,
  y,
  rows,
  history,
  row,
  focus,
  cityCode,
  trail,
  point,
  name,
  describe,
  color,
  setHover,
  choose,
  balance,
}: Props<T>) {
  const lineStart = Math.max(x.min, -y.max),
    lineEnd = Math.min(x.max, -y.min);
  const ticks = (a: typeof x) => [a.min, 0, a.max].map((n) => Number(n.toPrecision(6)));
  const path = history.map((r) => point(r));
  const markers = [...rows].sort((a, b) => Number(a === row) - Number(b === row));
  return (
    <svg viewBox="0 0 366 264" role="group" aria-label={title}>
      <rect x="38" y="14" width="302" height="225" fill="#f1f6fa" />
      {balance ? (
        <path
          d={`M38 14 H340 V${y.scale(-lineEnd)} H${x.scale(lineEnd)} L${x.scale(lineStart)} ${y.scale(-lineStart)} H38 Z`}
          fill="#e3f5ee"
        />
      ) : (
        <>
          <rect
            x={x.scale(0)}
            y="14"
            width={340 - x.scale(0)}
            height={y.scale(0) - 14}
            fill="#d9f3ed"
          />
          <rect
            x="38"
            y={y.scale(0)}
            width={x.scale(0) - 38}
            height={239 - y.scale(0)}
            fill="#ffeadc"
          />
        </>
      )}
      <g stroke="#8095aa" strokeWidth=".9">
        <line x1="38" x2="340" y1={y.scale(0)} y2={y.scale(0)} />
        <line y1="14" y2="239" x1={x.scale(0)} x2={x.scale(0)} />
        {balance && (
          <line
            x1={x.scale(lineStart)}
            y1={y.scale(-lineStart)}
            x2={x.scale(lineEnd)}
            y2={y.scale(-lineEnd)}
            stroke="#52697d"
            strokeDasharray="4 3"
          />
        )}
      </g>
      <g fontSize="10" fill="#42586e">
        {ticks(x).map((t) => (
          <text key={t} x={x.scale(t)} y="255" textAnchor="middle">
            {t}
          </text>
        ))}
        {ticks(y).map((t) => (
          <text key={t} x="34" y={y.scale(t) + 3} textAnchor="end">
            {t}
          </text>
        ))}
      </g>
      {trail &&
        path.map((p, i) => {
          const prev = path[i - 1];
          return (
            p && (
              <g key={i} opacity={0.3 + (0.7 * (i + 1)) / path.length}>
                {prev && (
                  <line
                    x1={prev[0]}
                    y1={prev[1]}
                    x2={p[0]}
                    y2={p[1]}
                    stroke="#713dc2"
                    strokeWidth="2"
                  />
                )}
                <circle cx={p[0]} cy={p[1]} r="2.7" fill="#713dc2">
                  <title>{history[i].period}</title>
                </circle>
              </g>
            )
          );
        })}
      {markers.map((r) => {
        const p = point(r);
        if (!p) return null;
        const selected = r === row,
          city = r.geography_code === cityCode;
        return (
          <g
            key={r.geography_code}
            transform={`translate(${p.join(" ")})`}
            role="button"
            tabIndex={0}
            aria-label={describe(r)}
            aria-pressed={selected}
            onFocus={() => setHover(r)}
            onBlur={() => setHover(undefined)}
            onMouseEnter={() => setHover(r)}
            onMouseLeave={() => setHover(undefined)}
            onClick={() => choose(r)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                choose(r);
              }
            }}
            style={{ cursor: "pointer" }}
          >
            <circle
              r="8"
              fill="transparent"
              stroke={focus === r || selected ? "#122f51" : "none"}
              strokeWidth="1.6"
            />
            {city ? (
              <path d="M0 -7L7 0L0 7L-7 0Z" fill="#172d50" stroke="white" />
            ) : (
              <circle r={selected ? 5.8 : 4.5} fill={color(r)} stroke="white" />
            )}
            {selected && (
              <text
                pointerEvents="none"
                x={p[0] > 280 ? -10 : 10}
                y="-6"
                textAnchor={p[0] > 280 ? "end" : "start"}
                fontWeight="bold"
                fontSize="11"
                fill="#102947"
                stroke="white"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {name(r)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
