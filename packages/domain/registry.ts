import type { Region, Site } from "@chikunai/contracts";

export const portalHost = "www.chikunai.jp";
const requirements = {
  population: ["monthly", "annual", "age", "dynamics"],
  finance: ["general", "ordinary", "debt"],
  regionComparison: ["monthly"],
} as const;

function checkDate(day: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    day.startsWith("0000") ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw Error("Invalid date");
}

const municipalityLevels = new Set(["city", "town", "village", "special_ward"]);
const reserved = new Set([
  "prefecture",
  "compare",
  "municipalities",
  "themes",
  "data",
  "api",
  "about",
  "search",
  "assets",
  "_astro",
]);

function activeRegions(regions: Region[], day: string) {
  checkDate(day);
  const byId = new Map(regions.map((r) => [r.id, r]));
  const codes = new Set<string>();
  const slugs = new Set<string>();
  const orders = new Map<string, Region[]>();
  if (byId.size !== regions.length) throw Error("Duplicate geography ID");
  for (const r of regions) {
    const check =
      (11 - ([...r.code.slice(0, 5)].reduce((sum, n, i) => sum + Number(n) * (6 - i), 0) % 11)) %
      10;
    if (
      typeof r.id !== "string" ||
      !r.id ||
      typeof r.code !== "string" ||
      codes.has(r.code) ||
      !/^\d{6}$/.test(r.code) ||
      check !== Number(r.code[5])
    )
      throw Error("Invalid geography " + r.id);
    codes.add(r.code);
    for (const date of [r.valid_from, r.valid_to]) if (date !== null) checkDate(date);
    if (r.valid_from && r.valid_to && r.valid_to <= r.valid_from) throw Error("Invalid period");
    const ward = r.level === "ward";
    const parent = r.parent_id === null ? undefined : byId.get(r.parent_id);
    const municipality = municipalityLevels.has(r.level);
    if (
      !Number.isInteger(r.display_order) ||
      (ward ? r.display_order <= 0 : r.display_order !== 0) ||
      (ward && parent?.level !== "city") ||
      (municipality && parent?.level !== "prefecture") ||
      (r.level === "special_ward" && parent?.code !== "130001") ||
      (!ward && !municipality && (r.level !== "prefecture" || r.parent_id !== null)) ||
      (parent &&
        (parent.code.slice(0, 2) !== r.code.slice(0, 2) ||
          (parent.valid_from && (!r.valid_from || r.valid_from < parent.valid_from)) ||
          (parent.valid_to && (!r.valid_to || r.valid_to > parent.valid_to))))
    )
      throw Error("Invalid hierarchy " + r.id);
    if (
      typeof r.slug !== "string" ||
      !/^[a-z][a-z0-9-]*$/.test(r.slug) ||
      (municipality && reserved.has(r.slug)) ||
      (ward && r.slug === "compare")
    )
      throw Error("Invalid slug");
    const key = JSON.stringify([r.parent_id, r.slug]);
    if (slugs.has(key)) throw Error("Duplicate slug " + r.slug);
    slugs.add(key);
    if (ward) {
      const order = JSON.stringify([r.parent_id, r.display_order]);
      const siblings = orders.get(order) ?? [];
      if (
        siblings.some(
          (other) =>
            (!other.valid_to || !r.valid_from || r.valid_from < other.valid_to) &&
            (!r.valid_to || !other.valid_from || other.valid_from < r.valid_to),
        )
      )
        throw Error("Overlapping ward display order");
      siblings.push(r);
      orders.set(order, siblings);
    }
  }
  return regions.filter((r) => isActive(r, day));
}

export function isActive(r: Region, day: string) {
  return (!r.valid_from || r.valid_from <= day) && (!r.valid_to || day < r.valid_to);
}

// Input IDs must come from the selected municipality's verified manifest.
export function availableFeatures(site: Site, verifiedIds: ReadonlySet<string>) {
  return Object.entries(requirements)
    .filter(
      ([feature, roles]) =>
        site.features.includes(feature) &&
        roles.some(
          (role) => Object.hasOwn(site.series, role) && verifiedIds.has(site.series[role]),
        ),
    )
    .map(([feature]) => feature);
}

export function registry(
  configs: Site[],
  regions: Region[],
  day = new Date().toISOString().slice(0, 10),
) {
  const hosts = new Set([portalHost]);
  const active = activeRegions(regions, day);
  const registered = new Set<string>();
  return configs.map((config) => {
    const city = active.find((r) => r.id === config.geographyId);
    if (!city || !municipalityLevels.has(city.level) || registered.has(city.id))
      throw Error("Invalid municipality");
    if (hosts.has(config.hostname) || !/^[a-z][a-z0-9-]*\.chikunai\.jp$/.test(config.hostname))
      throw Error("Invalid host");
    if (
      !Array.isArray(config.features) ||
      !Array.isArray(config.extensions) ||
      config.features.some((f) => !Object.hasOwn(requirements, f)) ||
      new Set(config.features).size !== config.features.length ||
      config.extensions.length
    )
      throw Error("Unregistered feature");
    hosts.add(config.hostname);
    registered.add(city.id);
    const wards = active
      .filter((r) => r.parent_id === city.id && r.level === "ward")
      .sort((a, b) => a.display_order - b.display_order);
    if (!config.series || typeof config.series !== "object" || Array.isArray(config.series))
      throw Error("Invalid series mapping");
    const ids = Object.values(config.series);
    const roles = new Set<string>(
      Object.entries(requirements)
        .filter(([f]) => config.features.includes(f))
        .flatMap(([, r]) => r),
    );
    if (
      Object.keys(config.series).some((k) => !roles.has(k)) ||
      ids.some((id) => typeof id !== "string" || !/^[a-z][a-z0-9_]*$/.test(id)) ||
      new Set(ids).size !== ids.length ||
      availableFeatures(config, new Set(ids)).length !== config.features.length
    )
      throw Error("Invalid feature series " + city.id);
    if (
      config.features.includes("regionComparison") &&
      (wards.length < 2 || !config.features.includes("population"))
    )
      throw Error("Ward comparison requires population and multiple wards");
    return { ...config, city, regions: [city, ...wards] };
  });
}
