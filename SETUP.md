# Setup — AFC Demo

How to prepare a machine for local development and how each environment is provisioned. Stage 1 is available locally with mock data. This guide describes the prerequisites for the local
baseline and later cloud stages.

**Returning to identity setup?** The [manual Entra checklist](#manual-entra-checklist-owner-action)
is below. Sign-in can stay disabled while the public football API is developed and verified.

---

## 1. Prerequisites (local)

| Tool | Purpose | Notes |
| --- | --- | --- |
| **.NET SDK** (latest LTS) | Build/run C# app + Aspire | `dotnet --info` to verify |
| **.NET Aspire packages** | Local orchestration | Restored from NuGet with the solution |
| **Docker Desktop** | Production-container verification; later Cosmos emulator | Required for `test:next:container`, not ordinary mock development |
| **Node.js 24 LTS** | Next.js and Playwright | Matches the pinned workspace and CI |
| **Azure CLI** | Cloud interaction | `az login` |
| **Bicep CLI** | IaC (Stage 2+) | `az bicep install` |
| **GitHub CLI** (optional) | Repo/workflow ops | `gh auth login` |

> A **mock football data provider** is included so Stage 1 runs with **no external keys**.

---

## 2. Run locally (Stage 1+)

```bash
# from the repo root; no Azure login, tenant, provider key or domain required
npm ci --ignore-scripts
dotnet restore afc-demo.slnx
dotnet run --project ./src/afc-apphost      # .NET Aspire AppHost
```

The Aspire dashboard composes Next.js on <http://localhost:5183> and the .NET API on
<http://localhost:5181>. Keep sign-in unavailable. For separate terminals, use
`dotnet run --project src/afc-api` and `npm run dev:next`.
Keep Aspire (or both separate-terminal processes) running while browsing. Browser-test servers
are temporary and stop with the suite; opening a localhost link does not start the application.
The legacy Blazor rollback/reference host still runs with `dotnet run --project src/afc-web-host`
on 5182; it is no longer the default Aspire frontend.

For local production execution, run `npm run build:next`, then
`API_BASE_URL=http://localhost:5181 SITE_ORIGIN=http://localhost:5183 PORT=5183 npm run start:next`.
The build is environment-neutral. The root build command stages public/static assets into the
monorepo standalone output; do not substitute `next start` for the standalone server.

| Server runtime setting | Ownership / default |
| --- | --- |
| `API_BASE_URL` | Existing .NET API origin; local default 5181, required in production |
| `SITE_ORIGIN` | Trusted public origin for canonical/SEO URLs; local default 5183, required in production |
| `APP_ENVIRONMENT` | Hosting environment label; `prod` is necessary but insufficient for indexing |
| `INDEXING_ENABLED` | Explicit opt-in `true`; otherwise noindex, including the prepared Azure template |

Origins require HTTPS except HTTP loopback for local/container verification. Do not set browser
`NEXT_PUBLIC_*` API URLs, use request Host for canonicals, or put credentials in these values.
Invalid production origins make `/health` return 503. An unavailable upstream does **not** make
the frontend process unready; football pages show explicit errors and retry while monitoring
checks actual SSR football content. Provider/demo metadata additionally prevents demo-page indexing.

### Configuration & secrets (local)

- Non-secret config + feature flags: local `appsettings.json` / `appsettings.Development.json`
  fallback (`trophy-screen` and `lineup-notification` ON). The home page displays the configured
  environment and `Application:TestValue` so configuration loading is visible.
- Secrets: **user‑secrets** (`dotnet user-secrets`) — never commit real keys.
- To use real data locally, explicitly select `FootballDataOrg` or `ApiFootball` and supply its key
  via user-secrets. API-Football also needs a subscription-covered season starting year; see the
  [API-Football foundation](./README.md#api-football-foundation). Keep `Mock` until verified.
- Set `AppConfiguration__Endpoint` to an HTTPS store endpoint to load cloud values locally with
  `DefaultAzureCredential`; grant the signed-in developer App Configuration Data Reader access.

### Tests

```bash
dotnet test
npx playwright install chromium
npm run build:next
npm run check:next
npm run test:next:unit
npm run test:next
npm run test:next:production
npm run test:next:container
```

Stop an existing Aspire/API run before browser suites, which launch their own services.
Legacy regression lanes remain `npm run test:e2e` and `npm run test:published`.
Container tests require Docker, build Linux AMD64 locally, and clean up their specific containers.
No tests activate Entra, call the real provider, create Azure resources or purchase a domain.

---

## 3. Environments & subscriptions

| Environment | Subscription | Purpose |
| --- | --- | --- |
| Local | — | Aspire on developer machine |
| `dev` | `afc-dev` | CI deploys; low‑cost SKUs |
| `prod` | `afc-prod` | Protected; required reviewers |
| Shared | `afc-platform` | ACR, central monitoring, runner infra, pooled non‑prod AI |

These are logical boundaries under a single demo credit. See the
[required cost controls and cutover](docs/CI_CD.md#cost-controls-and-store-migration).
Region: **East US 2** (single region to start). See
[ARCHITECTURE.md](./ARCHITECTURE.md#4-subscription--environment-topology-3subscription-model).

---

## 4. Cloud provisioning (Stage 2+)

Infrastructure is **Bicep** and applied per environment via CI/CD (no manual portal changes for
app resources).

```bash
# Validate the Stage 2 resource-group template locally
az bicep build \
  --file ./infra/main.bicep

# Review/apply uses the guarded scripts and protected infrastructure environment.
# See docs/CI_CD.md for the required environment variables and approval steps.
```

### One‑time platform setup

1. Create subscriptions/resource groups: `rg-afc-dev`, `rg-afc-prod`, platform RG.
2. Create **ACR** and central Log Analytics in `afc-platform`. The intended registry name is
   `afcacrplatform`; Azure registry names are globally unique, so this deployment uses the
   subscription-suffixed `afcacrplatformebad4aa3` after the intended name was unavailable.
3. Configure **GitHub OIDC federation** (app registrations / federated credentials) for `dev` and
   `prod`; grant deployment Contributor access to the respective app resource group and AcrPush
   access to the shared ACR. The deployment identity also needs User Access Administrator on the ACR
   scope to grant the Container App its AcrPull role.
4. Create GitHub **environments** (`dev`, `prod`) and **runner group** `afc-runners`
   (see [docs/CI_CD.md](./docs/CI_CD.md)).

### GitHub environment configuration

Set these non-secret environment variables in both `dev` and `prod`: `AZURE_CLIENT_ID`,
`AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `ACR_NAME`, `ACR_LOGIN_SERVER`, `ACR_RESOURCE_ID`,
`RESOURCE_OWNER`, and `COST_CENTER`. The workflows exchange GitHub's OIDC token for Azure access;
they retrieve the Static Web Apps deployment token at runtime and do not store it in GitHub.

### Deployment and rollback

The **legacy Blazor** `cd-dev.yml` deploys `main` pushes to `rg-afc-dev` until the repository variable
`NEXT_DEV_ENABLED=true` transfers ownership to the manual Next.js dev lane.
`cd-prod.yml` deploys a published legacy release
through the protected `prod` environment. Both deploy an immutable API image tagged with the commit
SHA and publish a PWA build configured with the deployed API URL. To roll back, redeploy a prior
commit or release so its immutable image is selected, then redeploy the matching PWA build. Use App
Configuration feature flags as the immediate kill switch for a flag-controlled capability.

For the migration, follow the separate
[Next.js rollout/version-history instructions](./docs/CI_CD.md#first-nextjs-dev-rollout-and-version-history).
They retain SWA, require protected identity/access/web approvals, and record successful
two-image acceptance before creating version tags and deployment badges. Do not publish a
GitHub Release to populate a badge: the legacy production workflow listens to release events.
Generated ACA hosting needs no purchased domain. Customer Entra setup below can remain deferred.

### Per‑stage additions

- Stage 3: deploy `infra/accounts.bicep` for Cosmos DB + Key Vault and run
  `bash scripts/configure-app-configuration.sh rg-afc-dev dev` (or the matching production
  resource group/environment). This idempotently seeds non-secret application defaults and feature
  flags without replacing existing keys; `Application:TestValue` is a visible sample value.
  The template deploys the Cosmos `users` container and grants the API data-plane access.

### Manual Entra checklist (owner action)

**Deferred until the public migration and separately approved rollout are ready.**
Leave `Authentication:Enabled=false`. The API foundation remains, but the Next.js candidate has
**no session/BFF integration** and never enables sign-in merely because the API flag changes.
No client secret belongs in the SPA or browser bundle.

For the **later Next.js implementation**, select the actual Web host and an External ID-compatible,
maintained server auth library first. Configure a **Web/confidential client**, exact callbacks/logout
URLs, user-flow association and delegated API permission/consent. Do not reuse the SPA callback
paths below unless the chosen implementation explicitly uses them.
Keep the API audience as the **API** client ID, not the web client ID.
Then implement secure server sessions, CSRF defenses, token renewal/storage and complete logout,
keeping confidential credentials in server-side secret storage. Validate real delegated API access
tokens and Cosmos isolation before enabling accounts. Cosmos IDs use `iss` plus `sub`; subjects can
be application-specific, so verify continuity using actual API access tokens and never link by email.
See [ADR-0002](./docs/ADR/0002-public-nextjs-frontend.md).

**Retained legacy Blazor SPA checklist:** the existing `configure-identity.sh` contract and
`/authentication/*-callback` routes below belong to that lane. They do not configure Next.js sessions.

- Stage 3 sign-in (new projects): create a **Microsoft Entra External ID external tenant** in the
  Microsoft Entra admin center. The application owner must own the tenant and its provider accounts;
  the repo does not create customer identity tenants or store social-provider credentials. Register
  a Web API and expose a delegated `access_as_user` scope; register the Blazor app as a SPA with
  dev/prod Static Web App redirect URIs
  `https://<web-host>/authentication/login-callback` and logout URIs
  `https://<web-host>/authentication/logout-callback`. Add the API scope as an authorized delegated
  permission on the SPA. Use the tenant's OIDC authority and exact `issuer` from its discovery
  document, SPA client ID, API audience (matching the API access token's `aud` claim), and full
  delegated scope URI. Check the discovery document and real access-token claims rather than
  inferring issuer/audience values from tenant or app IDs.
- First associate the SPA with an email/password sign-up/sign-in user flow and verify that path.
  Google and Apple are deferred from the initial email rollout.
- Configure Google and Apple federation afterward using the owner's Google Cloud and
  Apple developer accounts. Microsoft's documented built-in providers do **not** include X/Twitter;
  X does not provide standard OIDC discovery, so do not assume it can be connected using the custom
  OIDC option. If X sign-in is mandatory, separately select an identity product or reviewed
  federation integration that explicitly supports it.
- Seed these public identifiers while sign-in is still off:
  first verify the authority and exact issuer against the tenant discovery document:
  `bash scripts/verify-identity-discovery.sh <authority> <issuer>`.
  Then write the public app registration values:
  `bash scripts/configure-identity.sh dev <authority> <issuer> <spa-client-id> <api-audience> <api-scope>`
  (use `prod` for production). The script always keeps `Authentication:Enabled=false`; it never
  takes a client secret. Do not enable authentication until discovery, redirects, delegated scope,
  access-token issuer/audience/expiry/scope validation, and Cosmos preference persistence are
  verified. Restart the API after changing authentication settings because its token-validation
  authority is fixed at process start.
- Azure AD B2C stopped accepting new customer purchases on May 1, 2025; only use it when the owner
  already has an eligible existing tenant. See Microsoft's [External ID external-tenant overview](https://learn.microsoft.com/en-us/entra/external-id/customers/overview-customers-ciam),
  [Google federation setup](https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-google-federation-customers),
  [Apple federation setup](https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-apple-federation-customers),
  and [custom OIDC federation](https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-custom-oidc-federation-customers).

### Secure API-Football activation (independent of Entra)

Fixtures, Premier League standings and match details already pass through `IFootballDataProvider`;
anonymous reads do not depend on sign-in. To enable the real provider:

1. Put the API-Football key into the environment's Key Vault using the portal or approved secret
   tooling. Do not paste it into chat, frontend settings, GitHub variables or a command line.
   Record its **versioned secret URI**, not the key. The API identity needs Key Vault Secrets User
   access (declared by `infra/accounts.bicep`); the operator needs secret-read and App Configuration
   Data Owner permissions. The script does not grant itself permissions.
2. Set `AZURE_SUBSCRIPTION_ID` explicitly to the AFC subscription and run:

   ```bash
   bash scripts/configure-football-data.sh dev 2026 \
     https://<environment-vault>.vault.azure.net/secrets/<secret-name>/<32-character-version>
   ```

3. The script makes two bounded provider reads before changing anything: Arsenal fixtures and
   a full 20-team Premier League table for the requested season. HTTP errors, provider errors,
   missing coverage, pagination and wrong-season responses stop activation. It never substitutes
   sample data or prints the key. Existing authentication settings are untouched.
4. On success it saves a Key Vault reference, explicit season and provider URL in App Configuration,
   then selects `ApiFootball`. A mid-write failure leaves the provider at `Mock`; inspect the error
   and rerun. Restart via an approved API deployment because provider selection and the secret are
   loaded at process startup. A failed preflight requires no restart.
5. Verify `/api/home`, `/api/competitions/PL` and a returned `/api/fixtures/<id>` show
   `data.isDemo=false` with the expected season. A browser visit must show provider labeling and
   real results, not the fixed demo clock. To roll back, set `FootballData:Provider=Mock` and restart
   through the same approved deployment path.

Real activation still requires a valid key and subscription-covered season; no live provider call
is part of local tests. This wiring covers Premier League fixtures/standings only, not cup coverage,
lineup ingestion, player statistics, change-feed processing or notification delivery.

### Later stages

- Stage 4: scheduled Container Apps Job + Cosmos change feed + **API-Football**.
- Stage 5–7: **Foundry** model access and Cosmos retrieval, subject to budget.
- Stage 8: Core API policies + admin portal + Key Vault hardening.

---

## 5. Feature flags

Flags live in **Azure App Configuration** (`afc-appconfig-<env>-v2` after cutover). Flag and
sentinel checks are request-driven, at most once per five minutes each in steady state.
Startup-bound provider and authentication changes still require restart. Local development
falls back to JSON flags so the app runs offline. See
[ARCHITECTURE.md](./ARCHITECTURE.md#6-featureflag-strategy).

---

## 6. Troubleshooting

- **Cold-start dashboard failure** → public JSON GETs retry only transient transport failures,
  timeouts and HTTP 408/502/503/504 (three attempts, 15 seconds each, one- and two-second backoffs).
  Persistent failure ends in a visible retry action; account writes are not automatically repeated.
  Bicep keeps one API and one Next.js replica warm in prod only. Dev can cold-start both;
  startup/readiness/liveness probes remain separate.
  Release readiness allows 60 checks at five-second intervals (plus Azure API request time), so the
  three-minute startup allowance does not consume the entire rollout wait budget.
  Running replicas retain cached values on refresh failure. A transient App Configuration startup
  outage allows labeled demo reads only: `/health` returns HTTP 200 with `status: degraded`, and
  release smoke fails. Restore the store, restart via protected deployment and verify `status: ok`
  and `/api/configuration`. Access denial, invalid settings and secret errors remain fatal.
- **Delivery blocked by a missing environment/permission** → configure the new protected
  `infra-dev`, `infra-prod`, `preview-dev` and `preview-prod` environments and their OIDC identities
  using [the delivery setup guide](./docs/CI_CD.md#4-environment-and-identity-setup). No unsafe
  approval fallback is provided.
- **Published frontend cannot start** → deploy its separate public `deployment-config.json` after
  publish using `bash scripts/write-web-configuration.sh <env> <published-wwwroot>/deployment-config.json`.
  Do not embed dev configuration in the production frontend build.

- **Aspire won't start containers** → ensure Docker Desktop is running.
- **401 from API locally** → identity not needed for the Trophy screen; only account features require a
  token (Stage 3+).
- **Rate‑limited data** → football-data.org free tier is ~10 req/min; use the mock provider for
  iterative dev.
- **No AI output locally** → Foundry access is a Stage 5+ concern; earlier stages don't require it.
