import {digest,seal,unseal} from "../auth/crypto.mjs";
const TTL=60_000;
const MAX_BYTES=32*1024;
const scope=(grant,fp)=>["mail-cache",grant.accountId,grant.sessionId,grant.grantId,grant.email,fp];
export function mailCache(db,keys,now=Date.now){
  const fingerprint=key=>digest(JSON.stringify(key));
  return {
    async get(grant,key){
      try{
        const fp=await fingerprint(key);
        const row=await db.prepare("SELECT envelope FROM aw_mail_cache WHERE grant_id=? AND fingerprint=? AND expires_at>?").bind(grant.grantId,fp,now()).first();
        if(!row)return null;
        return JSON.parse(await unseal(keys,scope(grant,fp),row.envelope,MAX_BYTES*2+32));
      }catch{return null;}
    },
    async put(grant,key,value){
      try{
        const text=JSON.stringify(value);
        if(new TextEncoder().encode(text).length>MAX_BYTES)return;
        const fp=await fingerprint(key),envelope=await seal(keys,scope(grant,fp),text);
        await db.prepare("DELETE FROM aw_mail_cache WHERE grant_id IN (SELECT grant_id FROM aw_mail_cache WHERE expires_at<=? LIMIT 16)").bind(now()).run();
        await db.prepare("INSERT INTO aw_mail_cache(grant_id,fingerprint,envelope,expires_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM aw_grants g JOIN aw_sessions s ON s.id=g.session_id JOIN aw_accounts a ON a.id=s.account_id WHERE g.id=? AND s.id=? AND a.id=? AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?) AND (EXISTS(SELECT 1 FROM aw_mail_cache WHERE grant_id=?) OR (SELECT COUNT(*) FROM aw_mail_cache)<256) ON CONFLICT(grant_id) DO UPDATE SET fingerprint=excluded.fingerprint,envelope=excluded.envelope,expires_at=excluded.expires_at").bind(grant.grantId,fp,envelope,now()+TTL,grant.grantId,grant.sessionId,grant.accountId,now(),grant.grantId).run();
      }catch{/* Optional cache never blocks authoritative mail. */}
    },
    async invalidate(grantId){
      try{await db.prepare("DELETE FROM aw_mail_cache WHERE grant_id=?").bind(grantId).run();}catch{/* Fresh revision required before cache reuse. */}
    }
  };
}
