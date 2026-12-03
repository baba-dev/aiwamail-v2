CREATE TABLE aw_ai_settings (
 account_id TEXT PRIMARY KEY REFERENCES aw_accounts(id) ON DELETE CASCADE,
 consent INTEGER NOT NULL DEFAULT 0 CHECK(consent IN (0,1)),
 auto_analysis INTEGER NOT NULL DEFAULT 0 CHECK(auto_analysis IN (0,1)),
 provider TEXT NOT NULL DEFAULT 'central' CHECK(provider IN ('central','personal')),
 key_envelope TEXT,
 revision TEXT NOT NULL,
 CHECK(auto_analysis<=consent),
 CHECK(provider!='personal' OR key_envelope IS NOT NULL)
);
-- Reservations are conservative estimates, not bills or actual token counts.
CREATE TABLE aw_ai_reservations (
 id TEXT PRIMARY KEY,
 account_id TEXT NOT NULL REFERENCES aw_accounts(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(provider IN ('central','personal')),
 reserved INTEGER NOT NULL CHECK(reserved>0),
 created_at INTEGER NOT NULL
);
CREATE INDEX aw_ai_time ON aw_ai_reservations(created_at);
CREATE INDEX aw_ai_account_time ON aw_ai_reservations(account_id,created_at);
CREATE INDEX aw_ai_provider_time ON aw_ai_reservations(provider,created_at);
