import test from "node:test";
import assert from "node:assert/strict";
import {ROUTES,features,matchRoute,sessionFeatures,pilotMailbox,d1Only,localOrigin} from "../src/aiwamail/auth/policy.mjs";
import {workspaceRouter} from "../src/aiwamail/auth/workspace-router.mjs";
import {makeKeys,seal,unseal,digest,randomToken,rateKey,base32,totpAt,verifyTotp} from "../src/aiwamail/auth/crypto.mjs";
const base="http://127.0.0.1:8790";
const alice="alice@example.com",bob="bob@example.com";
const enabled={MIAB_DELIVERY_TEST_SEND:"yes",MIAB_DELIVERY_TEST_EMAIL:alice,AIWAMAIL_AI_TEST:"yes",AIWAMAIL_AI_TEST_EMAIL:alice,AIWAMAIL_ACCOUNT_TEST:"yes",AIWAMAIL_ACCOUNT_TEST_EMAIL:alice,MIAB_PASSWORD_CHANGE_ENABLED:"yes",AIWAMAIL_DAV_TEST:"yes",AIWAMAIL_DAV_TEST_EMAIL:alice,AIWAMAIL_DAV_WRITE_TEST:"yes",AIWAMAIL_BOOKING_TEST:"yes"};
test("all exact route and method combinations using native URL",()=>{
 assert.equal(ROUTES.length,60);assert.equal(ROUTES.filter(r=>!features({})[r.feature]).length,22);
 for(const r of ROUTES){
  assert.equal(matchRoute(r.method,new URL(base+r.url),enabled),r);
  for(const method of ["GET","POST","PUT","PATCH","DELETE","OPTIONS","HEAD"].filter(m=>m!==r.method))assert.equal(matchRoute(method,new URL(base+r.url),enabled),null);
  for(const suffix of ["/","?x=1"])assert.equal(matchRoute(r.method,new URL(base+r.url+suffix),enabled),null);
  assert.equal(matchRoute(r.method,new URL(base+r.url),{}),features({})[r.feature]?r:null);
 }
});
test("capabilities, pilot allowlist and D1 fail closed",()=>{
 const own=sessionFeatures(enabled,{primaryEmail:alice,mailboxes:[{email:alice}]});
 const other=sessionFeatures(enabled,{primaryEmail:bob,mailboxes:[{email:bob}]});
 for(const key of ["deliveryWrite","ai","accountRequests","password","dav","davWrite","booking","bookingConfirm"]){assert.equal(own[key],true);assert.equal(other[key],false);}
 assert.ok(!JSON.stringify(own).includes(alice));
 assert.equal(pilotMailbox({},alice),false);assert.equal(pilotMailbox({AIWAMAIL_PILOT_MAILBOXES:alice+","+bob},alice),true);
 assert.equal(pilotMailbox({AIWAMAIL_PILOT_MAILBOXES:alice+",bad"},alice),false);
 assert.equal(localOrigin(new URL("https://mails.aiwamediagroup.com"),{AIWAMAIL_AUTH_LOCAL:"yes"}),false);
 const DB={prepare(){},batch(){}};assert.equal(d1Only({DB}),true);
 for(const k of ["DATABASE_URL","HYPERDRIVE","R2","AI","SEND_EMAIL","CF_TOKEN"])assert.equal(d1Only({DB,[k]:"synthetic"}),false);
});
test("native Request/Response: legacy APIs and private assets never dispatch",async()=>{
 let api=0,assets=0;
 const route=workspaceRouter(async()=>{api++;return new Response("api",{status:401});});
 const env={AIWAMAIL_AUTH_LOCAL:"yes",ASSETS:{fetch:async r=>{assets++;assert.equal(new URL(r.url).pathname,"/index.html");assert.equal(r.headers.get("Cookie"),null);return new Response("shell");}}};
 const res=await route(new Request(base+"/",{headers:{Cookie:"synthetic"}}),env);assert.equal(res.status,200);assert.match(res.headers.get("Content-Security-Policy"),/frame-ancestors 'none'/);
 for(const p of ["/api/admin/users","/api/auth/login","/api/jmap","/.dev.vars","/package.json"])assert.equal((await route(new Request(base+p),env)).status,404);
 assert.equal((await route(new Request(base+"/api/v2/auth/session"),env)).status,401);
 assert.equal((await route(new Request("https://mails.aiwamediagroup.com/"),env)).status,404);
 assert.equal(api,1);assert.equal(assets,1);
});
test("native Web Crypto: session credential AAD, unique IV, wrong key and tampering",async()=>{
 const keys=await makeKeys(randomToken()),wrong=await makeKeys(randomToken()),scope=["mail","account","session","grant",alice],secret="synthetic password";
 const ciphertext=await seal(keys,scope,secret);assert.equal(await unseal(keys,scope,ciphertext),secret);
 assert.ok(!ciphertext.includes(secret));assert.notEqual(ciphertext,await seal(keys,scope,secret));
 await assert.rejects(unseal(keys,[...scope.slice(0,-1),bob],ciphertext));await assert.rejects(unseal(wrong,scope,ciphertext));
 await assert.rejects(unseal(keys,scope,ciphertext.slice(0,-1)+(ciphertext.endsWith("0")?"1":"0")));
 const token=randomToken();assert.match(token,/^[a-f0-9]{64}$/);assert.match(await digest(token),/^[a-f0-9]{64}$/);
 assert.notEqual(await rateKey(keys,"test",alice),await rateKey(keys,"test",bob));
 const totp=base32(new TextEncoder().encode("12345678901234567890"));assert.equal(await totpAt(totp,1),"287082");assert.equal(await verifyTotp(totp,"287082",59000),1);assert.equal(await verifyTotp(totp,"287082\n",59000),null);
});
