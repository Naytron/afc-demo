# Roadmap — AFC Demo

The roadmap ties **features** to **delivery stages** (see [DELIVERY_PLAN.md](./DELIVERY_PLAN.md)) and
to the **feature‑flag rollout**. Everything is delivered incrementally so a testable baseline is
always available.

---

## Guiding principles

- **Testable baseline every stage** — never break the running Trophy screen.
- **Introduce infra just‑in‑time** — a service appears only when a feature needs it.
- **Flags over branches** — features merge early, hidden behind flags, and roll out via targeting.
- **AI with guardrails** — grounding, confidence, and human‑in‑the‑loop for user‑facing content.

---

## Feature → stage → flag matrix

| Feature | Stage | Flag | Default | Rollout approach |
| --- | --- | --- | --- | --- |
| Trophy standing screen (home) | 1 | `trophy-screen` | **ON** | GA from Stage 1 |
| Accounts & social login | 3 | (core, not flagged) | Configured per environment | Enable after identity tenant/provider setup |
| Lineup notification | 4 | `lineup-notification` | **ON** (configuration only) | Delivery unavailable; requires provider, identity and push setup |
| Player ratings | 5 | `player-ratings` | OFF | Testers → premium → % audience → GA |
| Transfer news | 6 | `transfer-news` | OFF | Internal review → GA |
| Search | 7 | `search` | OFF | Beta cohort → GA |
| Premium account tier | Future | `premium-tier` | OFF | Enables higher‑tier features |
| Native iOS app | Future | n/a | — | After PWA validation (Stage 9) |

---

## Execution order (engineering before manual activation)

```mermaid
flowchart LR
    engineering["A-C: Public Next.js + .NET API, SEO/mobile, containers, Azure preparation"]
    rollout["D: Approved dev rollout + acceptance"]
    provider["E: Owner football key + verified coverage"]
    identity["F: Owner Entra setup, then Next.js sessions/BFF"]
    later["Later: notifications, AI, domains and native iOS"]
    engineering --> rollout
    rollout --> provider
    rollout --> identity
    provider --> later
    identity --> later
```

Public migration is implemented/local-first, not deployed. Full identity integration is deliberately
deferred rather than simulated. Provider activation does not depend on Entra. Retain stage IDs and
flags; the sequence changes dependencies, not historical completion claims.
See [delivery gates](./DELIVERY_PLAN.md#public-first-migration-execution-order).

---

## Near‑term (MVP: Stages 1–4)

- Trophy/standings home + competition detail screens.
- Deploy to Azure with full CI/CD, previews, and e2e.
- Entra External ID social login and account opt-ins (owner-provisioned tenant).
- Live lineup notifications (upgrade to API-Football).

## Mid‑term (Stages 5–7)

- AI player ratings (Foundry + Semantic Kernel) + user ratings.
- Daily AI transfer‑news agent.
- Cosmos retrieval across results/players/ratings/stats.

## Longer‑term (Stage 8+ / Future)

- Core API governance + backend admin portal.
- **Premium account tier** unlocking additional features.
- **Native iOS app** (evaluate .NET MAUI vs Swift) with **APNs** push, replacing web‑push where
  richer capabilities are needed.
- Multi‑region expansion (design already tags region for portability).
- Additional social/data integrations and richer stats.

---

## Explicitly deferred (documented, not in MVP)

- Native mobile apps (iOS first) — **deferred**; responsive PWA ships first.
- Multi‑region / DR — single US region (East US 2) to start.
- CMK encryption, Front Door/edge WAF — noted as future hardening.

See [CHANGELOG.md](./CHANGELOG.md) for what has actually shipped.
