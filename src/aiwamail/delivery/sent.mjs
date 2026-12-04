import {withImapConnection} from "../../../spikes/miab/protocol.mjs";
import {quote} from "../mail/contract.mjs";
const dec=new TextDecoder();
function sentFolders(frames){
  const names=[];
  for(const f of frames){
    const m=/^\* LIST \(([^)]*)\) (?:NIL|"(?:[^"\\]|\\.)*") (.+)$/i.exec(f.line);
    if(!m)continue;
    const flags=m[1].toUpperCase().split(/\s+/);
    if(!flags.includes("\\SENT")||flags.includes("\\NOSELECT"))continue;
    let name=f.bytes?dec.decode(f.bytes):m[2];
    if(!f.bytes&&name.startsWith('"')&&name.endsWith('"'))name=name.slice(1,-1).replace(/\\(["\\])/g,"$1");
    if(name&&name.length<=512&&!/[^\x20-\x7e]/.test(name))names.push(name);
  }
  return [...new Set(names)];
}
async function countExact(imap,id){
  const frames=await imap.command("UID SEARCH HEADER Message-ID "+quote(id));
  const rows=frames.filter(f=>/^\* SEARCH(?: |$)/i.test(f.line));
  if(rows.length!==1||!/^\* SEARCH(?: \d+)*$/i.test(rows[0].line))throw Error("search_unrecognized");
  const uids=[...new Set(rows[0].line.slice(8).trim().split(/\s+/).filter(Boolean))];
  if(uids.length>16)return 2; // conservative conflict
  let count=0;
  for(const uid of uids){
    if(!/^[1-9]\d{0,9}$/.test(uid)||Number(uid)>4294967295)throw Error("invalid_uid");
    const got=await imap.command("UID FETCH "+uid+" (UID BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)])");
    // UID can appear after literal; only one FETCH record is accepted.
    const records=got.filter(f=>/^\* \d+ FETCH \(/i.test(f.line));
    const literals=got.filter(f=>f.bytes);
    const found=[...got.map(f=>f.line).join(" ").matchAll(/\bUID (\d+)\b/gi)];
    if(records.length!==1||literals.length!==1||found.length!==1||found[0][1]!==uid)throw Error("sent_header_unavailable");
    const values=dec.decode(literals[0].bytes).replace(/\r?\n[ \t]+/g," ").split(/\r?\n/).filter(x=>/^Message-ID:/i.test(x)).map(x=>x.slice(11).trim());
    if(values.length!==1)throw Error("sent_header_unavailable");
    if(values[0]===id)count++;
  }
  return count;
}
export function makeSentReconciler(connect,host){
  return async(grant,row,payload,{allowAppend,beforeAppend})=>{
    let armed=false;
    try{return await withImapConnection(connect,{host:grant.host??host,email:grant.email,password:grant.password},async imap=>{
      const names=sentFolders(await imap.command('LIST "" "*"'));
      if(names.length!==1)return {state:"pending",code:"sent_folder_unavailable"};
      const target=names[0];
      await imap.command("EXAMINE "+quote(target));
      const count=await countExact(imap,row.message_id);
      if(count===1)return {state:"verified",code:null};
      if(count>1)return {state:"conflict",code:"sent_duplicate_detected"};
      if(!allowAppend)return {state:"unknown",code:"sent_append_unconfirmed"};
      await beforeAppend();
      armed=true;
      await imap.append(target,payload.raw);
      await imap.command("EXAMINE "+quote(target));
      const after=await countExact(imap,row.message_id);
      return after===1?{state:"verified",code:null}:after>1?{state:"conflict",code:"sent_duplicate_detected"}:{state:"unknown",code:"sent_append_unconfirmed"};
    },{timeout:20_000,response:256*1024,literal:16*1024});}
    catch{return {state:armed||!allowAppend?"unknown":"pending",code:"sent_check_failed"};}
  };
}
