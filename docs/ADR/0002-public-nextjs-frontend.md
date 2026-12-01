# ADR-0002: Public-first Next.js frontend with the existing .NET API

## Status

Accepted for the migration candidate. Azure rollout is a separate approval; the deployed dev site
remains Blazor on Static Web Apps. This decision does not activate identity or real football data.

## Context

AFC Trophy is becoming a public fan-facing product with SEO and mobile priorities. Blazor remains
viable for a .NET demo, but the public experience benefits from useful server-rendered HTML and
small, selective client interactions. The reported outage was an API startup issue, not evidence
that changing frontend frameworks fixes cold starts.

Azure hosting, Entra External ID, Cosmos user identities and the ASP.NET Core API are retained.
Owner-controlled setup must not block anonymous implementation and verification.

## Decision

- Add a pinned Next.js App Router application under `src/afc-web-next`, sharing the root npm
  lockfile. .NET Aspire launches it on port 5183 with the API on 5181.
- Next.js owns public rendering, metadata and local-time/navigation enhancement. The API continues
  owning football integration, application settings, account authorization and persistence.
  No API contracts or sibling repositories change. Runtime schemas check actual numeric fixture
  statuses and explicit source metadata.
- Initially use uncached server reads, request-scoped deduplication, five-second attempt deadlines
  and at most one transient retry. Errors are explicit, not stale, fabricated or empty-success
  fallbacks. Configuration display streams separately and is not an authentication bootstrap.
- Preserve the existing CSS as a deliberate migration dependency and copy attributed public
  assets; do not delete the legacy frontend/host or reinterpret their release checks.
- Use a standalone, non-root Linux AMD64 Node container on Azure Container Apps alongside the API.
  Static Web Apps' hybrid Next.js support is not assumed to be a stable, drop-in production path.
- Supply `API_BASE_URL`, `SITE_ORIGIN`, `APP_ENVIRONMENT` and `INDEXING_ENABLED` at server runtime.
  Do not use `NEXT_PUBLIC_*`, trust request Host for canonicals, or put provider secrets in Next.js.
  App Configuration/Key Vault remain API-owned. Process readiness checks local configuration, not
  remote availability; external monitoring checks actual rendered football content.
- Keep indexing off by default. Page metadata also withholds indexing for synthetic/missing data;
  sitemaps include only actual provider-derived URLs, never invented fixtures.
- Generate a build-embedded revision and an explicit v2 release manifest binding both API and web
  image digests, commit and source run. Candidate publishing is manual, main-only and protected.
  A candidate is not an accepted dev release. Retain the strict v1/WASM delivery lane.
- Use a stable frontend workload identity with only registry-scoped AcrPull, bootstrapped and
  previewed before registry access and frontend deployment. Customer Entra setup is unrelated.
  Keep the existing SWA resource and hostname; its default hostname cannot transfer to ACA.

## Authentication is deliberately deferred

Sign-in, preferences and notifications are unavailable in Next.js even if the API advertises
authentication enabled. There is no fake sign-in, session implementation or local OIDC simulation.

After the owner creates the external tenant/registrations/flow and selects the real web host,
implement maintained External ID-compatible server sessions/BFF, exact Web callbacks, secure token
storage/renewal, CSRF defenses and logout. The API must still receive a delegated access token
with its own audience and `access_as_user` scope. Neither an ID token nor a workload identity
replaces user authorization.

Cosmos IDs hash `iss` plus `sub`; Microsoft documents `sub` as application-specific. Verify actual
API access-token subject continuity before changing clients; never link accounts by email.

## Consequences

Public content works without JavaScript and can be implemented without tenant/provider/domain
setup. The cost is another production runtime, TypeScript dependencies and server-rendering
capacity. Warm replicas and Standard availability tests incur ongoing cost after deployment.
No measured performance improvement is claimed; local browser/container checks are not cloud load
or cold-start benchmarks.

JSON request failure/retry logs contain trace IDs, duration/status/kind and paths, never tokens or
response bodies. W3C trace context is sent to the API; container stdout goes to the existing
Container Apps Log Analytics integration. Full frontend APM and edge/WAF remain later work.

Production promotion must use the exact dev-accepted digests, never rebuild. The protected
Next.js deploy/accept/promote workflow remains an activation-stage task, not the legacy deploy
workflow with weakened checks. Keep previews private and retain conservative what-if coverage.

## References

- [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
- [Azure Static Web Apps hybrid Next.js](https://learn.microsoft.com/en-us/azure/static-web-apps/deploy-nextjs-hybrid)
- [External ID Node web applications](https://learn.microsoft.com/en-us/entra/identity-platform/tutorial-web-app-node-sign-in-prepare-app?tabs=external-tenant)
- [Access-token claims](https://learn.microsoft.com/en-us/entra/identity-platform/access-token-claims-reference)
- [Owner setup](../../SETUP.md#manual-entra-checklist-owner-action)
