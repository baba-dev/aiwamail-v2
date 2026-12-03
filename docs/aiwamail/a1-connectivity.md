# A1 — MIAB transport decision record

Status: implementation of local synthetic probe; live MIAB and Cloudflare edge evidence pending.

| Check | Evidence required |
|---|---|
| TLS and fixed host | Valid cert and successful authenticated socket; no plaintext fallback |
| IMAP | CAPABILITY, LIST, EXAMINE UIDVALIDITY/EXISTS, BODY.PEEK sample without flag mutation |
| SMTP | AUTH PLAIN over implicit TLS 465; one explicitly authorized self-send |
| Sent | Unique special-use folder, exactly one Message-ID, verify via existing webmail |
| Receiving | Independently verify self-send in Inbox; SMTP acceptance is not delivery |
| Free constraints | Actual edge CPU/requests/connection usage under representative workloads; local timing is not edge CPU |
| DAV | Verify actual MIAB endpoints and capability separately |
| Failure | Wrong password, connection closed, timeout, bounded parsing, ambiguous DATA outcome without retry |

The probe is intentionally separate from Mailflare's import pipeline. The import implementation reads entire mailbox UID search results and stores message bodies; AiwaMail needs a live bounded adapter instead. A1 does not establish the full MailBackend API or sync strategy. Direct-first is the approved architecture, not a proven transport result. No production deployment, paid plan, customer credentials, DNS/MX changes, or MIAB configuration edits. Local instructions: [spike README](../../spikes/miab/README.md).

## Open
Actual MIAB host/version, disposable mailbox, preseeded synthetic message, ability to authenticate on 993/465, SPECIAL-USE Sent discovery, sender acceptance and DAV. Edge probe requires an explicitly approved isolated staging mechanism that cannot be used as a public relay. Record results before selecting direct or fallback transport. A0 CI and local baseline remain gates.
