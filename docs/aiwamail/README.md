# AiwaMail v2 — product and engineering charter

Status: DRAFT / owner review required. Baseline: Mailflare fork at 4bfd81436d2c5ef647ab6160c5ce85db63239376. This documentation proposes changes; it does not authorize overriding upstream decisions or deploying to production.

## Mission
Deliver an elegant, AI-assisted customer workspace for existing AiwaMail subscribers. Cloudflare Workers is the Free-first application platform; Groq is the default free-tier AI provider. Existing Mail-in-a-Box (MIAB) infrastructure remains authoritative for mail and administrative provisioning. No mailbox migration or MX cutover.

## Confirmed constraints
- Customers use the workspace; the operator continues using the existing MIAB admin panel.
- Modern responsive mail UX and Groq are core. Calendar, contacts, bookings, Drive and collaboration are valuable but phased.
- Retain AGPL notices, attribution and corresponding-source availability for modified network-accessible code. Review separate assets, dependencies and upstream licensing/entitlement terms; do not assume commercial features are freely enabled.
- No real customer data or secrets in development, fixtures, logs, GitHub or public docs.
- Preserve upstream instructions in AGENTS.md, including explicit approval of decision overrides and all three database dialect migrations, until an owner-approved ADR changes them.

## Proposed scope
P0: MIAB-backed login, mailbox operations, correct SMTP submission and Sent reconciliation, tenant isolation, secure sessions, modern mail UX, on-demand Groq writing and summarization, Cloudflare resource controls, staging and fallback to existing webmail.
P1: quota display, allowed identities, verified password change, security center, bilingual English/Arabic RTL, PWA, calendar/contacts and bookings subject to authority decisions.
P2: optional Drive, delegated/shared mailboxes, advanced agents, recovery workflows and additional collaboration. Do not expose incomplete functionality in navigation or APIs.

## Non-goals
No new mail hosting, MX changes, DNS write permissions, self-registration, arbitrary server connections, domain provisioning, customer-managed quotas or MIAB admin UI replacement. No automatic sending by AI. No permanent second mail store by default. No paid provider or infrastructure upgrade without owner approval.

## Success gates (proposed)
A pilot test account logs in with its existing credentials; messages, folders, flags and deletions agree with Roundcube/another IMAP client; sending uses MIAB and yields one Sent copy; repeated ambiguous requests cannot silently duplicate delivery. Two unrelated users cannot access each other's mail, data, agents, attachments or realtime subscriptions. Free-tier CPU, requests, rows, queues and storage are measured under a defined workload. AI failure never prevents email use. Arabic/English layout and mobile keyboard flows pass. No live DNS/MIAB configuration changes are needed.

## Documents
- [Architecture and modification map](architecture.md)
- [Delivery roadmap and release gates](roadmap.md)
- [Owner decision register](decisions.md)

Upstream references: [README](../../README.md), [AGENTS](../../AGENTS.md), [providers](../providers.md), [assistant](../email-assistant-and-mcp.md), [Cloudflare configuration](../../wrangler.jsonc).
