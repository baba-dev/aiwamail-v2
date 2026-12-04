# S0–S5 — Single staging hostname, direct MIAB integration release candidate

**Status: deployment candidate, NOT approved for customer production.** A single GitHub PR holds S0–S5 implementation and acceptance work. The existing public hostname `https://staging-mails.aiwamediagroup.com` is the only staging hostname; do not create a separate demo domain or Worker. The target production hostname, once separately approved, remains `https://mails.aiwamediagroup.com`. No production mail DNS/MX change is required.

## S0 — Runtime, D1 and admission

Cloudflare account `09077d28559be8b83608ec719c75987c` has a newly created D1 database `aiwamail-workspace` (`d2f2bc57-6383-4d9c-bb58-b8f81a2547c8`). All nine additive migrations `0001_auth.sql` through `0009_operation_retention.sql` were applied to this fresh database through the D1 API and recorded in `d1_migrations`; 18 application tables were verified. Do not recreate it or rerun raw migration SQL. Verify `wrangler d1 migrations list` before any future remote apply. D1 is staging state, not a second mail store.

The existing checked-in local Worker `wrangler.jsonc` remains local only. The reviewed `wrangler.staging.jsonc` targets **the same Worker** `aiwamail-staging-preview`, and **the same domain** `staging-mails.aiwamediagroup.com`. It is not an automatically activated deployment. CI only performs a dry-run bundle. Browser origin is an exact literal in the policy; no arbitrary URL config. The production literal hostname requires a separate approval flag and operator evidence before acceptance. Public requests require an edge-provided `CF-Connecting-IP`; never trust `X-Forwarded-For`, query parameters, or caller-supplied socket hosts.

**Configuration needed before replacing the synthetic preview:** a 256-bit random hex `AIWAMAIL_AUTH_KEY` Worker secret and a private `AIWAMAIL_PILOT_MAILBOXES` Worker secret containing **only owner-authorized disposable mailboxes**. Keep both outside GitHub. Configure a securely escrowed encryption key and independent backup key when adopting a rotation policy. The Worker is fail-closed when the secret or allowlist is absent.

## S1 — Office and personal MIAB routing

The default approved office IMAP/SMTP/DAV host is `aiwamail.com`, from operator-supplied MIAB configuration: IMAPS implicit TLS 993, authenticated SMTP implicit TLS 465 and HTTPS DAV `/cloud/remote.php/dav/` (or documented `/remote.php/dav/` if installed version requires). The direct transport is `cloudflare:sockets` `secureTransport:"on"`, not SMTP port 25 and not plaintext fallback.

To connect your personal MIAB **without a new workspace environment**, configure `AIWAMAIL_MIAB_DOMAIN_ROUTES` as an operator-owned exact domain-to-FQDN JSON mapping, e.g. `{"my-personal-domain.example":"mail.my-personal-domain.example"}`. This is an illustrative placeholder; no personal host was supplied. Each mailbox must be admitted in `AIWAMAIL_PILOT_MAILBOXES` and authenticated independently. The same hostname cannot safely represent two distinct MIAB servers for the same email domain without a new stable account-server identity design; do not use arbitrary self-service host fields. The server-selected host follows the verified grant through IMAP listing, Sent reconciliation, SMTP submission, quota and CalDAV/CardDAV, and is never accepted from a client request.

**Acceptance not yet obtained:** Worker-edge TLS handshake to `aiwamail.com:993` and `:465`; real IMAP LOGIN, mailbox LIST and BODY.PEEK, SMTP AUTH/recipient receipt, or actual DAV capability. Office and personal administrators must provide disposable test credentials securely and confirm MIAB backups before any live send. The Cloudflare account's private API access is not a substitute for an actual mailbox credential.

## S2 — Mail delivery / identity

