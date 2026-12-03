import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {messageRef,messageKey,mergeMessages,deliveryActions,addresses,bytesLabel,api,ApiError,newKey} from "../src/aiwamail/auth/public/client.mjs";
import {workspaceRouter} from "../src/aiwamail/auth/workspace-router.mjs";
const base="http://127.0.0.1:8790";
const publicFile=name=>readFileSync(new URL("../src/aiwamail/auth/public/"+name,import.meta.url));
test("unified inbox keeps distinct mailbox, folder and UIDVALIDITY identities",()=>{
  const first={grantId:"g1",folder:"INBOX",uid:10,uidValidity:1,receivedAt:10,seen:false};
  const second={...first,grantId:"g2",receivedAt:20};
  const third={...first,uidValidity:2};
  const fourth={...first,folder:"Sent"};
  const result=mergeMessages([first,second,third,fourth],[{...first,seen:true}]);
  assert.equal(result.length,4);assert.equal(result[0].grantId,"g2");
  assert.equal(result.find(x=>messageKey(x)===messageKey(first)).seen,true);
  assert.deepEqual(messageRef(first),{grantId:"g1",folder:"INBOX",uid:10,uidValidity:1});
});
test("uncertain delivery never exposes resend; independent Sent recovery",()=>{
  for(const state of ["unknown","data_pending","submitting","accepted","rejected","failed_safe","cancelled"]){
    assert.equal(deliveryActions({state,notBefore:0,sentState:"none"},100).send,false);
  }
  assert.equal(deliveryActions({state:"queued",notBefore:101},100).send,false);
  assert.equal(deliveryActions({state:"queued",notBefore:100},100).send,true);
  assert.equal(deliveryActions({state:"accepted",sentState:"unknown",payloadAvailable:true}).reconcile,true);
  assert.equal(deliveryActions({state:"accepted",sentState:"unknown",payloadAvailable:false}).reconcile,false);
});
test("client request is same-origin and uncached; errors are structured",async()=>{
  const old=globalThis.fetch;
  try{
    globalThis.fetch=async(path,opts)=>{assert.equal(path,"/api/v2/mail/page");assert.equal(opts.method,"POST");assert.equal(opts.credentials,"same-origin");assert.equal(opts.cache,"no-store");assert.equal(opts.redirect,"error");return Response.json({items:[]});};
    assert.deepEqual(await api("mail/page",{grantId:"a"}),{items:[]});
    globalThis.fetch=async()=>Response.json({error:"uidvalidity_changed"},{status:409});
    await assert.rejects(api("mail/page",{}),e=>e instanceof ApiError&&e.code==="uidvalidity_changed"&&e.status===409);
  }finally{globalThis.fetch=old;}
  assert.match(newKey(),/^[a-f0-9]{32}$/);assert.notEqual(newKey(),newKey());
  assert.deepEqual(addresses("a@b.com; c@d.com,\n"),["a@b.com","c@d.com"]);assert.equal(bytesLabel(1024),"1.0 KB");
});
test("workspace assets guarded by loopback and allowlist; APIs never become shell",async()=>{
  let apiCalls=0,assetCalls=0;
  const router=workspaceRouter(async()=>{apiCalls++;return new Response("api",{status:401});});
  const env={AIWAMAIL_AUTH_LOCAL:"yes",ASSETS:{fetch:async request=>{assetCalls++;assert.equal(new URL(request.url).pathname,"/index.html");assert.equal(request.headers.get("Cookie"),null);return new Response("shell");}}};
  const shell=await router(new Request(base+"/",{headers:{Cookie:"private"}}),env);
  assert.equal(shell.status,200);assert.equal(shell.headers.get("Cache-Control"),"no-store");
  assert.match(shell.headers.get("Content-Security-Policy"),/frame-ancestors 'none'/);
  assert.equal((await router(new Request(base+"/api/v2/auth/session"),env)).status,401);
  assert.equal((await router(new Request(base+"/api/auth/login"),env)).status,404);
  assert.equal((await router(new Request(base+"/.dev.vars"),env)).status,404);
  assert.equal((await router(new Request("https://mails.aiwamediagroup.com/"),env)).status,404);
  assert.equal((await router(new Request(base+"/"),{...env,AIWAMAIL_AUTH_LOCAL:"no"})).status,404);
  assert.equal((await router(new Request(base+"/",{method:"POST"}),env)).status,404);
  assert.equal(apiCalls,1);assert.equal(assetCalls,1);
});
test("PWA assets exist at real declared dimensions and safe worker config",()=>{
  const m=JSON.parse(publicFile("manifest.webmanifest"));
  assert.equal(m.start_url,"/");assert.equal(m.display,"standalone");
  for(const i of m.icons){const p=publicFile(i.src.slice(1));assert.equal(p.subarray(0,8).toString("hex"),"89504e470d0a1a0a");const [w,h]=i.sizes.split("x").map(Number);assert.equal(p.readUInt32BE(16),w);assert.equal(p.readUInt32BE(20),h);}
  assert.ok(m.icons.some(x=>x.purpose==="maskable"));
  const config=JSON.parse(readFileSync(new URL("../src/aiwamail/auth/wrangler.jsonc",import.meta.url),"utf8"));
  assert.equal(config.assets.run_worker_first,true);assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);assert.equal(config.dev.ip,"127.0.0.1");
});
test("service worker does not intercept API or non-GET requests",async()=>{
  const handlers={};const fake={location:{origin:base},addEventListener:(n,f)=>handlers[n]=f};
  new Function("self",publicFile("sw.js").toString())(fake);
  for(const request of [{method:"GET",url:base+"/api/v2/auth/session",mode:"navigate"},{method:"POST",url:base+"/api/v2/mail/page",mode:"cors"},{method:"GET",url:"https://other.example/offline.html",mode:"navigate"}]){
    handlers.fetch({request,respondWith:()=>assert.fail("private request intercepted")});
  }
});
