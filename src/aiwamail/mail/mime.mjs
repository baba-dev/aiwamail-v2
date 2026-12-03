import {bad} from "./contract.mjs";
const enc=new TextEncoder();
const bounded=(v,n=512)=>typeof v==="string"?v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,"").slice(0,n):null;
function preflight(bytes){
  let lines=0,boundaries=0,headerEnd=false;
  for(let i=0,start=0;i<bytes.length;i++){
    if(bytes[i]!==10)continue;
    if(++lines>100000)bad("mime_limit",413);
    if(!headerEnd&&i>32768)bad("mime_limit",413);
    if(i-start<=1)headerEnd=true;
    if(bytes[start]===45&&bytes[start+1]===45&&++boundaries>200)bad("mime_limit",413);
    start=i+1;
  }
  if(!headerEnd)bad("mime_invalid",422);
}
export async function parseMessage(bytes,parser){
  preflight(bytes);
  let mail;
  try{mail=await parser(bytes,{maxNestingDepth:12,maxHeadersSize:128*1024,forceRfc822Attachments:true});}
  catch{bad("mime_invalid",422);}
  if(!Array.isArray(mail.attachments)||mail.attachments.length>50)bad("mime_limit",413);
  const addresses=value=>Array.isArray(value)?value.slice(0,100).map(x=>({name:bounded(x.name),address:bounded(x.address)})):[];
  const attachments=mail.attachments.map((x,index)=>{
    let content;
    if(x.content instanceof ArrayBuffer)content=new Uint8Array(x.content);
    else if(ArrayBuffer.isView(x.content))content=new Uint8Array(x.content.buffer,x.content.byteOffset,x.content.byteLength);
    else bad("mime_attachment_encoding",422);
    return {index,name:bounded(x.filename,180)||"attachment-"+(index+1),size:content.byteLength,type:bounded(x.mimeType,120)||"application/octet-stream",content};
  });
  const text=bounded(mail.text,100000);
  // Untrusted HTML is bounded and rendered only by the isolated allowlist reader.
  return {subject:bounded(mail.subject),from:mail.from?addresses([mail.from])[0]:null,to:addresses(mail.to),cc:addresses(mail.cc),bcc:addresses(mail.bcc),replyTo:addresses(mail.replyTo),messageId:bounded(mail.messageId),inReplyTo:bounded(mail.inReplyTo),references:bounded(mail.references,2048),text,html:bounded(mail.html,100000),htmlAvailable:!!mail.html,textTruncated:typeof mail.text==="string"&&mail.text.length>100000,attachments};
}
const emailPattern=/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i;
function recipients(value){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>25||value.some(x=>typeof x!=="string"||x.length>254||/[\s\r\n]/.test(x)||!emailPattern.test(x)))bad("invalid_recipients");
  return [...new Set(value)];
}
function base64Utf8(s){const bytes=enc.encode(s);let out="";for(let i=0;i<bytes.length;i++)out+=String.fromCharCode(bytes[i]);return btoa(out);}
const encodeSubject=s=>{
  // Fold each encoded-word by code point; do not split surrogate pairs or exceed RFC2047 limits.
  let chunk="";const out=[];
  for(const ch of s){
    if(enc.encode(chunk+ch).length>42){out.push("=?UTF-8?B?"+base64Utf8(chunk)+"?=");chunk="";}
    chunk+=ch;
  }
  if(chunk)out.push("=?UTF-8?B?"+base64Utf8(chunk)+"?=");
  return out.join("\r\n ");
};
export function draftMime(grant,body,id,now=new Date()){
  const to=recipients(body.to),cc=recipients(body.cc),bcc=recipients(body.bcc);
  if(typeof body.subject!=="string"||body.subject.length>200||/[\x00-\x1f\x7f]/.test(body.subject))bad("invalid_subject");
  if(typeof body.text!=="string"||enc.encode(body.text).length>16*1024)bad("draft_too_large",413);
  // Reply linkage is derived from a fetched message by the service, not from arbitrary headers.
  const parent=body.parentMessageId;
  if(parent!==undefined&&(typeof parent!=="string"||parent.length>250||/[\s\x00-\x1f\x7f]/.test(parent)||!/^<[^<>\s]+>$/.test(parent)))bad("invalid_parent_message");
  const lines=["From: "+grant.email,"To: "+to.join(",\r\n "),...(cc.length?["Cc: "+cc.join(",\r\n ")]:[]),...(bcc.length?["Bcc: "+bcc.join(",\r\n ")]:[]),"Subject: "+encodeSubject(body.subject),"Date: "+now.toUTCString(),"Message-ID: <aiwamail-draft-"+id+"@"+grant.email.split("@")[1]+">",...(parent?["In-Reply-To: "+parent,"References: "+parent]:[]),"MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",base64Utf8(body.text.replace(/\r\n|\r|\n/g,"\r\n")).match(/.{1,76}/g)?.join("\r\n")??"",""];
  return lines.join("\r\n");
}
export function safeDownloadName(filename){
 const name=Array.from(String(filename).replace(/[\x00-\x1f\x7f/\\:\u202a-\u202e\u2066-\u2069]/g,"_")).slice(0,180).join("").trim();
 return !name||name==="."||name===".."?"download.bin":name;
}
export function attachmentResponse(bytes,filename="download.bin"){
 const safe=safeDownloadName(filename),fallback=safe.replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,100)||"download.bin";
 const extended=encodeURIComponent(new TextDecoder().decode(enc.encode(safe))).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
  return new Response(bytes,{status:200,headers:{"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="'+fallback+'"; filename*=UTF-8\'\''+extended,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'","Referrer-Policy":"no-referrer"}});
}

/** Read the exact authorized Draft resource again at save/send time. Never trust a client-supplied Message-ID. */
export async function readEditableDraft(grant,source,backend,parser){
 const mail=await parseMessage(await backend.openDraft(grant,source),parser);
 if(mail.attachments.length||mail.htmlAvailable||mail.textTruncated||mail.text===null)bad("draft_edit_unsupported",409);
 const parent=mail.inReplyTo??null;
 if(parent!==null&&(typeof parent!=="string"||parent.length>250||/[^\x21-\x7e]/.test(parent)||!/^<[^<>]+>$/.test(parent)))bad("draft_thread_unsupported",409);
 // The simple composer only writes one parent. Do not truncate an externally managed chain.
 if(mail.references&&mail.references!==parent)bad("draft_thread_unsupported",409);
 if(parent&&mail.from?.address?.toLowerCase()!==grant.email.toLowerCase())bad("draft_thread_unsupported",409);
 return {mail,parent};
}
