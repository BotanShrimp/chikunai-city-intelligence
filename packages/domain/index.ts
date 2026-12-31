import rows from "../../schemas/geographies.json" with { type: "json" };
import { municipalities, prefectureRegistrations, previewId } from "../../municipalities/index.ts";

import { registry } from "./registry.ts";
export { isActive, portalHost, availableFeatures, registry } from "./registry.ts";
export const sites = registry(municipalities, rows);
export type Municipality = (typeof sites)[number];

const regionById = new Map(rows.map((row) => [row.id, row]));

// Only prefectures with explicitly registered municipalities have a route.
export const prefectures = prefectureRegistrations.flatMap((config) => {
  const region = regionById.get(config.geographyId);
  const members = sites.filter((site) => site.city.parent_id === config.geographyId);
  return region && region.level === "prefecture" && members.length
    ? [{ ...config, region, sites: members }]
    : [];
});

const prefectureByHost = new Map(prefectures.map((pref) => [pref.hostname, pref]));
const prefectureById = new Map(prefectures.map((pref) => [pref.region.id, pref]));
const previewPrefecture = prefectures.find((pref) =>
  pref.sites.some((site) => site.geographyId === previewId),
);

export function prefectureFor(host: string, local = false) {
  const direct = prefectureByHost.get(host);
  if (direct) return direct;
  if (!local) return undefined;
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") {
    return previewPrefecture;
  }
  return prefectures.find((pref) => host === pref.region.slug + ".localhost");
}

export function municipalityPrefix(site: Municipality) {
  return "/" + site.city.slug;
}

export function resolveMunicipality(url: URL, local = false) {
  const pref = prefectureFor(url.hostname, local);
  if (!pref) return undefined;
  const slug = url.pathname.split("/")[1];
  const site = pref.sites.find((candidate) => candidate.city.slug === slug);
  if (!site) return undefined;
  const prefix = municipalityPrefix(site);
  const path = url.pathname.slice(prefix.length);
  if (path.startsWith("//")) return undefined;
  return { site, prefecture: pref, prefix, path };
}

export function validSelection(site: Municipality, path: string, query: URLSearchParams) {
  if (!regionFor(site, query)) return false;
  if (!["/regions/compare/", "/regions/compare/index.md"].includes(path) || !query.has("compare")) {
    return true;
  }
  const codes = query.get("compare")!.split(",");
  return (
    query.getAll("compare").length === 1 &&
    codes.length <= 4 &&
    new Set(codes).size === codes.length &&
    codes.every((code) =>
      site.regions.some((region) => region.level === "ward" && region.code === code),
    )
  );
}

export function regionFor(site: Municipality, query: URLSearchParams) {
  const codes = query.getAll("ward");
  return codes.length > 1
    ? undefined
    : site.regions.find((region) => region.code === (codes[0] ?? site.city.code));
}

export function canonicalBase(site: Municipality) {
  const pref = prefectureById.get(site.city.parent_id);
  return pref ? "https://" + pref.hostname + municipalityPrefix(site) : "https://" + site.hostname;
}

export function serviceDirectory(registered: Municipality[], local = false) {
  const labels: Record<string, string> = {
    population: "人口",
    finance: "財政",
    regionComparison: "行政区比較",
  };
  return registered
    .filter((site) => site.features.length > 0)
    .map((site) => {
      const pref = prefectureById.get(site.city.parent_id);
      return {
        site,
        prefecture: pref,
        origin:
          local && pref
            ? "http://" + pref.region.slug + ".localhost:4392" + municipalityPrefix(site)
            : canonicalBase(site),
        topics: site.features.map((feature) => labels[feature]),
      };
    });
}
