import {seal,unseal,randomToken} from "../auth/crypto.mjs";
import {bad} from "../mail/contract.mjs";
import {validKey} from "./provider.mjs";
const live="EXISTS(SELECT 1 FROM aw_sessions s JOIN aw_accounts a ON a.id=s.account_id WHERE s.id=? AND s.account_id=? AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?)";
const scope=id=>["groq-personal-v1",id];
export const LIMITS={centralDay:150000,centralMinute:6500,centralRequestsDay:300,centralRequestsMinute:20,accountDay:12000,accountRequestsDay:8,allRequestsDay:800};
export function intelligenceStore(db,keys,now=Date.now){
 const stmt=(s,...p)=>db.prepare(s).bind(...p),first=(s,...p)=>stmt(s,...p).first(),run=(s,...p)=>stmt(s,...p).run();
 const active=c=>[c.sessionId,c.accountId,now()];
 async function read(c){return await first("SELECT * FROM aw_ai_settings WHERE account_id=? AND "+live,c.accountId,...active(c))??{account_id:c.accountId,consent:0,auto_analysis:0,provider:"central",key_envelope:null,revision:null};}
 async function settings(c){const s=await read(c),t=now();const u=await first("SELECT COUNT(*) requests,COALESCE(SUM(reserved),0) reserved FROM aw_ai_reservations WHERE account_id=? AND created_at>?",c.accountId,t-86400000);return {consent:!!s.consent,autoAnalysis:!!s.auto_analysis,provider:s.provider,hasPersonalKey:!!s.key_envelope,usage:u,limits:{requests:LIMITS.accountRequestsDay,reserved:LIMITS.accountDay},revision:s.revision};}
 async function update(c,body,expectedRevision){
  if(typeof body.consent!=="boolean"||typeof body.autoAnalysis!=="boolean"||!["central","personal"].includes(body.provider)||body.autoAnalysis&&!body.consent)bad("invalid_ai_settings");
  const old=await read(c);if(old.revision!==expectedRevision)bad("ai_settings_changed",409);let encrypted=old.key_envelope;
  if(body.key!==undefined){if(body.key===null)encrypted=null;else{if(!validKey(body.key))bad("invalid_ai_key");encrypted=await seal(keys,scope(c.accountId),body.key);}}
  if(body.provider==="personal"&&!encrypted)bad("ai_key_required");
  const revision=randomToken(16);
  const result=await first("INSERT INTO aw_ai_settings(account_id,consent,auto_analysis,provider,key_envelope,revision) SELECT ?,?,?,?,?,? WHERE "+live+" AND (? IS NULL OR EXISTS(SELECT 1 FROM aw_ai_settings WHERE account_id=? AND revision=?)) ON CONFLICT(account_id) DO UPDATE SET consent=excluded.consent,auto_analysis=excluded.auto_analysis,provider=excluded.provider,key_envelope=excluded.key_envelope,revision=excluded.revision WHERE aw_ai_settings.revision=? RETURNING revision",c.accountId,+body.consent,+body.autoAnalysis,body.provider,encrypted,revision,...active(c),old.revision,c.accountId,old.revision,old.revision);
  if(!result)bad("ai_settings_changed",409);
  return settings(c);
 }
 async function reserve(c,s,amount,automatic,grants=[]){
  const t=now();
  // Bounded cleanup; no content or API keys in ledger. Rolling windows use server clock.
  await run("DELETE FROM aw_ai_reservations WHERE id IN (SELECT id FROM aw_ai_reservations WHERE created_at<=? LIMIT 100)",t-86400000);
  const p=s.provider,L=LIMITS;
  const scoped=grants.map(()=> "EXISTS(SELECT 1 FROM aw_grants WHERE id=? AND session_id=?)").join(" AND ");
  const row=await first("INSERT INTO aw_ai_reservations(id,account_id,provider,reserved,created_at) SELECT ?,?,?,?,? WHERE "+live+" AND EXISTS(SELECT 1 FROM aw_ai_settings WHERE account_id=? AND revision=? AND consent=1 AND provider=? AND (?=0 OR auto_analysis=1))"+(scoped?" AND "+scoped:"")+" AND (SELECT COUNT(*) FROM aw_ai_reservations WHERE created_at>?)<? AND (SELECT COUNT(*) FROM aw_ai_reservations WHERE account_id=? AND created_at>?)<? AND (SELECT COALESCE(SUM(reserved),0) FROM aw_ai_reservations WHERE account_id=? AND created_at>?)+?<=? AND (?!='central' OR ((SELECT COUNT(*) FROM aw_ai_reservations WHERE provider='central' AND created_at>?)<? AND (SELECT COUNT(*) FROM aw_ai_reservations WHERE provider='central' AND created_at>?)<? AND (SELECT COALESCE(SUM(reserved),0) FROM aw_ai_reservations WHERE provider='central' AND created_at>?)+?<=? AND (SELECT COALESCE(SUM(reserved),0) FROM aw_ai_reservations WHERE provider='central' AND created_at>?)+?<=?)) RETURNING id",randomToken(16),c.accountId,p,amount,t,...active(c),c.accountId,s.revision,p,+automatic,...grants.flatMap(id=>[id,c.sessionId]),t-86400000,L.allRequestsDay,c.accountId,t-86400000,L.accountRequestsDay,c.accountId,t-86400000,amount,L.accountDay,p,t-86400000,L.centralRequestsDay,t-60000,L.centralRequestsMinute,t-86400000,amount,L.centralDay,t-60000,amount,L.centralMinute);
  if(!row)bad("ai_budget_or_permission_changed",429);
 }
 async function key(c,s){return s.key_envelope?unseal(keys,scope(c.accountId),s.key_envelope):null;}
 return {read,settings,update,reserve,key};
}
