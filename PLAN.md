# DashDoctor Implementation Plan

## Goal

Build a Cloudflare-hosted web application that connects to a user's Cloudflare account through OAuth, starts a durable audit workflow, streams audit progress to the UI, and produces actionable findings across limits, anti-patterns, security risks, cost optimization, and deployment optimization.

The app should be implemented with Cloudflare Workers, Cloudflare Workflows, Cloudflare Agents SDK, React, and React Router.

## Product Principles

- Use least-privilege OAuth scopes and read-only Cloudflare API access by default.
- Keep OAuth tokens server-side only; never expose access tokens to the browser.
- Prefer deterministic rules for findings, so results are explainable, testable, and stable.
- Use AI only as an optional summarization/explanation layer after deterministic evidence is collected.
- Make the audit engine plugin-based so new Cloudflare products can be added without rewriting the workflow.
- Store enough historical data to compare scans over time, but avoid storing sensitive customer configuration unnecessarily.
- Always show evidence, affected resource, severity, confidence, and remediation for every finding.

## High-Level Architecture

```text
Browser
  React + React Router
  Agents SDK React client
      |
      | HTTPS + WebSocket
      v
Cloudflare Worker
  Static assets
  API routes
  OAuth callback/session handling
  Agent routing
      |
      | Agent state sync / RPC
      v
AuditSessionAgent
  Per-user/per-account audit state
  Starts workflow
  Receives workflow lifecycle events
  Broadcasts progress to UI
      |
      | runWorkflow / workflow binding
      v
AccountAuditWorkflow
  Durable multi-step account scan
  Cloudflare REST API + GraphQL Analytics API collectors
  Rule engine
  Report assembly
      |
      v
D1 + optional R2
  Users, sessions, OAuth connections, audit runs, findings
  Optional raw scan snapshots or large report artifacts
```

## Recommended Cloudflare Resources

- `Worker`: Serves the React app, API routes, OAuth callback, Agent routes, and Workflow classes.
- `Workflows`: Runs the long-lived audit in durable, retryable steps.
- `Agents SDK`: Maintains live audit session state and pushes progress to React over WebSocket.
- `Durable Objects`: Provided by Agents SDK for per-session or per-account Agent state.
- `D1`: Stores users, OAuth connections, audit runs, finding summaries, and encrypted token metadata.
- `R2`: Optional for large immutable audit artifacts such as raw API snapshots, generated reports, or export bundles.
- `KV`: Optional for short-lived OAuth state/PKCE cache, though D1 or Agent state is usually enough.
- `Workers AI`: Optional future addition for natural-language report summaries, not required for MVP.

## Secrets And Configuration

Use Wrangler secrets for sensitive values. Do not put these in `vars`.

- `OAUTH_CLIENT_ID`: Cloudflare OAuth client ID.
- `OAUTH_CLIENT_SECRET`: Cloudflare OAuth client secret.
- `SESSION_SIGNING_KEY`: Random secret used to sign session cookies.
- `TOKEN_ENCRYPTION_KEY`: 256-bit key material used with Web Crypto to encrypt OAuth tokens before D1 storage.
- `APP_BASE_URL`: Non-secret environment variable for OAuth redirect URI construction.
- `ENVIRONMENT`: Non-secret environment variable such as `development`, `staging`, or `production`.

Use `wrangler.jsonc` with a recent `compatibility_date`, `nodejs_compat`, `observability.enabled`, a D1 binding, the Workflow binding, and the Agent Durable Object binding/migration.

## OAuth Design

### Flow

- User clicks `Connect Cloudflare`.
- Worker creates an OAuth authorization URL with `state`, `nonce`, and PKCE verifier/challenge if supported by the configured OAuth provider.
- Worker stores the short-lived OAuth transaction server-side with expiry.
- User authorizes access in Cloudflare.
- Cloudflare redirects to `/api/oauth/callback`.
- Worker validates `state`, exchanges the code using `OAUTH_CLIENT_ID` and `OAUTH_CLIENT_SECRET`, and stores encrypted access/refresh tokens.
- Worker fetches accessible account metadata and lets the user pick the target account if multiple accounts are returned.
- Browser receives only an application session cookie and sanitized connection/account metadata.

