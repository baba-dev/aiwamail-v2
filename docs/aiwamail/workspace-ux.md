# Workspace interface helpers

Browser-only additions to the AiwaMail workspace. No new routes, bindings, migrations or background jobs.

| Feature | Behaviour |
| --- | --- |
| Draft guard | A changed composer asks before it is discarded; closing the tab warns. |
| Undo send | 7 s countdown before `mail/delivery/queue`. Undo, Close, Escape or closing the tab sends nothing. |
| Undo trash | Replaces the earlier confirm popup: the row hides and `mail/trash` runs after 5 s unless undone. Closing the tab inside that window moves nothing. |
| Shortcuts | `c j k r f s # / ?` |
| Attachment warning | English and Arabic wording, quoted text and signature ignored. |
| Recipient suggestions | Addresses seen in loaded messages, memory only, cleared on sign-out. |
| Signature | Inserted on compose; one `mail/account/overview` call per mailbox per session (cached in memory). |
| Verification code | Found in the plain text or subject next to a keyword. |
| Instant filter | Loaded rows only: All, Unread, Starred and text, with Arabic folding. |

Checks: `node --test tests/aiwamail-ux.test.mjs` and `npm run workspace:ux` (synthetic API, no mail server).

## Compose on wide screens

Above 860 px, compose fills the window instead of opening as a small box: addresses in two columns, the message beside attachments and notes, and the actions along the bottom. Narrower screens keep the single-column dialog.

## Navigation on wide screens

The mailbox picker sits in the top bar and workspace tools sit in the left rail. At 860 px and narrower both appear in the folder list instead.
