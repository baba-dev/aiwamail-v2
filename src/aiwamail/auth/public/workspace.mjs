import {arabic} from "./arabic.mjs";
import {mailFrame} from "./safe-html.mjs";
import {api,ApiError,messageRef,messageKey,mergeMessages,newKey,newOperationKey,addresses,deliveryActions,bytesLabel} from "./client.mjs";
import {filterRows,mentionsAttachment,findCode,parseContacts,insertSignature as withSignature,deferred} from "./ux-logic.mjs";
import {undoBar,askInline,recipientSuggest,countdown} from "./ux.mjs";
const app=document.querySelector("#app"),modal=document.querySelector("#modal"),announce=document.querySelector("#announce");
const dictionary={"Sign in":"تسجيل الدخول","Email address":"البريد الإلكتروني","Password":"كلمة المرور","Your mail, in focus.":"بريدك، في مكان واحد.","Compose":"رسالة جديدة","Mail":"البريد","Folders":"المجلدات","Account":"الحساب","Outbox":"البريد الصادر","All inboxes":"كل صناديق الوارد","Search":"بحث","Refresh":"تحديث","Inbox":"الوارد","Load more":"تحميل المزيد","Back":"رجوع","Close":"إغلاق","Reply":"رد","Reply all":"رد للجميع","Forward":"إعادة توجيه","Star":"تمييز","Unstar":"إلغاء التمييز","Mark read":"تحديد كمقروء","Mark unread":"تحديد كغير مقروء","Trash":"المهملات","Move":"نقل","Copy":"نسخ","Download":"تنزيل","Sign out":"تسجيل الخروج","Link mailbox":"ربط صندوق بريد","Theme":"المظهر","Language":"اللغة","Send":"إرسال","Save draft":"حفظ مسودة","Subject":"الموضوع","Message":"الرسالة","From":"من","To":"إلى","Cancel":"إلغاء","Check status":"تحقق من الحالة","Install app":"تثبيت التطبيق","No messages in this window":"لا توجد رسائل في هذه المجموعة","Choose a message":"اختر رسالة","New folder":"مجلد جديد","Rename folder":"إعادة تسمية المجلد","Sessions":"الجلسات","Security":"الأمان"};
const pref=(key,fallback)=>{try{return localStorage.getItem(key)||fallback;}catch{return fallback;}};
const setPref=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
let lang=pref("aw-language","en")==="ar"?"ar":"en",theme=pref("aw-theme",matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")==="dark"?"dark":"light";
Object.assign(dictionary,arabic);
const tr=s=>lang==="ar"?(dictionary[s]??s):s;
function settings(){document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr";document.documentElement.dataset.theme=theme;document.querySelector('meta[name="theme-color"]').content=theme==="dark"?"#101820":"#152a43";}
settings();
const paths={calendar:"M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 18h2",mail:"M3 5h18v14H3z M3 5l9 7 9-7",inbox:"M3 5h18v14H3z M3 14h5l2 3h4l2-3h5",folder:"M3 6h7l2 2h9v12H3z",pen:"M4 20l4-1 12-12-4-4L4 15z M14 5l4 4",user:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21a8 8 0 0 1 16 0",send:"M3 3l19 9-19 9 4-9z M7 12h15",search:"M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6",refresh:"M20 7a9 9 0 1 0 1 10 M20 3v5h-5",star:"M12 3l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",trash:"M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6",back:"M14 5l-7 7 7 7 M7 12h14",close:"M6 6l12 12 M18 6L6 18",download:"M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",sun:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 1v3 M12 20v3 M1 12h3 M20 12h3 M4 4l2 2 M18 18l2 2 M4 20l2-2 M18 6l2-2",lock:"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3",file:"M5 3h10l4 4v14H5z M15 3v5h4",more:"M4 12h1 M11 12h2 M19 12h1",plus:"M12 4v16 M4 12h16"};
function icon(name,size=19){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width",size);svg.setAttribute("height",size);svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");const p=document.createElementNS(svg.namespaceURI,"path");p.setAttribute("d",paths[name]??paths.mail);svg.append(p);return svg;}
function el(tag,cls,...children){const node=document.createElement(tag);if(cls)node.className=cls;for(const child of children.flat(Infinity)){if(child!==null&&child!==undefined)node.append(child instanceof Node?child:document.createTextNode(String(child)));}return node;}
function button(label,fn,{cls="",glyph,disabled=false,title}={}){const b=el("button",cls,glyph?icon(glyph):null,tr(label));b.type="button";b.disabled=disabled;if(title)b.title=title;b.addEventListener("click",fn);return b;}
function field(label,tag="input",attrs={}){const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==="value")n.value=v;else if(typeof v==="boolean")n[k]=v;else n.setAttribute(k,v);}return {node:n,wrap:el("label","",tr(label),n)};}
const logo=()=>{const img=el("img","");img.src="/aiwa-icon.png";img.alt="";img.width=36;img.height=36;return el("div","brand",img,el("span","",tr("AiwaMail"),el("small","",tr("WORKSPACE"))));};
let toastTimer;
function notify(message){announce.textContent=message;announce.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{announce.hidden=true;announce.textContent="";},6000);}
const friendly={invalid_credentials:"Email or password was not accepted.",mfa_required:"Enter your authenticator code or a recovery code.",mfa_invalid:"That verification code could not be accepted.",unauthenticated:"Your session expired. Sign in again.",mailbox_reauth_required:"Mailbox access expired. Reconnect the account.",uidvalidity_changed:"The mailbox changed. Refresh before trying again.",mutation_outcome_unknown:"The server did not confirm the change. Refresh before retrying.",draft_outcome_unknown:"Draft save was not confirmed. Check Drafts before saving again.",mail_limit_exceeded:"This message exceeds the current development limit.",message_too_large:"This message exceeds the current development limit.",rate_limited:"Too many requests. Wait before trying again.",test_delivery_not_authorized:"Sending is disabled or restricted to the configured synthetic self-send mailbox.",idempotency_conflict:"This operation key already belongs to different content. Check Outbox.",service_unavailable:"The workspace service is unavailable. Try again.",mail_server_unavailable:"The mail server could not be reached.",invalid_search:"Use a search term of 1–120 characters without control characters."};
const errorText=e=>e instanceof ApiError?(friendly[e.code]??"Operation failed: "+e.code):"Connection interrupted. Check status before repeating a write.";
const cursors=new Map();
let session=null,epoch=0,seq=0,readerSeq=0,selection="all",folderId="INBOX",folderList=[],rows=[],failures=[],term="",opened=null,detail=null,view="list",loading=false,readerLoading=false,listError="",readerError="",pollDelay=180000,lastSync=0,logoutUnconfirmed=pref("aw-signout-pending","no")==="yes",installEvent=null;
let selectedKey=null;
const UNDO_MS=5000,SEND_HOLD_MS=7000;
const trashQueue=deferred(),hidden=new Set(),signatures=new Map(),contacts=new Map(),undoBars=new Set();
let listFilter="all",filterText="",modalGuard=null,sendHold=null;
function remember(values){for(const c of parseContacts(values,session?.mailboxes.map(m=>m.email)??[]))if(contacts.size<500&&(!contacts.get(c.address)?.name))contacts.set(c.address,c);}
function dropPending(){trashQueue.clear();hidden.clear();for(const bar of undoBars)bar.remove();undoBars.clear();sendHold?.cancel();sendHold=null;modalGuard=null;}
const hasFeature=name=>session?.features?.[name]===true;
const autoSeen=new Set();let aiSettings=null,autoResult=null,autoBusy=false;
function wipe(){dropPending();signatures.clear();contacts.clear();listFilter="all";filterText="";aiSettings=null;autoSeen.clear();autoResult=null;autoBusy=false;delete modal.dataset.busy;epoch++;seq++;readerSeq++;session=null;rows=[];cursors.clear();failures=[];folderList=[];selection="all";folderId="INBOX";term="";opened=null;detail=null;selectedKey=null;loading=false;readerLoading=false;listError="";readerError="";view="list";if(modal.open)modal.close();modal.replaceChildren();announce.hidden=true;announce.textContent="";}
async function request(path,body,options){const ticket=epoch;try{const data=await api(path,body,options);if(ticket!==epoch)throw Error("stale");if(path==="mail/account/profile")signatures.clear();return data;}catch(e){if(ticket===epoch&&session&&e instanceof ApiError){
  if(e.code==="unauthenticated"){wipe();renderLogin(errorText(e));}
  else if(e.code==="mailbox_reauth_required"&&e.status===401){
    try{const next=await api("auth/session");if(ticket===epoch){syncSession(next);render();notify(tr("A mailbox needs to be reconnected."));}}
    catch(error){if(ticket===epoch){wipe();renderLogin(errorText(error));}}
  }
}throw e;}}
const mailbox=id=>session?.mailboxes.find(m=>m.id===id);
const primary=()=>session?.mailboxes.find(m=>m.primary);
const selectedMailbox=()=>selection==="all"?primary():mailbox(selection);
function syncSession(next){session=next;const ids=new Set(next.mailboxes.map(m=>m.id));rows=rows.filter(m=>ids.has(m.grantId));for(const id of cursors.keys())if(!ids.has(id))cursors.delete(id);if(selection!=="all"&&!ids.has(selection)){selection="all";folderId="INBOX";folderList=[];}if(opened&&!ids.has(opened.grantId)){opened=null;detail=null;selectedKey=null;view="list";}}
function renderLogin(message=""){
  app.replaceChildren();app.setAttribute("aria-busy","false");
  const email=field("Email address","input",{type:"email",autocomplete:"username",required:true,placeholder:"you@example.com",dir:"ltr"});
  const password=field("Password","input",{type:"password",autocomplete:"current-password",required:true});
  const otp=field("Authenticator code (if enabled)","input",{autocomplete:"one-time-code",inputmode:"numeric",maxlength:6,dir:"ltr"});
  const recovery=field("Recovery code (instead of authenticator code)","input",{autocomplete:"off",maxlength:32,dir:"ltr"});
  const error=el("p","error",message);error.setAttribute("role","alert");
  const sign=el("button","primary",tr("Sign in"));sign.type="submit";
  const form=el("form","",email.wrap,password.wrap,el("details","",el("summary","",tr("Two-step verification")),otp.wrap,recovery.wrap),error,sign,button("Forgot mailbox password?",recoveryRequestDialog));
  form.addEventListener("submit",async e=>{e.preventDefault();if(logoutUnconfirmed||sign.disabled)return;sign.disabled=true;error.textContent="";const ticket=epoch;try{await api("auth/login",{email:email.node.value,password:password.node.value,...(otp.node.value?{otp:otp.node.value}:{}),...(recovery.node.value?{recoveryCode:recovery.node.value}:{})});password.node.value="";otp.node.value="";recovery.node.value="";const next=await api("auth/session");if(ticket!==epoch)return;syncSession(next);render();await load(true);}catch(e){if(ticket===epoch){error.textContent=errorText(e);if(e instanceof ApiError&&e.code==="already_authenticated"){try{const next=await api("auth/session");if(ticket===epoch){syncSession(next);render();await load(true);}}catch{}}}}finally{password.node.value="";otp.node.value="";recovery.node.value="";sign.disabled=false;}});
  if(logoutUnconfirmed){sign.disabled=true;form.prepend(el("div","notice",tr("Sign-out could not be confirmed. Mail is hidden on this device."),button("Retry sign out",signOut)));}
  const official=el("img","official-wordmark");official.src="/aiwa-logo.webp";official.alt="Aiwa Media Group";official.width=144;official.height=52;
  const art=el("section","login-art",el("div","stack",logo(),official),el("div","",el("div","eyebrow",tr("YOUR BUSINESS. YOUR INBOX.")),el("h1","",tr("Your mail, in focus.")),el("p","",tr("A quieter, more connected workspace for your existing business email.")),el("div","illustration",el("div","bar"),el("div","bar"),el("div","bar"),el("div","inline",icon("lock",20),tr("Private by design")))),el("small","",tr("AiwaMail Workspace · Development preview")));
  const main=el("main","login-side",logo(),el("div","eyebrow",tr("SECURE WORKSPACE")),el("h1","",tr("Sign in")),el("p","muted",tr("Use your existing AiwaMail mailbox credentials.")),form,el("div","notice",tr(location.hostname==="mail.aiwamediagroup.com"?"Sign in with your existing Mail-in-a-Box mailbox. Email and calendar remain on your existing mail server.":location.hostname==="staging-mails.aiwamediagroup.com"?"Restricted staging pilot. Sign in only with an approved disposable mailbox; never use customer credentials.":"Local development only. Use a disposable test mailbox; no customer credentials.")),preferences(),sourceLink());main.id="main";app.append(el("div","login",art,main));
}
function preferences(){return el("div","inline",button("Theme",()=>{theme=theme==="dark"?"light":"dark";setPref("aw-theme",theme);settings();},{glyph:"sun"}),button(lang==="en"?"العربية":"English",()=>{lang=lang==="en"?"ar":"en";setPref("aw-language",lang);settings();if(modal.open)modal.close();session?render():renderLogin();}),button("Install app",installApp));}
function sourceLink(){const a=el("a","muted",tr("Source code · AGPL-3.0"));a.href="https://github.com/baba-dev/aiwamail-v2";a.target="_blank";a.rel="noopener noreferrer";return a;}
function render(){
  if(!session)return renderLogin();
  const oldScroll=document.querySelector("#messages")?.scrollTop??0;
  const typing=document.activeElement?.id==="aw-filter"?[document.activeElement.selectionStart,document.activeElement.selectionEnd]:null;
  const shell=el("div","shell");shell.id="main";shell.tabIndex=-1;shell.dataset.view=view;
  const search=field("Search","input",{type:"search",value:term,placeholder:tr("Search"),"aria-label":tr("Search")});
  const searchBtn=el("button","",icon("search"),tr("Search"));searchBtn.type="submit";
  const searchForm=el("form","search",search.node,searchBtn);
  searchForm.addEventListener("submit",e=>{e.preventDefault();term=search.node.value.trim();if(term&&selection==="all"){selection=primary()?.id??session.mailboxes[0].id;folderId="INBOX";folderList=[];loadFolders();notify(tr("Search is scoped to the selected mailbox."));}view="list";load(true);});
  const mailboxSelect=()=>{const select=el("select","account-select");select.setAttribute("aria-label","Mailbox");for(const [id,name] of [["all",tr("All inboxes")],...session.mailboxes.map(m=>[m.id,m.email])]){const o=el("option","",name);o.value=id;o.selected=id===selection;select.append(o);}select.addEventListener("change",()=>choose(select.value,"INBOX"));return select;};
  // Wide screens keep these in the rail; narrow screens, which hide the rail, list them under Folders.
  const tools=cls=>[hasFeature("ai")?button("Intelligence",()=>intelligenceDialog(),{cls,glyph:"star"}):null,hasFeature("dav")?button("Calendar",()=>groupwareDialog("calendar"),{cls,glyph:"calendar"}):null,hasFeature("dav")?button("Contacts",()=>groupwareDialog("contacts"),{cls,glyph:"user"}):null,hasFeature("booking")?button("Bookings",bookingHostDialog,{cls,glyph:"calendar"}):null,button("Mailbox account centre",accountCentreDialog,{cls,glyph:"user"}),button("Link mailbox",linkDialog,{cls,glyph:"plus"})].filter(Boolean);
  const top=el("header","top",button("Folders",()=>setView("folders"),{cls:"mobile-only",glyph:"folder"}),el("div","top-mailbox",mailboxSelect()),searchForm,button("Refresh",()=>load(true),{glyph:"refresh",disabled:loading}),button("Account",accountDialog,{glyph:"user"}));
  const rail=el("nav","rail");rail.setAttribute("aria-label","Workspace");const mark=logo().firstChild;rail.append(mark,button("Mail",()=>choose("all","INBOX"),{cls:"active",glyph:"mail"}),button("Outbox",outboxDialog,{glyph:"send"}),...tools(""),button("Account",accountDialog,{cls:"bottom",glyph:"user"}));
  const side=el("aside","side",button("Compose",()=>composeDialog(),{cls:"primary",glyph:"pen"}),el("h3","",tr("Folders")));
  side.append(el("div","side-mobile",mailboxSelect()),button("All inboxes",()=>choose("all","INBOX"),{cls:"navitem "+(selection==="all"?"active":""),glyph:"inbox"}));
  if(selection!=="all"){
    const entries=folderList.length?folderList:[{id:"INBOX",name:tr("Inbox"),selectable:true}];
    for(const f of entries.filter(x=>x.selectable))side.append(button(f.name,()=>choose(selection,f.id),{cls:"navitem "+(folderId===f.id?"active":""),glyph:"folder"}));
    side.append(button("New folder",()=>folderDialog(false),{cls:"navitem",glyph:"plus"}));
    if(folderId!=="INBOX")side.append(button("Rename folder",()=>folderDialog(true),{cls:"navitem"}));
  }
  side.append(el("div","side-mobile",el("h3","",tr("Workspace")),button("Outbox",outboxDialog,{cls:"navitem",glyph:"send"}),...tools("navitem")));
  const title=term?"Search results":selection==="all"?tr("All inboxes"):folderList.find(x=>x.id===folderId)?.name??folderId;
  const listhead=el("div","listhead",el("div","eyebrow",tr("WORKSPACE / MAIL")),el("div","spread",el("h1","",title),button("Compose",()=>composeDialog(),{cls:"mobile-only primary",glyph:"pen"})),el("div","spread",el("span","muted",rows.length+" loaded · "+(loading?"Refreshing…":lastSync?new Date(lastSync).toLocaleTimeString():"Not synced")),term?button("Clear",()=>{term="";load(true);}):null));
  listhead.append(filterBar());
  const list=el("section","listpane",listhead);list.setAttribute("aria-label","Messages");
  const body=el("div","listbody");body.id="messages";body.setAttribute("aria-busy",String(loading));
  if(listError)body.append(el("div","empty",el("p","error",listError),button("Refresh",()=>load(true))));
  if(failures.length)body.append(el("div","banner","Some mailbox windows failed. Refresh to retry: "+failures.join(", ")));
  paintRows(body);
  list.append(body,el("div","foot",button("Load more",()=>load(false),{disabled:loading||![...cursors.values()].some(Boolean)}),el("small","",tr("Ordering is within loaded mailbox windows."))));
  const reader=el("main","reader");reader.append(readerContent());
  const nav=el("nav","mobile-nav",button("Mail",()=>setView("list"),{cls:view==="list"?"active":"",glyph:"inbox"}),button("Folders",()=>setView("folders"),{cls:view==="folders"?"active":"",glyph:"folder"}),button("Compose",()=>composeDialog(),{glyph:"pen"}),button("Outbox",outboxDialog,{glyph:"send"}),button("Account",accountDialog,{glyph:"user"}));nav.setAttribute("aria-label","Mobile navigation");
  shell.append(rail,top,side,list,reader,nav);app.replaceChildren(shell);body.scrollTop=oldScroll;if(typing){const input=shell.querySelector("#aw-filter");input.focus();input.setSelectionRange(...typing);}app.setAttribute("aria-busy","false");
}
const visibleRows=()=>filterRows(rows.filter(m=>!hidden.has(messageKey(m))),listFilter,filterText);
function paintRows(body){
  body.querySelectorAll(".mailrow,.empty.rows-empty").forEach(n=>n.remove());
  const shown=visibleRows();
  for(const m of shown){
    const h=m.headers??{},sender=h.from??"(Unknown sender)",subject=h.subject??"(No subject)",initial=sender.replace(/[^\p{L}\p{N}]/gu,"").slice(0,2).toUpperCase()||"•";
    remember([h.from,h.to]);
    const item=el("button","mailrow "+(!m.seen?"unseen ":"")+(messageKey(m)===selectedKey?"selected":""),el("span","avatar",initial),el("span","mailmeta",el("span","spread",el("span","sender",sender),el("span","date",new Date(m.receivedAt).toLocaleDateString(lang))),el("span","subject",m.starred?"★ "+subject:subject),el("span","mailbox-tag",mailbox(m.grantId)?.email??"Mailbox")));
    item.type="button";item.setAttribute("aria-pressed",String(messageKey(m)===selectedKey));item.addEventListener("click",()=>openMessage(m));body.append(item);
  }
  if(!shown.length&&!listError){const filtered=rows.length&&(listFilter!=="all"||filterText);body.append(el("div","empty rows-empty",icon("inbox",32),loading?"Loading messages…":tr(filtered?"Nothing loaded matches this filter":"No messages in this window"),!loading&&[...cursors.values()].some(Boolean)?tr("Older messages may be available."):null));}
}
function filterBar(){
  const input=field("Filter loaded messages","input",{type:"search",id:"aw-filter",value:filterText,placeholder:tr("Filter loaded messages"),"aria-label":tr("Filter loaded messages"),dir:"auto"}).node;
  const repaint=()=>{const body=document.querySelector("#messages");if(body)paintRows(body);};
  input.addEventListener("input",()=>{filterText=input.value;repaint();});
  const chips=el("div","chips");chips.setAttribute("role","group");chips.setAttribute("aria-label",tr("Show"));
  for(const [value,label] of [["all","All"],["unread","Unread"],["starred","Starred"]]){
    const chip=button(label,()=>{listFilter=value;for(const other of chips.children)other.setAttribute("aria-pressed",String(other===chip));repaint();},{cls:"chip"});
    chip.setAttribute("aria-pressed",String(listFilter===value));chips.append(chip);
  }
  return el("div","filterbar",el("div","filterfield",icon("search",15),input),chips);
}
function setView(next){view=next;render();}
async function loadFolders(){const id=selection,ticket=epoch;if(id==="all")return;try{const result=await request("mail/folders",{grantId:id});if(ticket===epoch&&selection===id){folderList=result;render();}}catch(e){if(ticket===epoch)notify(errorText(e));}}
function choose(id,folder){selection=id;folderId=folder;folderList=[];term="";view="list";opened=null;detail=null;selectedKey=null;readerSeq++;load(true);if(id!=="all")loadFolders();}
async function load(reset){
  if(!session||!navigator.onLine){if(session){listError="Offline. Reconnect before refreshing.";render();}return;}
  if(loading&&!reset)return;
  const ticket=epoch,run=++seq,id=selection,f=folderId,q=term;
  if(reset){rows=[];cursors.clear();failures=[];listError="";const scroll=document.querySelector("#messages");if(scroll)scroll.scrollTop=0;}
  loading=true;lastSync=Date.now();render();
  const current=()=>ticket===epoch&&run===seq&&session;
  try{
    if(id==="all"){
      const targets=session.mailboxes.filter(m=>reset||cursors.get(m.id));
      for(let i=0;i<targets.length;i+=4){
        const grants=targets.slice(i,i+4).map(m=>({grantId:m.id,limit:10,...(!reset?{cursor:cursors.get(m.id)}:{})}));
        const result=await request("mail/unified",{grants});
        if(!current())return;
        rows=mergeMessages(rows,result.items);
        for(const m of result.mailboxes){if(m.error){failures.push(mailbox(m.grantId)?.email??m.grantId);continue;}cursors.set(m.grantId,m.nextCursor);}
      }
    }else{
      const result=await request(q?"mail/search":"mail/page",{grantId:id,folder:f,limit:15,...(q?{term:q}:{}),...(!reset?{cursor:cursors.get(id)}:{})});
      if(!current())return;
      rows=mergeMessages(rows,result.items);cursors.set(id,result.nextCursor);
    }
    lastSync=Date.now();pollDelay=failures.length?300000:180000;
  }catch(e){if(current()){listError=errorText(e);pollDelay=Math.min(300000,pollDelay*2);}}
  finally{if(current()){loading=false;render();}}
}
function readerContent(){
  if(!opened)return el("div","reader-empty",icon("mail",54),el("h2","",tr("Choose a message")),el("p","",tr("Your correspondence stays on your existing mail server.")));
  const back=button("Back",()=>setView("list"),{cls:"mobile-only",glyph:"back"});
  if(readerLoading)return el("div","letter",back,el("p","muted",tr("Opening message…")));
  if(readerError)return el("div","letter",back,el("p","error",readerError),button("Download",()=>download(opened)));
  if(!detail)return el("div","reader-empty",back);
  const m=opened,d=detail;
  const tools=el("div","toolbar",back,hasFeature("ai")?button("Intelligence",()=>intelligenceDialog(m),{glyph:"star"}):null,button("Reply",()=>reply("reply"),{glyph:"back"}),button("Reply all",()=>reply("reply-all")),button("Forward",()=>reply("forward")),button(m.seen?"Mark unread":"Mark read",()=>flag("seen",!m.seen)),button(m.starred?"Unstar":"Star",()=>flag("starred",!m.starred),{glyph:"star"}),button("Move",()=>moveDialog("move")),button("Copy",()=>moveDialog("copy")),button("Trash",()=>trash(),{glyph:"trash",cls:"danger"}),button("Download",()=>download(m),{glyph:"download"}));
  const letter=el("article","letter",tools,el("h1","",d.subject??"(No subject)"),el("div","inline",el("span","avatar",icon("user")),el("div","",el("h3","",d.from?.name??d.from?.address??"Unknown sender"),el("small","",d.from?.address??""))),el("p","muted","To: "+(d.to??[]).map(x=>x.address??"").join(", ")),el("div","body",d.text??(d.htmlAvailable?"HTML-only message. Download original EML to view using a trusted mail client.":"No plain-text content.")));
  const code=findCode(d.subject,d.text);
  if(code){const copy=button(tr("Copy")+" "+code,async()=>{try{await navigator.clipboard.writeText(code);copy.lastChild.textContent=tr("Copied");}catch{notify(tr("Copying was blocked. Select the code and copy it."));}},{cls:"primary"});const value=el("strong","code-value",code);value.dir="ltr";letter.querySelector(".body").before(el("div","code-chip",el("div","",el("small","",tr("Verification code")),value),copy));}
  if(autoResult?.key===messageKey(m))letter.append(el("section","ai-panel",el("h3","",tr("AiwaMail Intelligence · automatic analysis")),el("div","body",autoResult.text),el("small","muted",tr("AI-generated suggestion. Verify before acting."))));
  if(folderList.some(f=>f.id===m.folder&&f.flags?.includes("\\DRAFTS")))letter.append(button("Resume draft",async()=>{try{composeDialog(await request("mail/compose/context",{...messageRef(m),mode:"draft"}));}catch(e){notify(errorText(e));}}));
  if(d.html){
    const formatted=el("div","");
    letter.append(button("Show formatted message",()=>{try{formatted.replaceChildren(mailFrame(d.html,document,tr("Formatted message")));}catch{formatted.textContent=tr("Formatted message unavailable. Download the original.");}}),formatted,el("small","muted",tr("Remote images, links and active content are blocked.")));
  }
  if(d.textTruncated)letter.append(el("div","notice",tr("Message text truncated. Download original EML.")));
  for(const a of d.attachments??[])letter.append(el("div","attachment",icon("file",26),el("div","attachment-name",el("h3","",a.name),el("small","",bytesLabel(a.size))),button("Download",()=>download(m,a.index,a.name),{glyph:"download"})));
  return letter;
}
async function openMessage(m){opened=m;detail=null;autoResult=null;selectedKey=messageKey(m);view="reader";readerLoading=true;readerError="";const run=++readerSeq,ticket=epoch;render();try{const result=await request("mail/message",messageRef(m));if(ticket===epoch&&run===readerSeq){detail=result;remember([result.from,...(result.to??[]),...(result.cc??[])]);maybeAnalyze(m,run,ticket);}}catch(e){if(ticket===epoch&&run===readerSeq)readerError=errorText(e);}finally{if(ticket===epoch&&run===readerSeq){readerLoading=false;render();}}}
async function download(m,index,name="message.eml"){const ticket=epoch;try{const blob=await request(index===undefined?"mail/download":"mail/message",{...messageRef(m),...(index===undefined?{}:{attachmentIndex:index})},{blob:true});if(ticket!==epoch)return;const url=URL.createObjectURL(blob),a=el("a","");a.href=url;a.download=Array.from(name.replace(/[\x00-\x1f\x7f/\\:\u202a-\u202e\u2066-\u2069]/g,"_")).slice(0,180).join("").trim()||"download.bin";if(a.download==="."||a.download==="..")a.download="download.bin";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){if(ticket===epoch)notify(errorText(e));}}
let mutationBusy=false;
async function flag(name,value){if(mutationBusy||!opened)return;const m=opened,ticket=epoch;mutationBusy=true;try{await request("mail/flag",{...messageRef(m),flag:name,value});if(ticket!==epoch)return;rows=rows.map(x=>messageKey(x)===messageKey(m)?{...x,[name]:value}:x);if(opened&&messageKey(opened)===messageKey(m))opened={...opened,[name]:value};render();}catch(e){if(ticket===epoch)notify(errorText(e));}finally{mutationBusy=false;}}
function trash(){
  if(!opened||mutationBusy)return;
  const m=opened,key=messageKey(m),ticket=epoch;if(hidden.has(key))return;
  const shown=visibleRows(),at=shown.findIndex(x=>messageKey(x)===key);
  hidden.add(key);opened=null;detail=null;selectedKey=at<0?null:messageKey(shown[at+1]??shown[at-1]??m);view="list";render();
  const shownBar={node:null},done=()=>{shownBar.node.remove();undoBars.delete(shownBar.node);};
  const item=trashQueue.add(async()=>{done();try{await request("mail/trash",messageRef(m));if(ticket!==epoch)return;rows=rows.filter(x=>messageKey(x)!==key);}catch(e){if(ticket===epoch)notify(errorText(e));}finally{if(ticket===epoch){hidden.delete(key);render();}}},UNDO_MS);
  shownBar.node=undoBar(tr("Moving to Trash"),tr("Undo"),UNDO_MS,()=>{item.cancel();done();hidden.delete(key);if(!opened&&visibleRows().some(x=>messageKey(x)===key))openMessage(m);else render();});undoBars.add(shownBar.node);
}
async function moveMessage(m,op,destination){if(mutationBusy)return;const ticket=epoch;mutationBusy=true;try{await request("mail/"+op,{...messageRef(m),...(destination?{destination}:{})});if(ticket!==epoch)return;if(op!=="copy"){rows=rows.filter(x=>messageKey(x)!==messageKey(m));if(opened&&messageKey(opened)===messageKey(m)){opened=null;detail=null;selectedKey=null;view="list";}}render();notify(tr("Mailbox updated."));}catch(e){if(ticket===epoch)notify(errorText(e));}finally{mutationBusy=false;}}
// A dialog with unsaved work sets modalGuard; every user-initiated way out goes through leaveDialog.
function leaveDialog(next){if(modal.dataset.busy==="yes"){if(sendHold)sendHold.undo();else notify(tr("Wait for the current operation result."));return;}if(modalGuard)modalGuard(next);else next();}
function showDialog(title,content){
  const open=()=>{modalGuard=null;if(modal.open)modal.close();modal.className="";const h=el("h2","dialog-title",tr(title));h.id="dialog-title";modal.replaceChildren(el("div","dialog-inner",el("div","spread",h,button("Close",()=>leaveDialog(()=>modal.close()),{cls:"dialog-close",glyph:"close"})),content));modal.showModal();};
  if(modal.open&&modalGuard&&modal.dataset.busy!=="yes")modalGuard(open);else open();
}
modal.addEventListener("close",()=>{if(!modal.open){modal.replaceChildren();modalGuard=null;delete modal.dataset.busy;}});
modal.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();leaveDialog(()=>modal.close());}});
modal.addEventListener("cancel",e=>{if(modalGuard||modal.dataset.busy==="yes"){e.preventDefault();leaveDialog(()=>modal.close());}});
async function moveDialog(op){if(!opened)return;const m=opened;try{const list=await request("mail/folders",{grantId:m.grantId});const s=field("Destination","select");for(const f of list.filter(x=>x.selectable&&x.id!==m.folder)){const o=el("option","",f.name);o.value=f.id;s.node.append(o);}showDialog(op==="copy"?"Copy":"Move",el("div","stack",s.wrap,button(op==="copy"?"Copy":"Move",()=>{const destination=s.node.value;modal.close();moveMessage(m,op,destination);},{cls:"primary",disabled:!s.node.options.length})));}catch(e){if(session)notify(errorText(e));}}
function simpleForm(fields,action,fn){const error=el("p","error");error.setAttribute("role","alert");const submit=el("button","primary",tr(action));submit.type="submit";const form=el("form","",fields.map(f=>f.wrap),error,submit);form.addEventListener("submit",async e=>{e.preventDefault();if(submit.disabled)return;submit.disabled=true;try{await fn();}catch(e){error.textContent=errorText(e);}finally{submit.disabled=false;for(const f of fields)if(f.node.type==="password")f.node.value="";}});return form;}
function folderDialog(rename){const id=selection,f=folderId,n=field("Folder name","input",{required:true,maxlength:128});showDialog(rename?"Rename folder":"New folder",simpleForm([n],rename?"Rename folder":"New folder",async()=>{await request("mail/folder/"+(rename?"rename":"create"),{grantId:id,name:n.node.value,...(rename?{folder:f}:{})});modal.close();choose(id,"INBOX");}));}
async function reply(mode){if(!opened)return;const m=opened;try{const context=await request("mail/compose/context",{...messageRef(m),mode});composeDialog(context);}catch(e){if(session)notify(errorText(e));}}
let composeDirty=()=>false;
function composeDialog(context){
  if(!session)return;
  if(modal.open&&modalGuard){modalGuard(()=>composeDialog(context));return;}
  const from=field("From","select");const chosen=context?.source.grantId??selectedMailbox()?.id;
  for(const m of session.mailboxes){const o=el("option","",m.email);o.value=m.id;o.selected=m.id===chosen;from.node.append(o);}if(context)from.node.disabled=true;
  const to=field("To","input",{value:context?.to.map(a=>a.address).filter(Boolean).join(", ")??"",placeholder:"name@example.com",dir:"ltr"});
  const cc=field("CC","input",{dir:"ltr",value:(context?.cc??[]).map(x=>x.address).join(", ")}),bcc=field("BCC","input",{dir:"ltr",value:(context?.bcc??[]).map(x=>x.address).join(", ")}),subject=field("Subject","input",{maxlength:200,value:context?.subject??""}),text=field("Message","textarea",{rows:9,value:context?.mode==="draft"?context.quotedText:context?.quotedText?"\n\n"+context.quotedText.split("\n").map(x=>"> "+x).join("\n"):""});
  const file=field("Attachments — max 256 KiB total","input",{type:"file",multiple:true});
  const forwards=(context?.availableAttachments??[]).map(a=>{
    const box=field("Forward "+a.name+" ("+bytesLabel(a.size)+")","input",{type:"checkbox"});
    box.node.disabled=a.size>256*1024;
    return {node:box.node,wrap:box.wrap,index:a.index,size:a.size};
  });
  const forwarding=forwards.length?el("div","sectionline",el("h3","",tr("Original attachments")),el("small","muted",tr("Select only files to forward. Combined limit 256 KiB.")),forwards.map(x=>x.wrap)):null;
  const status=el("p","notice",tr("Sending follows the operator recipient allowlist. Saving creates a new text revision. The original stays until you discard it. Attachments cannot be saved to drafts yet."));
  const error=el("p","error");error.setAttribute("role","alert");
  const idempotencyKey=newOperationKey();let frozen=null,operation=null,busy=false;
  const fields=[from,to,cc,bcc,subject,text,file,...forwards];
  async function payload(){
    const files=Array.from(file.node.files??[]),selected=forwards.filter(x=>x.node.checked);if(files.length+selected.length>5||files.reduce((a,b)=>a+b.size,0)+selected.reduce((a,b)=>a+b.size,0)>256*1024)throw new ApiError("attachment_limit",413);
    const attachments=[];for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());let s="";for(const b of bytes)s+=String.fromCharCode(b);attachments.push({name:f.name.replace(/[\x00-\x1f\x7f/\\]/g,"_").slice(0,100)||"attachment.bin",base64:btoa(s)});}
    return {grantId:from.node.value,to:addresses(to.node.value),cc:addresses(cc.node.value),bcc:addresses(bcc.node.value),subject:subject.node.value,text:text.node.value,attachments,...(context?.mode==="draft"?{resumeDraft:context.source}:context&&context.mode!=="forward"?{replyTo:context.source}:{}),...(selected.length?{forwardAttachments:{source:context.source,indexes:selected.map(x=>x.index)}}:{})};
  }
  const quoted=context&&context.mode!=="draft"&&context.quotedText?text.node.value:"";
  const snapshot=()=>JSON.stringify([to.node.value,cc.node.value,bcc.node.value,subject.node.value,text.node.value,file.node.files?.length??0,forwards.map(x=>x.node.checked)]);
  let baseline=snapshot(),sending=false;
  const dirty=()=>!frozen&&snapshot()!==baseline;
  const ask=el("div","ask-slot");
  const hold=async()=>{
    // Nothing leaves the browser until the countdown ends; undoing or closing the tab sends nothing.
    const ticket=epoch,draft={...await payload(),idempotencyKey,notBefore:0};
    if(ticket!==epoch||!send.isConnected)return false;
    const locked=fields.map(f=>[f.node,f.node.disabled]);for(const [node] of locked)node.disabled=true;
    modal.dataset.busy="yes";
    const sent=await new Promise(resolve=>{sendHold=countdown(ask,tr("Sending in"),tr("Undo"),SEND_HOLD_MS,resolve);});
    sendHold=null;
    if(ticket!==epoch||!send.isConnected)return false;
    if(!sent){for(const [node,was] of locked)node.disabled=was;delete modal.dataset.busy;status.textContent=tr("Sending undone. Your message was not sent.");return false;}
    frozen=draft;return true;
  };
  const send=button("Send",async()=>{
    if(busy||sending)return;
    if(!frozen&&!file.node.files?.length&&!forwards.some(x=>x.node.checked)&&mentionsAttachment(subject.node.value,text.node.value)&&!await askInline(ask,tr("You mentioned an attachment, but no file is selected."),tr("Send anyway"),tr("Go back")))return;
    if(busy||sending||!send.isConnected)return;
    sending=true;busy=true;send.disabled=true;save.disabled=true;error.textContent="";
    try{
      if(!frozen&&!await hold()){send.disabled=false;return;}
      modal.dataset.busy="yes";
      operation=await request("mail/delivery/queue",frozen);
      if(operation.state==="queued")operation=await request("mail/delivery/send",{grantId:frozen.grantId,id:operation.id});
      status.textContent="Submission: "+operation.state+" · Sent copy: "+operation.sentState;
      if(operation.state==="accepted"){
        try{operation=await request("mail/delivery/sent",{grantId:frozen.grantId,id:operation.id});status.textContent="SMTP accepted · Sent copy: "+operation.sentState;}catch{status.textContent="SMTP accepted. Check Outbox to reconcile Sent copy.";}
      }
      if(operation.state==="unknown"||operation.state==="data_pending")status.textContent="Delivery uncertain. Do not resend. Check Outbox and existing webmail.";
      send.textContent="Check operation in Outbox";send.disabled=true;
    }catch(e){error.textContent=errorText(e);status.textContent=frozen?"Submission may exist. Retry only this same operation or inspect Outbox.":"Review the message before trying again.";send.disabled=false;if(frozen)send.textContent="Retry same operation";}
    finally{sending=false;busy=false;delete modal.dataset.busy;if(!frozen)save.disabled=false;}
  },{cls:"primary",glyph:"send"});
  const save=button("Save draft",async()=>{if(busy||frozen)return;busy=true;modal.dataset.busy="yes";save.disabled=true;send.disabled=true;try{const p=await payload();if(p.attachments.length||p.forwardAttachments)throw new ApiError("draft_attachments_unsupported",409);delete p.attachments;const result=await request("mail/draft/create",{...p,idempotencyKey});if(result.state==="saved")baseline=snapshot();status.textContent=result.state==="saved"?"New draft saved to MIAB.":"Draft save is uncertain. Check Drafts before creating another copy.";save.disabled=true;}catch(e){error.textContent=errorText(e);save.disabled=true;status.textContent="Check Drafts before creating another copy.";}finally{busy=false;delete modal.dataset.busy;send.disabled=false;}});
  const aiAssist=button("AI writing assistant",()=>{if(!busy&&!frozen)composeIntelligence(text.node,subject.node,status);},{glyph:"star"});
  const insertSignature=button("Insert saved signature",async()=>{if(busy||frozen)return;const id=from.node.value;try{const data=await request("mail/account/overview",{grantId:id});if(from.node.value!==id||text.node.disabled||!text.node.isConnected)return;const signature=data.profile.signature;if(!signature){notify(tr("No signature saved for this mailbox."));return;}text.node.value=withSignature(text.node.value,signature,quoted);}catch(e){notify(errorText(e));}},{glyph:"pen"});
  const discardOriginal=context?.mode==="draft"?button("Discard original draft",async()=>{if(busy||!confirm("Move the original draft to Trash? Any saved revision is kept."))return;await moveMessage(context.source,"trash");}):null;
  const closeNote=el("small","muted",tr("Unsubmitted content is kept only in this dialog. Closing discards it after you confirm. If submission was attempted, check Outbox before creating a new send."));
  // Wide screens lay this out as a full page: addresses on top, message beside attachments and notes.
  const head=el("div","compose-head",[from,to,cc,bcc,subject].map(f=>el("div","compose-field",f.wrap)));text.wrap.classList.add("compose-message");
  showDialog("Compose",el("div","stack compose",head,el("div","compose-body",text.wrap,el("div","compose-side stack",file.wrap,forwarding,status,error,closeNote)),el("div","compose-footer",ask,el("div","inline compose-actions",hasFeature("deliveryWrite")?send:null,save,discardOriginal,hasFeature("ai")?aiAssist:null,insertSignature,button("Outbox",()=>{if(!busy)outboxDialog();})))));
  if(!send.isConnected&&!save.isConnected)return;
  modal.className="composer";
  if(matchMedia("(min-width:861px)").matches){const first=to.node.value?text.node:to.node;first.focus();if(first===text.node)first.setSelectionRange(0,0);}
  modalGuard=next=>{if(!dirty()){next();return;}askInline(ask,tr("Discard this message? What you typed will be lost."),tr("Discard"),tr("Keep editing"),true).then(yes=>{if(yes){modalGuard=null;next();}});};
  composeDirty=()=>send.isConnected&&(dirty()||sendHold!==null);
  for(const f of [to,cc,bcc])recipientSuggest(f.node,()=>[...contacts.values()]);
  let applied="";
  const autoSign=async()=>{
    const id=from.node.value;if(context?.mode==="draft")return;
    try{
      if(!signatures.has(id))signatures.set(id,(await request("mail/account/overview",{grantId:id})).profile?.signature??"");
      if(from.node.value!==id||text.node.disabled||!text.node.isConnected)return;
      const next=signatures.get(id),swap=value=>{const clean=applied?value.replace("\n\n-- \n"+applied,""):value;return withSignature(clean,next,quoted);};
      const untouched=snapshot()===baseline,start=text.node.selectionStart,end=text.node.selectionEnd;
      const base=JSON.parse(baseline);base[4]=swap(base[4]);
      text.node.value=swap(text.node.value);text.node.setSelectionRange(start,end);applied=next;
      baseline=untouched?snapshot():JSON.stringify(base);
    }catch{/* The manual "Insert saved signature" button remains available. */}
  };
  from.node.addEventListener("change",autoSign);autoSign();
}
function linkDialog(){const email=field("Email address","input",{type:"email",required:true,autocomplete:"username"}),password=field("Password","input",{type:"password",required:true,autocomplete:"current-password"});showDialog("Link mailbox",simpleForm([email,password],"Link mailbox",async()=>{await request("auth/link",{email:email.node.value,password:password.node.value});syncSession(await request("auth/session"));modal.close();render();load(true);}));}
async function accountDialog(){if(!session)return;const s=session;const contents=el("div","stack",el("div","notice","Signed in as "+s.primaryEmail+" · Workspace MFA "+(s.mfaEnabled?"enabled":"off")),preferences(),button("Keyboard shortcuts",shortcutsDialog),el("h3","",tr("Connected mailboxes")));for(const m of s.mailboxes)contents.append(el("div","status-row",el("div","spread",el("strong","",m.email),m.primary?el("span","pill",tr("Primary")):button("Unlink",async()=>{try{await request("auth/unlink",{id:m.id});syncSession(await request("auth/session"));render();accountDialog();}catch(e){if(session)notify(errorText(e));}}))));contents.append(button("Link mailbox",linkDialog,{glyph:"plus"}),button("Intelligence settings",intelligenceSettingsDialog,{glyph:"star"}),el("div","sectionline",el("h3","",tr("Security")),button(s.mfaEnabled?"Disable MFA":"Enable MFA",()=>mfaDialog(s.mfaEnabled),{glyph:"lock"}),button("Sessions",sessionsDialog),button("Mailbox account centre",accountCentreDialog,{glyph:"user"})),sourceLink(),button("Sign out",signOut,{cls:"danger"}));showDialog("Account",contents);}
async function sessionsDialog(){try{const {sessions}=await request("auth/sessions");const content=el("div","stack");for(const s of sessions)content.append(el("div","status-row",el("strong","",s.current?"This device":"Other session"),el("small","","Expires "+new Date(s.expiresAt).toLocaleString()),button("Revoke",async()=>{if(!confirm("Revoke this session?"))return;try{await request("auth/revoke",{id:s.id});if(s.current){wipe();renderLogin();}else sessionsDialog();}catch(e){if(session)notify(errorText(e));}},{cls:"danger"})));showDialog("Sessions",content);}catch(e){if(session)notify(errorText(e));}}
function mfaDialog(enabled){const pw=field("Password","input",{type:"password",required:true,autocomplete:"current-password"});if(enabled){const otp=field("Authenticator code","input",{inputmode:"numeric",maxlength:6}),recovery=field("Or recovery code","input",{maxlength:32,autocomplete:"off"});showDialog("Disable MFA",simpleForm([pw,otp,recovery],"Disable MFA",async()=>{await request("auth/mfa/disable",{password:pw.node.value,otp:otp.node.value,recoveryCode:recovery.node.value});wipe();renderLogin("MFA disabled. Sign in again.");}));return;}
  showDialog("Enable MFA",simpleForm([pw],"Start setup",async()=>{const result=await request("auth/mfa/start",{password:pw.node.value});const p=field("Password","input",{type:"password",required:true,autocomplete:"current-password"}),otp=field("Authenticator code","input",{inputmode:"numeric",maxlength:6,required:true,autocomplete:"one-time-code"});showDialog("Confirm MFA",el("div","stack",el("p","",tr("Add this secret manually in your authenticator app as a time-based six-digit code.")),el("div","codeblock",result.secret),simpleForm([p,otp],"Confirm MFA",async()=>{const confirmed=await request("auth/mfa/confirm",{password:p.node.value,otp:otp.node.value});wipe();renderLogin("MFA enabled. Sign in again after saving recovery codes.");showDialog("Recovery codes",el("div","stack",el("p","",tr("Save these single-use codes securely. They will not be shown again.")),el("div","codeblock",confirmed.recoveryCodes.join("\n")),button("I have saved the codes",()=>modal.close(),{cls:"primary"})));})));}));}
