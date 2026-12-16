# Architecture — AFC Demo

This document describes the **target architecture**, how it is **introduced stage‑by‑stage**, the
**subscription/environment topology**, **CI/CD**, the **AI/data flows**, and the mapping to the
**Azure Well‑Architected Framework (WAF)**.

Diagrams are authored as **Mermaid** (rendered by GitHub) so they can be regenerated/versioned as
code. Static exports (if needed) live in [`docs/diagrams/`](./docs/diagrams/).

## Public migration boundary

The current candidate uses **Next.js public SSR -> existing .NET API -> provider/persistence**.
It is not deployed; the dev SWA/Blazor site remains live and retained for rollback.
See [ADR-0002](./docs/ADR/0002-public-nextjs-frontend.md).

Next.js owns rendering, metadata and minimal client enhancements, not football-provider integration,
authorization or user storage. Aspire runs Next.js on 5183 with the API on 5181.
Uncached reads are request-deduplicated, bounded and explicitly unavailable on failure; configuration
display streams independently. Default indexing is off; real source metadata and an explicit
production opt-in are required for indexable football pages.

Azure preparation adds a standalone non-root Node Container App to the existing environment with
server runtime origins, local-only readiness and production-only warm capacity and SSR monitoring.
The dedicated identity has registry AcrPull only. The API retains App Configuration, Key Vault and
Cosmos ownership. Structured failure/retry logs include W3C trace context sent to the API;
Container Apps stdout uses the environment's Log Analytics integration. Full frontend APM is not
implemented. Warm capacity and Standard monitoring have ongoing costs after rollout.

Customer identity is separate from workload identity: sign-in stays unavailable until later owner
setup **and** full Next.js session/BFF implementation. API delegated-token validation and the
`iss`/`sub` Cosmos key remain unchanged. No cross-repository or API-contract migration is required.
Two-image v2 release candidates are distinct from the strict legacy WASM/v1 lane; promotion must
eventually use exact dev-accepted digests, not rebuilds or runtime revision labels.

---

## 1. Context (C4 — Level 1)

```mermaid
flowchart TB
    fan["Fan (web / installed PWA)"]:::user
    admin["Content admin"]:::user

    subgraph afc["AFC Demo System"]
        web["Public Next.js web\n(legacy Blazor retained until cutover)"]
        api["Core API"]
        ai["AI services (agents / search / ratings)"]
        adminportal["Admin portal"]
    end

    footballData["3rd-party football data\n(football-data.org / API-Football)"]:::ext
    b2c["Entra External ID\n(Google / Apple; X pending provider support)"]:::ext
    foundry["Microsoft Foundry\n(models)"]:::ext
    push["Push / notification channel"]:::ext

    fan --> web
    admin --> adminportal
    web --> api
    adminportal --> api
    api --> ai
    api --> footballData
    web --> b2c
    ai --> foundry
    api --> push

    classDef user fill:#EF0107,stroke:#7a0106,color:#fff;
    classDef ext fill:#eef,stroke:#557;
```

---

## 2. Target-state architecture (all stages complete)

```mermaid
flowchart LR
    subgraph edge["Public web runtime"]
        swa["Next.js Container App\n(legacy SWA retained during migration)"]
    end

    subgraph compute["Compute"]
        coreapi["Core API\n(Container App: afc-api)"]
        ingest["Scheduled Container Apps Job"]
        ratingsfn["Ratings Job\n(afc-fn-ratings)"]
        transferfn["Transfer-News Agent\n(afc-fn-transfer, daily)"]
        adminportal["Admin Portal\n(Container App: afc-admin)"]
    end

    subgraph data["Data & messaging"]
        cosmos["Cosmos DB\n(afc-cosmos)"]
        appcfg["App Configuration\n(afc-appconfig) + Feature Flags"]
        kv["Key Vault\n(afc-kv)"]
    end

    subgraph ai["AI"]
        sk["Semantic Kernel\n(in compute)"]
        foundry["Microsoft Foundry\n(models)"]
    end

    subgraph obs["Cross-cutting"]
        appi["App Insights / Log Analytics"]
        b2c["Entra External ID"]
    end

    ext["Football data provider\n(IFootballDataProvider)"]:::ext

    swa --> coreapi
    adminportal --> coreapi
    swa --> b2c
    coreapi --> cosmos
    coreapi --> appcfg
    coreapi --> kv
    ingest --> ext
    ingest --> cosmos
    cosmos -->|change feed| ratingsfn
    ratingsfn --> sk --> foundry
    ratingsfn --> cosmos
    transferfn --> sk
    transferfn --> cosmos
    coreapi --> appi
    ingest --> appi

    classDef ext fill:#eef,stroke:#557;
```

