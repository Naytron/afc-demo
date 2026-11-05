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

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

export function analyzeWhatIf(result) {
  if (result.status !== "Succeeded" || !Array.isArray(result.changes) || result.error) {
    throw new Error("Infrastructure preview failed or was incomplete.");
  }
  for (const change of result.changes) {
    if (typeof change.resourceId !== "string" || !change.resourceId.startsWith("/subscriptions/") ||
        !["Create", "Modify", "NoChange"].includes(change.changeType)) {
      throw new Error("Destructive, ignored or unsupported infrastructure changes require manual investigation.");
    }
  }
  const changes = result.changes.filter(change => change.changeType !== "NoChange")
    .sort((a, b) => a.resourceId.localeCompare(b.resourceId));
  return {
    changed: changes.length > 0,
    signature: hash(JSON.stringify(canonical(changes))),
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
      const plan = analyzeWhatIf(readJson(args[0]));
      if (args[1] && plan.signature !== analyzeWhatIf(readJson(args[1])).signature) {
        throw new Error("Infrastructure changed since approval. Generate and review a new preview.");
      }
      console.log(plan.summary);
      if (process.env.GITHUB_OUTPUT) {
        writeFileSync(process.env.GITHUB_OUTPUT, `changed=${plan.changed}\n`, { flag: "a" });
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
