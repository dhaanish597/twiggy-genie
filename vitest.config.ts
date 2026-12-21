import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@twiggy/shared": path.resolve(__dirname, "packages/shared/src/index.ts"),
      "@twiggy/policies": path.resolve(__dirname, "packages/policies/src/index.ts"),
      "@twiggy/database": path.resolve(__dirname, "packages/database/src/index.ts"),
      "@twiggy/commerce": path.resolve(__dirname, "packages/commerce/src/index.ts"),
      "@twiggy/mcp": path.resolve(__dirname, "packages/mcp/src/index.ts"),
      "@twiggy/agent": path.resolve(__dirname, "packages/agent/src/index.ts"),
    },
  },
  test: {
    globals: false,
    environment: "node",
    testTimeout: 20_000,
    hookTimeout: 20_000,
    fileParallelism: false,
  },
});