### Token Storage

- Store encrypted access and refresh tokens in D1.
- Encrypt with Web Crypto AES-GCM using `TOKEN_ENCRYPTION_KEY`.
- Store token expiry, granted scopes, account ID, account name, and last validation timestamp.
- Rotate refresh tokens on refresh if the provider returns a new refresh token.
- Delete tokens on disconnect.

### Session Handling

- Use `HttpOnly`, `Secure`, `SameSite=Lax` cookies.
- Store session rows in D1 to support revocation.
- Sign session IDs or use opaque random session IDs with server-side lookup.
- Regenerate session after OAuth completion.

### OAuth Scopes

Start read-only and expand only when a collector requires it. The exact OAuth scope names must be confirmed against current Cloudflare OAuth/API documentation during implementation.

Initial target permissions:

- Account read access.
- Zone read access.
- Zone settings read access.
- DNS read access.
- Analytics read access.
- Workers/KV/R2/D1/Queues/Workflows read access where available.
- WAF, Bot, Access, API Shield, Zero Trust read permissions where available.
- Billing/subscription read access if available through OAuth and required for cost optimization.

If Cloudflare OAuth cannot grant every needed read permission, design the UI to mark unavailable sections as `not_authorized` rather than failing the whole audit.

## Frontend Plan

### Stack

- Vite for local development and bundling.
- React for UI.
- React Router library mode for client-side routes.
- Agents SDK React client for live audit state and RPC.
- Minimal component library at first; keep layout simple and data-dense.

### Routes

- `/`: Landing page with product explanation and connect CTA.
- `/login`: Starts OAuth flow or displays connection status.
- `/oauth/callback`: Optional client-side transition page; real callback handling stays in the Worker API.
- `/accounts`: Connected accounts and account picker.
- `/accounts/:accountId`: Account overview and latest audit summary.
- `/accounts/:accountId/audits/new`: Start audit confirmation and audit scope selection.
- `/accounts/:accountId/audits/:runId`: Live workflow progress and result dashboard.
- `/accounts/:accountId/findings`: Filterable findings list across audit history.
- `/settings`: Disconnect account, session information, and data deletion controls.

### Audit UI

- Show workflow phase, completed steps, current step, elapsed time, and estimated remaining work when possible.
- Stream progress from `AuditSessionAgent` state updates.
- Fall back to HTTP polling `/api/audits/:runId` if WebSocket connection fails.
- Show findings incrementally as modules complete, not only at the end.
- Group findings by category: `limits`, `security`, `anti-patterns`, `cost`, `deployment`.
- Support severity filters: `critical`, `high`, `medium`, `low`, `info`.
- For each finding show title, affected resource, evidence, impact, recommendation, links to relevant Cloudflare docs, and whether the finding is blocked by missing permissions.

## Backend API Plan

### Public Routes

- `GET /api/health`: Health check.
- `GET /api/session`: Current user/session metadata.
- `POST /api/logout`: Revoke local session.
- `GET /api/oauth/start`: Start Cloudflare OAuth.
- `GET /api/oauth/callback`: Complete OAuth exchange.

### Authenticated Routes

- `GET /api/accounts`: List connected accounts.
- `DELETE /api/accounts/:accountId/connection`: Disconnect and delete encrypted tokens.
- `GET /api/accounts/:accountId/audits`: List audit runs.
- `POST /api/accounts/:accountId/audits`: Start an audit through the Agent.
- `GET /api/accounts/:accountId/audits/:runId`: Fetch audit run status and findings.
- `GET /api/accounts/:accountId/audits/:runId/report.json`: Download machine-readable report.
- `GET /api/accounts/:accountId/audits/:runId/report.md`: Download Markdown report.
- `GET /api/accounts/:accountId/findings`: Query findings across runs.

