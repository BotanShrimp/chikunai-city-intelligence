import { PopulationNotes, PopulationTiming } from "../analysis/components/PopulationNotes";
import { useEffect, useMemo, useState } from "react";
import { AgeProfile } from "../analysis/features/regions/AgeProfile";
import CityExplorer from "../analysis/features/overview/CityExplorer";
import { computeDataHighlights } from "../analysis/lib/highlights";
import { monthlyTiming, ageTiming } from "../analysis/lib/populationBasis";
import type { CityContext } from "../analysis/lib/municipality";
import { usePublicData } from "../analysis/lib/usePublicData";
import { IslandFallback, IslandFrame, IslandStatus } from "./IslandShell";

const heroIllustrations = import.meta.glob<string>(
  "../../../../municipalities/*/*/service-hero.svg",
  { eager: true, query: "?url", import: "default" },
);

function formatOku(thousandYen: number | null | undefined): string {
  if (thousandYen === null || thousandYen === undefined) return "—";
  return `${(thousandYen / 100000).toLocaleString("ja-JP", { maximumFractionDigits: 1 })} 億円`;
}

export interface OverviewIslandProps {
  city: CityContext;
  prefix: string;
  version?: string;
  search?: string;
}

export function OverviewIsland({ city, prefix, version, search = "" }: OverviewIslandProps) {
  const [currentSearch, setCurrentSearch] = useState(search);
  useEffect(() => {
    const sync = () => setCurrentSearch(window.location.search);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const params = useMemo(() => new URLSearchParams(currentSearch), [currentSearch]);
  const {
    health,
    releaseData,
    datasets,
    wardMonthly,
    ageWard,
    finOrdinary,
    finDebt,
    loading,
    error,
    changed,
    retry,
  } = usePublicData("overview", city, version);

  const heroKey = city.prefectureSlug
    ? `/${city.prefectureSlug}/${city.slug}/service-hero.svg`
    : `/${city.slug}/service-hero.svg`;
  const hero = Object.entries(heroIllustrations).find(([path]) => path.endsWith(heroKey))?.[1];

  const cityLatestMonthly = wardMonthly?.latest_summary.find((r) => r.is_city) ?? null;
  const cityLatestAge =
    ageWard?.annual_series.find((r) => r.is_city && r.reference_date === ageWard.latest_date) ??
    null;
  const latestOrd = finOrdinary?.annual_totals[finOrdinary.annual_totals.length - 1] ?? null;
  const latestDebt = finDebt?.annual_by_group[finDebt.annual_by_group.length - 1] ?? null;
  const highlights = useMemo(
    () =>
      computeDataHighlights({ wardMonthly, ageWard, finOrdinary }).filter(
        (item) =>
          !item.href.startsWith("/regions/compare/") || city.features.includes("regionComparison"),
      ),
    [wardMonthly, ageWard, finOrdinary, city.features],
  );

  return (
    <IslandFrame city={city}>
      <div className="space-y-8">
        <IslandStatus changed={changed} error={error} loading={loading} retry={retry} />

        <section className="civic-hero">
          <div>
            <p>{city.brand}</p>
            <h1 id="main-heading" tabIndex={-1}>
              データで見る、{city.shortName}。
            </h1>
            <span>
              {city.name}
              {city.wards.length > 0 ? `と${city.wards.length}区` : ""}の公開統計を読み解く
            </span>
          </div>
          {hero && <img src={hero} alt="" width="600" height="180" />}
        </section>

        <nav className="gateway" aria-label="詳しく調べる">
          <a href={prefix + "/regions/"}>
            <small>地域から探す</small>
            {city.wards.length > 0
              ? `自分の区を知る・${city.wards.length}区を比較 →`
              : `${city.name}のプロフィール →`}
          </a>
          <a href={prefix + "/themes/"}>
            <small>テーマから探す</small>人口・世帯や財政を調べる →
          </a>
        </nav>

        {loading && <IslandFallback />}

        {!loading && (cityLatestMonthly || cityLatestAge || latestOrd || latestDebt) && (
          <section className="space-y-4">
            <div className="lineup">
              <h2 className="text-lg font-bold text-[#14365d]">{city.name}のいま</h2>
              <a className="action" href={prefix + "/data/"}>
                統計の出典 →
              </a>
            </div>
            <div className="home-stats grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {cityLatestMonthly && wardMonthly && (
                <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-1">
                  <div className="text-xs font-semibold text-slate-600">{city.name}の推計人口</div>
                  <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                    {cityLatestMonthly.population_total?.toLocaleString("ja-JP") ?? "—"}
                    <span className="text-sm font-normal ms-1">人</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    <PopulationTiming label={monthlyTiming(wardMonthly)} />
                  </div>
                </div>
              )}
              {cityLatestAge && ageWard && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/60 p-4 space-y-1">
                  <div className="text-xs font-semibold text-slate-700">高齢化率（65歳以上）</div>
                  <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                    {cityLatestAge.aging_rate_pct !== null
                      ? `${cityLatestAge.aging_rate_pct.toFixed(2)}%`
                      : "—"}
                  </div>
                  <div className="text-xs text-amber-900">
                    <PopulationTiming label={ageTiming(ageWard)} />
                    <br />
                    （年齢不詳除く）
                  </div>
                </div>
              )}
              {latestOrd && (
                <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-1">
                  <div className="text-xs font-semibold text-slate-600">普通会計 歳出決算額</div>
                  <div className="text-2xl font-bold text-[#0f766e] tabular-nums">
                    {formatOku(latestOrd.expenditure_total)}
                  </div>
                  <div className="text-xs text-slate-500">
                    FY{latestOrd.fiscal_year} 決算（{city.name}全体）
                  </div>
                </div>
              )}
              {latestDebt && (
                <div className="rounded-lg border border-slate-300 bg-white p-4 space-y-1">
                  <div className="text-xs font-semibold text-slate-600">市債現在高（全会計）</div>
                  <div className="text-2xl font-bold text-[#14365d] tabular-nums">
                    {formatOku(latestDebt.total)}
                  </div>
                  <div className="text-xs text-slate-500">FY{latestDebt.fiscal_year} 末残高</div>
                </div>
              )}
            </div>
          </section>
        )}

        {!loading && <PopulationNotes monthly={wardMonthly} age={ageWard} />}
        {!loading && wardMonthly && <CityExplorer data={wardMonthly} params={params} />}
        {!loading && ageWard && <AgeProfile age={ageWard} code={city.code} />}

        {!loading && highlights.length > 0 && (
          <section className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-[#14365d]">
                数字で読む、{city.shortName}の変化
              </h2>
              <p className="text-xs text-slate-600">指標ごとに詳しく調べられます。</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {highlights.map((item) => (
                <article
                  key={item.id}
                  className="rounded-lg border border-slate-300 bg-white p-4 space-y-2 flex flex-col justify-between"
                >
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-500">{item.category}</div>
                    <h3 className="text-sm font-bold text-[#14365d]">{item.title}</h3>
                    <p className="text-base font-bold text-slate-900 tabular-nums">{item.value}</p>
                    <p className="text-xs text-slate-700">{item.detail}</p>
                    <p className="text-[11px] text-slate-500">{item.note}</p>
                  </div>
                  <div className="pt-1">
                    <a
                      href={prefix + item.href}
                      className="text-xs font-semibold text-[#14365d] underline hover:text-blue-800"
                    >
                      この条件で詳しく見る →
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {!loading && (
          <section className="rounded-lg border border-slate-300 bg-white p-4 text-xs text-slate-600 flex flex-wrap gap-x-6 gap-y-2">
            <span>
              <strong>API 状態:</strong> {health?.status === "ok" ? "正常 (ok)" : "要確認"}
              （D1: <span className="font-mono">{health?.checks?.d1 ?? "—"}</span> / R2:{" "}
              <span className="font-mono">{health?.checks?.r2 ?? "—"}</span>）
            </span>
            <span>
              <strong>現在の公開版:</strong>{" "}
              <span className="font-mono">{releaseData?.release.release_id ?? "—"}</span>
            </span>
            <span>
              <strong>検証済みデータセット:</strong> {datasets?.length ?? "—"} 件
            </span>
          </section>
        )}
      </div>
    </IslandFrame>
  );
}
export default OverviewIsland;
