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
  const mk=(uid,from,subject,seen,starred)=>({grantId:grant,folder:"INBOX",uid,uidValidity:1,receivedAt:Date.now()-uid*3600000,seen,starred,headers:{from,subject}});
  const list=[mk(1,"Maya Rao <maya@example.com>","Your verification code",false,false),mk(2,"أحمد الحارثي <ahmed@example.om>","فاتورة شهر ديسمبر",false,true),mk(3,"Imran Ali <imran@example.com>","Project plan review",true,false),mk(4,"Billing <billing@example.com>","Receipt for November",true,false)];const mail=list[0];let trashed=0;
  const queued=[];let logged=false,sends=0;
  await page.route("**/api/v2/**",async route=>{
    const p=new URL(route.request().url()).pathname;
    const body=route.request().postData()?route.request().postDataJSON():{};
    const respond=(value,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(value),headers:{"Cache-Control":"no-store"}});
    if(p.endsWith("/auth/login")){logged=true;return respond({sessionId:"test"});}
    if(p.endsWith("/auth/logout")){logged=false;return respond({ok:true});}
    if(!logged)return respond({error:"unauthenticated"},401);
    if(p.endsWith("/auth/session"))return respond(session);
    if(p.endsWith("/mail/unified"))return respond({items:list,mailboxes:[{grantId:grant,nextCursor:null}],omittedGrantIds:[]});
    if(p.endsWith("/mail/message"))return respond({...mail,subject:"Synthetic message",from:{name:"Example Sender",address:"sender@example.com"},to:[{address:session.primaryEmail}],text:"Hello,\n\nYour verification code is 482913. It expires in 10 minutes.\n\nMaya",html:'<p>Safe formatted text</p><img src="https://tracker.invalid/pixel"><script>window.bad=true</script>',attachments:[]});
    if(p.endsWith("/mail/trash")){trashed++;return respond({ok:true});}
    if(p.endsWith("/account/overview"))return respond({profile:{signature:"Sam Carter\nAiwa Media Group"}});
    if(p.endsWith("/delivery/queue")){queued.push(body);return respond({id,state:"queued",sentState:"none"});}
    if(p.endsWith("/delivery/send")){sends++;return respond({id,state:"unknown",sentState:"none"});}
    if(p.endsWith("/delivery/list"))return respond({items:[{id,state:"unknown",sentState:"none",messageId:"<test@example.com>",createdAt:Date.now(),notBefore:0,payloadAvailable:true}]});
    return respond({error:"not_found"},404);
  });
  const signed=async()=>{for(let i=0;i<50;i++){const v=await page.evaluate(()=>document.querySelector("dialog textarea")?.value??"");if(v.includes("Sam Carter"))return;await page.waitForTimeout(100);}throw Error("no signature "+await page.evaluate(()=>document.querySelector("dialog")?.innerText));};
  const dlg=page.getByRole("dialog"),shot=async n=>{await page.waitForTimeout(450);if(process.env.UX_SHOTS)await page.screenshot({path:process.env.UX_SHOTS+"/"+n+".png"});};
  await context.grantPermissions(["clipboard-read","clipboard-write"],{origin:base});
  await page.goto(base);
  await page.getByLabel("Email address",{exact:true}).fill(session.primaryEmail);
  await page.getByLabel("Password",{exact:true}).fill("synthetic");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await page.locator(".mailrow").first().waitFor();
  assert.equal(await page.locator(".top .brand").count(),0);assert.equal(await page.locator(".top select").isVisible(),true);
  assert.equal(await page.locator(".rail").getByRole("button",{name:"Mailbox account centre"}).isVisible(),true);assert.equal(await page.locator(".side").getByRole("button",{name:"Link mailbox"}).count(),0);
  await shot("layout");
  const f=page.locator("#aw-filter");
  await f.pressSequentially("احمد");assert.equal(await page.locator(".mailrow").count(),1);assert.equal(await f.evaluate(n=>n===document.activeElement),true);
  await f.fill("");await page.getByRole("button",{name:"Unread",exact:true}).click();assert.equal(await page.locator(".mailrow").count(),2);
  await page.getByRole("button",{name:"All",exact:true}).click();
  await page.locator("h1").first().click();await page.keyboard.press("j");
  await page.locator(".code-value").waitFor();assert.equal(await page.locator(".code-value").textContent(),"482913");
  await page.getByRole("button",{name:"Copy 482913",exact:true}).click();await page.getByRole("button",{name:"Copied"}).waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"482913");
  await shot("reader");
  await page.keyboard.press("#");await page.locator(".undo-bar").waitFor();assert.equal(await page.locator(".mailrow").count(),3);await shot("undo-trash");
  await page.locator(".undo-bar button").click();assert.equal(await page.locator(".mailrow").count(),4);await page.waitForTimeout(5400);assert.equal(trashed,0);
  await page.locator(".letter").waitFor();await page.getByRole("button",{name:"Trash",exact:true}).click();await page.waitForTimeout(5600);assert.equal(trashed,1);assert.equal(await page.locator(".mailrow").count(),3);
  await page.keyboard.press("?");await dlg.getByText("Keyboard shortcuts").waitFor();await shot("help");await page.keyboard.press("Escape");assert.equal(await page.locator("dialog[open]").count(),0);
  await page.keyboard.press("c");await signed();
  await page.keyboard.press("Escape");assert.equal(await page.locator("dialog[open]").count(),0,"untouched closes silently");
  await page.keyboard.press("c");await signed();
  // Desktop compose is a full page: every field and action fits without scrolling.
  for(const size of [{width:1440,height:900},{width:1280,height:680},{width:900,height:700}]){
    await page.setViewportSize(size);await shot("compose-"+size.width);
    const fit=await page.evaluate(()=>{const d=document.querySelector("dialog"),c=d.querySelector(".compose"),r=d.getBoundingClientRect();return {w:r.width,h:r.height,scroll:c.scrollHeight-c.clientHeight,send:d.querySelector(".compose-actions").getBoundingClientRect().bottom};});
    assert.equal(fit.w,size.width);assert.equal(fit.h,size.height);assert.ok(fit.scroll<=1,"compose scrolls at "+size.width+"x"+size.height+" by "+fit.scroll);assert.ok(fit.send<=size.height);
  }
  await page.setViewportSize({width:1440,height:900});
  const to=dlg.getByLabel("To",{exact:true});await to.pressSequentially("imr");await page.locator(".suggestion").first().waitFor();await shot("suggest");await to.press("Enter");assert.equal(await to.inputValue(),"imran@example.com, ");
  for(let i=0;i<3;i++){await page.keyboard.press("Escape");await dlg.getByText("Discard this message?",{exact:false}).waitFor();}
  await shot("discard");await dlg.getByRole("button",{name:"Keep editing"}).click();
  await dlg.getByRole("button",{name:"Close",exact:true}).click();await dlg.getByRole("button",{name:"Keep editing"}).click();
  await dlg.getByRole("button",{name:"Outbox",exact:true}).click();await dlg.getByRole("button",{name:"Keep editing"}).click();assert.equal(await to.inputValue(),"imran@example.com, ");
  const msg=dlg.getByLabel("Message",{exact:true});await msg.fill("I attached the plan.\n\n-- \nSam");
  const send=dlg.getByRole("button",{name:"Send",exact:true});
  await send.click();await dlg.getByText("no file is selected",{exact:false}).waitFor();await shot("attach");await dlg.getByRole("button",{name:"Go back"}).click();assert.equal(queued.length,0);
  await send.click();await dlg.getByRole("button",{name:"Send anyway"}).click();await page.locator(".hold").waitFor();await shot("hold");
  await page.locator(".hold button").click();await page.waitForTimeout(7500);assert.equal(queued.length,0);assert.equal(await msg.isEnabled(),true);
  await send.click();await dlg.getByRole("button",{name:"Send anyway"}).click();await page.locator(".hold").waitFor();await page.keyboard.press("Escape");await page.waitForTimeout(300);assert.equal(await page.locator(".hold").count(),0);assert.equal(queued.length,0);
  await msg.fill("Plain body");await send.click();await page.getByText("Delivery uncertain.",{exact:false}).waitFor({timeout:15000});assert.equal(queued.length,1);assert.equal(sends,1);
  await dlg.getByRole("button",{name:"Close",exact:true}).click();assert.equal(await page.locator("dialog[open]").count(),0);
  await page.getByRole("button",{name:"Account",exact:true}).first().click();await dlg.getByRole("button",{name:"Theme"}).click();await dlg.getByRole("button",{name:"Close",exact:true}).click();
  await page.locator(".mailrow").first().click();await page.locator(".code-value").waitFor();await shot("dark");
  await page.setViewportSize({width:390,height:844});await page.locator(".mobile-nav").getByRole("button",{name:"Compose"}).click();await dlg.getByLabel("To",{exact:true}).pressSequentially("ma");await shot("mobile");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);console.log("Workspace UX walkthrough passed: filter, shortcuts, code copy, undo trash, signature, suggestions, draft guard, attachment warning, undo send");
  await context.close();
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
