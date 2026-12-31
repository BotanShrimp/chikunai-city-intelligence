import { defineConfig } from "@playwright/test";
import config from "./playwright.release.mjs";

export default defineConfig({
  ...config,
  webServer: ["portal", "municipality"].map((app, i) => ({
    ...config.webServer,
    command:
      "cd apps/" +
      app +
      ' && ../../node_modules/.bin/wrangler dev --local --config dist/server/candidate-local.json --persist-to "$PWD/.wrangler/municipal-v2" --var LOCAL_PREVIEW:1 --port ' +
      (4391 + i),
    port: 4391 + i,
  })),
});
