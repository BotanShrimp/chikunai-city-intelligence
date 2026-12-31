import { canonicalBase, type Municipality } from "@chikunai/domain";
import { discovery, renderHead } from "@chikunai/ui/seo";
import { buildLlmsText, buildMarkdownResponse, type RouteLink } from "./snapshot-documents.ts";
import { type ManifestEntry, type State, type Storage } from "./snapshot-store.ts";
import { buildSummaryRows, type SummaryRow } from "./snapshot-summary.ts";
import { invalid, missing } from "./snapshot-responses.ts";

const FEATURE_LABELS: Record<string, string> = {
  population: "人口・世帯",
  finance: "財政",
  regionComparison: "行政区比較",
};

export interface SnapshotPageModel {
  features: string[];
  crumbs: RouteLink[];
  detail: boolean;
  area: string;
  head: string;
  title: string;
  links: RouteLink[];
  topics: RouteLink[];
  regions: Array<{ path: string; name: string; code: string }>;
  entries: ManifestEntry[];
  snapshot: string;
  name: string;
  rows: SummaryRow[];
  base: string;
}

function selectVisibleEntries(
  entries: ManifestEntry[],
  basePath: string,
  isDetail: boolean,
  isWardProfile: boolean,
): ManifestEntry[] {
  if (isDetail) return entries.filter((entry) => entry.detailPath === basePath);
  if (basePath === "/about/") return [];
  if (basePath === "/finance/") return entries.filter((entry) => entry.domain === "finance");
  if (basePath === "/population/") return entries.filter((entry) => entry.domain === "population");
  if (basePath === "/regions/compare/" || isWardProfile) {
    return entries.filter((entry) => ["monthly", "age"].includes(entry.role));
  }
  return entries;
}

export async function buildSnapshotPage(
  env: Storage,
  site: Municipality,
  state: State | undefined,
  url: URL,
  path: string,
  prefix: string,
  selectedCode: string,
): Promise<SnapshotPageModel | Response> {
  const entries = state?.entries ?? [];
  const features = state?.features ?? site.features;
  const snapshotId = state?.release.release_id ?? "";
  const origin = canonicalBase(site);
  const cityName = site.city.name_ja;

  const links: RouteLink[] = [
    { path: "/", name: "ホーム" },
    { path: "/regions/", name: "地域から探す" },
    { path: "/themes/", name: "テーマから探す" },
    { path: "/data/", name: "データライブラリ" },
  ];
  const topics: RouteLink[] = features.map((feature) => ({
    path: feature === "regionComparison" ? "/regions/compare/" : "/" + feature + "/",
    name: FEATURE_LABELS[feature],
  }));
  const regions = site.regions
    .filter(
      (region) =>
        region === site.city || !state || entries.some((entry) => entry.role === "monthly"),
    )
    .map((region) => ({
      path: "/regions/" + region.slug + "/",
      name: region.name_ja,
      code: region.code,
    }));
  const details: RouteLink[] = entries.map((entry) => ({
    path: entry.detailPath,
    name: entry.label,
  }));
  const routes: RouteLink[] = [
    ...links,
    ...topics,
    ...regions,
    ...details,
    { path: "/about/", name: "このサイトについて" },
  ];

  if (path === "/llms.txt" || path === "/ai") {
    return buildLlmsText(cityName, origin, snapshotId, routes, entries, Boolean(state));
  }

  const discoveryResponse = discovery(
    path,
    origin,
    routes
      .filter((route) => route.path !== "/regions/" + site.city.slug + "/")
      .map((route) => route.path),
  );
  if (discoveryResponse) return discoveryResponse;

  const isMarkdown = path.endsWith("/index.md");
  const basePath = isMarkdown ? path.slice(0, -8) : path;
  const currentRoute = routes.find((route) => route.path === basePath);

  if (isMarkdown && (!state || basePath === "/about/")) return missing();
  if (!currentRoute) {
    if (routes.some((route) => route.path === path + "/")) {
      return Response.redirect(url.origin + prefix + path + "/" + url.search, 308);
    }
    return missing();
  }

  const matchedRegion = regions.find((region) => region.path === basePath);
  const areaCode = matchedRegion?.code ?? selectedCode;
  if (matchedRegion && url.searchParams.has("ward") && selectedCode !== areaCode) {
    return invalid();
  }

  const title =
    basePath === "/"
      ? cityName + "の公開統計"
      : matchedRegion
        ? cityName + matchedRegion.name + "の人口・世帯"
        : cityName + "｜" + currentRoute.name;

  const isDetail = details.includes(currentRoute);
  const parentLink =
    matchedRegion || basePath === "/regions/compare/"
      ? links[1]
      : basePath === "/population/" || basePath === "/finance/"
        ? links[2]
        : isDetail
          ? links[3]
          : undefined;
  const crumbs =
    basePath === "/" ? [links[0]] : [links[0], ...(parentLink ? [parentLink] : []), currentRoute];

  const datasetJsonLd = entries
    .filter((entry) => basePath === "/data/" || entry.detailPath === basePath)
    .map((entry) => ({
      "@type": "Dataset",
      name: cityName + " " + entry.label,
      identifier: entry.dataset_id,
      version: entry.release_id,
      url: origin + entry.detailPath,
      ...(entry.license_id === "CC-BY-4.0" && {
        license: "https://creativecommons.org/licenses/by/4.0/",
      }),
      ...(entry.source_url && { isBasedOn: entry.source_url }),
      distribution: {
        "@type": "DataDownload",
        contentUrl: origin + entry.href,
        encodingFormat: "application/json",
      },
    }));

  const head = renderHead(
    {
      origin,
      path: basePath,
      title: title + "｜CHIKUNAI",
      description:
        cityName +
        "の" +
        topics.map((topic) => topic.name).join("・") +
        "を出典とともに確認できます。",
      image: "portal",
      crumbs,
      collection: links.includes(currentRoute),
    },
    cityName + "｜CHIKUNAI",
    datasetJsonLd,
    Boolean(state) && basePath !== "/about/",
  );

  const isWardProfile = Boolean(matchedRegion && matchedRegion.code !== site.city.code);
  const visibleEntries = selectVisibleEntries(entries, basePath, isDetail, isWardProfile);
  const rows = await buildSummaryRows(
    env,
    site,
    state,
    visibleEntries,
    basePath,
    areaCode,
    url.searchParams.get("compare"),
  );

  if (isMarkdown) {
    return buildMarkdownResponse(
      title,
      origin,
      basePath,
      snapshotId,
      cityName,
      rows,
      routes,
      visibleEntries,
    );
  }

  return {
    features,
    crumbs,
    detail: isDetail,
    area: areaCode,
    head,
    title,
    links,
    topics,
    regions,
    entries: visibleEntries,
    snapshot: snapshotId,
    name: cityName,
    rows,
    base: basePath,
  };
}