### Agent Routes

Use Agents SDK routing for an `AuditSessionAgent` instance named from the authenticated user/account pair, for example `audit-session:{userId}:{accountId}`.

Agent responsibilities:

- Maintain current connection state for open browser tabs.
- Expose callable methods such as `startAudit`, `cancelAudit`, `refreshRun`, and `acknowledgeFinding`.
- Call `runWorkflow()` to start `AccountAuditWorkflow`.
- Broadcast `onWorkflowProgress`, `onWorkflowComplete`, and `onWorkflowError` events.
- Persist compact state useful for reconnects: active run ID, module progress, latest findings count, final status.

## Data Model

Use D1 migrations for all schema changes. Do not edit old migrations after deployment.

### Tables

`users`

- `id`: internal user ID.
- `created_at`, `updated_at`.
- `last_login_at`.

`sessions`

- `id`: opaque session ID hash.
- `user_id`.
- `expires_at`.
- `created_at`.
- `revoked_at`.

`oauth_connections`

- `id`.
- `user_id`.
- `provider`: `cloudflare`.
- `cloudflare_account_id`.
- `cloudflare_account_name`.
- `granted_scopes_json`.
- `encrypted_access_token`.
- `encrypted_refresh_token`.
- `token_expires_at`.
- `last_validated_at`.
- `created_at`, `updated_at`, `deleted_at`.

`audit_runs`

- `id`.
- `user_id`.
- `connection_id`.
- `cloudflare_account_id`.
- `workflow_instance_id`.
- `status`: `queued`, `running`, `completed`, `failed`, `cancelled`.
- `current_phase`.
- `progress_percent`.
- `started_at`, `completed_at`, `failed_at`.
- `error_message`.
- `summary_json`.

`audit_modules`

- `id`.
- `audit_run_id`.
- `module_key`.
- `status`.
- `progress_percent`.
- `started_at`, `completed_at`.
- `error_message`.
- `stats_json`.

`findings`

- `id`.
- `audit_run_id`.
- `module_key`.
- `category`.
- `severity`.
- `confidence`.
- `resource_type`.
- `resource_id`.
- `resource_name`.
- `title`.
- `description`.
- `evidence_json`.
- `recommendation`.
- `docs_url`.
- `fingerprint` for deduplication across runs.
- `created_at`.

`scan_artifacts`

- `id`.
- `audit_run_id`.
- `artifact_type`.
- `storage`: `d1` or `r2`.
- `r2_key`.
- `content_hash`.
- `created_at`.

## Workflow Plan

The `AccountAuditWorkflow` should be durable, resumable, and tolerant of partial failures. A failed product collector should produce a module failure and permission finding, not necessarily fail the whole audit.

### Workflow Input

```json
{
  "runId": "uuid",
  "userId": "uuid",
  "connectionId": "uuid",
  "accountId": "cloudflare-account-id",
  "requestedModules": ["limits", "security", "anti_patterns", "cost", "deployment"]
}
```

### Workflow Steps

- `initialize_run`: Validate session ownership, load OAuth connection, mark audit as running.
- `refresh_token_if_needed`: Refresh OAuth token before expensive API collection.
- `discover_account`: Fetch account details, plans, zones, memberships, and feature availability.
- `discover_zones`: Enumerate zones and classify zone plans, DNS status, settings, and enabled products.
- `collect_usage_and_limits`: Fetch account/product usage and compare against current documented or API-returned limits.
- `collect_security_configuration`: Fetch zone security settings, WAF, DNSSEC, SSL/TLS, API Shield, Access, Turnstile, Bot settings, and relevant Zero Trust posture when authorized.
- `collect_developer_platform_configuration`: Fetch Workers, routes, KV, R2, D1, Queues, Workflows, Pages, Hyperdrive, Vectorize, and related deployment configuration when authorized.
- `collect_analytics`: Query GraphQL Analytics API for traffic, errors, cache, Workers usage, bandwidth, requests, and product-specific usage windows.
- `run_rules`: Execute deterministic rules against collected normalized facts.
- `score_results`: Produce severity counts, category scores, and overall health score.
- `write_report`: Persist findings and optional JSON/Markdown artifacts.
- `finalize_run`: Mark completed and notify Agent.

