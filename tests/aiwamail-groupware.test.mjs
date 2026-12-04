import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {makeKeys} from "../src/aiwamail/auth/crypto.mjs";
import {davPath,multistatus,davClient,timeRange} from "../src/aiwamail/groupware/dav.mjs";
import {eventData,contactData,readEvent,readContact} from "../src/aiwamail/groupware/objects.mjs";
import {bookingStore,proposedSlots,available,confirmBooking} from "../src/aiwamail/groupware/bookings.mjs";
import {groupwareService} from "../src/aiwamail/groupware/service.mjs";
const root="/cloud/remote.php/dav/",origin="https://box.example.com",collection=root+"calendars/test/personal/",uid="a".repeat(32)+"@aiwamail";
const t0=Date.UTC(2026,11,3,8),slot={start:t0+3600000,end:t0+5400000};
const g={accountId:"a",sessionId:"s",grantId:"a".repeat(32),email:"test@example.com",password:"synthetic"};
const denied=(p,code)=>assert.rejects(p,e=>e.code===code);
test("DAV read failures distinguish unavailable upstream components without exposing response bodies",async()=>{
 const cases=[[404,"dav_endpoint_not_found"],[405,"dav_method_rejected"],[408,"dav_timeout"],[429,"dav_rate_limited"],[500,"dav_server_error"],[502,"dav_server_error"],[503,"dav_server_error"],[504,"dav_timeout"],[410,"dav_unavailable"],[401,"dav_access_unavailable"]];
 for(const [status,code] of cases){
  const dav=davClient({host:"box.example.com",fetcher:async()=>new Response("Internal diagnostic must not leak",{status})});
  await denied(dav.discover(g,"calendar"),code);
 }
 const failed=davClient({host:"box.example.com",fetcher:async()=>{throw Error("private upstream transport message");}});
 await denied(failed.discover(g,"contacts"),"dav_transport_error");
 const aborted=davClient({host:"box.example.com",fetcher:async()=>{const e=Error("aborted");e.name="AbortError";throw e;}});
 await denied(aborted.discover(g,"calendar"),"dav_timeout");
});
test("DAV href validation, bounds and same-origin descendant scope",()=>{
 assert.equal(davPath(origin,root,origin+collection),collection);
 assert.throws(()=>davPath(origin,root,"https://evil.example"+collection));
 assert.throws(()=>davPath(origin,root,root+"%2e%2e/admin"));
 assert.throws(()=>davPath(origin,root,root+"%2fadmin"));
 assert.throws(()=>davPath(origin,root,root+"other",collection));
 assert.throws(()=>davPath(origin,root,collection+"?x=1"));
 assert.deepEqual(timeRange(slot.start,slot.end),slot);
 assert.throws(()=>timeRange(slot.end,slot.start));
});
test("namespace-aware XML, no entities/DOCTYPE and partial status rejection",()=>{
 const xml='<x:multistatus xmlns:x="DAV:"><x:response><x:href>'+collection+'</x:href><x:propstat><x:prop><x:displayname>Work &amp; life</x:displayname></x:prop><x:status>HTTP/1.1 200 OK</x:status></x:propstat></x:response></x:multistatus>';
 const r=multistatus(xml);assert.equal(r[0].href,collection);assert.equal(r[0].props.get("DAV:|displayname").text,"Work & life");
 assert.throws(()=>multistatus('<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><x/>'));
 assert.throws(()=>multistatus('<d:multistatus xmlns:d="DAV:"><d:response><d:href>/x</d:href><d:status>HTTP/1.1 507 Insufficient Storage</d:status></d:response></d:multistatus>'));
});
test("event and contact codecs escape injection, preserve UTF-8 and reject complex edits",()=>{
 const ev={...slot,summary:"Meeting\nATTENDEE:evil@example.com",description:"مرحبا, team; next",location:"Room A"};
 const raw=eventData(ev,uid,t0),record={id:collection+"x.ics",etag:'"v1"',data:raw},parsed=readEvent(record);
 assert.equal(parsed.summary,ev.summary);assert.equal(parsed.description,ev.description);assert.equal(parsed.editable,true);assert.ok(!raw.includes("\r\nATTENDEE:evil"));
 assert.equal(readEvent({...record,data:raw.replace("END:VEVENT","RRULE:FREQ=DAILY\r\nEND:VEVENT")}).complex,true);
 assert.equal(readEvent({...record,data:raw.replace("END:VEVENT","X-FOREIGN:keep\r\nEND:VEVENT")}).editable,false);
 const card={name:"أحمد, Test",email:"test@example.com",phone:"+968 1234"};
 const v=readContact({id:"x",etag:'"v1"',data:contactData(card,uid)});
 assert.equal(v.name,card.name);assert.equal(v.editable,true);
 assert.throws(()=>contactData({...card,email:"x\r\nEMAIL:y@example.com"},uid));
});
test("candidate slots reject overlaps, enforce UTC alignment and fail closed on recurrence",()=>{
 const later={start:slot.end,end:slot.end+1800000};
 assert.deepEqual(proposedSlots([later,slot],t0),[slot,later]);
 assert.throws(()=>proposedSlots([slot,{start:slot.start+900000,end:slot.end+900000}],t0));
 assert.throws(()=>proposedSlots([{start:slot.start+1,end:slot.end}],t0));
 const data=eventData({...slot,summary:"Busy"},uid,t0);
 assert.deepEqual(available([{id:"x",etag:'"v"',data}],[slot,later]),[later]);
 assert.throws(()=>available([{id:"x",etag:'"v"',data:data.replace("END:VEVENT","RRULE:FREQ=WEEKLY\r\nEND:VEVENT")}],[later]));
});
function xml(href,props){return '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>'+href+'</d:href><d:propstat><d:prop>'+props+'</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>';}
test("DAV discovery is principal scoped, conditional writes and conflicts",async()=>{
 const principal=root+"principals/users/test/",home=root+"calendars/test/";const calls=[];let authorized=0;
 const dav=davClient({host:"box.example.com",fetcher:async(url,opts)=>{
  const path=new URL(url).pathname;calls.push({path,method:opts.method,headers:opts.headers});
  assert.equal(opts.redirect,"error");assert.equal(opts.headers.Authorization,"Basic "+btoa(g.email+":"+g.password));
  if(path===root)return new Response(xml(root,"<d:current-user-principal><d:href>"+principal+"</d:href></d:current-user-principal>"),{status:207});
  if(path===principal)return new Response(xml(principal,"<c:calendar-home-set><d:href>"+home+"</d:href></c:calendar-home-set>"),{status:207});
  if(path===home)return new Response(xml(collection,"<d:displayname>Work</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype>"),{status:207});
  if(opts.method==="PUT"){assert.equal(authorized,1);assert.equal(opts.headers["If-None-Match"],"*");return new Response(null,{status:412});}
  throw Error("unexpected");
 }});
 await denied(dav.write(g,"calendar",collection,collection+"x.ics",null,"synthetic",async()=>authorized++),"dav_conflict");
 assert.equal(calls.at(-1).method,"PUT");
 await denied(dav.write(g,"calendar",root+"calendars/other/",root+"calendars/other/x.ics",null,"x",async()=>assert.fail()),"not_found");
});
async function fixture(t){
 const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());sqlite.exec("PRAGMA foreign_keys=ON");
 for(const name of ["0001_auth.sql","0005_account_centre.sql","0006_groupware.sql"])sqlite.exec(readFileSync(new URL("../src/aiwamail/auth/migrations/"+name,import.meta.url),"utf8"));
 sqlite.prepare("INSERT INTO aw_accounts(id,primary_email,created_at) VALUES('a',?,0)").run(g.email);
 sqlite.prepare("INSERT INTO aw_sessions(id,account_id,token_hash,epoch,created_at,expires_at) VALUES('s','a','hash',0,0,?)").run(t0+86400000);
 sqlite.prepare("INSERT INTO aw_grants(id,session_id,email,credential,is_primary,created_at) VALUES(?,'s',?,'fake',1,0)").run(g.grantId,g.email);
 const db={prepare(sql){return bind([]);function bind(params){return {bind(...p){return bind(p)},async first(){return sqlite.prepare(sql).get(...params)??null},async all(){return {results:sqlite.prepare(sql).all(...params)}},runSync(){return {meta:{changes:Number(sqlite.prepare(sql).run(...params).changes)}}},async run(){return this.runSync()}}}},async batch(stmts){sqlite.exec("BEGIN");try{const result=stmts.map(s=>s.runSync());sqlite.exec("COMMIT");return result;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
 let now=t0;const store=bookingStore(db,await makeKeys("ab".repeat(32)),()=>now,g.email);
 return {sqlite,store,db,tick:n=>now+=n};
}
const guest=(page,idem="b".repeat(32),s=slot)=>({pageId:page.id,idem,...s,name:"Guest",email:"guest@example.com"});
test("atomic booking admission, receipt hashing, overlapping republished slots and cancellation",async t=>{
 const {store,sqlite}=await fixture(t),page=await store.publish(g,"Book",collection,[slot]);
 const outcomes=await Promise.allSettled([store.request(guest(page)),store.request(guest(page,"c".repeat(32)))]);
 assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);
 const winner=outcomes[0].status==="fulfilled"?"b".repeat(32):"c".repeat(32);
 const row=await store.request(guest(page,winner));assert.equal(row.state,"pending");
 assert.notEqual(sqlite.prepare("SELECT idem FROM aw_booking_requests").get().idem,winner);
 assert.ok(!sqlite.prepare("SELECT guest_envelope FROM aw_booking_requests").get().guest_envelope.includes("guest@example.com"));
 await denied(store.request({...guest(page,winner),name:"Changed"}),"idempotency_conflict");
 const overlapping={start:slot.start+900000,end:slot.end+900000};
 await store.publish(g,"Book",collection,[overlapping]);
 assert.deepEqual((await store.publicPage(page.id)).slots,[]);
 await denied(store.request(guest(page,"d".repeat(32),overlapping)),"booking_slot_unavailable");
 assert.equal((await store.guestStatus({pageId:page.id,idem:winner},true)).state,"cancelled");
 assert.equal((await store.publicPage(page.id)).slots.length,1);
 await denied(store.guestStatus({pageId:page.id,idem:"e".repeat(32)}),"not_found");
});
test("uncertain confirmation retains hold; reconciliation only verifies exact event",async t=>{
 const {store,tick}=await fixture(t),page=await store.publish(g,"Book",collection,[slot]),row=await store.request(guest(page));
 let writes=0,records=[];
 const dav={report:async()=>records,write:async(g,k,c,id,etag,data,authorize)=>{writes++;await authorize();records=[{id,etag:'"v1"',data}];throw Error("lost acknowledgement");}};
 const result=await confirmBooking(g,row.id,store,dav,async()=>{});assert.equal(result.state,"unknown");
 await denied(confirmBooking(g,row.id,store,dav,async()=>{}),"booking_state_changed");
 assert.equal(writes,1);assert.deepEqual((await store.publicPage(page.id)).slots,[]);
 const verified=await store.reconcile(g,row.id,dav,async()=>{});assert.equal(verified.state,"confirmed");
 assert.equal((await store.guestStatus({pageId:page.id,idem:"b".repeat(32)},true)).state,"confirmed");
 tick(16*60000);await denied(store.publicPage(page.id),"not_found");
});
test("guest admission disabled for quarantined mailbox; foreign grants cannot reach DAV",async t=>{
 const {store,sqlite}=await fixture(t),page=await store.publish(g,"Book",collection,[slot]);
 sqlite.prepare("INSERT INTO aw_mailbox_security(email,generation,change_claim,changed_at) VALUES(?,1,'locked',?)").run(g.email,t0);
 await denied(store.publicPage(page.id),"not_found");
 await denied(store.request(guest(page)),"booking_slot_unavailable");
 let calls=0;const auth={intelligenceContext:async()=>({primaryEmail:g.email}),withMailbox:async()=>{const e=Error("not_found");e.code="not_found";throw e;}};
 const service=groupwareService({auth,dav:{discover:async()=>calls++},env:{AIWAMAIL_DAV_TEST:"yes",AIWAMAIL_DAV_TEST_EMAIL:g.email}});
 await denied(service.dispatch("/groupware/collections","token",{grantId:g.grantId,kind:"calendar"}),"not_found");assert.equal(calls,0);
});

test("changing pilot mailbox blocks old published pages and new requests, not receipt recovery",async t=>{
 const {store,db}=await fixture(t),page=await store.publish(g,"Book",collection,[slot]),row=await store.request(guest(page));
 const other=bookingStore(db,await makeKeys("ab".repeat(32)),()=>t0,"other@example.net");
 await denied(other.publicPage(page.id),"not_found");
 await denied(other.request(guest(page,"c".repeat(32))),"booking_slot_unavailable");
 assert.equal((await other.guestStatus({pageId:page.id,idem:"b".repeat(32)})).id,row.id);
 assert.equal((await other.guestStatus({pageId:page.id,idem:"b".repeat(32)},true)).state,"cancelled");
});
