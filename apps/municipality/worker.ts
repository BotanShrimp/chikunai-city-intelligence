import astro from "@astrojs/cloudflare/entrypoints/server";
import { secureResponse } from "@chikunai/ui/security";
import {
  municipalityPrefix,
  prefectureFor,
  resolveMunicipality,
  validSelection,
} from "@chikunai/domain";
import { snapshotRequest } from "./src/server/snapshots";

function resolveCanonicalRedirect(
  route: NonNullable<ReturnType<typeof resolveMunicipality>>,
  url: URL,
): URL | null {
  const { site, path, prefix } = route;
  if (path === "") {
    const target = new URL(url);
    target.pathname += "/";
    return target;
  }
  if (!validSelection(site, path, url.searchParams)) return null;

  const selected = site.regions.find((region) => region.code === url.searchParams.get("ward"));
  const profile = site.regions.find((region) =>
    ["/regions/" + region.slug, "/regions/" + region.slug + "/"].includes(path),
  );
  const region = profile ?? (["/regions/", "/regions"].includes(path) ? selected : undefined);
  if (!region) return null;
  if (selected && selected.code !== region.code) return null;
  if (region !== site.city && profile && path === "/regions/" + region.slug + "/" && !selected) {
    return null;
  }

  const target = new URL(url);
  target.pathname = prefix + (region === site.city ? "/" : "/regions/" + region.slug + "/");
  target.searchParams.delete("ward");
  return target;
}

function applyScriptNonce(request: Request, response: Response): Response {
  if (request.method === "HEAD" || response.status !== 200) return response;
  const contentType = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "text/html") return response;
  const csp = response.headers.get("Content-Security-Policy") ?? "";
  const match = csp.match(/'nonce-([^']+)'/);
  if (!match) return response;
  const nonce = match[1];
  return new HTMLRewriter()
    .on("script", {
      element(element) {
        if (
          !element.getAttribute("src") &&
          element.getAttribute("type") !== "application/ld+json"
        ) {
          element.setAttribute("nonce", nonce);
        }
      },
    })
    .transform(response);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const local = env.LOCAL_PREVIEW === "1";
    const pref = prefectureFor(url.hostname, local);
    const route = resolveMunicipality(url, local);
    const policy = new Request("https://" + url.host + "/", { method: request.method });

    if (!route && !pref) return secureResponse(policy, new Response(null, { status: 404 }));
    if (!["GET", "HEAD"].includes(request.method)) {
      return secureResponse(policy, new Response(null, { status: 405 }));
    }

    const render = (req: Request) => astro.fetch(req, env, ctx);

    // Static assets are served directly without snapshot resolution.
    if (
      url.pathname.startsWith("/_astro/") ||
      url.pathname.startsWith("/og/") ||
      /^\/favicon\.(svg|ico)$/.test(url.pathname)
    ) {
      return secureResponse(policy, await render(request));
    }

    // Prefecture-level routes.
    if (!route && pref) {
      if (url.pathname === "/robots.txt") {
        const sitemaps = pref.sites.map(
          (site) => "Sitemap: https://" + pref.hostname + municipalityPrefix(site) + "/sitemap.xml",
        );
        return secureResponse(
          policy,
          new Response(["User-agent: *", "Allow: /", ...sitemaps, ""].join("\n")),
        );
      }
      if (url.pathname === "/") {
        return applyScriptNonce(request, secureResponse(policy, await render(request)));
      }
      if (url.pathname === "/llms.txt" || url.pathname === "/ai") {
        const links = pref.sites.map(
          (site) =>
            site.city.name_ja +
            " https://" +
            pref.hostname +
            municipalityPrefix(site) +
            "/llms.txt",
        );
        return secureResponse(
          policy,
          new Response(["# " + pref.region.name_ja, ...links].join("\n") + "\n"),
        );
      }
      return secureResponse(policy, new Response(null, { status: 404 }));
    }

    // Municipality-level routes (route is guaranteed defined here).
    const redirect = resolveCanonicalRedirect(route!, url);
    if (redirect) return secureResponse(policy, Response.redirect(redirect, 308));

    const edge = {
      cache: await caches.open("chikunai-snapshot-v2"),
      waitUntil: (promise: Promise<unknown>) => ctx.waitUntil(promise),
    };
    const { path } = route!;
    if (path.startsWith("/data/v1/") || path.startsWith("/api/")) {
      const result = await snapshotRequest(request, env, route!, edge);
      if (result instanceof Response) return secureResponse(policy, result);
    }

    return applyScriptNonce(request, secureResponse(policy, await render(request)));
  },
};