### Progress Model

Each workflow step updates progress with structured events:

```json
{
  "runId": "uuid",
  "phase": "collect_security_configuration",
  "module": "security",
  "status": "running",
  "progressPercent": 42,
  "message": "Checking SSL/TLS, WAF, and DNSSEC settings",
  "findingsCount": 12
}
```

## Audit Engine Design

### Normalized Facts

Collectors should convert raw API responses into stable internal facts. Rules should not depend directly on raw endpoint response shapes.

Example fact types:

- `AccountFact`: account ID, account name, plan, entitlements, memberships.
- `ZoneFact`: zone ID, name, plan, status, paused flag, nameservers, DNSSEC status.
- `DnsRecordFact`: record type, proxied status, TTL, target category.
- `SecuritySettingFact`: SSL mode, minimum TLS version, always-use-https, HSTS, WAF status.
- `WorkerFact`: script size, routes, custom domains, compatibility date, bindings, placement, observability.
- `StorageFact`: R2 bucket metadata, KV namespace metadata, D1 database metadata.
- `UsageFact`: requests, bandwidth, storage, object count, errors, invocations, CPU, subrequests.
- `BillingFact`: plan, subscriptions, paid features, usage-based cost indicators if authorized.

### Rule Format

Represent each rule as code with metadata:

- `id`: Stable rule ID, for example `security.ssl.flexible_ssl`.
- `category`: `limits`, `security`, `anti_patterns`, `cost`, or `deployment`.
- `severity`: Default severity.
- `requiredFacts`: Fact types needed to run the rule.
- `requiredScopes`: OAuth permissions needed.
- `evaluate(context)`: Returns zero or more findings.
- `docsUrl`: Cloudflare documentation link.
- `tests`: Fixture-based test cases.

### Finding Quality Bar

Every finding must include:

- Affected resource.
- Exact evidence.
- Why it matters.
- Recommended fix.
- Confidence level.
- Whether the rule had complete data or partial data.

## Audit Coverage

### Limits

Initial checks:

- Workers count near account plan limit.
- Worker bundle size near plan limit.
- Environment variable count near per-Worker limit.
- Static asset count near per-version limit.
- Cron trigger count near plan limit.
- KV namespace count and key/value usage where available.
- R2 bucket count, storage, object count, and operation usage where available.
- D1 database count, size, and query usage where available.
- Queues backlog and throughput limits where available.
- Workflows volume, failures, and long-running executions where available.
- Zone-level request body limits and cache object limits based on plan.

Implementation note: hardcoded numeric limits must be centralized in a versioned `limitsCatalog` with source links and dates. Prefer API-returned entitlements where available.

### Anti-Patterns

Initial checks:

- DNS records that should usually be proxied but are DNS-only.
- Orange-to-orange or CNAME flattening patterns that create unexpected routing behavior.
- Flexible SSL on production zones.
- Cache disabled globally while high static traffic is present.
- Page Rules or legacy settings that should be migrated to Rulesets when applicable.
- Workers without recent compatibility dates.
- Workers without observability enabled.
- Worker routes that overlap broadly and unexpectedly.
- Direct public HTTP service calls between Workers when service bindings would be better.
- Excessive Workers subrequest/error patterns visible in analytics.
- R2 public access patterns that bypass intended controls.

### Security

Initial checks:

