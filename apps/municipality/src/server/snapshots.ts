import { regionFor, validSelection, type resolveMunicipality } from "@chikunai/domain";
import { protectedRead, report, type Edge } from "./protection.ts";
import { load, snapshotVersion, type Storage } from "./snapshot-store.ts";
import { snapshotApi } from "./snapshot-api.ts";
import { buildSnapshotPage, type SnapshotPageModel } from "./snapshot-page.ts";
import { invalid, missing, unavailable } from "./snapshot-responses.ts";

export type SnapshotPage = SnapshotPageModel;

export async function snapshotRequest(
  request: Request,
  env: Storage,
  scope: NonNullable<ReturnType<typeof resolveMunicipality>>,
  edge?: Edge,
): Promise<SnapshotPage | Response> {
  const url = new URL(request.url);
  const { site, path } = scope;
  if (url.pathname !== scope.prefix + path) return missing();
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });

  const selected = regionFor(site, url.searchParams);
  if (!selected || !validSelection(site, path, url.searchParams)) return invalid();

  const fileMatch = path.match(/^\/data\/v1\/([^/]+)\/((?:population|finance)\/[a-z0-9_]+\.json)$/);
  const releaseMatch = path.match(/^\/api\/v1\/releases\/([^/]+)$/);
  const isCatalog = path === "/api/v1/catalog" || path === "/api/v1/indicators";
  const isHealth = path === "/api/v1/health";

  const pinnedIds = isCatalog ? url.searchParams.getAll("release_id") : [];
  if (pinnedIds.length > 1 || pinnedIds.some((id) => !snapshotVersion.test(id))) return invalid();

  const releaseId =
    fileMatch?.[1] ??
    (releaseMatch?.[1] === "current" ? undefined : releaseMatch?.[1]) ??
    pinnedIds[0];
  if (
    (releaseId && !snapshotVersion.test(releaseId)) ||
    (path.startsWith("/data/v1/") && !fileMatch)
  ) {
    return invalid();
  }
  if (path.startsWith("/api/") && !releaseMatch && !isCatalog && !isHealth) return missing();

  const domains = isCatalog ? url.searchParams.getAll("domain") : [];
  if (domains.length > 1 || domains.some((domain) => !["population", "finance"].includes(domain))) {
    return invalid();
  }

  const geographyId = site.geographyId;
  try {
    const cacheKey = fileMatch ? new URL(url.origin + url.pathname) : undefined;
    return await protectedRead(
      request,
      geographyId,
      env.READ_LIMIT,
      async () => {
        const state = await load(env.DB, env.DATA_BUCKET, site, releaseId);
        if (!state) {
          if (isHealth) return unavailable(true);
          if (fileMatch || path.startsWith("/api/")) return missing();
          if (env.LOCAL_PREVIEW !== "1") return unavailable();
        }
        if (fileMatch || path.startsWith("/api/")) {
          return state
            ? snapshotApi(request, env, state, path, fileMatch, releaseMatch, domains[0])
            : missing();
        }
        return buildSnapshotPage(env, site, state, url, path, scope.prefix, selected.code);
      },
      edge,
      cacheKey,
    );
  } catch (error) {
    report("snapshot_unavailable", geographyId, path, error);
    return unavailable(isHealth);
  }
}
