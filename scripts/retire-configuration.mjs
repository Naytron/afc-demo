import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { requireReviewers, validateNextRun, verifyNextRelease } from "./delivery.mjs";

function requireState(condition, message) {
  if (!condition) throw new Error(message);
}

// Never print CLI responses, command errors or comparison diffs containing configuration values.
function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 16 * 1024 * 1024,
  });
  requireState(result.status === 0, `${command} ${args[0]} failed; retirement stopped.`);
  return result.stdout;
}

function json(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Invalid command response; retirement stopped.");
  }
}

const byKey = ([a], [b]) => a < b ? -1 : a > b ? 1 : 0;
const endpoint = name => `https://${name}.azconfig.io`;

function settings(rows) {
  requireState(Array.isArray(rows) && rows.length > 0, "Missing configuration.");
  const entries = new Map();
  for (const row of rows) {
    const { key, label, value, content_type, locked, tags, etag, description } = row;
    const id = JSON.stringify([key, label]);
    requireState(typeof key === "string" && key && !entries.has(id) &&
      (label === null || typeof label === "string") && (value === null || typeof value === "string") &&
      (content_type === null || typeof content_type === "string") && typeof locked === "boolean" &&
      (tags === null || typeof tags === "object" && !Array.isArray(tags)) && typeof etag === "string" && etag,
    "Incomplete or duplicate configuration entry.");
    entries.set(id, { value, content_type, locked, tags: Object.entries(tags ?? {}).sort(byKey), etag, description });
  }
  return [...entries].sort(byKey);
}

