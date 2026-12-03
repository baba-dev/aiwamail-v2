# Architecture and modification map

Status: proposed, not implemented. Validate on a disposable test account and isolated staging resources.

## Data authority
| Data | Authority | Workspace policy |
|---|---|---|
| Mail, folders, flags, drafts, sent, trash | MIAB/Dovecot | Fetch on demand; bounded private cache; no permanent full mirror |
| Delivery and envelope sender | MIAB/Postfix | Authenticated submission; authorized From only |
| Mailbox existence, quotas, aliases, passwords | MIAB | Read own data; narrowly scoped self-service later |
| Workspace identities, sessions, preferences, signatures, feature entitlements | D1 | Bound to stable mailbox/account identity and tenant |
| Calendar/contacts | Pending ADR | MIAB DAV vs workspace-native, never two independent writable authorities |
| Bookings | Workspace | Transactional slot claims, signed public links and invitation outbox |
| Drive | Optional R2 + D1 | Private objects, quotas, lifecycle, separate from mail storage |
| AI | Groq via Worker | Explicit consent, bounded context, per-user budgets, minimal retention |

Browser -> Cloudflare Worker/static assets -> authenticated MailBackend -> MIAB IMAP/SMTP (or scoped HTTPS bridge if direct sockets fail); separate workspace services use D1/R2/DO only as needed. No new MX or DNS routes. Use fixed operator-approved hosts and verified TLS. MIAB continues serving existing clients.

## P0 technical spike
Reuse the existing IMAP import parser/transport where suitable, but treat import and live synchronization as different systems. Test Worker TCP/TLS to MIAB IMAPS 993 and SMTP 465 or STARTTLS 587; verify certificates, timeouts, disconnects, connection limits, MIAB bans, CPU and socket restrictions. Do not open port 25 from Workers. Compare direct sockets with a separately hosted, narrowly scoped HTTPS adapter using mature IMAP/SMTP libraries. Never patch MIAB-managed files for convenience. If direct socket path cannot meet correctness/free CPU goals, report measurements and obtain owner choice before bridge deployment.

Introduce a typed MailBackend interface for list/select folders, paginated headers, body/attachment streams, search, flags, move/copy/delete, draft save, send and quota/identities capabilities. Derive ownership server-side from session, not supplied mailbox IDs; no raw host/port/IMAP commands exposed. Reconcile UIDVALIDITY, UID, MODSEQ where supported, special-use folders, modified UTF-7/UTF8, concurrent writes, reconnects and expunges. Never treat sequence numbers as stable IDs. Use IMAP search initially; prefer server-side pagination and bounded MIME processing. Stream attachment data where possible; disallow shared CDN caching of private data.

### Send integrity
SMTP acceptance and IMAP APPEND are distinct. Stable operation and Message-ID, outbox states queued/submitting/accepted/sent-copy-pending/complete/failed/unknown, idempotency per customer and operation, conservative retry policy. On lost SMTP response after DATA mark unknown, reconcile and ask user rather than blindly resend. Retry Sent copy independently; verify whether server already creates it. Preserve MIME bytes and avoid duplicates. Scheduled send needs a durable job and approved credential lifetime; hide until proved.

### Identity and security
Existing login route verifies a local D1 password; replace or adapt only after explicit decision approval. Propose existing MIAB credential verification, local workspace session and just-in-time profile, no independent mail password. Need revocable secure server-side credential strategy for IMAP/SMTP: short-lived session-bound encrypted credential or supported delegated/app credential, validated with actual MIAB. Persistent background jobs require separate approval. Never store plaintext credentials or expose them in browser storage. Use envelope encryption, key versions and rotation, secure HTTP-only cookies, CSRF/origin checks, rate limits, MFA/step-up, revocation on password change, and account disable checks. Domain alone does not grant access to other users. Tenant and mailbox authorization mandatory for every route, search, queue, DO/WebSocket, JMAP/MCP and file access. Disable unneeded surfaces server-side.
MIAB privileged APIs must not be a generic proxy; prefer IMAP QUOTA where supported and a narrow separate service only for required self-service. Verify current password or recovery proof; no customer quota increases or arbitrary aliases. Separate service secrets; redact logs. HTML mail sandbox/sanitization, remote images off by default, safe downloads, content limits, SSRF defenses and attachment scan policy.

## Repository changes (proposed)
| Existing boundary | Modification |
|---|---|
| wrangler.jsonc, worker.ts | Separate staging/prod resources, remove mail routing/sending bindings only after new path works, keep needed realtime/queue bindings |
| src/app/api/import/imap/* and src/lib/import/* | Inspect and reuse transport; do not route live mailbox operations through importer |
| src/app/api/auth/* and src/lib/auth/* | MIAB-backed identity, session credentials, disable registration, preserve MFA and origin checks |
| src/app/api/messages/*, folders, send/* and mail services | Route all reads/writes and AI mail tools through MailBackend; remove reliance on D1 message authority |
| src/app/api/domains/*, inbound/*, provider-events/* | Remove/deny customer access and deployment DNS mutation; no CF_TOKEN with zone-wide write privileges |
| src/app/api/mailboxes/*, accounts/* | Map verified MIAB accounts and authorized aliases; disable local provisioning |
| src/lib/agent/*, src/app/api/admin/agent/* | Groq default provider, approved models, limits, scope tools, retain approval UX |
| src/app/api/licenses/* | Audit rights and upstream entitlements; choose compliant implementation before changing any checks |
| src/app/api/calendar/*, booking/*, drive/* | Preserve selectively behind approved feature flags; establish data authority |
| .github/workflows/checks.yml | Existing upstream-only condition skips this fork; enable fork CI with owner approval |
| .github/workflows/deploy-update.yml | Audit upstream updater and isolate from production; no overwriting fork customizations |
| Existing locale/UI/assets | Replace product branding, unify design, retain required attribution, English/Arabic RTL |
| src/db/schema/index.ts and drizzle/* | Add migrations all dialects per AGENTS.md until explicit scope change; update backup manifests and bundles |

Paths describe inspected areas and planned boundaries, not a complete dependency graph. Audit all alternative entry points (JMAP, v1, MCP, import, worker queues, public links) before a feature is enabled.

## Groq
Use existing OpenAI-compatible adapter with https://api.groq.com/openai/v1; secrets only on server, runtime model catalogue and capability probes rather than hard-coded unverified IDs. Start with compose rewrite, grammar, translate EN/AR, summarize selected mail/thread and proposed reply. No auto-draft on every email. Per-user/tenant/org rate and token budgets with atomic reservation, bounded context/output, rate-limit retry/backoff, cancel and circuit breaker; do not spill to paid models automatically. Prompt-injection resistance: email content is untrusted data, tools use server auth, no secrets, no sending or mutating mailbox without explicit confirmation; MVP read/draft only. Consent and retention notice for external processing; verify Groq terms/retention and Oman data-transfer obligations before pilot.

## Free-first operations
Keep Wrangler and existing framework initially; profile before rewriting. Static assets, lazy load, cursor pagination, bounded metadata cache and on-demand sync with backoff/visibility; avoid always-on per-user polling/DOs. Disable unused inbound mail, paid email sending, image transformations and Workers AI if not required. R2 only for explicitly needed private temporary objects/Drive with quota and TTL; D1 indexed metadata/preferences; queues only durable work. Track account-wide usage and isolate resource names. Reference current limits at implementation, not historical figures: https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/platform/pricing/. No automatic plan upgrade. At limits degrade AI/Drive/background sync first; never claim success for unperformed mail mutations. Existing Roundcube remains fallback. Measure actual latency, CPU, memory, rows, operations and MIAB load before launch.
