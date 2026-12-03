-- Local-only metadata cache; one bounded latest INBOX page per session grant.
CREATE TABLE aw_mail_cache (
  grant_id TEXT PRIMARY KEY REFERENCES aw_grants(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  envelope TEXT NOT NULL CHECK(length(envelope)<=131200),
  expires_at INTEGER NOT NULL
);
CREATE INDEX aw_mail_cache_expiry ON aw_mail_cache(expires_at);
