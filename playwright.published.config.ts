import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/published",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL: "http://localhost:5184", trace: "retain-on-failure" },
  webServer: [
    {
      command: "dotnet run --project src/afc-api",
      url: "http://localhost:5181/health",
      reuseExistingServer: !process.env.CI
    },
    {
      command: "node tests/scripts/published-server.mjs",
      url: "http://localhost:5184",
      reuseExistingServer: false
    }
  ]
});
