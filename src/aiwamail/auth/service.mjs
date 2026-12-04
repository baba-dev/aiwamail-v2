import { digest,randomToken,seal,unseal,rateKey,newTotpSecret,verifyTotp } from "./crypto.mjs";
import { credentials,bindMailboxCredential,openMailboxCredential } from "./miab.mjs";

export class AuthError extends Error {
  constructor(code,status=400){super(code);this.code=code;this.status=status;}
}
const fail=(code,status)=>{throw new AuthError(code,status);};
const SESSION_MS=8*60*60*1000;
const RATE_WINDOW_MS=15*60*1000;
const MAX_SESSIONS=8;
const MAX_MAILBOXES=10;
const MFA_PENDING_MS=5*60*1000;
const idPattern=/^[a-f0-9]{32}$/;
const tokenPattern=/^[a-f0-9]{64}$/;
const validId=s=>typeof s==="string"&&s.length===32&&idPattern.test(s);
const validToken=s=>typeof s==="string"&&s.length===64&&tokenPattern.test(s);
const recoveryPattern=/^[a-f0-9]{32}$/;
const scope=(account,session,grant,email)=>["mail",account,session,grant,email];
const mfaScope=account=>["mfa",account];
const pendingScope=(account,session)=>["pending-mfa",account,session];
const rowsChanged=result=>Number(result?.meta?.changes??0);

