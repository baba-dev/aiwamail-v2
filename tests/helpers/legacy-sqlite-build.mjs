// Explicit historical Node/SQLite API fixtures only. Production policy is unchanged.
import {build as esbuild} from "esbuild";
import {fileURLToPath} from "node:url";
import {dirname} from "node:path";
const policy=fileURLToPath(new URL("../../src/db/aiwamail-d1-policy.ts",import.meta.url));
export function build(options){
 if(options.platform!=="node"||options.bundle!==true)throw Error("Legacy fixture requires a bundled Node test");
 return esbuild({...options,plugins:[{
  name:"legacy-in-memory-d1-fixture",
  setup(b){
   b.onResolve({filter:/^@\/db\/aiwamail-d1-policy$/},()=>({path:"legacy-memory-policy",namespace:"legacy-memory-policy"}));
   b.onLoad({filter:/.*/,namespace:"legacy-memory-policy"},()=>({loader:"js",resolveDir:dirname(policy),contents:
    'import {assertAiwaD1Runtime as realPolicy} from '+JSON.stringify(policy)+';'+
    'export function assertAiwaD1Runtime(env,processSettings){'+
    'if(env===globalThis.__mailflareNodeEnv && env.MAILFLARE_RUNTIME==="node" && env.DB?.constructor?.name==="SqliteDatabase" && env.DB.db?.name===":memory:" && env.DB.db?.memory===true){'+
    'const normalized={...env,MAILFLARE_RUNTIME:"worker"};return realPolicy(normalized,processSettings);'+
    '}return realPolicy(env,processSettings);}'
   }));
  }
 },...(options.plugins??[])]});
}
