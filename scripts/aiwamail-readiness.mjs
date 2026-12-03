import {readFileSync} from 'node:fs';
import {evaluateLaunch} from '../src/aiwamail/operations/launch.mjs';
import {assessCapacity} from '../src/aiwamail/operations/capacity.mjs';
// Inputs contain evidence references and aggregate measurements, never credentials.
const [mode,path,sha]=process.argv.slice(2);
try{
 const input=JSON.parse(readFileSync(path,'utf8'));
 const result=mode==='launch'?evaluateLaunch(input,{sha}):mode==='capacity'?assessCapacity(input.sample,input.budget):null;
 if(!result)throw Error();console.log(JSON.stringify(result,null,2));if(!result.ready)process.exitCode=1;
}catch{console.error('Usage: node scripts/aiwamail-readiness.mjs launch EVIDENCE.json COMMIT_SHA | capacity MEASUREMENTS.json');process.exitCode=1;}
