# Roadmap and release gates

Status: proposed. Sequence can change after owner answers; no runtime modifications in this documentation PR.

| PR | Deliverable | Exit gate |
|---|---|---|
| A0 | Fork baseline, license review, CI and isolated test environment | Fork checks actually run (upstream repository condition currently skips them); lint/typecheck/tests/build, dependency/secret checks, deploy preview with synthetic data only; document upstream pin and update strategy |
| A1 | MIAB direct-vs-bridge spike | Test account authenticates, lists folders, opens mail, submits and reconciles Sent; measured free CPU/latency, verified TLS, no DNS changes; record transport ADR |
| B | Identity, authorization and credential lifecycle | Existing credentials or approved alternative, secure sessions, revocation, cross-tenant negatives across every route; no signup or admin privilege leakage |
| C | MailBackend and core inbox | Pagination, search, flags, folders, drafts, attachments, reply/forward, MIME, concurrent external clients and UIDVALIDITY; no permanent full mirror |
| D | Outbound correctness | Authenticated SMTP, idempotency and ambiguous send handling, independent Sent recovery; schedule/undo only if durable tests pass |
| E | Aiwa visual identity and customer UI | Light/dark responsive design, accessible contrast, keyboard, mobile, RTL, loading/error/empty states, source link/attribution, no dead controls |
| F | Groq intelligence | User-triggered tools, explicit confirmation, consent, token budgets, prompt injection and cross-tenant tests, rate-limit degradation |
| G | Customer account center | Quota and allowed identities, password change with reauth, sessions/device info; recovery only after verified mechanism; MIAB admin remains separate |
| H | Calendar, contacts and bookings | Approved storage authority and sync contract; invitations through MIAB, timezone/DST and double-booking tests, public booking abuse controls |
| I | Optional Drive and collaboration | Private R2, quotas, expiration, sharing isolation, authorized delegation; release only if chosen |
| J | Production pilot | CI green, integration and load evidence, backups/restore, security review, user support and rollback runbook; owner-approved rollout |

B/C/D should be integrated before any live-customer exposure. UI/AI may develop in parallel against contract mocks, never real data. Avoid a big-bang rewrite.

## Acceptance test matrix
- Two users from same domain, two unrelated customer domains, disabled account, aliases, read-only/delegated access if enabled; all negative tests across HTTP, realtime, AI/MCP/JMAP, jobs and object downloads.
- Large folder and message pagination, multipart HTML/inline attachments, malformed MIME, non-ASCII names, concurrent flag changes, move/delete, UIDVALIDITY reset, server outage, timeout and reconnect.
- SMTP accepted but response lost; SMTP success then Sent APPEND fails; duplicate request; concurrent send; rejected recipient and partial acceptance; password rotated while job pending.
- Groq rate limit, unavailable model, malicious email instructions, no consent, quota exhausted; mail remains usable.
- Free-tier smoke/profile with target concurrency, scheduled work, background sync and other apps sharing account; record observed usage and headroom.
- Booking race, timezone/DST and cancellation; optional Drive oversize, cross-tenant link and revoked share.
- CI: existing npm ci, db:bundle, lint, tsc, node --test tests/*.test.mjs, build; add protocol fixtures and e2e. Never use real customer messages. Test deploy requires distinct bindings and secrets. No automatic production deploy from PR.
- Backup workspace D1/R2 metadata/objects, validate restore and migration rollback/recovery; existing MIAB backups stay independent. Deployment rollback is not database rollback.

## Upstream strategy
Keep pinned baseline, retain notices and corresponding source link. Review updates in dedicated PRs; no blind upstream self-update or workflow copying. Do not change an existing design decision without owner-approved ADR and the override header required by AGENTS.md. CI must be green and actual checks executed, not skipped. Production deployment and any paid plan require separate explicit approval.
