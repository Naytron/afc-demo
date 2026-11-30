import assert from "node:assert/strict";

const [site, api, commit] = process.argv.slice(2);
assert.ok(site && api && commit, "Usage: node scripts/smoke-next.mjs <site-origin> <api-origin> <expected-commit>");
async function get(base, path) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, `${path} failed with HTTP ${response.status}`);
  return response;
}
assert.equal((await (await get(site, "/health")).json()).status, "ok");
assert.equal((await (await get(api, "/health")).json()).status, "ok");
const home = await (await get(api, "/api/home")).json();
assert.ok(Array.isArray(home.competitions) && home.competitions.length > 0, "API returned no competitions");
const html = await (await get(site, "/")).text();
assert.ok(html.includes("The Trophy Cabinet") && !html.includes('role="alert"'), "Public SSR content is unavailable");
for (const item of home.competitions) {
  assert.ok(html.includes(`href="/competitions/${encodeURIComponent(item.competition.id)}"`), "SSR competition link missing");
}
assert.equal((await (await get(site, "/release-version.json")).json()).commit, commit, "Wrong frontend revision");
assert.equal((await fetch(new URL("/competitions/unknown", site))).status, 404, "Missing resources must return HTTP 404");
console.log("Next.js SSR, API, revision and route smoke passed.");
