import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { z } from "zod";
import { ApiError, origin, readApi } from "../../src/afc-web-next/lib/http.ts";
import { homeSchema } from "../../src/afc-web-next/lib/contracts.ts";

const schema = z.object({ value: z.string() });
test("runtime origins reject credentials, paths, non-local HTTP and missing production configuration", t => {
  const previous = process.env.NODE_ENV;
  t.after(() => { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; });
  process.env.NODE_ENV = "production";
  for (const value of [undefined, "http://example.com", "https://user:pass@example.com", "https://example.com/api",
    "https://example.com?url=x", "https://example.com#fragment", "file:///tmp/api"]) {
    assert.throws(() => origin(value, "API_BASE_URL", "http://localhost:5181"));
  }
  assert.equal(origin("https://example.com/", "API_BASE_URL", ""), "https://example.com");
  assert.equal(origin("http://127.0.0.1:5181", "API_BASE_URL", ""), "http://127.0.0.1:5181");
});
test("transient public reads retry once and never fabricate successful data", async t => {
  for (const status of [408, 502, 503, 504]) {
    let calls = 0;
    let trace: string | null = null;
    t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, init?: RequestInit) => {
      const current = new Headers(init?.headers).get("traceparent");
      assert.match(current ?? "", /^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/);
      if (trace) assert.equal(current, trace); else trace = current;
      assert.equal(new Headers(init?.headers).get("authorization"), null);
      return ++calls === 1 ? new Response("", { status }) : Response.json({ value: "actual" });
    });
    assert.deepEqual(await readApi("https://example.com", "/api/home", schema, { delay: 0 }), { value: "actual" });
    assert.equal(calls, 2);
    t.mock.restoreAll();
  }
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("", { status: 503 }); });
  await assert.rejects(readApi("https://example.com", "/", schema, { delay: 0 }), ApiError);
  assert.equal(calls, 2);
});
test("404, invalid JSON and incompatible API contracts are not retried", async t => {
  for (const response of [new Response("", { status: 404 }), new Response("{"), Response.json({ value: 42 })]) {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => { calls++; return response; });
    await assert.rejects(readApi("https://example.com", "/", schema, { delay: 0 }));
    assert.equal(calls, 1);
    t.mock.restoreAll();
  }
});
test("empty real results differ from incompatible data or invented fixture enum values", () => {
  assert.deepEqual(homeSchema.parse({ featuredFixture: null, competitions: [], isLineupNotificationEnabled: false, data: null }).competitions, []);
  assert.equal(homeSchema.safeParse({ competitions: "invalid" }).success, false);
  const fixture = {
    id: "fixture", competition: { id: "PL", name: "Premier League", shortName: "PL", isEliminated: false, format: "league" },
    homeTeam: "Arsenal", awayTeam: "Opponent", kickoffUtc: "2026-10-31T20:00:00+00:00",
    status: 0, homeScore: null, awayScore: null, round: null, venue: null, minute: null,
  };
  const home = { featuredFixture: fixture, competitions: [], isLineupNotificationEnabled: false, data: null };
  assert.equal(homeSchema.safeParse(home).success, true);
  assert.equal(homeSchema.safeParse({ ...home, featuredFixture: { ...fixture, status: "Scheduled" } }).success, false);
});
test("timeouts bound slow upstream requests and still use at most two attempts", async t => {
  let calls = 0;
  const server = createServer(() => { calls++; });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await assert.rejects(readApi(`http://127.0.0.1:${address.port}`, "/", schema, { timeout: 100, delay: 0 }),
    { name: "TimeoutError" });
  assert.equal(calls, 2);
});
test("cancellation prevents reads and interrupts retry backoff", async t => {
  const cancelled = new AbortController();
  cancelled.abort();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("", { status: 503 }); });
  await assert.rejects(readApi("https://example.com", "/", schema, { signal: cancelled.signal }), { name: "AbortError" });
  assert.equal(calls, 0);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20);
  t.after(() => clearTimeout(timer));
  await assert.rejects(readApi("https://example.com", "/", schema, { signal: controller.signal, delay: 10000 }), { name: "AbortError" });
  assert.equal(calls, 1);
});