The existing implementation has session-scoped encrypted IMAP credentials, per-mailbox grants and limited MIME reading, durable draft fences, a send/unknown/reconciliation ledger, and restricted outbound admission. Review client behavior against real MIAB and another independent IMAP mail client. Test Unicode subjects and names, attachments, reply/forward, Bcc, durable retries and lost SMTP acknowledgement. A `250` SMTP response is not evidence of recipient delivery. No automatic replay of unknown operations.

The present 5 MiB whole-message read and 256 KiB aggregate outbound attachment limits are **not general-business production limits**. Full streaming mail attachments and rich drafts remain general-availability blockers.

## S3 — Calendar and Contacts

Reuse the existing groupware API, now server-selected per MIAB grant. Gate test-only DAV reads until the operator explicitly enables `AIWAMAIL_DAV_PILOT=yes` for approved mailboxes. Writes require a separate `AIWAMAIL_DAV_WRITE_PILOT=yes`. The current UI is a pilot agenda/contacts dialog, not a complete multi-calendar front end; fully-fledged month/week pages, recurrence/invitations and complex cards require independent review. Never rewrite complex external records destructively. Verify external DAV edits, ETags and timezone behavior with two separate DAV clients.

## S4 — Bookings and AI

Bookings and Groq stay **disabled by default**. Booking writes require a separately verified calendar, per-mailbox owner permission, abuse controls, guest notification plan and reconciliation tests. Public booking publication and password-adapter bridge are explicitly excluded from the first pilot. AI requires verified Groq free tier availability, an allowed sender mailbox, explicit consent, account budgets, provider-failure behavior and privacy approval. Never let an AI suggestion send mail or book a slot unattended.

## S5 — Security, recovery, capacity, release

All thirteen exact-commit evidence gates remain required: CI, SMTP round trip, IMAP Unicode, DAV round trip, browser devices, accessibility, Arabic, official branding, restore drill, rollback drill, capacity, privacy and operator approval. The working `scripts/aiwamail-pilot-preflight.mjs` remains an offline evidence validator, not a deployment authorization. Test actual remote D1 backup/restore, preserve unconfirmed SMTP and booking states, rotate encryption keys with HMAC root preserved, and confirm MIAB backups separately. Measure Workers CPU/subrequests, D1 rows and real MIAB connection concurrency against actual Cloudflare account allowances and budget. Do not assume zero additional charges or sufficient free-tier headroom.

### Safe deployment sequence

1. Require all GitHub PR checks to pass on the exact commit, including the real staged dry-run bundle.
2. Securely configure the **single existing** Worker with the required secret(s), approved pilot mailbox list and reviewed origin. Do not add or rotate a global MIAB administrator token in the Worker.
3. Inspect the fresh D1 migration ledger and obtain an independent encrypted export plus restoration drill. Verify MIAB backup/restore separately.
4. Verify real Cloudflare edge-to-MIAB TLS, login, read-only Inbox, Calendar and Contacts with disposable mailboxes. Enable sending only after explicit recipient policy and verified receipt reconciliation. Host must be publicly reachable and not on a Cloudflare/private socket address.
5. Only after success, replace the existing synthetic Worker using `npx wrangler deploy --config src/aiwamail/auth/wrangler.staging.jsonc`. Verify the existing custom domain binding is retained, `/__health` says `configured` (not a claim of transport verification), and the complete app works with the approved test mailbox. Maintain a known-good rollback Worker version.
6. Never deploy to production `mails.aiwamediagroup.com` or admit real customer mailboxes until the full release evidence is independently verified and signed by the operator. Keep MIAB admin, MX, mail ingress and existing clients untouched.

### Current operator block

No user-supplied disposable MIAB account, password, personal MIAB hostname, actual SMTP recipient acceptance or MIAB backup reference is available. Do not solicit passwords in chat. Configure secrets through authorized Cloudflare UI/secret management. The current public Cloudflare Worker remains the synthetic demo until real readiness; a passing GitHub CI result does not make the demo a real mailbox.
