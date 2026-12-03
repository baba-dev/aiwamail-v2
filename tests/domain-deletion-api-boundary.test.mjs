// Regression for the real legacy admin route: no undefined response and no unauthorized mutations.
import assert from "node:assert/strict";
import test,{after} from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {build} from "esbuild";
const root=join(dirname(fileURLToPath(import.meta.url)),"..");
const dir=mkdtempSync(join(root,"tests",".tmp-domain-deletion-api-"));
after(()=>rmSync(dir,{recursive:true,force:true}));
const mocks={
 "next/server":"export const NextResponse={json:(body,init)=>Response.json(body,init)};",
 "@/lib/api/admin-auth":"export async function authenticateAdminApiKey(env,request,scope){globalThis.__domainApiCalls.push(['auth',scope]);return globalThis.__domainApiAuth;}",
 "@/lib/cloudflare":"export const getEnv=()=>({});",
 "@/lib/domains/service":"export async function getDomainForUser(env,user,id){globalThis.__domainApiCalls.push(['domain',user,id]);return globalThis.__domainApiDomain;}",
 "@/lib/domains/deletion":"export async function getDomainDeletionPreview(env,domain){globalThis.__domainApiCalls.push(['preview',domain.id]);return {mailboxes:[]};} export async function cancelDomainDeletion(env,domain,user){globalThis.__domainApiCalls.push(['cancel',domain.id,user]);if(globalThis.__domainApiFail)throw Error('conflict');}",
 "@/lib/domains/deletion-response":"export const deletionErrorResponse=()=>Response.json({error:'conflict'},{status:409});"
};
await build({entryPoints:[join(root,"src/app/api/v1/domains/[id]/deletion/route.ts")],outfile:join(dir,"route.mjs"),bundle:true,platform:"node",format:"esm",logLevel:"silent",plugins:[{name:"route-deps",setup(b){
 b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:"mock"}:undefined);
 b.onLoad({filter:/.*/,namespace:"mock"},args=>({contents:mocks[args.path],loader:"js"}));
}}]});
const {GET,DELETE}=await import(pathToFileURL(join(dir,"route.mjs")).href);
function fixture(auth,domain,fail=false){
 globalThis.__domainApiAuth=auth;globalThis.__domainApiDomain=domain;globalThis.__domainApiCalls=[];globalThis.__domainApiFail=fail;
}
const invoke=(handler,method)=>handler(new Request("http://localhost/api/v1/domains/d1/deletion",{method}),{params:Promise.resolve({id:"d1"})});
test("domain deletion preview and cancellation always return authorization responses",async()=>{
 for(const [handler,method] of [[GET,"GET"],[DELETE,"DELETE"]]){
  fixture(null,null);
  const unauthorized=await invoke(handler,method);
  assert.ok(unauthorized instanceof Response);assert.equal(unauthorized.status,401);
  assert.deepEqual(globalThis.__domainApiCalls,[["auth","domains"]]);
  fixture({userId:"u1"},null);
  const missing=await invoke(handler,method);
  assert.ok(missing instanceof Response);assert.equal(missing.status,404);
  assert.deepEqual(globalThis.__domainApiCalls,[["auth","domains"],["domain","u1","d1"]]);
 }
});
test("authorized preview and cancellation preserve scope, actor and error mapping",async()=>{
 fixture({userId:"u1"},{id:"d1"});
 const preview=await invoke(GET,"GET");assert.equal(preview.status,200);assert.deepEqual(await preview.json(),{mailboxes:[]});
 assert.deepEqual(globalThis.__domainApiCalls,[["auth","domains"],["domain","u1","d1"],["preview","d1"]]);
 fixture({userId:"u1"},{id:"d1"});
 const result=await invoke(DELETE,"DELETE");assert.equal(result.status,200);assert.deepEqual(await result.json(),{ok:true});
 assert.deepEqual(globalThis.__domainApiCalls,[["auth","domains"],["domain","u1","d1"],["cancel","d1","u1"]]);
 fixture({userId:"u1"},{id:"d1"},true);
 assert.equal((await invoke(DELETE,"DELETE")).status,409);
});
