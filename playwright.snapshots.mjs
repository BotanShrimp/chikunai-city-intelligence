import { defineConfig } from "@playwright/test";
import config from "./playwright.release.mjs";
export default defineConfig({
  ...config,
  testDir: "tests/snapshots",
  webServer: {
    ...config.webServer,
    command: "npm run preview -w @chikunai/municipality",
  },
});