- SSL/TLS mode is not `Full` or `Full Strict` for active production zones.
- Minimum TLS version is too low.
- Always Use HTTPS disabled on active zones.
- HSTS absent where HTTPS posture is otherwise mature.
- DNSSEC disabled for eligible zones.
- WAF disabled or no managed rulesets enabled.
- Security Level set too low for high-risk zones.
- Bot protections disabled where plan supports them.
- API Shield not configured for zones with API-like traffic patterns.
- Access applications with overly broad policies where authorized.
- Exposed origin DNS records or DNS-only records that reveal origin infrastructure.
- Weak or missing rate limiting for sensitive endpoints where authorized.

### Cost Optimization

Initial checks:

- Low-cache-hit zones with high bandwidth where cache rules could reduce origin egress.
- Paid product enabled but no measurable usage in the analysis window.
- R2 buckets with stale objects and no lifecycle policy where visible.
- Excess Workers invocations caused by overly broad routes.
- Workers or Pages projects with duplicate deployments or unused environments.
- D1/KV/R2 resources with no recent usage where usage APIs permit detection.
- Argo, Load Balancing, Stream, Images, or other paid products with low utilization where billing/usage access permits detection.

### Deployment Optimization

Initial checks:

- Workers missing Smart Placement when they primarily call a centralized origin or database.
- Workers using compatibility dates far behind current date.
- Workers without deployment observability/logging enabled.
- Large static assets bundled into Worker code instead of Workers Static Assets or R2.
- Routes that send static traffic through a Worker unnecessarily.
- No staging/production environment separation where multiple deployments are detected.
- Repeated failed deployments or workflow failures where deployment history is accessible.
- Cache configuration that prevents CDN effectiveness for static resources.

## API Client Strategy

### Cloudflare REST API Client

- Implement a typed `CloudflareApiClient` wrapper around `fetch`.
- Add automatic pagination helpers.
- Add rate-limit handling using response headers where available.
- Add retry with exponential backoff for `429`, transient `5xx`, and network failures.
- Do not retry non-idempotent calls, though the app should only perform read operations for audits.
- Redact authorization headers and sensitive query parameters in logs.

### GraphQL Analytics Client

- Implement query builders for account-level and zone-level analytics.
- Use bounded time windows, starting with 7 days and allowing 24 hours or 30 days later.
- Store aggregated metrics, not raw high-cardinality analytics, unless needed for evidence.
- Mark analytics-dependent findings as unavailable if scopes or product plan do not allow data access.

## Progress Tracking Strategy

Use three layers so the UI remains accurate after reconnects:

- Workflow status is the source of truth for durable execution state.
- D1 `audit_runs` and `audit_modules` hold durable progress snapshots.
- `AuditSessionAgent` state holds the live view and broadcasts updates to open clients.

The UI should reconnect to the Agent, read current Agent state, and then call the REST API to reconcile with D1 if the Agent has no active in-memory state.

## Error Handling

- Missing OAuth scope: create an `info` or `low` finding stating the module was skipped due to insufficient permission.
- API rate limited: retry within the workflow step; if exhausted, mark module partial.
- Product not enabled: mark module `not_applicable`, not failed.
- Unsupported account plan: mark affected checks `not_applicable` or `limited_visibility`.
- Token expired or revoked: mark run failed with `reauth_required` and notify UI.
- Workflow step bug: fail the module and continue when safe; fail the run only if initialization, token refresh, or report persistence fails.

## Security Plan

- Use read-only OAuth scopes for audits.
- Keep all tokens encrypted at rest.
- Keep all tokens server-side.
- Use secure session cookies.
- Validate CSRF for mutating endpoints such as audit start, logout, and disconnect.
- Validate account ownership on every account-scoped request.
- Redact tokens, emails, account IDs where appropriate in logs.
- Provide a data deletion path that removes OAuth tokens, audit runs, findings, and artifacts.
- Add a threat model before production launch covering OAuth callback attacks, session fixation, token exfiltration, SSRF-like API misuse, and report data leakage.

