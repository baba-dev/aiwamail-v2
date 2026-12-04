import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {localOrigin,trustedClientAddress,features,sessionFeatures,pilotMailbox} from "../src/aiwamail/auth/policy.mjs";
import {mailboxHost,configuredHost,bindMailboxCredential,openMailboxCredential} from "../src/aiwamail/auth/miab.mjs";
const local="http://127.0.0.1:8790",stage="https://staging-mails.aiwamediagroup.com",prod="https://mails.aiwamediagroup.com";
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