**Design intent**

- **Core API** owns client contracts and planned Stage 8 governance and throttling. Both Container
  Apps scale from zero in dev and one warm replica in prod, at 0.25 vCPU and 0.5 GiB per replica.
  Startup probes allow up to three minutes; readiness gates traffic only after
  application startup completes. All three probes use the existing `/health` endpoint, which
  indicates process readiness, not upstream availability. Release checks reject degraded status.
  One prod SSR test checks home API content from two locations; dev uses deployment acceptance.
- **Planned ingestion**: a scheduled Container Apps Job writes directly to Cosmos. Its change feed
  supports optional fan-out without a separate event broker.
- **AI features** are isolated Functions using **Semantic Kernel** over **Foundry** models, writing
  results to **Cosmos**, with built-in vector retrieval evaluated later.
- **Config & secrets** are externalized to **App Configuration** (flags) and **Key Vault** (secrets),
  accessed via **managed identity**.
- Public frontend JSON reads retry transient transport/timeouts and HTTP 408/502/503/504 at most
  twice (one- and two-second backoffs, 15 seconds per attempt). Account writes are never retried
  automatically; permanent HTTP errors and malformed JSON remain explicit failures.

---

## 3. Staged architecture evolution

Infrastructure is introduced **only at the stage that needs it**. Every stage keeps a testable
baseline.

### Stage 1 — Local simple site (no cloud)

```mermaid
flowchart LR
    dev["Developer"] --> apphost[".NET Aspire AppHost"]
    subgraph local["Local (Aspire-orchestrated)"]
        webL["Next.js public SSR"]
        apiL["Minimal Core API"]
        cosmosL["Cosmos DB emulator (optional)"]
    end
    apphost --> webL
    apphost --> apiL
    apphost --> cosmosL
    apiL --> provider["football-data.org (free)\nor mock provider"]
    webL --> apiL
```

Testable: unit/component tests + Playwright e2e against the local Aspire run.

### Stage 2 — Deploy simple site to Azure

This diagram records the original deployed baseline. The Next.js candidate uses a separate
Container App; see the migration boundary above. Do not delete SWA or assume its default
hostname can be transferred to that app.

```mermaid
flowchart LR
    gh["GitHub Actions"] --> swa["Static Web Apps (afc-web)"]
    gh --> api2["Core API (Container App)"]
    swa --> api2
    api2 --> appcfg2["App Configuration (flags)"]
    api2 --> provider2["football-data.org (free)"]
    api2 --> appi2["App Insights"]
```

Adds: Bicep IaC, resource groups per environment, App Configuration, monitoring, CI/CD + manual + e2e.

### Stage 3 — Accounts & auth

```mermaid
flowchart LR
    web3["Web PWA"] --> b2c3["Entra External ID\n(Google/Apple)"]
    web3 --> api3["Core API"]
    api3 --> cosmos3["Cosmos DB\n(users, opt-ins)"]
    api3 --> appcfg3["App Configuration"]
```

### Stage 4 — Lineup notifications (event‑driven; API‑Football)

```mermaid
flowchart LR
    ingest4["Scheduled Container Apps Job"] --> apif["API-Football (paid)"]
    ingest4 --> cosmos4
    cosmos4 -->|change feed| notify4["Notification consumer"]
    api4["Core API"] --> cosmos4["Cosmos DB"]
    notify4 --> push4["Push channel (opt-in users)"]
```

### Stage 5–7 — AI features

```mermaid
flowchart LR
    subgraph s5["Stage 5 · Player ratings"]
      ratings["Ratings Function"] --> sk5["Semantic Kernel"] --> foundry5["Foundry"]
      ratings --> cosmos5["Cosmos (ratings)"]
    end
    subgraph s6["Stage 6 · Transfer news"]
      transfer["Daily Agent Function"] --> sk6["Semantic Kernel"] --> foundry6["Foundry"]
      transfer --> cosmos6["Cosmos (news)"]
    end
    subgraph s7["Stage 7 · Search"]
      api7["Core API"] --> cosmos7["Cosmos queries / vector index"]
    end
```

