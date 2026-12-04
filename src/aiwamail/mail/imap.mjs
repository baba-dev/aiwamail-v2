import {decodeWords} from "postal-mime";
import {MAX_RAW_BYTES} from "./limits.mjs";
import {withImapConnection,ProbeError} from "../../../spikes/miab/protocol.mjs";
import {AuthError} from "../auth/service.mjs";
import {bad,uint,folder,quote,decodeFolderName,encodeFolderName,searchTerm} from "./contract.mjs";
const decoder=new TextDecoder();
const enc=new TextEncoder();
const MAX_RAW=MAX_RAW_BYTES;
const WINDOW=128;
const HEADER_BYTES=4096;
const safe=(error)=>error instanceof AuthError?error:
  new AuthError(error instanceof ProbeError&&error.code==="imap_login_denied"?"mailbox_reauth_required":
    error instanceof ProbeError&&["literal_limit","response_limit","line_limit"].includes(error.code)?"mail_limit_exceeded":"mail_server_unavailable",
    error instanceof ProbeError&&error.code==="imap_login_denied"?401:error instanceof ProbeError&&["literal_limit","response_limit","line_limit"].includes(error.code)?413:503);
function facts(frames){
  const read=name=>{
    const values=frames.flatMap(f=>[...f.line.matchAll(new RegExp("\\["+name+" (\\d+)\\]","ig"))].map(x=>x[1]));
    return values.at(-1);
  };
  const count=frames.map(f=>/^\* (\d+) EXISTS$/i.exec(f.line)).find(Boolean);
  const uidValidity=Number(read("UIDVALIDITY")),uidNext=Number(read("UIDNEXT"));
  if(!uint(uidValidity)||!uint(uidNext)||!count||!Number.isSafeInteger(Number(count[1])))bad("imap_identity_unavailable",502);
  const mod=read("HIGHESTMODSEQ");
  return {uidValidity,uidNext,count:Number(count[1]),modseq:mod&&/^\d{1,20}$/.test(mod)?mod:null};
}
function list(frames){
  const output=[];
  for(const f of frames){
    const m=/^\* LIST \(([^)]*)\) (NIL|"(?:[^"\\]|\\.)*") (.+)$/i.exec(f.line);
    if(!m)continue;
    let name=m[3];
    if(f.bytes)name=decoder.decode(f.bytes);
    else if(name.startsWith('"')&&name.endsWith('"'))name=name.slice(1,-1).replace(/\\(["\\])/g,"$1");
    else if(!/^[^\s{}"]+$/.test(name))continue;
    if(!name||name.length>512||/[^\x20-\x7e]/.test(name))continue;
    name=folder(name);
    const flags=m[1].toUpperCase().split(/\s+/).filter(Boolean);
    const delimiter=m[2]==="NIL"?null:m[2].slice(1,-1).replace(/\\(["\\])/g,"$1");
    output.push({id:name,name:decodeFolderName(name),delimiter,flags,selectable:!flags.includes("\\NOSELECT")});
  }
  if(output.length>500)bad("folder_limit",413);
  return [...new Map(output.map(x=>[x.id,x])).values()];
}
// Group continuation lines only with their originating FETCH record. No UID matching across records.
function records(frames){
  const out=[];let current=null;
  for(const f of frames){
    if(/^\* \d+ FETCH \(/i.test(f.line)){current={lines:[f.line],literals:f.bytes?[f.bytes]:[]};out.push(current);}
    else if(/^\*/.test(f.line)){current=null;}
    else if(current){current.lines.push(f.line);if(f.bytes)current.literals.push(f.bytes);}
  }
  return out.map(r=>{
    const line=r.lines.join(" "),uid=Number(/\bUID (\d+)\b/i.exec(line)?.[1]);
    const flags=/\bFLAGS \(([^)]*)\)/i.exec(line)?.[1]?.toUpperCase().split(/\s+/).filter(Boolean);
    const size=Number(/\bRFC822\.SIZE (\d+)\b/i.exec(line)?.[1]);
    const date=/\bINTERNALDATE "([^"]+)"/i.exec(line)?.[1]?.trim();
    // IMAP INTERNALDATE uses DD-Mon-YYYY hh:mm:ss +/-zzzz. Parse explicitly.
    const dm=/^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(date??"");
    let receivedAt=null;
    if(dm){
      const mo=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(dm[2].toLowerCase());
      if(mo>=0&&Number(dm[1])>=1&&Number(dm[1])<=31&&Number(dm[4])<24&&Number(dm[5])<60&&Number(dm[6])<60&&Number(dm[8])<=23&&Number(dm[9])<60){
        const d=Date.UTC(Number(dm[3]),mo,Number(dm[1]),Number(dm[4]),Number(dm[5]),Number(dm[6]))-(dm[7]==="+"?1:-1)*(Number(dm[8])*60+Number(dm[9]))*60000;
        if(Number.isFinite(d))receivedAt=d;
      }
    }
    return {uid,flags,size,receivedAt,literals:r.literals,lines:r.lines};
  }).filter(r=>uint(r.uid));
}
function searchUids(frames,low,high){
  const lines=frames.filter(f=>/^\* SEARCH(?: |$)/i.test(f.line));
  if(lines.length!==1||!/^\* SEARCH(?: \d+)*$/i.test(lines[0].line))bad("imap_search_unrecognized",502);
  const uids=lines[0].line.slice(8).trim().split(/\s+/).filter(Boolean).map(Number);
  if(uids.some(u=>!uint(u)||u<low||u>high)||uids.length>WINDOW)bad("imap_search_invalid",502);
  return [...new Set(uids)].sort((a,b)=>b-a);
}
function headers(bytes){
  if(!bytes)return {};
  // Header text only; RFC2047 decoding handled by MIME parser for opened messages.
  const fields={};const lines=decoder.decode(bytes).replace(/\r?\n[ \t]+/g," ").split(/\r?\n/);
  for(const l of lines){
    const m=/^([a-z-]+):\s*(.*)$/i.exec(l);if(!m)continue;
    const key=m[1].toLowerCase();
    if(["subject","from","to","date","message-id","references","in-reply-to"].includes(key)&&!Object.hasOwn(fields,key))fields[key]=decodeWords(m[2]).replace(/[\x00-\x1f\x7f]/g," ").slice(0,512);
  }
  return fields;
}
function checkedRecords(frames,requested){
  const allowed=new Set(requested),out=new Map();
  for(const rec of records(frames)){
    if(!allowed.has(rec.uid))continue;
    if(out.has(rec.uid)&&rec.literals.length)bad("imap_duplicate_fetch",502);
    if(rec.literals.length||!out.has(rec.uid))out.set(rec.uid,rec);
  }
  return out;
}
function asItem(record,grantId,folderId,uidValidity){
  if(!record||record.literals.length!==1||record.literals[0].length>HEADER_BYTES||!record.flags||!Number.isSafeInteger(record.size)||record.size<0||record.receivedAt===null)bad("imap_metadata_incomplete",502);
  return {grantId,folder:folderId,uid:record.uid,uidValidity,receivedAt:record.receivedAt,size:record.size,seen:record.flags.includes("\\SEEN"),starred:record.flags.includes("\\FLAGGED"),answered:record.flags.includes("\\ANSWERED"),headers:headers(record.literals[0]),headerTruncated:record.literals[0].length===HEADER_BYTES};
}
export function makeMailBackend(connect,host){
  const withMail=(grant,operation,limits={})=>withImapConnection(connect,{host:grant.host??host,email:grant.email,password:grant.password},operation,limits).catch(e=>{throw safe(e);});
  async function select(imap,name,expected,write=false){
    const data=facts(await imap.command((write?"SELECT ":"EXAMINE ")+quote(name)));
    if(expected!==undefined&&expected!==null&&data.uidValidity!==expected)bad("uidvalidity_changed",409);
    return data;
  }
  async function capabilities(imap){return new Set((await imap.command("CAPABILITY")).filter(x=>/^\* CAPABILITY /i.test(x.line)).flatMap(x=>x.line.slice(13).toUpperCase().split(/\s+/)));}
  async function folders(grant){
    return withMail(grant,async imap=>list(await imap.command('LIST "" "*"')));
  }
  async function listing(grant,request,cache){
    return withMail(grant,async imap=>{
      const state=await select(imap,request.folder,request.cursor?.uidValidity);
      const before=Math.min(request.cursor?.before??state.uidNext,state.uidNext);
      if(before<=1||state.count===0)return {state,items:[],nextCursor:null,cached:false};
      const high=before-1,low=Math.max(1,high-WINDOW+1);
      // Conditional cache only for latest INBOX page, on a fresh server-authenticated selection with MODSEQ.
      const cacheKey={folder:request.folder,uidValidity:state.uidValidity,uidNext:state.uidNext,modseq:state.modseq,count:state.count,limit:request.limit};
      const eligible=cache&&!request.cursor&&!request.term&&request.folder==="INBOX"&&state.modseq;
      if(eligible){try{const hit=await cache.get(grant,cacheKey);if(hit)return {...hit,state,cached:true};}catch{/* Optional cache. */}}
      const filter=request.term?" TEXT "+quote(searchTerm(request.term)):"";
      const uids=searchUids(request.term&&/[^\x20-\x7e]/.test(request.term)?await imap.searchUtf8(low,high,searchTerm(request.term)):await imap.command("UID SEARCH UID "+low+":"+high+filter),low,high);
      const selected=uids.slice(0,request.limit);
      let items=[];
      if(selected.length){
        const got=checkedRecords(await imap.command("UID FETCH "+selected.join(",")+" (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM TO DATE MESSAGE-ID REFERENCES IN-REPLY-TO)]<0."+HEADER_BYTES+">)"),selected);
        // Concurrent expunge may omit a requested UID. Do not substitute another record.
        items=selected.filter(uid=>got.has(uid)).map(uid=>asItem(got.get(uid),grant.grantId,request.folder,state.uidValidity));
      }
      const next=uids.length>request.limit?selected.at(-1):low;
      const result={state,items,nextCursor:next>1?{uidValidity:state.uidValidity,before:next}:null,cached:false};
      // No cache write if selection can have changed during the fetch; confirm server revision.
      if(eligible){
        try{
          const after=await select(imap,request.folder,state.uidValidity);
          if(after.modseq===state.modseq&&after.uidNext===state.uidNext&&after.count===state.count)await cache.put(grant,cacheKey,result);
        }catch(e){
          if(e instanceof AuthError&&e.code==="uidvalidity_changed")throw e;
          // Do not fail a completed read just because optional cache validation failed.
        }
      }
      return result;
    });
  }
  async function raw(grant,request){
    return withMail(grant,async imap=>{
      await select(imap,request.folder,request.uidValidity);
      const meta=checkedRecords(await imap.command("UID FETCH "+request.uid+" (UID RFC822.SIZE)"),[request.uid]).get(request.uid);
      if(!meta)bad("message_not_found",404);
      if(!Number.isSafeInteger(meta.size)||meta.size<0||meta.size>MAX_RAW)bad("message_too_large",413);
      const rec=checkedRecords(await imap.command("UID FETCH "+request.uid+" (UID BODY.PEEK[])"),[request.uid]).get(request.uid);
      if(!rec)bad("message_not_found",404);
      if(rec.literals.length!==1||rec.literals[0].length!==meta.size)bad("imap_message_incomplete",502);
      return rec.literals[0];
    },{literal:MAX_RAW,response:MAX_RAW+64*1024});
  }
  async function change(grant,request,operation,authorize){
    return withMail(grant,async imap=>{
      const caps=await capabilities(imap);
      await select(imap,request.folder,request.uidValidity,true);
      const exists=checkedRecords(await imap.command("UID FETCH "+request.uid+" (UID)"),[request.uid]).has(request.uid);
      if(!exists)bad("message_not_found",404);
      let cmd;
      if(operation==="flag")cmd="UID STORE "+request.uid+" "+(request.value?"+":"-")+"FLAGS.SILENT ("+request.flag+")";
      else{
        if(operation!=="copy"&&!caps.has("MOVE"))bad("move_not_supported",409);
        const folders=list(await imap.command('LIST "" "*"'));
        const target=operation==="trash"?folders.filter(x=>x.selectable&&x.flags.includes("\\TRASH")):folders.filter(x=>x.selectable&&x.id===request.destination);
        if(target.length!==1||target[0].id===request.folder)bad("destination_unavailable",409);
        cmd="UID "+(operation==="copy"?"COPY":"MOVE")+" "+request.uid+" "+quote(target[0].id);
      }
      // Recheck authorization immediately before the mutation. No automatic replay of ambiguous commands.
      await authorize();
      try{await imap.command(cmd);}catch{bad("mutation_outcome_unknown",409);}
      try {
      if(operation==="flag"){
        const after=checkedRecords(await imap.command("UID FETCH "+request.uid+" (UID FLAGS)"),[request.uid]).get(request.uid);
        if(!after?.flags||after.flags.includes(request.flag.toUpperCase())!==request.value)bad("mutation_outcome_unknown",409);
      }else if(operation!=="copy"){
        if(checkedRecords(await imap.command("UID FETCH "+request.uid+" (UID)"),[request.uid]).has(request.uid))bad("mutation_outcome_unknown",409);
      }
      }catch{bad("mutation_outcome_unknown",409);}
      return {ok:true};
    });
  }
  async function createFolder(grant,name,authorize){
    return withMail(grant,async imap=>{
      const encoded=encodeFolderName(name);
      if(encoded==="INBOX")bad("invalid_folder_name");
      await authorize();
      try{await imap.command("CREATE "+quote(encoded));}catch{bad("mutation_outcome_unknown",409);}
      return {id:encoded,name:decodeFolderName(encoded)};
    });
  }
  async function appendDraft(grant,rawText,authorize){
    if(typeof rawText!=="string"||enc.encode(rawText).length>32*1024)bad("draft_too_large",413);
    return withMail(grant,async imap=>{
      const targets=list(await imap.command('LIST "" "*"')).filter(x=>x.selectable&&x.flags.includes("\\DRAFTS"));
      if(targets.length!==1)bad("drafts_folder_unavailable",409);
      await authorize();
      // A1 append helper has a fixed Seen flag; use its explicit Draft-only variant.
      try{await imap.append(targets[0].id,rawText,"\\Draft \\Seen");}catch{bad("draft_outcome_unknown",409);}
      return {ok:true,folder:targets[0].id};
    });
  }
  async function openDraft(grant,request){
    await withMail(grant,async imap=>{
      const targets=list(await imap.command('LIST "" "*"')).filter(x=>x.selectable&&x.flags.includes("\\DRAFTS"));
      if(targets.length!==1||targets[0].id!==request.folder)bad("not_a_draft",409);
      await select(imap,request.folder,request.uidValidity);
      const item=checkedRecords(await imap.command("UID FETCH "+request.uid+" (UID FLAGS)"),[request.uid]).get(request.uid);
      if(!item?.flags?.includes("\\DRAFT"))bad("not_a_draft",409);
    });
    return raw(grant,request);
  }
  async function renameFolder(grant,source,name,authorize){
    const destination=encodeFolderName(name);
    if(source==="INBOX"||destination==="INBOX"||source===destination)bad("invalid_folder_name");
    return withMail(grant,async imap=>{
      const entries=list(await imap.command('LIST "" "*"'));
      const current=entries.find(x=>x.id===source);
      if(!current||!current.selectable||current.flags.some(x=>["\\SENT","\\TRASH","\\DRAFTS","\\JUNK","\\ARCHIVE"].includes(x))||entries.some(x=>x.id===destination))bad("folder_rename_unavailable",409);
      await authorize();
      try{await imap.command("RENAME "+quote(source)+" "+quote(destination));}catch{bad("mutation_outcome_unknown",409);}
      return {id:destination,name:decodeFolderName(destination)};
    });
  }
  return {folders,listing,raw,change,createFolder,renameFolder,appendDraft,openDraft};
}
