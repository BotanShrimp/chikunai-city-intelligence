import test from "node:test";
import assert from "node:assert/strict";
import {
  checkRedirect,
  checkLegacyHtml,
  checkRetiredRoute,
} from "../scripts/check-legacy-html.mjs";
const base = "https://kanagawa.chikunai.jp/yokohama";
const path = "/finance/?account=ordinary&year=2025";
test("legacy HTML permits direct canonical pages and exact temporary or permanent redirects", async () => {
  await checkLegacyHtml(
    new Response('<link rel="canonical" href="' + base + '/finance/">'),
    base,
    path,
  );
  for (const code of [302, 301])
    await checkLegacyHtml(Response.redirect(base + path, code), base, path);
});
test("legacy verification rejects lost parameters, loops, wrong canonical and server errors", async () => {
  for (const res of [
    Response.redirect(base + "/finance/"),
    Response.redirect("https://yokohama.chikunai.jp" + path),
    new Response("old html"),
    new Response(null, { status: 503 }),
  ]) {
    await assert.rejects(checkLegacyHtml(res, base, path), assert.AssertionError);
  }
});

test("production requires a single exact Cloudflare redirect for the old host", async () => {
  for (const code of [301, 302, 307, 308])
    await checkRedirect(Response.redirect(base + path, code), base, path);
  await assert.rejects(checkRedirect(new Response("old"), base, path), assert.AssertionError);
});

test("retired machine-readable routes allow exact redirects or 404/410, never legacy content", async () => {
  const apiPath = "/api/v1/catalog?domain=population";
  for (const status of [404, 410])
    await checkRetiredRoute(new Response(null, { status }), base, apiPath);
  await checkRetiredRoute(Response.redirect(base + apiPath, 301), base, apiPath);
  for (const res of [
    new Response("legacy data"),
    new Response(null, { status: 503 }),
    Response.redirect(base + "/api/v1/catalog", 301),
    Response.redirect("https://yokohama.chikunai.jp" + apiPath, 301),
  ]) {
    await assert.rejects(checkRetiredRoute(res, base, apiPath), assert.AssertionError);
  }
});
