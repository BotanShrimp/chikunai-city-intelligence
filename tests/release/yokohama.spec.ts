import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
const root = "data/marts/production/";
const current =
  process.env.EXPECTED_RELEASE ??
  JSON.parse(readFileSync(root + "current.json", "utf8")).release_id;
const origin = "https://kanagawa.chikunai.jp/yokohama";
test("33 canonical documents, 32 markdown summaries and 7 downloads", async ({ request }) => {
  const xml = await (await request.get("/yokohama/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
    expect(m[1].startsWith("https://kanagawa.chikunai.jp/yokohama/")).toBe(true);
    return new URL(m[1]).pathname.slice("/yokohama".length);
  });
  expect(new Set(paths).size).toBe(33);
  const legacy = await request.get("/yokohama/regions/yokohama/");
  expect(legacy.status()).toBe(200);
  expect(await legacy.text()).toContain('rel="canonical" href="' + origin + '/"');
  let markdown = 0,
    details = 0;
  for (const path of paths) {
    const res = await request.get("/yokohama" + path);
    expect(res.status(), path).toBe(200);
    const html = await res.text();
    expect(html.match(/rel="canonical"/g), path).toHaveLength(1);
    expect(html, path).toContain('rel="canonical" href="' + origin + path + '"');
    expect(html, path).toContain('property="og:url" content="' + origin + path + '"');
    expect(html, path).toContain("application/ld+json");
    expect(res.headers()["cache-control"]).toContain("no-store");
    if (html.includes('type="text/markdown"')) {
      const md = await request.get("/yokohama" + path + "index.md");
      expect(md.status(), path).toBe(200);
      expect(md.headers()["content-type"]).toContain("text/markdown");
      expect(await md.text(), path).toContain(current);
      expect(html, path).toContain(current);
      markdown++;
    }
    if (path.startsWith("/data/") && path !== "/data/") {
      expect(html).toContain("/data/v1/" + current + "/");
      expect(html).toContain("DataDownload");
      details++;
    }
  }
  expect(markdown).toBe(32);
  expect(details).toBe(7);
});
test("API v1 matches the validated snapshot byte for byte", async ({ request }) => {
  for (const path of ["health", "catalog", "indicators"])
    expect((await request.get("/yokohama/api/v1/" + path)).status(), path).toBe(200);
  for (const path of ["/llms.txt", "/ai"])
    expect((await request.get("/yokohama" + path)).ok()).toBeTruthy();
  expect((await request.get("/yokohama/api/v1/catalog?domain=unknown")).status()).toBe(400);
  expect(
    (await request.get("/yokohama/data/v1/" + current + "/finance/unknown.json")).status(),
  ).toBe(404);
  const response = await (await request.get("/yokohama/api/v1/releases/current")).json();
  expect(response.release.release_id).toBe(current);
  expect(response.manifest).toMatchObject({
    schema_version: "2.0",
    geography: "jp-141003",
    municipality_code: "141003",
    release_id: current,
    is_fixture: false,
  });
  expect((await request.get("/yokohama/skills/yokohama-ci-data/SKILL.md")).status()).toBe(404);
  for (const id of new Set([current, process.env.OTHER_RELEASE].filter(Boolean))) {
    const { manifest } = await (await request.get("/yokohama/api/v1/releases/" + id)).json();
    expect(manifest.datasets).toHaveLength(
      id === current
        ? 7
        : manifest.datasets.some(
              (d: { path: string }) => d.path === "population/population_dynamics.json",
            )
          ? 7
          : 6,
    );
    for (const dataset of manifest.datasets) {
      const path = "/data/v1/" + id + "/" + dataset.path;
      const res = await request.get("/yokohama" + path);
      expect(res.status(), path).toBe(200);
      expect(
        createHash("sha256")
          .update(await res.body())
          .digest("hex"),
      ).toBe(dataset.sha256);
      const payload = await res.json();
      expect(payload.release_id).toBe(dataset.release_id);
      expect(payload.municipality_code).toBe("141003");
      const source = root + "releases/" + dataset.release_id + "/" + dataset.path;
      if (existsSync(source)) expect(await res.body()).toEqual(readFileSync(source));
      const head = await request.head("/yokohama" + path);
      expect(head.status()).toBe(200);
      expect(head.headers().etag).toBe(res.headers().etag);
      expect(
        (
          await request.get("/yokohama" + path, {
            headers: { "If-None-Match": head.headers().etag },
          })
        ).status(),
      ).toBe(304);
    }
  }
});
test("published population and finance charts under CSP", async ({ page }) => {
  const failures: string[] = [];
  page.on("pageerror", (err) => failures.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") failures.push(msg.text());
  });
  for (const [path, width] of [
    ["/", 1280],
    ["/", 390],
    ["/population/?ward=141097", 390],
    ["/finance/?account=ordinary&year=2025&axis=nature", 1280],
    ["/finance/", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    const res = await page.goto("/yokohama" + path);
    expect(res?.status(), path + " navigation").toBe(200);
    await expect(page.locator("canvas").first()).toBeVisible();
    await expect(page.locator("[role=alert]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  expect(failures).toEqual([]);
});

if (process.env.CHECK_DEPLOYMENT === "1") {
  test("run the deployment checks against both local candidates", async () => {
    const { execFileSync } = await import("node:child_process");
    execFileSync(process.execPath, ["scripts/check-production.mjs", "local"], {
      stdio: "inherit",
      timeout: 60000,
    });
  });
}
