# Security — AFC Demo

This document describes the security posture, identity model, secret handling, and threat
considerations for the AFC Demo. It aligns with the **Security** pillar of the Azure
Well‑Architected Framework and the WAF‑for‑AI guidance. Security controls are introduced
**per stage** alongside the features that need them.

> This is an independent fan demo, not an official Arsenal FC application. Attributed local club
> crests retain their owners' rights; availability from an image source does not grant a license.
> Mock football data is explicitly synthetic.

---

## 1. Identity & access

### End users

- The Next.js candidate currently offers anonymous public pages only. Account routes explicitly
  report unavailable; changing API auth settings cannot create a fake sign-in or enable writes.
  Full server-session/BFF integration is deferred until owner setup. The legacy Blazor SPA's PKCE
  flow is not an implemented Next.js session solution.
- A configured **Microsoft Entra External ID external tenant** provides customer sign-up/sign-in.
  Google and Apple have documented federation setup. X is not a documented built-in provider, so
  don't promise it without a separately reviewed integration. Existing Azure AD B2C tenants may be
  used; B2C stopped accepting new customer purchases on May 1, 2025.
- Anonymous users can always use the default **Trophy** screen; account‑only features require a valid
  OIDC access token.
- Web app uses **PKCE / authorization code flow**; tokens are validated by the Core API (issuer,
  audience, expiry, signature, and required delegated scope). Pin the API's expected issuer to the
  value advertised in the tenant's OIDC discovery document.
- Future Next.js sessions require confidential Web registration, secure server token/session storage,
  CSRF protection, renewal and logout. The API still requires delegated access tokens with its own
  audience and `access_as_user` scope. Never substitute ID tokens, workload tokens or email-based
  account linking. Verify actual API-token `iss`/`sub` continuity before changing frontend clients.

### Service‑to‑service

- **Managed identities** for every Azure service interaction (Cosmos, App Config, Key Vault,
  Foundry). **No connection strings or keys in code or pipelines.**
- **Least‑privilege RBAC**: scoped data‑plane roles (e.g., Cosmos DB Built‑in Data Contributor,
  Key Vault Secrets User) per identity, per environment.
- The prepared Next.js identity is a separately bootstrapped UAMI with only registry-scoped AcrPull.
  It has no football-secret, Cosmos or customer-identity permissions. Anonymous server reads use the
  existing public API, not managed-identity tokens impersonating a user.

### Administrators

- Admin portal (Stage 8) requires an **admin app role**/group enforced by the Core API;
  privileged operations are audited.

### CI/CD

- GitHub → Azure uses **workload identity federation (OIDC)** — no stored cloud credentials.
- Deployments to `afc-prod` require the protected **prod environment** with required reviewers.

---

## 2. Secrets & configuration

- **Key Vault** (`afc-kv-<env>`) stores secrets (e.g., API-Football key, push credentials).
- **App Configuration** (`afc-appconfig-<env>-v2` after cutover) stores non‑secret config and
  feature flags; secret references point at Key Vault. Transient cold-start fallback permits
  synthetic public reads only; no sign-in, account writes, privileged features or persisted secrets.
- Access via managed identity only. **Secret scanning** and **push protection** enabled on the repo.
- Local dev uses **user‑secrets** / `.env` (git‑ignored) and never commits real keys; a mock provider
  removes the need for real keys at Stage 1.
- Next.js runtime origins stay server-side; validate HTTPS (HTTP loopback only locally), reject
  credentials/paths/queries, and never derive canonicals from request Host. There is no arbitrary
  URL proxy or provider key in the browser. Container builds exclude `.env` and dependency/build
  outputs. Revision evidence is embedded at build time, not trusted from a runtime variable.
- Public GETs have bounded deadlines and at most one transient retry, with no fabricated/stale
  fallback. Structured logs contain trace IDs/status/kind/path, not response bodies, tokens or
  confidential settings. Frontend readiness checks local configuration, while external monitors
  verify rendered football content.

---

## 3. Network & gateway

- Stage 8 puts rate limiting, token validation, payload controls and audit in the **Core API**.
- Container Apps use **ingress restrictions**; internal services are not publicly exposed.
- Single US region initially; design leaves room for **Front Door/WAF** at the edge in the future.

---

## 4. Data protection & privacy

- **Encryption in transit** (TLS) and **at rest** (platform‑managed keys; CMK optional).
- Cosmos DB partitioned by non‑PII keys where possible; user PII limited to what the identity
  provider provides + opt-in
  flags.
- **Data minimization**: store only what a feature needs. User ratings are attributable but contain no
  sensitive personal data.
- Notification opt‑ins are explicit and revocable.
- Retention/erasure: user records deletable on account closure (GDPR‑style DSR path documented for
  prod).

---

## 5. AI‑specific security (WAF for AI)

- **Model/version pinning** in Foundry; changes tracked via ADR/CHANGELOG.
- **Grounding**: transfer‑news and search answers are grounded in retrieved Cosmos content with
  **confidence scoring**.
- **Human‑in‑the‑loop** for user‑facing generated content (ratings/news) before broad display.
- **Prompt/response logging** with PII filtering for evaluation and abuse detection.
- **Content safety** filters on generated output; guardrails documented in [AGENTS.md](./AGENTS.md).

---

## 6. Threat model (summary — STRIDE)

| Threat | Example | Mitigation |
| --- | --- | --- |
| **Spoofing** | Fake tokens / IdP impersonation | OIDC token validation, OIDC federation, no static creds |
| **Tampering** | Altering ratings/content | AuthZ on writes, server‑side validation, audit logs |
| **Repudiation** | Denying an admin change | API audit trail via App Insights |
| **Information disclosure** | Leaking keys/PII | Key Vault + managed identity, least‑privilege RBAC, secret scanning |
| **Denial of service** | Abusive traffic / 3rd‑party rate limits | API throttling, caching in Cosmos, scale rules |
| **Elevation of privilege** | User accessing admin ops | Admin role/group, API policy, RBAC separation |
| **AI abuse** | Prompt injection / bad content | Input sanitization, grounding, content safety, human review |

---

## 7. Secure SDLC

- Branch protection + required reviews on `main`; signed commits encouraged.
- **CodeQL** / dependency review + **Dependabot** on PRs.
- **Container image scanning** in ACR; base images pinned and regularly updated.
- IaC (Bicep) reviewed; policy checks in CI (e.g., no public data endpoints, tags required).
- Per‑stage security check in the [Definition of Done](./DELIVERY_PLAN.md#definition-of-done-every-stage).

---

## 8. Reporting a vulnerability

This is a demo repository. For real deployments, report suspected vulnerabilities privately to the
repository owners (e.g., via a GitHub **private security advisory**) and **do not** open a public
issue. Provide reproduction steps and impact; expect acknowledgement and a remediation timeline in the
advisory thread.
