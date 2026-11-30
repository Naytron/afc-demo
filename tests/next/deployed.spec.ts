import { expect, test } from "@playwright/test";
import { homeSchema } from "../../src/afc-web-next/lib/contracts";
import app from "../../src/afc-web-next/package.json";

test("the accepted server build identifies its exact source and product version", async ({ request }) => {
  const response = await request.get("/release-version.json");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ commit: process.env.EXPECTED_COMMIT, version: app.version });
});
test("football content is server rendered without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    expect((await page.goto(process.env.BASE_URL!))?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Arsenal this season." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "The Trophy Cabinet" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  } finally {
    await context.close();
  }
});
test("provider-supplied competition and fixture routes work without browser errors", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  const response = await request.get(`${process.env.API_URL}/api/home`);
  expect(response.ok()).toBe(true);
  const home = homeSchema.parse(await response.json());
  expect(home.competitions.length).toBeGreaterThan(0);
  for (const snapshot of home.competitions) {
    const result = await page.goto(`/competitions/${encodeURIComponent(snapshot.competition.id)}`);
    expect(result?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: snapshot.competition.name, exact: true })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  }
  if (home.featuredFixture) {
    expect((await page.goto(`/fixtures/${encodeURIComponent(home.featuredFixture.id)}`))?.status()).toBe(200);
    await expect(page.getByLabel("Match information")).toContainText(home.featuredFixture.homeTeam);
    await expect(page.getByLabel("Match information")).toContainText("your local time");
  }
  expect(errors).toEqual([]);
});
test("missing resources stay 404 and unavailable identity never becomes fake login", async ({ page, request }) => {
  expect((await request.get("/competitions/unknown")).status()).toBe(404);
  await page.goto("/authentication/login");
  await expect(page.getByRole("heading", { name: "Sign-in unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
});
