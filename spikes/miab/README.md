# A1 isolated MIAB connectivity spike

No application routes, database, external API, Cloudflare Email Routing, MX or customer mailbox changes. Local Wrangler only; never upload or deploy this Worker. This is an evidence collector, not a production mail engine.

## Run locally
From repo root, install dependencies with npm ci. In spikes/miab copy .dev.vars.example to .dev.vars (chmod 600 on POSIX). Set operator-approved public MIAB hostname (actual box hostname matching TLS cert), a disposable synthetic mailbox and its password, and a random 32+ character URL-safe probe token. Do not use a customer account or paste credentials into chat/issues. Use a printable ASCII password on the test account. Seed one synthetic message in INBOX using existing webmail.

From repo root:
```sh
npx wrangler dev --config spikes/miab/wrangler.jsonc --local --ip 127.0.0.1 --port 8789
```
In another terminal (bash; token typed without echo):
```sh
read -rs -p 'Probe token: ' TOKEN; echo
curl --silent --show-error --fail-with-body --request POST \
  --config - 'http://127.0.0.1:8789/probe?action=check' <<EOF
header = "Authorization: Bearer ${TOKEN}"
EOF
unset TOKEN
```
The check authenticates IMAPS 993, lists folders, EXAMINEs INBOX, reads up to 4096 bytes with BODY.PEEK, and authenticates SMTPS 465. It returns counts, UID/UIDVALIDITY, capability names and elapsed time, not body, password or server response strings. It sends no mail. TLS uses implicit secure sockets with hostname verification; no insecure fallback. Port 587 STARTTLS and alternate SASL mechanisms are future capability work if 465/PLAIN is unavailable.

For **one** self-send, opt in by setting MIAB_ALLOW_TEST_SEND=yes in the local file and restart. Record a unique 32-hex ID before making the request:
```sh
ID=$(openssl rand -hex 16); printf 'Test ID: %s\n' "$ID"
read -rs -p 'Probe token: ' TOKEN; echo
curl --silent --show-error --fail-with-body --request POST \
  --config - "http://127.0.0.1:8789/probe?action=send&id=${ID}" <<EOF
header = "Authorization: Bearer ${TOKEN}"
EOF
unset TOKEN
```
Only the configured test address can be envelope sender/recipient. A unique SPECIAL-USE Sent folder is required; existing matching Message-ID in Inbox/Sent blocks reuse. After accepted SMTP, verify exactly one Sent copy; append only if none found. This is a single sequential test, not production idempotency: a local isolate guard blocks concurrent probes and a second send attempt until restart; it is not durable across isolates/restarts. Concurrent or repeated sends are prohibited; no automatic retry after DATA. If delivery unknown or Sent pending, inspect existing webmail by Message-ID and reconcile manually. Turn off sending, stop worker and remove local secrets after test. Check delivery in test mailbox independently; a 250 is SMTP acceptance, not proof of recipient delivery. No raw message is returned.

## Evidence and decision
Record sanitized results, MIAB version, IMAP/SMTP/DAV availability, test timestamps, failure code, mailbox size, round trip and external client agreement in the A1 result record. Local Wrangler proves workerd protocol compatibility only, not Cloudflare edge CPU, routing, free tier, IP reputation, or production capacity. Do not claim an edge result without separately authorized isolated deployment with a synthetic mailbox, authenticated probe and actual usage measurements. This local probe deliberately rejects public hosts and is not deployable as that edge test. If direct edge transport fails, compare existing-capacity HTTPS adapter with identical tests, no extra cost. No changes to MIAB internals. Full mail engine, credential lifecycle, durable send reconciliation, DAV, multi-tenant auth and quota management belong to subsequent PRs.
