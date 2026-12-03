import {randomToken,rateKey} from '../auth/crypto.mjs';
import {bad} from './contract.mjs';
import {operationKey,admitOperation,HISTORY_AGE,compactDraftSQL} from './operation-key.mjs';
export function draftOperations(db,keys,now=Date.now){
 const stmt=(sql,...p)=>db.prepare(sql).bind(...p);
 const publicResult=row=>({draftOperationId:row.id,state:row.state==='appending'?'unknown':row.state,folder:row.folder,draftMessageId:'<aiwamail-draft-'+row.id+'@'+row.mailbox.split('@')[1]+'>'});
 return {async save(g,key,input,append){
  operationKey(key);
  const fingerprint=await rateKey(keys,'draft-content',JSON.stringify(input));
  const find=()=>stmt('SELECT * FROM aw_draft_operations WHERE account_id=? AND mailbox=? AND idem=?',g.accountId,g.email,key).first();
  let row=await find();
  if(row){if(row.fingerprint!==fingerprint)bad('idempotency_conflict',409);return publicResult(row);}
  const id=randomToken(16),created=now();
  if(admitOperation(key,created).version===2)await stmt(compactDraftSQL,created-HISTORY_AGE).run();
  await stmt("INSERT INTO aw_draft_operations(id,account_id,mailbox,idem,fingerprint,state,created_at) SELECT ?,?,?,?,?,'appending',? WHERE EXISTS(SELECT 1 FROM aw_grants g JOIN aw_sessions s ON s.id=g.session_id JOIN aw_accounts a ON a.id=s.account_id WHERE g.id=? AND s.id=? AND s.account_id=? AND g.email=? AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?) AND (SELECT COUNT(*) FROM aw_draft_operations)<4096 AND (SELECT COUNT(*) FROM aw_draft_operations WHERE account_id=? AND mailbox=?)<128 ON CONFLICT(account_id,mailbox,idem) DO NOTHING",id,g.accountId,g.email,key,fingerprint,created,g.grantId,g.sessionId,g.accountId,g.email,created,g.accountId,g.email).run();
  row=await find();if(!row)bad('draft_capacity_reached',429);
  if(row.fingerprint!==fingerprint)bad('idempotency_conflict',409);
  if(row.id!==id)return publicResult(row);
  let folder=null,state='unknown';
  try{const result=await append(id,created);folder=result.folder;state='saved';}
  catch{/* No retry after a possibly transmitted APPEND, including a lost acknowledgement. */}
  await stmt('UPDATE aw_draft_operations SET state=?,folder=? WHERE id=? AND state=\'appending\'',state,folder,id).run();
  return publicResult({...row,state,folder});
 }};
}
