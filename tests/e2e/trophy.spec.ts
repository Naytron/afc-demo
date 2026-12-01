import { expect, test } from "@playwright/test";

test("local club crests load in match cards and all sample league rows", async ({ page }) => {
  for (const [path, expected] of [["/", 2], ["/fixtures/arsenal-city", 2], ["/competitions/PL", 21]] as const) {
    await page.goto(path);
    const images = page.locator(".team-crest img");
    await expect(images).toHaveCount(expected);
    await expect.poll(() => images.evaluateAll(elements =>
      elements.every(element => {
        const image = element as HTMLImageElement;
        return image.complete && image.naturalWidth > 0;
      }))).toBe(true);
    await expect(images.first()).toHaveAttribute("alt", "");
  }
});

test("season snapshot is honest, useful and navigates to a match", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Arsenal this season." })).toBeVisible();
  await expect(page.locator(".data-notice")).toContainText("Demo");
  await expect(page.locator(".data-notice")).toContainText("not real results");
  await expect(page.locator(".trophy")).toHaveCount(4);
  await expect(page.locator(".trophy.eliminated")).toHaveCount(2);
  await expect(page.locator(".trophy.eliminated").first()).not.toContainText("1st");
  await expect(page.getByLabel("Next Arsenal fixture")).toContainText("your local time");
  await expect(page.getByLabel("Next Arsenal fixture")).not.toContainText("@Offset");
  await expect(page.getByLabel("Next Arsenal fixture")).toContainText(/UTC[+-]\d{2}:\d{2}/);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);
  await expect(page.locator(".sign-in")).toContainText("not active");
  await expect(page.locator(".configuration-status")).toContainText(
    process.env.BASE_URL ? "app-configuration-dev-ready" : "local-configuration"
  );
  await page.getByRole("link", { name: "Match preview" }).click();
  await expect(page.getByRole("heading", { name: "Match centre" })).toBeVisible();
  await expect(page.getByLabel("Match information")).toContainText("Emirates Stadium");
  await expect(page.locator(".data-notice")).toContainText("Demo");
});

for (const [id, name] of [
  ["PL", "Premier League"], ["CL", "UEFA Champions League"],
  ["FAC", "FA Cup"], ["EFL", "Carabao Cup"]
]) {
  test(`direct route and refresh: ${name}`, async ({ page }) => {
    await page.goto(`/competitions/${id}`);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    if (id === "FAC" || id === "EFL") {
      await expect(page.locator("table")).toHaveCount(0);
      await expect(page.locator(".cup-progress")).toContainText("Sample result");
    } else {
      await expect(page.locator(".arsenal-row")).toContainText("Arsenal");
      await expect(page.locator(".arsenal-row td").first()).toHaveText("2");
      await expect(page.locator("thead th").nth(2)).toHaveText("Pts");
      await expect(page.locator("tbody tr")).toHaveCount(id === "PL" ? 20 : 6);
    }
  });
}

