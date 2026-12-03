import {readdirSync} from "node:fs";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
const files=[];
function walk(dir){for(const item of readdirSync(dir,{withFileTypes:true})){const p=resolve(dir,item.name);if(item.isDirectory())walk(p);else if(/\.(mjs|js)$/.test(item.name))files.push(p);}}
walk("src/aiwamail");walk("spikes/miab");
for(const dir of ["tests","scripts"])for(const n of readdirSync(dir))if(/aiwamail.*\.mjs$/.test(n))files.push(resolve(dir,n));
let failed=0;for(const file of files){const r=spawnSync(process.execPath,["--check",file],{stdio:"inherit"});if(r.status!==0)failed++;}
if(failed)throw Error(failed+" syntax failures");
console.log(files.length+" JavaScript files passed native Node syntax checks.");
