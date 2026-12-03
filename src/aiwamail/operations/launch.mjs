// Pure evidence validation; does not deploy, send mail or activate a tenant.
export const GATES=['ci','smtpRoundTrip','imapUnicode','davRoundTrip','browserDevices','accessibility','arabic','officialBrand','restoreDrill','rollbackDrill','capacity','privacy','operatorApproval'];
export function evaluateLaunch(record,{sha,now=Date.now()}={}){
 const failures=[];
 if(!record||record.version!==1||!/^([a-f0-9]{40})$/.test(sha??'')||record.sha!==sha)return {ready:false,failures:['revision']};
 if(!Array.isArray(record.mailboxes)||record.mailboxes.length<1||record.mailboxes.length>100||new Set(record.mailboxes).size!==record.mailboxes.length||record.mailboxes.some(m=>typeof m!=='string'||!/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(m)))failures.push('mailboxes');
 if(new Set((Array.isArray(record.mailboxes)?record.mailboxes:[]).filter(x=>typeof x==='string').map(m=>m.split('@')[1])).size>15)failures.push('domains');
 if(record.additionalMonthlyCost!==0)failures.push('zeroAdditionalCost');
 if(!Number.isSafeInteger(record.expiresAt)||record.expiresAt<=now||record.expiresAt>now+7*86400000)failures.push('expiry');
 for(const name of GATES){
  const gate=record.evidence?.[name];
  if(!gate||gate.status!=='passed'||gate.sha!==sha||typeof gate.reference!=='string'||!gate.reference.trim()||!Number.isSafeInteger(gate.checkedAt)||gate.checkedAt>now||gate.checkedAt<now-7*86400000)failures.push(name);
 }
 return {ready:failures.length===0,failures};
}
