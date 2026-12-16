<!--
  Naming standard: markdown files use UPPERCASE_WITH_UNDERSCORES.
  All GitHub/Azure resource names use kebab-case.
-->

# AFC Trophy — Arsenal Fan Dashboard

> An independent Arsenal fan dashboard moving to **Next.js**, retaining the **.NET API** and **Azure**, with a staged roadmap
> for accounts, live football data and grounded AI features. This is a demo, not an official Arsenal FC product.

[![Source version](https://img.shields.io/badge/source_version-0.1.0--next.1-blue)](./CHANGELOG.md)
[![Version tags](https://img.shields.io/github/v/tag/Naytron/afc-demo?include_prereleases&sort=semver&label=accepted%20version)](https://github.com/Naytron/afc-demo/tags)
[![Next.js rollout](https://github.com/Naytron/afc-demo/actions/workflows/next-deploy.yml/badge.svg?branch=main)](https://github.com/Naytron/afc-demo/actions/workflows/next-deploy.yml)
[![Next.js dev](https://img.shields.io/github/deployments/Naytron/afc-demo/next-dev?label=next%20dev)](https://github.com/Naytron/afc-demo/deployments)
[![CI](https://github.com/Naytron/afc-demo/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/Naytron/afc-demo/actions/workflows/ci.yml?query=branch%3Amain)
[![Browser tests](https://github.com/Naytron/afc-demo/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/Naytron/afc-demo/actions/workflows/e2e.yml?query=branch%3Amain)
[![Dev deployment](https://github.com/Naytron/afc-demo/actions/workflows/cd-dev.yml/badge.svg?branch=main)](https://github.com/Naytron/afc-demo/actions/workflows/cd-dev.yml?query=branch%3Amain)

[![Stage](https://img.shields.io/badge/stage-3%20·%20accounts%20in%20progress-blue)](./DELIVERY_PLAN.md)
[![Dev data: synthetic](https://img.shields.io/badge/dev_data-synthetic-orange)](#current-status)
[![Identity: setup pending](https://img.shields.io/badge/identity-setup_pending-yellow)](./SETUP.md#manual-entra-checklist-owner-action)
[![Well-Architected](https://img.shields.io/badge/Azure-Well--Architected-0078D4)](./ARCHITECTURE.md)
[![License](https://img.shields.io/badge/license-MIT-green)](#license)

Workflow badges track **main**, not this development branch or site uptime. Stage/data/identity
badges describe the status snapshot below; they are not live probes.
The source-version badge follows the npm version hook; it is **not deployment evidence**.
Accepted-version tags and the `next-dev` deployment badge appear only after verified Next.js
acceptance. Until that first rollout there is no accepted Next.js version.

---

## What this is

`afc-demo` is the repository for **AFC Trophy**, a running reference application with supporting
architecture and delivery documentation. Development proceeds in numbered, independently testable
stages, introducing cloud infrastructure and features **only when they are needed**.

The app itself is an Arsenal fan site: a clean "Trophy" home screen showing the next/live fixture and
Arsenal's standing in each competition, with progressively richer, AI‑powered features gated behind
feature flags.

### Current status

**Status snapshot: 30 November 2026.** [Open the dev site](https://polite-cliff-0bacb2d0f.6.azurestaticapps.net/).
The public API was checked for disabled authentication and synthetic-data metadata on this date.
Repository implementation is not proof of deployment or a passing main-branch workflow.

| Area | Current position |
| --- | --- |
| Dashboard | Stages 1–2 deployed to dev; fixtures, competition views and match details use synthetic data |
| Public Next.js candidate | Anonymous dashboard, competitions and matches implemented and locally verified; Azure rollout is not performed |
| Accounts — Stage 3 | API authorization and legacy Blazor UI exist; Next.js sessions/BFF and owner Entra setup are deferred; sign-in unavailable |
| Football API — Stage 4 foundation | Premier League adapter and secure activation script implemented; real provider activation and live checks outstanding |
| Reliability | Bounded public-read retries, warm-replica configuration, startup/readiness probes and external monitoring implemented on the development branch, not yet deployed |
| Delivery | Hardened gates, phased Next.js dev rollout and version-linked history implemented on the development branch; main integration, owner permissions and actual cloud acceptance remain outstanding |
| Production and later stages | Production application stack not bootstrapped; event ingestion, push delivery and AI features remain planned |

The dev stack includes seeded **Azure App Configuration**, a Cosmos user-profile container and
Key Vault. Public football data can be enabled independently of sign-in. Keep API credentials in
Key Vault and leave authentication disabled until the
[manual Entra checklist](./SETUP.md#manual-entra-checklist-owner-action) is completed and verified.
Google and Apple federation follow the initial email sign-up/sign-in flow.

Execution order: finish/review the public migration first, then separately approve an Azure dev
rollout; activate API-Football with a verified key/covered season independently of Entra.
Do the owner Entra setup and full Next.js session integration later.
See the [engineering-first sequence](./DELIVERY_PLAN.md#public-first-migration-execution-order).
See [secure API-Football activation](./SETUP.md#secure-api-football-activation-independent-of-entra).
See [version history and guarded dev rollout](./docs/CI_CD.md#first-nextjs-dev-rollout-and-version-history).
The [credit plan](docs/ADR/0003-azure-credit-envelope.md) targets $35–60/month. Only prod stays
warm and runs a Standard SSR check. Core previews require an enabled alert action group.

### Fan experience and demo data

The default dark theme uses Arsenal-inspired red and gold accents, original cannon/trophy
illustrations, and locally hosted club crests with monograms for other teams. The season overview distinguishes standings from
knockout progress, links to match previews, and keeps position/team/points visible on mobile.
Times are displayed in the browser's local timezone with an explicit UTC offset.

The mock provider uses a **fixed reference of 28 October 2026 at 12:00 UTC**, not the wall clock.
All fixtures, results, table values, and the 20-club sample roster are synthetic examples, not an
official current-season roster or real standings. The sample date is not a live-data freshness
claim. API responses expose demo/season/reference metadata; each public data page labels it.
Accounts and alerts remain coming soon while identity and delivery are unavailable.
The development configuration sample remains visible at the bottom of home.

The shared team badge displays downloaded crests in standings, Arsenal summaries, and match cards;
teams without a downloaded crest retain a non-official monogram. Crests have empty alternative text
because the adjacent team name supplies their accessible label. Original competition artwork remains
in use; the Premier League lion/wordmark is available separately.
Assets live in `src/afc-web/wwwroot/images`, with an attributed copy in
`src/afc-web-next/public/images`. The folder covers the 20 clubs
listed on the supplied [football-logos.cc page](https://football-logos.cc/england/english-premier-league/)
and four additional clubs used by the synthetic demo table: Burnley, West Ham United,
Leicester City, and Southampton.

The supplied site's image hosts returned HTTP 403, so the club PNGs were obtained independently
from [football-data.org](https://www.football-data.org/) and the league SVG from
[Wikimedia](https://en.wikipedia.org/wiki/File:Premier_League_Logo.svg).
`images/sources.json` records exact download URLs, dimensions, and SHA-256 hashes. These are
alternative-source assets, not guaranteed to match the supplied site's revisions or latest
club branding. Ipswich and Nottingham Forest PNGs are 70px; other club PNGs are 200px.
Availability from these sources does not grant a license: club/league marks retain their
respective owners' rights, and use must remain within the applicable license.
This is an independent fan demo, not an Arsenal FC product.

The **legacy rollback lane** on Static Web Apps publishes `src/afc-web/wwwroot/staticwebapp.config.json` with the frontend.
Its navigation fallback enables direct competition and fixture links; API and asset requests are
excluded. Configuration startup and page fetches have bounded waits and explicit retry states.
No cached/stale-data fallback is claimed or implemented.
The Static Web App resource permits configuration-file updates so deployments can apply the
versioned routing configuration; `infra/main.bicep` preserves this setting.

### API-Football foundation

For Azure activation using Key Vault and coverage checks, see
[secure API-Football activation](./SETUP.md#secure-api-football-activation-independent-of-entra).
Identity setup remains a separate [manual Entra checklist](./SETUP.md#manual-entra-checklist-owner-action).

The Core API now has an opt-in `ApiFootball` adapter for **Arsenal's Premier League fixtures and
Premier League standings**. This starts the Stage 4 provider work without waiting for Stage 3
identity setup; it does not complete either stage. Cup/Champions League integration, lineups,
event ingestion and push delivery remain outstanding. The existing Mock provider still shows the
four synthetic competitions; the new adapter advertises only the supported Premier League.

Keep dev on `FootballData:Provider=Mock` until an API-Sports direct API key and season/competition
coverage have been verified. No paid subscription or provider account is created by this code.
For local activation, use .NET user secrets on `src/afc-api` (or a secure environment variable
`FootballData__ApiKey`) for the key. Set these non-secret options:

| App Configuration key | Value |
| --- | --- |
| `FootballData:Provider` | `ApiFootball` only after verification; otherwise `Mock` |
| `FootballData:ApiFootballBaseUrl` | `https://v3.football.api-sports.io/` |
| `FootballData:Season` | Subscription-covered season's starting year; `0` is an unconfigured placeholder |

For Azure, store the key in Key Vault and create an App Configuration **Key Vault reference**
named `FootballData:ApiKey`; never put the key in frontend configuration, source control or chat.
The API's existing managed identity resolves references. Restart the API after changing provider,
season or credentials. `FootballData:BaseUrl` remains specific to the older football-data.org adapter.
The seed script preserves existing settings and does not create or enable credentials.

The adapter uses API-Football league `39` and Arsenal team `42`. Fixture scores, UTC kickoff,
round, venue and elapsed minute are mapped; standings IDs are provider-scoped so another provider's
team `57` cannot be mistaken for Arsenal. Fixtures are cached for one minute and standings for ten.
Postponed, cancelled, abandoned, suspended, interrupted, undecided-time and administrative-result
fixtures are excluded with a warning rather than advertised as upcoming/live matches.
Empty provider responses remain empty. Authentication/quota/provider-envelope errors and malformed
or incomplete responses fail explicitly with a recoverable API error; they never fall back to mock
data. There is no automatic retry loop that could consume the provider quota.
Contract tests use synthetic HTTP responses; live credentials, coverage and exact provider responses
still need an end-to-end check before enabling real data in dev.

## Documentation map

| Document | Purpose |
| --- | --- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Target + per‑stage architecture, diagrams, WAF mapping, subscription model |
| [DELIVERY_PLAN.md](./DELIVERY_PLAN.md) | Stages 0–9, milestones, and per‑stage checklists |
| [ROADMAP.md](./ROADMAP.md) | Feature roadmap and feature‑flag rollout schedule |
| [SETUP.md](./SETUP.md) | Local development (.NET Aspire) + per‑environment setup |
| [SECURITY.md](./SECURITY.md) | Identity (Entra External ID), secrets, threat model, WAF security pillar |
| [AGENTS.md](./AGENTS.md) | AI agent descriptions + Semantic Kernel skills/functions |
| [CHANGELOG.md](./CHANGELOG.md) | Keep‑a‑Changelog history |
| [docs/EXECUTION_PLAYBOOK.md](./docs/EXECUTION_PLAYBOOK.md) | How to drive each stage: per‑stage loop, test gates, one PR per stage |
| [docs/STAGE_PROMPTS.md](./docs/STAGE_PROMPTS.md) | Scoped, testable kickoff prompt per stage (Stages 2–9) |
| [docs/BOOTSTRAP_PROMPT.md](./docs/BOOTSTRAP_PROMPT.md) | The engineered prompt that generates Stage 1 |
| [docs/CI_CD.md](./docs/CI_CD.md) | Validation gates, immutable promotion, Bicep approval/drift and setup |
| [docs/ADR/0001-football-data-provider.md](./docs/ADR/0001-football-data-provider.md) | 3rd‑party football data API decision |

## Feature summary

| Feature | Default | Stage | Notes |
| --- | --- | --- | --- |
| **Trophy standing screen** (home) | **ON** | 1 | Next/live fixture + standing per competition; clickable trophies → competition detail |
| **Lineup notification** | Flag ON; delivery unavailable | 4 | Coming-soon messaging only; no active subscription or push delivery |
| Accounts & social login | Disabled until configured | 3 | Entra External ID OIDC (Google/Apple federation); X requires a separately supported provider |
| Player ratings | Flagged OFF | 5 | AI‑estimated ratings post‑match + user ratings stored in Cosmos DB |
| Transfer news | Flagged OFF | 6 | Daily AI agent aggregates Arsenal transfer rumours/news |
| Search | Flagged OFF | 7 | Cosmos retrieval across fixtures, results, ratings, and stats |
| Premium account tier | Flagged OFF | Future | Unlocks additional features (post‑MVP) |

Feature flags control staged rollout; a flag being ON does not mean its backing integration or
delivery service is operational.

## Technology stack

**App & runtime**

- **C# / .NET 10**, **.NET Aspire** for local orchestration and service composition
- **Next.js 16 / React / TypeScript / Node 24** public SSR candidate; non-root standalone container
  prepared for **Azure Container Apps**, not deployed. See [ADR-0002](./docs/ADR/0002-public-nextjs-frontend.md).
- **Blazor WebAssembly PWA** on **Azure Static Web Apps** remains the live/rollback lane;
  native iOS stays deferred — see [ROADMAP.md](./ROADMAP.md)
- **Azure Container Apps** for the Core API and planned scheduled ingestion job; **Azure Functions** for planned AI jobs

**Data & integration**

- **Azure Cosmos DB** (user profiles, ratings, aggregated content)
- **Cosmos change feed** for planned Stage 4 fixture/lineup fan-out
- **Core API policies** for Stage 8 governance and rate limiting
- 3rd‑party football data via an `IFootballDataProvider` abstraction (**football-data.org** →
  **API-Football**, see the [ADR](./docs/ADR/0001-football-data-provider.md))

**AI — planned for Stages 5–7**

- **Microsoft Foundry** (model hosting/inference) + **Semantic Kernel** (agents, skills/functions)
- **Cosmos DB** retrieval, evaluating built-in vector search

**Platform & delivery**

- **Azure AI Well‑Architected Framework** alignment across all 5 pillars
- **Target topology:** `platform`, `dev`, `prod` subscriptions; East US 2 to start.
  This is the intended separation, not a claim that all environments are provisioned.
- **Feature flags** via Azure App Configuration + `Microsoft.FeatureManagement`
- **Bicep** infrastructure as code; Terraform is not used
- **GitHub Actions** for validation, infrastructure previews and approval-gated deployments;
  see [delivery setup and permissions](./docs/CI_CD.md)

## Quickstart

Use the **.NET 10 SDK** and **Node.js 24** (matching CI). See [SETUP.md](./SETUP.md) for Aspire and
environment prerequisites. Run locally:

```bash
npm ci --ignore-scripts
dotnet restore afc-demo.slnx
dotnet run --project ./src/afc-apphost
```

The Aspire AppHost starts Next.js at `http://localhost:5183` and the API at
`http://localhost:5181`. It uses deterministic mock data by default and needs no key or cloud
resource. Public content is server rendered; sign-in is deliberately unavailable.
For separate terminals, use `dotnet run --project src/afc-api` and `npm run dev:next`.
The legacy frontend remains runnable with `dotnet run --project src/afc-web-host` on 5182.
Run browser suites without an existing Aspire/API process so they control their own test servers.
Application and delivery checks:

```bash
dotnet build afc-demo.slnx --configuration Release
dotnet test afc-demo.slnx --configuration Release --no-build
npm ci --ignore-scripts
npx playwright install chromium
npm run test:e2e
npm run test:published
npm run test:delivery
npm run build:next
npm run check:next
npm run test:next:unit
npm run test:next
npm run test:next:production
npm run test:next:container
bash tests/scripts/configuration.test.sh
bash tests/scripts/football-data.test.sh
bash tests/scripts/infrastructure.test.sh
bash tests/scripts/next-infrastructure.test.sh
bash tests/scripts/smoke.test.sh
npx --yes markdownlint-cli2
```

The browser commands start local API/frontend servers. Next.js tests use the real mock .NET API
through a controllable SSR upstream. Container tests build/run Linux AMD64 images locally and
remove their containers afterward; Docker is required and no Azure login occurs.
`test:e2e` and `test:published` remain **legacy Blazor** checks, not Next.js acceptance.
Infrastructure compilation and workflow validation are also part of shared CI; see
[docs/CI_CD.md](./docs/CI_CD.md#1-validation-and-release-gates) for the full release gate.

Read [docs/EXECUTION_PLAYBOOK.md](./docs/EXECUTION_PLAYBOOK.md) for the per-stage build loop and
[docs/STAGE_PROMPTS.md](./docs/STAGE_PROMPTS.md) for Stages 2–9.

## Repository layout

```text
afc-demo/
├─ README.md                 ├─ ARCHITECTURE.md        ├─ SECURITY.md
├─ ROADMAP.md                ├─ SETUP.md               ├─ CHANGELOG.md
├─ DELIVERY_PLAN.md          ├─ AGENTS.md              ├─ .gitignore
├─ .markdownlint-cli2.jsonc  # docs lint config (Stage 0 gate)
├─ .github/
│  ├─ PULL_REQUEST_TEMPLATE.md
│  ├─ CODEOWNERS
│  └─ workflows/             # shared validation, dev/prod CD, previews, docs and browser checks
├─ src/
│  ├─ afc-api/              # Core API and football data providers
│  ├─ afc-apphost/          # local Aspire orchestration
│  ├─ afc-domain/           # shared contracts
│  ├─ afc-web-next/         # public SSR candidate, Dockerfile and attributed assets
│  ├─ afc-web/              # legacy Blazor frontend and shared migration CSS
│  └─ afc-web-host/         # legacy local frontend host
├─ infra/                   # Bicep templates and dev/prod parameters
├─ scripts/
│  ├─ setup-github.ps1      # branch protection and environment setup
│  ├─ configure-*.sh       # App Configuration, identity and secure provider activation
│  ├─ *infrastructure*.sh  # compiled previews and fingerprint-checked apply
│  └─ smoke.sh             # release marker, configuration and health acceptance
├─ tests/                   # .NET unit/component/API, Playwright and delivery-script tests
└─ docs/
   ├─ EXECUTION_PLAYBOOK.md  # per‑stage build loop + test gates
   ├─ STAGE_PROMPTS.md       # kickoff prompt per stage (2–9)
   ├─ BOOTSTRAP_PROMPT.md    # Stage 1 kickoff prompt
   ├─ REPO_SETUP.md          # Stage 0 GitHub repo settings (branch protection, envs, runners)
   ├─ CI_CD.md
   └─ ADR/0001-football-data-provider.md
```

> Architecture diagrams are authored inline as **Mermaid** in [ARCHITECTURE.md](./ARCHITECTURE.md).

## Naming conventions

- **GitHub & Azure resources:** `kebab-case` (e.g. `afc-web-dev`, `afc-api-prod`, `rg-afc-platform`).
- **Markdown files:** `UPPERCASE_WITH_UNDERSCORES` (e.g. `README.md`, `DELIVERY_PLAN.md`).
- See [ARCHITECTURE.md](./ARCHITECTURE.md#9-naming--tagging-standards) for the full resource naming and
  tagging scheme.

## License

MIT (demo/reference use) for project code. Included third-party club crests and league artwork
retain their respective owners' rights and are not covered by the project's code license.
See [asset sources and hashes](./src/afc-web/wwwroot/images/sources.json) and the attribution notes
above; availability of an asset does not grant permission to use it.
Original illustrations and fallback monograms are also used. This independent demo is not
affiliated with or endorsed by Arsenal FC or the leagues represented.
