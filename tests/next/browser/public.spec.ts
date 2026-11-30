import { expect, test } from "@playwright/test";

const indexingEnabled = process.env.INDEXING_ENABLED === "true" && process.env.APP_ENVIRONMENT === "prod";

async function control(request: import("@playwright/test").APIRequestContext, state: object) {
  await request.post("http://localhost:5185/control", { data: state });
}
test.beforeEach(async ({ request }) => { await control(request, {}); });
test("public football content is visible without JavaScript and has honest metadata", async ({ browser, request }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Arsenal this season." })).toBeVisible();
  await expect(page.locator(".trophy")).toHaveCount(4);
  await expect(page.locator(".data-notice")).toContainText("not real results");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "http://localhost:5183/");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Arsenal this season");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  expect(await (await request.get("/robots.txt")).text()).toContain(indexingEnabled ? "Allow: /" : "Disallow: /");
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/fixtures/");
  await context.close();
});
test("unavailable account and authentication pages remain non-indexable after production opt-in", async ({ page }) => {
  for (const path of ["/account", "/authentication/login"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  }
});
test("provider football pages render indexing policy without JavaScript", async ({ browser, request }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const path of ["/api/home", "/api/competitions/PL", "/api/fixtures/arsenal-city"]) {
      const body = await (await request.get(`http://localhost:5181${path}`)).json();
      body.data = { ...body.data, isDemo: false, sourceLabel: "Controlled test provider fixture" };
      await control(request, { path, status: 200, body: JSON.stringify(body) });
      await page.goto(path === "/api/home" ? "/" : path.replace("/api", ""));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content",
        indexingEnabled ? "index, follow" : "noindex, nofollow");
    }
  } finally {
    await context.close();
  }
});
test("competition and match details remain usable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const [path, heading] of [["/competitions/PL", "Premier League"], ["/competitions/FAC", "FA Cup"],
    ["/fixtures/arsenal-city", "Match centre"]]) {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(".data-notice")).toContainText("not real results");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `http://localhost:5183${path}`);
  }
  await context.close();
});
for (const [id, name] of [["PL", "Premier League"], ["CL", "UEFA Champions League"], ["FAC", "FA Cup"], ["EFL", "Carabao Cup"]]) {
  test(`direct route and refresh: ${name}`, async ({ page }) => {
    await page.goto(`/competitions/${id}`);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await page.reload();
    if (id === "PL" || id === "CL") {
      await expect(page.locator("tbody tr")).toHaveCount(id === "PL" ? 20 : 6);
      await expect(page.locator(".arsenal-row")).toContainText("Arsenal");
      await expect(page.locator("thead th").nth(2)).toHaveText("Pts");
    } else {
      await expect(page.locator("table")).toHaveCount(0);
      await expect(page.locator(".cup-progress")).toContainText("Sample result");
    }
  });
}
for (const width of [375, 768, 1280, 1920]) {
  test(`mobile parity and crests at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator(".trophy")).toHaveCount(4);
    await expect(page.locator(".trophy.eliminated")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
    if (width === 375) expect(await page.locator(".trophy").last().evaluate(e => e.getBoundingClientRect().bottom)).toBeLessThan(900);
    await page.getByRole("link", { name: "Premier League overview" }).click();
    await expect(page.locator(".team-crest img")).toHaveCount(21);
    await expect.poll(() => page.locator(".team-crest img").evaluateAll(images => images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    expect(await page.locator(".arsenal-row .points").evaluate(e => {
      const rect = e.getBoundingClientRect(); const viewport = e.closest(".table-wrap")!.getBoundingClientRect();
      return rect.left >= viewport.left && rect.right <= viewport.right;
    })).toBe(true);
    expect(await page.locator(".back-link").evaluate(e => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await page.locator(".competition-art").evaluate(e => getComputedStyle(e).transitionDuration)).toBe("0s");
  });
}
test("match details and actual missing-resource status", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Match preview" }).click();
  await expect(page.getByLabel("Match information")).toContainText("Emirates Stadium");
  await expect(page.getByLabel("Match information")).toContainText("Manchester City");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Match centre" })).toBeVisible();
  for (const path of ["/competitions/unknown", "/fixtures/unknown", "/unknown"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  await control(request, { path: "/api/fixtures/missing-slow", status: 404, delayMs: 200 });
  expect((await request.get("/fixtures/missing-slow")).status()).toBe(404);
});
test("API failures, malformed responses, retry and genuine empty data stay distinct", async ({ page, request }) => {
  for (const path of ["/api/home", "/api/competitions/PL", "/api/fixtures/arsenal-city"]) {
    await control(request, { path, status: 503 });
    await page.goto(path === "/api/home" ? "/" : path.replace("/api", ""));
    await expect(page.locator("main").getByRole("alert")).toContainText("unavailable");
    await control(request, {});
    await page.getByRole("button", { name: /^Retry/ }).click();
    await expect(page.locator(".data-notice")).toBeVisible();
  }
  await control(request, { path: "/api/home", status: 200, body: '{"competitions":"invalid"}' });
  await page.goto("/");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await control(request, { empty: true });
  await page.reload();
  await expect(page.getByRole("heading", { name: "No upcoming match" })).toBeVisible();
  await expect(page.getByText("No competition information is available yet.")).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
});
test("configuration failure and an enabled API auth flag cannot block public reads or enable fake login", async ({ page, request }) => {
  await control(request, { path: "/api/configuration", status: 503 });
  await page.goto("/");
  await expect(page.locator(".trophy")).toHaveCount(4);
  await expect(page.locator(".configuration-status:visible")).toContainText("unavailable");
  await control(request, { auth: true });
  await page.reload();
  await expect(page.locator(".trophy")).toHaveCount(4);
  await expect(page.locator(".sign-in")).toContainText("not active");
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  await page.goto("/authentication/login");
  await expect(page.getByRole("heading", { name: "Sign-in unavailable" })).toBeVisible();
});
test("transient SSR failures recover with bounded attempts", async ({ page, request }) => {
  await control(request, { path: "/api/home", failures: 1 });
  await page.goto("/");
  await expect(page.locator(".trophy")).toHaveCount(4);
  expect((await (await request.get("http://localhost:5185/control")).json()).calls).toBe(2);
});
test("visitor timezone enhancement retains the UTC kickoff", async ({ browser }) => {
  const dates = [];
  for (const [timezoneId, offset, time] of [["Europe/London", "UTC+00:00", "8:00 PM"], ["America/Denver", "UTC-06:00", "2:00 PM"]]) {
    const context = await browser.newContext({ timezoneId });
    const page = await context.newPage();
    await page.goto("/");
    const fixture = page.getByLabel("Next Arsenal fixture");
    await expect(fixture).toContainText(offset);
    await expect(fixture).toContainText(time);
    dates.push(await fixture.locator("time").getAttribute("datetime"));
    await context.close();
  }
  expect(dates[0]).toBe(dates[1]);
});
test("kickoff hydration tolerates browser and server date-format differences", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => {
    // Simulate browser ICU punctuation differing from Node's date formatter.
    const getFormat = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")!.get!;
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
      configurable: true,
      get() {
        const format = getFormat.call(this);
        return (value?: Date | number) => format(value).replace(", ", " at ");
      },
    });
  });
  await page.goto("/");
  await expect(page.getByLabel("Next Arsenal fixture")).toContainText("your local time");
  expect(errors).toEqual([]);
});
test("keyboard skip and Back preserve the home list context", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/");
  const card = page.getByRole("link", { name: "Carabao Cup overview" });
  await card.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  await card.click();
  await expect(page.getByRole("heading", { name: "Carabao Cup", exact: true })).toBeVisible();
  await page.goBack();
  await expect(card).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(y, 0);
  await page.getByRole("link", { name: "Skip to content" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});
test("slow configuration cannot hold public SSR content or process readiness hostage", async ({ page, request }) => {
  await control(request, { path: "/api/configuration", delayMs: 15000 });
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator(".trophy")).toHaveCount(4);
  await expect(page.locator(".configuration-status:visible")).toContainText("Loading public configuration");
  expect((await request.get("/health")).status()).toBe(200);
});