async function signOut(){wipe();logoutUnconfirmed=true;setPref("aw-signout-pending","yes");renderLogin("Signing out…");try{await api("auth/logout",{});logoutUnconfirmed=false;setPref("aw-signout-pending","no");renderLogin("Signed out.");}catch{renderLogin("Sign-out could not be confirmed. Reconnect and retry.");}}
async function outboxDialog(){if(!session)return;const select=field("Mailbox","select");for(const m of session.mailboxes){const o=el("option","",m.email);o.value=m.id;o.selected=m.id===selectedMailbox()?.id;select.node.append(o);}const content=el("div","stack",select.wrap,el("div","notice",tr("SMTP acceptance is not recipient delivery. Unknown delivery must not be resent automatically.")));const items=el("div","stack");content.append(el("small","muted",tr("Recent completed delivery history may be compacted after 48 hours. Sent mail stays in MIAB. Uncertain outcomes are retained.")),items);showDialog("Outbox",content);let version=0;
  async function refresh(){const v=++version,id=select.node.value;items.replaceChildren(el("p","muted",tr("Loading operations…")));try{const result=await request("mail/delivery/list",{grantId:id});if(v!==version||!items.isConnected)return;items.replaceChildren();for(const row of result.items){const a=deliveryActions(row);const actions=el("div","toolbar");const action=(label,path)=>button(label,async()=>{if(path==="send"&&!confirm("Submit this queued email?"))return;if(path==="cancel"&&!confirm("Cancel this queued operation?"))return;try{await request("mail/delivery/"+path,{grantId:id,id:row.id});refresh();}catch(e){if(session)notify(errorText(e));}});actions.append(action("Check status","status"));if(a.send&&hasFeature("deliveryWrite"))actions.append(action("Send","send"));if(a.cancel)actions.append(action("Cancel","cancel"));if(a.reconcile&&hasFeature("deliveryWrite"))actions.append(action("Reconcile Sent","sent"));items.append(el("div","status-row",el("div","spread",el("strong","",row.state),el("span","pill","Sent: "+row.sentState)),el("small","",new Date(row.createdAt).toLocaleString()),el("code","",row.messageId),a.uncertain?el("p","error",tr("Uncertain outcome. Inspect existing webmail; do not resend.")):null,actions));}if(!result.items.length)items.append(el("p","muted",tr("No outgoing operations.")));}catch(e){if(items.isConnected)items.replaceChildren(el("p","error",errorText(e)));}}
  select.node.addEventListener("change",refresh);await refresh();}

