import test from "node:test";
import assert from "node:assert/strict";
import PostalMime from "postal-mime";
import {readBody} from "../src/aiwamail/auth/body.mjs";
import {draftMime,readEditableDraft} from "../src/aiwamail/mail/mime.mjs";
const base="http://127.0.0.1:8790",g={email:"alice@example.com",grantId:"a".repeat(32)};
test("bounded JSON body deadline rejects stalled streams and preserves other validation",async()=>{
 let cancelled=false;
 const stream=new ReadableStream({pull(){return new Promise(()=>{})},cancel(){cancelled=true}});
 const request=new Request(base,{method:"POST",headers:{"Content-Type":"application/json"},body:stream,duplex:"half"});
 await assert.rejects(readBody(request,1024,20),e=>e.code==="body_timeout"&&e.status===408);
 assert.equal(cancelled,true);
 const make=body=>new Request(base,{method:"POST",headers:{"Content-Type":"application/json"},body});
 assert.deepEqual(await readBody(make('{"ok":true}')),{ok:true});
 await assert.rejects(readBody(make('{"oversize":true}'),2),e=>e.code==="body_too_large");
 await assert.rejects(readBody(make('[]')),e=>e.code==="invalid_json");
});
test("simple reply draft retains authoritative parent; complex or foreign-thread drafts refuse lossy edit",async()=>{
 const parent="<parent@example.net>",raw=draftMime(g,{to:["bob@example.com"],subject:"Re: Hello",text:"Reply",parentMessageId:parent},"b".repeat(32),new Date(0));
 const source={grantId:g.grantId,folder:"Drafts",uid:1,uidValidity:1};
 const parser=(bytes,options)=>PostalMime.parse(bytes,options);
 const backend={openDraft:async(grant,ref)=>{assert.equal(grant.email,g.email);assert.deepEqual(ref,source);return new TextEncoder().encode(raw)}};
 assert.equal((await readEditableDraft(g,source,backend,parser)).parent,parent);
 const withChain=raw.replace("References: "+parent,"References: <earlier@example.net> "+parent);
 await assert.rejects(readEditableDraft(g,source,{openDraft:async()=>new TextEncoder().encode(withChain)},parser),e=>e.code==="draft_thread_unsupported");
 await assert.rejects(readEditableDraft(g,source,{openDraft:async()=>new TextEncoder().encode(raw.replace("From: alice@example.com","From: other@example.com"))},parser),e=>e.code==="draft_thread_unsupported");
});

test("offline pilot plan fails closed on missing evidence, wrong revision, unmeasured capacity and excess pilot scope",async()=>{
 const {evaluatePilotPlan}=await import("../src/aiwamail/operations/pilot-plan.mjs");
 const {GATES}=await import("../src/aiwamail/operations/launch.mjs");
 const sha="a".repeat(40),now=1800000000000;
 const launch={version:1,sha,mailboxes:["pilot@example.com"],additionalMonthlyCost:0,expiresAt:now+86400000,evidence:Object.fromEntries(GATES.map(name=>[name,{status:"passed",sha,checkedAt:now,reference:"synthetic fixture"}]))};
 const capacity={sha,checkedAt:now,sample:{users:100,domains:15,requestsPerUserDay:10,cpuP99Ms:1,subrequestsP99:2,subrequestsMax:3,d1ReadRowsPerRequest:10,d1WriteRowsPerRequest:1,miabConnectionsPeak:2,groqRequestsDay:10,groqTokensDay:100},budget:{requestsDay:100000,cpuMs:10,subrequests:50,d1ReadRowsDay:5000000,d1WriteRowsDay:100000,miabConnections:20,groqRequestsDay:1000,groqTokensDay:200000}};
 const plan={launch,capacity,hostname:"mails.aiwamediagroup.com",miabHost:"box.example-fixture.net",d1DatabaseId:"12345678-1234-1234-1234-123456789abc",miabBackupReference:"fixture",d1RestoreReference:"fixture",rollbackReference:"fixture",incidentOwnerReference:"fixture",approvedRecipientPolicyReference:"fixture",publicBookings:false,passwordBridge:false,additionalMonthlyCost:0};
 assert.equal(evaluatePilotPlan(plan,{sha,now}).ready,true);
 assert.equal(evaluatePilotPlan(plan,{sha,now}).productionActivation,false);
 for(const changed of [{launch:{...launch,mailboxes:Array.from({length:6},(_,i)=>"pilot"+i+"@example.com")}},{launch:{...launch,mailboxes:["p@example.com","p@example.net"]}},{capacity:{...capacity,sha:"b".repeat(40)}},{capacity:{...capacity,sample:{...capacity.sample,subrequestsMax:49}}},{publicBookings:true},{passwordBridge:true},{miabHost:"mails.aiwamediagroup.com"},{d1DatabaseId:"00000000-0000-4000-8000-000000000001"}]){
  assert.equal(evaluatePilotPlan({...plan,...changed},{sha,now}).ready,false);
 }
 assert.equal(evaluatePilotPlan({}, {sha,now}).ready,false);
});