export function authService({db,keys,verify,hostForEmail=null,now=Date.now}) {
  const stmt=(sql,...params)=>db.prepare(sql).bind(...params);
  const first=(sql,...params)=>stmt(sql,...params).first();
  const all=async(sql,...params)=>(await stmt(sql,...params).all()).results;
  const run=(sql,...params)=>stmt(sql,...params).run();
  const batch=statements=>db.batch(statements);
  const sessionSQL="SELECT s.id,s.account_id,s.epoch,s.created_at,s.expires_at,a.primary_email,a.mfa_secret FROM aw_sessions s JOIN aw_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>? AND s.epoch=a.epoch AND a.disabled=0";
  const activeSQL="SELECT 1 FROM aw_sessions s JOIN aw_accounts a ON a.id=s.account_id WHERE s.id=? AND s.account_id=? AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?";
  async function session(token) {
    if(!validToken(token))fail("unauthenticated",401);
    const row=await first(sessionSQL,await digest(token),now());
    if(!row)fail("unauthenticated",401);
    return row;
  }
  async function rate(kind,value,limit) {
    const key=await rateKey(keys,kind,value),window=Math.floor(now()/RATE_WINDOW_MS);
    const row=await first("INSERT INTO aw_rate(key,window,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET window=excluded.window,count=CASE WHEN aw_rate.window=excluded.window THEN MIN(aw_rate.count+1,?) ELSE 1 END RETURNING count",key,window,limit+1);
    if(!row||row.count>limit)fail("rate_limited",429);
  }
  async function clean() {
    // Bounded cleanup; never retain expired credentials indefinitely during active use.
    const t=now(),w=Math.floor(t/RATE_WINDOW_MS);
    await batch([
      stmt("DELETE FROM aw_sessions WHERE id IN (SELECT id FROM aw_sessions WHERE expires_at<=? LIMIT 50)",t),
      stmt("DELETE FROM aw_mfa_pending WHERE session_id IN (SELECT session_id FROM aw_mfa_pending WHERE expires_at<=? LIMIT 50)",t),
      stmt("DELETE FROM aw_rate WHERE key IN (SELECT key FROM aw_rate WHERE window<? LIMIT 100)",w-4)
    ]);
  }
  async function verifyPassword(input) {
    const result=await verify(input);
    if(result==="unavailable")fail("mail_server_unavailable",503);
    if(result!=="verified")fail("invalid_credentials",401);
  }
  const generationSQL="COALESCE((SELECT generation FROM aw_mailbox_security WHERE email=?),0)=? AND NOT EXISTS(SELECT 1 FROM aw_mailbox_security WHERE email=? AND change_claim IS NOT NULL)";
  const generationArgs=input=>[input.email,input.generation,input.email];
  async function generation(email){
    const row=await first("SELECT generation,change_claim FROM aw_mailbox_security WHERE email=?",email);
    if(row?.change_claim)fail("mailbox_security_review",409);
    return row?.generation??0;
  }
  async function authenticateInput(body,ip) {
    const input=credentials(body);
    if(!input)fail("invalid_credentials",401);
    await rate("ip",ip,30);await rate("mailbox",input.email,8);
    const before=await generation(input.email);
    await verifyPassword(input);
    if(await generation(input.email)!==before)fail("mailbox_security_changed",409);
    return {...input,generation:before};
  }
  async function secondFactor(account,body) {
    if(!account.mfa_secret)return;
    if(typeof body.recoveryCode==="string"&&body.recoveryCode.length===32&&recoveryPattern.test(body.recoveryCode)) {
      const hash=await digest(body.recoveryCode);
      const result=await run("DELETE FROM aw_recovery WHERE account_id=? AND code_hash=? AND EXISTS(SELECT 1 FROM aw_accounts WHERE id=? AND epoch=? AND disabled=0)",account.id,hash,account.id,account.epoch);
      if(rowsChanged(result)!==1)fail("mfa_invalid",401);
      return;
    }
    if(typeof body.otp!=="string")fail("mfa_required",401);
    const secret=await unseal(keys,mfaScope(account.id),account.mfa_secret);
    const step=await verifyTotp(secret,body.otp,now());
    if(step===null)fail("mfa_invalid",401);
    const result=await run("UPDATE aw_accounts SET mfa_last_step=? WHERE id=? AND epoch=? AND disabled=0 AND mfa_secret IS NOT NULL AND mfa_last_step<?",step,account.id,account.epoch,step);
    if(rowsChanged(result)!==1)fail("mfa_invalid",401);
  }
  async function login(body,ip) {
    const input=await authenticateInput(body,ip);
    await clean();
    const timestamp=now(),candidate=randomToken(16);
    await run("INSERT INTO aw_accounts(id,primary_email,created_at) VALUES(?,?,?) ON CONFLICT(primary_email) DO NOTHING",candidate,input.email,timestamp);
    const account=await first("SELECT id,epoch,disabled,mfa_secret FROM aw_accounts WHERE primary_email=?",input.email);
    if(!account||account.disabled)fail("invalid_credentials",401);
    await secondFactor(account,body);
    const token=randomToken(),sid=randomToken(16),gid=randomToken(16),expires=timestamp+SESSION_MS;
    const envelope=await seal(keys,scope(account.id,sid,gid,input.email),hostForEmail?bindMailboxCredential(hostForEmail(input.email),input.password):input.password);
    const result=await batch([
      stmt("INSERT INTO aw_sessions(id,account_id,token_hash,epoch,created_at,expires_at) SELECT ?,id,?,?,?,? FROM aw_accounts WHERE id=? AND epoch=? AND disabled=0 AND "+generationSQL+" AND (SELECT COUNT(*) FROM aw_sessions WHERE account_id=? AND expires_at>? AND epoch=?)<?",sid,await digest(token),account.epoch,timestamp,expires,account.id,account.epoch,...generationArgs(input),account.id,timestamp,account.epoch,MAX_SESSIONS),
      stmt("INSERT INTO aw_grants(id,session_id,email,credential,is_primary,created_at) SELECT ?,id,?,?,1,? FROM aw_sessions WHERE id=? AND account_id=?",gid,input.email,envelope,timestamp,sid,account.id)
    ]);
    if(rowsChanged(result[0])!==1||rowsChanged(result[1])!==1)fail("session_not_created",409);
    return {token,expires,sessionId:sid};
  }
  async function info(token) {
    const s=await session(token);
    const grants=await all("SELECT g.id,g.email,g.is_primary,g.created_at FROM aw_grants g WHERE g.session_id=? AND EXISTS("+activeSQL+") ORDER BY g.is_primary DESC,g.created_at,g.id",s.id,s.id,s.account_id,now());
    if(!grants.some(g=>g.is_primary===1))fail("unauthenticated",401);
    return {sessionId:s.id,primaryEmail:s.primary_email,mfaEnabled:!!s.mfa_secret,expiresAt:s.expires_at,mailboxes:grants.map(g=>({id:g.id,email:g.email,primary:!!g.is_primary}))};
  }
  async function link(token,body,ip) {
    const s=await session(token),input=await authenticateInput(body,ip);
    if(input.email===s.primary_email)fail("already_linked",409);
    const gid=randomToken(16),t=now();
    const envelope=await seal(keys,scope(s.account_id,s.id,gid,input.email),hostForEmail?bindMailboxCredential(hostForEmail(input.email),input.password):input.password);
    const result=await run("INSERT INTO aw_grants(id,session_id,email,credential,is_primary,created_at) SELECT ?,?,?,?,0,? WHERE EXISTS("+activeSQL+") AND "+generationSQL+" AND (SELECT COUNT(*) FROM aw_grants WHERE session_id=?)<? ON CONFLICT(session_id,email) DO NOTHING",gid,s.id,input.email,envelope,t,s.id,s.account_id,t,...generationArgs(input),s.id,MAX_MAILBOXES);
    if(rowsChanged(result)!==1)fail("mailbox_not_linked",409);
    return {id:gid,email:input.email,primary:false};
  }
  async function unlink(token,id) {
    const s=await session(token);
    if(!validId(id))fail("not_found",404);
    const result=await run("DELETE FROM aw_grants WHERE id=? AND session_id=? AND is_primary=0 AND EXISTS("+activeSQL+")",id,s.id,s.id,s.account_id,now());
    if(rowsChanged(result)!==1)fail("not_found",404);
  }
  async function sessions(token) {
    const s=await session(token);
    return (await all("SELECT id,created_at,expires_at FROM aw_sessions WHERE account_id=? AND epoch=? AND expires_at>? AND EXISTS("+activeSQL+") ORDER BY created_at DESC",s.account_id,s.epoch,now(),s.id,s.account_id,now())).map(x=>({id:x.id,createdAt:x.created_at,expiresAt:x.expires_at,current:x.id===s.id}));
  }
  async function revoke(token,id) {
    const s=await session(token);
    if(!validId(id))fail("not_found",404);
    const result=await run("DELETE FROM aw_sessions WHERE id=? AND account_id=? AND EXISTS("+activeSQL+")",id,s.account_id,s.id,s.account_id,now());
    if(rowsChanged(result)!==1)fail("not_found",404);
    return {current:id===s.id};
  }
  async function logout(token) {
    if(validToken(token))await run("DELETE FROM aw_sessions WHERE token_hash=?",await digest(token));
  }
  async function reauth(s,body,ip) {
    await authenticateInput({email:s.primary_email,password:body?.password},ip);
    const a=await first("SELECT id,epoch,disabled,mfa_secret FROM aw_accounts WHERE id=?",s.account_id);
    if(!a||a.disabled||a.epoch!==s.epoch)fail("unauthenticated",401);
    return a;
  }
  async function startMfa(token,body,ip) {
    const s=await session(token),a=await reauth(s,body,ip);
    if(a.mfa_secret)fail("mfa_already_enabled",409);
    const secret=newTotpSecret(),expires=now()+MFA_PENDING_MS;
    const envelope=await seal(keys,pendingScope(a.id,s.id),secret);
    const result=await run("INSERT INTO aw_mfa_pending(session_id,secret,expires_at) SELECT ?,?,? WHERE EXISTS("+activeSQL+") ON CONFLICT(session_id) DO UPDATE SET secret=excluded.secret,expires_at=excluded.expires_at",s.id,envelope,expires,s.id,a.id,now());
    if(rowsChanged(result)!==1)fail("unauthenticated",401);
    return {secret,expiresAt:expires,issuer:"AiwaMail Workspace",account:s.primary_email};
  }
  async function confirmMfa(token,body,ip) {
    const s=await session(token),a=await reauth(s,body,ip);
    if(a.mfa_secret)fail("mfa_already_enabled",409);
    const pending=await first("SELECT secret,expires_at FROM aw_mfa_pending WHERE session_id=? AND expires_at>?",s.id,now());
    if(!pending)fail("mfa_setup_expired",409);
    const secret=await unseal(keys,pendingScope(a.id,s.id),pending.secret);
    const step=await verifyTotp(secret,body?.otp,now());
    if(step===null)fail("mfa_invalid",401);
    const encrypted=await seal(keys,mfaScope(a.id),secret);
    const codes=Array.from({length:8},()=>randomToken(16));
    const hashes=await Promise.all(codes.map(digest));
    // Guard subsequent statements with a per-operation secret envelope, not just epoch.
    // A concurrent enrolment cannot insert recovery codes or revoke sessions for the winner.
    const result=await batch([
      stmt("UPDATE aw_accounts SET mfa_secret=?,mfa_last_step=?,epoch=epoch+1 WHERE id=? AND epoch=? AND mfa_secret IS NULL AND disabled=0 AND EXISTS("+activeSQL+") AND EXISTS(SELECT 1 FROM aw_mfa_pending WHERE session_id=? AND secret=? AND expires_at>?)",encrypted,step,a.id,a.epoch,s.id,a.id,now(),s.id,pending.secret,now()),
      ...hashes.map(hash=>stmt("INSERT INTO aw_recovery(account_id,code_hash) SELECT id,? FROM aw_accounts WHERE id=? AND epoch=? AND mfa_secret=?",hash,a.id,a.epoch+1,encrypted)),
      stmt("DELETE FROM aw_sessions WHERE account_id=? AND epoch<? AND EXISTS(SELECT 1 FROM aw_accounts WHERE id=? AND epoch=? AND mfa_secret=?)",a.id,a.epoch+1,a.id,a.epoch+1,encrypted)
    ]);
    if(rowsChanged(result[0])!==1)fail("mfa_setup_changed",409);
    return {recoveryCodes:codes,reauthenticate:true};
  }
  async function disableMfa(token,body,ip) {
    const s=await session(token),a=await reauth(s,body,ip);
    if(!a.mfa_secret)fail("mfa_not_enabled",409);
    await secondFactor(a,body);
    const result=await batch([
      stmt("UPDATE aw_accounts SET mfa_secret=NULL,mfa_last_step=-1,epoch=epoch+1 WHERE id=? AND epoch=? AND mfa_secret=? AND disabled=0 AND EXISTS("+activeSQL+")",a.id,a.epoch,a.mfa_secret,s.id,a.id,now()),
      stmt("DELETE FROM aw_recovery WHERE account_id=? AND EXISTS(SELECT 1 FROM aw_accounts WHERE id=? AND epoch=? AND mfa_secret IS NULL)",a.id,a.id,a.epoch+1),
      stmt("DELETE FROM aw_sessions WHERE account_id=? AND epoch<? AND EXISTS(SELECT 1 FROM aw_accounts WHERE id=? AND epoch=? AND mfa_secret IS NULL)",a.id,a.epoch+1,a.id,a.epoch+1)
    ]);
    if(rowsChanged(result[0])!==1)fail("mfa_setup_changed",409);
    return {reauthenticate:true};
  }
  // Phase C boundary: internal callback only. No route returns decrypted credentials.
  async function withMailbox(token,id,operation) {
    const s=await session(token);
    if(!validId(id))fail("not_found",404);
    const grant=await first("SELECT g.id,g.email,g.credential,g.is_primary FROM aw_grants g WHERE g.id=? AND g.session_id=? AND EXISTS("+activeSQL+")",id,s.id,s.id,s.account_id,now());
    if(!grant)fail("not_found",404);
    const stored=await unseal(keys,scope(s.account_id,s.id,grant.id,grant.email),grant.credential);
    const host=hostForEmail?hostForEmail(grant.email):undefined;
    let password=stored;
    if(hostForEmail){try{password=openMailboxCredential(stored,host);}catch{fail("mailbox_reauth_required",401);}}
    if(!await first(activeSQL,s.id,s.account_id,now())||!await first("SELECT 1 FROM aw_grants WHERE id=? AND session_id=?",id,s.id))fail("unauthenticated",401);
    return operation({email:grant.email,password,host,grantId:grant.id,sessionId:s.id,accountId:s.account_id});
  }
  async function assertGrant(token,id) {
    const s=await session(token);
    if(!validId(id)||!await first("SELECT 1 FROM aw_grants WHERE id=? AND session_id=? AND EXISTS("+activeSQL+")",id,s.id,s.id,s.account_id,now()))fail("not_found",404);
  }
  async function invalidateGrant(token,id) {
    const s=await session(token);
    if(!validId(id))fail("not_found",404);
    // Primary denial invalidates this session; secondary denial removes only this grant.
    await batch([
      stmt("DELETE FROM aw_sessions WHERE id=? AND account_id=? AND EXISTS(SELECT 1 FROM aw_grants WHERE id=? AND session_id=? AND is_primary=1)",s.id,s.account_id,id,s.id),
      stmt("DELETE FROM aw_grants WHERE id=? AND session_id=? AND is_primary=0",id,s.id)
    ]);
  }
  async function intelligenceContext(token){
    const s=await session(token);return {accountId:s.account_id,sessionId:s.id,primaryEmail:s.primary_email};
  }
  async function intelligenceReauth(token,body,ip){
    const s=await session(token),a=await reauth(s,body,ip);await secondFactor(a,body);
  }
  async function recoveryRate(ip){await rate("recovery-ip",ip,5);}
  return {login,info,link,unlink,sessions,revoke,logout,startMfa,confirmMfa,disableMfa,withMailbox,assertGrant,invalidateGrant,clean,intelligenceContext,intelligenceReauth,recoveryRate};
}
