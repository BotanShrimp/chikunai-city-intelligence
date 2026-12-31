import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
export default defineConfig({
  output: "server",
  build: { inlineStylesheets: "always" },
  adapter: cloudflare({ imageService: "passthrough" }),
  vite: { build: { assetsInlineLimit: 0 } },
});
