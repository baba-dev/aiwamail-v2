-- Workspace-only preferences and review requests. MIAB retains mail authority.
CREATE TABLE aw_mailbox_profile (
 account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE CASCADE,
 mailbox TEXT NOT NULL,
 envelope TEXT NOT NULL CHECK(length(envelope)<=16480),
 PRIMARY KEY(account_id,mailbox)
);
CREATE TABLE aw_mailbox_security (
 email TEXT PRIMARY KEY,
 generation INTEGER NOT NULL CHECK(generation>0),
 change_claim TEXT,
 changed_at INTEGER NOT NULL
);
CREATE TABLE aw_account_requests (
 id TEXT PRIMARY KEY,
 account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('alias','recovery')),
 target TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','cancelled','reviewed')),
 created_at INTEGER NOT NULL,
 UNIQUE(account_id,kind,target,id)
);
CREATE UNIQUE INDEX aw_requests_pending ON aw_account_requests(account_id,kind,target) WHERE state='pending';
CREATE INDEX aw_requests_owner ON aw_account_requests(account_id,created_at);
CREATE TABLE aw_password_recovery (
 account_id TEXT PRIMARY KEY REFERENCES aw_accounts(id) ON DELETE CASCADE,
 proof_hash TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL
);
