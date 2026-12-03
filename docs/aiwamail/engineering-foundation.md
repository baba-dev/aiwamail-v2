# A0 — engineering foundation

Scope: local/synthetic-only baseline. Based on approved decisions in PR #1. No production resources or credentials.

## Local development
Use Node 22 (upstream CI baseline), npm ci, npm run db:migrate:local, npm run dev; bind loopback only. Copy .dev.vars.example if needed; no real keys or credentials. Local Wrangler bindings emulate D1/R2/Queues/AI/Email for upstream compatibility; they are not an approved production binding list. Local model/email calls are not a tested integration. Do not test with real addresses. CI runs lint, tsc, existing unit suite, new policy tests and build. Standard deploy, upload, remote migrations and alternate-runtime npm entry points intentionally fail. Direct wrangler commands, arbitrary scripts and Cloudflare dashboard actions are not technically prevented by npm guards: operators must not use them. Do not connect this branch to Workers Builds or grant a deploy token. workers.dev and preview URLs are disabled in local config. No live staging until A1 is explicitly scoped.

## D1 transition
Runtime boundary rejects external connection URLs, auth tokens, Hyperdrive, incompatible dialect/driver and Node runtime. Both raw Worker handlers and application getEnv enforce it. Legacy external drivers, packages, schema branches, migration bundles and tests remain for baseline regression evidence. Full removal is a follow-on refactor, before first new schema feature where practical; do not drop historical migration ledgers or disable existing tests. The upstream multi-dialect migration consistency rule remains transitional until removal. Local D1 migration verification and restore are required. No schema changes in A0.

## Upstream independence
Fork CI no longer skips this repository; read-only token, checkout does not persist credentials, cancels superseded runs, no deploy or secrets. Destructive dashboard updater replaced with a failing workflow; Worker no longer runs scheduled auto-updater. Existing UI and helper code for upstream update remains transitional; do not provide update tokens and remove user-visible paths before customer release. Docker publication remains upstream-only. Review upstream changes by PR; preserve baseline 4bfd81436d2c5ef647ab6160c5ce85db63239376.

## License review (initial code inspection, not legal clearance)
The repository is AGPL-3.0. Preserve LICENSE and attribution; publish exact corresponding source and build/install instructions, link in customer UI before launch. Audit dependencies, bundled icons/fonts, assets and any separate agreements.
- src/lib/licenses/service.ts: active Pro or Team controls branding, account management and forwarding; Team controls shared mailboxes; community fallback denies entitlements.
- src/lib/licenses/seats.ts: enabled users count against entitlement seat limit (community fallback 0). This is a material blocker for 100 customers using native provisioning.
- src/lib/licenses/paymug.ts: external license activation/validation at app.paymug.co. Never fabricate license state, keys, responses or use external activation without approval.
- Preserve upstream gates unchanged. MIAB-backed identity and account centre are new architecture; assess legal obligations and independently scoped features, and audit all call sites before adopting or altering gated paths. Zero hosting cost does not establish that separate commercial features are licensed for free. If needed, seek license clarification or implement compliant alternatives before launch.

## Remaining A0/A1 gates
CI must actually run and pass; fork Actions may need enabling. Local runtime/migrations must be exercised. Review dependency advisories and build output; do not conflate static guards with security audit. Inspect actual Cloudflare usage and billing without creating resources, validate free plan binding compatibility, and remove unneeded native mail, external paid services, background jobs and storage before any remote deploy. A1 needs one synthetic MIAB account and approved host, TLS and mail protocol capability. Use existing MIAB admin panel unchanged. No production hostname routing or MX changes.
