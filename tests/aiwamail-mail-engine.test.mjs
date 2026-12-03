import test from "node:test";
import assert from "node:assert/strict";
import {makeMailBackend} from "../src/aiwamail/mail/imap.mjs";
import {mailService} from "../src/aiwamail/mail/service.mjs";
import {AuthError} from "../src/aiwamail/auth/service.mjs";
import {page,ref,folder,encodeFolderName,decodeFolderName} from "../src/aiwamail/mail/contract.mjs";
import {draftMime,parseMessage} from "../src/aiwamail/mail/mime.mjs";

const grant={grantId:"a".repeat(32),email:"alice@example.com",password:"secret",sessionId:"s",accountId:"a"};
const other={...grant,grantId:"b".repeat(32),email:"bob@example.com"};
const enc=new TextEncoder(),dec=new TextDecoder();
const raw="Subject: Sample\r\nFrom: sender@example.com\r\n\r\nHello\r\n";
function fixture({validity=7,deny=false,dropWrite=false,move=true,omit=false,wrongUid=false}={}){
  const cmds=[];let seen=false,removed=false,appendTag=null,closed=0;
  const header="Subject: Sample\r\nFrom: sender@example.com\r\n\r\n";
  function connect(address,opts){
    assert.deepEqual(address,{hostname:"box.example.com",port:993});assert.equal(opts.secureTransport,"on");
    let controller;
    const readable=new ReadableStream({start(c){controller=c;}});
    function emit(s){const bytes=enc.encode(s);controller.enqueue(bytes.slice(0,3));if(bytes.length>3)controller.enqueue(bytes.slice(3));}
    emit("* OK ready\r\n");
    const writable=new WritableStream({write(bytes){
      const s=dec.decode(bytes);cmds.push(s);
      if(appendTag){emit(appendTag+" OK append\r\n");appendTag=null;return;}
      const m=/^([A-Z]\d+) (.*)\r\n$/s.exec(s);assert.ok(m);
      const [,tag,cmd]=m;const ok=()=>emit(tag+" OK done\r\n");
      if(cmd.startsWith("LOGIN")){if(deny)emit(tag+" NO private secret\r\n");else ok();}
      else if(cmd==="CAPABILITY"){emit("* CAPABILITY IMAP4rev1 "+(move?"MOVE ":"")+"SPECIAL-USE\r\n");ok();}
      else if(cmd.startsWith("LIST")){emit('* LIST () "/" "INBOX"\r\n* LIST (\\Trash) "/" "Trash"\r\n* LIST (\\Drafts) "/" "Drafts"\r\n* LIST () "/" "Projects"\r\n');ok();}
      else if(cmd.startsWith("EXAMINE")||cmd.startsWith("SELECT")){emit("* 3 EXISTS\r\n* OK [UIDVALIDITY "+validity+"] id\r\n* OK [UIDNEXT 301] next\r\n* OK [HIGHESTMODSEQ 25] rev\r\n");ok();}
      else if(cmd.startsWith("UID SEARCH")){emit(cmd.includes("173:300")?"* SEARCH 180 299 300\r\n":"* SEARCH\r\n");ok();}
      else if(cmd.includes("HEADER.FIELDS")){
        if(!omit){const uids=cmd.split(" ")[2].split(",");
          for(const uid of uids)emit("* 1 FETCH (UID "+(wrongUid?"1":uid)+" FLAGS (\\Seen) INTERNALDATE \" 2-Dec-2026 10:00:00 +0000\" RFC822.SIZE 52 BODY[HEADER.FIELDS (SUBJECT FROM TO DATE MESSAGE-ID REFERENCES IN-REPLY-TO)]<0> {"+enc.encode(header).length+"}\r\n"+header+")\r\n");}
        ok();
      }
      else if(cmd.includes("BODY.PEEK[]")){emit("* 1 FETCH (BODY[] {"+enc.encode(raw).length+"}\r\n"+raw+" UID 300)\r\n");ok();}
      else if(cmd.includes("RFC822.SIZE")){emit("* 1 FETCH (UID 300 RFC822.SIZE "+enc.encode(raw).length+")\r\n");ok();}
      else if(cmd.startsWith("UID FETCH")){if(!removed)emit("* 1 FETCH (UID 300 FLAGS ("+(seen?"\\Seen":"")+"))\r\n");ok();}
      else if(cmd.startsWith("UID STORE")){seen=true;if(dropWrite)controller.close();else ok();}
      else if(cmd.startsWith("UID MOVE")){removed=true;ok();}
      else if(cmd.startsWith("UID COPY")||cmd.startsWith("CREATE")||cmd.startsWith("RENAME"))ok();
      else if(cmd.startsWith("APPEND")){appendTag=tag;emit("+ continue\r\n");}
      else assert.fail("unexpected "+cmd);
    }});
    return {readable,writable,opened:Promise.resolve(),closed:Promise.resolve(),async close(){closed++;try{controller.close();}catch{}}};
  }
  return {backend:makeMailBackend(connect,"box.example.com"),cmds,get closed(){return closed;}};
}
const request={grantId:grant.grantId,folder:"INBOX",uid:300,uidValidity:7};
const query={grantId:grant.grantId,folder:"INBOX",limit:2,cursor:null};
const denied=(p,code)=>assert.rejects(p,e=>e instanceof AuthError&&e.code===code);
test("wire identifiers, search and folder names cannot inject IMAP commands",()=>{
  assert.throws(()=>folder("INBOX\r\nLOGOUT"));
  assert.throws(()=>ref({...request,uid:"1:*"}));
  assert.throws(()=>ref({...request,folder:undefined}));
  assert.throws(()=>page({...query,cursor:{uidValidity:7,before:0}}));
  assert.equal(decodeFolderName(encodeFolderName("العربية & 日本語")),"العربية & 日本語");
});
test("bounded newest UID window and next cursor preserve pagination without all-mailbox search",async()=>{
  const f=fixture();
  const result=await f.backend.listing(grant,query);
  assert.deepEqual(result.items.map(x=>x.uid),[300,299]);
  assert.deepEqual(result.nextCursor,{uidValidity:7,before:299});
  assert.equal(result.items[0].headers.subject,"Sample");
  assert.equal(result.items[0].receivedAt,Date.UTC(2026,11,2,10));
  assert.ok(f.cmds.some(s=>s.includes("UID SEARCH UID 173:300")));
  assert.ok(f.cmds.some(s=>s.includes("BODY.PEEK")));
  assert.equal(f.closed,1);
  const empty=await f.backend.listing(grant,{...query,cursor:{uidValidity:7,before:20}});
  assert.deepEqual(empty.items,[]);assert.equal(empty.nextCursor,null);
});
test("UIDVALIDITY mismatch stops reads and writes before fetching or mutating",async()=>{
  const f=fixture({validity:8});
  await denied(f.backend.raw(grant,request),"uidvalidity_changed");
  await denied(f.backend.change(grant,{...request,flag:"\\Seen",value:true},"flag",async()=>assert.fail()),"uidvalidity_changed");
  assert.ok(!f.cmds.some(x=>x.includes("UID FETCH")||x.includes("UID STORE")));
});
test("concurrent expunge or unexpected UID never substitutes another message",async()=>{
  for(const opts of [{omit:true},{wrongUid:true}]){
    const f=fixture(opts),result=await f.backend.listing(grant,query);
    assert.deepEqual(result.items,[]);assert.equal(result.nextCursor.before,299);
  }
});
test("raw MIME PEEK associates literal with matching UID even when UID follows literal",async()=>{
  const f=fixture();const bytes=await f.backend.raw(grant,request);
  assert.equal(dec.decode(bytes),raw);
  assert.ok(f.cmds.some(x=>x.includes("BODY.PEEK[]")));
});
test("flag writes require authorization and verify result; lost response never auto-retries",async()=>{
  const f=fixture();let authorized=0;
  await f.backend.change(grant,{...request,flag:"\\Seen",value:true},"flag",async()=>authorized++);
  assert.equal(authorized,1);
  assert.equal(f.cmds.filter(s=>s.includes("UID STORE")).length,1);
  const lost=fixture({dropWrite:true});
  await denied(lost.backend.change(grant,{...request,flag:"\\Seen",value:true},"flag",async()=>{}),"mutation_outcome_unknown");
  assert.equal(lost.cmds.filter(s=>s.includes("UID STORE")).length,1);
  const deniedWrite=fixture();
  await denied(deniedWrite.backend.change(grant,{...request,flag:"\\Seen",value:true},"flag",async()=>{throw new AuthError("not_found",404);}),"not_found");
  assert.ok(!deniedWrite.cmds.some(s=>s.includes("UID STORE")));
});
test("trash uses UID MOVE only, never global EXPUNGE; unsupported MOVE fails closed",async()=>{
  const f=fixture();
  await f.backend.change(grant,request,"trash",async()=>{});
  assert.ok(f.cmds.some(s=>s.includes('UID MOVE 300 "Trash"')));
  assert.ok(!f.cmds.some(s=>s.includes("EXPUNGE")||s.includes("\\Deleted")));
  const no=fixture({move:false});await denied(no.backend.change(grant,request,"trash",async()=>{}),"move_not_supported");
});
test("conditional cache requires fresh selection and matching revision; search bypasses it",async()=>{
  const f=fixture();let stored;
  const cache={get:async()=>stored,put:async(g,k,v)=>{stored=v;}};
  const first=await f.backend.listing(grant,query,cache);
  assert.equal(first.cached,false);assert.ok(stored);
  const second=await f.backend.listing(grant,query,cache);
  assert.equal(second.cached,true);assert.equal(f.cmds.filter(s=>s.includes("UID SEARCH")).length,1);
  await f.backend.listing(grant,{...query,term:"invoice"},cache);
  assert.equal(f.cmds.filter(s=>s.includes("UID SEARCH")).length,2);
});
test("draft uses verified From, encoded subject, bounded text and Draft APPEND only",async()=>{
  const text=draftMime(grant,{to:["client@example.com"],subject:"مرحبا",text:"hello",from:"evil@example.com"},"abc",new Date(0));
  assert.match(text,/^From: alice@example.com\r\n/);assert.ok(text.includes("=?UTF-8?B?"));
  assert.throws(()=>draftMime(grant,{to:["client@example.com"],subject:"x\r\nBcc: bad",text:"hi"},"abc"));
  assert.throws(()=>draftMime(grant,{to:[],subject:"x",text:"hi",parentMessageId:"<id@example.com>\n"},"abc"));
  const f=fixture();await f.backend.appendDraft(grant,text,async()=>{});
  assert.ok(f.cmds.some(s=>s.includes('APPEND "Drafts" (\\Draft \\Seen)')));
  assert.ok(!f.cmds.some(s=>s.includes("SMTP")));
});
test("mail API rejects foreign grants before sockets or cache writes; unified handles partial failures",async()=>{
  const calls=[],revoked=[],cacheWrites=[];
  const auth={info:async()=>({mailboxes:[{id:grant.grantId},{id:other.grantId}]}),withMailbox:async(token,id,op)=>{
    if(token!=="allowed"||![grant.grantId,other.grantId].includes(id))throw new AuthError("not_found",404);
    calls.push(id);return op(id===grant.grantId?grant:other);
  },assertGrant:async()=>{},invalidateGrant:async(t,id)=>revoked.push(id)};
  const backend={listing:async(g)=>{if(g===other)throw new AuthError("mail_server_unavailable",503);return {items:[{grantId:g.grantId,uid:300,receivedAt:1}],nextCursor:null};},change:async()=>assert.fail()};
  const service=mailService({auth,backend,cache:{invalidate:async id=>cacheWrites.push(id)},parser:async()=>({attachments:[]})});
  await denied(service.dispatch("/flag","allowed",{...request,grantId:"c".repeat(32),flag:"seen",value:true}),"not_found");
  assert.equal(cacheWrites.length,0);assert.equal(calls.length,0);
  await denied(service.dispatch("/unified","allowed",{grants:[{grantId:"c".repeat(32)}]}),"not_found");
  assert.equal(calls.length,0);
  const response=await service.dispatch("/unified","allowed",{});
  assert.equal(response.items.length,1);assert.equal(response.mailboxes[1].error,"mail_server_unavailable");
});
test("remote login denial is mapped to a scoped reauthentication requirement",async()=>{
  const f=fixture({deny:true});await denied(f.backend.folders(grant),"mailbox_reauth_required");assert.equal(f.closed,1);
});
test("MIME API bounds untrusted HTML for the isolated reader; hostile shape rejected",async()=>{
  const result=await parseMessage(enc.encode(raw),async()=>({subject:"Sample",text:"hello",html:"<script>bad()</script>",attachments:[{filename:"file.html",mimeType:"text/html",content:enc.encode("payload")}]}));
  assert.equal(result.text,"hello");assert.equal(result.htmlAvailable,true);assert.equal(result.html,"<script>bad()</script>");assert.equal(result.attachments[0].size,7);
  await denied(parseMessage(enc.encode("x".repeat(34000)+"\r\n\r\n"),async()=>assert.fail()),"mime_limit");
});
