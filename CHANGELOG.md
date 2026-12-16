# Changelog — AFC Demo

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Protected per-environment Standard store retirement after live Developer parity, healthy
  startup, smoke and browser acceptance, with separate owner approval and a fresh drift check.
- Resource-group cost and forecast alerts, workspace ingestion caps and a protected Next.js dev
  core phase for staged App Configuration migration. See [ADR-0003](docs/ADR/0003-azure-credit-envelope.md).
- Protected Next.js production promotion of the exact dev-accepted images, including phased API
  identity bootstrap, reviewed infrastructure previews, deployed acceptance and deployment history.

### Changed

- Right-size both Container Apps, allow dev scale-to-zero and retain one two-location production
  SSR check. Developer configuration refreshes every five minutes; transient startup outages
  permit labeled demo reads only and block release acceptance. Operator cutover is required.

### Fixed

- Infrastructure previews now read the named API's identity, deployed image and configuration
  endpoint directly and flag disabled subscriptions before checking identity.
- Infrastructure preview classification now ignores unrelated `Ignore` results even when they share
  a declared resource type, while still requiring every declared resource to be covered.
- Published-WASM browser tests wait for intercepted requests before teardown and verify loaded
  season data, preventing a request from leaking into the following test.
- Infrastructure preview scope explicitly defers unprovisioned production until
  `PROD_INFRA_ENABLED=true`; dev previews and production template compilation remain enabled.
  Production promotion fails closed until activation, without weakening bootstrap or approval checks.

## [0.1.0-next.1] - 2026-11-30

Initial named **source candidate**, not an Azure release. Acceptance tags and deployment records
are created only after the protected Next.js dev rollout succeeds.

### Delivery and migration corrections

- Updated the local Aspire SDK/AppHost to patched 13.6.5 after clean CI restores identified
  GHSA-f7vh-h5g3-7jrh in 13.6.1; NuGet audit and warnings-as-errors remain enabled.
- Added staged, main-only Next.js dev rollout with protected private previews/fresh apply checks,
  exact two-image readiness, production-container/deployed browser acceptance, immutable accepted
  source tags and durable deployment receipts. No GitHub Release or Next.js production promotion.
- Added package-version-aware release provenance/markers and an npm lifecycle hook maintaining the
  linked README source badge. GitHub-backed badges update only from their actual workflow/history.
- Explicit repository-variable transfer of dev API deployment ownership prevents the retained legacy
  lane from overwriting Next.js releases; both lanes share a rollout lock.
- Default noindex on unavailable accounts and deterministic UTC hydration across differing ICU
  punctuation; production-indexing and browser hydration regressions cover both fixes.

### Added

- Public-first Next.js App Router migration candidate: anonymous SSR home, competition and match
  routes, explicit source/error/empty states, attributed crests and mobile/keyboard/timezone parity.
  Route metadata, trusted canonicals, robots and provider-derived sitemap support default to
  non-indexable demo deployments. Sign-in/session/BFF work is deliberately deferred, not simulated.
- Node 24 npm workspace and non-root Linux AMD64 standalone container, bounded validated API reads,
  W3C correlation/failure logs, production revision marker and API-independent readiness.
  Added SSR fault-injection/browser, contract/retry/cancellation and real-container checks.
- Explicit v2 two-image release manifests and opt-in protected candidate publication, cloud-free
  Next.js CI, separate frontend identity/access/Container App Bicep, read-only private previews and
  mocked bootstrap/adoption checks. Legacy SWA/v1 deployment and tests are preserved.
- ADR-0002 and engineering-first delivery order: public code/verification/preparation first;
  Azure rollout, provider credentials and Entra setup/session integration remain separate later gates.
  No migration deployment, identity activation, provider activation or domain changes performed.
- Dashboard startup hardening: bounded transient retries for public JSON reads, a warm API replica
  in both environments, distinct startup/readiness/liveness probes, and external public-configuration
  availability tests/alerts. Release smoke checks verify both API configuration and the frontend's
  API URL. Includes cold-start recovery, timeout, cancellation and permanent-failure regression tests.
- Secure API-Football activation preflight: verify Arsenal fixtures and full league-table season
  coverage before saving a versioned Key Vault reference and selecting the provider. No credentials
  are committed or sent to the frontend, and Entra stays off. Manual Entra setup has a dedicated
  checklist in `SETUP.md`. Live provider activation still requires an owner-supplied key.
- Hardened Bicep delivery: shared validation gates before dev release builds, checksum-verified
  frontend and digest-pinned API promotion after dev acceptance, approved/rechecked infrastructure
  changes, protected PR/weekly drift previews, and Bicep-owned runtime RBAC with existing GUID
  adoption. Added workflow/provenance/approval regression tests and published WASM configuration
  tests. Public per-environment configuration is now injected after publish, without rebuilding.
  New protected environments and Azure federation/RBAC setup are required before activating these
  workflows; production artifacts are never rebuilt and drift is never auto-applied.

- API-Football foundation for Arsenal Premier League fixtures and standings, with explicit
  provider/season/key validation, bounded requests, caching, safe provider failures and synthetic
  HTTP contract tests. Mock remains the default; live activation requires credentials and coverage
  verification. Provider-specific catalog/metadata prevents synthetic cup results leaking into real
  data, and team identity/crest aliases work with the new provider.
