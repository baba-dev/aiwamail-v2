import test from "node:test";
import assert from "node:assert/strict";
import {normalizeText,filterRows,mentionsAttachment,findCode,parseContacts,suggestContacts,insertSignature,deferred} from "../src/aiwamail/auth/public/ux-logic.mjs";

test("search folding covers case and Arabic letter variants",()=>{
  assert.equal(normalizeText("Éxample"),"example");
  assert.equal(normalizeText("أَحْمَد"),normalizeText("احمد"));
  assert.equal(normalizeText("فاتورة"),normalizeText("فاتوره"));
});
test("loaded rows filter by state and text",()=>{
  const rows=[{seen:false,starred:false,headers:{from:"أحمد <a@x.com>",subject:"فاتورة"}},{seen:true,starred:true,headers:{from:"Maya <m@x.com>",subject:"Plan"}}];
  assert.equal(filterRows(rows,"unread","").length,1);
  assert.equal(filterRows(rows,"starred","")[0],rows[1]);
  assert.equal(filterRows(rows,"all","احمد")[0],rows[0]);
  assert.equal(filterRows(rows,"unread","maya").length,0);
});
test("attachment mention ignores quoted text and signatures",()=>{
  assert.equal(mentionsAttachment("","I've attached the report"),true);
  assert.equal(mentionsAttachment("","Please find enclosed."),true);
  assert.equal(mentionsAttachment("","تجدون المرفقات أدناه"),true);
  assert.equal(mentionsAttachment("","مرفق التقرير"),true);
  assert.equal(mentionsAttachment("","Thanks\n> see attached"),false);
  assert.equal(mentionsAttachment("","Thanks\n\n-- \nAttachments are scanned"),false);
  assert.equal(mentionsAttachment("Re: attached file","Thanks"),false);
  assert.equal(mentionsAttachment("","See you Monday"),false);
});
test("verification codes need a nearby keyword",()=>{
  assert.equal(findCode("Your verification code","482913"),"482913");
  assert.equal(findCode("","Use OTP 4821 to continue"),"4821");
  assert.equal(findCode("","123-456 is your login code"),"123456");
  assert.equal(findCode("","رمز التحقق: ٤٨٢٩١٣"),"482913");
  assert.equal(findCode("","Invoice 482913 total due"),null);
  assert.equal(findCode("","Zip code 2026 report"),null);
  assert.equal(findCode("","Your code of conduct, updated 2026"),null);
});
test("contacts are parsed, deduplicated and exclude own addresses",()=>{
  const list=parseContacts(['"Doe, Jane" <Jane@x.com>, bob@y.com',{name:"Jane",address:"jane@x.com"},"me@z.com"],["me@z.com"]);
  assert.deepEqual(list.map(c=>c.address),["jane@x.com","bob@y.com"]);
  assert.equal(list[0].name,"Doe, Jane");
  assert.equal(suggestContacts(list,"jan","")[0].address,"jane@x.com");
  assert.equal(suggestContacts(list,"jan","jane@x.com, jan").length,0);
  assert.equal(suggestContacts(list,"","").length,0);
});
test("signature goes above quoted text and is not doubled",()=>{
  assert.equal(insertSignature("","Sam",""),"\n\n-- \nSam");
  assert.equal(insertSignature("Hi\n\n> old","Sam","\n\n> old"),"Hi\n\n-- \nSam\n\n> old");
  assert.equal(insertSignature("Hi\n\n-- \nSam","Sam",""),"Hi\n\n-- \nSam");
  assert.equal(insertSignature("Hi","",""),"Hi");
});
test("deferred actions commit once, or never after undo or cancel",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let a=0,b=0,c=0;const queue=deferred();
  queue.add(()=>a++,5000);const undo=queue.add(()=>b++,5000);
  undo.cancel();t.mock.timers.tick(5000);assert.deepEqual([a,b,queue.size],[1,0,0]);
  queue.add(()=>c++,5000);queue.clear();t.mock.timers.tick(5000);assert.equal(c,0);
});
