import {AuthError} from "./service.mjs";
export async function readBody(request,max=4096,deadlineMs=10000) {
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")??""))throw new AuthError("json_required",415);
  const length=request.headers.get("Content-Length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))throw new AuthError("body_too_large",413);
  if(!request.body)throw new AuthError("invalid_json");
  const reader=request.body.getReader();let size=0,timer;const chunks=[];
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new AuthError("body_timeout",408)),deadlineMs);});
  try {while(true){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;size+=value.byteLength;if(size>max)throw new AuthError("body_too_large",413);chunks.push(value);}}
  catch(error){void reader.cancel().catch(()=>{});throw error;}
  finally{clearTimeout(timer);reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  try {const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))throw Error();return body;}
  catch{throw new AuthError("invalid_json");}
}
