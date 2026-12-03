# AiwaMail v2 — approved product and engineering charter

Status: Owner-approved product direction, 2026-12-03. Baseline: Mailflare fork at 4bfd81436d2c5ef647ab6160c5ce85db63239376. Technical verification and release gates remain open; this is not authorization to deploy or change production DNS.

## Mission
AiwaMail Workspace is a premium, AI-assisted client portal for existing AiwaMail customers, delivered at https://mails.aiwamediagroup.com. The initial population is approximately 15 domains and 100 users (not measured daily concurrency). One existing Mail-in-a-Box server owns mail, account administration, quotas and authorized addresses. Customers use the workspace; operators continue administering mail via MIAB.

## Binding product decisions
- Zero incremental hosting cost: Cloudflare Free for development and production; existing VPS capacity may be used for a narrowly scoped adapter only if direct Worker transport fails. No paid hosting, paid inference fallback, new server purchase or automatic upgrade. Capacity is a launch gate, not a promise.
- Existing MIAB email/password login, optional workspace MFA. Multiple individually authenticated mailboxes per workspace account, unified inbox, independent credential and revocation lifecycle.
- Bounded encrypted caching and smart synchronization, no full durable email mirror. MIAB remains authoritative; no migration and no MX cutover.
- D1-only application database target. Explicitly approved departure from upstream's three-dialect requirement; reconcile AGENTS.md and migration/test/backup tooling in A0 before any D1-only schema changes. Existing production-independent baseline preserved until tests pass.
- Central free Groq with optional customer-supplied Groq keys. Rewrite, summary, translation, contextual reply, mailbox chat/search, meeting assistance and opt-in automatic incoming-mail analysis. No unattended sending or paid fallback.
- Launch includes Mail, AI, Account Centre, Calendar, Contacts and Bookings. Prefer existing MIAB CalDAV/CardDAV when supported. Drive and unrelated collaboration disabled at launch.
- Clear mailbox-specific quota, password change, verified recovery, session management, allowed identities and alias requests. No customer-controlled mailbox provisioning, quota changes, arbitrary aliases or mail admin.
- Modern design, Fluent-quality mobile interactions, desktop and mobile responsive layouts, installable PWA, accessible light/dark themes. English and Arabic RTL are proposed baseline localization retained from the earlier charter.
- Retain AGPL notices and offer corresponding source. Audit commercial feature gates and separately licensed assets before implementation; no assumed right to bypass entitlements.
- No customer messages, passwords, keys or recovery material in GitHub, public docs, fixtures or logs.

## Delivery priorities
P0 foundations: fork CI, license review, transport spike, identity and isolation, mail correctness, responsive UI, basic Groq actions, zero-cost profiling.
P1 required for launch: account centre and verified recovery, remaining AI capabilities including bounded opt-in automatic analysis, multi-mailbox UX, calendar/contacts/booking, installability and pilot release gates.
Deferred: Drive, delegated/team shared mailboxes, generalized MCP access, third-party mail servers, unrelated collaboration. Disabled routes must reject requests, not merely disappear from menus.

## Success gates
A real synthetic/test mailbox logs in, lists folders, reads and sends with correct Sent reconciliation; actions agree with other IMAP clients. Every linked mailbox is explicitly authenticated and scoped; two unrelated users and same-domain users cannot access each other's data. No production MX or MIAB internals change. All 100-user workload scenarios are profiled within observed Cloudflare and existing VPS headroom, without extra hosting cost. AI failures never block mail. Recovery, quotas, password rotation, calendar/contacts and booking flows pass acceptance tests. PWA installs on supported platforms and does not cache sensitive responses in a service worker. If gates fail, optimize or stop rollout; do not upgrade plans.

## Documents
- [Architecture and modification map](architecture.md)
- [Delivery roadmap and release gates](roadmap.md)
- [Approved owner decisions and verification register](decisions.md)
- [Implementation and acceptance contracts](implementation-contracts.md)

Upstream references: [README](../../README.md), [AGENTS](../../AGENTS.md), [providers](../providers.md), [assistant](../email-assistant-and-mcp.md), [Cloudflare configuration](../../wrangler.jsonc).
