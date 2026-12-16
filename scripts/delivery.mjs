import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const shaPattern = /^[a-f0-9]{40}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const imagePattern = /^[a-z0-9]+\.azurecr\.io\/afc-api@sha256:[a-f0-9]{64}$/;
const hash = value => createHash("sha256").update(value).digest("hex");
const readJson = path => JSON.parse(readFileSync(path, "utf8"));

export function validateRun(run, expectedSha) {
  if (run.event !== "push" || run.head_branch !== "main" ||
      run.path !== ".github/workflows/cd-dev.yml" ||
      !shaPattern.test(run.head_sha) || run.head_sha !== expectedSha ||
      run.status !== "completed" || run.conclusion !== "success") {
    throw new Error("Release must come from a successful cd-dev main push at the exact requested commit.");
  }
}

export function verifyBundle(directory, expectedSha) {
  const manifest = readJson(join(directory, "release.json"));
  if (manifest.version !== 1 || !shaPattern.test(manifest.commit) ||
      manifest.commit !== expectedSha || !imagePattern.test(manifest.image) ||
      !/^[1-9][0-9]*$/.test(manifest.runId) || !digestPattern.test(manifest.webSha256)) {
    throw new Error("Invalid release manifest or source commit.");
  }
  if (hash(readFileSync(join(directory, "web.tar.gz"))) !== manifest.webSha256) {
    throw new Error("Frontend artifact checksum mismatch.");
  }
  return manifest;
}

export function verifyNextRelease(manifest, expectedSha, registry, runId, sourceVersion) {
  const version = sourceVersion ?? readJson(new URL("../src/afc-web-next/package.json", import.meta.url)).version;
  if (!/^[a-z0-9]+\.azurecr\.io$/.test(registry) ||
      manifest.version !== 2 || manifest.frontend !== "nextjs" ||
      manifest.appVersion !== version ||
      !shaPattern.test(expectedSha) || manifest.commit !== expectedSha ||
      typeof manifest.runId !== "string" || !/^[1-9][0-9]*$/.test(manifest.runId) || manifest.runId !== runId) {
    throw new Error("Invalid Next.js release provenance.");
  }
  for (const [field, repository] of [["apiImage", "afc-api"], ["webImage", "afc-web-next"]]) {
    const prefix = `${registry}/${repository}@sha256:`;
    if (typeof manifest[field] !== "string" || !manifest[field].startsWith(prefix) ||
        !digestPattern.test(manifest[field].slice(prefix.length))) {
      throw new Error(`Invalid immutable ${field} or unexpected registry.`);
    }
  }
  return manifest;
}

export function validateNextRun(run, expectedSha, runId) {
  if (run.event !== "workflow_dispatch" || run.head_branch !== "main" ||
      run.path !== ".github/workflows/next-release.yml" ||
      !shaPattern.test(expectedSha) || !/^[1-9][0-9]*$/.test(runId) || run.head_sha !== expectedSha ||
      String(run.id) !== runId || run.status !== "completed" || run.conclusion !== "success") {
    throw new Error("Next.js release must come from the exact successful main-branch next-release run.");
  }
}

export function validateNextDevAcceptance(run, expectedSha, runId) {
  if (run.event !== "workflow_dispatch" || run.head_branch !== "main" ||
      run.path !== ".github/workflows/next-deploy.yml" ||
      !shaPattern.test(expectedSha) || !/^[1-9][0-9]*$/.test(runId) ||
      run.head_sha !== expectedSha || String(run.id) !== runId ||
      run.status !== "completed" || run.conclusion !== "success") {
    throw new Error("Production requires the exact successful main-branch Next.js dev acceptance run.");
  }
}

