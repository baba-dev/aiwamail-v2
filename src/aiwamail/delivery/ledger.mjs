import {randomToken,rateKey,seal,unseal} from "../auth/crypto.mjs";
import {bad} from "../mail/contract.mjs";
import {operationKey,admitOperation,HISTORY_AGE,compactDeliverySQL} from "../mail/operation-key.mjs";
import {composeMime,MAX_PAYLOAD} from "./compose.mjs";
const LEASE=60_000;
const MAX_ROWS=4096;
const MAX_LIVE=128;
const validId=x=>typeof x==="string"&&x.length===32&&/^[a-f0-9]+$/.test(x);
const scope=(g,id)=>["delivery-v1",g.accountId,g.email,id];
const publicRow=r=>({id:r.id,messageId:r.message_id,state:r.state,sentState:r.sent_state,notBefore:r.not_before,createdAt:r.created_at,updatedAt:r.updated_at,error:r.error_code,payloadAvailable:r.envelope!==null&&r.envelope!==undefined});
export function deliveryLedger(db,keys,now=Date.now){
  const stmt=(sql,...p)=>db.prepare(sql).bind(...p);
  const first=(sql,...p)=>stmt(sql,...p).first();
  const run=(sql,...p)=>stmt(sql,...p).run();
  const owner="account_id=? AND mailbox=?";
  const scoped=(g,id)=>[id,g.accountId,g.email];
  const live="EXISTS(SELECT 1 FROM aw_grants g JOIN aw_sessions s ON s.id=g.session_id JOIN aw_accounts a ON a.id=s.account_id WHERE g.id=? AND g.email=? AND s.id=? AND s.account_id=? AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?)";
  const active=(g,t)=>[g.grantId,g.email,g.sessionId,g.accountId,t];
  async function get(g,id){
    if(!validId(id))bad("invalid_delivery_id");
    const row=await first("SELECT * FROM aw_delivery WHERE id=? AND "+owner,...scoped(g,id));
    if(!row)bad("not_found",404);return row;
  }
  async function settle(g,id){
    const t=now();
    await run("UPDATE aw_delivery SET state=CASE WHEN state='submitting' THEN 'failed_safe' ELSE 'unknown' END, envelope=CASE WHEN state='submitting' THEN NULL ELSE envelope END,error_code=CASE WHEN state='submitting' THEN 'pre_data_claim_expired' ELSE 'smtp_outcome_unknown' END,claim=NULL,lease_until=NULL,updated_at=? WHERE id=? AND "+owner+" AND state IN ('submitting','data_pending') AND lease_until<=?",t,...scoped(g,id),t);
    await run("UPDATE aw_delivery SET sent_state=CASE WHEN sent_state='checking' THEN 'pending' ELSE 'unknown' END,sent_claim=NULL,sent_lease_until=NULL,error_code='sent_claim_expired',updated_at=? WHERE id=? AND "+owner+" AND state='accepted' AND sent_state IN ('checking','checking_unknown','appending') AND sent_lease_until<=?",t,...scoped(g,id),t);
    return get(g,id);
  }
  async function enqueue(g,idem,input,notBefore){
    operationKey(idem);
    const fp=await rateKey(keys,"delivery-payload",JSON.stringify([input,notBefore]));
    const previous=await first("SELECT * FROM aw_delivery WHERE "+owner+" AND idem=?",g.accountId,g.email,idem);
    if(previous){if(previous.fingerprint!==fp)bad("idempotency_conflict",409);return publicRow(previous);}
    const t=now(),id=randomToken(16);
    if(admitOperation(idem,t).version===2)await run(compactDeliverySQL,t-HISTORY_AGE);
    if(!Number.isSafeInteger(notBefore)||notBefore<0||notBefore>t+7*86400000)bad("invalid_schedule");
    const {messageId,payload}=composeMime(g,input,id,t);
    const encrypted=await seal(keys,scope(g,id),JSON.stringify(payload));
    // Bound retained payloads and tombstones; only expired v2 terminal history is compacted.
    await run("INSERT INTO aw_delivery(id,account_id,mailbox,idem,fingerprint,message_id,envelope,state,not_before,created_at,updated_at) SELECT ?,?,?,?,?,?,?,'queued',?,?,? WHERE "+live+" AND (SELECT COUNT(*) FROM aw_delivery)<"+MAX_ROWS+" AND (SELECT COUNT(*) FROM aw_delivery WHERE envelope IS NOT NULL)<"+MAX_LIVE+" AND (SELECT COUNT(*) FROM aw_delivery WHERE "+owner+" AND envelope IS NOT NULL)<8 ON CONFLICT(account_id,mailbox,idem) DO NOTHING",id,g.accountId,g.email,idem,fp,messageId,encrypted,notBefore,t,t,...active(g,t),g.accountId,g.email);
    const row=await first("SELECT * FROM aw_delivery WHERE "+owner+" AND idem=?",g.accountId,g.email,idem);
    if(!row)bad("delivery_capacity_reached",429);
    if(row.fingerprint!==fp)bad("idempotency_conflict",409);
    return publicRow(row);
  }
  async function payload(g,row){
    if(!row.envelope)bad("delivery_payload_unavailable",409);
    return JSON.parse(await unseal(keys,scope(g,row.id),row.envelope,MAX_PAYLOAD*2+32));
  }
  async function claimSend(g,id){
    await settle(g,id);
    const claim=randomToken(16),t=now();
    const row=await first("UPDATE aw_delivery SET state='submitting',claim=?,lease_until=?,updated_at=? WHERE id=? AND "+owner+" AND state='queued' AND not_before<=? AND "+live+" RETURNING *",claim,t+LEASE,t,...scoped(g,id),t,...active(g,t));
    return row?{row,claim}:null;
  }
  async function armSend(g,id,claim){
    const t=now();
    const row=await first("UPDATE aw_delivery SET state='data_pending',updated_at=? WHERE id=? AND "+owner+" AND state='submitting' AND claim=? AND lease_until>? AND "+live+" RETURNING id",t,...scoped(g,id),claim,t,...active(g,t));
    if(!row)bad("delivery_claim_lost",409);
  }
  async function finishSend(g,id,claim,result){
    const t=now();
    const armed=["accepted","rejected","unknown"].includes(result.state);
    if(!armed&&result.state!=="failed_safe")bad("invalid_delivery_state",500);
    // A failure to acknowledge the arm write can leave DATA pending even though no bytes were sent.
    // Never overwrite a durable data_pending state with a failed_safe classification.
    const row=await first("UPDATE aw_delivery SET state=?,sent_state=?,envelope=CASE WHEN ? IN ('failed_safe','rejected') THEN NULL ELSE envelope END,error_code=?,claim=NULL,lease_until=NULL,updated_at=? WHERE id=? AND "+owner+" AND state=? AND claim=? RETURNING id",result.state,result.state==="accepted"?"pending":"none",result.state,result.code,t,...scoped(g,id),armed?"data_pending":"submitting",claim);
    return row?get(g,id):settle(g,id);
  }
  async function cancel(g,id){
    await get(g,id);
    await run("UPDATE aw_delivery SET state='cancelled',envelope=NULL,updated_at=? WHERE id=? AND "+owner+" AND state='queued' AND "+live,now(),...scoped(g,id),...active(g,now()));
    return publicRow(await settle(g,id));
  }
  async function claimSent(g,id){
    const current=await settle(g,id);
    if(current.state!=="accepted"||!["pending","unknown"].includes(current.sent_state))return null;
    const allowAppend=current.sent_state==="pending",claim=randomToken(16),t=now();
    const row=await first("UPDATE aw_delivery SET sent_state=?,sent_claim=?,sent_lease_until=?,updated_at=? WHERE id=? AND "+owner+" AND state='accepted' AND sent_state=? AND "+live+" RETURNING *",allowAppend?"checking":"checking_unknown",claim,t+LEASE,t,...scoped(g,id),current.sent_state,...active(g,t));
    return row?{row,claim,allowAppend}:null;
  }
  async function armSent(g,id,claim){
    const t=now();
    const row=await first("UPDATE aw_delivery SET sent_state='appending',updated_at=? WHERE id=? AND "+owner+" AND state='accepted' AND sent_state='checking' AND sent_claim=? AND sent_lease_until>? AND "+live+" RETURNING id",t,...scoped(g,id),claim,t,...active(g,t));
    if(!row)bad("sent_claim_lost",409);
  }
  async function finishSent(g,id,claim,result,allowAppend){
    // Never allow a search-only reconciliation to make a subsequent APPEND eligible.
    let state=result.state;
    if(!allowAppend&&state==="pending")state="unknown";
    if(!["pending","unknown","verified","conflict"].includes(state))bad("invalid_sent_state",500);
    const expected=state==="pending"?"sent_state='checking'":"sent_state IN ('checking','checking_unknown','appending')";
    await run("UPDATE aw_delivery SET sent_state=?,envelope=CASE WHEN ?='verified' THEN NULL ELSE envelope END,sent_claim=NULL,sent_lease_until=NULL,error_code=?,updated_at=? WHERE id=? AND "+owner+" AND state='accepted' AND "+expected+" AND sent_claim=?",state,state,result.code,now(),...scoped(g,id),claim);
    return settle(g,id);
  }
  async function discard(g,id){
    await get(g,id);
    await run("UPDATE aw_delivery SET envelope=NULL,updated_at=? WHERE id=? AND "+owner+" AND (state='unknown' OR (state='accepted' AND sent_state IN ('unknown','conflict','pending'))) AND "+live,now(),...scoped(g,id),...active(g,now()));
    return publicRow(await get(g,id));
  }
  async function list(g){
    const rows=(await stmt("SELECT id,message_id,state,sent_state,not_before,created_at,updated_at,error_code,CASE WHEN envelope IS NULL THEN NULL ELSE 'present' END AS envelope FROM aw_delivery WHERE "+owner+" ORDER BY created_at DESC,id DESC LIMIT 50",g.accountId,g.email).all()).results;
    return rows.map(publicRow);
  }
  return {enqueue,get,settle,payload,claimSend,armSend,finishSend,cancel,claimSent,armSent,finishSent,discard,list,publicRow};
}
