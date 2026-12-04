import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {localOrigin,trustedClientAddress,features,sessionFeatures,pilotMailbox} from "../src/aiwamail/auth/policy.mjs";
import {mailboxHost,configuredHost,bindMailboxCredential,openMailboxCredential} from "../src/aiwamail/auth/miab.mjs";
import {deliveryAllowed} from "../src/aiwamail/delivery/admission.mjs";
import {workspaceRouter} from "../src/aiwamail/auth/workspace-router.mjs";
const local="http://127.0.0.1:8790",stage="https://staging-mails.aiwamediagroup.com",prod="https://mail.aiwamediagroup.com";
test("exact existing staging origin is allowed only with reviewed profile",()=>{
 assert.equal(localOrigin(new URL(local),{AIWAMAIL_AUTH_LOCAL:"yes"}),true);
 assert.equal(localOrigin(new URL(stage),{AIWAMAIL_AUTH_LOCAL:"yes"}),false);
 assert.equal(localOrigin(new URL(stage),{AIWAMAIL_RUNTIME:"staging"}),false);
 assert.equal(localOrigin(new URL(stage),{AIWAMAIL_RUNTIME:"staging",AIWAMAIL_APPROVED_ORIGIN:stage}),true);
 assert.equal(localOrigin(new URL("https://evil.example"),{AIWAMAIL_RUNTIME:"staging",AIWAMAIL_APPROVED_ORIGIN:stage}),false);
 assert.equal(localOrigin(new URL(prod),{AIWAMAIL_RUNTIME:"production",AIWAMAIL_APPROVED_ORIGIN:prod}),false);
 assert.equal(localOrigin(new URL(prod),{AIWAMAIL_RUNTIME:"production",AIWAMAIL_APPROVED_ORIGIN:prod,AIWAMAIL_PRODUCTION_APPROVED:"yes"}),true);
 assert.equal(localOrigin(new URL(prod),{AIWAMAIL_RUNTIME:"production",AIWAMAIL_AUTH_LOCAL:"yes",AIWAMAIL_APPROVED_ORIGIN:prod,AIWAMAIL_PRODUCTION_APPROVED:"yes"}),false);
});
test("public auth requires a Cloudflare ingress address, never forwarded client headers",()=>{
 const req=headers=>({headers:new Headers(headers)});
 assert.equal(trustedClientAddress(req({"CF-Connecting-IP":"203.0.113.12"}),{AIWAMAIL_RUNTIME:"staging"}),"203.0.113.12");
 assert.equal(trustedClientAddress(req({"X-Forwarded-For":"203.0.113.12"}),{AIWAMAIL_RUNTIME:"staging"}),null);
 assert.equal(trustedClientAddress(req({"CF-Connecting-IP":"garbage"}),{AIWAMAIL_RUNTIME:"staging"}),null);
 assert.equal(trustedClientAddress(req({}),{AIWAMAIL_AUTH_LOCAL:"yes"}),"local-test");
});
test("office and personal MIAB route by operator-approved exact domain only",()=>{
 const env={MIAB_AUTH_HOST:"aiwamail.com",AIWAMAIL_MIAB_DOMAIN_ROUTES:JSON.stringify({"personal.example.com":"box.personal.example.com"})};
 assert.equal(mailboxHost(env,"bob@office.example.com"),"aiwamail.com");
 assert.equal(mailboxHost(env,"owner@personal.example.com"),"box.personal.example.com");
 assert.throws(()=>mailboxHost({...env,AIWAMAIL_MIAB_DOMAIN_ROUTES:'{"personal.example.com":"127.0.0.1"}'},"owner@personal.example.com"));
 assert.throws(()=>mailboxHost({...env,AIWAMAIL_MIAB_DOMAIN_ROUTES:'{"personal.example.com":"metadata.internal"}'},"owner@personal.example.com"));
 assert.throws(()=>mailboxHost({...env,AIWAMAIL_MIAB_DOMAIN_ROUTES:'["injected"]'},"owner@personal.example.com"));
 assert.equal(configuredHost("aiwamail.com"),"aiwamail.com");
});
test("pilot features require explicit opt-in and mailbox admission",()=>{
 const env={AIWAMAIL_DAV_PILOT:"yes",AIWAMAIL_AI_PILOT:"yes",AIWAMAIL_PILOT_MAILBOXES:"office@example.com,personal@personal.example.com"};
 const info={primaryEmail:"office@example.com",mailboxes:[{email:"office@example.com"},{email:"personal@personal.example.com"}]};
 const flags=sessionFeatures(env,info);
 assert.equal(flags.dav,true);assert.equal(flags.ai,true);
 assert.equal(flags.davWrite,false);assert.equal(flags.booking,false);assert.equal(flags.deliveryWrite,false);
 assert.equal(pilotMailbox(env,"unknown@example.com"),false);
 assert.equal(features({}).dav,false);assert.equal(features({}).ai,false);
});
test("staging Worker config binds only the existing domain and D1",()=>{
 const localCfg=JSON.parse(readFileSync(new URL("../src/aiwamail/auth/wrangler.jsonc",import.meta.url),"utf8"));
 const cfg=JSON.parse(readFileSync(new URL("../src/aiwamail/auth/wrangler.staging.jsonc",import.meta.url),"utf8"));
 assert.equal(localCfg.vars.AIWAMAIL_AUTH_LOCAL,"yes");
 assert.equal(localCfg.d1_databases[0].remote,false);
 assert.equal(cfg.name,"aiwamail-staging-preview");
 assert.equal(cfg.workers_dev,false);assert.equal(cfg.preview_urls,false);
 assert.equal(cfg.vars.AIWAMAIL_RUNTIME,"staging");
 assert.equal(cfg.vars.AIWAMAIL_APPROVED_ORIGIN,stage);
 assert.equal(cfg.vars.MIAB_AUTH_HOST,"aiwamail.com");
 assert.equal(cfg.vars.AIWAMAIL_RELEASE_SHA,undefined,"release hash is injected only by verified deploy, not pinned to an older main");
 assert.equal(cfg.d1_databases.length,1);assert.equal(cfg.d1_databases[0].binding,"DB");
 assert.equal(cfg.d1_databases[0].database_name,"aiwamail-workspace");
 assert.equal(cfg.d1_databases[0].remote,true);
 assert.deepEqual(cfg.ratelimits,localCfg.ratelimits);
 assert.deepEqual(cfg.assets,localCfg.assets);
 for(const secret of ["AIWAMAIL_AUTH_KEY","AIWAMAIL_PILOT_MAILBOXES","GROQ_API_KEY","MIAB_TEST_PASSWORD"])assert.equal(cfg.vars[secret],undefined);
});

