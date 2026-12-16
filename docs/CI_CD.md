# CI/CD — AFC Demo

Bicep owns the Azure application infrastructure. GitHub Actions validates source, builds a release
once, accepts it in dev, and promotes the same artifacts to production. Terraform is not used.
These controls are repository implementation; environment/RBAC setup must be completed before the
new workflows can deploy. Nothing here authorizes an automatic PR merge.

## Next.js candidate lane (not a deployment)

The public migration adds a separate lane; **all existing `cd-dev`/`deploy`/`cd-prod`, SWA preview,
`smoke.sh`, `test:e2e` and `test:published` contracts below remain legacy Blazor/v1**.
Do not pass a Next.js image to those workflows or weaken their WASM checks.

Shared `validation.yml` now also builds/lints/type-checks Next.js, runs contract/reliability tests,
development and production-standalone browser journeys, and builds/runs Linux AMD64 containers.
This job has read-only repository permissions and no Azure login. SSR faults are injected with a
local HTTP upstream in front of the actual .NET mock API, not browser-only interception.
Keep the deployed Blazor nightly lane visible; a passing local Next.js suite does not repair or
replace a failing deployed nightly run.

`next-release.yml` is **manual only**, `publish=false` by default, and never deploys anything.
Its optional main-only publisher requires successful shared validation, a protected `next-release`
environment **with required reviewers**, and owner-provisioned OIDC/ACR build permissions.
It checks reviewers before Azure login, builds both API/frontend images for Linux AMD64, embeds
the source SHA in the frontend, locks both tags and emits `next-candidate/release.json`.
No candidate workflow has been invoked as part of this migration.

The v2 manifest has `version: 2`, `frontend: "nextjs"`, `appVersion`, `commit`, `runId`, `apiImage` and `webImage`.
Both images must be digests in the exact trusted ACR and expected repositories. It contains no
WASM checksum. `appVersion` must match the package at that exact source commit. Bind the candidate
to a successful exact main-branch source run:

```bash
# Files are from the same trusted run; use real values, not the illustrative placeholders.
node scripts/delivery.mjs verify-next-run source-run.json "$SOURCE_SHA" "$SOURCE_RUN"
node scripts/delivery.mjs verify-next artifacts/next-candidate "$SOURCE_SHA" "$ACR_LOGIN_SERVER" "$SOURCE_RUN"
```

`next-candidate` is **not** `verified-release`: it has not passed Azure readiness or deployed
acceptance. The separate `next-deploy.yml` implements dev acceptance.
It rechecks provenance, membership in main and the candidate's product version before cloud login;
deploys the exact two digests; checks latest-ready single revisions and actual ARM image values;
then runs version-aware SSR smoke and `npm run test:next:deployed`.
The same browser acceptance also runs against the Linux AMD64 production container in cloud-free CI.
Never change `SOURCE_REVISION` on a running old image to satisfy acceptance.
`next-prod.yml` promotes the retained dev-accepted digests, never a rebuild.

### Next.js Azure preparation and owner gate

The following code is compiled/mock-tested only; **no deployment, what-if, bootstrap or role grant
against live Azure was performed**:

1. `infra/next-web-identity.bicep`: bootstrap the stable frontend UAMI, without assuming a principal
   exists in advance.
2. `infra/next-web-access.bicep`: registry-scoped AcrPull using that resolved principal and the shared
   registry-only module. Adopt an existing exact assignment GUID; reject duplicates.
3. `infra/next-web.bicep`: frontend Container App alongside the existing API/environment, runtime
   origins, separate process probes, prod-only warm replica and SSR-content test/alert.
   SWA remains intact; legacy uptime checks are explicitly disabled on adoption.

