import {smtpBudget} from "../delivery/admission.mjs";
import {draftOperations} from "../mail/drafts.mjs";
import {matchRoute,sessionFeatures,localOrigin,d1Only,pilotMailbox} from "./policy.mjs";
import { authService,AuthError } from "./service.mjs";
import { makeKeys } from "./crypto.mjs";
import { makeVerifier,configuredHost } from "./miab.mjs";
import { makeMailBackend } from "../mail/imap.mjs";
import { mailCache } from "../mail/cache.mjs";
import { mailService } from "../mail/service.mjs";
import { deliveryLedger } from "../delivery/ledger.mjs";
import { deliveryService } from "../delivery/service.mjs";
import { makeSentReconciler } from "../delivery/sent.mjs";
import { submitSmtp } from "../../../spikes/miab/protocol.mjs";
import {intelligenceStore} from "../intelligence/store.mjs";
import {intelligenceService} from "../intelligence/service.mjs";
import {accountStore} from "../account/store.mjs";
import {makeQuotaReader} from "../account/quota.mjs";
import {passwordAdapter,passwordCoordinator} from "../account/password.mjs";
import {accountService} from "../account/service.mjs";
import {davClient} from "../groupware/dav.mjs";
import {bookingStore} from "../groupware/bookings.mjs";
import {groupwareService} from "../groupware/service.mjs";
const COOKIE="__Host-aiwamail-v2";
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...headers}});
const expired=()=>COOKIE+"=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0";
const cookie=(token,expires)=>COOKIE+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+Math.max(0,Math.floor((expires-Date.now())/1000));
function sessionCookie(request){
  const matches=(request.headers.get("Cookie")??"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+"="));
  return matches.length===1?matches[0].slice(COOKIE.length+1):null;
}
async function readBody(request,max=4096) {
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")??""))throw new AuthError("json_required",415);
  const length=request.headers.get("Content-Length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))throw new AuthError("body_too_large",413);
  if(!request.body)throw new AuthError("invalid_json");
  const reader=request.body.getReader();let size=0;const chunks=[];
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw new AuthError("body_too_large",413);}chunks.push(value);}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  try {const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))throw Error();return body;}
  catch{throw new AuthError("invalid_json");}
}
export function makeHandler(connect,parser) {
  return async (request,env)=>{
    const url=new URL(request.url);
    // No public/production exposure. Host guard is defense in depth, not a deployment authorization.
    if(!localOrigin(url,env))return json({error:"not_found"},404);
    const route=matchRoute(request.method,url,env);
    if(!route)return json({error:"not_found"},404);
    const {isMail,path}=route;
    if(request.headers.has("Authorization"))return json({error:"forbidden"},403);
    const origin=request.headers.get("Origin"),site=request.headers.get("Sec-Fetch-Site");
    if((origin!==null&&origin!==url.origin)||site==="cross-site"||site==="same-site"||(request.method==="POST"&&origin!==url.origin))return json({error:"forbidden"},403);
    const token=sessionCookie(request);
    try{
      if(!d1Only(env)||!env.AUTH_RATE_LIMIT||typeof env.AUTH_RATE_LIMIT.limit!=="function")throw new AuthError("service_unavailable",503);
      // Mandatory perimeter limiter before D1. Local profile intentionally has one source IP.
      const {success}=await env.AUTH_RATE_LIMIT.limit({key:"local-auth"});
      if(!success)throw new AuthError("rate_limited",429);
      const keys=await makeKeys(env.AIWAMAIL_AUTH_KEY,env.AIWAMAIL_ENCRYPTION_KEY??env.AIWAMAIL_AUTH_KEY,env.AIWAMAIL_PREVIOUS_ENCRYPTION_KEY??null);
      const verify=makeVerifier(connect,env.MIAB_AUTH_HOST);
      const auth=authService({db:env.DB,keys,verify:input=>pilotMailbox(env,input.email)?verify(input):Promise.resolve("denied")});
      const ip="local-test";
      // Authenticate mail routes before reading larger draft payloads or opening any socket.
      const info=route.authenticated?await auth.info(token):null;
      if(info&&(!pilotMailbox(env,info.primaryEmail)||info.mailboxes.some(m=>!pilotMailbox(env,m.email))))throw new AuthError("unauthenticated",401);
      if(info&&!sessionFeatures(env,info)[route.feature])throw new AuthError("not_found",404);
      const body=request.method==="POST"?await readBody(request,route.max):null;
      if(isMail){
        if(typeof parser!=="function")throw new AuthError("service_unavailable",503);
        const host=configuredHost(env.MIAB_AUTH_HOST),backend=makeMailBackend(connect,host);
        if(path.startsWith("/groupware/")){
          const service=groupwareService({auth,dav:davClient({host,base:env.MIAB_DAV_BASE||undefined}),bookings:bookingStore(env.DB,keys),env});
          return json(await service.dispatch(path,token,body));
        }
        if(path.startsWith("/account/")){
          const service=accountService({auth,store:accountStore(env.DB,keys),quota:makeQuotaReader(connect,host),coordinator:passwordCoordinator(env.DB),change:passwordAdapter(env),env});
          const result=await service.dispatch(path,token,body,ip);
          return json(result,200,result.reauthenticate?{"Set-Cookie":expired()}:{});
        }
        if(path.startsWith("/ai/")){
          const service=intelligenceService({auth,store:intelligenceStore(env.DB,keys),backend,parser,env});
          return json(await service.dispatch(path,token,body,ip));
        }
        if(path.startsWith("/delivery/")){
          const service=deliveryService({auth,ledger:deliveryLedger(env.DB,keys),reserveSmtp:smtpBudget(env.DB,keys),backend,parser,env,submit:(g,payload,beforeData)=>submitSmtp(connect,{host,email:g.email,password:g.password},payload,beforeData),reconcile:makeSentReconciler(connect,host)});
          return json(await service.dispatch(path,token,body));
        }
        const service=mailService({auth,backend,cache:mailCache(env.DB,keys),parser,drafts:draftOperations(env.DB,keys)});
        const result=await service.dispatch(path,token,body);
        return result instanceof Response?result:json(result);
      }
      switch(path){
        case "/booking/page":
        case "/booking/request":
        case "/booking/status":
        case "/booking/cancel":{
          if((path.endsWith("/page")||path.endsWith("/request"))&&(env.AIWAMAIL_DAV_TEST!=="yes"||env.AIWAMAIL_BOOKING_TEST!=="yes"))throw new AuthError("not_found",404);
          const admission=pilotMailbox(env,env.AIWAMAIL_DAV_TEST_EMAIL)?env.AIWAMAIL_DAV_TEST_EMAIL.toLowerCase():null;
          const store=bookingStore(env.DB,keys,Date.now,admission);
          return json(path.endsWith("/page")?await store.publicPage(body.pageId):path.endsWith("/request")?await store.request(body):await store.guestStatus(body,path.endsWith("/cancel")));
        }
        case "/recovery/request":{
          await auth.recoveryRate(ip);
          if(env.AIWAMAIL_ACCOUNT_TEST==="yes"&&typeof body.email==="string"&&body.email.toLowerCase()===env.AIWAMAIL_ACCOUNT_TEST_EMAIL?.toLowerCase())await accountStore(env.DB,keys).recovery(body.email,body.code);
          return json({received:true});
        }
        case "/login":{
          if(token){
            try {await auth.info(token);throw new AuthError("already_authenticated",409);}
            catch(err){if(!(err instanceof AuthError&&err.code==="unauthenticated"))throw err;}
          }
          const result=await auth.login(body,ip);
          return json({sessionId:result.sessionId,expiresAt:result.expires},200,{"Set-Cookie":cookie(result.token,result.expires)});
        }
        case "/features":return json(sessionFeatures(env,info));
        case "/session":return json({...info,features:sessionFeatures(env,info)});
        case "/sessions":return json({sessions:await auth.sessions(token)});
        case "/link":return json(await auth.link(token,body,ip),201);
        case "/unlink":await auth.unlink(token,body.id);return json({ok:true});
        case "/revoke":{const result=await auth.revoke(token,body.id);return json({ok:true},200,result.current?{"Set-Cookie":expired()}:{});}
        case "/logout":await auth.logout(token);return json({ok:true},200,{"Set-Cookie":expired()});
        case "/mfa/start":return json(await auth.startMfa(token,body,ip));
        case "/mfa/confirm":return json(await auth.confirmMfa(token,body,ip),200,{"Set-Cookie":expired()});
        case "/mfa/disable":return json(await auth.disableMfa(token,body,ip),200,{"Set-Cookie":expired()});
      }
    }catch(err){
      if(err instanceof AuthError)return json({error:err.code},err.status,err.status===429?{"Retry-After":"900"}:{});
      // Never emit exception text, SQL, tokens or credentials.
      return json({error:"service_unavailable"},503);
    }
    return json({error:"not_found"},404);
  };
}
