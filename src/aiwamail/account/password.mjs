import {bad} from "../mail/contract.mjs";
import {randomToken} from "../auth/crypto.mjs";
export function newPassword(value,old){
 if(typeof value!=="string"||value.length<12||value.length>128||/[^\x20-\x7e]/.test(value)||value===old)bad("invalid_new_password");
 return value;
}
export function adapterConfig(env){
 let url;try{url=new URL(env.MIAB_PASSWORD_ADAPTER_URL);}catch{return null;}
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/v1/password/change"||typeof env.MIAB_PASSWORD_ADAPTER_TOKEN!=="string"||!/^[a-f0-9]{64}$/.test(env.MIAB_PASSWORD_ADAPTER_TOKEN))return null;
 return {url:url.toString(),token:env.MIAB_PASSWORD_ADAPTER_TOKEN};
}
export function passwordAdapter(env,fetcher=fetch){
 return async (email,current,next)=>{
  // No admin credentials in Worker. Host/path are fixed operator configuration.
  const config=adapterConfig(env);if(!config)bad("password_adapter_unavailable",503);
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),25000);
  try{
   const result=await fetcher(config.url,{method:"POST",redirect:"error",cache:"no-store",signal:abort.signal,headers:{Authorization:"Bearer "+config.token,"Content-Type":"application/json"},body:JSON.stringify({email,currentPassword:current,newPassword:next})});
   if(result.body)await result.body.cancel();
   if(result.headers.get("X-AiwaMail-Adapter")!=="password-v1")return "unknown";
   return result.status===204?"changed":result.status===422?"rejected":"unknown";
  }catch{return "unknown";}finally{clearTimeout(timer);}
 };
}
export function passwordCoordinator(db,now=Date.now){
 const stmt=(sql,...p)=>db.prepare(sql).bind(...p);
 async function begin(g){
  const claim=randomToken(16),t=now();
  const fence="EXISTS(SELECT 1 FROM aw_sessions s JOIN aw_accounts a ON a.id=s.account_id JOIN aw_grants g ON g.session_id=s.id WHERE s.id=? AND a.id=? AND a.primary_email=? AND g.id=? AND g.email=a.primary_email AND g.is_primary=1 AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?)";
  const claimed="EXISTS(SELECT 1 FROM aw_mailbox_security WHERE email=? AND change_claim=?)";
  const results=await db.batch([
   stmt("INSERT INTO aw_mailbox_security(email,generation,change_claim,changed_at) SELECT ?,1,?,? WHERE "+fence+" ON CONFLICT(email) DO UPDATE SET generation=generation+1,change_claim=excluded.change_claim,changed_at=excluded.changed_at WHERE change_claim IS NULL",g.email,claim,t,g.sessionId,g.accountId,g.email,g.grantId,t),
   // Remove primary sessions and linked grants for this address across workspaces.
   stmt("DELETE FROM aw_sessions WHERE account_id IN (SELECT id FROM aw_accounts WHERE primary_email=?) AND "+claimed,g.email,g.email,claim),
   stmt("DELETE FROM aw_grants WHERE email=? AND "+claimed,g.email,g.email,claim),
   stmt("DELETE FROM aw_password_recovery WHERE account_id=? AND "+claimed,g.accountId,g.email,claim),
   stmt("UPDATE aw_account_requests SET state='cancelled' WHERE account_id=? AND kind='recovery' AND state='pending' AND "+claimed,g.accountId,g.email,claim)
  ]);
  if(Number(results[0]?.meta?.changes)!==1)bad("password_change_locked",409);
  return claim;
 }
 async function finish(g,claim,result){
  // Unknown is quarantined indefinitely for manual operator reconciliation.
  if(result==="changed"||result==="rejected")await stmt("UPDATE aw_mailbox_security SET change_claim=NULL,changed_at=? WHERE email=? AND change_claim=?",now(),g.email,claim).run();
 }
 return {begin,finish};
}
