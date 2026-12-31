import { expect, test } from "@playwright/test";
import historyFixture from "../../data/fixtures/release-history.json" with { type: "json" };
import { MOCK_RELEASE } from "../../data/fixtures/browser";
import { installApiMocks } from "../installApiMocks";

test("Worker serves dynamic guides and retires the old skill", async ({ request }) => {
  const llmsRes = await request.get("/yokohama/llms.txt");
  expect(llmsRes.status()).toBe(200);
  expect(llmsRes.headers()["content-type"]).toContain("text/plain");
  expect(await llmsRes.text()).toContain("横浜市");

  const aiRes = await request.get("/yokohama/ai");
  expect(aiRes.status()).toBe(200);
  expect(await aiRes.text()).toContain("公開版: 未公開");

  const skillRes = await request.get("/yokohama/skills/yokohama-ci-data/SKILL.md");
  expect(skillRes.status()).toBe(404);
});

test("Smoke test across all 8 routes, deep-links, sorting, and AI guide", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });

  await installApiMocks(page);

  // 1. Overview & auto-computed descriptive statistics highlights
  await page.goto("/yokohama");
  await expect(page.getByRole("heading", { name: "データで見る、横浜。" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "数字で読む、横浜の変化" })).toBeVisible();

  const explorer = page.getByRole("region", { name: "地域別の人口と世帯" });
  await explorer.getByRole("combobox", { name: "地域を選択" }).selectOption("141097");
  await explorer.getByRole("button", { name: "世帯数", exact: true }).click();
  await expect(explorer.getByText("港北区の世帯数", { exact: true })).toBeVisible();
  await expect(explorer.getByText(/1,000世帯増えました/)).toBeVisible();
  await expect(page).toHaveURL(/\/yokohama\/\?ward=141097&metric=households$/);
  await page.reload();
  await expect(explorer.getByRole("combobox")).toHaveValue("141097");
  await expect(explorer.getByRole("button", { name: "世帯数", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // 2. Population deep-link (?ward=141097) & dynamic unknown-age text
  await page.goto("/yokohama/population/?ward=141097");
  const wardSelect = page.locator("#pop-ward-select").first();
  await expect(wardSelect).toHaveValue("141097");
  await page.getByRole("button", { name: "市全体の長期推移・人口ピラミッド" }).click();
  await expect(page.getByText("年齢不詳（横浜市計 99,000人）")).toBeVisible();

  // 3. 18-ward comparison deep-link (?metric=aging_rate) & sortable table
  await page.goto("/yokohama/regions/compare/?metric=aging_rate");
  await expect(page.getByRole("button", { name: "高齢化率", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const popHeaderBtn = page.getByRole("button", { name: /推計人口（人）/ });
  await popHeaderBtn.click();
  await expect(page.locator("th", { hasText: "推計人口（人）" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(page.getByRole("status").filter({ hasText: "並べ替えました" })).toHaveCount(1);

  // 4. Finance deep-link (?account=ordinary&year=2025&axis=nature)
  await page.goto("/yokohama/finance/?account=ordinary&year=2025&axis=nature");
  await expect(page).toHaveURL(/\/yokohama\/finance\/\?account=ordinary&year=2025&axis=nature$/);
  await expect(page.getByRole("button", { name: "性質別", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("heading", { name: "普通会計 歳入・歳出決算額の推移（FY1998〜FY2025）" }),
  ).toBeVisible();

  // 5. Methodology & AI analysis guide
  await page.goto("/yokohama/data/");
  await page.getByRole("button", { name: "AI・開発者向け" }).click();
  await expect(page.getByRole("heading", { name: /自分の AI で分析する/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "/llms.txt を開く" })).toHaveAttribute(
    "href",
    "/yokohama/llms.txt",
  );
  await expect(page.getByRole("link", { name: "SKILL.md をダウンロード" })).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("地域一覧・複数区比較・テーマ・検索・サイト紹介", async ({ page }) => {
  await installApiMocks(page);
  await page.goto("/yokohama/regions/");
  await page.locator(".places a").filter({ hasText: "港北区" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("港北区");
  await page.getByRole("link", { name: /他の区と比較/ }).click();
  await page.locator(".ward-choices button").filter({ hasText: "西区" }).click();
  await expect(page.locator(".places a")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".places a")).toHaveCount(2);
  await page.goto("/yokohama/themes/");
  await page.locator(".gateway a").filter({ hasText: "財政" }).click();
  await expect(page.locator(".finance-stats")).toContainText("普通会計");
  await page.locator("#ord-year-select").selectOption("1998");
  await expect(page.locator(".finance-stats")).toContainText("14,800 億円");
  await page.getByRole("button", { name: "一般会計", exact: true }).click();
  await expect(page.locator(".finance-stats")).toContainText("一般会計");
  await page.goto("/yokohama/data/");
  await page.getByRole("searchbox").fill("該当なし");
  await expect(page.getByText(/該当する項目がありません/)).toBeVisible();
  await page.getByRole("searchbox").clear();
  await page.getByRole("button", { name: "指標辞書" }).click();
  await expect(page).toHaveURL(/tab=dictionary/);
  await page.reload();
  await expect(page.locator("main article").first()).toBeVisible();
  await page.locator('footer a[href="/yokohama/about/"]').click();
  await expect(page.locator("main h1")).toContainText("このサイトについて");
});

test("ホームは統計を1回ずつ取得し、障害時は失敗した要求だけ再試行する", async ({ page }) => {
  await installApiMocks(page);
  const counts = new Map<string, number>();
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/yokohama/data/v1/") || path.startsWith("/yokohama/api/v1/")) {
      counts.set(path, (counts.get(path) ?? 0) + 1);
    }
  });
  await page.goto("/yokohama/about/");
  await expect(page.locator("main h1")).toBeVisible();
  await page.goto("/yokohama/themes/");
  await expect(page.locator("main h1")).toBeVisible();
  expect(counts.size).toBe(0);
  await page.route(
    "**/finance_municipal_debt.json",
    (route) => route.fulfill({ status: 503, body: "unavailable" }),
    { times: 1 },
  );
  await page.goto("/yokohama");
  const notice = page.getByRole("alert");
  await expect(notice).toContainText("統計データを取得できませんでした");
  await expect(notice).not.toContainText("npm");
  await expect(page.locator(".home-stats")).toBeVisible();
  expect(counts.size).toBe(7);
  for (const count of counts.values()) expect(count).toBe(1);
  await notice.getByRole("button", { name: "再読み込み" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".home-stats")).toBeVisible();
  for (const [path, count] of counts) expect(count).toBe(path.endsWith("debt.json") ? 2 : 1);
});

test("会計・年度・軸を切り替えても各グラフに対応する表がある", async ({ page }) => {
  await installApiMocks(page);
  await page.goto("/yokohama/finance/?account=ordinary&year=2025&axis=nature");
  const panels = page.locator("figure");
  await expect(panels).toHaveCount(5);
  await expect(panels.locator("details summary")).toHaveCount(5);
  await panels.nth(1).locator("summary").click();
  await expect(panels.nth(1).locator("caption")).toContainText("性質別（FY2025）");
  await page.locator("#ord-year-select").selectOption("1998");
  await expect(panels.nth(1).locator("caption")).toContainText("FY1998");
  await page.getByRole("button", { name: "一般会計", exact: true }).click();
  await expect(panels).toHaveCount(4);
  await expect(panels.locator("details summary")).toHaveCount(4);
  await panels.last().locator("summary").click();
  await expect(panels.last().getByRole("columnheader", { name: "照合差" })).toBeVisible();
});

test("更新情報は履歴のない旧版と分野別の更新履歴を表示する", async ({ page }) => {
  await installApiMocks(page);
  await page.goto("/yokohama/data/?tab=release");
  await expect(page.getByText("記録された変更履歴はまだありません。")).toBeVisible();
  await page.route("**/api/v1/releases/current", (route) =>
    route.fulfill({
      json: { ...MOCK_RELEASE, manifest: { ...MOCK_RELEASE.manifest, history: historyFixture } },
    }),
  );
  await page.reload();
  await page.locator("summary").filter({ hasText: "1 件の変更" }).click();
  await expect(page.getByText("原資料の変更 1 件 · 行数の増減 +19 行")).toBeVisible();
});

test("地域の旧URL・パンくず・選択変更と戻る操作でSEO情報を維持する", async ({ page }) => {
  await installApiMocks(page);
  await page.goto("/yokohama/regions/?ward=141097&metric=households");
  await expect(page).toHaveURL(/\/yokohama\/regions\/kohoku\/\?metric=households$/);
  await expect(page).toHaveTitle(/横浜市港北区/);
  await expect(page.getByRole("navigation", { name: "パンくず" })).toContainText("港北区");
  await page.getByRole("combobox", { name: "地域を選択" }).selectOption("141038");
  await expect(page).toHaveURL(/\/yokohama\/regions\/nishi\/\?metric=households$/);
  await expect(page).toHaveTitle(/横浜市西区/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://kanagawa.chikunai.jp/yokohama/regions/nishi/",
  );
  await page.goBack();
  await expect(page).toHaveTitle(/横浜市港北区/);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    "content",
    /\/regions\/kohoku\/$/,
  );
});