The owner must first configure the protected publisher environment and narrowly scoped OIDC/RBAC.
The new environment needs `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`,
`ACR_NAME` and `ACR_LOGIN_SERVER`; do not grant it application-deploy or role-assignment rights
just to publish candidates. The `infra-dev` apply identity needs reviewed app-resource-group
permissions and registry-scoped permission to grant AcrPull; `dev` needs application-update and
registry-read permissions. Configure their environment variables separately.
Existing non-Next preview/apply wrappers still target the **legacy** template.

`scripts/next-infrastructure-parameters.sh` performs reads only, requires an explicit
`AZURE_SUBSCRIPTION_ID`, resolves an existing identity, adopts AcrPull GUIDs and preserves the
current frontend image during infrastructure changes. On a first image deployment it requires a
pinned `NEXT_WEB_IMAGE`. It does not create identities, roles, keys or containers.
`scripts/preview-next-infrastructure.sh <dev|prod> <identity|access|web> <private-output>` compiles
the selected template, uses **Provider** what-if validation, and invokes the conservative
coverage/fingerprint classifier. It requires `RESOURCE_OWNER`, `COST_CENTER`, and for access/web
`ACR_RESOURCE_ID`. Run only in an owner-approved private review context after permissions are ready.
`INDEXING_ENABLED` defaults to `false`; an explicit `true` is honored by the template only in
production, and football page metadata still requires non-demo source data.
Never upload its raw template/parameters/plan to this public repository's artifacts or logs.

Reproduce the exact preview privately for review. Each rollout phase uses protected `infra-dev`
jobs for preview and apply, checks required reviewers before login, retains only the fingerprint,
and freshly reproduces it before incremental apply. Raw summaries/templates/parameters/plans stay
in runner-private temporary files, never public artifacts. Changed/incomplete managed resources
fail closed. Unrelated `Ignore` results are excluded, while each declared resource still must be
covered by a Create, Modify or NoChange result. Bootstrap, registry access and web deployment are
separate invocations because the stable principal must exist before registry preview.

### First Next.js dev rollout and version history

Source integration and owner approval remain outstanding; none of these commands has deployed
Next.js to Azure as part of this change.

1. Review/integrate the migration PR through main protection. Confirm the new Next.js CI check's
   displayed context and require it alongside the documented build/browser checks.
2. Configure required reviewers/main-only policy on `next-release` (included in
   `scripts/setup-github.ps1`), its least-privilege publisher OIDC/ACR access, and the `infra-dev`/`dev`
   variables/permissions above. Inspect the repository's OIDC subject customization before creating
   federation; do not assume the default name-based subject. Workload OIDC is separate from the
   later customer Entra External ID setup.
3. Publish one main candidate and note its successful run ID:

   ```bash
   gh workflow run next-release.yml --ref main -f publish=true
   ```

4. Run each phase separately, waiting for completion and reviewing the private preview before
   approving apply. Use the same candidate run:

   ```bash
   gh workflow run next-deploy.yml --ref main -f source-run="$SOURCE_RUN" -f phase=identity
   gh workflow run next-deploy.yml --ref main -f source-run="$SOURCE_RUN" -f phase=access
   # Transfer dev API deployment ownership before core and web activation.
   gh variable set NEXT_DEV_ENABLED --repo Naytron/afc-demo --body true
   # Follow the cost controls and store migration procedure before switching endpoints.
   gh workflow run next-deploy.yml --ref main -f source-run="$SOURCE_RUN" -f phase=core
   gh workflow run next-deploy.yml --ref main -f source-run="$SOURCE_RUN" -f phase=web
   ```

`NEXT_DEV_ENABLED` is a **repository** variable, not an App Configuration feature flag.
When `true`, legacy `cd-dev` still validates main pushes but skips its build/deploy/acceptance lane.
Both core and web refuse to write without that ownership transfer, and both workflows share
the `cd-dev` concurrency group so an already-running legacy rollout cannot race it.
Next.js releases remain manual; setting this variable does not create automatic Next.js deployments.
Keep the legacy app/resources/artifacts intact. To resume legacy automatic deployment, explicitly
restore the matching legacy baseline and set the variable to `false`; never pass v2 artifacts to v1.

