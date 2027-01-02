import { test, expect } from "@playwright/test";
test("自治体の公開版から画面・API・SEOを生成する", async ({ page, request }) => {
  const current = await request.get("/yokohama/api/v1/releases/current");
  expect(current.status()).toBe(200);
  const { release, manifest } = await current.json();
  expect(release.geography).toBe("jp-141003");
  const sitemap = await (await request.get("/yokohama/sitemap.xml")).text();
  expect(sitemap).toContain("https://kanagawa.chikunai.jp/yokohama/finance/");
  expect(await (await request.get("/yokohama/population/index.md")).text()).toContain(
    release.release_id,
  );
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of [
    "/",
    "/population/?ward=141097",
    "/regions/kohoku/",
    "/regions/compare/",
    "/finance/",
  ]) {
    expect((await page.goto("/yokohama" + path))?.status(), path).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
      "href",
      "https://kanagawa.chikunai.jp/yokohama" + path.split("?")[0],
    );
    expect(await (await request.get("/yokohama" + path)).text()).toContain("<table");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  for (const entry of manifest.datasets) {
    const data = await request.get("/yokohama/data/v1/" + release.release_id + "/" + entry.path);
    expect((await data.json()).dataset_id).toBe(entry.dataset_id);
  }
});

test("scoped snapshot navigation, Markdown and data links", async ({ page, request }) => {
  const host = "http://kanagawa.localhost:4392";
  await page.goto(host + "/yokohama/regions/aoba/");
  await expect(page.locator("h1")).toContainText("青葉区");
  await expect(page.locator(".parent-link")).toHaveAttribute("href", "/");
  const links = await page
    .locator('a[href^="/"]:not(.parent-link)')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("href")));
  expect(links.length).toBeGreaterThan(0);
  for (const href of links) expect(href).toMatch(/^\/yokohama\//);
  const response = await request.get("/yokohama/regions/aoba/index.md", {
    headers: { Host: "kanagawa.chikunai.jp" },
  });
  expect(await response.text()).toContain("/yokohama/data/v1/");
});
