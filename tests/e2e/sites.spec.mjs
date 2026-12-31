import { test, expect } from "@playwright/test";
import { installApiMocks } from "../installApiMocks.ts";
import { get } from "node:http";

const portal = "http://127.0.0.1:4391/";
const prefHost = "http://kanagawa.localhost:4392/";
const city = "http://kanagawa.localhost:4392/yokohama/";

function status(url, host) {
  return new Promise((resolve, reject) =>
    get(url, { headers: { Host: host } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject),
  );
}

test("reject unknown and cross-site hosts before serving pages or assets", async () => {
  expect(await status(prefHost, "yokohama.chikunai.jp")).toBe(404);
  for (const [url, host, other] of [
    [portal, "www.chikunai.jp", "yokohama.chikunai.jp"],
    [prefHost, "kanagawa.chikunai.jp", "www.chikunai.jp"],
  ]) {
    expect(await status(url, host)).toBe(200);
    for (const path of ["", "favicon.svg"]) {
      expect(await status(url + path, "unknown.chikunai.jp")).toBe(404);
      expect(await status(url + path, other)).toBe(404);
    }
  }
});

test("portal to municipality, accessible region selection and deep links", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await installApiMocks(page);
  await page.goto(portal);
  await page.getByRole("link", { name: "横浜市" }).click();
  await expect(page).toHaveURL(city);
  const selector = page.getByRole("combobox", { name: "地域を選択" });
  await selector.selectOption("141097");
  await expect(page).toHaveURL(/ward=141097/);
  await page.getByRole("link", { name: /港北区のプロフィール/ }).click();
  await expect(page).toHaveURL(/regions\/kohoku\//);
  await expect(page.getByRole("navigation", { name: "パンくず" })).toContainText("港北区");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto(city + "population/?ward=141097");
  await expect(page.locator("#pop-ward-select")).toHaveValue("141097");
  await expect(page.locator("canvas").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("unpublished statistics do not prevent access to the page or expose data", async ({
  request,
}) => {
  const index = await request.get(city);
  const again = await request.get(city);
  const nonce = (r) => r.headers()["content-security-policy"].match(/'nonce-([^']+)'/)[1];
  expect(nonce(index)).not.toEqual(nonce(again));
  expect(index.headers()["cache-control"]).toContain("no-store");
  for (const query of ["ward=invalid", "ward=141097&ward=141003"]) {
    expect((await request.get(city + "?" + query)).status()).toBe(400);
  }
  const population = await request.get(city + "population/?ward=141097");
  expect(population.status()).toBe(200);
  expect(await population.text()).toContain("人口");
  const current = await request.get(city + "api/v1/releases/current");
  expect(current.status()).toBe(404);
  expect(await current.json()).toMatchObject({ error: "not_found" });
});

test("regional Portal preview opens Yokohama under the Kanagawa host", async ({ page }) => {
  await page.goto("http://www.localhost:4391/");
  const link = page.getByRole("link", { name: "横浜市", exact: true });
  await expect(link).toHaveAttribute("href", city);
  await link.click();
  await expect(page).toHaveURL(city);
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    "https://kanagawa.chikunai.jp/yokohama/",
  );
});

test("registered municipality without a snapshot is not counted as published", async ({ page }) => {
  await page.goto(prefHost);
  await expect(page.locator('[data-state="登録済み"]')).toContainText("横浜市");
  await expect(page.locator('[data-state="公開済み"]')).toHaveCount(0);
  await expect(page.locator(".gridlist li")).toHaveCount(33);
});