Only successful deployed acceptance retains `next-accepted-dev` for 90 days. A separate,
non-Azure history job then creates an immutable `v<appVersion>` source tag and a permanent
`next-dev` GitHub deployment receipt containing both digests, source run/SHA, acceptance-run link
and actual site/API URLs. It marks that receipt successful only after acceptance. Reusing the
same tag for another commit fails before rollout; bump the version instead. History failures are
visible and do not roll back an already-accepted application automatically.
**No GitHub Release is published:** even a prerelease would trigger the existing production
release workflow.

### Next.js production promotion

The separate manual `next-prod.yml` requires main, protected `prod` and `infra-prod` environments,
and a successful `next-deploy.yml` run containing `next-accepted-dev`. It verifies that run and the
original successful candidate run, checks both source commits are in main, and compares the entire
accepted manifest to the candidate. Every job re-verifies the same manifest fingerprint. It does
not rebuild images or use the legacy production workflow.

First-time production needs an API identity before the private registry and application resources
can be deployed. On an empty production resource group, run the following phases in order with the
same accepted dev run ID; review and approve each infrastructure preview and apply:

```bash
gh workflow run next-prod.yml --ref main -f dev-run="$DEV_RUN" -f phase=api-identity
gh workflow run next-prod.yml --ref main -f dev-run="$DEV_RUN" -f phase=api-access
# Transfer production API deployment ownership before creating or modifying the API.
gh variable set NEXT_PROD_ENABLED --repo Naytron/afc-demo --body true
gh workflow run next-prod.yml --ref main -f dev-run="$DEV_RUN" -f phase=core
gh workflow run next-prod.yml --ref main -f dev-run="$DEV_RUN" -f phase=identity
gh workflow run next-prod.yml --ref main -f dev-run="$DEV_RUN" -f phase=access
gh workflow run next-prod.yml --ref main -f dev-run="$DEV_RUN" -f phase=web
```

Wait for each phase to finish successfully before starting the next. The API user-assigned identity
is used for registry pull and runtime Azure credentials, avoiding a system-assigned identity
bootstrap cycle. The core phase refuses to bootstrap without its existing AcrPull assignment.
Existing system-assigned APIs retain their identity and do not need the first two phases; APIs
with unexpected or additional identities fail closed rather than being migrated. Infrastructure
is applied from the reviewed workflow revision on main, not from an older image's source revision.
The existing Blazor resources in other environments are not modified.
`NEXT_PROD_ENABLED` is a repository variable that disables the legacy production deployment lane;
both lanes share the `cd-prod` concurrency group to prevent competing API updates. To restore
legacy ownership, first review and restore its compatible baseline, then explicitly set it to `false`.

The `infra-prod` identity requires reviewed resource-group deployment permissions, the necessary
scoped role-assignment permissions, registry-scoped AcrPull assignment permissions, and permission
to create the registry resource group's nested deployment. The `prod` identity requires application
update, registry read, and App Configuration data access. Both environments must retain required
reviewers and main-only branch protection. Verify their OIDC subjects and permissions before running;
identity existence alone does not grant access. Preview and apply use an explicit subscription,
retain only a fingerprint, and reject a changed or incomplete what-if. Review the detailed what-if
in an approved private context before authorizing apply.

The web phase preserves existing configuration values, seeds safe demo defaults where absent,
activates both accepted digests, checks the latest ready revisions, and runs SSR and browser
acceptance against the candidate source. Only then does it record a `next-prod` GitHub deployment
with the dev acceptance link and both image digests. A history failure does not roll back an already
activated site. Azure RBAC propagation can require retrying a failed phase; do not skip its checks.
Production provisioning and warm replicas incur Azure costs. Retain the accepted artifact and both
locked digests for rollback; image rollback does not automatically undo infrastructure changes.

