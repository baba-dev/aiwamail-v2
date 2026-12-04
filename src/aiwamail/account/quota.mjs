import {withImapConnection,ProbeError} from "../../../spikes/miab/protocol.mjs";
import {AuthError} from "../auth/service.mjs";
// RFC 9208 QUOTA storage units are KiB. Never infer unlimited from missing data.
const atom='(?:"(?:[^"\\\\]|\\\\.)*"|[^\\s(){}"]+)';
const unquote=s=>s.startsWith('"')?s.slice(1,-1).replace(/\\(["\\])/g,"$1"):s;
export function parseQuota(frames){
 const roots=new Set(),quotas=new Map();
 for(const {line,bytes} of frames){
  if(bytes)throw new AuthError("quota_response_unsupported",502);
  const root=new RegExp("^\\* QUOTAROOT ("+atom+")(.*)$","i").exec(line);
  if(root&&unquote(root[1]).toUpperCase()==="INBOX"){
   const values=root[2].trim();if(values){
    const matches=[...values.matchAll(new RegExp(atom,"g"))].map(m=>m[0]);
    if(matches.join(" ")!==values)throw new AuthError("quota_response_unsupported",502);
    for(const x of matches)roots.add(unquote(x));
   }
  }
  const q=new RegExp("^\\* QUOTA ("+atom+") \\(([^()]*)\\)$","i").exec(line);
  if(q){
   const parts=q[2].trim().split(/\s+/);if(parts.length%3)throw new AuthError("quota_response_unsupported",502);
   for(let i=0;i<parts.length;i+=3){
    if(parts[i].toUpperCase()!=="STORAGE")continue;
    if(!/^\d+$/.test(parts[i+1])||!/^\d+$/.test(parts[i+2]))throw new AuthError("quota_response_unsupported",502);
    const used=Number(parts[i+1])*1024,limit=Number(parts[i+2])*1024,name=unquote(q[1]);
    if(!Number.isSafeInteger(used)||!Number.isSafeInteger(limit)||quotas.has(name))throw new AuthError("quota_response_unsupported",502);
    quotas.set(name,{usedBytes:used,limitBytes:limit});
   }
  }
 }
 // Multiple quota roots can apply; do not sum possibly overlapping allocations.
 const storage=[...roots].filter(r=>quotas.has(r)).map(r=>quotas.get(r));
 return storage.length?{status:"reported",storage}:{status:"not_reported",storage:[]};
}
export function makeQuotaReader(connect,host){
 return async g=>{
  try{return await withImapConnection(connect,{host:g.host??host,email:g.email,password:g.password},async imap=>{
   const caps=(await imap.command("CAPABILITY")).filter(x=>/^\* CAPABILITY /i.test(x.line)).flatMap(x=>x.line.slice(13).toUpperCase().split(/\s+/));
   if(!caps.includes("QUOTA")&&!caps.some(x=>x.startsWith("QUOTA=")))return {status:"unsupported",storage:[]};
   return parseQuota(await imap.command('GETQUOTAROOT "INBOX"'));
  },{timeout:10000,response:65536,literal:4096});}
  catch(e){if(e instanceof AuthError)throw e;if(e instanceof ProbeError&&e.code==="imap_login_denied")throw new AuthError("mailbox_reauth_required",401);throw new AuthError("quota_unavailable",503);}
 };
}
