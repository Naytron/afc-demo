# CI/CD — AFC Demo

Bicep owns the Azure application infrastructure. GitHub Actions validates source, builds a release
once, accepts it in dev, and promotes the same artifacts to production. Terraform is not used.
These controls are repository implementation; environment/RBAC setup must be completed before the
new workflows can deploy. Nothing here authorizes an automatic PR merge.

## 1. Validation and release gates

| Workflow | Trigger | Responsibility |
| --- | --- | --- |
| `ci.yml` | PR, main push | Calls shared `validation.yml` |
| `validation.yml` | Reusable workflow | Release build, unit/component tests, delivery/configuration tests, Bicep/parameter compilation, Markdown lint, local and published browser tests |
| `cd-dev.yml` | Main push | Calls validation first; only then builds, previews/applies infrastructure, deploys and accepts the release |
| `deploy.yml` | Reusable workflow | Verifies artifacts, previews infrastructure, gates changes, deploys image/config/frontend and smoke-tests |
| `cd-prod.yml` | Published release, manual dispatch | Requires a successful main-push dev run and its verified artifacts; never rebuilds |
| `infrastructure-preview.yml` | Relevant PR, weekly Monday schedule, manual dispatch | Approved dev/prod what-if previews; scheduled drift fails the run; never applies |
| `e2e.yml` | PR, nightly | Supplementary deployed frontend preview against dev API |
| `manual-test.yml` | Manual dispatch | Existing ad-hoc smoke/API/browser harness |
| `docs-lint.yml` | Documentation changes | Supplementary Markdown lint |

Dev deployment has a direct dependency on both shared validation jobs, not a race with independent
CI or a `workflow_run` that might select another commit. Any failed, cancelled or skipped validation
prevents a release build. Production additionally verifies the source run event, workflow path,
main branch, exact SHA, successful conclusion and membership in main history.

Configure main protection to require `CI validation / build-test` and `CI validation / e2e`.
Check the actual displayed contexts on the first PR before updating protection if GitHub naming
changes. Documentation lint is included in the always-running shared validation gate, avoiding a
required path-filtered check that never starts.

## 2. Build once, promote without rebuilding

After validation, dev builds one API image in the shared ACR and one neutral frontend archive.
The image tag includes commit/run/attempt, is write/delete locked, and deployments use its immutable
`sha256` digest. `candidate` contains `web.tar.gz` and `release.json` (commit, source run, image
digest, frontend checksum). The same source SHA supplies Bicep and deployment scripts.

Dev must finish infrastructure approval/apply, deployment, latest-ready-revision verification,
smoke tests and deployed Playwright journeys before uploading `verified-release`. Production
downloads that exact bundle, verifies its checksum/provenance, confirms the image exists in the
configured registry, and deploys without `dotnet publish` or `az acr build`.
Smoke checks also require a public release marker matching the expected commit and archive checksum, so a stale frontend
deployment cannot satisfy acceptance merely by rendering the previous dashboard.

Frontend binaries/assets are identical across environments. A separate, public
`deployment-config.json` contains only `ApiBaseUrl`, read from that environment's App Configuration
after publish. It is excluded from build artifacts and served with `Cache-Control: no-store`.
Production startup fails visibly if the file is missing, malformed or insecure; it never silently
calls localhost. Authentication metadata is still loaded from the API. Local development continues
using `appsettings.json`.

Run production promotion from **main**, supplying the successful dev run ID:

```bash
gh workflow run cd-prod.yml --ref main -f dev-run-id=<successful-dev-run-id>
```

Published releases resolve a successful dev run at the tag's exact commit. GitHub environment
branch/tag rules must explicitly permit the release tags if this trigger is used; the default
protected-branch-only setup supports main dispatch and intentionally does not broaden tag access.
Release events do not deploy untested release commits.

Artifacts expire after 90 days; preview/browser evidence after 7 days. Promote within that window.
Preserve locked ACR digests for supported rollback releases. Expired/missing artifacts or images
fail promotion; do not rebuild under an old release identifier. Roll back application code by
promoting a retained successful run compatible with current schemas. Review infrastructure rollback
separately; old Bicep is also previewed and cannot silently undo stateful changes.

## 3. Infrastructure review and drift

PR previews run only for same-repository PRs and behind protected `preview-dev`/`preview-prod`
environments. Never use `pull_request_target` to run proposed code with cloud permissions.
Review the proposed workflow/scripts before approving those environments.

Each release previews the exact source Bicep in incremental mode. The currently deployed API image
is used for infrastructure planning/apply; the application step exclusively owns image updates.
This also keeps scheduled drift reports from treating every intentional image release as drift.
Existing CLI-created RBAC GUIDs are discovered and adopted; duplicate exact-scope assignments fail
instead of being silently consolidated. The existing API identity is resolved before what-if so
role-assignment names are known during planning; a missing identity fails until bootstrap.

