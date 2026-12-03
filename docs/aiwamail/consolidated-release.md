# Consolidated R0.2–R5 release candidate

PR #15 includes all four original PR heads #11–14 and their ancestry. No earlier PR was separately merged; retain them until this PR passes and lands. The top candidate is still draft and production blocked. No production account, resource, DNS or credentials touched.

## R0.2 — Integration
Hosted 47183052349: Workspace job passed, legacy lint reported zero errors, TypeScript passed. Available legacy logs show seven failures and runner shutdown, not a complete result. Earlier shared runtime-policy failures no longer appear in available logs after explicit historical SQLite fixture adapters (production runtime policy unchanged). Further repairs adapt actual staged AWS controls, desktop pagination and legacy settings redirects; vCard timing measures CPU rather than concurrent CI wall time. Locale loading aligns keys with the current English schema, preserves valid translations, rejects stale/malformed entries and explicitly falls back to English for gaps. This is not translation certification. Latest CI must confirm all changes.

## R1 — Mail integrity
Forward context returns bounded metadata without attachment bytes, UTF-8 download disposition preserves names, authoritative resumed simple reply drafts retain one parent ID; unsupported rich drafts or complex reference chains are refused. Versioned v2 idempotency keys encode issuance time and randomness. New admission accepts at most 24 hours old / five minutes future, existing matching rows still return their original result. After 48 hours only known-safe terminal delivery history without payload and saved draft fences may compact in bounded batches. Old keys cannot re-admit. Legacy keys, unknown SMTP/APPEND/Sent states and queued/scheduled work are never purged by this mechanism. 0009 indexes eligible histories, no destructive schema migration. Legacy tombstones and unresolved operations can still saturate limits; D1 cost and real retention policy require measurement. MIAB retains actual Sent/draft content. Large inbound/outbound attachment and rich compose limits remain.

## R2 — Security and recovery
JSON stream deadline and existing byte limits fail closed. Existing local-only host guard, mandatory pilot mailbox allowlist, D1 boundary, scoped grants, operator-only password bridge and no privileged key in Worker unchanged. Offline backup/restore and rotation are present; remote consistent D1 export, independent escrow, live MIAB backup/restore, trusted edge perimeter configuration and incident procedures need real operator acceptance. No production config is emitted or activated.

## R3 — Brand and workspace
Official owner-supplied icon and horizontal wordmark copied byte-for-byte from baba-dev/AMG-Web-V3 commit fb548727a6e7ff117dd4bf510cb6b17d22575bad, blobs a5cc6c1762e01ed1906179e5cebaa041091829df and aba275d73e880e9cbf73fc7cd6fc593ef4e7052a. Integrated in chrome, login, tab, boot, Apple touch, 192px manifest and offline shell. Larger PWA install icons remain provisional; official-derived versions and device visual acceptance still needed. Verify Arabic strings, accessibility, real DAV and browser/device behavior. English fallback is explicit, not proof of translation.

## R4 — Capacity
Capacity gate checks maximum subrequests as well as p99; reject insufficient 20% headroom. Actual commit-bound edge, D1, MIAB and Groq measurements still missing. No new paid resources approved.

## R5 — Release
Offline pilot preflight checks all 13 launch gates, exact current Git SHA and clean tracked checkout, recent commit-bound measured capacity, initial scope <=5 mailboxes in one domain, real-shaped D1 ID and fixed production hostname, separate MIAB hostname, operational references, $0 additional monthly cost, disabled public bookings/password bridge. Run node scripts/aiwamail-pilot-preflight.mjs PRIVATE_PLAN.json. No credentials in the input; keep it out of Git. Passing validates input shape only, not the truth of evidence or authority to deploy. No production runtime profile or DNS enabled. Operator must supply actual verified MIAB test configuration, approved disposable sender/recipient and pilot accounts, Cloudflare D1 details, privacy and rollback approvals. A separate reviewed production configuration and deployment authorization are required; do not bypass localOrigin.

## Verification
The preceding successful hosted Workspace job applies to bb2a0165, not later edits. New code has focused regression coverage committed; full exact-revision hosted CI is required. Do not mark release gates as passed from code alone.
