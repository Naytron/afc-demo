# Delivery Plan — AFC Demo

A **staged**, test‑driven delivery plan. Each stage has an **exit criteria / checklist** and must be
**green and demoable** before the next stage begins. Infrastructure and features are introduced only
when the stage requires them.

The numbered stages below preserve historical scope; they are not a requirement to wait for
manual identity setup before finishing anonymous engineering work.

## Public-first migration execution order

| Order | Work | State / gate |
| --- | --- | --- |
| A | Next.js anonymous dashboard, competitions and matches; keep .NET API | Implemented on the development branch |
| B | SEO/mobile/accessibility parity, dev/production browser checks, standalone Linux container | Locally verified; not cloud performance evidence |
| C | Two-image release contract, cloud-free CI, separate Azure templates and updated instructions | Prepared; not deployed |
| D | Dev rollout on generated ACA hostname, acceptance and version history | Dev workflow prepared; main integration, owner OIDC/RBAC and reviewed what-if outstanding; production promotion still later |
| E | Real football provider activation | Later owner Key Vault secret and verified competition/season coverage; independent of identity |
| F | Entra setup, then full Next.js server-session/BFF integration and account isolation checks | Later owner tenant, Web registration, flow, delegated consent and actual token verification |
| Later | Domain/DNS, social federation, push, ratings/news/search and native iOS | Their service/ownership prerequisites; no broad mocked scaffolding now |

