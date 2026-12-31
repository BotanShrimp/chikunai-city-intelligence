import { checkRedirect, checkLegacyHtml, checkRetiredRoute } from "./check-legacy-html.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const scope = process.argv[2] ?? "local";
assert(["local", "city", "both"].includes(scope));
const legacy = "https://yokohama.chikunai.jp";
const portal = scope === "local" ? "http://127.0.0.1:4391" : "https://www.chikunai.jp";
const canonical = "https://kanagawa.chikunai.jp/yokohama";
const city = scope === "local" ? "http://127.0.0.1:4392" : canonical;
const kanagawa = scope === "local" ? "http://localhost:4392" : "https://kanagawa.chikunai.jp";
async function get(url, attempts = 3) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
      assert.equal(res.status, 200, url);
      return res;
    } catch (error) {
      if (attempt === attempts - 1) throw new Error("Failed direct GET " + url, { cause: error });
      await delay(5000);
    }
  }
}
const scoped = kanagawa + "/yokohama";
// A just-deployed Worker can still return HTTP 200 with the previous revision.
// Wait for its public marker before running the full checks, including fresh CSP nonces.
async function waitForContent(url, marker) {
  const attempts = scope === "local" ? 1 : 7;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const body = await (await get(url)).text();
    if (body.includes(marker)) return;
    if (attempt === attempts) assert.fail("Missing " + marker + " at " + url);
    console.log("Waiting for deployment at", url, attempt);
    await delay(5000);
  }
}
const sitemapMarker = "Sitemap: " + canonical + "/sitemap.xml";
const portalMarker = 'href="' + (scope === "local" ? city : canonical) + '/"';
await waitForContent(kanagawa + "/robots.txt", sitemapMarker);
if (scope !== "city") await waitForContent(portal + "/", portalMarker);
for (const site of scope === "city" ? [scoped] : [scoped, portal]) {
  const nonces = new Set();
  for (let i = 0; i < 2; i++) {
    const res = await get(site + "/");
    const csp = res.headers.get("content-security-policy");
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(res.headers.get("cache-control"), /no-store/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.match(res.headers.get("strict-transport-security"), /max-age=[1-9]/);
    const nonce = csp.match(/'nonce-([^']+)'/);
    assert(nonce);
    nonces.add(nonce[1]);
    const html = await res.text();
    assert.match(html, /<title[^>]*>[^<]*CHIKUNAI/);
    if (site === portal) {
      assert(html.includes(portalMarker));
      assert(html.includes(scope === "local" ? "http://kanagawa.localhost:4392/" : kanagawa + "/"));
    }
  }
  assert.equal(nonces.size, 2);
}
const health = await get(city + "/api/v1/health");
assert.equal((await health.json()).status, "ok");
assert.equal(health.headers.get("X-Chikunai-Storage"), "municipal");
const { release, manifest } = await (await get(city + "/api/v1/releases/current")).json();
assert.equal(release.status, "active");
const id = release.release_id;
assert.match(id, /^\d{8}T\d{6}Z-[a-f0-9]{8}$/);
if (process.env.EXPECTED_RELEASE) assert.equal(id, process.env.EXPECTED_RELEASE);
assert.equal(id, manifest.release_id);
assert.equal(manifest.is_fixture, false);
assert.equal(manifest.schema_version, "2.0");
assert.equal(manifest.municipality_code, "141003");
assert(!("publication" in manifest));
assert.deepEqual((await (await get(city + "/api/v1/releases/" + id)).json()).manifest, manifest);
assert.equal(manifest.datasets.length, 6);
assert.equal(new Set(manifest.datasets.map((d) => d.path)).size, 6);
// Allow time for DNS and TLS on the first custom domain deployment.
const directory = await (await get(kanagawa + "/", scope === "local" ? 3 : 30)).text();
assert(directory.includes('href="/yokohama/"'));
assert.equal(directory.match(/data-state="公開済み"/g)?.length, 1);
const robots = await (await get(kanagawa + "/robots.txt")).text();
assert(robots.includes(sitemapMarker));
const sitemap = await (await get(scoped + "/sitemap.xml")).text();
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
assert.equal(new Set(urls).size, 32);
assert(urls.every((url) => url.startsWith(canonical + "/") && !url.includes("/regions/yokohama/")));
for (const base of new Set([city, scoped])) {
  assert.equal(await (await get(base + "/sitemap.xml")).text(), sitemap);
  for (const path of ["/llms.txt", "/ai"]) {
    assert(
      (await (await get(base + path)).text()).includes(canonical + "/api/v1/releases/current"),
    );
  }
}
const retiredRoutes =
  scope === "local"
    ? []
    : [
        "/api/v1/health",
        "/api/v1/catalog?domain=population",
        "/api/v1/releases/current",
        "/population/index.md",
        "/llms.txt",
        "/ai",
        "/skills/yokohama-ci-data/SKILL.md",
        "/sitemap.xml",
        ...manifest.datasets.map((d) => "/data/v1/" + id + "/" + d.path),
      ];
for (const path of [
  ...retiredRoutes,
  "/",
  "/population/?ward=141097",
  "/finance/?account=ordinary&year=2025",
  "/regions/aoba/",
  "/data/",
  "/data/population-monthly/",
  "/themes/",
  "/about/",
]) {
  const res = await fetch((scope === "local" ? city : legacy) + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (scope === "local") await checkLegacyHtml(res, canonical, path);
  else if (retiredRoutes.includes(path)) await checkRetiredRoute(res, canonical, path);
  else await checkRedirect(res, canonical, path);
}

const current = await (await get(scoped + "/api/v1/releases/current")).json();
assert.deepEqual(current.manifest, manifest);
const ward = await (await get(scoped + "/regions/aoba/")).text();
assert(ward.includes(id) && ward.includes("青葉区"));
for (const d of manifest.datasets) {
  assert.match(d.path, /^(population|finance)\/[a-z_]+\.json$/);
  const data = await get(city + "/data/v1/" + id + "/" + d.path);
  const bytes = Buffer.from(await data.arrayBuffer());
  if (city !== scoped) {
    const other = await get(scoped + "/data/v1/" + id + "/" + d.path);
    assert.equal(other.headers.get("etag"), data.headers.get("etag"));
    assert(bytes.equals(Buffer.from(await other.arrayBuffer())));
  }
  assert.equal(JSON.parse(bytes).release_id, d.release_id);
  assert.equal(JSON.parse(bytes).municipality_code, manifest.municipality_code);
  assert.equal(bytes.length, d.size_bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), d.sha256);
}
for (const path of ["population", "finance", "regions/aoba", "data"]) {
  const url = "/" + path + "/";
  const html = await (await get(scoped + url)).text();
  assert(html.includes('property="og:url" content="' + canonical + url + '"'));
  assert(html.includes('rel="canonical" href="' + canonical + url + '"'));
  assert(html.includes(id));
  const md = await (await get(scoped + url + "index.md")).text();
  if (city !== scoped) assert.equal(await (await get(city + url + "index.md")).text(), md);
  assert(md.includes(canonical + url) && md.includes(id) && md.includes("CC BY 4.0"));
  assert(!md.includes("一部または全部の公開統計を取得できません"));
}
console.log(scope, id, "headers, documents, API and six downloads verified");
