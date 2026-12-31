import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
export default defineConfig({
  output: "server",
  integrations: [react()],
  build: { inlineStylesheets: "always" },
  adapter: cloudflare({ imageService: "passthrough" }),
  vite: { plugins: [tailwindcss()], build: { assetsInlineLimit: 0 } },
});
