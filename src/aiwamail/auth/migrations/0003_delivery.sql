-- Delivery ledger survives session revocation; no persisted mailbox passwords.
CREATE TABLE aw_delivery (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE RESTRICT,
  mailbox TEXT NOT NULL,
  idem TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  message_id TEXT NOT NULL UNIQUE,
  envelope TEXT,
  state TEXT NOT NULL CHECK(state IN ('queued','submitting','data_pending','accepted','rejected','failed_safe','unknown','cancelled')),
  sent_state TEXT NOT NULL DEFAULT 'none' CHECK(sent_state IN ('none','pending','checking','checking_unknown','appending','unknown','verified','conflict')),
  claim TEXT,
  sent_claim TEXT,
  lease_until INTEGER,
  sent_lease_until INTEGER,
  not_before INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  error_code TEXT,
  UNIQUE(account_id,mailbox,idem)
);
CREATE INDEX aw_delivery_owner ON aw_delivery(account_id,mailbox,created_at);
CREATE INDEX aw_delivery_state ON aw_delivery(state,lease_until);
