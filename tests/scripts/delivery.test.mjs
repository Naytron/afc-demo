import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { parse } from "yaml";
import { analyzeWhatIf, publicConfiguration, requireReviewers, validateNextDevAcceptance, validateNextRun, validateRun, verifyBundle, verifyNextAccepted, verifyNextRelease } from "../../scripts/delivery.mjs";
import { updateVersion, versionBadge } from "../../scripts/update-version.mjs";
import { recordNextDeployment } from "../../scripts/record-next-deployment.mjs";
import { retirement } from "../../scripts/retire-configuration.mjs";

const sha = "a".repeat(40);
const { version: appVersion } = JSON.parse(readFileSync(new URL("../../src/afc-web-next/package.json", import.meta.url)));
const image = `registry.azurecr.io/afc-api@sha256:${"b".repeat(64)}`;
const run = {
  event: "push", head_branch: "main", path: ".github/workflows/cd-dev.yml",
  head_sha: sha, status: "completed", conclusion: "success"
};
const resourceId = "/subscriptions/test/resourceGroups/dev/providers/Microsoft.Web/staticSites/web";
const template = { resources: [{ type: "Microsoft.Web/staticSites" }] };
const emptyTemplate = { resources: [] };

test("Next.js manifests bind both digests to the trusted registry, commit and source run", () => {
  const manifest = {
    version: 2, frontend: "nextjs", appVersion, commit: sha, apiImage: image,
    webImage: `registry.azurecr.io/afc-web-next@sha256:${"c".repeat(64)}`, runId: "123",
  };
  assert.equal(verifyNextRelease(manifest, sha, "registry.azurecr.io", "123"), manifest);
  for (const patch of [
    { version: 1 }, { frontend: "blazor" }, { commit: "d".repeat(40) }, { runId: "124" }, { runId: 123 },
    { appVersion: undefined }, { appVersion: "99.0.0" },
    { apiImage: image.replace("registry.", "foreign.") }, { webImage: image },
    { webImage: "registry.azurecr.io/afc-web-next:latest" }, { webImage: undefined },
    { webImage: manifest.webImage + "/extra" },
  ]) assert.throws(() => verifyNextRelease({ ...manifest, ...patch }, sha, "registry.azurecr.io", "123"));
  assert.throws(() => verifyNextRelease(manifest, sha, "foreign.azurecr.io", "123"));
  assert.throws(() => verifyNextRelease(manifest, sha, "registryXazurecrXio", "123"));
});

test("the source badge and versioned changelog follow the declared application version", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  assert.ok(readme.includes(versionBadge(appVersion)), "Run the npm version hook to update the README badge");
  assert.ok(readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8").includes(`## [${appVersion}]`));
});

