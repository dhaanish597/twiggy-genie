import {defineConfig} from "@playwright/test";
const baseURL=process.env.RELEASE_URL;
if (!baseURL?.startsWith("https://")) throw new Error("Set RELEASE_URL to the authorised HTTPS deployment.");
export default defineConfig({
  testDir:"./tests/e2e", timeout:120000, workers:1, expect:{timeout:15000},
  use:{baseURL, trace:"off", headless:true}, outputDir:"test-results/release"
});
