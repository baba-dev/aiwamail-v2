-- Index the compactable time-bound operation subset. No destructive migration.
CREATE INDEX aw_delivery_v2_history ON aw_delivery(updated_at)
 WHERE substr(idem,1,3)='v2:' AND envelope IS NULL AND (state IN ('cancelled','failed_safe','rejected') OR (state='accepted' AND sent_state='verified'));
CREATE INDEX aw_draft_v2_history ON aw_draft_operations(created_at)
 WHERE substr(idem,1,3)='v2:' AND state='saved';