Any Create/Modify requires `infra-dev` or `infra-prod` approval. NoChange skips apply. Immediately
before apply, a fresh what-if must match the approved change fingerprint, including changed property
values, compiled template and effective parameters. Deletes, unsupported changes, incomplete previews
and permission failures stop deployment. An `Ignore` is allowed only for a resource type absent from all
statically enumerated inline templates; every declared resource must appear as Create, Modify or
NoChange. Linked templates, dynamic types, conditional resources and resource loops fail closed.
Investigate provider expansion limits or noisy diffs rather than bypassing the gate.
No Complete-mode deployment or automatic drift remediation is provided.

The repository is public: never upload raw what-if results, parameters or compiled templates as Actions
artifacts. Release previews publish only the current image reference and fingerprint; logs show resource
IDs/change types and the fingerprint. A fingerprint is not encryption and can reveal guessable inputs;
never put secrets in template parameters. Reviewers must reproduce the preview locally with authorized
Azure access and inspect the raw output privately before approving. What-if is not an absolute guarantee
against a provider replacement; carefully review stateful-resource changes.

Weekly drift uses the same protected preview environments, reports differences by failing the run,
and does not upload raw evidence. Configure GitHub Actions notifications for failed runs.
Scheduled runs can wait for approval and do not promise unattended real-time drift detection.

### Reviewing a release preview

Before approving `infra-dev` or `infra-prod`, use an isolated checkout of the exact source SHA from
the release run. Authenticate `gh` and Azure CLI with authorized accounts, then set `TARGET_ENV`
(`dev` or `prod`) and `RUN_ID` to the release workflow run. These commands create private local files;
do not paste their contents into GitHub:

Use the Bicep CLI version printed in the release preview log, because compiler versions can change
the compiled template and therefore its fingerprint.

```bash
export TARGET_ENV=dev RUN_ID=123456 # Replace with the release run ID.
export AZURE_SUBSCRIPTION_ID="$(gh variable get AZURE_SUBSCRIPTION_ID --env "$TARGET_ENV")"
export ACR_RESOURCE_ID="$(gh variable get ACR_RESOURCE_ID --env "$TARGET_ENV")"
export RESOURCE_OWNER="$(gh variable get RESOURCE_OWNER --env "$TARGET_ENV")"
export COST_CENTER="$(gh variable get COST_CENTER --env "$TARGET_ENV")"
az() { command az "$@" --subscription "$AZURE_SUBSCRIPTION_ID"; }
export -f az
review_dir="$(mktemp -d)"
gh run download "$RUN_ID" --name "infrastructure-$TARGET_ENV" --dir "$review_dir"
bash scripts/preview-infrastructure.sh "$TARGET_ENV" "$(cat "$review_dir/what-if.json.image")" "$review_dir/local.json"
cmp "$review_dir/local.json.signature" "$review_dir/what-if.json.signature"
```

Inspect `local.json`, `local.json.template.json`, and `local.json.compiled-parameters.json` privately,
especially stateful resources and role assignments. Approve only if `cmp` succeeds and the changes
are acceptable; otherwise obtain a new preview. The apply job independently repeats the fingerprint
check and fails if anything changes after approval. Remove the local review directory securely when done.
For PR/drift previews, use the same source and environment variables and `ProviderNoRbac` as the fourth
script argument; compare the printed fingerprint with the run log. These preview jobs have no artifact.

## 4. Environment and identity setup

Run `scripts/setup-github.ps1 -Repo Naytron/afc-demo -ProdReviewers @("Naytron")` with PowerShell and
repository-admin access; use `-WhatIf` first. The script fails rather than downgrading protection
when the GitHub plan rejects reviewers. It creates:

| Environment | Protection | OIDC subject suffix |
| --- | --- | --- |
| `dev` | Main release workflow | `:environment:dev` |
| `prod` | Required reviewers, protected branch | `:environment:prod` |
| `infra-dev`, `infra-prod` | Required reviewers, protected branch | Matching `:environment:infra-dev` / `:environment:infra-prod` |
| `preview-dev`, `preview-prod` | Required reviewers, reviewed PR/default-branch code | Matching `:environment:preview-dev` / `:environment:preview-prod` |

Configure **each environment** with `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
`AZURE_SUBSCRIPTION_ID`, `ACR_NAME`, `ACR_LOGIN_SERVER`, `ACR_RESOURCE_ID`, `RESOURCE_OWNER`,
and `COST_CENTER`. Create matching federated credentials in Azure (GitHub issuer,
`api://AzureADTokenExchange` audience). No cloud credentials belong in repository secrets.
Check the repository's actual OIDC subject configuration before creating credentials:
`gh api repos/Naytron/afc-demo/actions/oidc/customization/sub`. This repository currently uses
immutable owner/repository IDs in its prefix; append the appropriate suffix above to the returned
`sub_claim_prefix`, not the legacy `repo:Naytron/afc-demo` prefix.
The workflows also check for required reviewers before protected writes, so an accidentally
auto-created bare environment fails closed.