const aiLanguages=["English","Arabic","Hindi","French","German","Spanish","Urdu","Japanese"];
function languageField(){const l=field("Target language","select");for(const name of aiLanguages){const o=el("option","",name);o.value=name;l.node.append(o);}return l;}
async function getAiSettings(){const s=await request("mail/ai/settings",{});aiSettings=s;return s;}
function aiDisclosure(){return el("div","notice",tr("Groq is an external AI provider. Selected plain text and your instructions are sent to Groq for processing. Do not include confidential data unless authorized. Results may be inaccurate; nothing is sent or booked automatically."));}
function aiError(e){const codes={ai_consent_required:"Enable Intelligence and confirm the data transfer.",ai_test_not_authorized:"Intelligence is restricted to the configured synthetic mailbox.",ai_budget_or_permission_changed:"AI budget reached or permissions changed. Try later or review settings.",ai_provider_limited:"Groq rate limit reached. Try later.",ai_not_configured:"No approved Groq key is configured.",ai_key_rejected:"Groq did not accept the selected API key.",ai_context_too_large:"Selected text exceeds the pilot context limit. Select shorter text or fewer messages.",ai_settings_changed:"Settings changed; reopen the panel."};return codes[e?.code]??errorText(e);}

function recoveryRequestDialog(){
 const email=field("Mailbox email","input",{type:"email",required:true,autocomplete:"username"});
 const code=field("Saved mailbox recovery proof","input",{type:"password",required:true,minlength:64,maxlength:64,autocomplete:"off"});
 showDialog("Mailbox recovery",el("div","stack",el("div","notice",tr("Use the separate recovery proof saved in Account Centre. This submits a request for administrator review; it does not reset a password or bypass MFA. If you have no proof, contact your existing mail administrator.")),simpleForm([email,code],"Submit recovery request",async()=>{
  await request("auth/recovery/request",{email:email.node.value,code:code.node.value});code.node.value="";modal.close();notify(tr("Request received. If the proof was valid and eligible, it is available for administrator review. Contact your administrator for next steps."));
 })));
}
function accountProofFields(){
 const password=field("Current MIAB password","input",{type:"password",required:true,autocomplete:"current-password"});
 const otp=field("Authenticator code if enabled","input",{maxlength:6,inputmode:"numeric",autocomplete:"one-time-code"});
 const recovery=field("Or workspace MFA recovery code","input",{maxlength:32,autocomplete:"off"});
 return {fields:[password,otp,recovery],values:()=>({password:password.node.value,otp:otp.node.value,recoveryCode:recovery.node.value})};
}
async function accountCentreDialog(){
 if(!session)return;
 const select=field("Mailbox","select");
 for(const m of session.mailboxes){const o=el("option","",m.email);o.value=m.id;o.selected=m.id===selectedMailbox()?.id;select.node.append(o);}
 const content=el("div","stack",select.wrap),area=el("div","stack");content.append(area);showDialog("Mailbox account centre",content);
 let version=0;
 async function refresh(){
  const id=select.node.value,run=++version;area.replaceChildren(el("p","muted",tr("Loading mailbox account…")));
  try{
   const data=await request("mail/account/overview",{grantId:id});
   if(run!==version||!area.isConnected)return;
   const quota=el("div","stack",el("p","muted",tr("Reading authoritative MIAB quota…")));
   const name=field("Workspace display label","input",{maxlength:80,value:data.profile.displayName});
   const signature=field("Plain-text signature","textarea",{rows:5,maxlength:2048,value:data.profile.signature});
   area.replaceChildren(el("div","status-row",el("h3","",tr("Mailbox storage")),quota),el("div","status-row",el("h3","",tr("Verified identity")),el("strong","",data.email),el("small","muted",tr("Only the independently authenticated mailbox address is authorized for sending. Aliases require administrator approval and sender authorization."))),el("div","status-row",el("h3","",tr("Personalization")),simpleForm([name,signature],"Save personalization",async()=>{await request("mail/account/profile",{grantId:id,displayName:name.node.value,signature:signature.node.value});notify(tr("Personalization saved. Insert signature from the composer."));})));
   if(data.primary){
    area.append(el("div","status-row",el("h3","",tr("Mailbox security")),button("Change password",()=>passwordChangeDialog(id),{disabled:!data.passwordChangeEnabled,glyph:"lock"}),!data.passwordChangeEnabled?el("small","muted",tr("Password adapter not enabled. Use your existing mail administrator or supported webmail password workflow.")):null,el("small","muted",data.recoveryConfigured?"An unused recovery proof is configured.":"No unused recovery proof is configured."),button(data.recoveryConfigured?"Replace recovery proof":"Create recovery proof",()=>recoveryEnrollDialog(id),{disabled:!data.reviewRequestsEnabled}),button("Revoke recovery proof and pending recovery requests",()=>recoveryRevokeDialog(id),{disabled:!data.reviewRequestsEnabled,cls:"danger"}),button("Request alias",()=>aliasRequestDialog(id),{disabled:!data.reviewRequestsEnabled}),button("Review requests",()=>accountRequestsDialog(id)),el("small","muted",tr("Alias and recovery requests are recorded for administrator review; they do not provision aliases or reset passwords."))));
   }
   try{
    const q=await request("mail/account/quota",{grantId:id});if(run!==version||!quota.isConnected)return;quota.replaceChildren();
    if(q.status!=="reported")quota.append(el("p","muted",tr("MIAB did not report a storage limit. No unlimited quota is assumed.")));
    for(const row of q.storage){
     quota.append(el("div","spread",el("strong","",bytesLabel(row.usedBytes)+" used"),el("span","muted",row.limitBytes>0?bytesLabel(row.limitBytes)+" limit":"Zero limit reported; verify with administrator")));
     if(row.limitBytes>0){const meter=el("progress","quota-meter");meter.max=row.limitBytes;meter.value=Math.min(row.usedBytes,row.limitBytes);meter.setAttribute("aria-label","Mailbox storage usage");quota.append(meter,el("small","muted",Math.round(row.usedBytes/row.limitBytes*100)+"% used"));}
    }
   }catch(e){if(quota.isConnected)quota.replaceChildren(el("p","error",errorText(e)));}
  }catch(e){if(run===version&&area.isConnected)area.replaceChildren(el("p","error",errorText(e)));}
 }
 select.node.addEventListener("change",refresh);await refresh();
}
function passwordChangeDialog(id){
 const proof=accountProofFields(),next=field("New password (12–128 printable ASCII characters)","input",{type:"password",required:true,minlength:12,maxlength:128,autocomplete:"new-password"}),again=field("Confirm new password","input",{type:"password",required:true,autocomplete:"new-password"});
 showDialog("Change mailbox password",el("div","stack",el("div","notice",tr("Changing the mailbox password signs out all AiwaMail sessions using that mailbox, including linked accounts. Other mail clients may need the new password. If the result is uncertain, contact your administrator; do not retry blindly.")),simpleForm([...proof.fields,next,again],"Change password",async()=>{
  if(next.node.value!==again.node.value){notify(tr("Passwords do not match."));return;}
  if(!confirm("Change the MIAB password and revoke affected workspace sessions?"))return;
  try{
   const result=await request("mail/account/password/change",{grantId:id,...proof.values(),newPassword:next.node.value});
   wipe();renderLogin(result.state==="changed"?"Password changed. Sign in with your new password.":result.state==="rejected"?"Password change rejected before mutation. Sign in with your existing password.":"Password change outcome is unknown. Contact your administrator before retrying.");
  }catch(e){
   // A lost response may follow remote mutation; hide mail and require reauthentication.
   if(!(e instanceof ApiError)||e.status>=500&&e.code!=="password_adapter_unavailable"){wipe();renderLogin("Password change may have started. Contact your administrator if sign-in fails; do not repeat blindly.");return;}
   throw e;
  }
 })));
}
function recoveryEnrollDialog(id){
 const proof=accountProofFields();
 showDialog("Create mailbox recovery proof",el("div","stack",el("div","notice",tr("This is separate from workspace MFA recovery codes. Store it offline. Creating a new proof replaces the previous one. A valid proof permits a human-reviewed request, not an automatic password reset.")),simpleForm(proof.fields,"Generate recovery proof",async()=>{
  const result=await request("mail/account/recovery/enroll",{grantId:id,...proof.values()});
  showDialog("Save recovery proof",el("div","stack",el("p","",tr("Save this secret now; it will not be shown again.")),el("div","codeblock",result.code),button("I have saved it",()=>modal.close(),{cls:"primary"})));
 })));
}
function recoveryRevokeDialog(id){
 const proof=accountProofFields();
 showDialog("Revoke mailbox recovery proof",el("div","stack",el("div","notice",tr("This invalidates the saved proof and cancels pending recovery requests. It does not change your mailbox password.")),simpleForm(proof.fields,"Revoke proof",async()=>{
  if(!confirm("Revoke the mailbox recovery proof and cancel pending recovery requests?"))return;
  await request("mail/account/recovery/revoke",{grantId:id,...proof.values()});
  modal.close();notify(tr("Recovery proof revoked."));accountCentreDialog();
 })));
}
function aliasRequestDialog(id){
 const proof=accountProofFields(),alias=field("Requested alias (same domain)","input",{type:"email",required:true});
 showDialog("Request an email alias",el("div","stack",el("div","notice",tr("This creates a review request only. It does not create forwarding or authorize sending from the alias.")),simpleForm([alias,...proof.fields],"Submit alias request",async()=>{await request("mail/account/alias",{grantId:id,alias:alias.node.value,...proof.values()});notify(tr("Alias request recorded."));await accountRequestsDialog(id);})));
}
async function accountRequestsDialog(id){
 try{
  const result=await request("mail/account/requests",{grantId:id}),content=el("div","stack");
  for(const row of result.items)content.append(el("div","status-row",el("div","spread",el("strong","",row.kind+" · "+row.target),el("span","pill",row.state)),el("small","muted",new Date(row.createdAt).toLocaleString()),row.kind==="alias"&&row.state==="pending"?button("Cancel request",async()=>{try{await request("mail/account/request/cancel",{grantId:id,id:row.id});accountRequestsDialog(id);}catch(e){notify(errorText(e));}}):null));
  if(!result.items.length)content.append(el("p","muted",tr("No account requests.")));
  showDialog("Account requests",content);
 }catch(e){notify(errorText(e));}
}


