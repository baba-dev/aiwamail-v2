import {seal,unseal,digest,randomToken} from "../auth/crypto.mjs";
import {bad} from "../mail/contract.mjs";
const live="EXISTS(SELECT 1 FROM aw_sessions s JOIN aw_accounts a ON a.id=s.account_id JOIN aw_grants g ON g.session_id=s.id WHERE s.id=? AND a.id=? AND g.id=? AND g.email=? AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?)";
const scope=g=>["mailbox-profile-v1",g.accountId,g.email];
const enc=new TextEncoder();
export function profileInput(body){
 const {displayName,signature}=body;
 if(typeof displayName!=="string"||enc.encode(displayName).length>160||/[\x00-\x1f\x7f]/.test(displayName)||typeof signature!=="string"||enc.encode(signature).length>2048||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(signature))bad("invalid_profile");
 return {displayName,signature};
}
export function accountStore(db,keys,now=Date.now){
 const stmt=(s,...p)=>db.prepare(s).bind(...p),first=(s,...p)=>stmt(s,...p).first(),run=(s,...p)=>stmt(s,...p).run();
 const active=g=>[g.sessionId,g.accountId,g.grantId,g.email,now()];
 async function profile(g){
  const row=await first("SELECT envelope FROM aw_mailbox_profile WHERE account_id=? AND mailbox=? AND "+live,g.accountId,g.email,...active(g));
  return row?JSON.parse(await unseal(keys,scope(g),row.envelope,16448)):{displayName:"",signature:""};
 }
 async function save(g,body){
  const input=profileInput(body),envelope=await seal(keys,scope(g),JSON.stringify(input));
  const row=await first("INSERT INTO aw_mailbox_profile(account_id,mailbox,envelope) SELECT ?,?,? WHERE "+live+" AND (EXISTS(SELECT 1 FROM aw_mailbox_profile WHERE account_id=? AND mailbox=?) OR (SELECT COUNT(*) FROM aw_mailbox_profile WHERE account_id=?)<10) ON CONFLICT(account_id,mailbox) DO UPDATE SET envelope=excluded.envelope RETURNING account_id",g.accountId,g.email,envelope,...active(g),g.accountId,g.email,g.accountId);
  if(!row)bad("profile_not_saved",409);return input;
 }
 async function requests(g){
  const rows=(await stmt("SELECT id,kind,target,state,created_at FROM aw_account_requests WHERE account_id=? AND "+live+" ORDER BY created_at DESC LIMIT 50",g.accountId,...active(g)).all()).results;
  return rows.map(x=>({id:x.id,kind:x.kind,target:x.target,state:x.state,createdAt:x.created_at}));
 }
 async function alias(g,target){
  if(typeof target!=="string"||target.length>254||/[\s\x00-\x1f\x7f]/.test(target)||!/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(target))bad("invalid_alias");
  target=target.toLowerCase();if(target===g.email||target.split("@")[1]!==g.email.split("@")[1])bad("alias_same_domain_required");
  const id=randomToken(16);
  await run("INSERT INTO aw_account_requests(id,account_id,kind,target,state,created_at) SELECT ?,?,'alias',?,'pending',? WHERE "+live+" AND (SELECT COUNT(*) FROM aw_account_requests WHERE account_id=? AND kind='alias')<40 AND (SELECT COUNT(*) FROM aw_account_requests WHERE account_id=? AND state='pending')<5 ON CONFLICT DO NOTHING",id,g.accountId,target,now(),...active(g),g.accountId,g.accountId);
  const row=await first("SELECT id FROM aw_account_requests WHERE account_id=? AND kind='alias' AND target=? AND state='pending' AND "+live,g.accountId,target,...active(g));if(!row)bad("request_limit_or_permission",409);
  return {id:row.id,state:"pending"};
 }
 async function cancel(g,id){
  if(typeof id!=="string"||!/^[a-f0-9]{32}$/.test(id))bad("invalid_request");
  const row=await first("UPDATE aw_account_requests SET state='cancelled' WHERE id=? AND account_id=? AND kind='alias' AND state='pending' AND "+live+" RETURNING id",id,g.accountId,...active(g));if(!row)bad("not_found",404);return {ok:true};
 }
 async function recoveryConfigured(g){
  return !!await first("SELECT 1 FROM aw_password_recovery WHERE account_id=? AND created_at>=0 AND "+live,g.accountId,...active(g));
 }
 async function revokeRecovery(g){
  await db.batch([
   stmt("DELETE FROM aw_password_recovery WHERE account_id=? AND "+live,g.accountId,...active(g)),
   stmt("UPDATE aw_account_requests SET state='cancelled' WHERE account_id=? AND kind='recovery' AND state='pending' AND "+live,g.accountId,...active(g))
  ]);return {ok:true};
 }
 async function enroll(g){
  const code=randomToken(),hash=await digest(code);
  const row=await first("INSERT INTO aw_password_recovery(account_id,proof_hash,created_at) SELECT ?,?,? WHERE "+live+" ON CONFLICT(account_id) DO UPDATE SET proof_hash=excluded.proof_hash,created_at=excluded.created_at RETURNING account_id",g.accountId,hash,now(),...active(g));
  if(!row)bad("unauthenticated",401);return {code};
 }
 async function recovery(email,code){
  // A high-entropy single-use proof authorizes a request for human review only.
  // Atomically consume by changing the unique hash to a random unusable tombstone.
  // D1 batch rolls back all statements on error; admission is guarded by the unique replacement.
  if(typeof email!=="string"||email.length>254||typeof code!=="string"||!/^[a-f0-9]{64}$/.test(code))return {received:true};
  const hash=await digest(code),used=await digest(randomToken()),id=randomToken(16),t=now();
  const owner="SELECT a.id FROM aw_accounts a JOIN aw_password_recovery r ON r.account_id=a.id WHERE a.primary_email=? AND a.disabled=0 AND r.proof_hash=?";
  await db.batch([
   stmt("UPDATE aw_password_recovery SET proof_hash=?,created_at=-1 WHERE account_id=("+owner+") AND NOT EXISTS(SELECT 1 FROM aw_account_requests WHERE account_id=aw_password_recovery.account_id AND kind='recovery' AND state='pending') AND (SELECT COUNT(*) FROM aw_account_requests WHERE account_id=aw_password_recovery.account_id AND kind='recovery')<10",used,email.toLowerCase(),hash),
   stmt("INSERT INTO aw_account_requests(id,account_id,kind,target,state,created_at) SELECT ?,id,'recovery',primary_email,'pending',? FROM aw_accounts WHERE id=("+owner+")",id,t,email.toLowerCase(),used)
  ]);
  return {received:true};
 }
 return {profile,save,requests,alias,cancel,enroll,recovery,recoveryConfigured,revokeRecovery};
}
