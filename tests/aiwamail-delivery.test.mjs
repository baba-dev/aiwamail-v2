import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {makeKeys} from "../src/aiwamail/auth/crypto.mjs";
import {deliveryLedger} from "../src/aiwamail/delivery/ledger.mjs";
import {normalizeCompose,composeMime} from "../src/aiwamail/delivery/compose.mjs";
import {submitSmtp} from "../spikes/miab/protocol.mjs";
import {makeSentReconciler} from "../src/aiwamail/delivery/sent.mjs";
const grant={grantId:"g",accountId:"a",sessionId:"s",email:"alice@example.com",password:"synthetic"};
const normalized=normalizeCompose({to:[grant.email],subject:"Hello",text:"test"});
const key="a".repeat(32);
const rejected=(p,code)=>assert.rejects(p,e=>e.code===code);
async function fixture(t){
  const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());
  sqlite.exec("PRAGMA foreign_keys=ON");
  for(const name of ["0001_auth.sql","0002_mail_cache.sql","0003_delivery.sql"])sqlite.exec(readFileSync(new URL("../src/aiwamail/auth/migrations/"+name,import.meta.url),"utf8"));
  sqlite.prepare("INSERT INTO aw_accounts(id,primary_email,created_at) VALUES(?,?,0)").run("a",grant.email);
  sqlite.prepare("INSERT INTO aw_sessions(id,account_id,token_hash,epoch,created_at,expires_at) VALUES('s','a','hash',0,0,999999999)").run();
  sqlite.prepare("INSERT INTO aw_grants(id,session_id,email,credential,is_primary,created_at) VALUES('g','s',?,'fake',1,0)").run(grant.email);
  const db={prepare(sql){return {bind(...args){return {async first(){return sqlite.prepare(sql).get(...args)??null;},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};},async all(){return {results:sqlite.prepare(sql).all(...args)};}};}};}};
  let clock=100000;
  const ledger=deliveryLedger(db,await makeKeys("ab".repeat(32)),()=>clock);
  return {ledger,sqlite,tick:n=>clock+=n,now:()=>clock};
}
test("idempotency is durable, scope-bound and rejects changed content",async t=>{
  const {ledger,sqlite}=await fixture(t);
  const results=await Promise.all(Array.from({length:5},()=>ledger.enqueue(grant,key,normalized,0)));
  assert.equal(new Set(results.map(x=>x.id)).size,1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_delivery").get().n,1);
  assert.ok(!sqlite.prepare("SELECT envelope FROM aw_delivery").get().envelope.includes("Hello"));
  await rejected(ledger.enqueue(grant,key,{...normalized,subject:"different"},0),"idempotency_conflict");
  await rejected(ledger.get({...grant,accountId:"foreign"},results[0].id),"not_found");
  assert.equal((await ledger.list(grant)).length,1);
});
test("send claims are single-winner and acceptance is durable before Sent",async t=>{
  const {ledger}=await fixture(t),row=await ledger.enqueue(grant,key,normalized,0);
  const claims=(await Promise.all(Array.from({length:5},()=>ledger.claimSend(grant,row.id)))).filter(Boolean);
  assert.equal(claims.length,1);
  await ledger.armSend(grant,row.id,claims[0].claim);
  const accepted=await ledger.finishSend(grant,row.id,claims[0].claim,{state:"accepted",code:null});
  assert.equal(accepted.state,"accepted");assert.equal(accepted.sent_state,"pending");
  assert.equal(await ledger.claimSend(grant,row.id),null);
  const sent=await ledger.claimSent(grant,row.id);assert.equal(sent.allowAppend,true);
  await ledger.armSent(grant,row.id,sent.claim);
  const final=await ledger.finishSent(grant,row.id,sent.claim,{state:"verified",code:null},true);
  assert.equal(final.sent_state,"verified");assert.equal(final.envelope,null);
});
test("stale pre-DATA and DATA claims never become resendable",async t=>{
  const {ledger,tick}=await fixture(t);
  const first=await ledger.enqueue(grant,key,normalized,0);
  const old=await ledger.claimSend(grant,first.id);
  tick(60001);assert.equal((await ledger.settle(grant,first.id)).state,"failed_safe");
  await rejected(ledger.armSend(grant,first.id,old.claim),"delivery_claim_lost");
  const second=await ledger.enqueue(grant,"b".repeat(32),normalized,0);
  const claim=await ledger.claimSend(grant,second.id);await ledger.armSend(grant,second.id,claim.claim);
  // Lost acknowledgement of the arm write must not allow failed_safe.
  assert.equal((await ledger.finishSend(grant,second.id,claim.claim,{state:"failed_safe",code:"lost"})).state,"data_pending");
  tick(60001);assert.equal((await ledger.settle(grant,second.id)).state,"unknown");
  assert.equal(await ledger.claimSend(grant,second.id),null);
  assert.equal(await ledger.claimSent(grant,second.id),null);
});
test("ambiguous Sent append and interrupted search-only recovery never allow another append",async t=>{
  const {ledger,tick}=await fixture(t),row=await ledger.enqueue(grant,key,normalized,0);
  const claim=await ledger.claimSend(grant,row.id);await ledger.armSend(grant,row.id,claim.claim);
  await ledger.finishSend(grant,row.id,claim.claim,{state:"accepted",code:null});
  const sent=await ledger.claimSent(grant,row.id);await ledger.armSent(grant,row.id,sent.claim);
  tick(60001);assert.equal((await ledger.settle(grant,row.id)).sent_state,"unknown");
  const recover=await ledger.claimSent(grant,row.id);assert.equal(recover.allowAppend,false);
  await rejected(ledger.armSent(grant,row.id,recover.claim),"sent_claim_lost");
  tick(60001);assert.equal((await ledger.settle(grant,row.id)).sent_state,"unknown");
  const again=await ledger.claimSent(grant,row.id);assert.equal(again.allowAppend,false);
  assert.equal((await ledger.finishSent(grant,row.id,again.claim,{state:"pending",code:"failure"},false)).sent_state,"unknown");
});
test("scheduled dispatch cannot start early, cancellation wins before claim, revocation fences DATA",async t=>{
  const {ledger,sqlite,now}=await fixture(t);
  const future=await ledger.enqueue(grant,key,normalized,now()+10000);
  assert.equal(await ledger.claimSend(grant,future.id),null);
  assert.equal((await ledger.cancel(grant,future.id)).state,"cancelled");
  const row=await ledger.enqueue(grant,"b".repeat(32),normalized,0),claim=await ledger.claimSend(grant,row.id);
  sqlite.prepare("DELETE FROM aw_sessions WHERE id='s'").run();
  await rejected(ledger.armSend(grant,row.id,claim.claim),"delivery_claim_lost");
  assert.equal((await ledger.finishSend(grant,row.id,claim.claim,{state:"failed_safe",code:"revoked"})).state,"failed_safe");
});
test("MIME uses verified From, hides Bcc and validates attachment and header inputs",()=>{
  const input=normalizeCompose({to:["a@example.com"],bcc:["hidden@example.com"],subject:"مرحبا",text:"hello",attachments:[{name:"test.txt",base64:"aGk="}]});
  const {payload}=composeMime(grant,input,key,0);
  assert.ok(payload.raw.includes("From: "+grant.email));assert.ok(payload.raw.includes("multipart/mixed"));assert.ok(!payload.raw.includes("hidden@example.com"));
  assert.ok(payload.recipients.includes("hidden@example.com"));
  assert.throws(()=>normalizeCompose({to:["a@example.com"],subject:"x\r\nBcc: bad",text:"x"}));
  assert.throws(()=>normalizeCompose({to:["a@example.com"],subject:"x",text:"x",attachments:[{name:'x"\r\n',base64:"aGk="}]}));
});
function smtpFixture(mode="ok"){
  const commands=[],enc=new TextEncoder(),dec=new TextDecoder();
  let closed=false,recipientCount=0;
  function connect(address,options){
    assert.equal(address.port,465);assert.equal(options.secureTransport,"on");
    let ctrl;
    const readable=new ReadableStream({start(c){ctrl=c;c.enqueue(enc.encode("220 ready\r\n"));}});
    const write=s=>ctrl.enqueue(enc.encode(s));
    const writable=new WritableStream({write(bytes){
      const s=dec.decode(bytes);commands.push(s);
      if(s.startsWith("EHLO"))write("250-box\r\n250 AUTH PLAIN\r\n");
      else if(s.startsWith("AUTH"))write("235 ok\r\n");
      else if(s.startsWith("MAIL FROM"))write("250 ok\r\n");
      else if(s.startsWith("RCPT")){recipientCount++;write(mode==="rcpt"||(mode==="partial"&&recipientCount===2)?"550 denied\r\n":"250 ok\r\n");}
      else if(s==="DATA\r\n")write("354 continue\r\n");
      else if(mode==="lost")ctrl.close();
      else write(mode==="reject"?"554 refused\r\n":"250 accepted\r\n");
    }});
    return {readable,writable,opened:Promise.resolve(),closed:Promise.resolve(),async close(){closed=true;try{ctrl.close()}catch{}}};
  }
  return {connect,commands,get closed(){return closed;}};
}
test("SMTP accepts once after durable fence, lost DATA reply is unknown, explicit rejection distinct",async()=>{
  for(const [mode,state] of [["ok","accepted"],["lost","unknown"],["reject","rejected"],["rcpt","failed_safe"]]){
    const f=smtpFixture(mode),payload=composeMime(grant,normalized,key,0).payload;let armed=0;
    const result=await submitSmtp(f.connect,{host:"box.example.com",...grant},payload,async()=>{armed++;assert.equal(f.commands.at(-1),"DATA\r\n");});
    assert.equal(result.state,state);assert.equal(armed,mode==="rcpt"?0:1);
    assert.equal(f.commands.filter(s=>s==="DATA\r\n").length,mode==="rcpt"?0:1);assert.ok(f.closed);
  }
});
test("failed durable DATA fence transmits no message bytes",async()=>{
  const f=smtpFixture(),payload=composeMime(grant,normalized,key,0).payload;
  const result=await submitSmtp(f.connect,{host:"box.example.com",...grant},payload,async()=>{throw Error("db unavailable");});
  assert.equal(result.state,"failed_safe");assert.equal(f.commands.at(-1),"DATA\r\n");assert.ok(f.closed);
});
function sentFixture({copies=0,lost=false}={}){
  const enc=new TextEncoder(),dec=new TextDecoder(),commands=[];
  const id="<aiwamail-"+key+"@example.com>";
  function connect(address){
    assert.equal(address.port,993);let ctrl,appendTag;
    const readable=new ReadableStream({start(c){ctrl=c;c.enqueue(enc.encode("* OK ready\r\n"));}});
    const emit=s=>ctrl.enqueue(enc.encode(s));
    const writable=new WritableStream({write(bytes){
      const s=dec.decode(bytes);commands.push(s);
      if(appendTag){copies++;if(lost)ctrl.close();else emit(appendTag+" OK done\r\n");appendTag=null;return;}
      const [,tag,cmd]=/^([A-Z]\d+) (.*)\r\n$/s.exec(s);
      const ok=()=>emit(tag+" OK done\r\n");
      if(cmd.startsWith("LOGIN")||cmd.startsWith("EXAMINE"))ok();
      else if(cmd.startsWith("LIST")){emit('* LIST (\\Sent) "/" "Sent"\r\n');ok();}
      else if(cmd.startsWith("UID SEARCH")){emit("* SEARCH"+(copies?" "+Array.from({length:copies},(_,i)=>i+1).join(" "):"")+"\r\n");ok();}
      else if(cmd.startsWith("UID FETCH")){const uid=cmd.split(" ")[2],header="Message-ID: "+id+"\r\n\r\n";emit("* 1 FETCH (UID "+uid+" BODY[HEADER.FIELDS (MESSAGE-ID)] {"+enc.encode(header).length+"}\r\n"+header+")\r\n");ok();}
      else if(cmd.startsWith("APPEND")){appendTag=tag;emit("+ continue\r\n");}
      else assert.fail(cmd);
    }});
    return {readable,writable,opened:Promise.resolve(),closed:Promise.resolve(),async close(){try{ctrl.close()}catch{}}};
  }
  return {connect,commands,id};
}
test("Sent reconciliation verifies exact ID, appends once, surfaces duplicates and unknown",async()=>{
  for(const [opts,allowAppend,state,expected] of [[{},true,"verified",1],[{copies:1},true,"verified",0],[{copies:2},true,"conflict",0],[{lost:true},true,"unknown",1],[{},false,"unknown",0]]){
    const f=sentFixture(opts),reconcile=makeSentReconciler(f.connect,"box.example.com");let armed=0;
    const result=await reconcile(grant,{message_id:f.id},composeMime(grant,normalized,key,0).payload,{allowAppend,beforeAppend:async()=>armed++});
    assert.equal(result.state,state);assert.equal(armed,expected);assert.equal(f.commands.filter(s=>/^[A-Z]\d+ APPEND/.test(s)).length,expected);
  }
});

test("one rejected recipient after an accepted RCPT aborts all delivery before DATA",async()=>{
  const f=smtpFixture("partial");
  const input=normalizeCompose({to:["one@example.com","two@example.com"],subject:"test",text:"test"});
  const result=await submitSmtp(f.connect,{host:"box.example.com",...grant},composeMime(grant,input,key,0).payload,async()=>assert.fail("DATA fence must not run"));
  assert.equal(result.state,"failed_safe");
  assert.equal(f.commands.filter(x=>x.startsWith("RCPT")).length,2);
  assert.ok(!f.commands.includes("DATA\r\n"));assert.ok(f.closed);
});

test("expired v2 delivery keys cannot replay after terminal compaction; legacy and unknown stay",async t=>{
 const {ledger,sqlite,tick,now}=await fixture(t);
 const v2=ch=>"v2:"+String(now()).padStart(13,"0")+":"+ch.repeat(32);
 const old=v2("b"),uncertain=v2("c"),legacy="d".repeat(32);
 const first=await ledger.enqueue(grant,old,normalized,0);await ledger.cancel(grant,first.id);
 const second=await ledger.enqueue(grant,uncertain,normalized,0);
 const claim=await ledger.claimSend(grant,second.id);await ledger.armSend(grant,second.id,claim.claim);
 await ledger.finishSend(grant,second.id,claim.claim,{state:"unknown",code:"lost"});
 const third=await ledger.enqueue(grant,legacy,normalized,0);await ledger.cancel(grant,third.id);
 tick(2*86400000+1);
 await ledger.enqueue(grant,v2("e"),normalized,0);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_delivery WHERE idem=?").get(old).n,0);
 await rejected(ledger.enqueue(grant,old,normalized,0),"operation_key_expired");
 assert.equal((await ledger.enqueue(grant,uncertain,normalized,0)).state,"unknown");
 assert.equal((await ledger.enqueue(grant,legacy,normalized,0)).id,third.id);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_delivery").get().n,3);
});
