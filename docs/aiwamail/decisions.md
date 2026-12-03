# Owner decision register — 2026-12-03

Status: product decisions accepted; verification items and unselected operational details remain open. Owner submitted the configuration brief on 2026-12-03. The following records explicit choices, not inferred approval of unrelated changes. No secrets or private infrastructure addresses belong in this public repository.

| ID | Status | Decision |
|---|---|---|
| D01 | Accepted / verify | Single existing MIAB server. Discover version and supported protocols through safe staging tests; no server address in public docs. |
| D02 | Accepted | Cloudflare-first direct mail transport; separately hosted adapter on existing VPS capacity only as fallback. No additional hosting spend. Actual fallback host pending. |
| D03 | Accepted / verify | Existing MIAB email/password, optional workspace MFA. Encrypted session-bound credentials proposed; exact lifetime and unattended credential capability pending security validation. |
| D04 | Accepted | Multiple individually authenticated mailboxes with unified inbox. No implied team delegation/domain-wide access. |
| D05 | Accepted / measure | Approximately 15 domains, 100 users. Peak concurrency, message sizes, daily traffic unknown; benchmark realistic workloads and conservative stress scenarios. |
| D06 | Accepted | Absolutely zero additional hosting cost. No paid Workers plan, paid add-ons, new VPS or metered overages. If impossible, stop and report; do not weaken correctness/security. |
| D07 | Accepted | Bounded encrypted caching, smart synchronization; MIAB authoritative, no full mirror. TTL/byte/row thresholds provisional and subject to profiling. |
| D08 | Accepted | Central free Groq plus optional customer keys. Rewrite, summary, translation, reply, mailbox chat, meeting assistance, automatic analysis. Auto analysis explicitly opt-in and budget-limited; no auto-send. |
| D09 | Accepted | Launch Mail + AI + Account Centre + Calendar + Contacts + Bookings. |
| D10 | Accepted / verify | Integrate MIAB CalDAV/CardDAV if supported. Discover DAV version, endpoints, auth and sync capability; alternative authority needs approval if unsupported. |
| D11 | Accepted | Drive disabled initially; enforce server-side and UI disablement. |
| D12 | Accepted / verify | Quota display, authorized identities, signatures, password change, verified recovery, session management and alias requests. Recovery proof/channel and alias approval workflow to validate; no customer privileges for quota/domain/mailbox provisioning. |
| D13 | Accepted | AiwaMail Workspace at mails.aiwamediagroup.com. Modern design, Fluent-quality mobile UI and installable PWA. EN/AR and light/dark retained as proposed defaults, official asset files pending. |
| D14 | Open legal gate | Existing AGPL obligations apply; preserve notices and corresponding source access. Review Pro/Team gates and separately licensed assets before touching them. No authorization to bypass. |
| D15 | Accepted | Cloudflare D1-only. Explicit approval to change upstream three-dialect architecture for this fork; A0 must reconcile policy, tests, migration tooling and historical migration handling. Do not remove unrelated features or license terms. |
| D16 | Pending operational details | Production hostname selected, staging/test account, existing webmail fallback and deployment authority to verify. Default isolated staging, no production deployment from PR. |
| D17 | Pending compliance verification | Default explicit consent, minimal AI content and retention, encrypted caches, no content logging; verify Oman data-transfer/privacy requirements and provider terms before pilot. |
| D18 | Proposed operator boundary | Narrow workspace-only configuration/diagnostics (AI quotas, feature flags, health); all mail administration remains MIAB. No customer admin access. |

## Approved upstream decision overrides
- Local password/account system -> MIAB-backed authentication with individual mailbox grants and optional workspace MFA.
- Native delivery/storage/domain provisioning -> MIAB authority, external adapter, no public signup, no native domain/MX management in this deployment.
- Three DB dialects -> D1-only for AiwaMail.
- Launch feature scope -> Drive disabled, required workspace modules as above; central free AI plus optional customer keys.
These are product-level approvals. In each implementation PR identify the exact existing decision and source, use AGENTS.md's override header, and avoid unrelated changes. CI fork enablement is part of the agreed preparation plan; upstream license gating remains unapproved for change.

## Open implementation gates (not another product questionnaire)
MIAB version and fixed host, actual free-tier account consumption/billing configuration, test identities, IMAP/SMTP/DAV capability, recovery proof design, license/entitlement review, approved production release window and official brand assets. Operational details should be provided securely when needed, never pasted in public docs. No production deploy or DNS change has occurred.
