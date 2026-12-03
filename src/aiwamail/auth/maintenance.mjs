// Bounded local operator/maintenance service. No remote calls or content access.
import {HISTORY_AGE,compactDeliverySQL,compactDraftSQL} from "../mail/operation-key.mjs";
export function maintenance(db,now=Date.now){
 const t=now(),day=86400000,window=Math.floor(t/900000),batch=(s,...p)=>db.prepare(s).bind(...p);
 return db.batch([
  batch("DELETE FROM aw_sessions WHERE id IN (SELECT id FROM aw_sessions WHERE expires_at<=? LIMIT 100)",t),
  batch("DELETE FROM aw_mfa_pending WHERE session_id IN (SELECT session_id FROM aw_mfa_pending WHERE expires_at<=? LIMIT 100)",t),
  batch("DELETE FROM aw_rate WHERE key IN (SELECT key FROM aw_rate WHERE window<? LIMIT 100)",window-4),
  batch("DELETE FROM aw_mail_cache WHERE grant_id IN (SELECT grant_id FROM aw_mail_cache WHERE expires_at<=? LIMIT 100)",t),
  batch("DELETE FROM aw_ai_reservations WHERE id IN (SELECT id FROM aw_ai_reservations WHERE created_at<=? LIMIT 100)",t-day),
  batch("UPDATE aw_delivery SET state=CASE WHEN state='submitting' THEN 'failed_safe' ELSE 'unknown' END,envelope=CASE WHEN state='submitting' THEN NULL ELSE envelope END,claim=NULL,lease_until=NULL,error_code='maintenance_claim_expired',updated_at=? WHERE id IN (SELECT id FROM aw_delivery WHERE state IN ('submitting','data_pending') AND lease_until<=? LIMIT 100)",t,t),
  batch("UPDATE aw_delivery SET sent_state=CASE WHEN sent_state='checking' THEN 'pending' ELSE 'unknown' END,sent_claim=NULL,sent_lease_until=NULL,error_code='maintenance_sent_claim_expired',updated_at=? WHERE id IN (SELECT id FROM aw_delivery WHERE state='accepted' AND sent_state IN ('checking','checking_unknown','appending') AND sent_lease_until<=? LIMIT 100)",t,t),
  batch("UPDATE aw_booking_pages SET published_until=0 WHERE id IN (SELECT id FROM aw_booking_pages WHERE published_until>0 AND published_until<=? LIMIT 100)",t),
  batch("UPDATE aw_booking_requests SET state='unknown',claim=NULL,updated_at=? WHERE id IN (SELECT id FROM aw_booking_requests WHERE state='confirming' AND updated_at<=? LIMIT 100)",t,t-120000),
  batch(compactDeliverySQL,t-HISTORY_AGE),batch(compactDraftSQL,t-HISTORY_AGE)
 ]);
}