test("session-bound mailbox credentials cannot be replayed on another MIAB host",()=>{
 const encryptedValue=bindMailboxCredential("aiwamail.com","disposable password");
 assert.equal(openMailboxCredential(encryptedValue,"aiwamail.com"),"disposable password");
 assert.throws(()=>openMailboxCredential(encryptedValue,"personal.example.com"),/mailbox_reauth_required/);
 assert.throws(()=>openMailboxCredential("disposable password","aiwamail.com"),/mailbox_reauth_required/);
 assert.throws(()=>openMailboxCredential('{"version":1,"host":"aiwamail.com","password":42}',"aiwamail.com"),/mailbox_reauth_required/);
});

test("production is exact-host approved and never permits arbitrary mailbox domains",()=>{
 const env={AIWAMAIL_RUNTIME:"production",AIWAMAIL_PRODUCTION_APPROVED:"yes",AIWAMAIL_APPROVED_ORIGIN:prod,
  AIWAMAIL_ALLOWED_MAILBOX_DOMAINS:"aiwamail.com,aiwamediagroup.com",AIWAMAIL_DELIVERY_MODE:"production",
  AIWAMAIL_DAV_PILOT:"yes",AIWAMAIL_DAV_WRITE_PILOT:"yes",AIWAMAIL_BOOKING_PILOT:"yes",AIWAMAIL_AI_PILOT:"yes"};
 assert.equal(pilotMailbox(env,"test@aiwamail.com"),true);
 assert.equal(pilotMailbox(env,"sales@aiwamediagroup.com"),true);
 assert.equal(pilotMailbox(env,"attacker@evil.example"),false);
 assert.equal(pilotMailbox({...env,AIWAMAIL_PRODUCTION_APPROVED:"no"},"test@aiwamail.com"),false);
 assert.equal(pilotMailbox({...env,AIWAMAIL_APPROVED_ORIGIN:"https://evil.example"},"test@aiwamail.com"),false);
 assert.equal(pilotMailbox({...env,AIWAMAIL_ALLOWED_MAILBOX_DOMAINS:"*"},"test@aiwamail.com"),false);
 assert.equal(pilotMailbox({...env,AIWAMAIL_ALLOWED_MAILBOX_DOMAINS:"aiwamail.com,aiwamail.com"},"test@aiwamail.com"),false);
 const info={primaryEmail:"test@aiwamail.com",mailboxes:[{email:"test@aiwamail.com"}]};
 const flags=sessionFeatures(env,info);
 for(const k of ["core","deliveryWrite","dav","davWrite","booking","bookingConfirm","ai"])assert.equal(flags[k],true,k);
 for(const k of ["drive","teams","admin","signup","password","mcp"])assert.equal(flags[k],false,k+" is not implemented or unconfigured");
 assert.equal(localOrigin(new URL(prod),env),true);
 assert.equal(localOrigin(new URL("https://mails.aiwamediagroup.com"),env),false);
 assert.equal(localOrigin(new URL(stage),env),false);
});
test("production sender may use standard SMTP addresses within existing budgets",()=>{
 const env={AIWAMAIL_RUNTIME:"production",AIWAMAIL_PRODUCTION_APPROVED:"yes",AIWAMAIL_APPROVED_ORIGIN:prod,
  AIWAMAIL_ALLOWED_MAILBOX_DOMAINS:"aiwamail.com",AIWAMAIL_DELIVERY_MODE:"production"};
 const grant={email:"test@aiwamail.com"};
 assert.equal(deliveryAllowed(env,grant,{recipients:["alice@example.com","bob@example.org"]}),true);
 assert.equal(deliveryAllowed(env,grant,{recipients:[]}),false);
 assert.equal(deliveryAllowed(env,grant,{recipients:["bad addr"]}),false);
 assert.equal(deliveryAllowed({...env,AIWAMAIL_DELIVERY_MODE:"pilot"},grant,{recipients:["alice@example.com"]}),false);
 assert.equal(deliveryAllowed(env,{email:"attacker@elsewhere.example"},{recipients:["alice@example.com"]}),false);
});
test("old staging host redirects only safe reads, never POSTs or API data",async()=>{
 const env={AIWAMAIL_RUNTIME:"production"};
 const handler=workspaceRouter(async()=>new Response("api"));
 const get=await handler(new Request(stage+"/"),env);
 assert.equal(get.status,308);
 assert.equal(get.headers.get("location"),prod+"/");
 const post=await handler(new Request(stage+"/api/v2/auth/login",{method:"POST"}),env);
 assert.equal(post.status,404);
});
test("production Wrangler profile reuses existing Worker and D1, without secrets",()=>{
 const stageCfg=JSON.parse(readFileSync(new URL("../src/aiwamail/auth/wrangler.staging.jsonc",import.meta.url),"utf8"));
 const prodCfg=JSON.parse(readFileSync(new URL("../src/aiwamail/auth/wrangler.production.jsonc",import.meta.url),"utf8"));
 assert.equal(prodCfg.name,stageCfg.name);
 assert.equal(prodCfg.d1_databases[0].database_id,stageCfg.d1_databases[0].database_id);
 assert.equal(prodCfg.vars.AIWAMAIL_APPROVED_ORIGIN,prod);
 assert.equal(prodCfg.vars.AIWAMAIL_RUNTIME,"production");
 assert.equal(prodCfg.vars.AIWAMAIL_PRODUCTION_APPROVED,"yes");
 assert.equal(prodCfg.workers_dev,false);
 assert.equal(prodCfg.preview_urls,false);
 assert.equal(prodCfg.vars.AIWAMAIL_DAV_WRITE_PILOT,"yes");
 assert.equal(prodCfg.vars.AIWAMAIL_DELIVERY_MODE,"production");
 for(const key of ["AIWAMAIL_AUTH_KEY","GROQ_API_KEY","MIAB_PASSWORD_ADAPTER_TOKEN","CF_TOKEN"])assert.equal(prodCfg.vars[key],undefined);
});
