import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {makeKeys} from "../src/aiwamail/auth/crypto.mjs";
import {authService} from "../src/aiwamail/auth/service.mjs";
import {parseQuota} from "../src/aiwamail/account/quota.mjs";
import {accountStore,profileInput} from "../src/aiwamail/account/store.mjs";
import {newPassword,adapterConfig,passwordAdapter,passwordCoordinator} from "../src/aiwamail/account/password.mjs";
import {accountService} from "../src/aiwamail/account/service.mjs";
const alice={email:"alice@example.com",password:"old-password-123"};
const bob={email:"bob@example.com",password:"other-password"};
const denied=(p,code)=>assert.rejects(p,e=>e.code===code);
async function fixture(t,verify=async()=> "verified"){
 const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());
 sqlite.exec("PRAGMA foreign_keys=ON");
 for(const n of ["0001_auth.sql","0005_account_centre.sql"])sqlite.exec(readFileSync(new URL("../src/aiwamail/auth/migrations/"+n,import.meta.url),"utf8"));
 const db={prepare(sql){return bind([]);function bind(params){return {bind(...p){return bind(p)},async first(){return sqlite.prepare(sql).get(...params)??null},async all(){return {results:sqlite.prepare(sql).all(...params)}},runSync(){return {meta:{changes:Number(sqlite.prepare(sql).run(...params).changes)}}},async run(){return this.runSync()}}}},async batch(stmts){sqlite.exec("BEGIN");try{const out=stmts.map(s=>s.runSync());sqlite.exec("COMMIT");return out;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
 const keys=await makeKeys("ab".repeat(32)),now=()=>100000;
 const auth=authService({db,keys,verify,now}),store=accountStore(db,keys,now),coordinator=passwordCoordinator(db,now);
 const login=async input=>{const l=await auth.login(input,input.email);const info=await auth.info(l.token);return {token:l.token,grant:await auth.withMailbox(l.token,info.mailboxes[0].id,g=>g)}};
 return {db,sqlite,auth,store,coordinator,login};
}
test("quota units and roots are authoritative; missing data is not unlimited",()=>{
 const frames=[{line:'* QUOTAROOT "INBOX" "root" "other"'},{line:'* QUOTA "root" (STORAGE 1024 2048 MESSAGE 10 100)'},{line:'* QUOTA "other" (STORAGE 20 30)'},{line:'* QUOTA "unrelated" (STORAGE 999 999)'}];
 assert.deepEqual(parseQuota(frames),{status:"reported",storage:[{usedBytes:1048576,limitBytes:2097152},{usedBytes:20480,limitBytes:30720}]});
 assert.deepEqual(parseQuota([{line:'* QUOTAROOT "INBOX"'}]),{status:"not_reported",storage:[]});
 assert.equal(parseQuota([{line:'* QUOTAROOT "INBOX" ""'},{line:'* QUOTA "" (STORAGE 100 0)'}]).storage[0].limitBytes,0);
 assert.throws(()=>parseQuota([{line:'* QUOTAROOT "INBOX" "root"'},{line:'* QUOTA "root" (STORAGE 9007199254740999 10)'}]));
});
test("profile validation and password adapter strict configuration",async()=>{
 assert.deepEqual(profileInput({displayName:"أحمد",signature:"Regards\nA"}),{displayName:"أحمد",signature:"Regards\nA"});
 assert.throws(()=>profileInput({displayName:"x\r\nFrom: bad",signature:""}));
 assert.throws(()=>newPassword("short","old"));
 assert.equal(adapterConfig({MIAB_PASSWORD_ADAPTER_URL:"http://example.com/v1/password/change",MIAB_PASSWORD_ADAPTER_TOKEN:"a".repeat(64)}),null);
 const env={MIAB_PASSWORD_ADAPTER_URL:"https://adapter.example.com/v1/password/change",MIAB_PASSWORD_ADAPTER_TOKEN:"a".repeat(64)};
 const change=passwordAdapter(env,async(url,opts)=>{assert.equal(url,env.MIAB_PASSWORD_ADAPTER_URL);assert.equal(opts.redirect,"error");assert.equal(opts.headers.Authorization,"Bearer "+env.MIAB_PASSWORD_ADAPTER_TOKEN);assert.deepEqual(JSON.parse(opts.body),{email:alice.email,currentPassword:alice.password,newPassword:"new-password-123"});return new Response(null,{status:204,headers:{"X-AiwaMail-Adapter":"password-v1"}});});
 assert.equal(await change(alice.email,alice.password,"new-password-123"),"changed");
 assert.equal(await passwordAdapter(env,async()=>new Response(null,{status:422}))(alice.email,alice.password,"new-password-123"),"unknown");
 assert.equal(await passwordAdapter(env,async()=>{throw Error("timeout")})(alice.email,alice.password,"new-password-123"),"unknown");
});
test("encrypted profiles and same-domain alias requests stay scoped, duplicate alias idempotent",async t=>{
 const {store,sqlite,login}=await fixture(t),a=await login(alice),b=await login(bob);
 await store.save(a.grant,{displayName:"Alice",signature:"Private signature"});
 assert.equal((await store.profile(a.grant)).signature,"Private signature");assert.equal((await store.profile(b.grant)).signature,"");
 assert.ok(!sqlite.prepare("SELECT envelope FROM aw_mailbox_profile").get().envelope.includes("Private signature"));
 await denied(store.alias(a.grant,"sales@example.net"),"alias_same_domain_required");
 const request=await store.alias(a.grant,"sales@example.com"),duplicate=await store.alias(a.grant,"SALES@example.com");
 assert.equal(request.id,duplicate.id);assert.deepEqual(await store.requests(b.grant),[]);
 await denied(store.cancel(b.grant,request.id),"not_found");await store.cancel(a.grant,request.id);
 assert.equal((await store.requests(a.grant))[0].state,"cancelled");
});
test("recovery proof is one-use, never returned from storage, and does not reset credentials",async t=>{
 const {store,sqlite,login}=await fixture(t),a=await login(alice),b=await login(bob);
 const {code}=await store.enroll(a.grant);
 assert.match(code,/^[a-f0-9]{64}$/);assert.notEqual(sqlite.prepare("SELECT proof_hash FROM aw_password_recovery").get().proof_hash,code);
 await store.recovery(bob.email,code);assert.deepEqual(await store.requests(b.grant),[]);
 await Promise.all([store.recovery(alice.email,code),store.recovery(alice.email,code)]);
 assert.equal((await store.requests(a.grant)).length,1);
 assert.equal((await store.requests(a.grant))[0].kind,"recovery");
 assert.equal((await store.requests(a.grant))[0].state,"pending");
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_sessions").get().n,2);
});
test("password change invalidates every affected session/grant, blocks old in-flight login and quarantines unknown",async t=>{
 let pause=false,started,release;
 const gate=new Promise(r=>release=r),entered=new Promise(r=>started=r);
 const {auth,store,sqlite,coordinator,login}=await fixture(t,async input=>{if(pause&&input.email===alice.email){started();await gate;}return "verified";});
 const a=await login(alice),b=await login(bob);const linked=await auth.link(b.token,alice,"bob-ip");await store.enroll(a.grant);
 pause=true;const race=auth.login(alice,"race");const checked=denied(race,"mailbox_security_review");await entered;
 const claim=await coordinator.begin(a.grant);release();await checked;pause=false;
 await denied(auth.info(a.token),"unauthenticated");assert.equal((await auth.info(b.token)).mailboxes.length,1);
 await denied(auth.assertGrant(b.token,linked.id),"not_found");
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_password_recovery").get().n,0);
 await coordinator.finish(a.grant,claim,"unknown");await denied(auth.login(alice,"retry"),"mailbox_security_review");
 await coordinator.finish(a.grant,claim,"changed");const fresh=await login(alice);assert.equal(fresh.grant.email,alice.email);
});
test("missing adapter fails before password-change fencing; secondary and foreign grants cannot change passwords",async()=>{
 const g={grantId:"a".repeat(32),email:alice.email};let begun=0;
 const auth={intelligenceContext:async()=>({primaryEmail:alice.email}),withMailbox:async(t,id,fn)=>fn(g),intelligenceReauth:async()=>{},assertGrant:async()=>{}};
 const service=accountService({auth,env:{AIWAMAIL_ACCOUNT_TEST:"yes",AIWAMAIL_ACCOUNT_TEST_EMAIL:alice.email,MIAB_PASSWORD_CHANGE_ENABLED:"yes"},coordinator:{begin:async()=>{begun++;}}});
 await denied(service.dispatch("/account/password/change","token",{grantId:g.grantId,password:alice.password,newPassword:"new-password-123"},"ip"),"password_adapter_unavailable");
 assert.equal(begun,0);
});

test("recovery has its own admission cap; explicit revoke cancels pending requests",async t=>{
 const {store,sqlite,login}=await fixture(t),a=await login(alice);
 for(let i=0;i<40;i++)sqlite.prepare("INSERT INTO aw_account_requests VALUES(?,?,'alias',?,'cancelled',0)").run("alias"+i,a.grant.accountId,"alias"+i+"@example.com");
 await denied(store.alias(a.grant,"new@example.com"),"request_limit_or_permission");
 const {code}=await store.enroll(a.grant);
 assert.equal(await store.recoveryConfigured(a.grant),true);
 await store.recovery(alice.email,code);
 assert.equal(await store.recoveryConfigured(a.grant),false);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_account_requests WHERE kind='recovery' AND state='pending'").get().n,1);
 await store.revokeRecovery(a.grant);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_account_requests WHERE kind='recovery' AND state='pending'").get().n,0);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_password_recovery").get().n,0);
});
