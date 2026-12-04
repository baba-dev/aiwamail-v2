-- Maintenance indexes; no destructive migration or replay.
CREATE INDEX aw_delivery_sent_lease ON aw_delivery(state,sent_state,sent_lease_until);
CREATE INDEX aw_booking_publication_expiry ON aw_booking_pages(published_until);
CREATE INDEX aw_booking_claim_expiry ON aw_booking_requests(state,updated_at);
CREATE INDEX aw_mfa_pending_expiry ON aw_mfa_pending(expires_at);
