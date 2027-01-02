import type { AgeMigration, PopulationAgeWardPayload } from "../../lib/api";

export function formatMove(n: number | null, signed = true, rate = false) {
  return n === null
    ? "—"
    : n.toLocaleString("ja-JP", {
        signDisplay: signed ? "exceptZero" : "auto",
        minimumFractionDigits: rate ? 2 : 0,
        maximumFractionDigits: rate ? 2 : 0,
      });
}
export const perThousand = (n: number, p: number | null) =>
  p !== null && p > 0 ? (n * 1000) / p : null;

export function migrationSeries(data: AgeMigration, population: PopulationAgeWardPayload) {
  const byDate = new Map(
    population.annual_series.map((r) => [r.reference_date + "/" + r.geography_code, r]),
  );
  // 年齢区分の順序が異なる資料でも、上下限が一致した区分だけを結合する。
  const indices = data.ages.map(
    ([lo, hi]) => population.migration_ages?.findIndex(([a, b]) => lo === a && hi === b) ?? -1,
  );
  return data.records.map((r) => {
    const base = byDate.get(r.period + "-01-01/" + r.geography_code);
    const counts = indices.map((i) => base?.migration_population?.[i] ?? null);
    const rates = r.values.map((v, i) => v.map((n) => perThousand(n, counts[i])));
    return { ...r, base, counts, rates };
  });
}
export type MigrationRow = ReturnType<typeof migrationSeries>[number];

export function bandsFor(ages: AgeMigration["ages"]) {
  const bands = ages.map(([lo, hi], i) => ({
    key: lo + "-" + (hi ?? ""),
    label: hi === null ? lo + "歳以上" : lo + "～" + hi + "歳",
    indices: [i],
  }));
  // 原資料の階級を分割せずに作れる合計だけを候補にする。
  const end = ages.findIndex(([, hi]) => hi === 14);
  if (end > 0 && ages[0][0] === 0)
    bands.push({ key: "0-14", label: "0～14歳", indices: ages.slice(0, end + 1).map((_, i) => i) });
  return bands;
}
export function measureBand(r: MigrationRow, band: ReturnType<typeof bandsFor>[number]) {
  const net = band.indices.reduce((s, i) => s + r.values[i][2], 0);
  const pop = band.indices.reduce<number | null>(
    (s, i) => (s === null || r.counts[i] === null ? null : s + r.counts[i]!),
    0,
  );
  return { net, pop, rate: perThousand(net, pop) };
}
