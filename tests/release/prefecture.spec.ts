import { test, expect } from "@playwright/test";

const headers = { Host: "kanagawa.chikunai.jp" };
const local = "http://kanagawa.localhost:4392";
const prefix = "/yokohama";

test("prefecture scope, unpublished routes and redirects", async ({ request }) => {
  const get = (path: string) => request.get(path, { headers, maxRedirects: 0 });
  expect(await (await get("/robots.txt")).text()).toContain(
    "Sitemap: https://kanagawa.chikunai.jp/yokohama/sitemap.xml",
  );
  const home = await get("/");
  expect(home.status()).toBe(200);
  expect(await home.text()).toContain('href="/yokohama/"');
  expect(await (await get("/llms.txt")).text()).toContain("/yokohama/llms.txt");
  for (const path of [
    "/kawasaki/",
    "/prefecture/",
    "/compare/",
    "/api/v1/releases/current",
    "/yokohama/regions/unknown/",
    "/yokohama//finance/",
    "/yokohama/yokohama/",
  ])
    expect((await get(path)).status(), path).toBe(404);
  for (const path of [
    "/yokohama/?ward=140007",
    "/yokohama/regions/compare/?compare=141011,141011",
    "/yokohama/api/v1/catalog?domain=x",
  ])
    expect((await get(path)).status(), path).toBe(400);
  for (const [path, target] of [
    ["/yokohama/regions/yokohama/?metric=households", "/yokohama/?metric=households"],
    ["/yokohama/regions/?ward=141003", "/yokohama/"],
    ["/yokohama?ward=141178", "/yokohama/?ward=141178"],
    ["/yokohama/finance?year=2025", "/yokohama/finance/?year=2025"],
    [
      "/yokohama/regions/?ward=141178&metric=households",
      "/yokohama/regions/aoba/?metric=households",
    ],
  ]) {
    const res = await get(path);
    expect(res.status()).toBe(308);
    expect(res.headers().location).toBe("http://kanagawa.chikunai.jp" + target);
  }
});

test("34 legacy pages map to 33 pages and one redirect with published Markdown summaries", async ({
  request,
}) => {
  const xml = await (await request.get(prefix + "/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
    expect(m[1].startsWith("https://kanagawa.chikunai.jp/yokohama/")).toBe(true);
    return new URL(m[1]).pathname.slice("/yokohama".length);
  });
  expect(paths).toHaveLength(33);
  expect(paths).not.toContain("/regions/yokohama/");
  paths.push("/regions/yokohama/");
  let count = 0;
  for (const path of paths) {
    if (path === "/regions/yokohama/") {
      const redirect = await request.get(prefix + path, { headers, maxRedirects: 0 });
      expect(redirect.status()).toBe(308);
      expect(redirect.headers().location).toBe("http://kanagawa.chikunai.jp/yokohama/");
      const md = await request.get(prefix + path + "index.md", { headers });
      expect(md.status()).toBe(200);
      expect(await md.text()).toContain("/yokohama/data/v1/");
      continue;
    }
    const res = await request.get(prefix + path, { headers });
    expect(res.status(), path).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("https://yokohama.chikunai.jp");
    expect(html).toContain('property="og:image" content="https://www.chikunai.jp/og/');
    expect(html).toContain(
      'rel="canonical" href="https://kanagawa.chikunai.jp/yokohama' + path + '"',
    );
    for (const [, link] of html.matchAll(/<a [^>]*href="(\/[^"]*)"/g))
      expect(link, path).toMatch(/^\/(?:$|yokohama\/)/);
    if (path.startsWith("/data/") && path !== "/data/")
      expect(html).toContain('href="/yokohama/data/v1/');
    if (html.includes('type="text/markdown"')) {
      const md = await request.get(prefix + path + "index.md", { headers });
      expect(md.status()).toBe(200);
      expect(await md.text()).toContain("/yokohama/data/v1/");
      count++;
    }
  }
  expect(count).toBe(32);
});

test("both URLs deliver identical API v1 and all seven versioned files", async ({ request }) => {
  const get = (path: string) => request.get(prefix + path, { headers });
  const { release, manifest } = await (
    await request.get(prefix + "/api/v1/releases/current")
  ).json();
  for (const path of [
    "catalog",
    "indicators",
    "releases/current",
    "releases/" + release.release_id,
  ]) {
    const url = "/api/v1/" + path;
    expect(await (await get(url)).json()).toEqual(await (await request.get(prefix + url)).json());
  }
  expect((await get("/api/v1/health")).status()).toBe(200);
  for (const path of ["/llms.txt", "/ai"])
    expect(await (await get(path)).text()).toContain(
      "kanagawa.chikunai.jp/yokohama/api/v1/releases/current",
    );
  expect(manifest.datasets).toHaveLength(7);
  for (const entry of manifest.datasets) {
    const url = "/data/v1/" + release.release_id + "/" + entry.path;
    const before = await request.get(prefix + url),
      after = await get(url);
    expect(after.status()).toBe(200);
    expect((await before.body()).equals(await after.body())).toBe(true);
    const head = await request.head(prefix + url, { headers });
    expect(head.status()).toBe(200);
    expect(head.headers().etag).toBe(before.headers().etag);
    expect(
      (
        await request.get(prefix + url, {
          headers: { ...headers, "If-None-Match": head.headers().etag },
        })
      ).status(),
    ).toBe(304);
  }
});