### Stage 8 — Governance & admin

```mermaid
flowchart LR
    web8["Web / future iOS"] --> api8["Core API + policy enforcement"]
    admin8["Admin Portal (Container App)"] --> api8
    api8 --> kv8["Key Vault"]
```

---

## 4. Subscription & environment topology (3‑subscription model)

The diagram is an isolation option, not a requirement for this demo. Under one $150 credit,
retain separate resource groups and identities with a shared $60 owner budget. See
[ADR-0003](docs/ADR/0003-azure-credit-envelope.md) for usage assumptions and migration risks.

| Monthly estimate, both environments | Before | After |
| --- | ---: | ---: |
| App Configuration | $73.00 | $7.30 |
| Standard tests | $52.56 | $8.76 |
| Container Apps before grants | $43.76 | $15.67 |
| Registry, Cosmos, Key Vault and SWA | $5.60 | $5.60 |
| Logs | $0 at low volume | $0–11.39 |
| Total from unrounded prices | $174.91 | $37.32–48.71 |

```mermaid
flowchart TB
    subgraph platformSub["Subscription: afc-platform"]
        acr["Container Registry\n(afc-acr)"]
        sharedai["Foundry (future, budget gated)"]
        ghrunners["Self-hosted runner infra\n(runner group: afc-runners)"]
        obsplat["Central Log Analytics"]
        dns["DNS / Front Door (future)"]
    end

    subgraph devSub["Subscription: afc-dev"]
        rgdev["rg-afc-dev\n(all app resources, dev SKUs)"]
    end

    subgraph prodSub["Subscription: afc-prod"]
        rgprod["rg-afc-prod\n(all app resources, prod SKUs)"]
    end

    acr --> rgdev
    acr --> rgprod
    ghrunners --> rgdev
    ghrunners --> rgprod
    obsplat --> rgdev
    obsplat --> rgprod
```

**Guidance**

- **`afc-platform`** — shared/expensive/long‑lived: ACR, central monitoring, runner infrastructure,
  DNS, and pooled AI capacity for non‑prod. Managed by the platform team; changes are rare and
  reviewed.
- **`afc-dev`** — full app stack at low‑cost SKUs; target of PR/CI deployments. Ephemeral‑friendly.
- **`afc-prod`** — hardened, prod SKUs, restricted access, deploy only via protected `prod`
  environment with required reviewers.
- **Region:** single US region to start — **East US 2** recommended (broad Foundry/model + service
  availability). All resources tagged with region for future multi‑region expansion.
- **Identity:** each environment uses **workload identity federation** (OIDC) from GitHub → Azure;
  no long‑lived cloud credentials in GitHub.

---

## 5. CI/CD flow

```mermaid
flowchart LR
    pr["Pull Request"] --> ci["CI: build + unit/component + lint"]
    ci --> preview["Preview deploy (SWA preview / dev)"]
    preview --> e2e["e2e (Playwright) + smoke"]
    e2e --> merge["Merge to main"]
    merge --> validation["Shared validation at exact commit"]
    validation --> build["Build image digest + neutral frontend once"]
    build --> infra["Bicep what-if + approved changes"]
    infra --> cddev["Deploy dev + smoke + browser acceptance"]
    cddev --> bundle["Verified immutable release bundle"]
    bundle --> gate{"Production approval"}
    gate --> cdprod["Promote same artifacts to prod"]
```

See [docs/CI_CD.md](./docs/CI_CD.md) for workflow gates, identity setup, ownership and drift reporting.
Bicep maintains infrastructure and access roles; application releases own image updates and public
environment configuration. Production frontend startup reads a separate `deployment-config.json`;
the same frontend binaries are promoted without embedding dev settings. Weekly protected what-if
checks report drift but never automatically remediate it.

---

## 6. Feature‑flag strategy

- Backed by **Azure App Configuration** feature manager; evaluated with `Microsoft.FeatureManagement`
  in API and web.
