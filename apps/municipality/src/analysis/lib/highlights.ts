import type {
  FinanceOrdinaryAccountPayload,
  PopulationAgeWardPayload,
  PopulationWardMonthlyPayload,
} from "./api";

export interface DataHighlightItem {
  id: string;
  category: string;
  title: string;
  value: string;
  detail: string;
  note: string;
  href: string;
}

interface HighlightInput {
  wardMonthly: PopulationWardMonthlyPayload | null;
  ageWard: PopulationAgeWardPayload | null;
  finOrdinary: FinanceOrdinaryAccountPayload | null;
}

export function computeDataHighlights({
  wardMonthly,
  ageWard,
  finOrdinary,
}: HighlightInput): DataHighlightItem[] {
  const items: DataHighlightItem[] = [];

  if (wardMonthly) {
    const wards = wardMonthly.latest_summary.filter(
      (w) => !w.is_city && w.population_total !== null,
    );
    if (wards.length > 1) {
      const sortedPop = [...wards].sort(
        (a, b) => (b.population_total ?? 0) - (a.population_total ?? 0),
      );
      const maxWard = sortedPop[0];
      const minWard = sortedPop[sortedPop.length - 1];
      items.push({
        id: "ward-population-range",
        category: `人口・${wards.length}区`,
        title: "推計人口の最大区・最小区",
        value: `${maxWard.geography_name} ${(maxWard.population_total ?? 0).toLocaleString("ja-JP")}人 / ${minWard.geography_name} ${(minWard.population_total ?? 0).toLocaleString("ja-JP")}人`,
        detail: `最大と最小の差: ${((maxWard.population_total ?? 0) - (minWard.population_total ?? 0)).toLocaleString("ja-JP")}人（${wards.length}区比較）`,
        note: `基準日: ${wardMonthly.latest_date}（推計人口・住民基本台帳人口とは別定義）`,
        href: "/regions/compare/?metric=population",
      });
    }

    const yoyWards = wardMonthly.latest_summary.filter(
      (w) => !w.is_city && w.yoy_population_change_pct !== null,
    );
    if (yoyWards.length > 1) {
      const sortedYoy = [...yoyWards].sort(
        (a, b) => (b.yoy_population_change_pct ?? 0) - (a.yoy_population_change_pct ?? 0),
      );
      const top = sortedYoy[0];
      const bottom = sortedYoy[sortedYoy.length - 1];
      const fmtPct = (v: number | null) => {
        if (v === null) return "—";
        return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
      };
      items.push({
        id: "ward-yoy-range",
        category: `人口・${yoyWards.length}区`,
        title: "前年同月比 人口増減率のレンジ",
        value: `${top.geography_name} ${fmtPct(top.yoy_population_change_pct)} 〜 ${bottom.geography_name} ${fmtPct(bottom.yoy_population_change_pct)}`,
        detail: `対前年同月（${top.prev_year_date ?? "—"}）の推計人口増減率を${yoyWards.length}区で記述比較`,
        note: `基準日: ${wardMonthly.latest_date}`,
        href: "/regions/compare/?metric=yoy_pct",
      });
    }
  }

  if (ageWard) {
    const latestAgeWards = ageWard.annual_series.filter(
      (r) => !r.is_city && r.reference_date === ageWard.latest_date && r.aging_rate_pct !== null,
    );
    if (latestAgeWards.length > 1) {
      const sortedAge = [...latestAgeWards].sort(
        (a, b) => (b.aging_rate_pct ?? 0) - (a.aging_rate_pct ?? 0),
      );
      const maxAge = sortedAge[0];
      const minAge = sortedAge[sortedAge.length - 1];
      const diffPt = (maxAge.aging_rate_pct ?? 0) - (minAge.aging_rate_pct ?? 0);
      items.push({
        id: "ward-aging-range",
        category: `年齢構成・${latestAgeWards.length}区`,
        title: "高齢化率の区差（年齢不詳除く）",
        value: `${maxAge.geography_name} ${(maxAge.aging_rate_pct ?? 0).toFixed(2)}% 〜 ${minAge.geography_name} ${(minAge.aging_rate_pct ?? 0).toFixed(2)}%`,
        detail: `レンジ幅: ${diffPt.toFixed(2)} ポイント（分母は年齢確定人口合計）`,
        note: `基準日: ${ageWard.latest_date}（${ageWard.latest_census_base_year}年国調基準${ageWard.latest_is_provisional ? "・暫定値" : ""}）`,
        href: "/regions/compare/?metric=aging_rate",
      });
    }
  }

  if (finOrdinary && finOrdinary.annual_totals.length >= 2) {
    const firstTotal = finOrdinary.annual_totals[0];
    const lastTotal = finOrdinary.annual_totals[finOrdinary.annual_totals.length - 1];
    const getAssistanceShare = (fy: number, expTotal: number | null): number | null => {
      if (!expTotal || expTotal <= 0) return null;
      const itemsForYear = finOrdinary.expenditure_nature_by_year[String(fy)] ?? [];
      const row = itemsForYear.find((item) => item.category === "扶助費");
      if (!row || row.amount_thousand_yen === null) return null;
      return (row.amount_thousand_yen / expTotal) * 100;
    };

    const firstShare = getAssistanceShare(firstTotal.fiscal_year, firstTotal.expenditure_total);
    const lastShare = getAssistanceShare(lastTotal.fiscal_year, lastTotal.expenditure_total);

    if (firstShare !== null && lastShare !== null) {
      const diff = lastShare - firstShare;
      items.push({
        id: "ordinary-assistance-share",
        category: "財政・普通会計",
        title: "扶助費の歳出決算構成比変化",
        value: `${firstShare.toFixed(1)}% → ${lastShare.toFixed(1)}%`,
        detail: `FY${firstTotal.fiscal_year}→FY${lastTotal.fiscal_year}（${diff >= 0 ? "+" : ""}${diff.toFixed(1)} ポイント）`,
        note: "市全体の普通会計・性質別歳出決算ベース（行政区への按分なし）",
        href: "/finance/?account=ordinary&axis=nature",
      });
    }
  }

  return items;
}
