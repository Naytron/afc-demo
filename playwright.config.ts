import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: process.env.BASE_URL ? 90_000 : 30_000,
  expect: { timeout: process.env.BASE_URL ? 20_000 : 5_000 },
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:5182",
    trace: "retain-on-failure"
  },
  webServer: process.env.BASE_URL ? undefined : [
    {
      command: "dotnet run --project src/afc-api",
      url: "http://localhost:5181/health",
      reuseExistingServer: !process.env.CI
    },
    {
      command: "dotnet run --project src/afc-web-host",
      url: "http://localhost:5182",
      reuseExistingServer: !process.env.CI
    }
  ]
});