export function verifyNextAccepted(accepted, candidate, expectedSha, registry, sourceVersion) {
  const runId = accepted.runId;
  verifyNextRelease(accepted, expectedSha, registry, runId, sourceVersion);
  verifyNextRelease(candidate, expectedSha, registry, runId, sourceVersion);
  if (JSON.stringify(canonical(accepted)) !== JSON.stringify(canonical(candidate))) {
    throw new Error("The dev-accepted bundle does not match the published candidate.");
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function resourceType(resourceId) {
  if (typeof resourceId !== "string" || !resourceId.startsWith("/subscriptions/")) {
    throw new Error("What-if returned an invalid resource ID.");
  }
  const parts = resourceId.split("/");
  const provider = parts.findLastIndex(part => part.toLowerCase() === "providers");
  const path = parts.slice(provider + 1);
  if (provider < 0 || path.length < 3 || path.length % 2 !== 1 || path.some(part => !part)) {
    throw new Error("What-if returned an unsupported resource ID.");
  }
  return [path[0], ...path.filter((_, index) => index > 0 && index % 2 === 1)].join("/").toLowerCase();
}

function includeAvailability(resource, parameters) {
  const environment = parameters?.environment?.value;
  const legacy = parameters?.manageLegacyAvailability?.value;
  if (["Microsoft.Insights/webtests", "Microsoft.Insights/metricAlerts"].includes(resource.type) &&
      ["prod", "dev"].includes(environment) && typeof legacy === "boolean") {
    // Match only the two guards emitted by our Bicep templates, never evaluate arbitrary ARM code.
    if (resource.condition === "[parameters('manageLegacyAvailability')]") return legacy;
    if (resource.condition === "[or(equals(parameters('environment'), 'prod'), parameters('manageLegacyAvailability'))]") {
      return environment === "prod" || legacy;
    }
  }
  throw new Error("Unsupported availability condition or missing preview parameters.");
}

function declaredResources(template, parameters, counts = new Map()) {
  if (!template || !Array.isArray(template.resources)) {
    throw new Error("Infrastructure template resources cannot be enumerated.");
  }
  for (const resource of template.resources) {
    if (typeof resource.type !== "string" || !/^[a-z0-9.]+(?:\/[a-z0-9.]+)+$/i.test(resource.type) ||
        resource.copy || resource.resources) {
      throw new Error("Dynamic or nested resource declarations require manual investigation.");
    }
    if (resource.condition !== undefined && !includeAvailability(resource, parameters)) continue;
    const type = resource.type.toLowerCase();
    if (type === "microsoft.resources/deployments") {
      if (!resource.properties?.template || resource.properties.templateLink) {
        throw new Error("Linked or dynamic deployment templates require manual investigation.");
      }
      declaredResources(resource.properties.template, undefined, counts);
    } else {
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
  }
  return counts;
}

export function analyzeWhatIf(result, template, parameters = {}) {
  if (result.status !== "Succeeded" || !Array.isArray(result.changes) || result.error ||
      (result.diagnostics && Object.keys(result.diagnostics).length) ||
      (result.potentialChanges && Object.keys(result.potentialChanges).length)) {
    throw new Error("Infrastructure preview failed or was incomplete.");
  }
  const expected = declaredResources(template, parameters.parameters ?? parameters);
  const seen = new Map();
  const ids = new Set();
  for (const change of result.changes) {
    const type = resourceType(change.resourceId);
    const id = change.resourceId.toLowerCase();
    if (ids.has(id)) throw new Error("Infrastructure preview contains duplicate resource IDs.");
    ids.add(id);
    if (change.changeType === "Ignore") continue;
    if (!["Create", "Modify", "NoChange"].includes(change.changeType) || !expected.has(type)) {
      throw new Error("Destructive or unsupported infrastructure changes require manual investigation.");
    }
    seen.set(type, (seen.get(type) ?? 0) + 1);
  }
  for (const [type, count] of expected) {
    if (seen.get(type) !== count) {
      throw new Error(`Infrastructure preview does not cover every declared resource of type ${type}.`);
    }
  }
  const changes = result.changes.filter(change => change.changeType !== "NoChange" && change.changeType !== "Ignore")
    .sort((a, b) => a.resourceId.localeCompare(b.resourceId));
  return {
    changed: changes.length > 0,
    signature: hash(JSON.stringify(canonical({ template, parameters, changes }))),
    summary: changes.map(change => `${change.changeType}: ${change.resourceId}`).join("\n") || "No infrastructure changes."
  };
}

export function requireReviewers(environment) {
  if (!environment.protection_rules?.some(rule =>
    rule.type === "required_reviewers" && rule.reviewers?.length > 0)) {
    throw new Error("Required reviewers must be configured before infrastructure or production deployment.");
  }
}

export function publicConfiguration(apiUrl) {
  const url = new URL(apiUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname !== "/" || url.port) {
    throw new Error("ApiBaseUrl must be an HTTPS origin with a trailing slash and no credentials.");
  }
  if (!apiUrl.endsWith("/")) throw new Error("ApiBaseUrl must have a trailing slash.");
  return { ApiBaseUrl: apiUrl };
}

function main([command, ...args]) {
  switch (command) {
    case "create-next": {
      const [directory, commit, apiImage, webImage, runId, registry] = args;
      const { version: appVersion } = readJson(new URL("../src/afc-web-next/package.json", import.meta.url));
      const manifest = verifyNextRelease({ version: 2, frontend: "nextjs", appVersion, commit, apiImage, webImage, runId },
        commit, registry, runId);
      writeFileSync(join(directory, "release.json"), JSON.stringify(manifest, null, 2));
      break;
    }
    case "verify-next":
      console.log(JSON.stringify(verifyNextRelease(readJson(join(args[0], "release.json")), args[1], args[2], args[3])));
      break;
    case "verify-next-run":
      validateNextRun(readJson(args[0]), args[1], args[2]);
      break;
    case "verify-next-dev-run":
      validateNextDevAcceptance(readJson(args[0]), args[1], args[2]);
      break;
    case "verify-next-accepted":
      verifyNextAccepted(readJson(args[0]), readJson(args[1]), args[2], args[3], args[4]);
      break;
    case "verify-run":
      validateRun(readJson(args[0]), args[1]);
      break;
    case "create": {
      const [directory, commit, image, runId] = args;
      if (!shaPattern.test(commit) || !imagePattern.test(image) || !/^[1-9][0-9]*$/.test(runId)) {
        throw new Error("Invalid release metadata.");
      }
      writeFileSync(join(directory, "release.json"), JSON.stringify({
        version: 1, commit, image, runId,
        webSha256: hash(readFileSync(join(directory, "web.tar.gz")))
      }, null, 2));
      break;
    }
    case "verify":
      console.log(verifyBundle(args[0], args[1]).image);
      break;
    case "reviewers":
      requireReviewers(readJson(args[0]));
      break;
    case "what-if": {
      const plan = analyzeWhatIf(readJson(args[0]), readJson(args[1]), readJson(args[2]));
      writeFileSync(args[3], `${plan.signature}\n`);
      console.log(`${plan.summary}\nPreview fingerprint: ${plan.signature}`);
      if (process.env.GITHUB_OUTPUT) {
        writeFileSync(process.env.GITHUB_OUTPUT, `changed=${plan.changed}\n`, { flag: "a" });
      }
      break;
    }
    case "compare-what-if": {
      const current = readFileSync(args[0], "utf8").trim();
      const approved = readFileSync(args[1], "utf8").trim();
      if (!digestPattern.test(current) || !digestPattern.test(approved) || current !== approved) {
        throw new Error("Infrastructure changed since approval. Generate and review a new preview.");
      }
      break;
    }
    case "configuration":
      writeFileSync(args[1], JSON.stringify(publicConfiguration(args[0])));
      break;
    default:
      throw new Error("Unknown delivery command.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