## Observability Plan

- Enable Workers observability in `wrangler.jsonc`.
- Log structured events with `runId`, `accountIdHash`, `module`, `phase`, and `status`.
- Never log OAuth tokens or raw secrets.
- Track workflow duration by module.
- Track collector API call counts and rate-limit retries.
- Track finding counts by category and severity.
- Add dashboard alerts for workflow failure rate and OAuth callback failures.

## Testing Plan

### Unit Tests

- OAuth state validation and callback error handling.
- Token encryption/decryption.
- Session cookie signing and expiry.
- Cloudflare API pagination and retry behavior.
- Rule engine fixtures for each rule.
- Finding fingerprint stability.

### Integration Tests

- Worker API routes with mocked Cloudflare API responses.
- Workflow happy path with fixture collectors.
- Workflow partial-failure path.
- Agent state updates and reconnect behavior.
- D1 migrations and schema compatibility.

### End-To-End Tests

- Connect account using mocked OAuth provider in local test mode.
- Start audit, watch progress, and verify final report.
- Reconnect browser mid-audit and verify state recovery.
- Disconnect account and verify tokens are deleted.

## Development Phases

### Phase 0: Product And API Discovery

- Confirm Cloudflare OAuth registration flow, redirect URI requirements, token endpoint, refresh behavior, and available scopes.
- Confirm which Cloudflare APIs expose the data needed for each planned collector.
- Confirm limits sources: API entitlements where possible, documentation catalog otherwise.
- Decide exact retention policy for audit runs and raw artifacts.

Exit criteria: documented OAuth scopes, API endpoint inventory, and initial rule list with data availability status.

### Phase 1: Project Foundation

- Create Vite + React + React Router app deployed as a Worker with static assets.
- Add Wrangler configuration with Worker, D1, Workflow, Agent Durable Object binding, observability, and secrets declarations.
- Add TypeScript, linting, formatting, Vitest, and Worker test pool.
- Add base routing, health endpoint, and session skeleton.

Exit criteria: app runs locally, deploy dry-run succeeds, types are generated from Wrangler config.

### Phase 2: OAuth And Account Connection

- Implement OAuth start/callback.
- Store encrypted tokens.
- Fetch accessible account list.
- Add account picker and disconnect flow.
- Add session and CSRF protection.

Exit criteria: user can connect, view accounts, refresh page, and disconnect without exposing tokens to the browser.

### Phase 3: Agent-Backed Live Audit Shell

- Implement `AuditSessionAgent`.
- Add React `useAgent` connection for audit pages.
- Implement `startAudit` callable method.
- Implement placeholder `AccountAuditWorkflow` with fake module progress.
- Persist and display audit run progress.

Exit criteria: UI can start a workflow and follow live progress through completion.

### Phase 4: Cloudflare API Client And Collectors

- Implement REST API client with pagination, retries, redaction, and typed errors.
- Implement GraphQL Analytics client for bounded aggregate queries.
- Build collectors for account, zones, DNS, zone settings, security settings, Workers, storage, and analytics.
- Normalize raw responses into facts.

Exit criteria: workflow can collect real account facts with partial failure handling.

### Phase 5: Rule Engine And MVP Findings

- Implement rule registry and evaluator.
- Add initial high-confidence rules for security, limits, and deployment.
- Add fixture-based rule tests.
- Persist findings and show them in the UI.

Exit criteria: completed audit produces actionable findings with evidence and remediation.

### Phase 6: Cost And Advanced Optimization

- Add cost-oriented analytics rules.
- Add paid-product utilization checks where APIs permit.
- Add unused or low-usage resource detection.
- Add Markdown and JSON report export.

Exit criteria: report covers all five requested categories with clear visibility gaps.

### Phase 7: Hardening And Production Readiness

