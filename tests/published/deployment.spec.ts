import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";

test("published artifact stays environment-neutral and uses separate deployment configuration", async ({ page }) => {
  expect(existsSync("artifacts/published-test/wwwroot/deployment-config.json")).toBe(false);
  expect(existsSync("artifacts/published-test/wwwroot/appsettings.Production.json")).toBe(false);
  await page.route("**/deployment-config.json", route => route.fulfill({
    json: { ApiBaseUrl: "https://api.example.test/" }
  }));
  await page.route("https://api.example.test/**", async route => {
    const response = await route.fetch({ url: route.request().url().replace("https://api.example.test/", "http://localhost:5181/") });
    await route.fulfill({ response });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Arsenal this season." })).toBeVisible();
});

for (const [name, body] of [
  ["missing", null],
  ["malformed", "not-json"],
  ["insecure", JSON.stringify({ ApiBaseUrl: "http://api.example.test/" })],
  ["empty", "{}"]
] as const) {
  test(`published startup fails visibly with ${name} deployment configuration`, async ({ page }) => {
    let apiCalled = false;
    await page.route("**/deployment-config.json", route => route.fulfill({
      status: body === null ? 404 : 200,
      contentType: "application/json",
      body: body ?? ""
    }));
    await page.route("**/api/**", route => {
      apiCalled = true;
      return route.abort();
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "We couldn't start the dashboard." })).toBeVisible();
    expect(apiCalled).toBe(false);
  });
}
