import test from "node:test";
import assert from "node:assert/strict";
import { runProbe,validateConfig,equalToken } from "../spikes/miab/protocol.mjs";
const config=validateConfig({MIAB_TEST_HOST:"box.example.com",MIAB_TEST_EMAIL:"synthetic@example.com",MIAB_TEST_PASSWORD:'test"\\password',MIAB_PROBE_TOKEN:"x".repeat(32),MIAB_ALLOW_TEST_SEND:"yes"});
const id="a".repeat(32);
const enc=new TextEncoder(),dec=new TextDecoder();
function fixture({dropAfterData=false,rejectLogin=false,oversized=false,existing=false}={}) {
  const commands=[],ports=[],closed=[];
  let copies=0,mode="",data=false,appending=false;
  function connect(addr,opts) {
    ports.push(addr.port);assert.equal(addr.hostname,config.host);assert.equal(opts.secureTransport,"on");
    let controller;
    const stream=new ReadableStream({start(c){controller=c;}});
    const emit=s=>{const b=enc.encode(s); const n=Math.min(3,b.length);controller.enqueue(b.slice(0,n));if(n<b.length)controller.enqueue(b.slice(n));};
    emit(addr.port===993?"* OK ready\r\n":"220 ready\r\n");
    return {readable:stream,writable:new WritableStream({write(bytes){
      const s=dec.decode(bytes);commands.push(s);
      if(addr.port===465){
        if(data){data=false;if(dropAfterData)controller.close();else emit("250 accepted\r\n");}
        else if(s.startsWith("EHLO"))emit("250-box\r\n250 AUTH PLAIN\r\n");
        else if(s.startsWith("AUTH"))emit("235 authenticated\r\n");
        else if(s==="DATA\r\n"){data=true;emit("354 go\r\n");}
        else emit("250 ok\r\n");
        return;
      }
      if(appending){const tag=appending;appending=false;copies++;emit(tag+" OK append\r\n");return;}
      const [tag,cmd]=s.split(/ (.*)/s);
      const ok=()=>emit(tag+" OK done\r\n");
      if(cmd.startsWith("LOGIN")){if(rejectLogin)emit(tag+" NO secret echoed\r\n");else ok();}
      else if(cmd.startsWith("CAPABILITY")){emit("* CAPABILITY IMAP4rev1 SPECIAL-USE\r\n");ok();}
      else if(cmd.startsWith("LIST")){emit('* LIST (\\Sent) "/" "Sent"\r\n* LIST () "/" INBOX\r\n');ok();}
      else if(cmd.startsWith("EXAMINE")){mode=cmd.includes("Sent")?"sent":"inbox";emit("* 1 EXISTS\r\n* OK [UIDVALIDITY 44] stable\r\n");ok();}
      else if(cmd.startsWith("FETCH")){emit(oversized?"* 1 FETCH (UID 9 BODY[]<0> {999999}\r\n":"* 1 FETCH (UID 9 RFC822.SIZE 4 BODY[]<0> {4}\r\nabcd)\r\n");ok();}
      else if(cmd.startsWith("UID SEARCH")){emit("* SEARCH"+((mode==="sent"&&(copies||existing))?" 9":"")+"\r\n");ok();}
      else if(cmd.startsWith("APPEND")){appending=tag;emit("+ go\r\n");}
      else throw Error("unexpected");
    }}),opened:Promise.resolve(),closed:Promise.resolve(),async close(){closed.push(addr.port);try{controller.close();}catch{}}};
  }
  return {connect,commands,ports,closed,get copies(){return copies;}};
}
test("configuration rejects injection, private-looking hosts and short secrets",()=>{
  for(const MIAB_TEST_HOST of ["127.0.0.1","https://box.example.com","box.local","box.example.com\r\n","box.example.com\n"])assert.throws(()=>validateConfig({MIAB_TEST_HOST,MIAB_TEST_EMAIL:config.email,MIAB_TEST_PASSWORD:config.password,MIAB_PROBE_TOKEN:config.token}));
  for(const bad of [{MIAB_TEST_EMAIL:config.email+"\n"},{MIAB_TEST_PASSWORD:config.password+"\n"},{MIAB_PROBE_TOKEN:config.token+"\n"}])assert.throws(()=>validateConfig({MIAB_TEST_HOST:config.host,MIAB_TEST_EMAIL:config.email,MIAB_TEST_PASSWORD:config.password,MIAB_PROBE_TOKEN:config.token,...bad}));
  assert.equal(equalToken("abcd","abce"),false);assert.equal(equalToken("abcd","abcd"),true);
});
test("read-only check uses TLS, fragmented replies and PEEK, never sends",async()=>{
  const f=fixture(),r=await runProbe(f.connect,config);
  assert.equal(r.imap,"ok");assert.equal(r.smtp,"ok");assert.equal(r.delivery,"not_requested");assert.deepEqual(r.sample,{uid:9,bytes:4});
  assert.deepEqual(f.ports,[993,465]);assert.equal(f.closed.length,2);
  assert.ok(f.commands.some(s=>s.includes("BODY.PEEK")));
  assert.ok(!f.commands.some(s=>s.startsWith("MAIL FROM")));
  assert.ok(!JSON.stringify(r).includes(config.password));
});
test("self-send reconciles exactly one Sent copy",async()=>{
  const f=fixture(),r=await runProbe(f.connect,config,{send:true,id});
  assert.equal(r.delivery,"accepted");assert.equal(r.sentCopy,"verified");assert.equal(f.copies,1);
  assert.ok(f.commands.includes("RCPT TO:<synthetic@example.com>\r\n"));
});
test("lost DATA reply is unknown and never retried or appended",async()=>{
  const f=fixture({dropAfterData:true}),r=await runProbe(f.connect,config,{send:true,id});
  assert.equal(r.delivery,"unknown");assert.equal(f.copies,0);assert.equal(f.commands.filter(s=>s==="DATA\r\n").length,1);
});
test("existing ID prevents send; disabled send prevents mutation",async()=>{
  for(const [f,c] of [[fixture({existing:true}),config],[fixture(),{...config,allowSend:false}]]){
    const r=await runProbe(f.connect,c,{send:true,id});assert.ok(r.error);assert.ok(!f.commands.some(s=>s.startsWith("MAIL FROM")));
  }
});
test("auth failure sanitized and oversized literals bounded",async()=>{
  for(const options of [{rejectLogin:true},{oversized:true}]){
    const f=fixture(options),r=await runProbe(f.connect,config);assert.equal(r.imap,"failed");assert.equal(r.smtp,"not_tested");assert.ok(!JSON.stringify(r).includes("secret echoed"));assert.equal(f.closed.length,1);
  }
});

test("malformed test ID cannot reach SMTP envelope",async()=>{
  const f=fixture(),r=await runProbe(f.connect,config,{send:true,id:id+"\n"});
  assert.equal(r.error.code,"test_send_not_authorized");assert.ok(!f.commands.some(s=>s.startsWith("MAIL FROM")));
});