- Add full threat model and security review.
- Add retention controls and account deletion.
- Add workflow cancellation if supported or safe logical cancellation if not.
- Add observability dashboards and alerts.
- Add E2E tests and CI gates.
- Run `wrangler deploy --dry-run`, `wrangler types --check`, typecheck, lint, and test suite.

Exit criteria: production deployment is repeatable, observable, and secure enough for external account access.

## Initial File Structure

```text
src/
  client/
    main.tsx
    router.tsx
    routes/
    components/
    lib/agent.ts
  worker/
    index.ts
    routes/
      auth.ts
      accounts.ts
      audits.ts
    auth/
      oauth.ts
      sessions.ts
      crypto.ts
    cloudflare/
      rest-client.ts
      graphql-client.ts
      collectors/
      facts.ts
    audit/
      rules/
      rule-engine.ts
      findings.ts
    agents/
      audit-session-agent.ts
    workflows/
      account-audit-workflow.ts
  shared/
    types.ts
    schemas.ts
migrations/
test/
wrangler.jsonc
vite.config.ts
vitest.config.ts
```

## MVP Scope

The MVP should not attempt to perfectly audit every Cloudflare product. It should prove the full loop with high-confidence checks across the most common resources.

MVP includes:

- OAuth connection.
- Account and zone discovery.
- Workflow progress in UI.
- Findings dashboard.
- Security checks for SSL/TLS, HTTPS, DNSSEC, WAF visibility, and exposed DNS records.
- Limits checks for Workers, Worker size/configuration, cron triggers, and static assets where visible.
- Deployment checks for Worker compatibility date, observability, route breadth, and static asset patterns.
- Cost checks based on cache hit ratio, broad Worker routes, unused resources where visible, and paid product utilization where authorized.
- JSON report export.

MVP excludes unless easy during API discovery:

- Automated remediation or writes to the connected account.
- Full billing reconciliation.
- Organization-wide Zero Trust audit.
- Every Cloudflare product collector.
- AI-generated recommendations as the only source of findings.

## Key Risks

- Cloudflare OAuth may not expose every read permission needed for a complete audit.
- Some usage, limit, or billing data may not be available through public APIs or may vary by plan.
- A full account scan can hit API rate limits on accounts with many zones or resources.
- Security findings can be noisy without context such as production/non-production classification.
- Cost optimization recommendations can be misleading without billing data and traffic seasonality.
- Long-running workflows need careful partial failure handling to avoid losing the whole report.

## Mitigations

- Make module visibility explicit: `complete`, `partial`, `not_authorized`, `not_applicable`, `failed`.
- Start with conservative high-confidence findings.
- Add account and zone tagging/classification so users can mark resources as production, staging, internal, or intentionally public.
- Cache immutable or slow-changing metadata within an audit run.
- Bound analytics windows and query only aggregate metrics.
- Use stable finding fingerprints to track recurring issues over time.

## Open Questions

- What exact Cloudflare OAuth scopes are available for third-party account review apps?
- Should this be single-user per connected account, or support teams inside DashDoctor?
- What retention period should apply to audit reports and raw scan artifacts?
- Should reports be shareable by link, downloadable only, or private to the authenticated user?
- Is AI summarization required for v1, or should v1 stay fully deterministic?
- Which Cloudflare products are highest priority after Workers, DNS, SSL/TLS, WAF, R2, D1, KV, and analytics?

## Definition Of Done For V1

- A user can connect a Cloudflare account through OAuth.
- The app stores tokens securely and never exposes them to the browser.
- A user can start an account audit from the UI.
- The UI shows live workflow progress and survives browser reconnects.
- The workflow completes with findings across limits, anti-patterns, security, cost, and deployment optimization.
- Every finding includes evidence and a concrete recommendation.
- Missing permissions and unsupported products are represented clearly.
- The app has unit, integration, and E2E coverage for the critical paths.
- The deployment uses Wrangler secrets, generated Worker types, observability, and non-destructive D1 migrations.
