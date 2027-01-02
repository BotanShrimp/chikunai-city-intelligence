import { test, expect } from "@playwright/test";

const root = "http://kanagawa.localhost:4392/yokohama";
for (const width of [375, 1280]) {
  test("基準日・更新頻度と折りたたみの基準年 " + width, async ({ page, request }) => {
    const { release } = await (await request.get(root + "/api/v1/releases/current")).json();
    const base = root + "/data/v1/" + release.release_id + "/population/population_";
    const monthly = await (await request.get(base + "ward_monthly.json")).json();
    const age = await (await request.get(base + "age_ward.json")).json();
    const monthBasis = monthly.census_basis.year + "年国勢調査基準";
    const ageBasis = age.latest_census_base_year + "年国勢調査基準";
    const md = await (await request.get(root + "/index.md")).text();
    expect(md).toContain(monthBasis);
    expect(md).toContain(ageBasis);
    if (age.latest_is_provisional) expect(md).toContain("暫定値");
    await page.setViewportSize({ width, height: 850 });
    for (const path of [
      "/",
      "/regions/",
      "/regions/nishi/",
      "/regions/compare/",
      "/population/",
      "/population/?view=age",
      "/population/?view=city",
      "/population/?view=dynamics",
      "/population/?view=quadrant",
    ]) {
      await page.goto(root + path);
      const summary = page.locator("summary").filter({ hasText: "人口の推計方法" });
      await expect(summary, path).toBeVisible();
      const main = page.locator("main");
      const visible = await main.innerText();
      expect(visible, path).not.toMatch(/\d{4}年国(?:勢調査|調)基準/);
      expect(visible, path).toContain(monthly.latest_date + " 現在・毎月更新");
      const hasAge = path !== "/regions/" && !/dynamics|quadrant/.test(path);
      if (hasAge) {
        expect(visible, path).toContain(age.latest_date + " 現在・年1回更新");
        if (age.latest_is_provisional) expect(visible, path).toContain("暫定値");
      }
      await summary.click();
      const details = summary.locator("..");
      await expect(details).toContainText(monthBasis);
      if (hasAge) await expect(details).toContainText(ageBasis);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        path,
      ).toBe(true);
      await summary.click();
      expect(await main.innerText()).not.toContain(monthBasis);
    }
  });
}
