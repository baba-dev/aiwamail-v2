import {bad} from "../mail/contract.mjs";
export const MODEL="openai/gpt-oss-20b";
export const ENDPOINT="https://api.groq.com/openai/v1/chat/completions";
export const MAX_COMPLETION=512;
const enc=new TextEncoder();
export const validKey=k=>typeof k==="string"&&k.length>=24&&k.length<=256&&/^gsk_[A-Za-z0-9_-]+$/.test(k);
export function reservation(messages){
  // Byte-count upper estimate with protocol overhead; not a provider tokenizer.
  const n=enc.encode(JSON.stringify(messages)).length+512+MAX_COMPLETION;
  if(n>6000)bad("ai_context_too_large",413);
  return n;
}
export async function complete(key,messages,fetcher=fetch){
  if(!validKey(key))bad("ai_not_configured",503);
  const timer=new AbortController(),timeout=setTimeout(()=>timer.abort(),20000);
  try{
    const response=await fetcher(ENDPOINT,{method:"POST",redirect:"error",cache:"no-store",signal:timer.signal,headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:MODEL,messages,max_completion_tokens:MAX_COMPLETION,reasoning_effort:"low",temperature:0.3,stream:false})});
    if(!response.ok){try{await response.body?.cancel();}catch{}if(response.status===429)bad("ai_provider_limited",429);if([401,403].includes(response.status))bad("ai_key_rejected",409);bad("ai_provider_unavailable",503);}
    if(!response.body)bad("ai_provider_unavailable",503);
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();bad("ai_response_too_large",502);}chunks.push(value);}}
    finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    const choice=data.choices?.[0],answer=choice?.message?.content;
    if(typeof answer!=="string"||!answer.trim()||answer.length>12000||choice.message.tool_calls?.length||!["stop","length"].includes(choice.finish_reason))bad("ai_response_invalid",502);
    return {text:answer,model:MODEL,truncated:choice.finish_reason==="length"};
  }catch(e){if(e?.code&&Number.isInteger(e.status))throw e;bad("ai_provider_unavailable",503);}
  finally{clearTimeout(timeout);}
}
