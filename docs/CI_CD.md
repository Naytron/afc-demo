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
instead of being silently consolidated.

Any Create/Modify requires `infra-dev` or `infra-prod` approval. NoChange skips apply. Immediately
before apply, a fresh what-if must match the approved change signature, including changed property
values. Deletes, ignored/unsupported changes, incomplete previews and permission failures stop
deployment. Investigate provider expansion limits or noisy diffs rather than bypassing the gate.
No Complete-mode deployment or automatic drift remediation is provided.

Preview artifacts may contain infrastructure details and provider-returned sensitive values.
They are **not** posted to PR comments or echoed as full payloads. Restrict repository Actions/artifact
access and retain them briefly. Reviewer logs show only resource IDs/change types. What-if is not
an absolute guarantee against a provider replacement; carefully review stateful-resource changes.

Weekly drift uses the same protected preview environments, reports differences by failing the run,
and uploads evidence even on failure. Configure GitHub Actions notifications for failed runs.
Scheduled runs can wait for approval and do not promise unattended real-time drift detection.

## 4. Environment and identity setup

Run `scripts/setup-github.ps1 -Repo Naytron/afc-demo -ProdReviewers @("Naytron")` with PowerShell and
repository-admin access; use `-WhatIf` first. The script fails rather than downgrading protection
when the GitHub plan rejects reviewers. It creates:

| Environment | Protection | OIDC subject |
| --- | --- | --- |
| `dev` | Main release workflow | `repo:Naytron/afc-demo:environment:dev` |
| `prod` | Required reviewers, protected branch | `repo:Naytron/afc-demo:environment:prod` |
| `infra-dev`, `infra-prod` | Required reviewers, protected branch | Matching `environment:infra-dev` / `environment:infra-prod` |
| `preview-dev`, `preview-prod` | Required reviewers, reviewed PR/default-branch code | Matching `environment:preview-dev` / `environment:preview-prod` |

Configure **each environment** with `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
`AZURE_SUBSCRIPTION_ID`, `ACR_NAME`, `ACR_LOGIN_SERVER`, `ACR_RESOURCE_ID`, `RESOURCE_OWNER`,
and `COST_CENTER`. Create matching federated credentials in Azure (GitHub issuer,
`api://AzureADTokenExchange` audience). No cloud credentials belong in repository secrets.
The workflows also check for required reviewers before protected writes, so an accidentally
auto-created bare environment fails closed.

Existing `afc-gh-dev`/`afc-gh-prod` identities remain the App Configuration data owners. Infrastructure
identities need deployment/resource permissions on the environment RG, scoped role-assignment write
access for declared roles, and nested-deployment/role permissions on the shared registry RG.
Preview identities need provider reads and what-if validation permissions on both scopes. Azure
what-if can require the same resource/deployment permissions as apply; **do not assume Reader is
sufficient or advertise the identity as read-only**. Use dedicated identities and reviewed-environment
approval to bound this authority; never expose it to unapproved PRs.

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
