import { discovery } from "@chikunai/ui/seo";
import astro from "@astrojs/cloudflare/entrypoints/server";
import { secureResponse } from "@chikunai/ui/security";
import { portalHost } from "@chikunai/domain";
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const local = env.LOCAL_PREVIEW === "1";
    const allowed =
      url.hostname === portalHost ||
      (local && ["localhost", "127.0.0.1", "[::1]", "www.localhost"].includes(url.hostname));
    const policy = new Request("https://" + url.host + "/", { method: request.method });
    const response = !allowed
      ? new Response(null, { status: 404 })
      : !["GET", "HEAD"].includes(request.method)
        ? new Response(null, { status: 405 })
        : (discovery(url.pathname, "https://" + portalHost, ["/"]) ??
          (await astro.fetch(request, env, ctx)));
    return secureResponse(policy, response, "portal");
  },
};