test("the npm version hook updates only the version badge and refuses undocumented or ambiguous bumps", () => {
  const directory = mkdtempSync(join(tmpdir(), "afc-version-"));
  try {
    mkdirSync(join(directory, "src/afc-web-next"), { recursive: true });
    writeFileSync(join(directory, "src/afc-web-next/package.json"), JSON.stringify({ version: "1.2.3-next.2" }));
    const readme = `# Site\n${versionBadge("1.2.2")}\nKeep this content.\n`;
    writeFileSync(join(directory, "README.md"), readme);
    writeFileSync(join(directory, "CHANGELOG.md"), "## [1.2.2]\n");
    const root = pathToFileURL(`${directory}/`);
    assert.throws(() => updateVersion(root), /Document 1.2.3-next.2/);
    assert.equal(readFileSync(join(directory, "README.md"), "utf8"), readme);
    writeFileSync(join(directory, "CHANGELOG.md"), "## [1.2.3-next.2]\n");
    updateVersion(root);
    assert.equal(readFileSync(join(directory, "README.md"), "utf8"),
      readme.replace(versionBadge("1.2.2"), versionBadge("1.2.3-next.2")));
    writeFileSync(join(directory, "README.md"), readme + versionBadge("1.2.1"));
    assert.throws(() => updateVersion(root), /exactly one/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("accepted history binds the version tag and permanent deployment record without publishing releases", async () => {
  const manifest = { version: 2, frontend: "nextjs", appVersion, commit: sha, apiImage: image,
    webImage: `registry.azurecr.io/afc-web-next@sha256:${"c".repeat(64)}`, runId: "123" };
  const options = { repository: "Naytron/afc-demo", sha, registry: "registry.azurecr.io", sourceRun: "123",
    site: "https://web.test", api: "https://api.test", runUrl: "https://github.com/Naytron/afc-demo/actions/runs/456" };
  const calls = [];
  const request = async (path, body) => {
    calls.push({ path, body });
    return !body ? null : path.endsWith("/deployments") ? { id: 789 } : {};
  };
  await recordNextDeployment(manifest, options, request);
  assert.equal(calls[1].body.ref, `refs/tags/v${appVersion}`);
  assert.equal(calls[1].body.sha, sha);
  assert.equal(calls[2].body.auto_merge, false);
  assert.equal(calls[2].body.environment, "next-dev");
  assert.deepEqual(calls[2].body.payload.webImage, manifest.webImage);
  assert.equal(calls[3].body.state, "success");
  assert.equal(calls[3].body.environment_url, options.site);
  assert.ok(calls.every(call => !call.path.includes("/releases")));
  const productionCalls = [];
  await recordNextDeployment(manifest, {
    ...options, environment: "next-prod", devRunUrl: "https://github.com/Naytron/afc-demo/actions/runs/321",
  }, async (path, body) => {
    productionCalls.push({ path, body });
    return !body ? { object: { sha } } : path.endsWith("/deployments") ? { id: 790 } : {};
  });
  assert.equal(productionCalls[1].body.environment, "next-prod");
  assert.equal(productionCalls[1].body.production_environment, true);
  assert.equal(productionCalls[1].body.payload.devAcceptanceRun, "https://github.com/Naytron/afc-demo/actions/runs/321");
  assert.equal(productionCalls[2].body.state, "success");
  await assert.rejects(recordNextDeployment(manifest, { ...options, environment: "next-prod" },
    async () => null), /must already identify/);
  const writes = [];
  await assert.rejects(recordNextDeployment(manifest, options, async (_path, body) => {
    if (body) writes.push(body);
    return { object: { sha: "d".repeat(40) } };
  }), /another commit/);
  assert.deepEqual(writes, []);
});

test("Next.js and legacy release provenance cannot be interchanged", () => {
  const next = { ...run, event: "workflow_dispatch", path: ".github/workflows/next-release.yml", id: 123 };
  assert.doesNotThrow(() => validateNextRun(next, sha, "123"));
  assert.throws(() => validateNextRun({ ...next, id: undefined }, sha, "undefined"));
  assert.throws(() => validateRun(next, sha));
  assert.throws(() => validateNextRun(run, sha, "123"));
  for (const patch of [{ id: 124 }, { conclusion: "failure" }, { head_branch: "feature" },
    { head_sha: "b".repeat(40) }, { status: "in_progress" }, { event: "pull_request" }]) {
    assert.throws(() => validateNextRun({ ...next, ...patch }, sha, "123"));
  }
});

test("production acceptance requires a successful main-branch dev rollout and the exact candidate", () => {
  const dev = { ...run, event: "workflow_dispatch", path: ".github/workflows/next-deploy.yml", id: 456 };
  assert.doesNotThrow(() => validateNextDevAcceptance(dev, sha, "456"));
  for (const patch of [
    { event: "push" }, { head_branch: "feature" }, { path: ".github/workflows/next-release.yml" },
    { id: 457 }, { head_sha: "b".repeat(40) }, { status: "in_progress" }, { conclusion: "failure" }
  ]) assert.throws(() => validateNextDevAcceptance({ ...dev, ...patch }, sha, "456"));
  const manifest = {
    version: 2, frontend: "nextjs", appVersion, commit: sha, apiImage: image,
    webImage: `registry.azurecr.io/afc-web-next@sha256:${"c".repeat(64)}`, runId: "123",
  };
  assert.doesNotThrow(() => verifyNextAccepted(manifest, { ...manifest }, sha, "registry.azurecr.io"));
  assert.throws(() => verifyNextAccepted({ ...manifest,
    webImage: `registry.azurecr.io/afc-web-next@sha256:${"d".repeat(64)}` },
    manifest, sha, "registry.azurecr.io"), /does not match/);
  assert.throws(() => verifyNextAccepted({ ...manifest, runId: "124" }, manifest, sha, "registry.azurecr.io"));
  assert.throws(() => verifyNextAccepted(manifest, { ...manifest, extra: true }, sha, "registry.azurecr.io"));
  const old = { ...manifest, appVersion: "0.0.1" };
  assert.doesNotThrow(() => verifyNextAccepted(old, old, sha, "registry.azurecr.io", "0.0.1"));
  assert.throws(() => verifyNextAccepted(old, old, sha, "registry.azurecr.io"));
});

test("only successful main-push dev runs can be promoted", () => {
  assert.doesNotThrow(() => validateRun(run, sha));
  for (const field of [
    { event: "pull_request" }, { head_branch: "feature" }, { path: ".github/workflows/ci.yml" },
    { head_sha: "c".repeat(40) }, { status: "in_progress" }, { conclusion: "failure" },
    { conclusion: "cancelled" }, { conclusion: "skipped" }
  ]) {
    assert.throws(() => validateRun({ ...run, ...field }, sha));
  }
});

test("artifact verification checks exact source, immutable image and frontend bytes", () => {
  const directory = mkdtempSync(join(tmpdir(), "afc-release-"));
  try {
    const bytes = Buffer.from("frontend archive");
    writeFileSync(join(directory, "web.tar.gz"), bytes);
    const manifest = {
      version: 1, commit: sha, image, runId: "123",
      webSha256: createHash("sha256").update(bytes).digest("hex")
    };
    const save = value => writeFileSync(join(directory, "release.json"), JSON.stringify(value));
    save(manifest);
    assert.equal(verifyBundle(directory, sha).image, image);
    assert.throws(() => verifyBundle(directory, "c".repeat(40)));
    for (const field of [
      { version: 2 }, { image: "registry.azurecr.io/afc-api:latest" },
      { image: "evil.example/afc-api@sha256:" + "b".repeat(64) },
      { runId: "../123" }, { webSha256: "" }
    ]) {
      save({ ...manifest, ...field });
      assert.throws(() => verifyBundle(directory, sha));
    }
    save(manifest);
    writeFileSync(join(directory, "web.tar.gz"), "changed");
    assert.throws(() => verifyBundle(directory, sha), /checksum/);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("what-if gates every create/modify and fails closed on destructive or incomplete results", () => {
  assert.equal(analyzeWhatIf({ status: "Succeeded", changes: [] }, emptyTemplate).changed, false);
  assert.equal(analyzeWhatIf({ status: "Succeeded", changes: [{ resourceId, changeType: "NoChange" }] }, template).changed, false);
  for (const changeType of ["Create", "Modify"]) {
    assert.equal(analyzeWhatIf({ status: "Succeeded", changes: [{ resourceId, changeType }] }, template).changed, true);
  }
  for (const changeType of ["Delete", "Unsupported", "Deploy", "unknown"]) {
    assert.throws(() => analyzeWhatIf({ status: "Succeeded", changes: [{ resourceId, changeType }] }, template));
  }
  assert.throws(() => analyzeWhatIf({
    status: "Succeeded", changes: [{ resourceId, changeType: "Ignore" }]
  }, template), /does not cover/);
  for (const result of [{}, { status: "Failed", changes: [] }, { status: "Succeeded" },
    { status: "Succeeded", changes: [], error: { message: "Denied" } },
    { status: "Succeeded", changes: [], diagnostics: [{ message: "truncated" }] },
    { status: "Succeeded", changes: [], potentialChanges: [{ message: "unknown" }] }]) {
    assert.throws(() => analyzeWhatIf(result, emptyTemplate));
  }
});

test("what-if ignores unrelated resources even when their type is declared", () => {
  const ignoredSameType = "/subscriptions/test/resourceGroups/dev/providers/Microsoft.Web/staticSites/other";
  const ignoredDifferentType = "/subscriptions/test/resourceGroups/dev/providers/Microsoft.ManagedIdentity/userAssignedIdentities/other";
  const result = { status: "Succeeded", changes: [
    { resourceId, changeType: "NoChange" },
    { resourceId: ignoredSameType, changeType: "Ignore" },
    { resourceId: ignoredDifferentType, changeType: "Ignore" }
  ] };
  assert.equal(analyzeWhatIf(result, template).changed, false);
  assert.throws(() => analyzeWhatIf({ status: "Succeeded", changes: [
    { resourceId: ignoredSameType, changeType: "Ignore" }
  ] }, template), /does not cover/);
  assert.throws(() => analyzeWhatIf({ status: "Succeeded", changes: [] }, template), /does not cover/);
  assert.throws(() => analyzeWhatIf({ status: "Succeeded", changes: [...result.changes, result.changes[0]] }, template), /duplicate/);
  for (const invalid of [
    { resources: [{ type: "[parameters('resourceType')]" }] },
    { resources: [{ type: "Microsoft.Web/staticSites", condition: false }] },
    { resources: [{ type: "Microsoft.Web/staticSites", copy: {} }] },
    { resources: [{ type: "Microsoft.Web/staticSites", resources: [] }] },
    { resources: [{ type: "Microsoft.Resources/deployments", properties: { templateLink: {} } }] }
  ]) assert.throws(() => analyzeWhatIf(result, invalid));
  const nested = { resources: [{ type: "Microsoft.Resources/deployments", properties: { template } }] };
  assert.equal(analyzeWhatIf(result, nested).changed, false);
});

test("availability guards require explicit inputs and exact coverage including both budgets", () => {
  const id = "/subscriptions/test/resourceGroups/dev/providers/";
  const budget = { type: "Microsoft.Consumption/budgets" };
  const core = "[parameters('manageLegacyAvailability')]";
  const web = "[or(equals(parameters('environment'), 'prod'), parameters('manageLegacyAvailability'))]";
  const resources = condition => [budget, budget, { type: "Microsoft.Insights/webtests", condition },
    { type: "Microsoft.Insights/metricAlerts", condition }];
  const changes = resources(web).map(({ type }, i) => ({ resourceId: `${id}${type}/${i}`, changeType: "NoChange" }));
  const budgets = changes.slice(0, 2);
  const analyze = (condition, values, rows) => analyzeWhatIf({ status: "Succeeded", changes: rows },
    { resources: resources(condition) }, values);
  for (const environment of ["dev", "prod"]) {
    for (const legacy of [true, false]) {
      const values = { environment: { value: environment }, manageLegacyAvailability: { value: legacy } };
      for (const condition of [core, web]) {
        const monitors = legacy || (environment === "prod" && condition === web);
        const expected = monitors ? changes : budgets;
        assert.equal(analyze(condition, { parameters: values }, expected).changed, false);
        assert.throws(() => analyze(condition, values, monitors ? budgets : changes));
        assert.throws(() => analyze(condition, values, expected.slice(1)), /does not cover/);
      }
      assert.throws(() => analyze("[not(parameters('manageLegacyAvailability'))]", values, budgets));
    }
  }
  assert.throws(() => analyze(core, {}, budgets), /missing preview parameters/);
  assert.throws(() => analyze(web, { environment: { value: "dev" }, manageLegacyAvailability: { value: "false" } }, budgets));
});

test("approval signatures ignore ordering but detect changed properties", () => {
  const change = { resourceId, changeType: "Modify", delta: [{ path: "properties.sku", after: "Free", before: "Standard" }] };
  const analyze = changes => analyzeWhatIf({ status: "Succeeded", changes }, template);
  assert.equal(analyze([change]).signature, analyze([{ delta: change.delta, changeType: "Modify", resourceId }]).signature);
  assert.notEqual(analyze([change]).signature, analyze([{ ...change, delta: [{ path: "properties.sku", after: "Premium" }] }]).signature);
  assert.notEqual(analyze([change]).signature,
    analyzeWhatIf({ status: "Succeeded", changes: [change] }, { ...template, metadata: { version: 2 } }).signature);
  assert.notEqual(analyze([change]).signature,
    analyzeWhatIf({ status: "Succeeded", changes: [change] }, template, { owner: "changed" }).signature);
});

test("environments cannot silently downgrade to no approval", () => {
  assert.doesNotThrow(() => requireReviewers({ protection_rules: [{ type: "required_reviewers", reviewers: [{}] }] }));
  for (const environment of [{}, { protection_rules: [] }, { protection_rules: [{ type: "required_reviewers", reviewers: [] }] }]) {
    assert.throws(() => requireReviewers(environment));
  }
});

test("public configuration is environment-specific, HTTPS-only and contains no secret fields", () => {
  assert.deepEqual(publicConfiguration("https://api.example.test/"), { ApiBaseUrl: "https://api.example.test/" });
  for (const url of ["http://api.test/", "https://api.test", "https://user:password@api.test/",
    "https://api.test/?key=secret", "https://api.test/#token", "https://api.test/path/", "https://api.test:8443/", "invalid"]) {
    assert.throws(() => publicConfiguration(url));
  }
});

const workflow = name => parse(readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), "utf8"));
const commands = job => job.steps?.map(step => step.run ?? "").join("\n") ?? "";

test("dev release creation is gated by shared build, tests, published and browser validation", () => {
  const dev = workflow("cd-dev");
  const ci = workflow("ci");
  const validation = workflow("validation");
  assert.equal(dev.jobs.validation.uses, ci.jobs.validation.uses);
  assert.equal(dev.jobs.build.needs, "validation");
  assert.equal(dev.jobs.deploy.needs, "build");
  assert.equal(dev.jobs.verify.needs, "deploy");
  assert.match(commands(validation.jobs["build-test"]), /dotnet test.*--no-build/);
  assert.match(commands(validation.jobs["build-test"]), /test:delivery/);
  assert.match(commands(validation.jobs["build-test"]), /configuration.test.sh/);
  assert.match(commands(validation.jobs["build-test"]), /infrastructure.test.sh/);
  assert.match(commands(validation.jobs.e2e), /test:e2e/);
  assert.match(commands(validation.jobs.e2e), /test:published/);
  const acceptance = dev.jobs.verify.steps;
  const tests = acceptance.findIndex(step => step.run?.includes("npm run test:e2e"));
  const publish = acceptance.findIndex(step => step.with?.name === "verified-release");
  assert.ok(tests >= 0 && publish > tests);
  assert.equal(acceptance[publish].if, undefined);
});

test("production only promotes exact accepted dev artifacts, never builds or bypasses provenance", () => {
  const prod = workflow("cd-prod");
  assert.equal(prod.jobs.deploy.needs, "provenance");
  assert.equal(prod.jobs.deploy.with["artifact-name"], "verified-release");
  assert.match(commands(prod.jobs.provenance), /verify-run source-run.json/);
  assert.match(commands(prod.jobs.provenance), /merge-base --is-ancestor/);
  assert.match(commands(prod.jobs.provenance), /test "\$sha" = "\$RELEASE_SHA"/);
  assert.match(commands(prod.jobs.provenance), /test "\$GITHUB_REF" = refs\/heads\/main/);
  assert.match(commands(prod.jobs.provenance), /test .*\.runId.* = "\$DEV_RUN_ID"/);
  assert.doesNotMatch(JSON.stringify(prod), /dotnet publish|acr build/);
  assert.doesNotMatch(commands(workflow("deploy").jobs.application), /dotnet publish|acr build/);
  assert.match(commands(workflow("deploy").jobs.application), /wait-api.sh/);
});

test("infrastructure requires approval and fresh what-if, failed or cancelled prerequisites cannot deploy", () => {
  const deploy = workflow("deploy");
  assert.equal(deploy.jobs.infrastructure.environment, "infra-${{ inputs.environment }}");
  assert.equal(deploy.jobs.infrastructure.if, "needs.preview.outputs.changed == 'true'");
  assert.match(commands(deploy.jobs.infrastructure), /delivery.mjs reviewers/);
  assert.match(commands(deploy.jobs.infrastructure), /apply-infrastructure.sh/);
  assert.deepEqual(deploy.jobs.application.needs, ["preview", "infrastructure"]);
  assert.match(deploy.jobs.application.if, /needs.preview.result == 'success'/);
  assert.match(deploy.jobs.application.if, /needs.infrastructure.result == 'success'/);
  assert.doesNotMatch(deploy.jobs.application.if, /cancelled|failure/);
  const apply = readFileSync(new URL("../../scripts/apply-infrastructure.sh", import.meta.url), "utf8");
  assert.ok(apply.indexOf('compare-what-if "${approved}.fresh.signature" "${approved}.signature"') < apply.indexOf("az deployment group create"));
  assert.match(apply, /--mode Incremental/);
  const upload = deploy.jobs.preview.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(upload.with.path, "artifacts/preview");
  assert.match(commands(deploy.jobs.preview), /cp "\$plan.image" "\$plan.signature" artifacts\/preview\//);
  assert.doesNotMatch(commands(deploy.jobs.preview), /what-if\.json artifacts\/preview/);
});

test("PR previews are protected, fork-excluded and drift never auto-applies", () => {
  const preview = workflow("infrastructure-preview");
  assert.match(preview.jobs.preview.if, /head.repo.fork == false/);
  assert.equal(preview.jobs.preview.environment, "preview-${{ matrix.environment }}");
  assert.match(commands(preview.jobs.preview), /delivery.mjs reviewers/);
  assert.match(commands(preview.jobs.preview), /what-if.json" ProviderNoRbac/);
  assert.doesNotMatch(commands(preview.jobs.preview), /deployment group create|apply-infrastructure/);
  assert.ok(!preview.jobs.preview.steps.some(step => step.uses?.startsWith("actions/upload-artifact@")));
  assert.ok(preview.on.schedule.length > 0);
  assert.equal(preview.on.pull_request_target, undefined);
  assert.ok(preview.jobs.preview.steps.some(step =>
    step.if?.includes("schedule") && step.run?.includes("exit 1")));
});

test("infrastructure previews always cover dev and include prod only after explicit activation", () => {
  const preview = workflow("infrastructure-preview");
  assert.match(preview.jobs.scope.if, /head.repo.fork == false/);
  assert.equal(preview.jobs.preview.needs, "scope");
  assert.equal(preview.jobs.preview.strategy.matrix.environment,
    "${{ fromJSON(needs.scope.outputs.environments) }}");
  const step = preview.jobs.scope.steps.find(step => step.id === "scope");
  assert.equal(step.env.PROD_INFRA_ENABLED, "${{ vars.PROD_INFRA_ENABLED }}");
  const directory = mkdtempSync(join(tmpdir(), "afc-preview-scope-"));
  try {
    for (const [value, environments] of [
      ["", ["dev"]], ["false", ["dev"]], ["true", ["dev", "prod"]], ["typo", null]
    ]) {
      const output = join(directory, "output");
      const summary = join(directory, "summary");
      writeFileSync(output, "");
      writeFileSync(summary, "");
      const result = spawnSync("bash", ["-c", step.run], {
        env: { ...process.env, PROD_INFRA_ENABLED: value, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
        encoding: "utf8"
      });
      assert.equal(result.status, environments ? 0 : 1, result.stderr);
      if (environments) {
        assert.deepEqual(JSON.parse(readFileSync(output, "utf8").trim().split("=")[1]), environments);
        if (value !== "true") assert.match(readFileSync(summary, "utf8"), /no production what-if was run/);
      } else {
        assert.equal(readFileSync(output, "utf8"), "");
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("production promotion fails before provenance or credentials when production is deferred", () => {
  const steps = workflow("cd-prod").jobs.provenance.steps;
  const gate = steps[0];
  assert.equal(gate.env.PROD_INFRA_ENABLED, "${{ vars.PROD_INFRA_ENABLED }}");
  for (const value of ["", "false", "typo", "true"]) {
    const result = spawnSync("bash", ["-c", gate.run], {
      env: { ...process.env, PROD_INFRA_ENABLED: value }, encoding: "utf8"
    });
    assert.equal(result.status, value === "true" ? 0 : 1, result.stderr);
  }
});

test("all new delivery workflow actions are SHA pinned and credential permissions stay out of validation", () => {
  for (const name of ["ci", "validation", "cd-dev", "cd-prod", "deploy", "infrastructure-preview", "next-release", "next-deploy", "next-prod", "retire-configuration"]) {
    const value = workflow(name);
    for (const job of Object.values(value.jobs)) {
      for (const step of job.steps ?? []) {
        if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/, `${name}: ${step.uses}`);
      }
    }
  }
  assert.deepEqual(workflow("validation").permissions, { contents: "read" });
  assert.deepEqual(workflow("cd-dev").permissions, { contents: "read" });
});

test("Next.js production promotes only the exact accepted images through reviewed phases", () => {
  const next = workflow("next-prod");
  assert.equal(next.on.push, undefined);
  assert.equal(workflow("cd-prod").jobs.provenance.if, "vars.NEXT_PROD_ENABLED != 'true'");
  assert.match(commands(next.jobs.provenance), /NEXT_PROD_ENABLED.*!= true/);
  const gate = next.jobs.provenance.steps.find(step => step.id === "source").run.split("gh api")[0];
  for (const [phase, enabled, expected] of [
    ["api-identity", "", 0], ["api-access", "", 0], ["core", "", 1], ["web", "false", 1],
    ["core", "true", 0], ["web", "true", 0],
  ]) {
    const result = spawnSync("bash", ["-c", gate], {
      env: { ...process.env, PHASE: phase, NEXT_PROD_ENABLED: enabled }, encoding: "utf8",
    });
    assert.equal(result.status, expected, result.stderr);
  }
  assert.deepEqual(next.on.workflow_dispatch.inputs.phase.options, ["api-identity", "api-access", "core", "identity", "access", "web"]);
  assert.equal(next.jobs.provenance.if, "github.ref == 'refs/heads/main'");
  assert.equal(next.concurrency.group, workflow("cd-prod").concurrency.group);
  for (const job of [next.jobs.provenance, next.jobs.preview, next.jobs.infrastructure, next.jobs.application]) {
    assert.match(commands(job), /get-next-accepted.sh/);
    assert.match(commands(job), /delivery.mjs reviewers/);
    if (job !== next.jobs.provenance) assert.match(commands(job), /sha256sum --check/);
    const login = job.steps.findIndex(step => step.uses?.startsWith("azure/login@"));
    if (login >= 0) assert.ok(job.steps.findIndex(step => step.run?.includes("delivery.mjs reviewers")) < login);
  }
  assert.equal(next.jobs.preview.environment, "infra-prod");
  assert.equal(next.jobs.infrastructure.environment, "infra-prod");
  assert.match(commands(next.jobs.infrastructure), /apply-infrastructure.sh/);
  assert.match(commands(next.jobs.infrastructure), /apply-next-infrastructure.sh/);
  assert.deepEqual(next.jobs.application.needs, ["provenance", "infrastructure"]);
  assert.equal(next.jobs.application.if, "inputs.phase == 'web'");
  assert.match(commands(next.jobs.application), /wait-api.sh prod "\$image" "\$component"/);
  assert.match(commands(next.jobs.application), /test:next:deployed/);
  assert.deepEqual(next.jobs.history.needs, ["provenance", "application"]);
  assert.match(commands(next.jobs.history), /record-next-deployment.mjs record-prod/);
  assert.doesNotMatch(JSON.stringify(next), /acr build|dotnet publish|SOURCE_REVISION=/);
  const artifact = next.jobs.preview.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(artifact.with.path, "${{ runner.temp }}/plan.signature");
});

test("Next.js dev rollout cannot skip source, approval, fresh preview or deployed acceptance gates", () => {
  const next = workflow("next-deploy");
  assert.ok(next.on.workflow_dispatch.inputs.phase.options.includes("core"));
  assert.match(commands(next.jobs.preview), /preview-infrastructure.sh dev/);
  assert.match(commands(next.jobs.infrastructure), /apply-infrastructure.sh dev/);
  assert.equal(next.concurrency.group, workflow("cd-dev").concurrency.group);
  assert.equal(workflow("cd-dev").jobs.build.if, "vars.NEXT_DEV_ENABLED != 'true'");
  assert.match(commands(next.jobs.provenance), /NEXT_DEV_ENABLED.*!= true/);
  assert.equal(next.on.push, undefined);
  assert.equal(next.jobs.provenance.if, "github.ref == 'refs/heads/main'");
  assert.match(commands(next.jobs.provenance), /verify-next-run/);
  assert.match(commands(next.jobs.provenance), /merge-base --is-ancestor/);
  for (const job of [next.jobs.preview, next.jobs.infrastructure]) {
    assert.equal(job.environment, "infra-dev");
    const steps = job.steps;
    assert.ok(steps.findIndex(step => step.run?.includes("delivery.mjs reviewers")) <
      steps.findIndex(step => step.uses?.startsWith("azure/login@")));
    assert.doesNotMatch(JSON.stringify(steps.filter(step => step.uses?.startsWith("actions/upload-artifact@"))),
      /parameters|template|\.json/);
  }
  assert.deepEqual(next.jobs.application.needs, ["provenance", "infrastructure"]);
  assert.equal(next.jobs.application.if, "inputs.phase == 'web'");
  assert.match(commands(next.jobs.application), /wait-api.sh dev "\$image" "\$component"/);
  assert.match(commands(next.jobs.application), /test:next:deployed/);
  assert.doesNotMatch(commands(next.jobs.application), /acr build|dotnet publish|SOURCE_REVISION=/);
  assert.deepEqual(next.jobs.history.needs, ["provenance", "application"]);
  assert.match(commands(next.jobs.history), /record-next-deployment.mjs record/);
  const apply = readFileSync(new URL("../../scripts/apply-next-infrastructure.sh", import.meta.url), "utf8");
  assert.ok(apply.indexOf("preview-next-infrastructure.sh") < apply.indexOf("compare-what-if"));
  assert.ok(apply.indexOf("compare-what-if") < apply.indexOf("az deployment group create"));
});

test("Next.js candidate publication is opt-in, main-only, approval-protected and never deploys", () => {
  const next = workflow("next-release");
  assert.equal(next.on.workflow_dispatch.inputs.publish.default, false);
  assert.equal(next.on.push, undefined);
  assert.equal(next.jobs.publish.needs, "validation");
  assert.equal(next.jobs.publish.if, "inputs.publish && github.ref == 'refs/heads/main'");
  assert.equal(next.jobs.publish.environment, "next-release");
  const steps = next.jobs.publish.steps;
  assert.ok(steps.findIndex(step => step.run?.includes("delivery.mjs reviewers")) <
    steps.findIndex(step => step.uses?.startsWith("azure/login@")));
  assert.match(commands(next.jobs.publish), /SOURCE_REVISION=\$GITHUB_SHA/);
  assert.match(commands(next.jobs.publish), /--write-enabled false --delete-enabled false/);
  assert.match(commands(next.jobs.publish), /create-next/);
  assert.doesNotMatch(JSON.stringify(next), /containerapp update|deployment group create|deploy.yml|verified-release/);
  const validation = workflow("validation").jobs["next-web"];
  assert.equal(validation.permissions, undefined);
  assert.match(commands(validation), /test:next:unit/);
  assert.match(commands(validation), /test:next:container/);
  assert.match(commands(validation), /NEXT_TEST_PRODUCTION=1/);
  assert.ok(!validation.steps.some(step => step.uses?.startsWith("azure/login@")));
});

test("repository setup never falls back to unprotected delivery environments", () => {
  const setup = readFileSync(new URL("../../scripts/setup-github.ps1", import.meta.url), "utf8");
  assert.match(setup, /if \(\$ProdReviewers.Count -eq 0\).*?throw/s);
  assert.match(setup, /'prod', 'infra-dev', 'infra-prod'/);
  assert.match(setup, /'preview-dev', 'preview-prod'/);
  assert.match(setup, /'retire-dev', 'retire-prod'/);
  assert.doesNotMatch(setup, /Creating a bare|prod.*-Body @\{\}/);
});

test("retirement requires the same dispatch's protected preview, then separate owner approval", () => {
  const flow = workflow("retire-configuration");
  assert.deepEqual(Object.keys(flow.on), ["workflow_dispatch"]);
  assert.deepEqual(Object.keys(flow.on.workflow_dispatch.inputs), ["environment"]);
  assert.equal(flow.concurrency.group, "cd-${{ inputs.environment }}");
  const { verify, retire } = flow.jobs;
  assert.equal(verify.environment, "infra-${{ inputs.environment }}");
  assert.equal(retire.environment, "retire-${{ inputs.environment }}");
  assert.equal(retire.needs, "verify");
  assert.match(retire.if, /needs.verify.result == 'success'/);
  assert.equal(retire.steps.at(-1).env.APPROVED_FINGERPRINT, "${{ needs.verify.outputs.fingerprint }}");
  for (const job of [verify, retire]) {
    assert.match(job.if, /refs\/heads\/main.*run_attempt == '1'/);
    const login = job.steps.findIndex(step => step.uses?.startsWith("azure/login@"));
    const guard = job.steps.findIndex(step => step.run?.includes("retire-configuration.mjs check-"));
    assert.ok(guard >= 0 && guard < login);
    assert.equal(job.steps[login].with["client-id"], job === verify
      ? "${{ vars.RETIREMENT_READER_CLIENT_ID }}" : "${{ vars.RETIREMENT_CLIENT_ID }}");
  }
});

function retirementFixture(target = "dev") {
  const repo = "Naytron/afc-demo";
  const tenant = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const sub = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const env = {
    TARGET_ENV: target, GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REPOSITORY: repo, GITHUB_REPOSITORY_OWNER_ID: "42", GITHUB_REF: "refs/heads/main",
    GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/retire-configuration.yml@refs/heads/main`,
    GITHUB_RUN_ATTEMPT: "1", GITHUB_RUN_ID: "22", GITHUB_SHA: sha,
    AFC_PERSONAL_SUBSCRIPTION_ID: sub, AZURE_SUBSCRIPTION_ID: sub,
    AFC_PERSONAL_TENANT_ID: tenant, AZURE_TENANT_ID: tenant, ACR_LOGIN_SERVER: "registry.azurecr.io",
    NEXT_DEV_ENABLED: "true", NEXT_PROD_ENABLED: "true", PROD_INFRA_ENABLED: "true", CONFIGURATION_MIGRATION: "",
  };
  const release = {
    version: 2, frontend: "nextjs", appVersion, commit: sha, apiImage: image, runId: "123",
    webImage: `registry.azurecr.io/afc-web-next@sha256:${"c".repeat(64)}`,
    api: `https://api-${target}.azurecontainerapps.io`, site: `https://web-${target}.azurecontainerapps.io`,
    acceptanceRun: `https://github.com/${repo}/actions/runs/12`,
  };
  const legacy = `afc-appconfig-${target}`;
  const rows = Object.entries({
    "Application:Environment": target, "Application:Sentinel": "1", "Application:DisplayName": "AFC",
    "Application:TestValue": "ready", "Authentication:Enabled": "false", ".appconfig.featureflag/search": "private",
  }).map(([key, value], i) => ({ key, value, label: i === 5 ? "Preview" : null, tags: {}, locked: false,
    content_type: null, etag: `old-${i}` }));
  const state = {
    env, calls: [], rows, current: rows.map((row, i) => ({ ...row, etag: `new-${i}` })).reverse(),
    approved: { user: { id: 42 }, state: "approved", environments: [{ name: `retire-${target}`, id: 4 }] },
    protected: true, status: "ok", sku: "Developer", created: "2026-01-01T00:00:00Z",
    endpoint: `https://${legacy}-v2.azconfig.io`, revision: "rev", ready: "rev", account: tenant,
    testValue: "ready", rollout: "success",
  };
  function execute(command, args, options) {
    state.calls.push([command, ...args]);
    if (command === "gh") {
      const path = args[1].slice(`repos/${repo}/`.length);
      if (path.startsWith("environments/")) return JSON.stringify({ id: 4,
        deployment_branch_policy: { protected_branches: true },
        protection_rules: state.protected ? [{ type: "required_reviewers", reviewers: [{}] }] : [] });
      if (path === "commits/main") return JSON.stringify({ sha });
      if (path === "actions/runs/22/approvals") return JSON.stringify([state.approved]);
      if (path === `deployments?environment=next-${target}&per_page=1`) return JSON.stringify([
        { environment: `next-${target}`, id: 3, sha, payload: release }]);
      if (path === "deployments/3/statuses?per_page=1") return JSON.stringify([{ state: state.rollout }]);
      if (path === "actions/runs/123") return JSON.stringify({ ...run, event: "workflow_dispatch",
        id: 123, path: ".github/workflows/next-release.yml" });
      if (path === "actions/runs/12") return JSON.stringify({ ...run, event: "workflow_dispatch",
        path: `.github/workflows/next-${target === "dev" ? "deploy" : "prod"}.yml` });
    }
    if (command === "az") {
      assert.equal(args[args.indexOf("--subscription") + 1], sub);
      const name = args[args.indexOf("--name") + 1];
      if (args[0] === "account") return JSON.stringify({ id: sub, tenantId: state.account });
      if (args[0] === "containerapp") {
        const api = name === `afc-api-${target}`;
        return JSON.stringify({ properties: {
          latestRevisionName: state.revision, latestReadyRevisionName: state.ready, provisioningState: "Succeeded",
          configuration: { activeRevisionsMode: "Single", ingress: { fqdn: new URL(api ? release.api : release.site).host } },
          template: { containers: [{ image: api ? image : release.webImage, env: [api ?
            { name: "AppConfiguration__Endpoint", value: state.endpoint } : { name: "API_BASE_URL", value: release.api }] }] },
        } });
      }
      if (args[1] === "show") return JSON.stringify({
        id: `/subscriptions/${sub}/resourceGroups/rg-afc-${target}/providers/Microsoft.AppConfiguration/configurationStores/${name}`,
        endpoint: `https://${name}.azconfig.io`, sku: { name: name === legacy ? "Standard" : state.sku },
        creationDate: state.created, provisioningState: "Succeeded", softDeleteRetentionInDays: 7,
      });
      if (args[1] === "kv") {
        assert.ok(args.includes("--all") && args.includes("*") && args.includes("login"));
        assert.ok(!args.includes("--resolve-keyvault"));
        return JSON.stringify(args.includes(`https://${legacy}.azconfig.io`) ? state.rows : state.current);
      }
      if (args[1] === "delete") return "";
    }
    if (command === "node") assert.deepEqual(args, ["scripts/smoke-next.mjs", release.site, release.api, sha]);
    else if (command === "npm") {
      assert.deepEqual(args, ["run", "test:next:deployed"]);
      assert.deepEqual(options, { BASE_URL: release.site, API_URL: release.api, EXPECTED_COMMIT: sha });
    } else assert.fail("Unexpected command");
    if (state.fail === command) throw new Error("acceptance failed");
    if (command === "npm" && state.drift) state.current[0].etag = "changed";
  }
  state.invoke = phase => retirement(phase, env, execute, async url => Response.json(url.endsWith("/health")
    ? { status: state.status } : { environment: target, displayName: "AFC", testValue: state.testValue,
      authentication: { enabled: false } }));
  state.mutations = () => state.calls.filter(call => call.includes("delete") || call.includes("purge"));
  return state;
}

test("both environments verify independently before soft-deleting only their own Standard store", async () => {
  for (const target of ["dev", "prod"]) {
    const fixture = retirementFixture(target);
    fixture.env.APPROVED_FINGERPRINT = await fixture.invoke("verify");
    assert.deepEqual(fixture.mutations(), []);
    assert.deepEqual(fixture.calls.filter(([cmd]) => ["node", "npm"].includes(cmd)).map(([cmd]) => cmd), ["node", "npm"]);
    await fixture.invoke("retire");
    assert.deepEqual(fixture.mutations(), [["az", "appconfig", "delete", "--subscription", fixture.env.AZURE_SUBSCRIPTION_ID,
      "--resource-group", `rg-afc-${target}`, "--name", `afc-appconfig-${target}`, "--yes", "--output", "none"]]);
  }
});

test("parity, startup or acceptance failure withholds verification without disclosing values", async () => {
  for (const patch of [{ status: "degraded" }, { testValue: "stale" }, { ready: "older" }, { rollout: "failure" },
    { current: [] }, { fail: "node" }, { fail: "npm" }, { drift: true }, { protected: false }]) {
    const f = Object.assign(retirementFixture(), patch);
    await assert.rejects(f.invoke("verify"));
    assert.deepEqual(f.mutations(), []);
  }
  for (const change of [{ label: "preview" }, { tags: { a: "1" } }, { locked: true }, { value: "PRIVATE" },
    { content_type: "application/vnd.microsoft.appconfig.keyvaultref+json" }]) {
    const f = retirementFixture();
    Object.assign(f.current[0], change);
    await assert.rejects(f.invoke("verify"), /^Error: Configuration parity failed\.$/);
  }
});

test("wrong owner, rollback, scope changes and stale or replayed evidence cannot delete", async () => {
  const verified = await retirementFixture().invoke("verify");
  for (const patch of [{ account: "work" }, { endpoint: "https://afc-appconfig-dev.azconfig.io" },
    { sku: "Standard" }, { created: "2026-03-01" }, { revision: "new", ready: "new" }, { protected: false },
    { status: "degraded" }, { approved: { state: "approved", user: { id: 43 }, environments: [{ name: "retire-dev", id: 4 }] } },
    { approved: { state: "approved", user: { id: 42 }, environments: [{ name: "retire-prod", id: 4 }] } }]) {
    const f = Object.assign(retirementFixture(), patch);
    f.env.APPROVED_FINGERPRINT = verified;
    await assert.rejects(f.invoke("retire"));
    assert.deepEqual(f.mutations(), []);
  }
  for (const patch of [{ GITHUB_RUN_ATTEMPT: "2" }, { GITHUB_RUN_ID: "23" }, { GITHUB_REF: "refs/heads/other" },
    { CONFIGURATION_MIGRATION: "rollback" }, { APPROVED_FINGERPRINT: "" }, { AZURE_TENANT_ID: "other" }]) {
    const f = retirementFixture();
    Object.assign(f.env, { APPROVED_FINGERPRINT: verified }, patch);
    await assert.rejects(f.invoke("retire"));
    assert.deepEqual(f.mutations(), []);
  }
  for (const f of [retirementFixture("prod"), retirementFixture()]) {
    f.env.APPROVED_FINGERPRINT = verified;
    if (f.env.TARGET_ENV === "dev") f.current[0].etag = "changed";
    await assert.rejects(f.invoke("retire"), /preview changed/);
    assert.deepEqual(f.mutations(), []);
  }
});
