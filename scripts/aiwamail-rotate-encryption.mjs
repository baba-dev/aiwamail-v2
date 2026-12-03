import {makeKeys,seal,unseal} from '../src/aiwamail/auth/crypto.mjs';
// Offline, transactional rewrap. Caller stops all writers and backs up first.
// Root HMAC key does not rotate: changing it invalidates durable replay fingerprints.
export async function rotateEncryption(db,{hashRoot,oldEncryptionRoot,newEncryptionRoot}){
 const oldKeys=await makeKeys(hashRoot,oldEncryptionRoot),newKeys=await makeKeys(hashRoot,newEncryptionRoot);
 const specs=[
  ['aw_accounts','mfa_secret',r=>['mfa',r.id]],
  ['aw_delivery','envelope',r=>['delivery-v1',r.account_id,r.mailbox,r.id]],
  ['aw_ai_settings','key_envelope',r=>['groq-personal-v1',r.account_id]],
  ['aw_mailbox_profile','envelope',r=>['mailbox-profile-v1',r.account_id,r.mailbox]],
  ['aw_booking_requests','guest_envelope',r=>['booking-guest-v1',r.page_id,r.id]]
 ];
 db.exec('BEGIN IMMEDIATE');let count=0;
 try{
  for(const [table,column,scope] of specs){
   for(const row of db.prepare('SELECT rowid AS rotation_rowid,* FROM '+table+' WHERE '+column+' IS NOT NULL').all()){
    const clear=await unseal(oldKeys,scope(row),row[column],2*1024*1024);
    const envelope=await seal(newKeys,scope(row),clear);
    if(await unseal(newKeys,scope(row),envelope,2*1024*1024)!==clear)throw Error('rotation_verification_failed');
    db.prepare('UPDATE '+table+' SET '+column+'=? WHERE rowid=?').run(envelope,row.rotation_rowid);count++;
   }
  }
  db.exec('DELETE FROM aw_sessions; DELETE FROM aw_mail_cache;');
  db.exec('COMMIT');return {rewrapped:count,sessionsRevoked:true};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