Stages 0-9 and flag names do not change. Stage 3 is **not complete** because it is deferred.
The `lineup-notification` default flag does not mean notification delivery exists.
Keep Blazor/SWA and its strict v1 release lane for rollback; do not transfer/delete its hostname
or treat the Next.js candidate as deployed. No cloud changes or purchases are part of A-C.
See [ADR-0002](./docs/ADR/0002-public-nextjs-frontend.md) and
[Next.js delivery gates](./docs/CI_CD.md#nextjs-candidate-lane-not-a-deployment).

Legend: ☐ = to do · ✅ = done. Update the checkboxes as work completes and mirror notable changes in
[CHANGELOG.md](./CHANGELOG.md).

---

## Milestone overview

```mermaid
timeline
    title AFC Demo milestones
    M0 Spec & foundation : Docs, diagrams, bootstrap prompt
    M1 Local baseline : Trophy screen running locally (Aspire)
    M2 Cloud baseline : Site live in Azure + CI/CD
    M3 Identity : Entra External ID + accounts (Cosmos)
    M4 Live data : Scheduled ingestion job, Cosmos change feed, API-Football
    M5 AI ratings : Foundry + Semantic Kernel player ratings
    M6 AI news : Daily transfer-news agent
    M7 Discovery : Cosmos retrieval
    M8 Govern & admin : Core API policies + admin portal + WAF hardening
    M9 Mobile polish : PWA hardening; native iOS deferred
```

| Milestone | Stage | Theme | Primary Azure assets introduced |
| --- | --- | --- | --- |
| M0 | 0 | Spec & foundation | — (repo, docs, workflow skeletons) |
| M1 | 1 | Local simple site | — (Aspire local only) |
| M2 | 2 | Deploy to Azure | Static Web Apps, Container Apps, App Config, App Insights, Bicep, ACR |
| M3 | 3 | Accounts & auth | Entra External ID, Cosmos DB |
| M4 | 4 | Lineup notifications | Scheduled Container Apps Job, Cosmos change feed, push channel |
| M5 | 5 | Player ratings | Foundry, Semantic Kernel, ratings Function |
| M6 | 6 | Transfer news | Scheduled agent Function |
| M7 | 7 | Search | Cosmos queries and optional vector index |
| M8 | 8 | Governance & admin | Core API controls, admin portal, Key Vault hardening |
| M9 | 9 | Mobile polish | (PWA hardening; iOS deferred) |

---

## Per‑stage checklists

### Stage 0 — Spec & foundation

- ✅ Documentation package (README, ARCHITECTURE, SECURITY, ROADMAP, SETUP, CHANGELOG, this plan, AGENTS)
- ✅ Architecture diagrams (Mermaid)
- ✅ PR template + CI/CD strategy + workflow skeletons
- ✅ ADR‑0001 (football data provider)
- ✅ Bootstrap prompt + execution playbook + per‑stage prompts
- ✅ Markdown lint config + `docs-lint` CI workflow; **markdown lint passes** (0 issues)
- ✅ `CODEOWNERS` (reviewer sign‑off gate)
- ✅ Repo structure matches README
- ✅ Repo settings **codified** as `scripts/setup-github.ps1` + [docs/REPO_SETUP.md](./docs/REPO_SETUP.md):
  branch protection, environments (`dev`, `prod`), runner group `afc-runners`
- ✅ Repo created & pushed: [`naytron/afc-demo`](https://github.com/naytron/afc-demo) (**public**)
- ✅ Repo settings **applied**: branch protection on `main` (1 review + CODEOWNERS + `docs-lint`
  check + linear history + conversation resolution, no force‑push/delete), `dev`/`prod` environments,
  and the `prod` **required‑reviewer** approval gate (reviewer: `Naytron`) + branch policy
- ☐ `afc-runners` runner group — **deferred** (org‑only feature; see
  [Plan limitations](./docs/REPO_SETUP.md#4-plan-limitations-current-repo))
- **Exit:** markdown lint passes; repo structure matches README; reviewers sign off on the spec.

### Stage 1 — Local simple site

- ✅ .NET Aspire AppHost orchestrating Web (Blazor WASM PWA) + minimal Core API
- ✅ Trophy/standings **home screen**: next/live fixture + standing per competition
- ✅ Clickable trophy → competition detail (standings/stats) screen
- ✅ `IFootballDataProvider` with football-data.org implementation **and** a mock provider
- ✅ Feature-flag plumbing with local JSON fallback (`trophy-screen`, `lineup-notification` ON)
- ✅ Unit + component tests; **Playwright e2e** run locally and in CI
- **Exit:** `dotnet run` on AppHost serves the site; all tests are green locally; the CI workflow
  runs the same build, test, and e2e gates on push/PR; no cloud dependency.

| Component | Target | Deps updated | Builds | Tests | Deployed | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| afc-web (PWA) | net (latest LTS) | ✅ | ✅ | ✅ | n/a | Blazor WASM |
| afc-api (minimal) | net (latest LTS) | ✅ | ✅ | ✅ | n/a | Trophy/standings endpoints |
| afc-apphost (Aspire) | net (latest LTS) | ✅ | ✅ | ✅ | n/a | Local orchestration |

### Stage 2 — Deploy simple site to Azure

- ✅ Bicep IaC for `rg-afc-dev` (SWA, Container App API, App Config, App Insights, ACR use)
- ✅ GitHub OIDC federation to `afc-dev` and `afc-prod`
- ✅ Workflows: `ci.yml`, `cd-dev.yml`, `cd-prod.yml` (approval), `e2e.yml`, `manual-test.yml`
- ✅ Preview environments on PR; smoke + e2e against deployed preview
- ✅ Prod environment with required reviewers; single region East US 2
- **Exit:** dev is deployed and validated; after this branch is merged, an approved release deploys the
  same immutable build to `afc-prod`. Deployed smoke + e2e are green; rollback is documented.

| Component | Target | Deps | Builds | Tests | Deploy verified | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| afc-web-dev/prod | SWA | ✅ | ✅ | ✅ | dev ✅; prod protected | |
| afc-api-dev/prod | Container App | ✅ | ✅ | ✅ | dev ✅; prod protected | |
| afc-appconfig | App Config | ✅ | ✅ | ✅ | dev ✅; prod protected | flags |

### Credit and capacity gate

Before each rollout, check remaining credit, actual RU, log volume, cold starts and memory.
Keep the demo below the $150 credit ceiling. [ADR-0003](docs/ADR/0003-azure-credit-envelope.md)
models both environments at low traffic, not measured spend. The owner must configure the $60
subscription backstop and [review migration](docs/CI_CD.md#cost-controls-and-store-migration).

| Monthly USD | Existing design | Right-sized design |
| --- | ---: | ---: |
| App Configuration | $73.00 | $7.30 |
| Availability | $52.56 | $8.76 |
| Containers before grants | $43.76 | $15.67 |
| ACR, Cosmos, Key Vault and SWA | $5.60 | $5.60 |
| Logs | $0 at low volume | $0–11.39 |
| Total, unrounded inputs | $174.91 | $37.32–48.71 |

- ☐ Enable action groups and verify actual/forecast alerts for $10 dev and $45 prod budgets.
- ☐ Stage Developer stores. After cutover [verify parity, startup, smoke and browser acceptance](docs/CI_CD.md#retire-standard-after-cutover) before owner-approved Standard retirement, first dev then prod.
- ☐ Verify dev scale-to-zero, warm prod, one two-location SSR check and disabled legacy tests.

### Stage 3 — Accounts & auth

- ☐ Microsoft Entra External ID tenant and sign-up/sign-in user flow (owner must create/own the
  tenant); Google and Apple federation are documented; X is not a documented built-in provider and
  needs a separately selected supported integration
- ✅ **Legacy Blazor** OIDC sign-in, return path, account menu and preference UI are wired; sign-in stays disabled until
  HTTPS authority and exact metadata issuer, client, audience and delegated API scope are configured.
- ✅ Cosmos DB `users` container, per-user data-plane role, and Key Vault provisioned in **dev**;
  run `infra/accounts.bicep` for each environment. Live sign-in and preference persistence remain
  gated on identity configuration.
- ✅ API validates JWT signature, issuer, audience, expiry and delegated scope when enabled;
  anonymous Trophy access remains open.
- ✅ API authorization, opt-in isolation/revocation, and anonymous UI have automated tests. Live
  social-provider e2e and Cosmos-emulator integration are still outstanding.
- ☐ Next.js server-session/BFF integration, CSRF/logout/token lifecycle and real `iss`/`sub` continuity
  verification; implement only after owner setup. Next.js account controls remain unavailable.
- **Exit:** a user can create/sign in via each configured social IdP and their opt-in persists in
  Cosmos. **Stage 3 is in progress**, not release-complete.

### Stage 4 — Lineup notifications (default ON)

- ✅ API-Football adapter foundation: Arsenal Premier League fixtures and standings, configuration
  validation and synthetic HTTP contract tests. Mock remains active; key/season coverage and live
  end-to-end validation are still required. Other competitions are not yet integrated.
- ☐ Switch provider to **API-Football** (lineups) behind the abstraction
- ☐ Scheduled Container Apps Job writes fixture/lineup projections to serverless Cosmos
- ☐ Deduplicate Cosmos change-feed deliveries; notify only opted-in users
- ☐ Push channel wired (web push; note APNs for future native)
- ☐ Integration test: simulated lineup event → notification delivered
- **Exit:** posting a lineup event notifies opted‑in accounts; trophy screen still green.

### Stage 5 — Player ratings (flagged)

- ☐ Ratings Function using **Semantic Kernel** + **Foundry** to estimate ratings from match stats
- ☐ User rating submission stored in Cosmos `ratings`
- ☐ Blend/display AI + user ratings; guardrails + human‑in‑the‑loop note
- ☐ Feature flag `player-ratings` (targeting: enable for testers/premium)
- **Exit:** post‑match AI ratings generated and users can rate; disabled cleanly when flag off.

### Stage 6 — Transfer news (flagged)

- ☐ Daily scheduled agent Function (Semantic Kernel) aggregates Arsenal transfer rumours/news
- ☐ Store `transfers` in Cosmos with source + confidence; dedupe
- ☐ Optional agentic GitHub pattern for content review PRs (see docs/CI_CD.md)
- ☐ Feature flag `transfer-news`
- **Exit:** daily run produces reviewed transfer items surfaced in the app when flag on.

### Stage 7 — Search (flagged)

- ☐ Query Cosmos for fixtures/results/ratings/stats; measure built-in vector search RU and relevance
- ☐ Search API + UI; relevance tuning; grounding for AI answers
- ☐ Feature flag `search`
- **Exit:** users can search results/players/ratings/stats with relevant hits.

### Stage 8 — Governance & admin

- ☐ Enforce rate limits, access policies, request validation and audit in the Core API
- ☐ **Admin portal** (Container App) for content/data edits (CRUD) with admin RBAC
- ☐ Key Vault hardening, WAF security review, cost review, alerting/dashboards
- **Exit:** clients use governed API routes; admins manage data; WAF review actioned.

### Stage 9 — Mobile polish

- ☐ PWA install/offline/responsive hardening across iOS Safari
- ☐ Document native iOS plan (MAUI vs Swift) + APNs push migration
- **Exit:** installable, responsive experience validated on iOS; native path documented.

---

## Definition of Done (every stage)

1. Builds green in CI. 2. Unit/component + e2e green. 3. Deployed (Stage 2+) and smoke‑tested.
2. Feature flags behave (on/off). 5. Docs + CHANGELOG updated. 6. WAF quick‑check for new assets.

## Risks & mitigations

| Risk | Mitigation |
| --- | --- |
| Free data tier lacks lineups/stats | Provider abstraction; upgrade to API-Football at Stage 4 (planned). |
| iOS PWA push limitations | Web push now; APNs/native documented for Stage 9/future. |
| AI hallucination in news/ratings | Grounding via Cosmos retrieval, confidence scoring, human‑in‑the‑loop review. |
| Cost creep from AI/search | Measure RU and model spend, keep flags off until the credit envelope allows activation. |
| 3rd‑party rate limits | Cache in Cosmos, tune job cadence and throttle requests in the API. |
