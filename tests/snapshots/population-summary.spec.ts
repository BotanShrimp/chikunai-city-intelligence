import { test, expect } from "@playwright/test";

const root = "http://kanagawa.localhost:4392/yokohama";
for (const width of [375, 1280]) {
  test("月次推計人口の一致 " + width, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 850 });
    const open = async (path: string) => {
      expect((await page.goto(root + path))?.status()).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    };
    await open("/");
    const city = await page.locator(".trend-stats strong").innerText();
    const number = (value: string) => value.replace(/[^0-9]/g, "");
    await expect(page.locator(".home-stats").first()).toContainText(city.split("人")[0].trim());
    const ranking = await page
      .locator(".ward-bars button")
      .evaluateAll((nodes) =>
        nodes.map((node) => [
          node.firstChild?.textContent?.trim() ?? "",
          node.querySelector("b")!.textContent!,
        ]),
      );
    expect(ranking.length).toBe(18);
    await open("/regions/compare/");
    for (const [name, value] of ranking) {
      const row = page.locator("#ward-comparison-table tbody tr").filter({ hasText: name });
      await expect(row.locator("td[data-value]").first()).toHaveAttribute(
        "data-value",
        number(value),
      );
    }
    await open("/regions/nishi/");
    const west = ranking.find(([name]) => name === "西区")![1];
    await expect(page.locator(".trend-stats strong")).toContainText(west);
    await open("/population/?ward=141038");
    const summary = page.getByRole("region", { name: "主要指標サマリー" });
    await expect(summary).toContainText(west);
    await page.getByRole("button", { name: "年齢構成", exact: true }).click();
    await expect(summary).toContainText(west);
    await page.getByRole("button", { name: /市全体の長期推移/ }).click();
    await expect(
      page.locator("section").filter({ hasText: "横浜市の推計人口" }).first(),
    ).toContainText(city.split("人")[0].trim());
    const md = await (await request.get(root + "/population/index.md")).text();
    expect(md).not.toContain("の人口（年次）");
    expect(md).toContain(city.split("人")[0].trim());
  });
}
