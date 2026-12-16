import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const [site, api, commit] = process.argv.slice(2);
assert.ok(site && api && commit, "Usage: node scripts/smoke-next.mjs <site-origin> <api-origin> <expected-commit>");
async function get(base, path, status = 200) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, status, `${path} failed with HTTP ${response.status}`);
  return response;
}
async function waitForProcess(base) {
  // The first dev request can have to start a replica. Never retry a degraded process as healthy.
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(new URL("/health", base), { signal: AbortSignal.timeout(30000) });
    } catch (error) {
      if (attempt >= 4 || !(error instanceof TypeError || error.name === "TimeoutError")) throw error;
    }
    if (response) {
      if (attempt >= 4 || ![408, 502, 503, 504].includes(response.status)) {
        assert.equal(response.status, 200);
        assert.equal((await response.json()).status, "ok");
        return;
      }
      await response.body?.cancel();
    }
    await delay(5000);
  }
}
await Promise.all([waitForProcess(site), waitForProcess(api)]);
const configuration = await (await get(api, "/api/configuration")).json();
assert.ok(configuration.displayName && typeof configuration.authentication?.enabled === "boolean",
  "Public API configuration is unavailable");
const home = await (await get(api, "/api/home")).json();
assert.ok(Array.isArray(home.competitions) && home.competitions.length > 0, "API returned no competitions");
const html = await (await get(site, "/")).text();
assert.ok(html.includes("The Trophy Cabinet") && !html.includes('role="alert"'), "Public SSR content is unavailable");
for (const item of home.competitions) {
  assert.ok(html.includes(`href="/competitions/${encodeURIComponent(item.competition.id)}"`), "SSR competition link missing");
}
const revision = await (await get(site, "/release-version.json")).json();
assert.equal(revision.commit, commit, "Wrong frontend revision");
assert.equal(revision.version, JSON.parse(readFileSync(new URL("../src/afc-web-next/package.json", import.meta.url))).version,
  "Wrong frontend version");
await get(site, "/competitions/unknown", 404);
console.log("Next.js SSR, API, revision and route smoke passed.");
