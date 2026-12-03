# Roadmap and release gates

Status: approved scope and priorities, 2026-12-03. No runtime modifications in this documentation PR. Release target: mails.aiwamediagroup.com; ~15 domains/100 users; strict zero incremental hosting cost.

| PR | Deliverable | Exit gate |
|---|---|---|
| A0 | Fork baseline, license review, CI and isolated test environment | Fork checks actually run (upstream repository condition currently skips them); lint/typecheck/tests/build, dependency/secret checks, deploy preview with synthetic data only; document upstream pin/update strategy; approve and reconcile D1-only policy, audit paid bindings and license gates |
| A1 | MIAB direct-vs-bridge spike | Test account authenticates, lists folders, opens mail, submits and reconciles Sent; measured free CPU/latency, verified TLS, no DNS changes; record transport ADR |
| B | Identity, authorization and credential lifecycle | MIAB login, optional MFA, independently authenticated linked mailboxes, unified inbox grants, secure sessions and revocation; no signup or admin privilege leakage |
| C | MailBackend and core inbox | Pagination, search, flags, folders, drafts, attachments, unified inbox, reply/forward, MIME, encrypted bounded cache, adaptive sync, concurrent external clients and UIDVALIDITY; no permanent full mirror |
| D | Outbound correctness | Authenticated SMTP, idempotency and ambiguous send handling, independent Sent recovery; schedule/undo only if durable tests pass |
| E | Aiwa visual identity and customer UI | Modern light/dark design, Fluent-quality mobile interactions, installable PWA, accessible contrast, keyboard, RTL, loading/error/empty states, source link/attribution, no sensitive service worker cache or dead controls |
| F | Groq intelligence | Central free Groq + optional customer keys, rewrite/summary/translation/reply/chat/meeting, opt-in bounded automatic analysis, explicit confirmation, consent, token budgets, prompt injection and cross-tenant tests, rate-limit degradation |
| G | Customer account center | Clear per-mailbox quota, allowed identities, password change with reauth, sessions/device info, alias request workflow and verified recovery; MIAB admin remains separate |
| H | Calendar, contacts and bookings | Probe MIAB CalDAV/CardDAV; integrate if supported; alternative authority requires decision. Invitations through MIAB, timezone/DST and double-booking tests, public booking abuse controls |
| I | Deferred-feature isolation | Drive, team collaboration and unused routes/jobs disabled and tested; no Drive storage allocated |
| J | Production pilot | CI green, representative 100-user integration/load evidence, zero incremental hosting cost verified, backups/restore, security review, user support and rollback runbook; owner-approved rollout |

B/C/D should be integrated before any live-customer exposure. UI/AI may develop in parallel against contract mocks, never real data. Avoid a big-bang rewrite.

## Acceptance test matrix
- Two users from same domain, two unrelated customer domains, disabled account, aliases, read-only/delegated access if enabled; all negative tests across HTTP, realtime, AI/MCP/JMAP, jobs and object downloads.
- Large folder and message pagination, multipart HTML/inline attachments, malformed MIME, non-ASCII names, concurrent flag changes, move/delete, UIDVALIDITY reset, server outage, timeout and reconnect.
- SMTP accepted but response lost; SMTP success then Sent APPEND fails; duplicate request; concurrent send; rejected recipient and partial acceptance; password rotated while job pending.
- Groq rate limit, unavailable model, malicious email instructions, no consent, quota exhausted, customer key isolation/revocation, automatic analysis duplicates and budget exhaustion; mail remains usable.
- Free-tier smoke/profile: proposed 10/25/50 active concurrent sessions, 100 registered users across 15 synthetic domains, bursts and long-tail workloads, shared account usage and existing VPS headroom. Measure actual requests/CPU/rows/queue/storage/network; hold rollout on cap breaches. These are test assumptions, not observed customer usage.
- Booking race, timezone/DST and cancellation; DAV sync conflicts, invite retries; disabled Drive routes and upload attempts rejected.
- CI: existing npm ci, db:bundle, lint, tsc, node --test tests/*.test.mjs, build; add protocol fixtures and e2e. Never use real customer messages. Test deploy requires distinct bindings and secrets. No automatic production deploy from PR.
- Backup workspace D1/R2 metadata/objects, validate restore and migration rollback/recovery; existing MIAB backups stay independent. Deployment rollback is not database rollback.

## Upstream strategy
Keep pinned baseline, retain notices and corresponding source link. Review updates in dedicated PRs; no blind upstream self-update or workflow copying. Do not change an existing design decision without owner-approved ADR and the override header required by AGENTS.md. CI must be green and actual checks executed, not skipped. Production deployment requires separate explicit approval; paid hosting is not permitted under this charter (changing this would require a new owner decision).
