import { test, expect } from "@playwright/test";

for (const width of [375, 1280]) {
  test.describe("年齢別人口移動 " + width, () => {
    test.use({
      viewport: { width, height: 850 },
      hasTouch: width === 375,
      reducedMotion: "reduce",
    });
    test("年初人口での標準化・合算区分・4象限の軌跡", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        "http://kanagawa.localhost:4392/yokohama/population/?view=migration&ward=141097&year=2025&unit=rate",
      );
      const v = page.locator(".migration");
      const button = (name: string) => v.getByRole("button", { name, exact: true });
      await expect(v.locator("aside")).toContainText("+64.75");
      await expect(v.locator("aside")).toContainText("47,441");
      await expect(v.locator(".migration-scroll tbody tr").first()).toContainText("西区");
      await button("ヒートマップ").click();
      await expect(v.locator(".matrix .picked")).toContainText("-31.25");
      await button("年齢別の4象限比較").click();
      const map = v.locator(".age-map");
      await expect(map.locator("svg [role=button]")).toHaveCount(19);
      await expect(map.locator(".age-groups")).toContainText("両方増 11区");
      await expect(map.locator("aside")).toContainText("-3.76");
      await map.getByRole("checkbox").first().check();
      await expect(map.locator("svg circle title")).toHaveCount(10);
      await button("子どもと30代").click();
      await expect(map.locator("aside")).toContainText("-13.84");
      await expect(map.locator("aside")).toContainText("42,562");
      const dot = map.locator("svg").getByRole("button", { name: /^旭区 / });
      if (width === 375) await dot.tap();
      else {
        await dot.hover();
        await expect(map.locator("aside")).toContainText("旭区");
        await dot.click();
      }
      await expect(map.locator(".picked")).toContainText("旭区");
      await map.locator("table").getByRole("button", { name: "港北区" }).click();
      await button("20代と30代").click();
      await map.getByRole("checkbox").last().uncheck();
      await v.getByRole("combobox", { name: "暦年" }).selectOption("2016");
      await expect(page).toHaveURL(/year=2016.*x=20-29.*y=30-39.*trail=10.*ref=off.*table=map/);
      await page.reload();
      await expect(map.locator("svg [role=button]")).toHaveCount(18);
      await expect(map.locator("aside")).toContainText("+51.00");
      await expect(map.locator("aside")).toContainText("-9.28");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(errors).toEqual([]);
    });
    test("港北区の実数、年齢・地域の比較、共有URL", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        "http://kanagawa.localhost:4392/yokohama/population/?view=migration&ward=141097&year=2025",
      );
      const view = page.locator(".migration");
      const choose = async (label: string, value: string) =>
        view.getByRole("combobox", { name: label, exact: true }).selectOption(value);
      await expect(view.locator("aside")).toContainText("+3,072");
      await expect(view.locator("figure canvas").first()).toBeVisible();
      await expect(view.locator(".flow-bar")).toHaveCount(9);
      await expect(view.locator(".migration-scroll tbody tr")).toHaveCount(18);
      await view.locator("figure summary").click();
      await expect(view.locator("figure tbody tr")).toHaveCount(10);
      await expect(view.locator("figure .picked")).toContainText("-184");
      await choose("推移の比較対象", "flows");
      await expect(view.locator("figure .picked")).toContainText("11,469");
      await choose("暦年", "2016");
      await expect(view.locator("aside")).toContainText("+2,224");
      await choose("指標", "1");
      await expect(view.locator(".flow-bar[aria-pressed=true]")).toContainText("7,427");
      await choose("指標", "2");
      await choose("暦年", "2025");
      const toggle = view.getByRole("button", { name: "ヒートマップ" });
      if (width === 375) await toggle.tap();
      else await toggle.click();
      const table = view.locator(".matrix");
      await table.getByRole("button", { name: "30～39歳" }).click();
      await expect(table.locator("tbody tr").first()).toContainText("戸塚区");
      await table.getByRole("button", { name: "戸塚区" }).click();
      await expect(view.locator("aside")).toContainText("+522");
      await choose("推移の比較対象", "141097");
      await expect(page).toHaveURL(/age=30.*compare=141097.*table=matrix/);
      await page.reload();
      await expect(table.locator(".picked")).toContainText("戸塚区");
      await expect(view.locator("figure")).toContainText("港北区");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(errors).toEqual([]);
    });
  });
}
