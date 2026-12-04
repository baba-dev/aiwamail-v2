import {SaxesParser} from "saxes";
import {bad} from "../mail/contract.mjs";
import {configuredHost} from "../auth/miab.mjs";
const D="DAV:",C="urn:ietf:params:xml:ns:caldav",A="urn:ietf:params:xml:ns:carddav";
const XML='<?xml version="1.0" encoding="UTF-8"?>';
const ns=' xmlns:d="DAV:" xmlns:c="'+C+'" xmlns:a="'+A+'"';
const esc=x=>String(x).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[ch]);
const key=(uri,local)=>uri+"|"+local;
const children=(n,uri,local)=>n?.children.filter(x=>x.key===key(uri,local))??[];
const child=(n,uri,local)=>children(n,uri,local)[0];
const value=(n,uri,local)=>child(n,uri,local)?.text??null;
export function xmlTree(text){
 if(typeof text!=="string"||text.length>262144||/<!DOCTYPE|<!ENTITY/i.test(text))bad("dav_xml_invalid",502);
 const stack=[];let root=null,count=0;
 try{
  const p=new SaxesParser({xmlns:true});
  p.on("doctype",()=>{throw Error("doctype");});
  p.on("error",e=>{throw e;});
  p.on("opentag",tag=>{
   if(++count>12000||stack.length>=24)throw Error("limit");
   const n={key:key(tag.uri,tag.local),text:"",children:[]};
   if(stack.length)stack.at(-1).children.push(n);else root=n;stack.push(n);
  });
  const append=s=>{if(stack.length)stack.at(-1).text+=s;};
  p.on("text",append);p.on("cdata",append);p.on("closetag",()=>stack.pop());
  p.write(text).close();
 }catch{bad("dav_xml_invalid",502);}
 if(!root||stack.length)bad("dav_xml_invalid",502);return root;
}
export function multistatus(text){
 const root=xmlTree(text);if(root.key!==key(D,"multistatus"))bad("dav_xml_invalid",502);
 return children(root,D,"response").map(r=>{
  const href=value(r,D,"href"),props=new Map();
  if(!href)bad("dav_xml_invalid",502);
  const status=value(r,D,"status");if(status&&!/^HTTP\/\d(?:\.\d)? 200(?: |$)/.test(status))bad("dav_partial_failure",502);
  for(const ps of children(r,D,"propstat")){
   if(!/^HTTP\/\d(?:\.\d)? 200(?: |$)/.test(value(ps,D,"status")??""))continue;
   for(const n of child(ps,D,"prop")?.children??[]){if(props.has(n.key))bad("dav_xml_invalid",502);props.set(n.key,n);}
  }
  return {href,props};
 });
}
export function davPath(origin,base,href,parent=null){
 // Never accept URL credentials, escaped separators, traversal, queries or foreign hosts.
 if(typeof href!=="string"||href.length>1024||/[\x00-\x20\x7f\\?#]|%(?:2f|5c|25|00|0a|0d)/i.test(href)||/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(href))bad("dav_href_invalid",502);
 let u;try{u=new URL(href,origin);}catch{bad("dav_href_invalid",502);}
 if(u.origin!==origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(base))bad("dav_href_invalid",502);
 if(parent&&!u.pathname.startsWith(parent))bad("dav_href_invalid",502);
 return u.pathname;
}
const prop=(r,uri,local)=>r.props.get(key(uri,local));
const hrefProp=(r,uri,local)=>value(prop(r,uri,local),D,"href");
const date=n=>new Date(n).toISOString().replace(/[-:]|\.\d{3}/g,"");
export function timeRange(start,end,max=45*86400000){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<Date.UTC(2000,0,1)||end>Date.UTC(2100,0,1)||end<=start||end-start>max)bad("invalid_calendar_range");
 return {start,end};
}
export function davClient({host,base="/cloud/remote.php/dav/",fetcher=fetch}){
 const origin="https://"+configuredHost(host);
 if(!["/cloud/remote.php/dav/","/remote.php/dav/"].includes(base))bad("dav_not_configured",503);
 const checked=(href,parent)=>davPath(origin,base,href,parent);
 async function call(g,path,method,body,headers={}){
  path=checked(path);const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
  try{
   const res=await fetcher(origin+path,{method,redirect:"error",cache:"no-store",signal:abort.signal,headers:{Authorization:"Basic "+btoa(g.email+":"+g.password),...headers,...(body!==undefined?{"Content-Type":method==="PUT"?(headers["Content-Type"]??"text/plain"):"application/xml; charset=utf-8"}:{})},body});
   if(res.status===401||res.status===403){await res.body?.cancel();bad("dav_access_unavailable",403);}
   if(res.status===412){await res.body?.cancel();bad("dav_conflict",409);}
   if(!res.ok){
    await res.body?.cancel();
    // Report a specific safe failure instead of hiding every DAV fault behind dav_unavailable.
    // Writes may have reached the server, so never classify them as safely retryable.
    if(method==="PUT"||method==="DELETE")bad("dav_write_unknown",503);
    if(res.status===404)bad("dav_endpoint_not_found",503);
    if(res.status===405)bad("dav_method_rejected",503);
    if(res.status===408||res.status===504)bad("dav_timeout",503);
    if(res.status===429)bad("dav_rate_limited",503);
    if(res.status>=500)bad("dav_server_error",503);
    bad("dav_unavailable",503);
   }
   if(method==="PUT"||method==="DELETE"){await res.body?.cancel();if(!(method==="PUT"?[200,201,204]:[200,204]).includes(res.status))bad("dav_write_unknown",503);return {etag:res.headers.get("ETag")};}
   if(res.status!==207||!res.body){await res.body?.cancel();bad("dav_response_invalid",502);}
   const reader=res.body.getReader(),parts=[];let total=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>262144){await reader.cancel();bad("dav_response_limit",413);}parts.push(value);}}finally{reader.releaseLock();}
   const bytes=new Uint8Array(total);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}
   return multistatus(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  }catch(e){
   if(e?.code&&Number.isInteger(e.status))throw e;
   bad(method==="PUT"||method==="DELETE"?"dav_write_unknown":e?.name==="AbortError"?"dav_timeout":"dav_transport_error",503);
  }
  finally{clearTimeout(timer);}
 }
 async function props(g,path,depth,names){
  return call(g,path,"PROPFIND",XML+"<d:propfind"+ns+"><d:prop>"+names+"</d:prop></d:propfind>",{Depth:String(depth)});
 }
 function exact(rows,path){const found=rows.filter(r=>checked(r.href)===path);if(found.length!==1)bad("dav_discovery_invalid",502);return found[0];}
 async function discover(g,kind){
  const first=exact(await props(g,base,0,"<d:current-user-principal/>"),base);
  const principal=checked(hrefProp(first,D,"current-user-principal"));
  const type=kind==="calendar"?C:A,tag=kind==="calendar"?"c:calendar-home-set":"a:addressbook-home-set";
  const entry=exact(await props(g,principal,0,"<"+tag+"/>"),principal);
  const home=checked(hrefProp(entry,type,kind==="calendar"?"calendar-home-set":"addressbook-home-set"));
  if(!home.endsWith("/"))bad("dav_discovery_invalid",502);
  const rows=await props(g,home,1,"<d:displayname/><d:resourcetype/>");
  const result=[];
  for(const r of rows){
   const path=checked(r.href,home);if(path===home)continue;
   if(!child(prop(r,D,"resourcetype"),type,kind==="calendar"?"calendar":"addressbook"))continue;
   if(!path.endsWith("/")||path.slice(home.length,-1).includes("/"))bad("dav_discovery_invalid",502);
   result.push({id:path,name:(prop(r,D,"displayname")?.text??"").slice(0,160)||"Untitled"});
  }
  if(result.length>20)bad("dav_collection_limit",413);return result;
 }
 async function collection(g,kind,id){
  const list=await discover(g,kind);
  const found=list.find(x=>x.id===id);if(!found)bad("not_found",404);return found.id;
 }
 async function report(g,kind,id,range){
  const path=await collection(g,kind,id);
  const body=kind==="calendar"?XML+"<c:calendar-query"+ns+"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name=\"VCALENDAR\"><c:comp-filter name=\"VEVENT\"><c:time-range start=\""+date(range.start)+"\" end=\""+date(range.end)+"\"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>":XML+"<a:addressbook-query"+ns+"><d:prop><d:getetag/><a:address-data/></d:prop><a:filter/></a:addressbook-query>";
  const rows=await call(g,path,"REPORT",body,{Depth:"1"});
  if(rows.length>100)bad("dav_record_limit",413);
  const records=[],ids=new Set();
  for(const r of rows){
   const id=checked(r.href,path),data=prop(r,kind==="calendar"?C:A,kind==="calendar"?"calendar-data":"address-data")?.text;
   if(id===path||id.slice(path.length).includes("/")||ids.has(id)||typeof data!=="string"||data.length>32768)bad("dav_response_invalid",502);
   ids.add(id);const etag=prop(r,D,"getetag")?.text??null;
   records.push({id,etag,data});
  }
  return records;
 }
 async function write(g,kind,collectionId,id,etag,data,authorize){
  const path=await collection(g,kind,collectionId);
  const target=checked(id,path);
  if(target===path||target.slice(path.length).includes("/")||!target.endsWith(kind==="calendar"?".ics":".vcf"))bad("invalid_dav_object");
  if(etag!==null&&(typeof etag!=="string"||etag.length>200||!/^"[\x21\x23-\x7e]+"$/.test(etag)))bad("invalid_etag");
  if(data===null&&etag===null)bad("invalid_etag");
  await authorize();
  return call(g,target,data===null?"DELETE":"PUT",data===null?undefined:data,{...(etag===null?{"If-None-Match":"*"}:{"If-Match":etag}),"Content-Type":kind==="calendar"?"text/calendar; charset=utf-8":"text/vcard; charset=utf-8"});
 }
 return {discover,report,write};
}