- Arsenal-inspired default dark theme, original cannon/trophy artwork, team monograms, and
  compact responsive season summaries. Explicit fixed-reference sample data, named tables,
  knockout progress, match previews, local-time labels, and recoverable error/empty states
  replace ambiguous demo behavior. Static Web Apps routing supports direct links and refreshes.
- **Stage 3 accounts foundation (in progress):** configurable OIDC sign-in, scoped JWT validation,
  account preferences, issuer-scoped Cosmos profiles, dev Cosmos/Key Vault infrastructure, and
  App Configuration-backed application settings with an on-screen sample value. Exact discovery
  issuer validation and scripts for saving public OIDC identifiers and checking metadata are included.
  Real social identity flows remain disabled until a compatible identity tenant and provider
  registrations are configured. Google/Apple federation is documented for Entra External ID; X is
  not a documented built-in provider and needs a separate supported integration.
- **Stage 2 deployment foundation:** Bicep for Static Web Apps, Container Apps, App Configuration,
  Application Insights, and Log Analytics; OIDC-based dev/prod deployment workflows; preview e2e
  and smoke workflows; and a container image definition for the API.
- **Stage 2 dev deployment:** provisioned the shared ACR, GitHub OIDC managed identities, and the
  live dev stack. Deployed smoke and Playwright validation pass against the Static Web App and
  Container App; production remains protected by the required-release approval workflow.
- **Cloud feature configuration:** the API loads Azure App Configuration through managed identity
  when an endpoint is configured, while retaining JSON-backed flags for local development.
- **Stage 1 local baseline:** .NET Aspire AppHost, Blazor WebAssembly PWA, minimal Core API,
  mock-backed football data, local feature flags, unit/component/Playwright tests, and the `ci`
  build/test workflow. The Trophy home screen and competition-detail view run locally without
  cloud dependencies.
- **Execution playbook** ([docs/EXECUTION_PLAYBOOK.md](./docs/EXECUTION_PLAYBOOK.md)): the per‑stage
  build loop, test gates (G0–G8), branching/PR conventions, environment promotion, and rollback.
- **Stage prompts** ([docs/STAGE_PROMPTS.md](./docs/STAGE_PROMPTS.md)): scoped, testable kickoff prompts
  for Stages 2–9 (one PR per stage).
- **Stage 0 repo foundation:** `.markdownlint-cli2.jsonc` lint config, `.github/CODEOWNERS`, and a
  `docs-lint` GitHub Actions workflow ([.github/workflows/docs-lint.yml](./.github/workflows/docs-lint.yml)).
- **Repo settings as code:** [scripts/setup-github.ps1](./scripts/setup-github.ps1) and
  [docs/REPO_SETUP.md](./docs/REPO_SETUP.md) to apply branch protection, `dev`/`prod` environments, and
  the `afc-runners` runner group.
- **Published to GitHub:** created [`naytron/afc-demo`](https://github.com/naytron/afc-demo) (**public**)
  and applied branch protection on `main`, the `dev`/`prod` environments, and the `prod`
  required‑reviewer approval gate + branch policy. The `afc-runners` runner group is deferred (org‑only).
- Initialized the git repository and added a .NET/OS `.gitignore`.

### Changed

- Account requests now have bounded waits and recoverable timeout/malformed-response errors;
  regression tests verify failed saves never claim success and retries work.
- Moved non-secret runtime settings (football-data provider/base URL, API URL, identity options,
  Cosmos endpoint, and visible environment metadata) into Azure App Configuration, preserving local
  JSON defaults and existing cloud values. Secret credentials are not seeded.
- Replaced request-relative mock kickoff times with a fixed, labeled demo clock so fixtures do not
  drift between visits. Sample tables/results are synthetic, not current competition facts.
- Normalized markdown across the docs to satisfy the Stage 0 lint gate (**0 issues**); refreshed the
  README repository‑layout tree and Stage 0 checklist in `DELIVERY_PLAN.md`.
- Planned: Stage 1 local simple site (Trophy/standings home) — see
  [DELIVERY_PLAN.md](./DELIVERY_PLAN.md).

## [0.1.0] — 2026-07-30

### Added

- Initial **specification package** for the AFC Demo:
  - `README.md`, `ARCHITECTURE.md` (with Mermaid diagrams), `SECURITY.md`, `ROADMAP.md`,
    `SETUP.md`, `DELIVERY_PLAN.md`, `AGENTS.md`.
  - `.github/PULL_REQUEST_TEMPLATE.md`.
  - `docs/BOOTSTRAP_PROMPT.md` — engineered prompt to generate the Stage 1 starting point.
  - `docs/CI_CD.md` — GitHub Enterprise CI/CD strategy + workflow skeletons.
  - `docs/ADR/0001-football-data-provider.md` — 3rd‑party football data API decision.
- Defined the **staged delivery model** (Stages 0–9) with a testable baseline per stage.
- Defined the **3‑subscription topology** (`platform`, `dev`, `prod`), naming/tagging standards, and
  **feature‑flag strategy**.

[Unreleased]: https://example.com/afc-demo/compare/v0.1.0...HEAD
[0.1.0]: https://example.com/afc-demo/releases/tag/v0.1.0
