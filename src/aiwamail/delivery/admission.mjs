import {pilotMailbox} from '../auth/policy.mjs';
import {rateKey} from '../auth/crypto.mjs';
import {bad} from '../mail/contract.mjs';
// Pilot mode expands synthetic self-send only to operator-listed recipients.
// It does not change the loopback deployment boundary.
export function deliveryAllowed(env,grant,payload){
 if(env.MIAB_DELIVERY_TEST_SEND==='yes'&&typeof env.MIAB_DELIVERY_TEST_EMAIL==='string'&&grant.email===env.MIAB_DELIVERY_TEST_EMAIL.toLowerCase()&&payload.recipients.every(x=>x===grant.email))return true;
 // Production SMTP is explicitly user-triggered, under existing rate budgets,
 // with server-side MIAB authentication and complete recipient validation.
 if(env.AIWAMAIL_RUNTIME==='production'&&env.AIWAMAIL_PRODUCTION_APPROVED==='yes'&&env.AIWAMAIL_DELIVERY_MODE==='production'){
  return pilotMailbox(env,grant.email)&&Array.isArray(payload.recipients)&&
   payload.recipients.length>0&&payload.recipients.length<=25&&
   payload.recipients.every(x=>typeof x==='string'&&/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(x));
 }
 if(env.AIWAMAIL_DELIVERY_MODE!=='pilot'||!pilotMailbox(env,grant.email))return false;
 const list=typeof env.AIWAMAIL_DELIVERY_RECIPIENTS==='string'?env.AIWAMAIL_DELIVERY_RECIPIENTS.split(',').map(x=>x.trim().toLowerCase()):[];
 return list.length>0&&list.length<=100&&list.every(x=>/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(x))&&payload.recipients.length>0&&payload.recipients.every(x=>list.includes(x));
}
export function smtpBudget(db,keys,now=Date.now){
 return async(grant,recipients)=>{
  if(!Number.isInteger(recipients)||recipients<1||recipients>25)bad('invalid_recipient_count');
  const window=Math.floor(now()/900000);
  // Saturating counters; failed attempts consume budget. No refund after ambiguity.
  const statements=[];
  for(const [identity,limit] of [[grant.email,25],['global',100]]){
   const key=await rateKey(keys,'smtp-recipient-budget',identity);
   statements.push(db.prepare('INSERT INTO aw_rate(key,window,count) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET window=excluded.window,count=CASE WHEN aw_rate.window=excluded.window THEN MIN(aw_rate.count+excluded.count,?) ELSE excluded.count END RETURNING count').bind(key,window,recipients,limit+1));
  }
  const result=await db.batch(statements);
  if(result.length!==2||!result[0].results?.[0]||!result[1].results?.[0]||result[0].results[0].count>25||result[1].results[0].count>100)bad('smtp_budget_exceeded',429);
 };
}
