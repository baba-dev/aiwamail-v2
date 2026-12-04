import { AuthError } from "../auth/service.mjs";
export const bad=(code="invalid_request",status=400)=>{throw new AuthError(code,status);};
export const uint=(v)=>Number.isSafeInteger(v)&&v>0&&v<=4294967295;
export const validGrant=v=>typeof v==="string"&&v.length===32&&/^[a-f0-9]+$/.test(v);
export function folder(v="INBOX"){
  // Wire folder names (modified UTF-7) are opaque, case-sensitive except INBOX.
  if(typeof v!=="string"||v.length<1||v.length>512||/[^\x20-\x7e]/.test(v))bad("invalid_folder");
  return /^inbox$/i.test(v)?"INBOX":v;
}
export const quote=v=>'"'+v.replace(/\\/g,"\\\\").replace(/"/g,'\\"')+'"';
export function ref(body){
  if(!validGrant(body?.grantId)||!uint(body.uid)||!uint(body.uidValidity)||typeof body.folder!=="string")bad("invalid_message_reference");
  return {grantId:body.grantId,folder:folder(body.folder),uid:body.uid,uidValidity:body.uidValidity};
}
export function page(body){
  if(!validGrant(body?.grantId))bad("invalid_grant");
  const limit=body.limit??15;
  if(!Number.isInteger(limit)||limit<1||limit>20)bad("invalid_limit");
  const cursor=body.cursor??null;
  if(cursor!==null&&(!cursor||typeof cursor!=="object"||!uint(cursor.uidValidity)||!uint(cursor.before)))bad("invalid_cursor");
  return {grantId:body.grantId,folder:folder(body.folder),limit,cursor};
}
export function searchTerm(v){
  // Non-ASCII search uses a synchronizing UTF-8 literal, never a quoted command.
  if(typeof v!=="string"||v.trim().length<1||v.length>120||/[\x00-\x1f\x7f]/.test(v)||!v.isWellFormed())bad("invalid_search");
  return v.trim();
}
export const allowedFlags={seen:"\\Seen",starred:"\\Flagged",answered:"\\Answered"};
export function flagChange(body){
  if(!Object.hasOwn(allowedFlags,body.flag)||typeof body.value!=="boolean")bad("invalid_flag");
  return {flag:allowedFlags[body.flag],value:body.value};
}
export function decodeFolderName(value){
  return value.replace(/&([A-Za-z0-9+,]*)-/g,(match,b64)=>{
    if(!b64)return "&";
    try{
      const s=atob(b64.replace(/,/g,"/"));
      if(s.length%2)return match;
      let out="";for(let i=0;i<s.length;i+=2)out+=String.fromCharCode(s.charCodeAt(i)*256+s.charCodeAt(i+1));
      return out;
    }catch{return match;}
  });
}
export function encodeFolderName(value){
  if(typeof value!=="string"||value.length<1||value.length>128||/[\x00-\x1f\x7f]/.test(value))bad("invalid_folder_name");
  return folder(value.replace(/&|[^\x20-\x7e]+/g,run=>{
    if(run==="&")return "&-";
    let bytes="";for(let i=0;i<run.length;i++)bytes+=String.fromCharCode(run.charCodeAt(i)>>8,run.charCodeAt(i)&255);
    return "&"+btoa(bytes).replace(/=+$/,"").replace(/\//g,",")+"-";
  }));
}
