# Owner decision register

Status: OPEN. Defaults below are recommendations, not approvals. Record accepted answers, rationale, date and owner in ADRs before affected implementation. Never put live hosts if confidential, passwords, API keys or customer lists in this public repository.

| ID | Question | Proposed default |
|---|---|---|
| D01 | One MIAB server or multiple now/later? Approximate version and supported IMAP/SMTP/DAV? | One fixed server now; adapter can grow to allowlisted multiple instances |
| D02 | Is a separate lightweight HTTPS bridge acceptable if direct Worker TCP fails free-tier tests? Where could it run? | Direct first; bridge on separate existing VPS only if required, never modify MIAB-managed internals |
| D03 | Login and persistence: existing MIAB email/password only? Remember me, MFA/passkeys, background sends? | Existing mailbox credentials, workspace MFA, session-bound encrypted credential; opt-in persistent credential only after review |
| D04 | Are customers one mailbox per account, multiple mailboxes, or delegated/shared teams? Can a domain have a customer manager? | Individual mailbox only at MVP; explicit delegation later; MIAB admin only |
| D05 | Number of mailboxes, daily active users, peak concurrency, typical mailbox and attachment sizes? | Measure pilot 25–50 active users; do not claim capacity until load tested |
| D06 | Strict zero-dollar Cloudflare or Free-first with explicit $5 fallback? Which resources/account are already shared? | Strict Free for development; owner approval before paid production upgrade; disable nonessential jobs first |
| D07 | Is caching headers and short-lived message/attachment content allowed, or metadata only? Background sync/push vs on-open? | Private bounded metadata, on-demand sync, no durable body mirror; consider encrypted short TTL cache after privacy review |
| D08 | Groq one centrally managed organization or customer BYOK? Which tasks and budgets? | Central free-only key; opt-in user-triggered drafting, rewriting, summaries and EN/AR translation; hard global/user limits |
| D09 | Launch feature set: mail+AI first, or Calendar/Contacts/Bookings/Drive at launch? | Mail+AI first, then calendar/contacts/bookings; Drive later |
| D10 | Calendar/contacts authority: existing MIAB DAV or independent Cloudflare workspace? | Inspect MIAB DAV first, prefer sync with existing customer data if reliable; choose single authority |
| D11 | Drive policy: disabled, small allowance, or paid add-on? | Disabled for MVP; later per-user and global R2 cap, private sharing |
| D12 | Password self-service scope: verified change, forgot-password recovery, alias request vs self-create? | Change own password only with reauth; approved identities only; recovery via verified external channel or support later |
| D13 | UI name, customer URL, brand assets, languages, design style and PWA? | AiwaMail Workspace, dedicated webmail hostname, official Aiwa assets, light/dark, EN/AR RTL, mobile-first PWA |
| D14 | Distribution and upstream licensing: public source/AGPL compliance, paid Pro/Team entitlement strategy? | Preserve notices, publish corresponding source; audit terms and implement needed functionality compliantly; no assumed license bypass |
| D15 | Retain three database dialects or intentionally Cloudflare D1-only? Keep Docker fallback? | Keep upstream compatibility until explicitly approved; D1 production target |
| D16 | Existing webmail fallback, staging host/test account, CI/CD release policy? | Existing Roundcube fallback; isolated staging, synthetic fixtures, manually approved production deployment |
| D17 | Privacy: AI processing consent, Oman data-transfer review, retention/deletion policies? | Opt-in AI, minimize context, verify provider settings/terms, redact logs, documented retention and customer consent |
| D18 | Internal operator controls for AI quotas/features and diagnostics, separate from MIAB? | Small operator-only workspace settings; no mail server administration |
