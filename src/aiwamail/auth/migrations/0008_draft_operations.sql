-- Durable APPEND fences only; draft content remains authoritative in MIAB.
CREATE TABLE aw_draft_operations (
 id TEXT PRIMARY KEY,
 account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE RESTRICT,
 mailbox TEXT NOT NULL,
 idem TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('appending','saved','unknown')),
 folder TEXT,
 created_at INTEGER NOT NULL,
 UNIQUE(account_id,mailbox,idem)
);
CREATE INDEX aw_draft_owner ON aw_draft_operations(account_id,mailbox,created_at);
