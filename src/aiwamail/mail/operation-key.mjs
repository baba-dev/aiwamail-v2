import {bad} from "./contract.mjs";
// Legacy random keys cannot be safely forgotten. Only expiring v2 keys are compactable.
export const ADMISSION_AGE=86400000;
export const FUTURE_SKEW=5*60000;
export const HISTORY_AGE=2*86400000;
const legacy=/^[a-f0-9]{32}$/;
const versioned=/^v2:(\d{13}):[a-f0-9]{32}$/;
export function operationKey(key){
 if(typeof key!=="string")bad("invalid_idempotency_key");
 if(legacy.test(key))return {version:1};
 const match=versioned.exec(key);
 if(!match)bad("invalid_idempotency_key");
 const issuedAt=Number(match[1]);
 if(!Number.isSafeInteger(issuedAt))bad("invalid_idempotency_key");
 return {version:2,issuedAt};
}
export function admitOperation(key,now){
 const parsed=operationKey(key);
 if(parsed.version===2&&(parsed.issuedAt<now-ADMISSION_AGE||parsed.issuedAt>now+FUTURE_SKEW))bad("operation_key_expired",409);
 return parsed;
}
// Only known-safe terminal outcomes with no retained payload are compactable. Unknown
// outcomes and legacy identifiers survive indefinitely; no stale request can re-admit.
export const compactDeliverySQL="DELETE FROM aw_delivery WHERE id IN (SELECT id FROM aw_delivery WHERE substr(idem,1,3)='v2:' AND updated_at<=? AND envelope IS NULL AND (state IN ('cancelled','failed_safe','rejected') OR (state='accepted' AND sent_state='verified')) ORDER BY updated_at LIMIT 16)";
export const compactDraftSQL="DELETE FROM aw_draft_operations WHERE id IN (SELECT id FROM aw_draft_operations WHERE substr(idem,1,3)='v2:' AND created_at<=? AND state='saved' ORDER BY created_at LIMIT 16)";
