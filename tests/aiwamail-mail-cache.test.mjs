import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {makeKeys} from "../src/aiwamail/auth/crypto.mjs";
import {mailCache} from "../src/aiwamail/mail/cache.mjs";
function dbFixture(t){
  const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());
  sqlite.exec("PRAGMA foreign_keys=ON");
  for(const name of ["0001_auth.sql","0002_mail_cache.sql"])sqlite.exec(readFileSync(new URL("../src/aiwamail/auth/migrations/"+name,import.meta.url),"utf8"));
  const db={prepare(sql){return {bind(...params){return {async first(){return sqlite.prepare(sql).get(...params)??null},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...params).changes)}}}}}}}};
  function grant(id,account="a",session="s"){
    sqlite.prepare("INSERT OR IGNORE INTO aw_accounts(id,primary_email,created_at) VALUES(?,?,0)").run(account,account+"@example.com");
    sqlite.prepare("INSERT OR IGNORE INTO aw_sessions(id,account_id,token_hash,epoch,created_at,expires_at) VALUES(?,?,?,0,0,999999999)").run(session,account,session+"hash");
    sqlite.prepare("INSERT INTO aw_grants(id,session_id,email,credential,is_primary,created_at) VALUES(?,?,?,'fake',0,0)").run(id,session,id+"@example.com");
    return {grantId:id,email:id+"@example.com",accountId:account,sessionId:session};
  }
  return {db,sqlite,grant};
}
test("encrypted cache is revision and grant scoped, expires and cascades on revocation",async t=>{
  const {db,sqlite,grant}=dbFixture(t),keys=await makeKeys("ab".repeat(32));let clock=10000;
  const cache=mailCache(db,keys,()=>clock),a=grant("g1"),b=grant("g2","b","s2");
  const rev={uidValidity:1,uidNext:20,modseq:"10",limit:10},data={items:[{subject:"private data"}]};
  await cache.put(a,rev,data);
  assert.deepEqual(await cache.get(a,rev),data);
  assert.equal(await cache.get(b,rev),null);
  assert.equal(await cache.get(a,{...rev,modseq:"11"}),null);
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM aw_mail_cache").all()).includes("private data"));
  const row=sqlite.prepare("SELECT * FROM aw_mail_cache WHERE grant_id=?").get(a.grantId);
  sqlite.prepare("INSERT INTO aw_mail_cache(grant_id,fingerprint,envelope,expires_at) VALUES(?,?,?,?)").run(b.grantId,row.fingerprint,row.envelope,row.expires_at);
  assert.equal(await cache.get(b,rev),null);
  clock+=60001;assert.equal(await cache.get(a,rev),null);
  sqlite.prepare("DELETE FROM aw_sessions WHERE id=?").run(a.sessionId);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_mail_cache WHERE grant_id=?").get(a.grantId).n,0);
  await cache.put(a,rev,data);assert.equal(await cache.get(a,rev),null);
});
test("cache global admission cap and oversized payloads",async t=>{
  const {db,sqlite,grant}=dbFixture(t),keys=await makeKeys("ab".repeat(32)),cache=mailCache(db,keys,()=>10000);
  const rev={uidValidity:1};
  for(let i=0;i<257;i++)await cache.put(grant("g"+i),rev,{items:[]});
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM aw_mail_cache").get().n,256);
  const a={grantId:"g0",email:"g0@example.com",accountId:"a",sessionId:"s"};
  await cache.put(a,rev,{text:"x".repeat(40000)});
  assert.deepEqual(await cache.get(a,rev),{items:[]});
  await cache.put(a,rev,{items:[1]});assert.deepEqual(await cache.get(a,rev),{items:[1]});
});
