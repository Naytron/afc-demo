# ADR 0003 — Keep the demo within its monthly credit

- **Status:** Accepted for implementation; deployment requires protected previews.
- **Related:** [Architecture](../../ARCHITECTURE.md), [delivery plan](../../DELIVERY_PLAN.md),
  [owner runbook](../CI_CD.md#cost-controls-and-store-migration).

## Context

Exhausting the $150 monthly benefit can disable the subscription. Target **$35–60/month** at
demo traffic, not $150 of planned commitments. Treat dev, prod and platform resource groups
sharing that benefit as one spending boundary. The three-subscription topology is a future
isolation option, not three free allowances.

## Estimated monthly cost

USD, East US 2, 730 hours, both environments provisioned, [retail rates](https://prices.azure.com/api/retail/prices)
checked 2026-12-16. Not a billing read, forecast guarantee or claim that prod exists.

| Item | Before | After | Assumptions |
| --- | ---: | ---: | --- |
| App Configuration | $73.00 | $7.30 | Two stores at $1.20 vs $0.12/day, no overage |
| Standard availability | $52.56 | $8.76 | 12 vs 2 executions every five minutes at $0.0005, before retries |
| API and Next.js | $43.76 | $15.67 | 10% active time for warm replicas; each dev app active 20 hours after |
| Shared Basic ACR | $5.07 | $5.07 | $0.1666/day, no excess builds or storage |
| Cosmos serverless | $0.50 | $0.50 | 1M RU and 1 GB combined, $0.25 each |
| Key Vault / free SWA | $0.03 | $0.03 | 10K standard vault operations |
| Analytics logs | $0 at low usage, uncapped | $0–11.39 | $2.76/GB over one shared 5 GB grant, up to modeled caps |
| **Total from unrounded inputs** | **$174.91 at low log volume** | **$37.32–48.71** | Excludes other usage below |

[Consumption compute](https://learn.microsoft.com/en-us/azure/container-apps/billing) uses
$0.000024 active or $0.000003 idle per vCPU-second and $0.000003 per GiB-second. Before grants,
minimum replicas alone cost $35.48–118.26 before and $11.83–39.42 after (all idle to all active).
Idle pricing depends on actual CPU and network traffic. The shared 180K vCPU-second and 360K
GiB-second grants may reduce this. Extra replicas, requests, egress, retries, notifications,
registry tasks, temporary store overlap, job runs and future AI usage are not included. Reprice
with actual Cost Management data and compare credit remaining before activating new features.

## Decision

- Both apps use 0.25 vCPU and 0.5 GiB. Keep one warm replica each in prod after the earlier API
  startup outage, up to three each. Dev accepts cold starts and scales to zero, maximum one each.
  Verify peak memory, throttling, latency and startup with the intended data and identities before
  promotion. Revert sizing through a reviewed template change if capacity is inadequate.
- Use Developer stores, not Free (one per subscription, 1,000 requests/day). Developer has no SLA.
  [3,000 requests/day are included](https://azure.microsoft.com/en-us/pricing/details/app-configuration/);
  additional requests cost $0.04/1K. The [hard limit](https://learn.microsoft.com/en-us/azure/azure-app-configuration/faq)
  is 6,000/hour per store. Startup reads unlabelled settings and flags. Request-driven checks
  include health traffic: one sentinel and one flag page every five minutes give about 576/day
  for one busy replica, 1,728 for three versus 17,280 at 30 seconds. That leaves 1,272 included
  requests for startup, reloads, retries, pages and operations at three replicas. Seeding lists
  existing keys, initializes missing settings/flags and updates two endpoints; identity/provider
  changes add writes. These are not hard bounds: monitor request count and 429s after rollout.
- Warm refresh failures retain cached values. On a transient store startup outage serve only
  visibly labeled synthetic reads, disable sign-in, account writes and privileged flags, log the
  failure and return HTTP 200 with `status: degraded` at `/health` for process probes. Smoke checks
  reject degraded replicas. Restart through protected deployment after recovery; authentication
  and provider registration are startup-bound. Invalid values, denied access and Key Vault
  resolution failures do not authorize fallback. No secret or last-known configuration is copied
  to disk.
- Run one prod SSR check from Virginia and California every five minutes; alert if both fail.
  The trophy heading requires the home API, but does not prove configuration, freshness or
  sign-in. Dev uses release smoke and browser acceptance. Reduce routine request logging and
  drop successful health-request telemetry. [Workspace caps](https://learn.microsoft.com/en-us/azure/azure-monitor/logs/daily-cap)
  of 0.05 GB/day dev and 0.25 prod may overshoot, exclude some data and leave gaps until reset.
- Pair actual and forecast notifications on the same monthly allocation: $10 dev, $45 prod.
  Use 50/80/100% thresholds and a separately owned $60 subscription backstop ($30/$48/$60)
  covering the shared registry and unrelated charges. [Budgets](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets)
  are delayed warnings, not circuit breakers; forecasts need history and may be unavailable.

## Persistence and future stages

Keep serverless Cosmos while load is intermittent. The planned scheduled Container Apps Job
writes idempotent football projections to Cosmos. Read by partition and ID; use its change feed
for fan-out only when needed, with duplicate-safe consumers. Do not provision Event Hubs.
Monitor RU per read/write, throttling, partition skew, fan-out lag and growth. Compare measured
serverless cost with provisioned throughput before sustained traffic warrants changing tiers.

For Stage 7, first use partitioned queries, then evaluate built-in Cosmos vector search against
relevance, latency, indexing/storage and RU budgets rather than adding an always-on AI Search
service. Stage 8 keeps authorization, validation, throttling and audit in the API instead of
API Management. These are planned capabilities, not deployed replacements. Revisit dedicated
services only with measured need and funded headroom.
