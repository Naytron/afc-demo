<!--
  Naming standard: markdown files use UPPERCASE_WITH_UNDERSCORES.
  All GitHub/Azure resource names use kebab-case.
-->

# AFC Demo — Arsenal Fan App

> A reference/demo application for showcasing **Azure** and **Azure AI** technologies end‑to‑end,
> built as an Arsenal Football Club (AFC) fan experience for **web and mobile (iOS)**.

[![Stage](https://img.shields.io/badge/stage-3%20·%20accounts%20in%20progress-blue)](./DELIVERY_PLAN.md)
[![Well-Architected](https://img.shields.io/badge/Azure-Well--Architected-0078D4)](./ARCHITECTURE.md)
[![License](https://img.shields.io/badge/license-MIT-green)](#license)

---

## What this is

`afc-demo` is a **staged, testable** reference application. It is delivered as a specification
package first (this repository), then built in numbered stages where **each stage keeps a
green/testable baseline** and introduces cloud infrastructure and features **only when they are
needed** — not all up front.

The app itself is an Arsenal fan site: a clean "Trophy" home screen showing the next/live fixture and
Arsenal's standing in each competition, with progressively richer, AI‑powered features gated behind
feature flags.

> **Stages 1–2 are deployed; Stage 3 is in progress.** The dev stack includes seeded App
> Configuration values, a Cosmos user-profile container, and Key Vault. OIDC sign-in and account
> preferences are implemented but stay disabled until a customer identity tenant, app registrations
> and an email sign-up/sign-in flow are configured and verified. Google and Apple follow afterward.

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
Assets live in `src/afc-web/wwwroot/images`. The folder covers the 20 clubs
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

Static Web Apps publishes `src/afc-web/wwwroot/staticwebapp.config.json` with the frontend.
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
| Search | Flagged OFF | 7 | AI Search across fixtures, results, ratings, and stats |
| Premium account tier | Flagged OFF | Future | Unlocks additional features (post‑MVP) |

All features are hidden behind **feature flags** except the two default‑ON features above.

## Technology stack

**App & runtime**

- **C#** / .NET, **.NET Aspire** for local orchestration and service composition
- **Blazor WebAssembly PWA** frontend on **Azure Static Web Apps** (installable, responsive; native
  iOS deferred — see [ROADMAP.md](./ROADMAP.md))
- **Azure Functions** (data ingestion, scheduled AI jobs) and **Azure Container Apps** (long‑running
  / stateful services) — containers where they make sense

**Data & integration**

- **Azure Cosmos DB** (user profiles, ratings, aggregated content)
- **Azure Event Hubs** (fixture/lineup event stream)
- **Azure API Management** (API gateway, governance, rate limiting) — introduced Stage 8
- 3rd‑party football data via an `IFootballDataProvider` abstraction (**football-data.org** →
  **API-Football**, see the [ADR](./docs/ADR/0001-football-data-provider.md))

**AI**

- **Microsoft Foundry** (model hosting/inference) + **Semantic Kernel** (agents, skills/functions)
- **Azure AI Search** (retrieval)

**Platform & delivery**

- **Azure AI Well‑Architected Framework** alignment across all 5 pillars
- **3 subscriptions**: `platform`, `dev`, `prod`; single US region to start (**East US 2** suggested)
- **Feature flags** via Azure App Configuration + `Microsoft.FeatureManagement`
- **GitHub Enterprise**: runner groups, environments, CI + manual + e2e workflows, agentic features

## Quickstart

Run the Stage 1 local baseline:

```bash
dotnet restore
dotnet run --project ./src/afc-apphost
```

The Aspire AppHost serves the PWA at `http://localhost:5182` and the API at
`http://localhost:5181`. It uses deterministic mock data by default and needs no key or cloud
resource. Run the validation suite with:

```bash
dotnet test -c Release
npm ci
npx playwright install chromium
npm run test:e2e
```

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
│  └─ workflows/             # docs-lint now; CI / CD / manual / e2e added per stage
├─ scripts/
│  └─ setup-github.ps1       # applies branch protection, environments, runner group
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

MIT (demo/reference use). Arsenal FC trademarks, crests, and imagery are property of their respective
owners and are **not** included; this demo uses generic silhouettes/placeholders only.
