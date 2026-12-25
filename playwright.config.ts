import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3011",
    trace: "off",
    headless: true,
  },
  webServer: {
    command: "PORT=3011 ORDER_STEP_INTERVAL_MS=5000 node apps/server/dist/index.js",
    url: "http://127.0.0.1:3011/health",
    reuseExistingServer: false,
    timeout: 20_000,
  },
});
