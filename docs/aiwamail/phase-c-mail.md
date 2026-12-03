# Phase C — live MIAB mail engine (local profile)

No deployment, real credentials or live mail changes. Phase B merged by owner request without reported CI. Phase C extends the isolated Worker at 127.0.0.1:8790 and does not mount upstream routes.

## Contract
POST /api/v2/mail/{operation}, same-origin cookie, JSON. Existing /api/v2/auth login/link remain unchanged. All mail requests authenticate before reading the body; each operation resolves the session grant server-side and rechecks before returning, and mutations recheck before the command. A remote LOGIN denial invalidates only the affected session/secondary grant (NO/BAD may also be server policy). In-flight operations cannot be undone by revocation. The host comes only from the configured MIAB_AUTH_HOST.

| operation | body |
|---|---|
| folders | grantId |
| page | grantId, folder (default INBOX), limit (1–20), cursor {uidValidity,before} optional |
| search | same page, term (ASCII 1–120 chars) |
| unified | grants [{grantId,limit,cursor}] optional, 1–4 grants per request, 2 simultaneous sockets |
| message | grantId, folder, uidValidity, uid; optional attachmentIndex downloads a single part |
| download | same message identity, EML attachment |
| flag | identity + flag (seen/starred/answered), value boolean |
| move/copy | identity + destination (wire folder ID) |
| trash | identity; unique selectable SPECIAL-USE Trash |
| folder/create | grantId, name (display name, encoded as modified UTF-7) |
| folder/rename | grantId, folder, name; protects INBOX and known special-use folders |
| draft/create | grantId, to/cc/bcc arrays, subject, text; optional replyTo full message identity in same mailbox |
| compose/context | identity + mode (reply, reply-all, forward); safe text/context and suggested addresses |

No credentials, raw commands, arbitrary endpoint addresses or upstream account IDs in public responses. All content is private/no-store; downloads forced octet-stream attachment with sanitized filename. No HTML returned or rendered. MIME parsing via existing PostalMime dependency with strict size/shape bounds. UI must render all string values as text, never innerHTML. No remote resources fetched. Encoded-word headers are raw in listing (display decoding in future UI); opened messages use PostalMime. HTML-only mail can be downloaded until safe HTML rendering in E. Attachments are fetched from the same message and bounded by whole-message size; streaming BODYSTRUCTURE/section fetch and large attachments are pending, not claimed complete.

## Synchronization and mutations
UIDVALIDITY + UID + wire folder + grant is identity. EXAMINE and UID SEARCH restricted to a 128-UID window; no full mailbox UID list. Cursor progresses through sparse windows even when page empty. Next cursor is exclusive UID bound; new messages appear on fresh page, and UIDVALIDITY change forces restart. Internal dates order only within returned windows; unified response returns independent per-mailbox cursors and omitted grants. Global chronological pagination across all mailboxes is not guaranteed; UI must retain per-mailbox buffers and request omitted batches. No message-ID dedup across mailboxes. Concurrent expunge may omit items; cannot substitute another UID. Read uses BODY.PEEK and never sets Seen automatically. Flags explicit UID STORE, verified after command; move requires MOVE capability; trash never uses EXPUNGE or deletes permanently. Copy/draft/create/rename return tagged acknowledgement only. Ambiguous command/verification failure reports unknown, no automatic retries. Draft creation APPENDs a new text-only Draft and returns generated Message-ID on success; updating/replacing existing drafts, idempotent recovery and SMTP sending belong to D. Reply context uses safe text and original identifiers; forwarding attachments and rich composer belong to D/E.

## Cost boundaries
Header partial 4 KiB, 20 messages/page, 128 UID search window, 500 parsed folders, 512 KiB full raw MIME cap, 50 decoded attachments, 16 KiB draft text, 15s connection deadline. No persistent message body or attachments. Optional one encrypted latest INBOX metadata page per session grant, 60s TTL, max 32 KiB cleartext, 256 rows global (~16 MiB ciphertext), FK cascade on unlink/revoke. Cache hit only after fresh login and EXAMINE with matching UIDVALIDITY/UIDNEXT/HIGHESTMODSEQ/count/limit; no CONDSTORE/MODSEQ means no cache. Recheck revision before writing; short TTL and bounded cleanup. No background polling: explicit refresh only, client adaptive cadence to follow in E. Cache optional and failure never blocks remote reads. No R2, paid services or additional database. Local migration is isolated, excluded from backup as derived ephemeral state; consolidate into one production D1 with auth schema before release.

## Verification and release gates
Run local migrations using B's Wrangler config, then npm ci and node --test tests/aiwamail-mail-engine.test.mjs tests/aiwamail-auth.test.mjs tests/aiwamail-miab-probe.test.mjs. Native regression fixtures include fragmented replies, stale UIDVALIDITY, cross-grant denials, wrong UID, explicit mutations, lost response, bounded cache conditions, MIME and draft injection. Actual MIAB test accounts, D1/workerd, existing client agreement, edge CPU/free quotas, full CI and UI integration remain release gates. Test mutation only on disposable synthetic mailbox; no production DNS or MX changes. No claim of complete production mail engine until large/HTML messages, broader Unicode search, draft lifecycle, robust global pagination and the gates above are resolved.

## Additional regression coverage

The shared IMAP wire buffer now uses amortized growth, unread-byte compaction and incremental CRLF scanning instead of reallocating and rescanning the full unread buffer for every chunk. Optional cache failures are isolated from completed mail reads; UIDVALIDITY mismatches still force restart. Native cache tests cover encrypted revision/grant binding, expiry, FK revocation, oversized values and the global row cap. Run `node --test tests/aiwamail-mail-cache.test.mjs` along with the other suites. Mocked-stream verification does not establish native runtime, D1 or real MIAB compatibility.

## Verification record — 2026-12-03

At commit b0946ccb2527b9eb6fa1fe926c0cca1011a7e1c1, executed 12 Phase C regression scenarios plus 7 A1 protocol scenarios from committed test source in a JavaScript harness with mocked stream/socket primitives and mocked MIME parser; all 19 passed. Syntax validation of 11 protocol, service, HTTP, cache and test modules passed. The exact 0001/0002 SQL migrations were copied into native SQLite with their Git blob hashes verified; cache admission SQL passed 256-row cap, existing-row update, cross-account and expired-session rejection, and foreign-key cascade tests. The native Node/Web Crypto cache tests were added but not executed here, and full repository/native dependency tests could not run because this environment cannot resolve github.com. GitHub reported no Actions runs. No live MIAB or actual workerd/D1/edge evidence. Do not interpret these tests as production readiness.