const utcInput=n=>new Date(n).toISOString().slice(0,16);
const utcValue=v=>Date.parse(v+":00Z");
const localDate=n=>Number.isFinite(n)?new Date(n).toLocaleString()+" ("+new Date(n).toISOString().slice(0,16).replace("T"," ")+" UTC)":"Date requires original calendar";
function groupwareError(e){
 const codes={dav_unavailable:"The MIAB DAV service rejected this request. Check the Nextcloud DAV endpoint and server logs.",dav_endpoint_not_found:"The MIAB server returned 404 for its Nextcloud DAV endpoint. Check the configured DAV path.",dav_method_rejected:"The MIAB server or its proxy rejected a DAV method (HTTP 405). Check PROPFIND and REPORT permissions.",dav_timeout:"The MIAB DAV service timed out. Check server load and Nextcloud/PHP health.",dav_rate_limited:"The MIAB DAV service is rate limiting requests. Retry after the limit resets.",dav_server_error:"MIAB Nextcloud returned a server error (HTTP 5xx). Check Nextcloud and PHP-FPM logs.",dav_transport_error:"The workspace could not complete the HTTPS connection to MIAB DAV. Check TLS, redirects, firewall and Worker egress.",dav_access_unavailable:"The MIAB DAV server rejected this mailbox login. Confirm the account can access Nextcloud and reconnect the mailbox if needed.",dav_test_not_authorized:"DAV is disabled or this mailbox is not the configured synthetic test account.",dav_write_disabled:"Calendar/contact writes are disabled in this pilot.",dav_conflict:"The remote object changed or already exists. Refresh before editing.",dav_write_unknown:"The remote write was not confirmed. Refresh and inspect MIAB; do not repeat blindly.",calendar_availability_unverified:"Recurring, all-day, floating-time or complex entries prevent safe availability verification.",booking_slot_unavailable:"This slot is no longer available. Refresh the booking page.",booking_slot_busy:"The calendar now contains an overlapping appointment.",booking_test_disabled:"Bookings are disabled for this mailbox."};
 return codes[e?.code]??errorText(e);
}
function gwSelect(items,selected){
 const f=field("Collection","select");for(const item of items){const opt=el("option","",item.name);opt.value=item.id;opt.selected=item.id===selected;f.node.append(opt);}return f;
}
async function groupwareDialog(kind,initial={}){
 if(!session)return;
 const calendar=kind==="calendar",mail=field("Mailbox","select");
 for(const m of session.mailboxes){const opt=el("option","",m.email);opt.value=m.id;opt.selected=m.id===(initial.grantId??selectedMailbox()?.id);mail.node.append(opt);}
 const area=el("div","stack"),body=el("div","stack",el("div","notice",calendar?"MIAB calendar · live DAV data. Complex or externally managed events are read-only in this pilot.":"MIAB address books · live DAV data. Existing complex or external cards are read-only in this pilot."),mail.wrap,area);
 showDialog(calendar?"Calendar":"Contacts",body);let generation=0;
 async function refreshCollections(){
  const run=++generation,id=mail.node.value;area.replaceChildren(el("p","muted",tr("Discovering MIAB collections…")));
  try{
   const {items}=await request("mail/groupware/collections",{grantId:id,kind});
   if(run!==generation||!area.isConnected)return;
   if(!items.length){area.replaceChildren(el("p","muted",tr("No accessible collections. Create one in your existing calendar or contacts client.")));return;}
   const collection=gwSelect(items,initial.collectionId),list=el("div","stack");
   const day=field("Start of 30-day view (UTC)","input",{type:"date",value:initial.day??new Date().toISOString().slice(0,10)});
   const search=field("Filter loaded contacts","input",{type:"search",placeholder:"Name or email"});
   let listRun=0,records=[];
   const args=()=>({grantId:id,kind,collectionId:collection.node.value,...(calendar?{start:Date.parse(day.node.value+"T00:00:00Z"),end:Date.parse(day.node.value+"T00:00:00Z")+30*86400000}:{})});
   function display(){
    if(!list.isConnected)return;
    const query=search.node.value.toLowerCase(),filtered=calendar?records:records.filter(x=>[x.name,x.email,x.phone,...x.emails].join(" ").toLowerCase().includes(query));
    list.replaceChildren();
    const ordered=calendar?[...filtered].sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)):filtered;
    for(const item of ordered){
     const tools=el("div","inline");
     if(hasFeature("davWrite")&&item.editable&&item.etag&&!(calendar&&item.description.startsWith("AiwaMail booking "))){
      tools.append(button("Edit",()=>groupwareEditor(kind,args(),item),{glyph:"pen"}),button("Delete",async()=>{
       if(!confirm("Delete this exact MIAB object?"))return;
       try{await request("mail/groupware/delete",{...args(),id:item.id,etag:item.etag});await refreshList();}catch(e){notify(groupwareError(e));}
      },{cls:"danger",glyph:"trash"}));
     }else tools.append(el("small","muted",tr("Read only")));
     if(!calendar&&item.email)tools.append(button("Copy email",async()=>{try{await navigator.clipboard.writeText(item.email);notify(tr("Email copied."));}catch{notify(tr("Select the address to copy."));}}));
     list.append(el("div","status-row",el("div","spread",el("strong","",calendar?item.summary||"(Untitled event)":item.name||"(Unnamed contact)"),calendar&&item.complex?el("span","pill",tr("Complex event")):null),calendar?el("p","muted",item.complex?(item.originalStart||"Unknown start")+" — "+(item.originalEnd||"Unknown end"):localDate(item.start)+" — "+localDate(item.end)):el("div","stack",item.emails.map(x=>el("p","",x)),el("p","muted",item.phone)),calendar?el("p","",item.location):null,calendar?el("div","body",item.description):null,tools));
    }
    if(!ordered.length)list.append(el("p","muted",tr("No records in this view.")));
   }
   async function refreshList(){
    const current=++listRun;list.replaceChildren(el("p","muted",tr("Loading live data…")));try{
     const response=await request("mail/groupware/list",args());
     if(run!==generation||current!==listRun||!list.isConnected)return;records=response.items;display();
    }catch(e){if(current===listRun&&list.isConnected)list.replaceChildren(el("p","error",groupwareError(e)));}
   }
   area.replaceChildren(collection.wrap,calendar?day.wrap:search.wrap,el("div","inline",hasFeature("davWrite")?button(calendar?"New event":"New contact",()=>groupwareEditor(kind,args()),{cls:"primary",glyph:"plus"}):null,button("Refresh",refreshList,{glyph:"refresh"}),calendar&&hasFeature("booking")?button("Bookings",bookingHostDialog):null),list);
   collection.node.addEventListener("change",refreshList);day.node.addEventListener("change",refreshList);search.node.addEventListener("input",display);await refreshList();
  }catch(e){if(run===generation&&area.isConnected)area.replaceChildren(el("p","error",groupwareError(e)));}
 }
 mail.node.addEventListener("change",refreshCollections);await refreshCollections();
}
function groupwareEditor(kind,args,item){
 const calendar=kind==="calendar",name=field(calendar?"Event title":"Full name","input",{required:true,maxlength:calendar?240:200,value:calendar?item?.summary??"":item?.name??""});
 const start=field("Start (UTC)","input",{type:"datetime-local",required:true,value:utcInput(item?.start??Math.ceil(Date.now()/900000)*900000)});
 const end=field("End (UTC)","input",{type:"datetime-local",required:true,value:utcInput(item?.end??Math.ceil(Date.now()/900000)*900000+1800000)});
 const location=field("Location","input",{maxlength:300,value:item?.location??""}),description=field("Description","textarea",{rows:4,maxlength:2000,value:item?.description??""});
 const email=field("Email","input",{type:"email",maxlength:254,value:item?.email??""}),phone=field("Phone","input",{maxlength:80,value:item?.phone??""});
 const operationId=newKey(),fields=calendar?[name,start,end,location,description]:[name,email,phone];
 let frozen=null;
 const status=el("p","notice",calendar?"Times are entered in UTC; the calendar view also displays your local time. This creates a calendar entry, not an invitation.":"This writes a simple vCard to MIAB. External cards are not rewritten.");
 const form=simpleForm(fields,item?"Save changes":"Create",async()=>{
  if(frozen){notify(tr("A write may already exist. Return to the collection and inspect it before retrying."));return;}
  const data=calendar?{summary:name.node.value,start:utcValue(start.node.value),end:utcValue(end.node.value),location:location.node.value,description:description.node.value}:{name:name.node.value,email:email.node.value,phone:phone.node.value};
  frozen={...args,item:data,...(item?{id:item.id,etag:item.etag}:{operationId})};
  try{await request("mail/groupware/"+(item?"update":"create"),frozen);notify(tr("Saved to MIAB."));groupwareDialog(kind,{grantId:args.grantId,collectionId:args.collectionId,day:calendar?new Date(data.start).toISOString().slice(0,10):undefined});}
  catch(e){status.textContent=groupwareError(e);if(e instanceof ApiError&&e.status<500&&e.code!=="dav_conflict")frozen=null;}
 });
 showDialog(calendar?"Calendar event":"Contact",el("div","stack",status,form,button("Back",()=>groupwareDialog(kind,{grantId:args.grantId,collectionId:args.collectionId}))));
}
async function bookingHostDialog(){
 if(!session)return;
 const id=primary()?.id;if(!id)return;
 const area=el("div","stack",el("p","muted",tr("Loading appointment requests…")));showDialog("Bookings",area);
 try{
  const [state,collections]=await Promise.all([request("mail/groupware/bookings/list",{grantId:id}),request("mail/groupware/collections",{grantId:id,kind:"calendar"})]);
  if(!area.isConnected)return;
  area.replaceChildren(el("div","notice",tr("Local booking pilot. Publish a checked set of candidate slots for 15 minutes; guests request an appointment, and you explicitly confirm against the live selected calendar. External clients can still race a calendar change. No automatic invitation email.")));
  const page=state.page;
  if(page){
   const link=location.origin+"/#booking="+page.id;
   area.append(el("div","status-row",el("strong","",page.title),el("small","muted",page.publishedUntil>Date.now()?"Request page published until "+localDate(page.publishedUntil):"Not currently published"),el("div","codeblock",link),button("Copy request link",async()=>{try{await navigator.clipboard.writeText(link);notify(tr("Copied local pilot link."));}catch{notify(tr("Select the link to copy."));}}),button("Unpublish",async()=>{try{await request("mail/groupware/bookings/unpublish",{grantId:id});bookingHostDialog();}catch(e){notify(groupwareError(e));}})));
  }
  const collection=gwSelect(collections.items,page?.calendarId),title=field("Booking page title","input",{required:true,maxlength:120,value:page?.title??"Book an appointment"});
  if(page)collection.node.disabled=true;
  const slots=field("Candidate slots (UTC, one per line: YYYY-MM-DD HH:mm,YYYY-MM-DD HH:mm)","textarea",{rows:5,required:true,placeholder:"2026-12-04 09:00,2026-12-04 09:30"});
  area.append(el("div","status-row",el("h3","",tr("Publish checked availability")),el("small","muted",tr("15–120 minute appointments on 15-minute boundaries, within 14 days. Up to 24 non-overlapping slots. One calendar per mailbox.")),simpleForm([title,collection,slots],"Publish slots",async()=>{
   const entries=slots.node.value.trim().split(/\r?\n/).map(line=>{const parts=line.split(",").map(x=>x.trim().replace(" ","T"));return {start:utcValue(parts[0]),end:utcValue(parts[1]??"")};});
   try{await request("mail/groupware/bookings/publish",{grantId:id,title:title.node.value,collectionId:collection.node.value,slots:entries});bookingHostDialog();}catch(e){notify(groupwareError(e));}
  })));
  area.append(el("h3","",tr("Appointment requests")));
  for(const row of state.items){
   const controls=el("div","inline");
   if(row.state==="pending"){
    controls.append(button("Confirm in MIAB",async()=>{if(!confirm("Check the live calendar and confirm this appointment?"))return;try{const data=await request("mail/groupware/bookings/confirm",{grantId:id,id:row.id});notify(data.state==="confirmed"?"Appointment added to MIAB. Contact the guest separately.":"Calendar write uncertain. Inspect MIAB before any further action.");bookingHostDialog();}catch(e){notify(groupwareError(e));}},{cls:"primary",disabled:!hasFeature("bookingConfirm")}),button("Decline",async()=>{try{await request("mail/groupware/bookings/decline",{grantId:id,id:row.id});bookingHostDialog();}catch(e){notify(groupwareError(e));}},{cls:"danger"}));
   }
   if(["confirming","unknown"].includes(row.state))controls.append(button("Verify existing calendar event",async()=>{try{const result=await request("mail/groupware/bookings/reconcile",{grantId:id,id:row.id});notify("Reconciliation: "+result.state);bookingHostDialog();}catch(e){notify(groupwareError(e));}}));
   area.append(el("div","status-row",el("div","spread",el("strong","",row.guest.name),el("span","pill",row.state)),el("p","",row.guest.email),el("small","muted",localDate(row.start)+" — "+localDate(row.end)),["confirming","unknown"].includes(row.state)?el("p","error","Inspect the calendar object "+row.id+".ics; do not retry blindly."):null,controls));
  }
  if(!state.items.length)area.append(el("p","muted",tr("No appointment requests.")));
 }catch(e){if(area.isConnected)area.replaceChildren(el("p","error",groupwareError(e)));}
}
async function guestBooking(pageId){
 app.replaceChildren();app.setAttribute("aria-busy","false");
 const main=el("main","login-side booking-guest",logo(),el("h1","",tr("Request an appointment")),el("div","notice",tr(location.hostname==="mail.aiwamediagroup.com"?"Your appointment request holds a candidate slot. The calendar owner must confirm before it is booked; no automatic invitation is sent.":location.hostname==="staging-mails.aiwamediagroup.com"?"Staging pilot only. Public bookings are not enabled; no invitation or email is sent.":"Local development only. Use fictional details. A request holds a candidate slot; it is not confirmed until the host checks the calendar. No email is sent.")));main.id="main";const home=el("a","muted",tr("Return to AiwaMail sign-in"));home.href="/";main.append(home);app.append(main);
 const area=el("div","stack"),receipt=field("Existing request receipt","input",{maxlength:32,autocomplete:"off",dir:"ltr"});
 main.append(area,el("div","sectionline",receipt.wrap,button("Check request status",async()=>{try{const data=await api("auth/booking/status",{pageId,idem:receipt.node.value.trim()});notify("Request status: "+data.state);}catch(e){notify(groupwareError(e));}}),button("Cancel pending request",async()=>{if(!confirm("Cancel this pending request?"))return;try{const data=await api("auth/booking/cancel",{pageId,idem:receipt.node.value.trim()});notify("Request status: "+data.state);}catch(e){notify(groupwareError(e));}},{cls:"danger"})));
 try{
  const page=await api("auth/booking/page",{pageId});if(!area.isConnected)return;
  const slot=field("Available appointment","select");
  for(const s of page.slots){const opt=el("option","",localDate(s.start)+" — "+localDate(s.end));opt.value=JSON.stringify(s);slot.node.append(opt);}
  if(!page.slots.length){area.append(el("h2","",page.title),el("p","muted",tr("No available slots.")));return;}
  const name=field("Your name","input",{required:true,maxlength:120}),email=field("Your email","input",{type:"email",required:true,maxlength:254}),idem=newKey();
  let frozen=null;const status=el("p","notice",tr("Keep your request receipt to check or cancel a pending request."));
  area.append(el("h2","",page.title),status,simpleForm([slot,name,email],"Request appointment",async()=>{
   if(!frozen){frozen={pageId,idem,...JSON.parse(slot.node.value),name:name.node.value,email:email.node.value};for(const f of [slot,name,email])f.node.disabled=true;receipt.node.value=idem;}
   try{const data=await api("auth/booking/request",frozen);status.textContent="Request "+data.state+". Receipt: "+idem;}
   catch(e){status.textContent=groupwareError(e)+" Keep the same receipt; do not submit another request blindly.";}
  }));
 }catch(e){area.replaceChildren(el("p","error",groupwareError(e)));}
}

