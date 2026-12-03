export class ApiError extends Error{
  constructor(code,status){super(code);this.code=code;this.status=status;}
}
export async function api(path,body,options={}){
  const result=await fetch("/api/v2/"+path,{method:body===undefined?"GET":"POST",credentials:"same-origin",cache:"no-store",redirect:"error",headers:body===undefined?{}:{"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:options.signal});
  if(!result.ok){let code="service_unavailable";try{code=(await result.json()).error||code;}catch{}throw new ApiError(code,result.status);}
  return options.blob?result.blob():result.json();
}
export const messageRef=m=>({grantId:m.grantId,folder:m.folder,uid:m.uid,uidValidity:m.uidValidity});
export const messageKey=m=>JSON.stringify([m.grantId,m.folder,m.uidValidity,m.uid]);
export function mergeMessages(previous,next){const map=new Map(previous.map(m=>[messageKey(m),m]));for(const m of next)map.set(messageKey(m),m);return [...map.values()].sort((a,b)=>b.receivedAt-a.receivedAt||a.grantId.localeCompare(b.grantId)||b.uid-a.uid);}
export function newKey(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");}
export function newOperationKey(now=Date.now()){return "v2:"+String(now).padStart(13,"0")+":"+newKey();}
export const addresses=value=>value.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean);
export function deliveryActions(row,now=Date.now()){
  return {send:row.state==="queued"&&row.notBefore<=now,cancel:row.state==="queued",reconcile:row.state==="accepted"&&row.payloadAvailable&&["pending","unknown"].includes(row.sentState),uncertain:row.state==="unknown"||row.state==="data_pending"||row.sentState==="unknown"};
}
export function bytesLabel(n){return n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KB":(n/1048576).toFixed(1)+" MB";}
