import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import PostalMime from 'postal-mime';
import {safeMailDocument,mailFrame} from '../src/aiwamail/auth/public/safe-html.mjs';
import {snapshot,encryptSnapshot,decryptSnapshot,restore,DURABLE} from '../scripts/aiwamail-recovery.mjs';
import {rotateEncryption} from '../scripts/aiwamail-rotate-encryption.mjs';
import {makeKeys,seal,unseal,rateKey} from '../src/aiwamail/auth/crypto.mjs';
import {normalizeCompose,composeMime} from '../src/aiwamail/delivery/compose.mjs';
import {searchTerm} from '../src/aiwamail/mail/contract.mjs';
import {eventData,readEvent,contactData,readContact} from '../src/aiwamail/groupware/objects.mjs';
import {GATES,evaluateLaunch} from '../src/aiwamail/operations/launch.mjs';
import {assessCapacity} from '../src/aiwamail/operations/capacity.mjs';
const key='ab'.repeat(32),next='cd'.repeat(32);
function database(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 const dir=new URL('../src/aiwamail/auth/migrations/',import.meta.url);
 for(const name of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL(name,dir),'utf8'));
 db.exec("INSERT INTO aw_accounts(id,primary_email,created_at) VALUES('a','a@example.com',1); INSERT INTO aw_sessions VALUES('s','a','hash',0,1,9999999999999); INSERT INTO aw_grants VALUES('g','s','a@example.com','secret',1,1)");
 return db;
}
test('HTML formatting is rebuilt without resources, attributes, namespace content or active elements',()=>{
 const dom=new JSDOM();const document=dom.window.document;
 const attacks=['<img src="https://evil.test/t" onerror="alert(1)"><p style="background:url(https://evil.test)">Hello <b>عالم</b></p>', '<svg><a xlink:href="javascript:alert(1)">x</a></svg><math><mtext><img src=x></mtext></math>', '<form action=https://evil.test><input name=secret></form><a href="javascript:alert(1)">link text</a>', '<iframe srcdoc="<script>alert(1)</script>"></iframe><meta http-equiv=refresh content="0;url=https://evil.test"><style>@import url(https://evil.test)</style>'];
 for(const attack of attacks){
  const result=new JSDOM(safeMailDocument(attack,document));
  assert.equal(result.window.document.querySelectorAll('body [src],body [href],body [style],body [onerror],body script,body svg,body math,body form,body iframe,body img').length,0);
  assert.match(result.window.document.querySelector('meta[http-equiv]').content,/default-src 'none'/);
  result.window.close();
 }
 const frame=mailFrame('<p>Hello</p>',document,'Message');assert.equal(frame.getAttribute('sandbox'),'');assert.equal(frame.referrerPolicy,'no-referrer');
 assert.throws(()=>safeMailDocument('x'.repeat(100001),document),/html_limit/);dom.window.close();
});
test('bounded business attachments and Unicode MIME survive a real parser roundtrip',async()=>{
 const attachment=Buffer.alloc(256*1024,42);
 const input=normalizeCompose({to:['a@example.com'],bcc:['hidden@example.com'],subject:'فاتورة हिंदी 😀',text:'مرحباً\nHello',attachments:[{name:'فاتورة.pdf',base64:attachment.toString('base64')}]});
 const {payload}=composeMime({email:'a@example.com'},input,'a'.repeat(32),100000);
 assert.doesNotMatch(payload.raw,/Bcc:|hidden@example.com/);assert.equal(payload.recipients.length,2);
 const parsed=await PostalMime.parse(payload.raw);assert.equal(parsed.subject,input.subject);assert.equal(parsed.attachments[0].filename,"فاتورة.pdf");assert.equal(parsed.attachments[0].content.byteLength,attachment.length);
 assert.throws(()=>normalizeCompose({...input,attachments:[{name:'large.pdf',base64:Buffer.alloc(256*1024+1).toString('base64')}]}));
 assert.equal(searchTerm('  فاتورة हिंदी 😀  '),'فاتورة हिंदी 😀');for(const s of ['x\r\nLOGOUT','\u0000','\ud800'])assert.throws(()=>searchTerm(s));
});
test('encrypted restore rejects tampering and disables replay, sessions and publication',()=>{
 const db=database(),target=new DatabaseSync(':memory:');
 try{
  db.exec("INSERT INTO aw_delivery(id,account_id,mailbox,idem,fingerprint,message_id,state,not_before,created_at,updated_at) VALUES('d','a','a@example.com','i','f','<d@example.com>','queued',0,1,1); INSERT INTO aw_booking_pages VALUES('p','a','a@example.com','c','title','r',9999999999999,1); INSERT INTO aw_booking_requests VALUES('b','p',1,2,'i','f','encrypted','confirming','claim',1,1)");
  const data=snapshot(db),encrypted=encryptSnapshot(data,key);assert.ok(!encrypted.includes('a@example.com'));assert.notEqual(encrypted,encryptSnapshot(data,key));
  assert.throws(()=>decryptSnapshot(encrypted,next));const e=JSON.parse(encrypted);e.ciphertext=(e.ciphertext[0]==='A'?'B':'A')+e.ciphertext.slice(1);assert.throws(()=>decryptSnapshot(JSON.stringify(e),key));
  const result=restore(target,decryptSnapshot(encrypted,key));assert.equal(result.automaticReplay,false);
  assert.equal(target.prepare('SELECT COUNT(*) n FROM aw_sessions').get().n,0);assert.equal(target.prepare('SELECT state FROM aw_delivery').get().state,'unknown');
  assert.equal(target.prepare('SELECT state FROM aw_booking_requests').get().state,'unknown');assert.equal(target.prepare('SELECT published_until FROM aw_booking_pages').get().published_until,0);
  assert.equal(target.prepare('SELECT disabled FROM aw_accounts').get().disabled,1);assert.throws(()=>restore(target,data),/empty/);
  assert.deepEqual(Object.keys(data.tables),DURABLE);
 }finally{db.close();target.close();}
});
test('restore rejects incompatible schemas and rolls back malformed rows',()=>{
 const db=database(),target=new DatabaseSync(':memory:');
 try{const data=snapshot(db);data.tables.aw_accounts[0].unexpected='bad';assert.throws(()=>restore(target,data),/columns/);assert.equal(target.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table'").get().n,0);data.migrations=[];assert.throws(()=>restore(target,data),/schema/);}finally{db.close();target.close();}
});
test('encryption rotation preserves replay HMACs, rewraps MFA and revokes credentials atomically',async()=>{
 const db=database(),oldKeys=await makeKeys(key),newKeys=await makeKeys(key,next,key);
 try{
  const secret=await seal(oldKeys,['mfa','a'],'MFA');db.prepare('UPDATE aw_accounts SET mfa_secret=?').run(secret);
  assert.equal(await unseal(newKeys,['mfa','a'],secret),'MFA');assert.equal(await rateKey(oldKeys,'idem','value'),await rateKey(newKeys,'idem','value'));
  await assert.rejects(unseal(newKeys,['mfa','other'],secret));
  await rotateEncryption(db,{hashRoot:key,oldEncryptionRoot:key,newEncryptionRoot:next});
  const value=db.prepare('SELECT mfa_secret FROM aw_accounts').get().mfa_secret;assert.equal(await unseal(await makeKeys(key,next),['mfa','a'],value),'MFA');await assert.rejects(unseal(oldKeys,['mfa','a'],value));assert.equal(db.prepare('SELECT COUNT(*) n FROM aw_grants').get().n,0);
 }finally{db.close();}
});
test('Arabic calendar and contacts fold UTF-8 lines and preserve text roundtrip',()=>{
 const uid='a'.repeat(32)+'@aiwamail';const summary='موعد العمل '.repeat(8);
 const raw=eventData({summary,description:'سطر\nثانٍ; نص, آخر',start:1800000000000,end:1800003600000},uid,1800000000000);
 for(const line of raw.split('\r\n'))assert.ok(Buffer.byteLength(line)<=75);
 assert.equal(readEvent({data:raw,id:'i',etag:'e'}).summary,summary);
 const card=contactData({name:'سمير कुमार',email:'sameer@example.com',phone:'+968 12345678'},uid);assert.equal(readContact({data:card,id:'i',etag:'e'}).name,'سمير कुमार');
});
test('launch evidence is revision-bound, expires and requires every real gate',()=>{
 const sha='a'.repeat(40),now=1000000000;
 const record={version:1,sha,mailboxes:['a@example.com'],additionalMonthlyCost:0,expiresAt:now+10000,evidence:Object.fromEntries(GATES.map(g=>[g,{status:'passed',sha,checkedAt:now,reference:'private-evidence/'+g}]))};
 assert.equal(evaluateLaunch(record,{sha,now}).ready,true);
 for(const gate of GATES){const bad=structuredClone(record);bad.evidence[gate].status='pending';assert.equal(evaluateLaunch(bad,{sha,now}).ready,false);}
 assert.equal(evaluateLaunch(record,{sha:'b'.repeat(40),now}).ready,false);assert.equal(evaluateLaunch(record,{sha,now:now+10001}).ready,false);
});
test('capacity requires representative measurements and twenty percent headroom',()=>{
 assert.equal(assessCapacity({},{}).ready,false);
 const sample={users:100,domains:15,requestsPerUserDay:100,cpuP99Ms:2,subrequestsP99:2,subrequestsMax:3,d1ReadRowsPerRequest:2,d1WriteRowsPerRequest:1,miabConnectionsPeak:10,groqRequestsDay:100,groqTokensDay:10000};
 const budget={requestsDay:100000,cpuMs:10,subrequests:50,d1ReadRowsDay:5000000,d1WriteRowsDay:100000,miabConnections:100,groqRequestsDay:300,groqTokensDay:150000};
 assert.equal(assessCapacity(sample,budget).ready,true);assert.equal(assessCapacity({...sample,cpuP99Ms:9},budget).ready,false);
});

test('draft APPEND fence survives duplicate requests, uncertain writes and changed content',async()=>{
 const {draftOperations}=await import('../src/aiwamail/mail/drafts.mjs');const sqlite=database();
 const db={prepare(sql){return {bind(...p){return {async first(){return sqlite.prepare(sql).get(...p)??null;},async run(){return {meta:{changes:sqlite.prepare(sql).run(...p).changes}};}};}};}};
 try{
  const store=draftOperations(db,await makeKeys(key),()=>100),g={accountId:'a',sessionId:'s',grantId:'g',email:'a@example.com'},input={subject:'Draft',text:'Hello'},idem='a'.repeat(32);let appends=0;
  const append=async()=>{appends++;return {folder:'Drafts'};};
  const results=await Promise.all(Array.from({length:10},()=>store.save(g,idem,input,append)));
  assert.equal(appends,1);assert.equal(new Set(results.map(x=>x.draftOperationId)).size,1);
  assert.equal((await store.save(g,idem,input,append)).state,'saved');
  await assert.rejects(store.save(g,idem,{...input,text:'Changed'},append),e=>e.code==='idempotency_conflict');
  const lost='b'.repeat(32);assert.equal((await store.save(g,lost,input,async()=>{appends++;throw Error('lost_ack');})).state,'unknown');
  assert.equal((await store.save(g,lost,input,append)).state,'unknown');assert.equal(appends,2);
  sqlite.exec('DELETE FROM aw_sessions');await assert.rejects(store.save(g,'c'.repeat(32),input,append));assert.equal(appends,2);
 }finally{sqlite.close();}
});

test('SMTP pilot admission is explicit and recipient budgets saturate',async()=>{
 const {deliveryAllowed,smtpBudget}=await import('../src/aiwamail/delivery/admission.mjs');const sqlite=database();
 const g={email:'a@example.com'},env={AIWAMAIL_DELIVERY_MODE:'pilot',AIWAMAIL_PILOT_MAILBOXES:g.email,AIWAMAIL_DELIVERY_RECIPIENTS:'b@example.org'};
 assert.equal(deliveryAllowed({},g,{recipients:['b@example.org']}),false);assert.equal(deliveryAllowed(env,g,{recipients:['b@example.org']}),true);
 assert.equal(deliveryAllowed(env,g,{recipients:['b@example.org','intruder@example.org']}),false);assert.equal(deliveryAllowed(env,{email:'x@example.com'},{recipients:['b@example.org']}),false);
 const db={prepare(sql){return {bind(...p){return {sql,p};}};},async batch(statements){return statements.map(({sql,p})=>({results:sqlite.prepare(sql).all(...p)}));}};
 try{const budget=smtpBudget(db,await makeKeys(key),()=>100);await budget(g,25);await assert.rejects(budget(g,1),e=>e.code==='smtp_budget_exceeded');await assert.rejects(budget(g,1),e=>e.code==='smtp_budget_exceeded');}finally{sqlite.close();}
});

test('Unicode IMAP search uses byte-counted synchronizing literal and closes its connection',async()=>{
 const {withImapConnection}=await import('../spikes/miab/protocol.mjs');const term='فاتورة 😀';const writes=[];let controller,closed=false;
 const socket={readable:new ReadableStream({start(c){controller=c;c.enqueue(new TextEncoder().encode('* OK ready\r\n'));}}),writable:new WritableStream({write(bytes){const value=new TextDecoder().decode(bytes);writes.push(value);const tag=value.split(' ')[0];let reply;
 if(value.includes(' LOGIN '))reply=tag+' OK logged in\r\n';else if(value.includes(' SEARCH ')){assert.match(value,new RegExp('\\{'+Buffer.byteLength(term)+'\\}\\r\\n$'));reply='+ continue\r\n';}else{assert.equal(value,term+'\r\n');reply='* SEARCH 3\r\nA2 OK searched\r\n';}controller.enqueue(new TextEncoder().encode(reply));}}),opened:Promise.resolve(),closed:Promise.resolve(),close(){closed=true;controller.close();}};
 const frames=await withImapConnection(()=>socket,{host:'box.example.com',email:'a@example.com',password:'secret'},imap=>imap.searchUtf8(1,10,term));assert.equal(frames[0].line,'* SEARCH 3');assert.equal(writes.length,3);assert.equal(closed,true);
});

test('maximum subrequests, not p99, must fit the free-tier headroom',()=>{
 const sample={users:100,domains:15,requestsPerUserDay:100,cpuP99Ms:2,subrequestsP99:2,subrequestsMax:49,d1ReadRowsPerRequest:2,d1WriteRowsPerRequest:1,miabConnectionsPeak:10,groqRequestsDay:100,groqTokensDay:10000};
 const budget={requestsDay:100000,cpuMs:10,subrequests:50,d1ReadRowsDay:5000000,d1WriteRowsDay:100000,miabConnections:100,groqRequestsDay:300,groqTokensDay:150000};
 assert.ok(assessCapacity(sample,budget).failures.includes('headroom:subrequests'));
 assert.ok(assessCapacity({...sample,subrequestsMax:undefined},budget).failures.includes('missing:subrequestsMax'));
 assert.ok(assessCapacity({...sample,subrequestsMax:1},budget).failures.includes('invalid_subrequest_sample'));
});
test('expired saved v2 drafts compact safely; old keys never append again',async()=>{
 const {draftOperations}=await import('../src/aiwamail/mail/drafts.mjs');
 const sqlite=database();let clock=100000;
 const db={prepare(sql){return {bind(...p){return {async first(){return sqlite.prepare(sql).get(...p)??null},async run(){return {meta:{changes:sqlite.prepare(sql).run(...p).changes}}}}}}}};
 try{
  const store=draftOperations(db,await makeKeys(key),()=>clock),g={accountId:'a',sessionId:'s',grantId:'g',email:'a@example.com'},input={subject:'Test',text:'Hello'};
  const v2=ch=>'v2:'+String(clock).padStart(13,'0')+':'+ch.repeat(32);
  const old=v2('a'),unknown=v2('b');let appends=0;
  const append=async()=>{appends++;return {folder:'Drafts'}};
  await store.save(g,old,input,append);
  await store.save(g,unknown,input,async()=>{throw Error('lost acknowledgement')});
  clock+=2*86400000+1;await store.save(g,v2('c'),input,append);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_draft_operations WHERE idem=?").get(old).n,0);
  await assert.rejects(store.save(g,old,input,append),e=>e.code==='operation_key_expired');
  assert.equal((await store.save(g,unknown,input,append)).state,'unknown');assert.equal(appends,2);
 }finally{sqlite.close();}
});
