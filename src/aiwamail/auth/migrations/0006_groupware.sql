-- Calendar and contact objects stay in MIAB. Only booking configuration and requests persist here.
CREATE TABLE aw_booking_pages (
 id TEXT PRIMARY KEY,
 account_id TEXT NOT NULL UNIQUE REFERENCES aw_accounts(id) ON DELETE CASCADE,
 mailbox TEXT NOT NULL UNIQUE,
 calendar_id TEXT NOT NULL,
 title TEXT NOT NULL,
 revision TEXT NOT NULL,
 published_until INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE TABLE aw_booking_slots (
 page_id TEXT NOT NULL REFERENCES aw_booking_pages(id) ON DELETE CASCADE,
 start_at INTEGER NOT NULL,
 end_at INTEGER NOT NULL CHECK(end_at>start_at),
 PRIMARY KEY(page_id,start_at)
);
CREATE TABLE aw_booking_requests (
 id TEXT PRIMARY KEY,
 page_id TEXT NOT NULL REFERENCES aw_booking_pages(id) ON DELETE RESTRICT,
 start_at INTEGER NOT NULL,
 end_at INTEGER NOT NULL CHECK(end_at>start_at),
 idem TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 guest_envelope TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','confirming','confirmed','unknown','declined','cancelled')),
 claim TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(page_id,idem)
);
CREATE INDEX aw_booking_overlap ON aw_booking_requests(page_id,state,start_at,end_at);
CREATE INDEX aw_booking_page_requests ON aw_booking_requests(page_id,created_at);
