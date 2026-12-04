import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {ROUTES,features} from "../src/aiwamail/auth/policy.mjs";
const root=fileURLToPath(new URL("../",import.meta.url)),prefix=resolve(root,"src/aiwamail"),allowedExternal=new Set(["cloudflare:sockets","postal-mime","saxes"]);
const visited=new Set();
function visit(path){
 if(visited.has(path))return;visited.add(path);
 assert.ok(path.startsWith(prefix+"/")||path===resolve(root,"spikes/miab/protocol.mjs"),"Unexpected runtime import: "+path);
 const source=readFileSync(path,"utf8");
 assert.doesNotMatch(source,/\bimport\s*\(/,"Dynamic import requires review");
 for(const m of source.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:[^;\n]*?\sfrom\s*)?["']([^"']+)["']/g)){
  const id=m[1];if(id.startsWith("."))visit(resolve(dirname(path),id));else assert.ok(allowedExternal.has(id),"Unexpected dependency: "+id);
 }
}
visit(resolve(prefix,"auth/worker.mjs"));
assert.ok(visited.size>15);
const config=JSON.parse(readFileSync(resolve(prefix,"auth/wrangler.jsonc"),"utf8"));
const allowed=new Set(["name","main","compatibility_date","workers_dev","preview_urls","dev","observability","vars","d1_databases","ratelimits","assets"]);
for(const k of Object.keys(config))assert.ok(allowed.has(k),"Unexpected binding/config: "+k);
assert.equal(config.main,"worker.mjs");
assert.deepEqual(config.dev,{ip:"127.0.0.1",port:8790});
assert.deepEqual(config.vars,{AIWAMAIL_AUTH_LOCAL:"yes"});
assert.deepEqual(config.d1_databases,[{binding:"DB",database_name:"aiwamail-auth-local",database_id:"00000000-0000-4000-8000-000000000001",migrations_dir:"migrations",remote:false}]);
assert.deepEqual(config.ratelimits,[{name:"AUTH_RATE_LIMIT",namespace_id:"1200",simple:{limit:60,period:60}}]);
assert.deepEqual(config.assets,{directory:"./public",binding:"ASSETS",run_worker_first:true,not_found_handling:"none",html_handling:"none"});
assert.deepEqual(config.observability,{enabled:false});assert.equal(config.d1_databases.length,1);assert.equal(config.d1_databases[0].remote,false);
assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);assert.equal(config.assets.run_worker_first,true);
assert.equal(config.observability.enabled,false);
const flags=features({});
for(const k of ["drive","teams","mcp","jmap","admin","signup","dav","booking","ai","deliveryWrite","password"])assert.equal(flags[k],false);
for(const route of ROUTES)assert.ok(route.url.startsWith("/api/v2/")&&Object.hasOwn(flags,route.feature));
const files=readdirSync(resolve(prefix,"auth/migrations")).filter(x=>x.endsWith(".sql")).sort();
assert.deepEqual(files.map(x=>x.slice(0,4)),files.map((_,i)=>String(i+1).padStart(4,"0")));
console.log("Workspace boundary: "+visited.size+" modules, "+ROUTES.length+" exact routes, "+files.length+" migrations. No legacy imports or extra bindings.");