Before a new source candidate, document its version under a matching `CHANGELOG.md` heading, then:

```bash
npm version <next-semver> --workspace afc-web-next --no-git-tag-version
```

The version lifecycle hook updates the linked README source badge and rejects a missing changelog
entry or ambiguous badge. Commit package/lock/changelog/README together. The public
`/release-version.json` exposes the build's product version and embedded commit.
README workflow/deployment/tag badges link to their evidence and update from GitHub after runs.
The tag badge is the highest accepted semantic version, not a live image probe or rollback
indicator; follow the latest deployment receipt for a rollback's accepted version and exact digests.

The new generated ACA hostname requires no domain purchase but cannot inherit the old SWA default
hostname. Retain the old app and explicit rollback links. Prod warm capacity and the two-location
Standard SSR test incur ongoing costs. Core and prod web deployments require an enabled
`ALERT_ACTION_GROUP_ID`. Customer Entra and real football credentials
are independent later activation gates; see [owner instructions](../SETUP.md#manual-entra-checklist-owner-action).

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

Dev deployment has a direct dependency on all shared validation jobs, not a race with independent
CI or a `workflow_run` that might select another commit. Any failed, cancelled or skipped validation
prevents a release build. Production additionally verifies the source run event, workflow path,
main branch, exact SHA, successful conclusion and membership in main history.

Configure main protection to require `CI validation / build-test`, `CI validation / e2e`, and the
displayed Next.js candidate job context.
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
instead of being silently consolidated. Before what-if, check that the selected subscription is
`Enabled`; a successful OIDC login alone does not establish this. The API inventory determines
existence only. `az containerapp show` reads the named app's identity, image and configuration
endpoint together. A failed or incomplete read never authorizes bootstrap or identity migration.
Only an absent production API can use the candidate image with its pre-provisioned identity and
registry access. Dev requires the existing system-assigned principal.

Any Create/Modify requires `infra-dev` or `infra-prod` approval. NoChange skips apply. Immediately
before apply, a fresh what-if must match the approved change fingerprint, including changed property
values, compiled template and effective parameters. Deletes, unsupported changes, incomplete previews
and permission failures stop deployment. `Ignore` results for resources outside the deployment are
excluded even when they share a declared resource type; every declared resource must still appear as
Create, Modify or NoChange. Only the exact compiled availability guards are resolved from explicit
environment and legacy-inventory inputs. Other conditions, linked templates, dynamic types and
resource loops fail closed.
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

Production infrastructure remains deferred until platform bootstrap is complete. PR and drift
previews always cover dev; they include prod only when the repository variable
`PROD_INFRA_ENABLED=true`. With the variable unset or `false`, the scope job explicitly reports
that no production what-if ran; this is not production acceptance evidence. An invalid value fails
the scope job. Shared CI still compiles both environments' templates and parameters.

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
export ALERT_ACTION_GROUP_ID="$(gh variable get ALERT_ACTION_GROUP_ID --env "$TARGET_ENV")"
# During migration only, match the reviewed CONFIGURATION_MIGRATION environment value too.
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
| `retire-dev`, `retire-prod` | Personal repository owner only, protected branch | Matching `:environment:retire-dev` / `:environment:retire-prod` |

Configure **each non-retirement environment** with `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
`AZURE_SUBSCRIPTION_ID`, `ACR_NAME`, `ACR_LOGIN_SERVER`, `ACR_RESOURCE_ID`, `RESOURCE_OWNER`,
and `COST_CENTER`. Create matching federated credentials in Azure (GitHub issuer,
`api://AzureADTokenExchange` audience). No cloud credentials belong in repository secrets.
Check the repository's actual OIDC subject configuration before creating credentials:
`gh api repos/Naytron/afc-demo/actions/oidc/customization/sub`. This repository currently uses
immutable owner/repository IDs in its prefix; append the appropriate suffix above to the returned
`sub_claim_prefix`, not the legacy `repo:Naytron/afc-demo` prefix.
The workflows also check for required reviewers before protected writes, so an accidentally
auto-created bare environment fails closed.

Set `ALERT_ACTION_GROUP_ID` in each release and matching infrastructure/preview environment to
the same enabled action group in that subscription. Grant scoped group read access and budget
read access for discovery; apply also needs budget write in the target resource group. Verify
receiver delivery before rollout. Missing, disabled or inaccessible groups block core preview
and apply and production web deployment. See [cost controls](#cost-controls-and-store-migration).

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

After production bootstrap, set `PROD_INFRA_ENABLED=true` as a repository variable and dispatch
`infrastructure-preview` from main. Approve `preview-prod` and require its successful result before
attempting promotion. The production promotion workflow fails before provenance or cloud access
while this variable is unset, `false` or invalid. Enabling it does not provision resources, satisfy
reviewer gates or bypass the existing managed-identity, private-image and fresh-plan checks.

### Cost controls and store migration

1. **Owner prerequisite:** create a $60 monthly subscription budget in Cost Management covering
   all resource groups. Configure actual and forecast alerts at $30/$48/$60, splitting into two
   budgets if necessary. Verify offer support, currency, credit reset date, remaining balance and
   a test notification. Do not grant subscription write to CI. Core Bicep manages two matching
   budgets per RG (actual / forecast, not additive), 50/80/100% of $10 dev or $45 prod. Check
   expiration and renew before expiry. Forecasting needs usage history. Alerts may lag, never
   stop spend, and cannot prevent the $150 credit shutdown.
2. **Prepare first in dev.** With `CONFIGURATION_MIGRATION` unset (`preserve`), use the protected
   core phase or legacy core deployment while it owns the environment. Preview keeps the existing
   API endpoint and image and creates `afc-appconfig-<env>-v2` on Developer with distinct scoped
   assignments. New environments without a legacy store use v2 directly. The dev core phase
   invokes the same core preview/apply scripts as prod, not the frontend template. It uses
   `next-plan.signature` and the verified candidate API digest as the bootstrap image.
3. **Owner verification:** Standard cannot downgrade in place. Freeze operator writes; in a private
   authorized context copy all keys and labels, flag definitions and states, content types, tags,
   sentinel and Key Vault references (never resolve secrets); restore locks. Compare both stores
   for parity, verify managed identity reads and release-owner access, and check the new store's
   request limits. Do not put exports or values in logs, plans or artifacts. The preview identity
   checks the target tier and assignments, **not data parity**.
4. **Cut over** only after verification: set `CONFIGURATION_MIGRATION=verified` in matching release,
   preview and infra environments and run a separate reviewed core deployment. Confirm the endpoint,
   `status: ok`, expected `/api/configuration`, flag/provider behavior and smoke/browser acceptance.
   Seeding and operator scripts read the configured API endpoint, not a hardcoded store. Clear the
   override when stable. For rollback freeze writes, reconcile any new changes back to Standard,
   confirm its access, set `CONFIGURATION_MIGRATION=rollback` and repeat the approved core and
   acceptance checks. Clear the override. Keep both stores and access intact until the
   [protected retirement](#retire-standard-after-cutover) below; both stores are billable until then.
5. **Check both core and web phases.** Incremental deployment does not delete omitted tests.
   Existing configuration test/alert pairs and the dev SSR pair are discovered and disabled;
   incomplete pairs require reconciliation. Verify no dev synthetic traffic prevents scale-to-zero.
   In prod confirm the remaining SSR test checks `The Trophy Cabinet` every five minutes from two
   locations and pages on both failing. A successful page is not proof of configuration freshness.
   Verify app memory, cold starts, logs and disabled monitor state before closing the rollout.
   Review the [cost model and cap risks](ADR/0003-azure-credit-envelope.md) against actual spend.

### Retire Standard after cutover

Only after merge and rollout, **verify dev first**, then retire dev. Repeat independently after
the production rollout. Never use a workstation login, work tenant, ordinary deployment or Bicep
what-if to delete a store. Skip this workflow for new environments that never had Standard.

**Owner setup** (one time, before dispatch):

- Pin the project's personal tenant and subscription GUIDs in repository variables
  `AFC_PERSONAL_TENANT_ID` and `AFC_PERSONAL_SUBSCRIPTION_ID`. In both `infra-<env>` and
  `retire-<env>` set matching `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` and `ACR_LOGIN_SERVER`.
  Clear `CONFIGURATION_MIGRATION` everywhere. Keep `NEXT_DEV_ENABLED=true` for dev;
  production requires `NEXT_PROD_ENABLED=true` and `PROD_INFRA_ENABLED=true`.
- Use the protected environments from `scripts/setup-github.ps1`. Federate a separate
  `RETIREMENT_READER_CLIENT_ID` on `infra-<env>` and `RETIREMENT_CLIENT_ID` on `retire-<env>`.
  Grant both identities resource read on just the two Container Apps and both configuration
  stores, plus App Configuration Data Reader on both stores. Only the second identity needs
  `Microsoft.AppConfiguration/configurationStores/delete`, scoped **only** to the old
  `rg-afc-<env>/afc-appconfig-<env>` resource. No purge, key listing or data writes.
  Use a separate identity per environment and no other federated subjects for the delete role.

1. Finish the Next.js web rollout and record a successful `next-<env>` deployment. Keep operator
   and configuration writes frozen, including during approval. Reconcile any seeding changes
   privately. Dispatch **Verify cutover and retire Standard App Configuration** from `main`,
   choosing only `dev` or `prod`. It shares that environment's deployment concurrency lock.
2. Approve the `infra-<env>` read-only preview. It checks the latest successful deployment,
   origins, digests, single latest-ready revisions and API binding to `afc-appconfig-<env>-v2`.
   It compares both live stores across all labels, flags, reference values, content types,
   tags and locks without resolving secrets. It requires healthy, non-degraded startup and
   matching runtime environment, display name, test value and authentication state. It runs
   `scripts/smoke-next.mjs` and `npm run test:next:deployed` against this deployment and
   rechecks state. No restart or configuration export is performed. Only the proposed
   Standard store name and a run-bound fingerprint are published.
3. Review the summary and end the rollback window **only** by explicitly approving
   `retire-<env>` as the repository owner. Rejection or cancellation preserves rollback;
   cancel before running a rollback deployment. Never bypass protection. The job checks
   the run's owner approval, personal scope, latest deployment, live health and parity again.
   A changed main commit, store creation date, key ETag, configuration, endpoint or revision
   invalidates the preview. On failure investigate and dispatch a fresh run; reruns are refused.
4. With an exact match the job soft-deletes only that environment's Standard store with
   retention enabled. Do not purge it. Confirm the result before releasing the write freeze
   and removing temporary identity grants. After deletion, `rollback` requires owner-led
   recovery and access verification first; never assume a failed delete response means the
   store still exists. Do not reuse dev evidence for prod.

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
npm run build:next
npm run check:next
npm run test:next:unit
npm run test:next
npm run test:next:production
npm run test:next:container
bash tests/scripts/configuration.test.sh
bash tests/scripts/infrastructure.test.sh
bash tests/scripts/next-infrastructure.test.sh
bash tests/scripts/smoke.test.sh
dotnet build afc-demo.slnx --configuration Release
dotnet test afc-demo.slnx --configuration Release --no-build
npm run test:e2e
npm run test:published
az bicep build --file infra/main.bicep
az bicep build --file infra/next-web-identity.bicep
az bicep build --file infra/next-web-access.bicep
az bicep build --file infra/next-web.bicep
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
