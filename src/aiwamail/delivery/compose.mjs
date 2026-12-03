import {MAX_ATTACHMENT_BYTES,MAX_PAYLOAD_BYTES} from "../mail/limits.mjs";
import {bad} from "../mail/contract.mjs";
const enc=new TextEncoder();
const address=/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i;
export const MAX_PAYLOAD=MAX_PAYLOAD_BYTES;
const MAX_ATTACH=MAX_ATTACHMENT_BYTES;
function recipients(value){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>25||value.some(x=>typeof x!=="string"||x.length>254||/[\s\x00-\x1f\x7f]/.test(x)||!address.test(x)))bad("invalid_recipients");
  return [...new Set(value.map(x=>x.toLowerCase()))];
}
const b64=bytes=>{let s="";for(let i=0;i<bytes.length;i++)s+=String.fromCharCode(bytes[i]);return btoa(s);};
const fold=s=>s.match(/.{1,76}/g)?.join("\r\n")??"";
function subjectWords(s){
  let chunk="";const out=[];
  for(const ch of s){if(enc.encode(chunk+ch).length>42){out.push("=?UTF-8?B?"+b64(enc.encode(chunk))+"?=");chunk="";}chunk+=ch;}
  if(chunk)out.push("=?UTF-8?B?"+b64(enc.encode(chunk))+"?=");
  return out.join("\r\n ");
}
export function normalizeCompose(body){
  if(!body||typeof body!=="object")bad();
  const to=recipients(body.to),cc=recipients(body.cc),bcc=recipients(body.bcc);
  const envelope=[...new Set([...to,...cc,...bcc])];
  if(envelope.length<1||envelope.length>25)bad("invalid_recipient_count");
  if(typeof body.subject!=="string"||body.subject.length>200||/[\x00-\x1f\x7f]/.test(body.subject))bad("invalid_subject");
  if(typeof body.text!=="string"||enc.encode(body.text).length>16*1024)bad("message_too_large",413);
  const attachments=body.attachments??[];
  if(!Array.isArray(attachments)||attachments.length>5)bad("attachment_limit",413);
  let total=0;
  const files=attachments.map(a=>{
    if(!a||typeof a.name!=="string"||a.name.length<1||enc.encode(a.name).length>180||/[\x00-\x1f\x7f/\\]/.test(a.name)||!a.name.isWellFormed()||a.name==="."||a.name==="..")bad("invalid_attachment_name");
    if(typeof a.base64!=="string"||a.base64.length>4*Math.ceil(MAX_ATTACH/3)||a.base64.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(a.base64))bad("invalid_attachment_data");
    let bytes;try{bytes=atob(a.base64);}catch{bad("invalid_attachment_data");}
    if(btoa(bytes)!==a.base64)bad("invalid_attachment_data");
    total+=bytes.length;if(total>MAX_ATTACH)bad("attachment_limit",413);
    return {name:a.name,base64:a.base64};
  });
  const parent=body.parentMessageId??null;
  if(parent!==null&&(typeof parent!=="string"||parent.length>250||/[^\x21-\x7e]/.test(parent)||!/^<[^<>]+>$/.test(parent)))bad("invalid_parent_message");
  return {to,cc,bcc,envelope,subject:body.subject,text:body.text,attachments:files,parent};
}
export function composeMime(grant,input,id,createdAt){
  if(!address.test(grant.email)||/[\s\x00-\x1f\x7f]/.test(grant.email)||!/^[a-f0-9]{32}$/.test(id))bad("invalid_sender");
  const messageId="<aiwamail-"+id+"@"+grant.email.split("@")[1]+">";
  const boundary="aw-"+id;
  const headers=["From: "+grant.email,"To: "+(input.to.length?input.to.join(",\r\n "):"undisclosed-recipients:;"),...(input.cc.length?["Cc: "+input.cc.join(",\r\n ")]:[]),"Subject: "+subjectWords(input.subject),"Date: "+new Date(createdAt).toUTCString(),"Message-ID: "+messageId,...(input.parent?["In-Reply-To: "+input.parent,"References: "+input.parent]:[]),"MIME-Version: 1.0"];
  const textPart=["Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",fold(b64(enc.encode(input.text.replace(/\r\n|\r|\n/g,"\r\n"))))];
  let lines;
  if(input.attachments.length){
    lines=[...headers,'Content-Type: multipart/mixed; boundary="'+boundary+'"',"","--"+boundary,...textPart];
    for(const a of input.attachments)lines.push("--"+boundary,'Content-Type: application/octet-stream','Content-Disposition: attachment;\r\n filename*=UTF-8'+"''"+encodeURIComponent(a.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),"Content-Transfer-Encoding: base64","",fold(a.base64));
    lines.push("--"+boundary+"--","");
  }else lines=[...headers,...textPart,""];
  const raw=lines.join("\r\n");
  // Bcc addresses only in SMTP envelope, never in transmitted or Sent headers.
  const payload={raw,recipients:input.envelope};
  if(enc.encode(JSON.stringify(payload)).length>MAX_PAYLOAD)bad("message_too_large",413);
  return {messageId,payload};
}
