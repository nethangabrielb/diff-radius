import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@diff-radius/core": path.resolve(import.meta.dirname, "packages/core/src/index.ts"),
    },
    conditions: ["@diff-radius/source"],
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "packages/*/src/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "fixtures/**"],
  },
});