export async function retirement(phase, env, execute = run, request = fetch) {
  const target = env.TARGET_ENV;
  const repo = env.GITHUB_REPOSITORY;
  const subscription = env.AFC_PERSONAL_SUBSCRIPTION_ID;
  const tenant = env.AFC_PERSONAL_TENANT_ID;
  const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const deleting = phase === "retire" || phase === "check-retire";
  requireState(["check-verify", "check-retire", "verify", "retire"].includes(phase) &&
    env.GITHUB_ACTIONS === "true" && env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    repo === "Naytron/afc-demo" && env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_WORKFLOW_REF === `${repo}/.github/workflows/retire-configuration.yml@refs/heads/main` &&
    env.GITHUB_RUN_ATTEMPT === "1" && /^[1-9]\d*$/.test(env.GITHUB_RUN_ID) &&
    ["dev", "prod"].includes(target), "Only a new protected main dispatch can retire a store.");
  requireState(guid.test(tenant) && guid.test(subscription) && tenant === env.AZURE_TENANT_ID &&
    subscription === env.AZURE_SUBSCRIPTION_ID, "Personal tenant or subscription mismatch.");
  requireState((target === "dev" ? env.NEXT_DEV_ENABLED === "true" :
    env.NEXT_PROD_ENABLED === "true" && env.PROD_INFRA_ENABLED === "true") &&
    ["", "preserve"].includes(env.CONFIGURATION_MIGRATION), "Rollout is not active or migration override is set.");

  const github = path => json(execute("gh", ["api", `repos/${repo}/${path}`]));
  const gate = `${deleting ? "retire" : "infra"}-${target}`;
  const protection = github(`environments/${gate}`);
  requireReviewers(protection);
  requireState(protection.deployment_branch_policy?.protected_branches === true &&
    github("commits/main").sha === env.GITHUB_SHA, "Protected main changed; start a new verification.");
  if (deleting) {
    const approvals = github(`actions/runs/${env.GITHUB_RUN_ID}/approvals`);
    requireState(Number.isSafeInteger(protection.id) && /^[1-9]\d*$/.test(env.GITHUB_REPOSITORY_OWNER_ID) &&
      approvals.some(review => review.state === "approved" &&
      String(review.user?.id) === env.GITHUB_REPOSITORY_OWNER_ID &&
      review.environments?.some(item => item.name === gate && item.id === protection.id)),
    "Missing owner approval for this environment and run.");
  }
  if (phase.startsWith("check-")) return;
  if (deleting) requireState(/^[a-f0-9]{64}$/.test(env.APPROVED_FINGERPRINT), "Missing verification fingerprint.");

  const az = (...args) => json(execute("az", [...args, "--subscription", subscription, "--output", "json"]));
  const account = az("account", "show");
  requireState(account.id === subscription && account.tenantId === tenant, "Unexpected active subscription or tenant.");
  const group = `rg-afc-${target}`;
  const legacy = `afc-appconfig-${target}`;
  const developer = `${legacy}-v2`;
  const scope = `/subscriptions/${subscription}/resourceGroups/${group}/providers`;
  const deployment = github(`deployments?environment=next-${target}&per_page=1`)[0];
  requireState(deployment?.environment === `next-${target}` && Number.isSafeInteger(deployment.id) &&
    github(`deployments/${deployment.id}/statuses?per_page=1`)[0]?.state === "success",
  "No successful rollout for this environment.");
  const release = typeof deployment.payload === "string" ? json(deployment.payload) : deployment.payload;
  verifyNextRelease(release, deployment.sha, env.ACR_LOGIN_SERVER, release.runId);
  validateNextRun(github(`actions/runs/${release.runId}`), deployment.sha, release.runId);
  const runId = release.acceptanceRun?.split("/").at(-1);
  requireState(/^[1-9]\d*$/.test(runId) &&
    release.acceptanceRun === `https://github.com/${repo}/actions/runs/${runId}`, "Missing rollout provenance.");
  const rollout = github(`actions/runs/${runId}`);
  requireState(rollout.status === "completed" && rollout.conclusion === "success" &&
    rollout.event === "workflow_dispatch" && rollout.head_branch === "main" &&
    rollout.path === `.github/workflows/next-${target === "dev" ? "deploy" : "prod"}.yml`, "Unverified rollout workflow.");

  function store(name, sku) {
    const info = az("appconfig", "show", "--resource-group", group, "--name", name);
    const created = info.creationDate ?? info.systemData?.createdAt;
    requireState(info.id?.toLowerCase() === `${scope}/Microsoft.AppConfiguration/configurationStores/${name}`.toLowerCase() &&
      info.sku?.name?.toLowerCase() === sku && info.provisioningState === "Succeeded" &&
      info.endpoint?.replace(/\/$/, "") === endpoint(name) && Number.isFinite(Date.parse(created)) &&
      (sku !== "standard" || info.softDeleteRetentionInDays > 0), "Store scope, tier, generation or soft delete is invalid.");
    const rows = settings(az("appconfig", "kv", "list", "--endpoint", endpoint(name),
      "--auth-mode", "login", "--all", "--label", "*"));
    return { id: info.id, created, rows };
  }

  function revision(component, image, origin) {
    const app = az("containerapp", "show", "--resource-group", group, "--name", `afc-${component}-${target}`).properties;
    const ingress = app.configuration.ingress;
    const container = app.template.containers[0];
    const api = component === "api";
    const bindings = container.env.filter(item => item.name === (api ? "AppConfiguration__Endpoint" : "API_BASE_URL"));
    requireState(app.configuration.activeRevisionsMode === "Single" && app.provisioningState === "Succeeded" &&
      app.latestRevisionName && app.latestRevisionName === app.latestReadyRevisionName &&
      container.image === image && /^https:\/\/[a-z0-9.-]+\.azurecontainerapps\.io$/.test(origin) &&
      origin === `https://${ingress.fqdn}` && bindings.length === 1 &&
      bindings[0].value?.replace(/\/$/, "") === (api ? endpoint(developer) : release.api),
    "Running revision, image, origin or Developer binding does not match the rollout.");
    return app.latestRevisionName;
  }

  async function snapshot() {
    const api = revision("api", release.apiImage, release.api);
    const web = revision("web-next", release.webImage, release.site);
    const old = store(legacy, "standard");
    const current = store(developer, "developer");
    const comparable = rows => rows.map(([id, { etag, ...value }]) => [id, value]);
    requireState(isDeepStrictEqual(comparable(old.rows), comparable(current.rows)), "Configuration parity failed.");
    const values = new Map(current.rows);
    const value = key => values.get(JSON.stringify([key, null]))?.value;
    const read = async path => {
      const response = await request(`${release.api}${path}`, { redirect: "error", signal: AbortSignal.timeout(30000) });
      requireState(response.status === 200, "API startup verification failed.");
      return json(await response.text());
    };
    const health = await read("/health");
    const config = await read("/api/configuration");
    requireState(health.status === "ok" && value("Application:Sentinel") &&
      value("Application:Environment") === target && config.environment === target &&
      config.displayName && config.displayName === value("Application:DisplayName") &&
      config.testValue && config.testValue === value("Application:TestValue") &&
      typeof config.authentication?.enabled === "boolean" &&
      String(config.authentication.enabled) === value("Authentication:Enabled")?.toLowerCase(),
    "API did not start cleanly with the expected configuration.");
    // ETags and creation dates bind the approval to these store generations without publishing values.
    const evidence = [env.GITHUB_RUN_ID, env.GITHUB_SHA, tenant, subscription, target, deployment.id,
      release.commit, release.apiImage, release.webImage, release.api, release.site, api, web, old, current];
    return createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
  }

  const before = await snapshot();
  if (!deleting) {
    execute("node", ["scripts/smoke-next.mjs", release.site, release.api, release.commit]);
    execute("npm", ["run", "test:next:deployed"], {
      BASE_URL: release.site, API_URL: release.api, EXPECTED_COMMIT: release.commit,
    });
    requireState(await snapshot() === before, "Live state changed during acceptance.");
    return before;
  }
  requireState(before === env.APPROVED_FINGERPRINT, "Retirement preview changed; repeat verification.");
  execute("az", ["appconfig", "delete", "--subscription", subscription, "--resource-group", group,
    "--name", legacy, "--yes", "--output", "none"]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fingerprint = await retirement(process.argv[2], process.env);
  if (fingerprint) {
    appendFileSync(process.env.GITHUB_OUTPUT, `fingerprint=${fingerprint}\n`);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `Parity, startup, smoke and browser acceptance passed. Proposed soft delete: **afc-appconfig-${process.env.TARGET_ENV}** only. Fingerprint: \`${fingerprint}\`\n`);
  }
}