async function intelligenceSettingsDialog(){
  try{
    const s=await getAiSettings();if(!session)return;
    const consent=field("Allow selected text to be processed by Groq","input",{type:"checkbox"});consent.node.checked=s.consent;
    const automatic=field("Automatically analyze opened messages (uses AI budget)","input",{type:"checkbox"});automatic.node.checked=s.autoAnalysis;
    consent.node.addEventListener("change",()=>{if(!consent.node.checked)automatic.node.checked=false;});
    const provider=field("Inference provider","select");for(const [v,label] of [["central","AiwaMail shared free Groq"],["personal","My own Groq API key"]]){const o=el("option","",label);o.value=v;o.selected=s.provider===v;provider.node.append(o);}
    const key=field("New Groq key (leave empty to retain)","input",{type:"password",autocomplete:"off"});
    const remove=field("Remove saved personal key","input",{type:"checkbox"});
    const charges=field("I accept possible charges on my personal Groq account","input",{type:"checkbox"});
    const pw=field("MIAB password (required for key changes or switching to personal mode)","input",{type:"password",autocomplete:"current-password"});
    const otp=field("Authenticator code if enabled","input",{maxlength:6,inputmode:"numeric",autocomplete:"one-time-code"});
    const recovery=field("Or MFA recovery code","input",{maxlength:32,autocomplete:"off"});
    const content=el("div","stack",aiDisclosure(),el("p","muted",s.enabled?"Synthetic AI test mode enabled.":"Operator has not enabled AI inference."),el("div","notice","Central key: "+(s.centralConfigured?"configured":"not configured")+" · Personal key: "+(s.hasPersonalKey?"saved":"not saved")+" · Rolling usage: "+s.usage.requests+"/"+s.limits.requests+" requests, "+s.usage.reserved+"/"+s.limits.reserved+" reserved units."),el("p","muted",tr("Personal keys may incur charges on your Groq account. AiwaMail never falls back to another key automatically.")));
    const fields=[consent,automatic,provider,key,remove,charges,pw,otp,recovery];
    content.append(simpleForm(fields,"Save preferences",async()=>{
      if(remove.node.checked&&provider.node.value==="personal")throw new ApiError("ai_key_required",400);
      const body={consent:consent.node.checked,autoAnalysis:consent.node.checked&&automatic.node.checked,provider:provider.node.value,acceptPersonalCharges:charges.node.checked,...(remove.node.checked?{key:null}:key.node.value?{key:key.node.value}:{}),password:pw.node.value,otp:otp.node.value,recoveryCode:recovery.node.value};
      await request("mail/ai/preferences",body);key.node.value="";pw.node.value="";otp.node.value="";recovery.node.value="";autoSeen.clear();autoResult=null;await getAiSettings();modal.close();render();notify(tr("Intelligence preferences saved."));
    }));
    showDialog("Intelligence settings",content);
  }catch(e){if(session)notify(aiError(e));}
}
async function intelligenceDialog(message){
  if(!session)return;
  const task=field("Task","select");
  for(const [v,label] of [["summary","Summarize"],["reply","Suggest a reply"],["translation","Translate"],["meeting","Extract meeting details"],["chat","Ask selected mail"]]){const o=el("option","",label);o.value=v;task.node.append(o);}
  const language=languageField(),question=field("Question or additional context","textarea",{rows:3,maxlength:500});
  const candidates=message?[message,...rows.filter(x=>messageKey(x)!==messageKey(message)).slice(0,11)]:rows.slice(0,12);
  const boxes=candidates.map((m,i)=>{const b=field((m.headers?.subject??"(No subject)")+" · "+(mailbox(m.grantId)?.email??"Mailbox"),"input",{type:"checkbox"});b.node.checked=!!message&&i===0;return {...b,message:m};});
  const result=el("div","ai-output"),error=el("p","error");error.setAttribute("role","alert");
  const confirm=field("I authorize sending these selected emails and instructions to Groq","input",{type:"checkbox"});
  const content=el("div","stack",aiDisclosure(),button("Intelligence settings",intelligenceSettingsDialog),task.wrap,language.wrap,question.wrap,el("h3","",tr("Select up to three loaded messages")),boxes.map(x=>x.wrap),confirm.wrap,error,result);
  const run=button("Generate",async()=>{if(run.disabled)return;const selected=boxes.filter(x=>x.node.checked);if(selected.length<1||selected.length>3||!confirm.node.checked){error.textContent="Select one to three messages and confirm the transfer.";return;}run.disabled=true;result.replaceChildren();error.textContent="";try{const data=await request("mail/ai/run",{task:task.node.value,language:language.node.value,question:question.node.value,sources:selected.map(x=>messageRef(x.message)),confirm:true});if(!result.isConnected)return;result.append(el("h3","",tr("AI suggestion")),el("div","body",data.text),el("small","muted",data.model+(data.truncated?" · Output truncated":"")+" · "+data.sourceCount+" sources"),button("Copy suggestion",async()=>{try{await navigator.clipboard.writeText(data.text);notify(tr("Copied."));}catch{notify(tr("Select the text to copy."));}}));}catch(e){error.textContent=aiError(e);}finally{run.disabled=false;}},{cls:"primary",glyph:"star"});
  content.append(run);showDialog("AiwaMail Intelligence",content);
}
function composeIntelligence(textNode,subjectNode,status){
  if(modal.querySelector(".compose-ai"))return;
  const panel=el("section","compose-ai ai-panel stack",aiDisclosure());
  const task=field("Writing task","select");for(const [v,label] of [["rewrite","Rewrite professionally"],["translation","Translate"]]){const o=el("option","",label);o.value=v;task.node.append(o);}
  const language=languageField(),out=el("div","ai-output"),err=el("p","error"),consent=field("Send this draft text to Groq","input",{type:"checkbox"});
  const generate=button("Generate suggestion",async()=>{
    if(generate.disabled||!consent.node.checked){err.textContent="Confirm sending the draft first.";return;}
    generate.disabled=true;out.replaceChildren();err.textContent="";
    try{const original=textNode.value;const response=await request("mail/ai/run",{task:task.node.value,language:language.node.value,text:original,confirm:true});if(!panel.isConnected)return;out.append(el("div","body",response.text),el("small","muted",response.truncated?"Output truncated; review carefully.":"Review before applying."),button("Apply to draft",()=>{if(textNode.disabled){notify(tr("A delivery operation is already queued."));return;}if(textNode.value!==original&&!confirm("Replace the changed draft with this suggestion?"))return;textNode.value=response.text;status.textContent="AI suggestion applied. Review before sending.";panel.remove();},{cls:"primary"}));}catch(e){err.textContent=aiError(e);}finally{generate.disabled=false;}
  },{glyph:"star"});
  panel.append(task.wrap,language.wrap,consent.wrap,generate,err,out,button("Close assistant",()=>panel.remove()));status.after(panel);
}
async function maybeAnalyze(m,run,ticket){
  if(!hasFeature("ai")||autoBusy||autoSeen.has(messageKey(m)))return;
  autoBusy=true;
  try{
    // Query settings only once per session; opt-in is explicit and server revalidated.
    const s=aiSettings??await getAiSettings();
    if(!s.enabled||!s.consent||!s.autoAnalysis||ticket!==epoch||run!==readerSeq||!navigator.onLine||document.visibilityState!=="visible")return;
    if(autoSeen.size>=100)return;autoSeen.add(messageKey(m));
    const result=await request("mail/ai/run",{task:"auto",sources:[messageRef(m)],confirm:true});
    if(ticket===epoch&&run===readerSeq){autoResult={key:messageKey(m),text:result.text};render();}
  }catch{/* Automatic analysis never blocks mail or retries provider calls. */}
  finally{if(ticket===epoch)autoBusy=false;}
}

