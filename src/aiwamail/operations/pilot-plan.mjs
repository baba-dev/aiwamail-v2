import {evaluateLaunch} from "./launch.mjs";
import {assessCapacity} from "./capacity.mjs";
// Offline preflight, not a deployment generator. No Cloudflare API, secrets, or mutating command.
export function evaluatePilotPlan(input,{sha,now=Date.now()}={}){
 const failures=[];
 const evidence=evaluateLaunch(input?.launch,{sha,now});
 failures.push(...evidence.failures.map(x=>"evidence:"+x));
 const capacity=assessCapacity(input?.capacity?.sample,input?.capacity?.budget);
 failures.push(...capacity.failures.map(x=>"capacity:"+x));
 const mailboxes=input?.launch?.mailboxes;
 if(!Array.isArray(mailboxes)||mailboxes.length<1||mailboxes.length>5||new Set(mailboxes.filter(x=>typeof x==="string").map(x=>x.split("@")[1])).size!==1)failures.push("initial_pilot_scope");
 if(input?.hostname!=="mails.aiwamediagroup.com")failures.push("hostname");
 const host=input?.miabHost;
 if(typeof host!=="string"||host.length>253||!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)||host.toLowerCase()===input.hostname||host.endsWith(".local")||host.endsWith(".test")||host.endsWith(".invalid")||host.endsWith(".example")||/\.example\.(?:com|net|org)$/i.test(host))failures.push("miab_host");
 if(typeof input?.d1DatabaseId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.d1DatabaseId)||input.d1DatabaseId.startsWith("00000000-"))failures.push("d1_database");
 if(input?.capacity?.sha!==sha||!Number.isSafeInteger(input?.capacity?.checkedAt)||input.capacity.checkedAt>now||input.capacity.checkedAt<now-7*86400000)failures.push("capacity_revision");
 for(const field of ["miabBackupReference","d1RestoreReference","rollbackReference","incidentOwnerReference","approvedRecipientPolicyReference"]){
  if(typeof input?.[field]!=="string"||!input[field].trim())failures.push(field);
 }
 if(input?.publicBookings!==false||input?.passwordBridge!==false)failures.push("unapproved_optional_writes");
 if(input?.additionalMonthlyCost!==0)failures.push("zero_additional_cost");
 return {ready:failures.length===0,failures:[...new Set(failures)],stage:"internal-pilot",maxUsers:5,maxDomains:1,productionActivation:false};
}
