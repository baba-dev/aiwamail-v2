# Remaining development and release checklist — 2026-12-03

## Review baseline and decision

Main: 1c04e5f45be1819c507d3597c56962c0edf07b51 (through H). Stack: #11 Phase I 0720e7ab8fa3f91af27750d48e3e7f5f3a00916d → #12 J1 11f17512c34a21b69fb0cee492f3ae5d601d1d36 → #13 J2–J6 cca186355ec9cefc605a3a639ec309a2be420e7d. All three were open, draft and mergeable. No reported Actions runs for pull_request, push or workflow_dispatch, and no combined commit statuses. Mergeable is a conflict check, not a passing build. Preserve the prior merge/release gate; none merged in this review. PR #13 explicitly reports upstream typecheck failures, failed Wrangler startup (uv_interface_addresses), unavailable browser executable. Its reported 96 native tests, 65-module syntax, eight local D1 migrations and dry-run bundle pass are contributor evidence, not independently rerun in this review. Reviewer local GitHub checkout still fails DNS resolution. No live resources touched.

Treat J2–J6 implementation as a substantial candidate, not completed acceptance. Do not redo working modules. Use this list to close remaining gaps, in dependency order. P0 blocks merge or customer launch as specified; P1 blocks broad availability or needs explicit scope waiver. New work should be small reviewable PRs stacked on the candidate until the merge gates pass.

## R0 — Build, runtime and merge integrity (P0 merge blocker)
- [ ] Owner enables repository Actions / fork workflow approval if required; identify actual reason no runs are reported. Run both Workspace integration and Upstream regression compatibility checks.
- [ ] Reproduce exact typecheck/lint failures in unchanged DomainDnsDetails and MCP admin-tools; fix actual errors in isolated changes, without suppressing tests or deleting upstream functionality. Capture logs.
- [ ] Install from lockfile, run native syntax, boundary audit, all native suites, apply all eight migrations on clean local D1 and upgrade an existing Phase I database; run Worker dry-run bundle.
- [ ] Run actual Wrangler/workerd smoke on a supported Linux runner; distinguish host uv_interface_addresses from application errors. Run real Chromium browser smoke, not merely API intercept mocks; exercise a real local backend and cookie handling.
- [ ] Inspect bundle imports and configuration; test legacy API/asset denials, disabled modules, cross-account grants, rate limits, CSRF and no private offline caching. Retain the zero-cost/local-only gates.
- [ ] Require both CI jobs to succeed for exact merge candidate, no bypass. Merge #11, verify/retarget #12 to main, re-run checks and merge; then retarget #13, re-run checks and merge. Preserve branches until stack is integrated. Alternatively a reviewed consolidation PR may replace the stack with explicit owner approval. Recheck main after each merge. No production authorization implied.

## R1 — Business mail and delivery completion (P0 pilot; P1 full business scope)
- [ ] Test existing SMTP recipient allowlist and budgets with disposable mailboxes; inbound/outbound external round trip, recipient receipt, Bcc privacy, Unicode, reply/forward, attachment checksums, Sent reconciliation and simulated lost acknowledgements. SMTP 250 alone is not receipt.
- [ ] Fix forward attachment metadata contract: mail/service.mjs compose/context exposes attachmentCount but not availableAttachments, which workspace.mjs consumes. Return bounded metadata only, validate against same grant/source, test the UI and actual forwarded MIME. Preserve reply linkage on resumed reply drafts, or explicitly document the limitation.
- [ ] Test HTML reader in real browser under actual CSP and sandbox, hostile email, nested content, no external requests, fallback to plain text/original. Confirm download Unicode filenames; attachmentResponse still ASCII-sanitizes the header.
- [ ] Drafts: durable revision saves, uncertain APPEND reconciliation, original retention/discard and accurate UI state. Add rich/attachment draft editing without content loss if required for general availability; currently refused.
- [ ] Design practical streaming attachment retrieval/transfer compatible with D1 row size and zero extra cost. Current 5 MiB whole-message inbound and 256 KiB aggregate outbound limits are not general business attachment support. Validate near-limit payloads end to end; defer SMTPUTF8/internationalized address support only with explicit documented scope.
- [ ] Replace fixed lifetime delivery/draft/booking/request caps with safe retention/compaction and replay fencing. Do not delete uncertain operations or idempotency tombstones merely to free capacity. Add pagination and bounded cleanup/operational reconciliation.

