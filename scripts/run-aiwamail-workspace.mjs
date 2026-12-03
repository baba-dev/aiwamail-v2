import {spawnSync} from "node:child_process";
import {readFileSync,readdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url));
const config="src/aiwamail/auth/wrangler.jsonc";
const mode=process.argv[2];
if(process.argv.length!==3||!["dev","migrate","bundle","maintain"].includes(mode))throw Error("Only fixed local Workspace commands allowed");
const forbidden=/^(?:CF_TOKEN|CF_API_KEY|CF_EMAIL|CLOUDFLARE_(?:API_TOKEN|API_KEY|REMOTE_BINDINGS|ACCOUNT_ID)|DATABASE_(?:URL|DRIVER|AUTH_TOKEN)|HYPERDRIVE|MAILFLARE_RUNTIME|MAILFLARE_DB_DIALECT|GITHUB_UPDATE_.*|AWS_.*|B2_.*|S3_.*)$/;
const names=new Set(Object.keys(process.env).filter(k=>forbidden.test(k)&&process.env[k]));
for(const dir of [root,resolve(root,"src/aiwamail/auth")]){
 for(const name of readdirSync(dir).filter(x=>/^(?:\.dev\.vars|\.env)(?:\..+)?$/.test(x)&&!x.endsWith(".example"))){
  for(const line of readFileSync(resolve(dir,name),"utf8").split(/\r?\n/)){
   const m=/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
   if(m&&forbidden.test(m[1]))names.add(m[1]);
  }
 }
}
if(names.size)throw Error("Forbidden settings: "+[...names].sort().join(", "));
const audit=spawnSync(process.execPath,[resolve(root,"scripts/check-aiwamail-workspace.mjs")],{cwd:root,stdio:"inherit"});
if(audit.error)throw audit.error;
if(audit.status!==0)throw Error("Workspace boundary check failed");
const c=JSON.parse(readFileSync(resolve(root,config),"utf8"));
if(c.workers_dev!==false||c.preview_urls!==false||c.routes||c.route||c.triggers||c.vars?.AIWAMAIL_AUTH_LOCAL!=="yes"||c.dev?.ip!=="127.0.0.1"||c.dev?.port!==8790||c.d1_databases?.length!==1||c.d1_databases[0].binding!=="DB"||c.d1_databases[0].remote!==false||c.d1_databases[0].database_id!=="00000000-0000-4000-8000-000000000001")throw Error("Local configuration not approved");
const args=mode==="dev"?["dev","--local","--ip","127.0.0.1","--port","8790"]:mode==="migrate"?["d1","migrations","apply","DB","--local"]:mode==="maintain"?["d1","execute","DB","--local","--file","scripts/aiwamail-maintenance.sql"]:["deploy","--dry-run","--outdir",".wrangler/aiwamail-bundle"];
const result=spawnSync(process.execPath,[resolve(root,"node_modules/wrangler/bin/wrangler.js"),...args,"--config",config],{cwd:root,stdio:"inherit",env:{...process.env,WRANGLER_SEND_METRICS:"false"}});
if(result.error)throw result.error;
process.exitCode=result.status??1;
