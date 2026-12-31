import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["*.test.ts", "../../apps/municipality/src/analysis/lib/*.test.ts"],
    environment: "node",
  },
});
