// Offline SQLite snapshots only. Never connects to D1 or MIAB.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,readdirSync,existsSync,unlinkSync} from 'node:fs';
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
export const DURABLE=['aw_accounts','aw_recovery','aw_draft_operations','aw_delivery','aw_ai_settings','aw_mailbox_profile','aw_mailbox_security','aw_account_requests','aw_password_recovery','aw_booking_pages','aw_booking_slots','aw_booking_requests'];
export const EPHEMERAL=['aw_sessions','aw_grants','aw_mfa_pending','aw_rate','aw_mail_cache','aw_ai_reservations'];
const migrationDir=new URL('../src/aiwamail/auth/migrations/',import.meta.url);
const migrations=()=>readdirSync(migrationDir).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort().map(name=>({name,sql:readFileSync(new URL(name,migrationDir),'utf8')}));
const digest=s=>createHash('sha256').update(s).digest('hex');
const keyBytes=key=>{if(typeof key!=='string'||!/^[a-f0-9]{64}$/i.test(key))throw Error('backup_key_required');return Buffer.from(key,'hex');};
const LIMIT=128*1024*1024;
export function snapshot(db,now=Date.now()){
 db.exec('BEGIN');
 try{
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('database_integrity_failed');
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'aw_%'").all().map(x=>x.name);
  if(names.some(x=>!DURABLE.includes(x)&&!EPHEMERAL.includes(x)))throw Error('unclassified_table');
  const tables={};for(const name of DURABLE)tables[name]=db.prepare('SELECT * FROM '+name).all();
  const result={format:'aiwamail-recovery',version:1,createdAt:now,migrations:migrations().map(x=>({name:x.name,sha256:digest(x.sql)})),tables};
  db.exec('COMMIT');return result;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function encryptSnapshot(data,key){
 const bytes=Buffer.from(JSON.stringify(data));if(bytes.length>LIMIT)throw Error('backup_too_large');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes(key),iv);
 cipher.setAAD(Buffer.from('aiwamail-backup-v1'));
 const ciphertext=Buffer.concat([cipher.update(bytes),cipher.final()]);
 return JSON.stringify({version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')});
}
export function decryptSnapshot(raw,key){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>LIMIT*1.4+1024)throw Error('backup_too_large');
 const e=JSON.parse(raw);if(e.version!==1||typeof e.iv!=='string'||typeof e.tag!=='string'||typeof e.ciphertext!=='string')throw Error('backup_format');
 const iv=Buffer.from(e.iv,'base64'),tag=Buffer.from(e.tag,'base64');if(iv.length!==12||tag.length!==16)throw Error('backup_format');
 const decipher=createDecipheriv('aes-256-gcm',keyBytes(key),iv);decipher.setAAD(Buffer.from('aiwamail-backup-v1'));decipher.setAuthTag(tag);
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(e.ciphertext,'base64')),decipher.final()]).toString('utf8'));
}
export function restore(db,data){
 const source=migrations();
 if(data.format!=='aiwamail-recovery'||data.version!==1||!Number.isSafeInteger(data.createdAt)||!data.tables||Object.keys(data.tables).sort().join()!==[...DURABLE].sort().join()||JSON.stringify(data.migrations)!==JSON.stringify(source.map(x=>({name:x.name,sha256:digest(x.sql)}))))throw Error('backup_schema_mismatch');
 if(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().length)throw Error('restore_requires_empty_database');
 db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
 try{
  for(const m of source)db.exec(m.sql);
  for(const table of DURABLE){
   const columns=db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
   const rows=data.tables[table];if(!Array.isArray(rows))throw Error('backup_rows');
   const insert=db.prepare('INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')');
   for(const row of rows){if(!row||Object.keys(row).sort().join()!==[...columns].sort().join())throw Error('backup_columns');insert.run(...columns.map(c=>row[c]));}
  }
  // A snapshot may predate a successful send: even queued work is uncertain.
  // Cold restored accounts are disabled until an operator reconciles all authorities.
  db.exec("UPDATE aw_draft_operations SET state='unknown' WHERE state='appending'; UPDATE aw_accounts SET epoch=epoch+1,disabled=1; UPDATE aw_ai_settings SET consent=0,auto_analysis=0; UPDATE aw_delivery SET state='unknown',error_code='restore_reconciliation_required',claim=NULL,lease_until=NULL WHERE state IN ('queued','submitting','data_pending'); UPDATE aw_delivery SET sent_state='unknown',sent_claim=NULL,sent_lease_until=NULL WHERE state='accepted' AND sent_state!='verified'; UPDATE aw_booking_pages SET published_until=0; UPDATE aw_booking_requests SET state='unknown',claim=NULL WHERE state IN ('pending','confirming');");
  if(db.prepare('PRAGMA foreign_key_check').all().length||db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('restore_integrity_failed');
  db.exec('COMMIT');return {accountsDisabled:true,sessionsRestored:0,automaticReplay:false,counts:Object.fromEntries(DURABLE.map(t=>[t,db.prepare('SELECT COUNT(*) n FROM '+t).get().n]))};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [command,input,output]=process.argv.slice(2);
 try{
  if(!['backup','restore'].includes(command)||!input||!output||existsSync(output))throw Error('usage: backup|restore INPUT NEW_OUTPUT (never overwrites)');
  const key=process.env.AIWAMAIL_BACKUP_KEY;keyBytes(key);
  if(command==='backup'){
   const db=new DatabaseSync(input,{readOnly:true});try{writeFileSync(output,encryptSnapshot(snapshot(db),key),{flag:'wx',mode:0o600});}finally{db.close();}
   console.log('Encrypted snapshot created. Restore verification is required.');
  }else{
   const data=decryptSnapshot(readFileSync(input,'utf8'),key);
   writeFileSync(output,'',{flag:'wx',mode:0o600});const db=new DatabaseSync(output);
   try{console.log(JSON.stringify(restore(db,data)));}catch(e){db.close();unlinkSync(output);throw e;}finally{try{db.close();}catch{}}
  }
 }catch{console.error('Recovery operation failed. Check inputs, key, schema and empty output path.');process.exitCode=1;}
}
