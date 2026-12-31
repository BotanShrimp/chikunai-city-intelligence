import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";
import { snapshotRequest } from "./server/snapshots";
import { resolveMunicipality, prefectureFor, prefectures, validSelection } from "@chikunai/domain";

export const onRequest = defineMiddleware(async ({ url, request, locals }, next) => {
  const local = env.LOCAL_PREVIEW === "1";
  const route = resolveMunicipality(url, local);
  if (!route) {
    const prefecture = prefectureFor(url.hostname, local);
    if (prefecture && url.pathname === "/") {
      locals.prefecture = prefecture;
      return next();
    }
    return new Response(null, { status: 404 });
  }
  const { site, path, prefix } = route;
  const parent = prefectures.find((p) => p.region.id === site.city.parent_id);
  if (parent?.sites.includes(site)) {
    locals.parentPortal = {
      label: parent.region.name_ja,
      href: prefix
        ? "/"
        : !local
          ? "https://" + parent.hostname + "/"
          : url.protocol +
            "//" +
            parent.region.slug +
            ".localhost" +
            (url.port ? ":" + url.port : "") +
            "/",
    };
  }
  locals.site = site;
  locals.prefix = prefix;
  locals.localPath = path;
  if (!validSelection(site, path, url.searchParams)) return new Response(null, { status: 400 });
  const result = await snapshotRequest(request, env, route);
  if (result instanceof Response) return result;
  locals.snapshot = result;
  return next();
});
