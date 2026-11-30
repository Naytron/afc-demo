import { defineConfig } from "@playwright/test";

if (!process.env.BASE_URL || !process.env.API_URL || !process.env.EXPECTED_COMMIT) {
  throw new Error("BASE_URL, API_URL and EXPECTED_COMMIT are required for deployed Next.js acceptance.");
}
export default defineConfig({
  testDir: "./tests/next",
  testMatch: "deployed.spec.ts",
  outputDir: "test-results/next-deployed",
  workers: 1,
  timeout: 30_000,
  use: { baseURL: process.env.BASE_URL, trace: "retain-on-failure", screenshot: "only-on-failure" },
});
