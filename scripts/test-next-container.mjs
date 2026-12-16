import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const image = process.env.NEXT_TEST_IMAGE ?? "afc-next-candidate:local";
const apiImage = process.env.NEXT_TEST_API_IMAGE ?? "afc-next-api-test:local";
const commit = process.env.NEXT_TEST_REVISION ?? "local";
const limits = ["--cpus", "0.25", "--memory", "512m", "--memory-swap", "512m"];
function docker(...args) {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
async function wait(site, expected = 200) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const response = await fetch(`${site}/health`, { signal: AbortSignal.timeout(1000) });
      if (response.status === expected) return;
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof DOMException)) throw error;
    }
    await delay(500);
  }
  throw new Error(`Container did not become ready at ${site} (expected ${expected})`);
}

let api, web;
try {
  assert.equal(docker("image", "inspect", "--format", "{{.Architecture}}", image), "amd64");
  assert.equal(docker("image", "inspect", "--format", "{{.Config.User}}", image), "node");
  api = docker("run", "--detach", "--rm", "--platform", "linux/amd64", ...limits,
    "--publish", "127.0.0.1::8080", "--publish", "127.0.0.1::5181",
    "--env", "ASPNETCORE_URLS=http://0.0.0.0:5181", apiImage);
  const port = containerPort => docker("inspect", "--format",
    `{{(index (index .NetworkSettings.Ports "${containerPort}/tcp") 0).HostPort}}`, api);
  const site = `http://localhost:${port(8080)}`;
  const apiUrl = `http://localhost:${port(5181)}`;
  await wait(apiUrl);
  const start = (base, origin = site) => docker("run", "--detach", "--rm", "--platform", "linux/amd64", ...limits,
    "--network", `container:${api}`, "--env", `API_BASE_URL=${base}`, "--env", `SITE_ORIGIN=${origin}`,
    "--env", "SOURCE_REVISION=runtime-spoof-must-not-change-build", image);
  web = start("http://127.0.0.1:5181");
  await wait(site);
  assert.equal(docker("inspect", "--format", "{{.Image}}", web), docker("image", "inspect", "--format", "{{.Id}}", image));
  const smoke = spawnSync(process.execPath, ["scripts/smoke-next.mjs", site, apiUrl, commit], { stdio: "inherit" });
  assert.equal(smoke.status, 0, "Container smoke failed");
  const browser = spawnSync("npm", ["run", "test:next:deployed"], {
    stdio: "inherit", env: { ...process.env, BASE_URL: site, API_URL: apiUrl, EXPECTED_COMMIT: commit },
  });
  assert.equal(browser.status, 0, "Production-container browser acceptance failed");
  const html = await (await fetch(site)).text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(match => match[1]))];
  assert.ok(assets.length > 0, "No production assets found");
  for (const asset of [...assets, "/icon.svg", "/images/arsenal.png"]) {
    assert.equal((await fetch(new URL(asset, site))).status, 200, `Missing container asset: ${asset}`);
  }
  await Promise.all(Array.from({ length: 6 }, async () => {
    const response = await fetch(site, { signal: AbortSignal.timeout(15000) });
    assert.ok(response.ok && (await response.text()).includes("The Trophy Cabinet"));
  }));
  for (const [component, id] of [["api", api], ["web", web]]) {
    const peak = Number(docker("exec", id, "cat", "/sys/fs/cgroup/memory.peak"));
    const events = docker("exec", id, "cat", "/sys/fs/cgroup/memory.events");
    console.log(`${component}: peak ${(peak / 1048576).toFixed(1)} MiB / 512 MiB`);
    assert.match(events, /^oom 0$/m);
    assert.ok(peak > 0 && peak < 0.9 * 512 * 1048576, `${component} lacks 10% memory headroom`);
  }
  docker("rm", "--force", web); web = undefined;
  web = start("http://127.0.0.1:9", "https://runtime-origin.example");
  await wait(site);
  const unavailable = await (await fetch(site)).text();
  assert.ok(unavailable.includes("football service is unavailable") && !unavailable.includes("The Trophy Cabinet"));
  assert.ok(unavailable.includes('href="https://runtime-origin.example/"'), "Public origin was baked into the image");
  assert.equal((await (await fetch(`${site}/release-version.json`)).json()).commit, commit);
  docker("rm", "--force", web); web = undefined;
  web = start("http://127.0.0.1:5181", "invalid-origin");
  await wait(site, 503);
  console.log("Linux AMD64, non-root, production assets, immutable revision, runtime configuration and outage readiness passed.");
} finally {
  if (web) docker("rm", "--force", web);
  if (api) docker("rm", "--force", api);
}