- Flags: `trophy-screen` (**ON**), `lineup-notification` (**ON**), `player-ratings` (OFF),
  `transfer-news` (OFF), `search` (OFF), `premium-tier` (OFF).
- Flags support **targeting filters** (e.g., roll a feature to premium users or a % audience) and are
  changed **without redeploying**. Local dev uses a JSON fallback so the site runs offline.

---

## 7. Azure Well‑Architected Framework mapping

| Pillar | How the design addresses it |
| --- | --- |
| **Reliability** | Warm prod replicas, separate probes, SSR alert, release checks and controlled demo reads during transient configuration outages; scheduled ingestion and optional change feed. |
| **Security** | Entra External ID, managed identities, Key Vault, scoped RBAC and Core API policies; see [SECURITY.md](./SECURITY.md). |
| **Cost Optimization** | Target $35–60/month: dev scale-to-zero, Developer stores, serverless Cosmos, capped logs and 50/80/100% alerts on $10 dev / $45 prod plus the $60 owner backstop. |
| **Operational Excellence** | Everything as code (Bicep + Mermaid + workflows); per‑stage checklists; App Insights/Log Analytics; agentic GitHub for routine PRs; changelog + ADRs. |
| **Performance Efficiency** | Async ingestion; partition-aware Cosmos reads and measured vector retrieval; Foundry model selection per workload. |

> The AI workloads additionally follow the **WAF for AI** guidance: model/version pinning, prompt &
> output logging (privacy‑filtered), grounding via Cosmos retrieval, and human‑in‑the‑loop for user‑facing
> ratings/news.

---

## 8. Data model (high level)

```mermaid
erDiagram
    USER ||--o{ RATING : submits
    USER {
      string id PK
      string b2cSubject
      bool   lineupOptIn
      string tier
    }
    COMPETITION ||--o{ FIXTURE : contains
    FIXTURE ||--o{ RATING : has
    FIXTURE ||--o{ LINEUP : has
    RATING {
      string id PK
      string fixtureId FK
      string playerId
      int    userScore
      float  aiScore
      string source
    }
    TRANSFER_ITEM {
      string id PK
      date   publishedOn
      string summary
      float  confidence
    }
```

- **Cosmos containers** partitioned for scale: `users` (/id), `fixtures` (/competitionId),
  `ratings` (/fixtureId), `transfers` (/publishedOn), `content-index` for search projection.

---

## 9. Naming & tagging standards

**Resource naming (kebab-case):** `afc-<workload>-<env>`

| Resource | Example (dev) |
| --- | --- |
| Resource group | `rg-afc-dev` |
| Static Web App | `afc-web-dev` |
| Core API (Container App) | `afc-api-dev` |
| Function apps | `afc-fn-ratings-dev`, `afc-fn-transfer-dev` |
| Cosmos DB | `afc-cosmos-dev` |
| Scheduled Container Apps Job (planned) | `afc-ingest-dev` |
| Cost / forecast budgets | `afc-actual-dev`, `afc-forecast-dev` |
| App Configuration | `afc-appconfig-dev-v2` |
| Key Vault | `afc-kv-dev` |
| Container Registry (platform) | `afcacrplatform` (registry names are alphanumeric) |

**Required tags:** `app=afc`, `env=dev|prod|platform`, `owner=<team>`, `costCenter=<id>`,
`region=eastus2`, `managedBy=bicep`.

**GitHub (kebab-case):** repos/branches/workflows/labels use kebab-case
(e.g. `ci.yml`, `cd-dev.yml`, `e2e.yml`, branch `feat/trophy-screen`). Markdown files use
`UPPERCASE_WITH_UNDERSCORES`.

---

## 10. Key decisions

- **Football data provider** — start free (football-data.org), upgrade to API-Football when lineups /
  match stats / transfers are needed. See
  [ADR‑0001](./docs/ADR/0001-football-data-provider.md).
- **Frontend = public Next.js SSR candidate** — consumer SEO/mobile priorities; .NET API remains.
  The original Blazor/SWA lane is preserved through approved cutover.
  See [ADR-0002](./docs/ADR/0002-public-nextjs-frontend.md).
- **iOS native deferred** — responsive PWA first; APNs/native path documented in
  [ROADMAP.md](./ROADMAP.md).
