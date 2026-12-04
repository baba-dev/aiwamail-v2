// No network access, no configuration generation, no deployment or credential input.
import {readFileSync,statSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {evaluatePilotPlan} from "../src/aiwamail/operations/pilot-plan.mjs";
try{
 const [path]=process.argv.slice(2);
 if(process.argv.length!==3||!path||statSync(path).size>128*1024)throw Error("invalid input");
 const sha=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
 if(execFileSync("git",["status","--porcelain","--untracked-files=no"],{encoding:"utf8"}).trim())throw Error("tracked worktree changes");
 const plan=JSON.parse(readFileSync(path,"utf8"));
 const result=evaluatePilotPlan(plan,{sha});
 // Output gate names only; never echo mailbox identities, D1 IDs or configuration.
 console.log(JSON.stringify(result,null,2));
 if(!result.ready)process.exitCode=1;
 else console.log("Evidence shape validated. Human verification and explicit release authorization remain mandatory; runtime remains local-only.");
}catch{console.error("Usage: node scripts/aiwamail-pilot-preflight.mjs PRIVATE_PLAN.json (clean tracked checkout, <=128 KiB)");process.exitCode=1;}
