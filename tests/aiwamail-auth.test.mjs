import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { authService,AuthError } from "../src/aiwamail/auth/service.mjs";
import { makeKeys,seal,unseal,digest,totpAt,verifyTotp,base32 } from "../src/aiwamail/auth/crypto.mjs";
import { credentials,configuredHost } from "../src/aiwamail/auth/miab.mjs";
import { makeHandler } from "../src/aiwamail/auth/http.mjs";

const schema=readFileSync(new URL("../src/aiwamail/auth/migrations/0001_auth.sql",import.meta.url),"utf8");
const root="ab".repeat(32);
const keys=await makeKeys(root);
function localDB(t){
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON;"+schema+readFileSync(new URL("../src/aiwamail/auth/migrations/0005_account_centre.sql",import.meta.url),"utf8"));
  t.after(()=>sqlite.close());
  const db={prepare(sql){return bind([]);function bind(params){return {bind(...values){return bind(values)},async first(){return sqlite.prepare(sql).get(...params)??null},async all(){return {results:sqlite.prepare(sql).all(...params)}},runSync(){return {meta:{changes:Number(sqlite.prepare(sql).run(...params).changes)}}},async run(){return this.runSync()}}}},async batch(statements){sqlite.exec("BEGIN");try{const out=statements.map(st=>st.runSync());sqlite.exec("COMMIT");return out;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
  return {db,sqlite};
}
const alice={email:"alice@example.com",password:"alice-synthetic-secret"};
const bob={email:"bob@example.com",password:"bob-synthetic-secret"};
const alt={email:"other@example.net",password:"other-synthetic-secret"};
const accounts=[alice,bob,alt];
function setup(t){
  const {db,sqlite}=localDB(t);
  let clock=1_800_000_000_000;
  const calls=[];
  const auth=authService({db,keys,now:()=>clock,verify:async input=>{calls.push(input.email);return accounts.some(a=>a.email===input.email&&a.password===input.password)?"verified":"denied";}});
  return {auth,sqlite,db,calls,advance:ms=>clock+=ms,now:()=>clock};
}
const denied=(p,code)=>assert.rejects(p,e=>e instanceof AuthError&&e.code===code);
test("D1 migration has foreign keys, session scope and unique primary grant",t=>{
  const {sqlite}=localDB(t);
  assert.equal(sqlite.prepare("PRAGMA foreign_keys").get().foreign_keys,1);
  assert.ok(sqlite.prepare("SELECT name FROM sqlite_master WHERE name='aw_grants_primary'").get());
});
test("AES-GCM encrypted envelopes reject account, session and grant substitution and tampering",async()=>{
  const value=await seal(keys,["mail","a","s","g",alice.email],alice.password);
  assert.equal(await unseal(keys,["mail","a","s","g",alice.email],value),alice.password);
  assert.ok(!value.includes(alice.password));
  assert.notEqual(await seal(keys,["mail","a","s","g",alice.email],alice.password),value);
  for(const scope of [["mail","b","s","g",alice.email],["mail","a","s2","g",alice.email],["mail","a","s","g2",alice.email],["mail","a","s","g",bob.email]])
    await assert.rejects(unseal(keys,scope,value));
  await assert.rejects(unseal(keys,["mail","a","s","g",alice.email],value.slice(0,-1)+(value.endsWith("a")?"b":"a")));
});
test("RFC 6238 SHA1 test vector, six-digit variant",async()=>{
  const secret=base32(new TextEncoder().encode("12345678901234567890"));
  assert.equal(await totpAt(secret,1),"287082");
  assert.equal(await verifyTotp(secret,"287082",59_000),1);
  assert.equal(await verifyTotp(secret,"287082\n",59_000),null);
});
test("credential inputs reject line injection, URL targets and unsupported password encoding",()=>{
  assert.deepEqual(credentials({email:"ALICE@example.com",password:alice.password}),alice);
  assert.equal(credentials({...alice,password:"a\r\nb"}),null);
  assert.equal(credentials({...alice,email:alice.email+"\n"}),null);
  assert.equal(credentials({...alice,password:"é"}),null);
  for(const host of ["127.0.0.1","https://box.example.com","box.local","box.example.com\n"])assert.throws(()=>configuredHost(host));
});
test("MIAB login only creates an account after verification, no plaintext credentials or tokens",async t=>{
  const {auth,sqlite}=setup(t);
  await denied(auth.login({...alice,password:"bad"},"ip1"),"invalid_credentials");
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_accounts").get().n,0);
  const login=await auth.login(alice,"ip1");
  const info=await auth.info(login.token);
  assert.equal(info.primaryEmail,alice.email);assert.equal(info.mailboxes.length,1);assert.equal(info.mailboxes[0].primary,true);
  const row=sqlite.prepare("SELECT * FROM aw_sessions").get();
  assert.equal(row.token_hash,await digest(login.token));assert.notEqual(row.token_hash,login.token);
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM aw_grants").all()).includes(alice.password));
  assert.ok(!JSON.stringify(info).includes(alice.password));
  assert.equal(await auth.withMailbox(login.token,info.mailboxes[0].id,x=>x.password),alice.password);
});
test("same-domain accounts, linked grants and session revocation remain isolated",async t=>{
  const {auth}=setup(t);
  const a=await auth.login(alice,"ip1"),b=await auth.login(bob,"ip2");
  const ai=await auth.info(a.token),bi=await auth.info(b.token);
  await denied(auth.link(a.token,{...alt,password:"wrong"},"ip1"),"invalid_credentials");
  const link=await auth.link(a.token,alt,"ip1");
  assert.equal((await auth.info(a.token)).mailboxes.length,2);
  assert.equal((await auth.info(b.token)).mailboxes.length,1);
  await denied(auth.withMailbox(b.token,link.id,()=>assert.fail()),"not_found");
  await denied(auth.withMailbox(a.token,bi.mailboxes[0].id,()=>assert.fail()),"not_found");
  await denied(auth.unlink(b.token,link.id),"not_found");
  await denied(auth.unlink(a.token,ai.mailboxes[0].id),"not_found");
  await denied(auth.revoke(b.token,a.sessionId),"not_found");
  const another=await auth.login(alice,"ip1");
  assert.equal((await auth.info(another.token)).mailboxes.length,1);
  await denied(auth.withMailbox(another.token,link.id,()=>assert.fail()),"not_found");
  assert.equal(await auth.withMailbox(a.token,link.id,c=>c.email),alt.email);
  await auth.unlink(a.token,link.id);
  await denied(auth.withMailbox(a.token,link.id,()=>assert.fail()),"not_found");
  await auth.revoke(another.token,a.sessionId);
  await denied(auth.info(a.token),"unauthenticated");
  assert.equal((await auth.info(b.token)).primaryEmail,bob.email);
});
test("logout, absolute expiry and disabled account deny access and cascade credentials",async t=>{
  const {auth,sqlite,advance}=setup(t);
  const a=await auth.login(alice,"ip1");
  await auth.logout(a.token);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_grants").get().n,0);
  await denied(auth.info(a.token),"unauthenticated");
  const b=await auth.login(bob,"ip2");
  sqlite.prepare("UPDATE aw_accounts SET disabled=1 WHERE primary_email=?").run(bob.email);
  await denied(auth.info(b.token),"unauthenticated");
  const c=await auth.login(alice,"ip1");
  advance(8*60*60*1000+1);
  await denied(auth.info(c.token),"unauthenticated");
  await auth.clean();
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_grants").get().n,0);
});
test("TOTP enrollment revokes sessions, replay denied, recovery one-use, disable revokes again",async t=>{
  const {auth,sqlite,advance,now}=setup(t);
  const a=await auth.login(alice,"ip1"),b=await auth.login(alice,"ip1");
  const pending=await auth.startMfa(a.token,{password:alice.password},"ip1");
  const otp=await totpAt(pending.secret,Math.floor(now()/30_000));
  const result=await auth.confirmMfa(a.token,{password:alice.password,otp},"ip1");
  assert.equal(result.recoveryCodes.length,8);
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM aw_accounts").all()).includes(pending.secret));
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM aw_recovery").all()).includes(result.recoveryCodes[0]));
  await denied(auth.info(a.token),"unauthenticated");await denied(auth.info(b.token),"unauthenticated");
  await denied(auth.login(alice,"ip1"),"mfa_required");
  await denied(auth.login({...alice,otp},"ip1"),"mfa_invalid");
  advance(31_000);
  const next=await totpAt(pending.secret,Math.floor(now()/30_000));
  const c=await auth.login({...alice,otp:next},"ip1");
  await denied(auth.login({...alice,otp:next},"ip1"),"mfa_invalid");
  advance(15*60*1000+1);
  const recoveryCode=result.recoveryCodes[0];
  const d=await auth.login({...alice,recoveryCode},"ip1");
  await denied(auth.login({...alice,recoveryCode},"ip1"),"mfa_invalid");
  await auth.disableMfa(d.token,{password:alice.password,recoveryCode:result.recoveryCodes[1]},"ip1");
  await denied(auth.info(c.token),"unauthenticated");await denied(auth.info(d.token),"unauthenticated");
  const e=await auth.login(alice,"ip1");assert.equal((await auth.info(e.token)).mfaEnabled,false);
});
test("mailbox rate limit fails before ninth remote password attempt",async t=>{
  const {auth,calls,advance}=setup(t);
  for(let i=0;i<8;i++)await denied(auth.login({...alice,password:"wrong"},"ip1"),"invalid_credentials");
  await denied(auth.login(alice,"ip1"),"rate_limited");
  assert.equal(calls.length,8);
  advance(15*60*1000+1);
  await auth.login(alice,"ip1");assert.equal(calls.length,9);
});
test("HTTP boundary rejects other origins, bearer tokens, legacy routes and oversized input",async t=>{
  const {db}=localDB(t);
  const handler=makeHandler(()=>assert.fail("socket should not open"));
  const env={DB:db,AIWAMAIL_AUTH_LOCAL:"yes",AIWAMAIL_PILOT_MAILBOXES:"alice@example.com,bob@example.com,other@example.net",MIAB_AUTH_HOST:"box.example.com",AIWAMAIL_AUTH_KEY:root,AUTH_RATE_LIMIT:{limit:async()=>({success:true})}};
  const base="http://127.0.0.1:8790",url=base+"/api/v2/auth/login";
  const req=(headers,body="{}")=>new Request(url,{method:"POST",headers:{"Content-Type":"application/json",...headers},body});
  assert.equal((await handler(new Request("https://mails.aiwamediagroup.com/api/v2/auth/session"),env)).status,404);
  assert.equal((await handler(new Request(base+"/api/auth/login"),env)).status,404);
  assert.equal((await handler(req({Origin:"https://evil.example"}),env)).status,403);
  assert.equal((await handler(req({}),env)).status,403);
  assert.equal((await handler(req({Origin:base,Authorization:"Bearer x"}),env)).status,403);
  assert.equal((await handler(req({Origin:base}," ".repeat(4097)),env)).status,413);
  assert.equal((await handler(req({Origin:base},{bad:"data"}.toString()),env)).status,400);
  assert.equal((await handler(new Request(base+"/api/v2/auth/session"),env)).status,401);
  assert.equal((await handler(req({Origin:base}),{...env,AUTH_RATE_LIMIT:null})).status,503);
});

test("concurrent linked-mailbox requests create only one grant",async t=>{
  const {auth,sqlite}=setup(t);
  const a=await auth.login(alice,"ip1");
  const results=await Promise.allSettled([auth.link(a.token,alt,"ip1"),auth.link(a.token,alt,"ip1")]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_grants WHERE email=?").get(alt.email).n,1);
  assert.equal((await auth.info(a.token)).mailboxes.length,2);
});
test("revocation during a remote link cannot resurrect credentials",async t=>{
  const {db,sqlite}=localDB(t);
  let begin,finish;
  const started=new Promise(r=>begin=r),blocked=new Promise(r=>finish=r);
  const auth=authService({db,keys,verify:async input=>{
    if(input.email===alt.email){begin();await blocked;}
    return "verified";
  }});
  const a=await auth.login(alice,"ip1");
  const link=auth.link(a.token,alt,"ip1");
  await started;
  await auth.logout(a.token);
  finish();
  await denied(link,"mailbox_not_linked");
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_grants").get().n,0);
});
test("parallel MFA enrollment and replay attempts have a single winner",async t=>{
  const {auth,sqlite,advance,now}=setup(t);
  const a=await auth.login(alice,"ip1"),b=await auth.login(alice,"ip1");
  const x=await auth.startMfa(a.token,{password:alice.password},"ip1"),y=await auth.startMfa(b.token,{password:alice.password},"ip1");
  const step=Math.floor(now()/30_000);
  const results=await Promise.allSettled([
    auth.confirmMfa(a.token,{password:alice.password,otp:await totpAt(x.secret,step)},"ip1"),
    auth.confirmMfa(b.token,{password:alice.password,otp:await totpAt(y.secret,step)},"ip1")
  ]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_recovery").get().n,8);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_sessions").get().n,0);
  const secret=results[0].status==="fulfilled"?x.secret:y.secret;
  advance(15*60*1000+1);
  const otp=await totpAt(secret,Math.floor(now()/30_000));
  const attempts=await Promise.allSettled([auth.login({...alice,otp},"ip1"),auth.login({...alice,otp},"ip1")]);
  assert.equal(attempts.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_sessions").get().n,1);
});
test("session and mailbox caps are enforced without displacing existing grants",async t=>{
  const {db}=localDB(t);
  let clock=1_800_000_000_000;
  const auth=authService({db,keys,now:()=>clock,verify:async()=>"verified"});
  const all=[];
  for(let i=0;i<8;i++)all.push(await auth.login(alice,"ip1"));
  clock+=15*60*1000+1;
  await denied(auth.login(alice,"ip1"),"session_not_created");
  assert.equal((await auth.sessions(all[0].token)).length,8);
  for(let i=0;i<9;i++)await auth.link(all[0].token,{email:"mail"+i+"@example.net",password:"synthetic"},"ip1");
  await denied(auth.link(all[0].token,{email:"overflow@example.net",password:"synthetic"},"ip1"),"mailbox_not_linked");
  assert.equal((await auth.info(all[0].token)).mailboxes.length,10);
});
test("HTTP login, cookie isolation and logout exercise the A1 IMAP parser with native streams",async t=>{
  const {db,sqlite}=localDB(t);
  const enc=new TextEncoder(),dec=new TextDecoder();
  let opens=0,closes=0,commands=0;
  function connect(address,options){
    assert.deepEqual(address,{hostname:"box.example.com",port:993});
    assert.deepEqual(options,{secureTransport:"on",allowHalfOpen:false});
    opens++;
    let controller;
    const readable=new ReadableStream({start(c){controller=c;c.enqueue(enc.encode("* OK rea"));c.enqueue(enc.encode("dy\r\n"));}});
    const writable=new WritableStream({write(bytes){
      commands++;
      const line=dec.decode(bytes);
      const ok=line==='A1 LOGIN "alice@example.com" "alice-synthetic-secret"\r\n';
      controller.enqueue(enc.encode(ok?"A1 OK auth":"A1 NO private server"));
      controller.enqueue(enc.encode(ok?"enticated\r\n":" diagnostic\r\n"));
    }});
    return {readable,writable,opened:Promise.resolve(),closed:Promise.resolve(),async close(){closes++;controller.close();}};
  }
  const handler=makeHandler(connect);
  const env={DB:db,AIWAMAIL_AUTH_LOCAL:"yes",AIWAMAIL_PILOT_MAILBOXES:"alice@example.com,bob@example.com,other@example.net",MIAB_AUTH_HOST:"box.example.com",AIWAMAIL_AUTH_KEY:root,AUTH_RATE_LIMIT:{limit:async()=>({success:true})}};
  const base="http://127.0.0.1:8790",prefix=base+"/api/v2/auth";
  const post=(path,data,cookie)=>handler(new Request(prefix+path,{method:"POST",headers:{"Content-Type":"application/json",Origin:base,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)}),env);
  const get=cookie=>handler(new Request(prefix+"/session",{headers:{Cookie:cookie}}),env);
  const bad=await post("/login",{...alice,password:"wrong"});
  assert.equal(bad.status,401);assert.equal((await bad.json()).error,"invalid_credentials");
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_accounts").get().n,0);
  const response=await post("/login",alice);
  assert.equal(response.status,200);assert.equal(response.headers.get("Cache-Control"),"no-store");
  const header=response.headers.get("Set-Cookie");
  assert.match(header,/^__Host-aiwamail-v2=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
  const cookie=header.split(";")[0],token=cookie.split("=")[1];
  const body=await response.json();
  assert.ok(!JSON.stringify(body).includes(token));assert.ok(!JSON.stringify(body).includes(alice.password));
  assert.equal((await get(cookie)).status,200);
  assert.equal((await get(cookie+"; "+cookie)).status,401);
  assert.equal((await post("/login",alice,cookie)).status,409);
  const logout=await post("/logout",{},cookie);
  assert.equal(logout.status,200);assert.match(logout.headers.get("Set-Cookie"),/Max-Age=0$/);
  assert.equal((await get(cookie)).status,401);
  assert.equal(opens,2);assert.equal(closes,2);assert.equal(commands,2);
});
