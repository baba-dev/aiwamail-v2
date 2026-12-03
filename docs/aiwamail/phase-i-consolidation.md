# Phase I — Application consolidation and feature isolation

Phase H merged at owner's explicit request without reported CI. Production deployment remains blocked. This is a consolidated local release candidate, not a verified production release.

## Runtime

The isolated src/aiwamail/auth/worker.mjs is the sole intended customer runtime. The historical Mailflare tree remains as licensed upstream reference and separate regression surface; do not deploy its root Worker, Next.js/Node, Docker, or alternate database drivers. Existing deployment blocks remain. The workspace dependency boundary checks reachable imports (only isolated modules, reviewed MIAB protocol, postal-mime, saxes and cloudflare:sockets), one D1 binding, assets and perimeter limiter, no extra cloud services. Static check is not a substitute for bundle inspection. No destructive upstream deletion or license override.

Exact method/path registry rejects disabled or unknown routes before service dispatch; no legacy API delegation, JMAP, MCP, Drive, teams, registration or admin. Session capabilities are derived from configured flags and authenticated mailboxes; never return operator email configuration. Optional buttons removed when unavailable, while outbox history and consent settings remain accessible. Server authorization remains authoritative; client hiding is not an access control. All local access requires loopback origin, explicit local mode, and AIWAMAIL_PILOT_MAILBOXES (comma-separated disposable mailbox allowlist; empty rejects authentication). Previously admitted sessions with removed grants cannot access protected API routes; logout remains available. No customer credential use. Guest receipt status and pending cancellation survive publication being disabled; no new guest admission while off.

## Local commands

Node 22, npm ci; npm run workspace:check; npm run workspace:test; npm run workspace:migrate; npm run workspace:bundle (Wrangler dry-run only); npm run workspace:dev (loopback 8790); npm run workspace:maintain (bounded local D1 cleanup). Browser smoke: npx playwright install chromium; npm run workspace:browser. No automatic remote command; fixed config and dummy DB id, no production secrets or external bindings. Configure only synthetic mailboxes. Root legacy checks retained in CI, not suppressed to manufacture green status. CI workflow dispatch and PR/main triggers; checkout/setup-node v4, migrations, dry-run bundle, synthetic Chromium test, Python bridge syntax, legacy lint/typecheck/tests/build. GitHub repository Actions may need enabling or fork approval. No connector permission to change repository Actions policy or dispatch workflow.

## Lifecycle

0007 adds expiry indexes. Maintenance deletes expired sessions (cascade grants/cache), MFA challenges, old rate records, expired cache and AI reservations in bounded batches. Expired pre-DATA claims fail safe, DATA-pending claims become unknown, uncertain Sent APPEND and bookings remain unknown; expired published availability hidden. No replay, no release of password quarantine, no deletion of idempotency tombstones or queued messages. No unattended scheduled jobs in this profile. Operator runs maintenance locally; production scheduler, retention policy and durable capacity expansion require release review. Permanent delivery/booking/request caps still block long-running use; do not silently delete deduplication records. Backup inventory is not a tested backup implementation.

## Production gate (not passed)

1. Actual clean CI on exact revision, full native suite, actual local workerd/D1 migrations and bundle; browser installability/accessibility and dependency/security review.
2. Existing MIAB version, direct TLS socket behavior, real IMAP/SMTP/DAV/quota integration with disposable accounts; verify password bridge separately. Existing A0 production block intentionally retained.
3. Complete business mail UX (HTML safety, large attachments, Unicode, draft editing, safe scheduled delivery if required), Arabic localization, official branding and accessibility. Current SMTP remains synthetic self-send only.
4. Approved tenant/domain admission, production session/IP rate controls, anti-abuse, key rotation and secret handling; verified encrypted backup/restore and no replay after restore. No public booking admission until abuse/notification/retention policy approved.
5. Representative 100-user/15-domain load, actual free-plan measurements, MIAB capacity, Groq privacy/retention and free-plan verification. No paid services.
6. Operator-approved isolated production configuration, rollback, monitoring, support and recovery runbooks; owner approval before production DNS/route change.

Do not declare production-ready solely because a PR merges. No deployed resources or live data touched.

## Focused verification — 2026-12-03

At b39479a62d815ade8114a99b7268737f96420ae1, seven changed JavaScript files syntax parsed; both policy regression scenarios passed in a JS harness with a URL shim, covering all 60 exact routes (22 disabled by default) and session capabilities. All seven SQL migrations plus the operator maintenance SQL were reconstructed from repository content, matched their exact committed Git blob SHA-1 hashes, and executed in native SQLite. Verified session/grant/cache expiry, pre-DATA safe failure, DATA uncertainty preservation, Sent uncertainty preservation, queued content preservation, expired publication, unknown booking holds, password quarantine preservation, repeat maintenance and foreign-key integrity. This does not establish workerd/D1 compatibility. Further changes restrict public booking admission to the currently approved pilot mailbox and run the boundary check before every local command. Existing legacy root commands are retained for historical regression compatibility; use workspace:* for the isolated application. Native test suite and browser not executed; GitHub checkout DNS unavailable, no Actions run observed. Production blocked.
