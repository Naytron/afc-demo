import { defineConfig } from "@playwright/test";

const production = process.env.NEXT_TEST_PRODUCTION === "1";
export default defineConfig({
  testDir: "./tests/next/browser",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  use: { baseURL: "http://localhost:5183", trace: "retain-on-failure" },
  webServer: [
    { command: "dotnet run --project src/afc-api", url: "http://localhost:5181/health", reuseExistingServer: !process.env.CI },
    { command: "node tests/next/upstream.mjs", url: "http://localhost:5185/control", reuseExistingServer: false },
    {
      command: production ? "npm run start:next" : "npm run dev:next",
      url: "http://localhost:5183/health", reuseExistingServer: false,
      env: { PORT: "5183", HOSTNAME: "0.0.0.0", API_BASE_URL: "http://localhost:5185", SITE_ORIGIN: "http://localhost:5183", NEXT_TELEMETRY_DISABLED: "1" },
    },
  ],
});
