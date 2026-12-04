-- Local operator only. Bounded cleanup; only compact expired v2 terminal history; never release unknown outcomes.
DELETE FROM aw_sessions WHERE id IN (SELECT id FROM aw_sessions WHERE expires_at<=CAST(strftime('%s','now') AS INTEGER)*1000 LIMIT 100);
DELETE FROM aw_mfa_pending WHERE session_id IN (SELECT session_id FROM aw_mfa_pending WHERE expires_at<=CAST(strftime('%s','now') AS INTEGER)*1000 LIMIT 100);
DELETE FROM aw_rate WHERE key IN (SELECT key FROM aw_rate WHERE window<CAST(strftime('%s','now') AS INTEGER)/900-4 LIMIT 100);
DELETE FROM aw_mail_cache WHERE grant_id IN (SELECT grant_id FROM aw_mail_cache WHERE expires_at<=CAST(strftime('%s','now') AS INTEGER)*1000 LIMIT 100);
DELETE FROM aw_ai_reservations WHERE id IN (SELECT id FROM aw_ai_reservations WHERE created_at<=CAST(strftime('%s','now') AS INTEGER)*1000-86400000 LIMIT 100);
UPDATE aw_delivery SET state=CASE WHEN state='submitting' THEN 'failed_safe' ELSE 'unknown' END,envelope=CASE WHEN state='submitting' THEN NULL ELSE envelope END,claim=NULL,lease_until=NULL,error_code='maintenance_claim_expired',updated_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE id IN (SELECT id FROM aw_delivery WHERE state IN ('submitting','data_pending') AND lease_until<=CAST(strftime('%s','now') AS INTEGER)*1000 LIMIT 100);
UPDATE aw_delivery SET sent_state=CASE WHEN sent_state='checking' THEN 'pending' ELSE 'unknown' END,sent_claim=NULL,sent_lease_until=NULL,error_code='maintenance_sent_claim_expired',updated_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE id IN (SELECT id FROM aw_delivery WHERE state='accepted' AND sent_state IN ('checking','checking_unknown','appending') AND sent_lease_until<=CAST(strftime('%s','now') AS INTEGER)*1000 LIMIT 100);
UPDATE aw_booking_pages SET published_until=0 WHERE id IN (SELECT id FROM aw_booking_pages WHERE published_until>0 AND published_until<=CAST(strftime('%s','now') AS INTEGER)*1000 LIMIT 100);
UPDATE aw_booking_requests SET state='unknown',claim=NULL,updated_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE id IN (SELECT id FROM aw_booking_requests WHERE state='confirming' AND updated_at<=CAST(strftime('%s','now') AS INTEGER)*1000-120000 LIMIT 100);

DELETE FROM aw_delivery WHERE id IN (SELECT id FROM aw_delivery WHERE substr(idem,1,3)='v2:' AND updated_at<=CAST(strftime('%s','now') AS INTEGER)*1000-172800000 AND envelope IS NULL AND (state IN ('cancelled','failed_safe','rejected') OR (state='accepted' AND sent_state='verified')) ORDER BY updated_at LIMIT 16);

DELETE FROM aw_draft_operations WHERE id IN (SELECT id FROM aw_draft_operations WHERE substr(idem,1,3)='v2:' AND created_at<=CAST(strftime('%s','now') AS INTEGER)*1000-172800000 AND state='saved' ORDER BY created_at LIMIT 16);
