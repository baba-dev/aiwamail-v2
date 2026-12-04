import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {ROUTES,features,matchRoute,sessionFeatures,pilotMailbox,d1Only,localOrigin} from "../src/aiwamail/auth/policy.mjs";
import {makeHandler} from "../src/aiwamail/auth/http.mjs";
import {maintenance} from "../src/aiwamail/auth/maintenance.mjs";
const base="http://127.0.0.1:8790",alice="alice@example.com";
const enabled={MIAB_DELIVERY_TEST_SEND:"yes",MIAB_DELIVERY_TEST_EMAIL:alice,AIWAMAIL_AI_TEST:"yes",AIWAMAIL_AI_TEST_EMAIL:alice,AIWAMAIL_ACCOUNT_TEST:"yes",AIWAMAIL_ACCOUNT_TEST_EMAIL:alice,MIAB_PASSWORD_CHANGE_ENABLED:"yes",AIWAMAIL_DAV_TEST:"yes",AIWAMAIL_DAV_TEST_EMAIL:alice,AIWAMAIL_DAV_WRITE_TEST:"yes",AIWAMAIL_BOOKING_TEST:"yes"};
test("all registered routes have exact methods, bounded bodies and default-deny feature gates",()=>{
 const seen=new Set();
 for(const r of ROUTES){
  const key=r.method+" "+r.url;assert.ok(!seen.has(key));seen.add(key);
  assert.equal(matchRoute(r.method,new URL(base+r.url),enabled),r);
  assert.equal(matchRoute(r.method==="GET"?"POST":"GET",new URL(base+r.url),enabled),null);
  assert.equal(matchRoute(r.method,new URL(base+r.url+"?x=1"),enabled),null);
  assert.equal(matchRoute(r.method,new URL(base+r.url),{}),features({})[r.feature]?r:null);
  assert.ok(r.max>=0&&r.max<=524288);
  if(r.isMail)assert.equal(r.authenticated,true);
 }
 for(const name of ["drive","teams","mcp","jmap","admin","signup"])assert.equal(features({...enabled,[name]:"yes"})[name],false);
});
test("session capabilities disclose no configured addresses and cannot authorize foreign mailboxes",()=>{
 const own=sessionFeatures(enabled,{primaryEmail:alice,mailboxes:[{email:alice}]});
 const other=sessionFeatures(enabled,{primaryEmail:"bob@example.com",mailboxes:[{email:"bob@example.com"}]});
 for(const name of ["deliveryWrite","ai","accountRequests","password","dav","davWrite","booking","bookingConfirm"]){assert.equal(own[name],true);assert.equal(other[name],false);}
 assert.ok(!JSON.stringify(own).includes(alice));
 assert.equal(features({AIWAMAIL_DAV_WRITE_TEST:"yes",AIWAMAIL_BOOKING_TEST:"yes"}).bookingConfirm,false);
 assert.equal(pilotMailbox({},alice),false);
 assert.equal(pilotMailbox({AIWAMAIL_PILOT_MAILBOXES:" Alice@example.com, bob@example.com "},alice),true);
 assert.equal(pilotMailbox({AIWAMAIL_PILOT_MAILBOXES:alice+",invalid"},alice),false);
 assert.equal(pilotMailbox({AIWAMAIL_PILOT_MAILBOXES:alice},"other@example.com"),false);
});
test("legacy, disabled and wrong-origin endpoints never touch DB, limiter or socket",async()=>{
 const handler=makeHandler(()=>assert.fail("socket opened"));
 const env={AIWAMAIL_AUTH_LOCAL:"yes",get DB(){assert.fail("DB touched")},get AUTH_RATE_LIMIT(){assert.fail("limiter touched")}};
 for(const path of ["/api/admin/users","/api/jmap","/api/mcp","/api/drive/upload","/api/v2/mail/drive/upload","/api/v2/auth/signup","/api/v2/mail/groupware/list","/api/v2/mail/delivery/send","/api/v2/mail/ai/run","/api/v2/mail/account/password/change","/api/v2/auth/booking/page"]){
  assert.equal((await handler(new Request(base+path,{method:"POST",headers:{Origin:base}}),env)).status,404,path);
 }
 assert.equal((await handler(new Request("https://mails.aiwamediagroup.com/api/v2/auth/session"),env)).status,404);
 assert.equal(localOrigin(new URL(base),{}),false);
 const db={prepare(){},batch(){}};
 assert.equal(d1Only({DB:db}),true);
 for(const key of ["DATABASE_URL","HYPERDRIVE","R2","AI","SEND_EMAIL","CF_TOKEN"])assert.equal(d1Only({DB:db,[key]:"secret"}),false);
});
function fixture(t){
 const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());sqlite.exec("PRAGMA foreign_keys=ON");
 const dir=new URL("../src/aiwamail/auth/migrations/",import.meta.url);
 for(const file of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort())sqlite.exec(readFileSync(new URL(file,dir),"utf8"));
 const db={prepare(sql){return {bind(...args){return {runSync(){return sqlite.prepare(sql).run(...args)}}}}},async batch(stmts){sqlite.exec("BEGIN");try{const result=stmts.map(s=>s.runSync());sqlite.exec("COMMIT");return result;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
 return {db,sqlite};
}
test("all Workspace migrations apply together; maintenance preserves uncertainty and durable history",async t=>{
 const {db,sqlite}=fixture(t),now=200000000;
 sqlite.exec("INSERT INTO aw_accounts(id,primary_email,created_at) VALUES('a','alice@example.com',0); INSERT INTO aw_sessions VALUES('s','a','hash',0,0,10); INSERT INTO aw_grants VALUES('g','s','alice@example.com','encrypted',1,0); INSERT INTO aw_mail_cache VALUES('g','f','encrypted',10);");
 for(const [id,state,sent] of [["pre","submitting","none"],["data","data_pending","none"],["sent","accepted","appending"],["queued","queued","none"]])sqlite.prepare("INSERT INTO aw_delivery(id,account_id,mailbox,idem,fingerprint,message_id,envelope,state,sent_state,claim,lease_until,sent_claim,sent_lease_until,not_before,created_at,updated_at) VALUES(?,'a',?,?,?,?,'encrypted',?,?, 'claim',1,'sentclaim',1,0,0,0)").run(id,alice,id,id,id,state,sent);
 sqlite.exec("INSERT INTO aw_booking_pages VALUES('p','a','alice@example.com','calendar','Title','rev',1,0); INSERT INTO aw_booking_requests VALUES('b','p',1,2,'receipt','fp','encrypted','confirming','claim',0,0); INSERT INTO aw_mailbox_security VALUES('alice@example.com',1,'quarantine',0);");
 await maintenance(db,()=>now);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_grants").get().n,0);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_mail_cache").get().n,0);
 const delivery=Object.fromEntries(sqlite.prepare("SELECT id,state,sent_state,envelope FROM aw_delivery").all().map(x=>[x.id,x]));
 assert.equal(delivery.pre.state,"failed_safe");assert.equal(delivery.pre.envelope,null);
 assert.equal(delivery.data.state,"unknown");assert.equal(delivery.data.envelope,"encrypted");
 assert.equal(delivery.sent.sent_state,"unknown");assert.equal(delivery.queued.state,"queued");
 assert.equal(sqlite.prepare("SELECT state FROM aw_booking_requests").get().state,"unknown");
 assert.equal(sqlite.prepare("SELECT published_until FROM aw_booking_pages").get().published_until,0);
 assert.equal(sqlite.prepare("SELECT change_claim FROM aw_mailbox_security").get().change_claim,"quarantine");
 assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(),[]);
 await maintenance(db,()=>now);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_delivery").get().n,4);
});
