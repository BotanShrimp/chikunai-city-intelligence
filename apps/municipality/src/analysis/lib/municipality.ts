import { canonicalBase, prefectures, type Municipality } from "@chikunai/domain";

export function municipalityContext(site: Municipality) {
  const name = site.city.name_ja;
  const prefecture = prefectures.find((pref) => pref.region.id === site.city.parent_id);
  return {
    name,
    origin: canonicalBase(site),
    brand: site.city.slug.toUpperCase() + " CITY INTELLIGENCE",
    shortName: name.replace(/[市町村区]$/, ""),
    code: site.city.code,
    slug: site.city.slug,
    prefectureSlug: prefecture?.region.slug ?? "",
    geographyId: site.geographyId,
    series: site.series,
    features: site.features,
    wards: site.regions
      .filter((r) => r.level === "ward")
      .map((r) => ({ code: r.code, name: r.name_ja, slug: r.slug })),
  };
}
export type CityContext = ReturnType<typeof municipalityContext>;
type Entry = { dataset_id: string; domain: string; status: string; path?: string };
export function seriesPath(
  city: CityContext,
  entries: Entry[],
  version: string | null,
  role: string,
) {
  if (!version || !/^\d{8}T\d{6}Z-[a-f0-9]{8}$/.test(version)) return null;
  const domain = ["dynamics", "monthly", "annual", "age"].includes(role) ? "population" : "finance";
  const id = city.series[role];
  if (!id || !city.features.includes(domain)) return null;
  const entry = entries.find(
    (d) => d.dataset_id === id && d.status === "published" && d.domain === domain,
  );
  if (
    !entry?.path?.startsWith(domain + "/") ||
    !/^(population|finance)\/[a-z0-9_]+\.json$/.test(entry.path)
  )
    return null;
  return "/data/v1/" + version + "/" + entry.path;
}