test("local prefecture host keeps React navigation, history and requests scoped", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/(api|data)\/v1/.test(path)) failures.push(path);
  });
  await page.goto(local + "/");
  await page.getByRole("link", { name: "横浜市", exact: true }).click();
  const select = page.getByRole("combobox", { name: "地域を選択" });
  await select.selectOption("141178");
  await expect(page).toHaveURL(/yokohama\/\?ward=141178/);
  await page.getByRole("link", { name: /青葉区のプロフィール/ }).click();
  await expect(page).toHaveURL(/yokohama\/regions\/aoba\//);
  await page.goBack();
  await expect(select).toHaveValue("141178");
  await page.goto(local + "/yokohama/finance/?account=ordinary&year=2025&axis=nature");
  await expect(page).toHaveURL(/yokohama\/finance\/\?account=ordinary/);
  await expect(page.locator("canvas").first()).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://kanagawa.chikunai.jp/yokohama/finance/",
  );
  expect(failures).toEqual([]);
});

test("directory search, verified topics and planned services", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(local + "/");
  await expect(page).toHaveTitle("神奈川県の市町村と統計の公開状況 | CHIKUNAI");
  const cards = page.locator(".gridlist li:visible");
  await expect(cards).toHaveCount(33);
  await expect(page.getByRole("link", { name: "横浜市", exact: true })).toHaveAttribute(
    "href",
    "/yokohama/",
  );
  await expect(page.locator('[data-state="公開済み"]')).toHaveCount(1);
  await expect(page.locator('[data-state="未対応"]')).toHaveCount(32);
  await expect(page.locator('[data-state="未対応"] a')).toHaveCount(0);
  await expect(page.getByRole("link", { name: /横浜市内の行政区/ })).toHaveAttribute(
    "href",
    "/yokohama/regions/compare/",
  );
  await expect(page.getByRole("link", { name: /県公式/ })).toHaveAttribute(
    "href",
    /^https:\/\/www.pref.kanagawa.jp/,
  );
  await expect(page.locator('a[href="/compare/"],a[href="/prefecture/"]')).toHaveCount(0);
  const input = page.getByRole("searchbox");
  for (const [key, name] of [
    ["ヨコハマ", "横浜市"],
    ["１４１３０５", "川崎市"],
    ["きよかわ", "清川村"],
    ["茅ヶ崎", "茅ヶ崎市"],
  ]) {
    await input.fill(key);
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText(name);
  }
  await input.fill("");
  await page.locator("[name=type]").selectOption("町");
  await expect(cards).toHaveCount(13);
  await page.locator("[name=topic]").selectOption("finance");
  await expect(page.getByRole("status")).toContainText("該当する市町村がありません");
  await page.getByRole("button", { name: "条件をクリア" }).click();
  await expect(cards).toHaveCount(33);
  await page.locator("[name=status]").selectOption("公開済み");
  await expect(cards).toHaveCount(1);
  await expect(cards.getByRole("link", { name: "財政" })).toHaveAttribute(
    "href",
    "/yokohama/finance/",
  );
  await page.getByRole("button", { name: "条件をクリア" }).click();
  await expect(cards).toHaveCount(33);
  for (const [width, columns] of [
    [1280, 3],
    [800, 2],
    [375, 1],
  ]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const firstRow = await cards.evaluateAll((items) => {
      const top = items[0].getBoundingClientRect().top;
      return items.filter((item) => item.getBoundingClientRect().top === top).length;
    });
    expect(firstRow).toBe(columns);
    await expect(cards.first()).toHaveCSS("border-top-style", "solid");
    await cards.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("portal-" + width + ".png") });
  }
  expect(errors).toEqual([]);
});

test("localhost regional navigation and shared layout", async ({ page }) => {
  const host = "http://localhost:4392";
  expect((await page.goto(host + "/regions/aoba/"))?.status()).toBe(404);
  await page.goto(host + "/yokohama/regions/aoba/");
  await expect(page).toHaveURL(host + "/yokohama/regions/aoba/");
  await expect(page.locator("h1")).toHaveText("青葉区");
  expect((await page.goto("http://yokohama.localhost:4392/regions/aoba/"))?.status()).toBe(404);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(host + "/");
    const wrap = await page.locator("main > .region-wrap").boundingBox();
    expect(wrap?.width).toBeCloseTo(Math.min(1100, width * 0.92), 0);
    await page.getByRole("link", { name: "横浜市", exact: true }).click();
    await expect(page).toHaveURL(host + "/yokohama/");
    await expect(page.getByText("年齢構成と高齢化率", { exact: true })).toBeVisible();
    expect((await page.locator("header").boundingBox())?.width).toBe(width);
    expect((await page.locator("main").boundingBox())?.width).toBe(wrap?.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.locator(".gateway a").first().click();
    await expect(page.getByRole("link", { name: /横浜市のプロフィール/ })).toHaveAttribute(
      "href",
      "/yokohama/",
    );
    await page
      .getByRole("link", { name: /青葉区/ })
      .first()
      .click();
    await expect(page).toHaveURL(host + "/yokohama/regions/aoba/");
    await page.locator("header").getByRole("link", { name: "神奈川県" }).click();
    await expect(page).toHaveURL(host + "/");
  }
});
