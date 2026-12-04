// Deterministic exhaustive partition of upstream tests/*.test.mjs.
// Stateful JSDOM UI tests use isolated processes to avoid leaking
// global React/DOM/route state from one test to another.
import {readFileSync,readdirSync} from "node:fs";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
const [indexArg,countArg]=process.argv.slice(2);
const index=Number(indexArg),count=Number(countArg);
if(!Number.isSafeInteger(index)||!Number.isSafeInteger(count)||count<1||count>32||index<0||index>=count){
 console.error("Usage: node scripts/run-upstream-test-shard.mjs SHARD_INDEX SHARD_COUNT");
 process.exit(2);
}
const all=readdirSync(resolve("tests")).filter(name=>name.endsWith(".test.mjs")).sort();
if(!all.length)throw Error("No native tests found");
const selected=all.filter((_,i)=>i%count===index).map(name=>resolve("tests",name));
if(!selected.length)throw Error("Empty upstream shard");
console.log(JSON.stringify({shard:index+1,shards:count,selectedFiles:selected.length,allFiles:all.length}));
const isolatedNames=new Set(["message-selection-navigation.test.mjs","message-split-hover-actions.test.mjs"]);
const isolated=selected.filter(path=>[...isolatedNames].some(name=>path.endsWith("/"+name)));
const ordinary=selected.filter(path=>!isolated.includes(path));
let failed=false;
function run(args,{timeout=18*60000,capture=false}={}){
 const child=spawnSync(process.execPath,args,{stdio:capture?"pipe":"inherit",encoding:capture?"utf8":undefined,env:process.env,timeout,maxBuffer:16*1024*1024});
 if(capture){process.stdout.write(child.stdout||"");process.stderr.write(child.stderr||"");}
 if(child.error||child.signal||child.status!==0){console.error("Native test command failed",JSON.stringify({exitCode:child.status,signal:child.signal,error:child.error?.code}));failed=true;}
 return child;
}
if(ordinary.length)run(["--test","--test-concurrency=2","--test-timeout=90000",...ordinary]);
// Every registered navigation test is executed once by exact name. Missing
// matches are failures, not silently skipped regressions.
for(const file of isolated){
 const source=readFileSync(file,"utf8");
 const titles=[...source.matchAll(/^test\("([^"]+)",/gm)].map(m=>m[1]);
 if(!titles.length||new Set(titles).size!==titles.length)throw Error("Invalid isolated test registry");
 console.log(JSON.stringify({isolatedFile:file,testCases:titles.length}));
 for(const title of titles){
  const escaped=title.replace(/[\^$.*+?()[\]{}|]/g,"\\$&");
  const child=run(["--test","--test-timeout=20000","--test-name-pattern","^"+escaped+"$",file],{timeout:45000,capture:true});
  if(child.status===0&&!/(?:^|\n)# pass 1(?:\s|$)/.test(child.stdout||"")){
    console.error("Isolated test did not execute exactly once:",title);
    failed=true;
  }
 }
}
if(failed)process.exitCode=1;