for (const width of [375, 768, 1280, 1920]) {
  test(`responsive dark experience at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator(".trophy")).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
    if (width === 375) {
      expect(await page.locator(".trophy").last().evaluate(e => e.getBoundingClientRect().bottom)).toBeLessThan(900);
    }
    await page.getByRole("link", { name: "Premier League overview" }).click();
    await expect(page.locator(".arsenal-row")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const pointsVisible = await page.locator(".arsenal-row .points").evaluate(e => {
      const rect = e.getBoundingClientRect();
      const viewport = e.closest(".table-wrap")!.getBoundingClientRect();
      return rect.left >= viewport.left && rect.right <= viewport.right;
    });
    expect(pointsVisible).toBe(true);
    expect(await page.locator(".back-link").evaluate(e => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await page.locator(".back-link").evaluate(() =>
      getComputedStyle(document.querySelector(".competition-art")!).transitionDuration)).toBe("0s");
  });
}

test("API error can be retried; empty data is not an error", async ({ page }) => {
  await page.route("**/api/home", route => route.fulfill({ status: 503, body: "Unavailable" }));
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await page.unroute("**/api/home");
  await page.getByRole("button", { name: "Retry season" }).click();
  await expect(page.locator(".trophy")).toHaveCount(4);
  await page.route("**/api/home", async route => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({ json: { ...data, featuredFixture: null, competitions: [] } });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "No upcoming match" })).toBeVisible();
  await expect(page.getByText("No competition information is available yet.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("bootstrap configuration error is recoverable", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/configuration", route => {
    attempts++;
    return route.fulfill({ status: 503, body: "Unavailable" });
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("configuration service is unavailable", { timeout: 10000 });
  expect(attempts).toBe(3);
  await page.unroute("**/api/configuration");
  await page.getByRole("button", { name: "Retry dashboard" }).click();
  await expect(page.locator(".trophy")).toHaveCount(4);
});

test("cold-start configuration failures recover without a page reload", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/configuration", route => {
    attempts++;
    return attempts < 3 ? route.fulfill({ status: 503, body: "Starting" }) : route.continue();
  });
  await page.goto("/");
  await expect(page.locator(".trophy")).toHaveCount(4, { timeout: 10000 });
  expect(attempts).toBe(3);
  await expect(page.getByRole("button", { name: "Retry dashboard" })).toHaveCount(0);
});

test("competition and match failures offer working retry actions", async ({ page }) => {
  for (const [path, retry, heading] of [
    ["/competitions/PL", "Retry competition", "Premier League"],
    ["/fixtures/arsenal-city", "Retry match", "Match centre"]
  ]) {
    const api = `**/api${path}`;
    await page.route(api, route => route.fulfill({ status: 503, body: "Unavailable" }));
    await page.goto(path);
    await expect(page.getByRole("alert")).toContainText("unavailable");
    await page.unroute(api);
    await page.getByRole("button", { name: retry }).click();
    await expect(page.locator(".data-notice")).toContainText("Demo");
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
});

test("timezone labels follow the visitor and keep the sample kickoff fixed", async ({ browser }) => {
  const times = [];
  for (const [timezoneId, offset, time] of [
    ["Europe/London", "UTC+00:00", "8:00 PM"],
    ["America/Denver", "UTC-06:00", "2:00 PM"]
  ]) {
    const context = await browser.newContext({ timezoneId });
    const page = await context.newPage();
    await page.goto("/");
    const fixture = page.getByLabel("Next Arsenal fixture");
    await expect(fixture).toContainText(offset);
    await expect(fixture).toContainText(time);
    times.push(await fixture.locator("time").getAttribute("datetime"));
    await context.close();
  }
  expect(times[0]).toBe(times[1]);
});

test("missing resources show return paths", async ({ page }) => {
  await page.goto("/competitions/unknown");
  await expect(page.getByRole("heading", { name: "Competition not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Trophy cabinet" })).toBeVisible();
  await page.goto("/fixtures/unknown");
  await expect(page.getByRole("heading", { name: "Fixture not found" })).toBeVisible();
  await page.goto("/fixtures/arsenal-city");
  await page.reload();
  await expect(page.getByLabel("Match information")).toContainText("Manchester City");
});

test("mobile Back restores competition focus and list context", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/");
  const card = page.getByRole("link", { name: "Carabao Cup overview" });
  await card.scrollIntoViewIfNeeded();
  const scrollY = await page.evaluate(() => window.scrollY);
  await card.click();
  await expect(page.getByRole("heading", { name: "Carabao Cup", exact: true })).toBeVisible();
  await page.goBack();
  await expect(card).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(scrollY, 0);
});

test("keyboard users can skip navigation and reach competition cards", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".trophy")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Arsenal this season." })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".next-match-link")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Premier League overview" })).toBeFocused();
});
