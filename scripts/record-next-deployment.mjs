import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { verifyNextRelease } from "./delivery.mjs";

const { version } = JSON.parse(readFileSync(new URL("../src/afc-web-next/package.json", import.meta.url), "utf8"));

export async function checkVersionTag(repository, sha, request) {
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  assert.match(sha, /^[a-f0-9]{40}$/);
  const path = `repos/${repository}/git/ref/tags/v${version}`;
  const ref = await request(path);
  if (ref) assert.equal(ref.object?.sha, sha, `v${version} already identifies another commit; bump the version, never move the tag`);
  return ref;
}

export async function recordNextDeployment(manifest, options, request) {
  verifyNextRelease(manifest, options.sha, options.registry, options.sourceRun);
  for (const value of [options.site, options.api, options.runUrl]) {
    const url = new URL(value);
    assert.ok(url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash);
  }
  const ref = await checkVersionTag(options.repository, options.sha, request);
  if (!ref) await request(`repos/${options.repository}/git/refs`, {
    ref: `refs/tags/v${version}`, sha: options.sha,
  });
  const deployment = await request(`repos/${options.repository}/deployments`, {
    ref: options.sha, auto_merge: false, required_contexts: [],
    environment: "next-dev", production_environment: false,
    description: `Verified AFC Trophy ${version}`,
    payload: { ...manifest, site: options.site, api: options.api, acceptanceRun: options.runUrl },
  });
  assert.match(String(deployment.id), /^[1-9][0-9]*$/);
  await request(`repos/${options.repository}/deployments/${deployment.id}/statuses`, {
    state: "success", environment_url: options.site, log_url: options.runUrl,
    description: `Verified ${version} and both running image digests`,
  });
}

function github(path, body) {
  const result = spawnSync("gh", ["api", path, ...(body ? ["--method", "POST", "--input", "-"] : [])],
    { encoding: "utf8", input: body ? JSON.stringify(body) : undefined });
  if (result.status !== 0) {
    if (!body && /\(HTTP 404\)/.test(result.stderr)) return null;
    throw new Error(result.stderr || result.error?.message || "GitHub deployment history request failed");
  }
  return JSON.parse(result.stdout);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "check-tag") {
    await checkVersionTag(process.env.GITHUB_REPOSITORY, args[0], github);
  } else if (command === "record") {
    await recordNextDeployment(JSON.parse(readFileSync(args[0], "utf8")), {
      repository: process.env.GITHUB_REPOSITORY, sha: process.env.SOURCE_SHA,
      registry: process.env.ACR_LOGIN_SERVER, sourceRun: process.env.SOURCE_RUN,
      site: args[1], api: args[2],
      runUrl: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
    }, github);
  } else {
    throw new Error("Usage: record-next-deployment.mjs <check-tag sha|record manifest site api>");
  }
}
