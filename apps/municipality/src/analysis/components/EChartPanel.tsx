import { useEffect, useRef, type ReactNode } from "react";
import { echarts, type ChartOption } from "../lib/echarts";

interface EChartPanelProps {
  title: string;
  subtitle?: string;
  option: ChartOption;
  height?: number;
  unit: string;
  period: string;
  geographyLevel: string;
  sourceName: string;
  sourceUrl: string;
  sourceDateLabel: string;
  licenseId: string;
  licenseUrl: string;
  notes?: string[];
  tableFallback?: ReactNode;
  controls?: ReactNode;
}

export function EChartPanel({
  title,
  subtitle,
  option,
  height = 360,
  unit,
  period,
  geographyLevel,
  sourceName,
  sourceUrl,
  sourceDateLabel,
  licenseId,
  licenseUrl,
  notes,
  tableFallback,
  controls,
}: EChartPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, {
      color: ["#0067bc", "#00796b", "#a34d12", "#71519b", "#14365d"],
      textStyle: { fontFamily: "system-ui, sans-serif", color: "#365674" },
      tooltip: { confine: true },
      animation: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
    instanceRef.current = chart;

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (instanceRef.current) {
      instanceRef.current.setOption(option, { notMerge: true });
    }
  }, [option]);

  return (
    <figure className="rounded-lg border border-slate-300 bg-white p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-[#14365d]">{title}</h3>
          {subtitle && <p className="text-xs text-slate-600">{subtitle}</p>}
        </div>
        {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
      </div>

      <div
        ref={containerRef}
        role="img"
        aria-label={`${title}（単位: ${unit}、期間: ${period}）`}
        style={{ width: "100%", height: `${height}px` }}
      />

      <figcaption className="border-t border-slate-200 pt-3 text-xs text-slate-600 space-y-1.5">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>
            <strong className="text-slate-700">単位:</strong> {unit}
          </span>
          <span>
            <strong className="text-slate-700">期間:</strong>{" "}
            <span className="font-mono">{period}</span>
          </span>
          <span>
            <strong className="text-slate-700">地理粒度:</strong> {geographyLevel}
          </span>
          <span>
            <span className="font-mono">{sourceDateLabel}</span>
          </span>
        </div>
        <div>
          <strong className="text-slate-700">出典:</strong>{" "}
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[#14365d] underline hover:text-blue-800"
          >
            {sourceName}
          </a>
          {" / "}
          <a
            href={licenseUrl}
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-slate-900"
          >
            {licenseId}
          </a>
        </div>
        {notes && notes.length > 0 && (
          <ul className="list-disc ps-5 space-y-0.5 text-slate-600">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </figcaption>

      {tableFallback && (
        <details className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-700">
            表形式で数値を見る（アクセシブル代替データ）
          </summary>
          <div
            role="region"
            tabIndex={0}
            aria-label={title}
            className="mt-3 overflow-auto max-h-72"
          >
            {tableFallback}
          </div>
        </details>
      )}
    </figure>
  );
}
