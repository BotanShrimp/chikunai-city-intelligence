import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/compat",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 30000,
  use: { baseURL: "http://127.0.0.1:4392" },
  webServer: {
    command:
      'cd apps/municipality && ../../node_modules/.bin/wrangler dev --local --config dist/server/wrangler.json --persist-to "$PWD/.wrangler/compat" --port 4392 --var LOCAL_PREVIEW:1',
    port: 4392,
    reuseExistingServer: false,
    timeout: 60000,
  },
});