Optionally set `ALERT_ACTION_GROUP_ID` in the release and matching infrastructure/preview environments
to the same existing Azure Monitor action group ID. Bicep adds a three-region Standard availability
test of `/api/configuration` every five minutes and a severity-2 alert when two locations fail.
Without an action group, alerts are visible in Azure but **no email or paging is configured**.
Standard availability tests and keeping one dev API replica warm incur additional Azure charges.
Use the same variable when reproducing a plan locally:
`export ALERT_ACTION_GROUP_ID="$(gh variable get ALERT_ACTION_GROUP_ID --env "$TARGET_ENV")"`
(omit it if no action group is configured).

Existing `afc-gh-dev`/`afc-gh-prod` identities remain the App Configuration data owners. Infrastructure
identities need deployment/resource permissions on the environment RG, scoped role-assignment write
access for declared roles, and nested-deployment/role permissions on the shared registry RG.
Preview identities need provider reads and what-if validation permissions on both scopes. Azure
PR/drift previews use `ProviderNoRbac`, which performs provider validation while checking resource
read rather than full deployment permissions. What-if also needs deployment-operation permissions;
verify those independently and do not assume Reader alone is sufficient. Release previews and
rechecks use full `Provider` validation and require deployment permissions. Use dedicated identities
and reviewed-environment approval; never expose privileged credentials to unapproved PRs.

Application release identities need ACR build/push for dev builds, registry read, Container App
image-update access, App Configuration data access, Cosmos endpoint read and SWA deployment-token
retrieval. Separate these from infrastructure privileges where feasible. Grant bootstrap permissions
administratively, not from PR workflows; minimize scopes and avoid subscription-wide Owner.
The existing RGs, shared ACR and GitHub identities are platform prerequisites, not recreated here.

On a brand-new environment, bootstrap the API managed identity/registry pull role before its first
private-image activation. The main template adopts and maintains that role thereafter. Initial
provisioning is an approved platform operation, not a bypass around the release gate.

## 5. Ownership boundaries

| Surface | Owner |
| --- | --- |
| Azure hosting, monitoring, Cosmos schema/container, Key Vault and runtime access roles | Bicep |
| Shared ACR resource and GitHub/OIDC identity bootstrap | Platform administrator |
| API image revision, frontend archive, public deployment configuration | Application release |
| Resource-derived API/Cosmos endpoints in App Configuration | Configuration script, refreshed on release |
| Provider choice, season, authentication registration and feature flags | Operator; seeds preserve existing values |
| Provider credentials and other secrets | Key Vault; never frontend, artifacts or ordinary config values |

App Configuration seeding is idempotent: missing defaults are initialized, existing operator settings
and feature flags are retained, and resource-derived endpoints are refreshed. Infrastructure roles
are no longer created imperatively in application deployment steps.

## 6. Regression commands

```bash
npm ci
npm run test:delivery
bash tests/scripts/configuration.test.sh
bash tests/scripts/infrastructure.test.sh
bash tests/scripts/smoke.test.sh
dotnet build afc-demo.slnx --configuration Release
dotnet test afc-demo.slnx --configuration Release --no-build
npm run test:e2e
npm run test:published
az bicep build --file infra/main.bicep
az bicep build-params --file infra/params.dev.bicepparam
az bicep build-params --file infra/params.prod.bicepparam
npx --yes markdownlint-cli2
```

Delivery tests cover the job graph, provenance/checksums/digests, approval protection, drift behavior,
changed-preview rejection and adoption of existing RBAC GUIDs. Published browser tests exercise the
actual Release WASM artifact with separate configuration, including fail-closed startup.
Local tests do not prove Azure permissions, GitHub approval enforcement or provider what-if behavior;
verify those through the first protected workflow run after setup.

## 7. Repository governance

Keep external actions pinned to full commit SHAs. Grant `id-token: write` only to cloud jobs;
validation uses read-only repository permissions. Keep code-owner review, conversation resolution,
no force pushes and no deletions on main. Required checks/reviews apply before human merge.
Self-hosted runners, when introduced for private network access, must be restricted to trusted
repositories/branches; use GitHub-hosted runners for ordinary validation.

Agent-generated transfer-news content remains draft/editorial-review work, not deployment approval.
Dependabot, secret scanning, push protection and any future CodeQL workflow supplement these gates;
do not claim a check is required until that workflow actually exists and has run.
