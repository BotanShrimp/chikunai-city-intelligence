import type { Page } from "@playwright/test";
import {
  MOCK_HEALTH,
  MOCK_RELEASE,
  MOCK_CATALOG,
  MOCK_INDICATORS,
  MOCK_CITY_ANNUAL,
  MOCK_WARD_MONTHLY,
  MOCK_AGE_WARD,
  MOCK_FIN_ORDINARY,
  MOCK_FIN_GENERAL,
  MOCK_FIN_DEBT,
} from "../data/fixtures/browser";
export async function installApiMocks(page: Page) {
  const routes: Array<[string, unknown]> = [
    ["**/api/v1/health", MOCK_HEALTH],
    ["**/api/v1/releases/current", MOCK_RELEASE],
    ["**/api/v1/catalog*", MOCK_CATALOG],
    ["**/api/v1/indicators*", MOCK_INDICATORS],
    ["**/data/v1/*/population/population_city_annual.json", MOCK_CITY_ANNUAL],
    ["**/data/v1/*/population/population_ward_monthly.json", MOCK_WARD_MONTHLY],
    ["**/data/v1/*/population/population_age_ward.json", MOCK_AGE_WARD],
    ["**/data/v1/*/finance/finance_ordinary_account.json", MOCK_FIN_ORDINARY],
    ["**/data/v1/*/finance/finance_general_account.json", MOCK_FIN_GENERAL],
    ["**/data/v1/*/finance/finance_municipal_debt.json", MOCK_FIN_DEBT],
  ];
  for (const [pattern, payload] of routes) {
    await page.route(pattern, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(payload),
      }),
    );
  }
}
