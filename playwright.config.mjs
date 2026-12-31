import { defineConfig } from "@playwright/test";
import full from "./playwright.full.mjs";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 15000,
  webServer: [
    { command: "npm run preview:portal", port: 4391, timeout: 60000, reuseExistingServer: false },
    full.webServer,
  ],
});
