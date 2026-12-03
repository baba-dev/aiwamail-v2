import PostalMime from 'postal-mime';
import {performance} from 'node:perf_hooks';
import {makeKeys,seal,unseal} from '../src/aiwamail/auth/crypto.mjs';
import {normalizeCompose,composeMime} from '../src/aiwamail/delivery/compose.mjs';
const count=100,times=[],keys=await makeKeys('ab'.repeat(32)),startCpu=process.cpuUsage(),start=performance.now();
for(let i=0;i<count;i++){
 const t=performance.now(),email='user'+i+'@domain'+(i%15)+'.example.com';
 const input=normalizeCompose({to:[email],subject:'فاتورة / Invoice '+i,text:'Synthetic content only',attachments:[{name:'invoice.bin',base64:Buffer.alloc(48*1024,42).toString('base64')}]});
 const {payload}=composeMime({email},input,i.toString(16).padStart(32,'0'),0);
 await PostalMime.parse(payload.raw);const encrypted=await seal(keys,['benchmark',email],JSON.stringify(payload));await unseal(keys,['benchmark',email],encrypted,2*1024*1024);
 times.push(performance.now()-t);
}
const cpu=process.cpuUsage(startCpu);times.sort((a,b)=>a-b);
console.log(JSON.stringify({scope:'local-node-synthetic-not-cloudflare-capacity',users:100,domains:15,operations:count,wallMs:performance.now()-start,cpuTotalMs:(cpu.user+cpu.system)/1000,operationWallP50Ms:times[49],operationWallP99Ms:times[98],unmeasured:['Workers CPU','subrequests','D1 rows','MIAB concurrency','Groq actual budgets'],productionCapacityVerified:false},null,2));
