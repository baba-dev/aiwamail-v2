// Real local workerd and D1 smoke; no live mailbox or provider traffic.
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {mkdtemp,writeFile,rm,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {createServer} from "node:net";
import {once} from "node:events";
import {setTimeout as sleep} from "node:timers/promises";
import {chromium} from "@playwright/test";
import {networkInterfaces} from "node:os";
import {makeKeys,seal,digest,randomToken} from "../src/aiwamail/auth/crypto.mjs";
import {bindMailboxCredential} from "../src/aiwamail/auth/miab.mjs";
import {ROUTES,features} from "../src/aiwamail/auth/policy.mjs";
const root=fileURLToPath(new URL("../",import.meta.url)),config="src/aiwamail/auth/wrangler.jsonc";
const base="http://127.0.0.1:8790",cli=resolve(root,"node_modules/wrangler/bin/wrangler.js");
assert.equal(process.argv.length,2);
for(const dir of [root,resolve(root,"src/aiwamail/auth")]){
 for(const name of await readdir(dir))assert.ok(!/^(?:\.dev\.vars|\.env)(?:\..+)?$/.test(name)||name.endsWith(".example"),"Use a clean checkout without local environment files");
}
const env=Object.fromEntries(["PATH","HOME","USERPROFILE","SYSTEMROOT","TEMP","TMP","TMPDIR","LANG","LC_ALL"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
Object.assign(env,{CI:"true",WRANGLER_SEND_METRICS:"false",CLOUDFLARE_INCLUDE_PROCESS_ENV:"false"});
function command(args){
 const result=spawnSync(process.execPath,[cli,...args,"--config",config],{cwd:root,env,stdio:"inherit",timeout:90000});
 if(result.error)throw result.error;
 assert.equal(result.status,0,"Local Wrangler command failed");
}
const audit=spawnSync(process.execPath,["scripts/check-aiwamail-workspace.mjs"],{cwd:root,env,stdio:"inherit",timeout:30000});
assert.equal(audit.status,0);
// Fail clearly on a host that cannot enumerate network interfaces; never shim workerd networking.
try{networkInterfaces();}catch(e){throw new Error("Runner cannot enumerate network interfaces; use a supported Linux runner for real workerd smoke",{cause:e});}
const port=createServer();port.listen(8790,"127.0.0.1");await once(port,"listening");await new Promise((ok,fail)=>port.close(e=>e?fail(e):ok()));
const temp=await mkdtemp(resolve(tmpdir(),"aiwamail-j1-"));let child,browser;
try{
 const persist=resolve(temp,"state"),rootKey=randomToken(),keys=await makeKeys(rootKey),now=Date.now();
 const accounts=await Promise.all(["alice","bob"].map(async name=>{
  const account=randomToken(16),session=randomToken(16),grant=randomToken(16),token=randomToken(),email=name+"@example.com",password="synthetic-not-a-real-mailbox";
  return {account,session,grant,token,email,password,credential:await seal(keys,["mail",account,session,grant,email],bindMailboxCredential("box.example.com",password)),hash:await digest(token)};
 }));
 const [alice,bob]=accounts,q=s=>"'"+String(s).replace(/'/g,"''")+"'";
 const sql=accounts.map(a=>[
  "INSERT INTO aw_accounts(id,primary_email,created_at) VALUES("+[q(a.account),q(a.email),now].join(",")+");",
  "INSERT INTO aw_sessions(id,account_id,token_hash,epoch,created_at,expires_at) VALUES("+[q(a.session),q(a.account),q(a.hash),0,now,now+3600000].join(",")+");",
  "INSERT INTO aw_grants(id,session_id,email,credential,is_primary,created_at) VALUES("+[q(a.grant),q(a.session),q(a.email),q(a.credential),1,now].join(",")+");"
 ].join("\n")).join("\n");
 const seed=resolve(temp,"fixture.sql");await writeFile(seed,sql,{mode:0o600});
 command(["d1","migrations","apply","DB","--local","--persist-to",persist]);
 command(["d1","execute","DB","--local","--persist-to",persist,"--file",seed]);
 const args=["dev","--local","--ip","127.0.0.1","--port","8790","--persist-to",persist,"--var","MIAB_AUTH_HOST:box.example.com","AIWAMAIL_AUTH_KEY:"+rootKey,"AIWAMAIL_PILOT_MAILBOXES:"+accounts.map(a=>a.email).join(","),"--config",config];
 child=spawn(process.execPath,[cli,...args],{cwd:root,env,stdio:["ignore","pipe","pipe"],detached:process.platform!=="win32"});
 let output="",spawnError;child.on("error",e=>spawnError=e);
 for(const stream of [child.stdout,child.stderr])stream.on("data",b=>{output=(output+b.toString()).slice(-12000);});
 const deadline=Date.now()+60000;let ready=false;
 while(Date.now()<deadline){
  if(spawnError)throw spawnError;if(child.exitCode!==null)break;
  try{const res=await fetch(base+"/",{signal:AbortSignal.timeout(1000),redirect:"error"});if(res.ok&&res.headers.get("content-security-policy")?.includes("frame-ancestors 'none'")){ready=true;break;}}catch{}
  await sleep(300);
 }
 if(!ready){console.error(output.replaceAll(rootKey,"[synthetic key]"));throw Error("Local Worker did not become ready");}
 const cookie=a=>"__Host-aiwamail-v2="+a.token;
 async function request(path,{method="GET",body,account,headers={},status=200}={}){
  const res=await fetch(base+path,{method,redirect:"error",signal:AbortSignal.timeout(5000),headers:{...(body!==undefined?{"Content-Type":"application/json",Origin:base}:{}),...(account?{Cookie:cookie(account)}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  assert.equal(res.status,status,method+" "+path);
  if(path.startsWith("/api/"))assert.equal(res.headers.get("cache-control"),"no-store");
  return res;
 }
 const api=(path,body,account,status=200,headers={})=>request("/api/v2/"+path,{method:body===undefined?"GET":"POST",body,account,status,headers});
 const html=await request("/");assert.match(await html.text(),/AiwaMail/);
 for(const path of ["/workspace.mjs","/client.mjs","/safe-html.mjs","/arabic.mjs","/workspace.css","/manifest.webmanifest","/sw.js","/icon-192.png","/aiwa-icon.png","/aiwa-logo.webp"])await request(path);
 for(const path of ["/api/auth/login","/api/admin/users","/api/jmap","/.dev.vars","/package.json"])await request(path,{status:404});
 await api("auth/session",undefined,undefined,401);
 const info=await (await api("auth/session",undefined,alice)).json();
 assert.equal(info.primaryEmail,alice.email);assert.deepEqual(info.mailboxes,[{id:alice.grant,email:alice.email,primary:true}]);
 assert.equal(info.features.deliveryWrite,false);assert.equal(info.features.ai,false);assert.equal(info.features.dav,false);
 assert.ok(![alice.password,alice.token,alice.credential,bob.email].some(s=>JSON.stringify(info).includes(s)));
 await api("auth/session",undefined,alice,401,{Cookie:cookie(alice)+"; "+cookie(alice)});
 for(const r of ROUTES.filter(r=>!features({})[r.feature]))await request(r.url,{method:r.method,body:r.method==="POST"?{}:undefined,account:alice,status:404});
 await api("auth/login",{email:"outside@example.net",password:"synthetic"},undefined,401);
 await api("mail/account/overview",{grantId:bob.grant},alice,404);
 const profile={displayName:"Synthetic Alice",signature:"Regards, Alice"};
 await api("mail/account/profile",{grantId:alice.grant,...profile},alice);
 assert.deepEqual((await (await api("mail/account/overview",{grantId:alice.grant},alice)).json()).profile,profile);
 assert.deepEqual((await (await api("mail/account/overview",{grantId:bob.grant},bob)).json()).profile,{displayName:"",signature:""});
 await api("mail/account/profile",{grantId:alice.grant,...profile},alice,403,{Origin:"https://untrusted.example"});
 await api("mail/account/profile",{grantId:alice.grant,...profile},bob,404);
 assert.equal((await (await api("mail/ai/settings",{},alice)).json()).consent,false);
 await api("mail/ai/preferences",{consent:false,autoAnalysis:false,provider:"central"},alice);
 assert.deepEqual((await (await api("mail/delivery/list",{grantId:alice.grant},alice)).json()).items,[]);
 await api("mail/delivery/list",{grantId:bob.grant},alice,404);
 const logout=await api("auth/logout",{},alice);assert.match(logout.headers.get("set-cookie"),/Max-Age=0/);
 await api("auth/session",undefined,alice,401);
 assert.equal((await (await api("auth/session",undefined,bob)).json()).primaryEmail,bob.email);
 // Browser -> actual Worker -> actual D1. Only operations requiring an external MIAB
 // socket are intercepted. All session, profile and logout operations use real HTTP.
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"block"});
 const intercepted=[],blockedExternal=[];
 await context.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==base){blockedExternal.push(url.origin);return route.abort();}
  if(["/api/v2/mail/unified","/api/v2/mail/account/quota"].includes(url.pathname)){
   intercepted.push(url.pathname);
   return route.fulfill({status:503,contentType:"application/json",headers:{"Cache-Control":"no-store"},body:JSON.stringify({error:"mail_server_unavailable"})});
  }
  // No synthetic response for any other endpoint.
  return route.continue();
 });
 const page=await context.newPage(),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base);
 await page.getByRole("button",{name:"Sign in",exact:true}).waitFor();
 await context.addCookies([{name:"__Host-aiwamail-v2",value:bob.token,url:"https://127.0.0.1:8790/",secure:true,httpOnly:true,sameSite:"Strict"}]);
 await page.reload();
 await page.locator(".shell").waitFor();
 assert.equal(await page.evaluate(()=>document.cookie.includes("__Host-aiwamail-v2")),false);
 assert.equal(await page.getByRole("button",{name:"Calendar",exact:true}).count(),0);
 const saved={displayName:"Browser Bob",signature:"Browser integration signature"};
 await page.getByRole("button",{name:"Mailbox account centre",exact:true}).first().click();
 await page.getByLabel("Workspace display label",{exact:true}).fill(saved.displayName);
 await page.getByLabel("Plain-text signature",{exact:true}).fill(saved.signature);
 const profileResponse=page.waitForResponse(res=>new URL(res.url()).pathname==="/api/v2/mail/account/profile"&&res.request().method()==="POST");
 await page.getByRole("button",{name:"Save personalization",exact:true}).click();
 assert.equal((await profileResponse).status(),200);
 assert.deepEqual((await (await api("mail/account/overview",{grantId:bob.grant},bob)).json()).profile,saved);
 await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
 await page.locator("header.top").getByRole("button",{name:"Account",exact:true}).click();
 const logoutResponse=page.waitForResponse(res=>new URL(res.url()).pathname==="/api/v2/auth/logout");
 await page.getByRole("dialog").getByRole("button",{name:"Sign out",exact:true}).click();
 assert.equal((await logoutResponse).status(),200);
 await page.getByRole("button",{name:"Sign in",exact:true}).waitFor();
 assert.equal((await context.cookies(base)).some(c=>c.name==="__Host-aiwamail-v2"),false);
 await api("auth/session",undefined,bob,401);
 assert.ok(intercepted.includes("/api/v2/mail/unified"));
 assert.deepEqual(blockedExternal,[]);assert.deepEqual(errors,[]);
 await context.close();
 console.log("Worker/D1 runtime and browser integration smoke passed");
}finally{
 try{await browser?.close();}catch{/* Still terminate the local Worker. */}
 if(child&&child.exitCode===null&&child.pid){
  const exited=once(child,"exit").catch(()=>{});
  try{process.platform==="win32"?child.kill():process.kill(-child.pid,"SIGTERM");}catch{}
  await Promise.race([exited,sleep(3000)]);
  if(child.exitCode===null){try{process.platform==="win32"?child.kill("SIGKILL"):process.kill(-child.pid,"SIGKILL");}catch{}await Promise.race([exited,sleep(1000)]);}
 }
 await rm(temp,{recursive:true,force:true});
}
