# Production MIAB web workspace — mail.aiwamediagroup.com

## Purpose and scope
This release promotes the **existing Cloudflare Worker and D1 runtime**, without creating another Worker or changing MX/SPF/DKIM, from `staging-mails.aiwamediagroup.com` to `mail.aiwamediagroup.com`. Production authentication uses the **existing MIAB mailboxes** over IMAPS 993. SMTP submission uses implicit TLS on 465. Calendar and contacts use approved HTTPS Nextcloud DAV. Existing MIAB admin and mail server remain the source of truth.

This is the AiwaMail MIAB workspace, **not** the independent upstream Mailflare platform at `src/app/(auth)/setup`. The AiwaMail Worker deliberately serves neither `/setup` nor the upstream Mailflare admin / Drive / team / DNS routes. Those depend on a separate full Vinext application, R2, Queues, and management credentials, and its domain setup may offer to replace existing MX records. Do NOT configure Cloudflare Email Routing for existing MIAB mail domains. To use original Mailflare, design a separate, gated migration and mail domain, explicitly authorize any DNS cutover, and preserve existing message delivery.

## Existing resources (no additional environments)
- Worker: `aiwamail-staging-preview` (name retained to avoid an additional Worker)
- D1: `aiwamail-workspace`, UUID `d2f2bc57-6383-4d9c-bb58-b8f81a2547c8`; nine migrations already applied
- Existing code host: `aiwamail.com` (operator-specified, IMAPS 993, authenticated SMTP 465, DAV HTTPS)
- Production custom domain: `mail.aiwamediagroup.com` in existing Cloudflare zone `aiwamediagroup.com`
- Historical staging hostname: GET/HEAD redirects to the production hostname (no cookie or POST redirects).
- Session authentication binds encrypted mailbox credentials to their original approved MIAB host; users must reauthenticate if server mapping changes.
- Production email admission: exact operator-managed comma-separated `AIWAMAIL_ALLOWED_MAILBOX_DOMAINS`, initially `aiwamail.com,aiwamediagroup.com`. Only valid credentials on approved MIAB hosts authenticate; no wildcard self-signup.
- Personal MIAB: map a personal mailbox domain to its approved public MIAB hostname in `AIWAMAIL_MIAB_DOMAIN_ROUTES` and add that domain to admission after operator verification. No browser-provided host or arbitrary socket destination.

## Feature contract
Available: secure sign-in, multiple approved mailboxes, IMAP read/search/folders/drafts, user-triggered SMTP sending (15-minute D1 recipient caps), Sent reconciliation, basic calendar/contact reading and limited safe ETag-guarded writes, supervised booking candidate requests and manual confirmation, optional Groq Intelligence using user-supplied keys and explicit consent. The central Groq provider is not usable until `GROQ_API_KEY` and `GROQ_FREE_CONFIRMED=yes` are securely configured and independently verified.

Not implemented in this MIAB Worker: original Mailflare `/setup`, team/admin/Drive, Cloudflare Email Routing or Mailflare `/mcp`. Account password changes need a separately authorized MIAB adapter. Complex recurring events and vCards remain read-only. Booking slots are short-lived, operator-confirmed, with no automatic invitation email or full notification/cancellation workflow. The existing 5 MiB message and 256 KiB outbound attachment limits apply. These limitations must be disclosed to users; merely changing flags cannot implement absent modules.

## Cutover and rollback
1. Require exact-head GitHub CI green including native regression, browser/runtime, and production Worker dry-run.
2. Preserve current Worker deployment/version and confirm independent D1 export; a Worker rollback does **not** restore D1.
3. Upload source-matched real Worker backend and assets with `AIWAMAIL_RUNTIME=production`, `AIWAMAIL_APPROVED_ORIGIN=https://mail.aiwamediagroup.com`, `AIWAMAIL_PRODUCTION_APPROVED=yes`, and `AIWAMAIL_ALLOWED_MAILBOX_DOMAINS` only for approved domains.
4. Retain existing `AIWAMAIL_AUTH_KEY` secret to preserve sessions. Do not commit passwords or a Mail-in-a-Box admin token.
5. Attach the production custom domain only if no pre-existing resource is assigned; never change MX/SPF/DKIM, email-routing rules, or existing MIAB A records. Confirm HTTPS health, signed-out authorization failure, legitimate session and real inbox.
6. Record production version and the previous Worker version; rollback by version percentage on failed authorization or read/write tests, respecting D1 data persistence.
7. Do not claim full original Mailflare functionality or say `/setup` is ready. That is a separate platform migration requiring explicit DNS/provider decisions and more infrastructure.

## Sensitive operational dependencies
A disposable login secret was shared in conversation during earlier staging acceptance. Treat it as compromised and rotate it in MIAB. Prefer new owner-approved test mailbox credentials supplied via protected secret channels, not GitHub or a browser automation provider. Never log IMAP passwords, session cookies, Groq user keys, or message bodies.

**Release scope:** production availability of the bounded MIAB workspace; not a generic full Mailflare installation or proven 100-user capacity.
