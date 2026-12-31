import { defineConfig } from "@playwright/test";
import config from "./playwright.full.mjs";
export default defineConfig({
  ...config,
  testDir: "tests/release",
  webServer: { ...config.webServer, command: "npm run preview:municipality" },
});
