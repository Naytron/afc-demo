import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { analyzeWhatIf, publicConfiguration, requireReviewers, validateNextRun, validateRun, verifyBundle, verifyNextRelease } from "../../scripts/delivery.mjs";

const sha = "a".repeat(40);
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
    version: 2, frontend: "nextjs", commit: sha, apiImage: image,
    webImage: `registry.azurecr.io/afc-web-next@sha256:${"c".repeat(64)}`, runId: "123",
  };
  assert.equal(verifyNextRelease(manifest, sha, "registry.azurecr.io", "123"), manifest);
  for (const patch of [
    { version: 1 }, { frontend: "blazor" }, { commit: "d".repeat(40) }, { runId: "124" }, { runId: 123 },
    { apiImage: image.replace("registry.", "foreign.") }, { webImage: image },
    { webImage: "registry.azurecr.io/afc-web-next:latest" }, { webImage: undefined },
    { webImage: manifest.webImage + "/extra" },
  ]) assert.throws(() => verifyNextRelease({ ...manifest, ...patch }, sha, "registry.azurecr.io", "123"));
  assert.throws(() => verifyNextRelease(manifest, sha, "foreign.azurecr.io", "123"));
  assert.throws(() => verifyNextRelease(manifest, sha, "registryXazurecrXio", "123"));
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
  for (const changeType of ["Delete", "Ignore", "Unsupported", "Deploy", "unknown"]) {
    assert.throws(() => analyzeWhatIf({ status: "Succeeded", changes: [{ resourceId, changeType }] }, template));
  }
  for (const result of [{}, { status: "Failed", changes: [] }, { status: "Succeeded" },
    { status: "Succeeded", changes: [], error: { message: "Denied" } },
    { status: "Succeeded", changes: [], diagnostics: [{ message: "truncated" }] },
    { status: "Succeeded", changes: [], potentialChanges: [{ message: "unknown" }] }]) {
    assert.throws(() => analyzeWhatIf(result, emptyTemplate));
  }
});

test("what-if permits only ignored types absent from fully enumerated templates", () => {
  const ignored = "/subscriptions/test/resourceGroups/dev/providers/Microsoft.ManagedIdentity/userAssignedIdentities/other";
  const result = { status: "Succeeded", changes: [
    { resourceId, changeType: "NoChange" }, { resourceId: ignored, changeType: "Ignore" }
  ] };
  assert.equal(analyzeWhatIf(result, template).changed, false);
  assert.throws(() => analyzeWhatIf(result, { resources: [...template.resources,
    { type: "Microsoft.ManagedIdentity/userAssignedIdentities" }] }));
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

test("all new delivery workflow actions are SHA pinned and credential permissions stay out of validation", () => {
  for (const name of ["ci", "validation", "cd-dev", "cd-prod", "deploy", "infrastructure-preview", "next-release"]) {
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
  assert.doesNotMatch(setup, /Creating a bare|prod.*-Body @\{\}/);
});
