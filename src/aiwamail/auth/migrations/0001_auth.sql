-- Independent local-only Phase B schema. Not an upstream migration.
CREATE TABLE aw_accounts (
  id TEXT PRIMARY KEY,
  primary_email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  epoch INTEGER NOT NULL DEFAULT 0 CHECK(epoch >= 0),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)),
  mfa_secret TEXT,
  mfa_last_step INTEGER NOT NULL DEFAULT -1
);
CREATE TABLE aw_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  epoch INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at)
);
CREATE INDEX aw_sessions_account_expiry ON aw_sessions(account_id,expires_at);
CREATE INDEX aw_sessions_expiry ON aw_sessions(expires_at);
CREATE TABLE aw_grants (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES aw_sessions(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  credential TEXT NOT NULL,
  is_primary INTEGER NOT NULL CHECK(is_primary IN (0,1)),
  created_at INTEGER NOT NULL,
  UNIQUE(session_id,email)
);
CREATE UNIQUE INDEX aw_grants_primary ON aw_grants(session_id) WHERE is_primary=1;
CREATE TABLE aw_mfa_pending (
  session_id TEXT PRIMARY KEY REFERENCES aw_sessions(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE aw_recovery (
  account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  PRIMARY KEY(account_id,code_hash)
);
CREATE TABLE aw_rate (
  key TEXT PRIMARY KEY,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK(count > 0)
);
CREATE INDEX aw_rate_window ON aw_rate(window);
