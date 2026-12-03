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