## R2 — Production security and recovery (P0 before external pilot)
- [ ] Define production admission and domain/mailbox lifecycle using MIAB authority, explicit tenant allowlist, account disable/revoke, trusted source IP, rate controls and abuse limits. Production hostname remains rejected by localOrigin; create separate reviewed production configuration only after approval. Do not simply remove the guard.
- [ ] Audit every write/read boundary and cross-tenant access; body-read deadlines, request size, secret redaction, key scope, session expiry, in-flight revocation and password bridge permissions. Live synthetic quota, MFA, password-change and verified recovery review; approve alias/sender authorization and operator review workflow.
- [ ] Make disaster recovery operational: consistent D1 export to supported SQLite format, separate MIAB backup, encrypted off-host storage, schedule, independent escrow, actual restore drill, measured RPO/RTO, reconciliation of uncertain SMTP/draft/booking/password operations. Current backup tool is offline SQLite, not a D1 export or scheduler.
- [ ] Exercise encryption rotation across all durable envelope types and rollback; keep HMAC root stable or design explicit replay-identity migration. Enforce post-restore cooldowns and account reactivation procedure. Test schema upgrade/restore across versions.
- [ ] Establish supported incident/monitoring runbooks and operational recovery tools. Do not log passwords, content, guest receipts or recovery proofs.

## R3 — Workspace UX and groupware acceptance (P0 pilot scope; P1 remaining feature breadth)
- [ ] Official approved Aiwa logo and favicon, complete Arabic dynamic strings and errors, RTL, translations reviewed by fluent user, device layouts, keyboard/screen-reader/accessibility, PWA install and logout/offline isolation.
- [ ] Verify actual MIAB Nextcloud/DAV discovery, ETags, external client round trip, calendar timezone and recurring/all-day handling, contact fidelity. Keep unsupported external/complex records read-only until safe round-trip support.
- [ ] Booking notification, confirmed cancellation/reschedule, request expiry/retention, external-client concurrency and public abuse protection. Do not enable public Internet booking admission until verified. Calendar invites/RSVP and recurrence expansion either complete or explicitly defer from launch.
- [ ] Verify Groq consent, BYOK key removal/rotation, provider failure/quota and privacy; auto-analysis does not send, book, or trigger unapproved actions.

## R4 — Capacity and zero-cost envelope (P0 before widening pilot)
- [ ] Measure actual approved Worker edge, D1 usage, MIAB connections, Groq limits/account traffic, idle tabs and peak load for 100 users / 15 domains. Existing 100-operation local sequential CPU benchmark is not representative load evidence.
- [ ] Correct capacity evidence contract: operations/capacity.mjs uses subrequestsP99 despite the readiness document requiring maximum subrequests; require maximum/worst-case (and per-request hard limit), retain p99 latency and CPU, verify no sample exceeds hard limits. Use actual remaining shared free-plan budgets, not nominal totals. Account for peak windows and no extra paid resources.
- [ ] Replace fixed local 60/min perimeter key and global synthetic rate profile with a reviewed production strategy; test legitimate concurrency, admission failures and abuse. Profile costly whole-message reads, key derivation, D1 queries, ledger caps, background/idle polling and retries.
- [ ] Produce commit-bound measured capacity record with 20% headroom, cost risk alert/stop conditions and explicit limits. No estimated substitutes for measurements.

## R5 — Release evidence and controlled pilot (P0 launch)
- [ ] Obtain owner-approved production configuration, exact commit, approved mailbox scope, operator contacts, privacy/AGPL obligations, rollback artifact, schema-compatible rollback drill, backup/restore drill and zero-additional-cost approval.
- [ ] Run all 13 existing launch evidence gates (CI, SMTP round trip, IMAP Unicode, DAV, browser devices, accessibility, Arabic, brand, restore, rollback, capacity, privacy, operator approval). Evidence checker verifies structure and recency, not truth or deployment authorization. Revalidate on the actual merged release SHA.
- [ ] Approve and run staged pilot: 5 internal users / 1 domain, then 20 consenting users / 3 domains, then at most 100 / 15 domains. Hold at least a business day and restore drill per proposed stage; stop on isolation, duplicate send, unexplained uncertainty, recovery or budget failure. Stages are proposed, require owner approval.
- [ ] Separate explicit authorization to deploy and change DNS for mails.aiwamediagroup.com. Keep MIAB webmail fallback and existing admin authority. Production readiness requires evidence, not milestone names or merged PRs.

## Scope boundaries

Drive, teams, MCP, JMAP, public registration and customer admin remain disabled. No new paid service is authorized. No customer data, DNS, deployment or MIAB changes were made during this review. Current candidate is local-only. Decisions on full-size attachments, complete rich mail and advanced groupware can be scoped to general availability rather than pilot only with explicit owner acceptance and honest product disclosures.