async function installApp(){if(installEvent){const event=installEvent;installEvent=null;await event.prompt();await event.userChoice;}else showDialog("Install app",el("div","stack",el("p","",tr("On supported browsers, use the browser's Install app option. On iPhone/iPad, open Safari Share and choose Add to Home Screen. Offline mode never stores your email."))));}
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installEvent=e;});window.addEventListener("appinstalled",()=>{installEvent=null;notify(tr("AiwaMail installed."));});
window.addEventListener("offline",()=>notify(tr("Offline. Mail is not synchronized.")));
window.addEventListener("online",()=>notify(tr("Connected. Refresh when ready.")));
window.addEventListener("pagehide",()=>{wipe();app.replaceChildren();});
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
const SHORTCUTS=[["c","Compose"],["j","Next message"],["k","Previous message"],["r","Reply"],["f","Forward"],["s","Star or unstar"],["#","Move to Trash"],["/","Search"],["?","Show shortcuts"]];
function shortcutsDialog(){showDialog("Keyboard shortcuts",el("dl","keys",SHORTCUTS.map(([key,label])=>el("div","",el("dt","",el("kbd","",key)),el("dd","",tr(label))))));}
function step(delta){const shown=visibleRows();if(!shown.length)return;const at=shown.findIndex(m=>messageKey(m)===selectedKey),next=shown[at<0?0:!opened?at:Math.min(shown.length-1,Math.max(0,at+delta))];if(opened&&messageKey(next)===messageKey(opened))return;openMessage(next);document.querySelector(".mailrow.selected")?.scrollIntoView({block:"nearest"});}
document.addEventListener("keydown",e=>{
  if(!session||modal.open||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.target.closest?.("input,textarea,select,[contenteditable]"))return;
  const ready=opened&&detail&&!readerLoading;
  const action={c:()=>composeDialog(),j:()=>step(1),k:()=>step(-1),r:ready&&(()=>reply("reply")),f:ready&&(()=>reply("forward")),s:ready&&(()=>flag("starred",!opened.starred)),"#":ready&&trash,"/":()=>document.querySelector(".top .search input")?.focus(),"?":shortcutsDialog}[e.key];
  if(!action||(e.repeat&&e.key!=="j"&&e.key!=="k"))return;e.preventDefault();action();
});
window.addEventListener("beforeunload",e=>{if(session&&(trashQueue.size||(modal.open&&composeDirty()))){e.preventDefault();e.returnValue="";}});
let lastInteraction=Date.now();for(const type of ["pointerdown","keydown"])window.addEventListener(type,()=>{lastInteraction=Date.now();},{passive:true});
window.addEventListener("storage",e=>{if(e.key==="aw-signout-pending"&&e.newValue==="yes"){wipe();logoutUnconfirmed=true;renderLogin("Sign-out requested in another tab.");}else if(e.key==="aw-signout-pending"&&e.newValue==="no"&&logoutUnconfirmed){logoutUnconfirmed=false;renderLogin("Signed out in another tab.");}});
setInterval(()=>{if(session&&navigator.onLine&&document.visibilityState==="visible"&&Date.now()-lastInteraction<300000&&!modal.open&&!loading&&!opened&&!term&&session.mailboxes.length<=4&&Date.now()-lastSync>=pollDelay)load(true);},30000);
if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
(async()=>{const booking=/^#booking=([a-f0-9]{32})$/.exec(location.hash);if(booking){await guestBooking(booking[1]);return;}if(logoutUnconfirmed){renderLogin("Sign-out is pending. Reconnect and retry.");return;}const ticket=epoch;try{const next=await api("auth/session");if(ticket!==epoch)return;syncSession(next);render();await load(true);}catch(e){if(ticket===epoch)renderLogin(e instanceof ApiError&&e.status===401?"":errorText(e));}})();
