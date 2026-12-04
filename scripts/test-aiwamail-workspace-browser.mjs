// Browser smoke test uses synthetic API fixtures only, no MIAB, D1 or deployment.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "@playwright/test";
const root=new URL("../src/aiwamail/auth/public/",import.meta.url);
const types={html:"text/html; charset=utf-8",mjs:"text/javascript; charset=utf-8",js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",svg:"image/svg+xml",png:"image/png",webp:"image/webp",webmanifest:"application/manifest+json"};
const assets=new Set(["index.html","workspace.css","workspace.mjs","client.mjs","ux.mjs","ux-logic.mjs","safe-html.mjs","arabic.mjs","icon.svg","aiwa-icon.png","aiwa-logo.webp","icon-192.png","icon-512.png","icon-maskable.png","manifest.webmanifest","sw.js","offline.html"]);
const server=createServer(async(req,res)=>{
  const name=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
  if(!assets.has(name)){res.writeHead(404);res.end();return;}
  try{const content=await readFile(new URL(name,root));res.writeHead(200,{"Content-Type":types[name.split(".").at(-1)],"Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; frame-src 'self'"});res.end(content);}
  catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
const base="http://127.0.0.1:"+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"allow"});
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const grant="a".repeat(32),id="b".repeat(32);
  const session={features:{deliveryWrite:true,ai:false,dav:false,booking:false},primaryEmail:"synthetic@example.com",mfaEnabled:false,mailboxes:[{id:grant,email:"synthetic@example.com",primary:true}]};
  const mail={grantId:grant,folder:"INBOX",uid:1,uidValidity:1,receivedAt:Date.now(),seen:false,starred:false,headers:{from:"Example Sender",subject:"Synthetic message"}};
  const queued=[];let logged=false,sends=0;
  await page.route("**/api/v2/**",async route=>{
    const p=new URL(route.request().url()).pathname;
    const body=route.request().postData()?route.request().postDataJSON():{};
    const respond=(value,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(value),headers:{"Cache-Control":"no-store"}});
    if(p.endsWith("/auth/login")){logged=true;return respond({sessionId:"test"});}
    if(p.endsWith("/auth/logout")){logged=false;return respond({ok:true});}
    if(!logged)return respond({error:"unauthenticated"},401);
    if(p.endsWith("/auth/session"))return respond(session);
    if(p.endsWith("/mail/unified"))return respond({items:[mail],mailboxes:[{grantId:grant,nextCursor:null}],omittedGrantIds:[]});
    if(p.endsWith("/mail/message"))return respond({...mail,subject:"Synthetic message",from:{name:"Example Sender",address:"sender@example.com"},to:[{address:session.primaryEmail}],text:"<script>window.bad=true</script> Private synthetic text",html:'<p>Safe formatted text</p><img src="https://tracker.invalid/pixel"><script>window.bad=true</script>',attachments:[]});
    if(p.endsWith("/delivery/queue")){queued.push(body);return respond({id,state:"queued",sentState:"none"});}
    if(p.endsWith("/delivery/send")){sends++;return respond({id,state:"unknown",sentState:"none"});}
    if(p.endsWith("/delivery/list"))return respond({items:[{id,state:"unknown",sentState:"none",messageId:"<test@example.com>",createdAt:Date.now(),notBefore:0,payloadAvailable:true}]});
    return respond({error:"not_found"},404);
  });
  await page.goto(base);
  await page.getByLabel("Email address",{exact:true}).fill(session.primaryEmail);
  await page.getByLabel("Password",{exact:true}).fill("synthetic");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await page.getByRole("button",{name:/Synthetic message/}).click();
  assert.equal(await page.getByRole("button",{name:"Calendar",exact:true}).count(),0);
  assert.equal(await page.getByRole("button",{name:"Intelligence",exact:true}).count(),0);
  await page.getByText("Private synthetic text",{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>window.bad),undefined);
  assert.equal(await page.locator(".letter script").count(),0);
  await page.getByRole("button",{name:"Show formatted message",exact:true}).click();
  await page.frameLocator('iframe.mail-html').getByText('Safe formatted text').waitFor();
  assert.equal(await page.frameLocator('iframe.mail-html').locator('img,script,a,form').count(),0);
  assert.equal(await page.locator('iframe.mail-html').getAttribute('sandbox'),'');
  await page.getByRole("button",{name:"Compose",exact:true}).first().click();
  await page.getByLabel("To",{exact:true}).fill(session.primaryEmail);
  await page.getByLabel("Subject",{exact:true}).fill("Synthetic send");
  await page.getByLabel("Message",{exact:true}).fill("Test body");
  await page.getByRole("dialog").getByRole("button",{name:"Send",exact:true}).click();
  await page.getByText("Delivery uncertain.",{exact:false}).waitFor();
  assert.equal(sends,1);assert.equal(queued.length,1);assert.match(queued[0].idempotencyKey,/^v2:\d{13}:[a-f0-9]{32}$/);
  await page.getByRole("dialog").getByRole("button",{name:"Outbox",exact:true}).click();
  await page.getByText("<test@example.com>",{exact:true}).waitFor();
  assert.equal(await page.getByRole("dialog").getByRole("button",{name:"Send",exact:true}).count(),0);
  await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.locator(".mobile-nav").getByRole("button",{name:"Mail",exact:true}).click();
  assert.equal(await page.locator(".reader").isVisible(),false);
  await page.getByRole("button",{name:/Synthetic message/}).click();
  await page.locator(".reader").waitFor({state:"visible"});
  assert.equal(await page.locator(".listpane").isVisible(),false);
  await page.locator(".mobile-nav").getByRole("button",{name:"Account",exact:true}).click();
  await page.getByRole("dialog").getByRole("button",{name:"Sign out",exact:true}).click();
  await page.getByRole("button",{name:"Sign in",exact:true}).waitFor();
  assert.equal(await page.getByText("Private synthetic text",{exact:false}).count(),0);
  await page.getByRole("button",{name:"العربية",exact:true}).click();
  await page.getByRole("button",{name:"تسجيل الدخول",exact:true}).waitFor();
  assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
  await page.getByLabel('رمز تطبيق المصادقة (إن كان مفعّلاً)',{exact:true}).count();
  for(const width of [360,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width);
  }
  await page.getByRole("button",{name:"English",exact:true}).click();
  const cacheKeys=await page.evaluate(async()=>{const entries=[];for(const name of await caches.keys()){const c=await caches.open(name);for(const request of await c.keys())entries.push(new URL(request.url).pathname);}return entries;});
  assert.ok(cacheKeys.every(x=>["/offline.html","/workspace.css","/aiwa-icon.png"].includes(x)));
  assert.deepEqual(errors,[]);
  console.log("Workspace browser smoke passed: sign-in, safe text, uncertain send, responsive panes, sign-out, public-only cache");
  await context.close();
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
