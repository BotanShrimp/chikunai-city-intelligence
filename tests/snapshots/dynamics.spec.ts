import { test, expect } from "@playwright/test";
const root = "http://kanagawa.localhost:4392/yokohama";
for (const width of [375, 1280]) {
  test.describe(String(width), () => {
    test.use({
      viewport: { width, height: 850 },
      hasTouch: width === 375,
      reducedMotion: "reduce",
    });
    test("人口動態の期首分母、区選択、軌跡、共有URL", async ({ page, request }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const { release } = await (await request.get(root + "/api/v1/releases/current")).json();
      const file = async (name: string) =>
        (
          await request.get(
            root + "/data/v1/" + release.release_id + "/population/population_" + name + ".json",
          )
        ).json();
      const monthly = await file("ward_monthly");
      const dynamics = await file("dynamics");
      const west = monthly.series_by_geography.find(
        (s: { geography_name: string }) => s.geography_name === "西区",
      );
      const flow = dynamics.annual.find(
        (r: { geography_code: string; period: string }) =>
          r.geography_code === west.geography_code && r.period === "2025",
      );
      const denominator = west.population[monthly.dates.indexOf("2025-01-01")];
      await page.goto(
        root + "/population/?view=dynamics&ward=" + west.geography_code + "&year=2025",
      );
      const body = page.locator(".flows");
      await expect(body).toContainText(west.population.at(-1).toLocaleString("ja-JP"));
      await expect(body.locator("figure")).toHaveCount(4);
      await expect(body.locator(".flow-kpi")).toContainText(flow.total.toLocaleString("ja-JP"));
      await body.getByRole("combobox", { name: "集計" }).selectOption("month");
      await body.getByRole("combobox", { name: "対象期間" }).selectOption("2025-09");
      await expect(body).toContainText("期首と期末");
      await body.getByRole("combobox", { name: "集計" }).selectOption("year");
      await body.getByRole("combobox", { name: "対象期間" }).selectOption("2025");
      await page.getByRole("button", { name: "増減の地域比較" }).click();
      await expect(body).toContainText(denominator.toLocaleString("ja-JP"));
      await expect(body.locator(".flow-kpi")).toContainText(
        ((flow.total * 1000) / denominator).toFixed(2),
      );
      await expect(body.locator("tbody tr")).toHaveCount(19);
      await expect(body.locator("svg [role=button]")).toHaveCount(19);
      await body.getByRole("checkbox").check();
      await expect(body.locator("aside")).toContainText("2016");
      const dot = body.locator("svg").getByRole("button", { name: /^港北区 / });
      if (width === 375) await dot.tap();
      else {
        await dot.hover();
        await expect(body.locator("aside")).toContainText("港北区");
        await dot.click();
      }
      await expect(body.locator(".picked")).toContainText("港北区");
      await body.locator("table").getByRole("button", { name: "泉区", exact: true }).click();
      await body.getByRole("button", { name: "市外移動 × 市内移動" }).click();
      await body.getByRole("combobox", { name: "対象期間" }).selectOption("2024");
      await expect(page).toHaveURL(/period=2024.*axes=moves.*trail=10/);
      await page.reload();
      await expect(body.locator(".picked")).toContainText("泉区");
      await expect(body.locator("aside")).toContainText("2024");
      await expect(body.getByRole("checkbox")).toBeChecked();
      await expect(body.locator("svg")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(errors).toEqual([]);
    });
  });
}
