// The only customer runtime is the isolated D1 Worker. Production remains explicitly blocked.
const AUTH="/api/v2/auth",MAIL="/api/v2/mail";
const entries=[];
function add(prefix,method,paths,feature,max=4096,authenticated=prefix===MAIL){
 for(const path of paths)entries.push(Object.freeze({url:prefix+path,path,method,feature,max,authenticated,isMail:prefix===MAIL}));
}
add(AUTH,"GET",["/session","/sessions","/features"],"core",0,true);
add(AUTH,"POST",["/login","/logout"],"core");
add(AUTH,"POST",["/link","/unlink","/revoke","/mfa/start","/mfa/confirm","/mfa/disable"],"core",4096,true);
add(AUTH,"POST",["/recovery/request"],"recoveryRequest");
add(AUTH,"POST",["/booking/page","/booking/request"],"bookingAdmission");
add(AUTH,"POST",["/booking/status","/booking/cancel"],"core");
add(MAIL,"POST",["/folders","/page","/search","/unified","/message","/download","/flag","/move","/copy","/trash","/folder/create","/folder/rename","/compose/context"],"core");
add(MAIL,"POST",["/draft/create"],"core",32768);
add(MAIL,"POST",["/delivery/queue"],"deliveryWrite",512*1024);
add(MAIL,"POST",["/delivery/send","/delivery/sent"],"deliveryWrite");
add(MAIL,"POST",["/delivery/status","/delivery/list","/delivery/cancel","/delivery/discard"],"core");
add(MAIL,"POST",["/ai/settings","/ai/preferences"],"aiSettings");
add(MAIL,"POST",["/ai/run"],"ai",8192);
add(MAIL,"POST",["/account/overview","/account/quota","/account/profile","/account/requests"],"core");
add(MAIL,"POST",["/account/alias","/account/request/cancel","/account/recovery/enroll","/account/recovery/revoke"],"accountRequests");
add(MAIL,"POST",["/account/password/change"],"password");
add(MAIL,"POST",["/groupware/collections","/groupware/list"],"dav");
add(MAIL,"POST",["/groupware/create","/groupware/update","/groupware/delete"],"davWrite");
add(MAIL,"POST",["/groupware/bookings/list","/groupware/bookings/publish","/groupware/bookings/unpublish","/groupware/bookings/reconcile","/groupware/bookings/decline"],"booking");
add(MAIL,"POST",["/groupware/bookings/confirm"],"bookingConfirm");
export const ROUTES=Object.freeze(entries);
const routes=new Map(entries.map(r=>[r.method+" "+r.url,r]));
if(routes.size!==entries.length)throw Error("duplicate_route");
const yes=(env,k)=>env[k]==="yes";
const email=v=>typeof v==="string"&&/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(v);
export function features(env){
 const dav=yes(env,"AIWAMAIL_DAV_PILOT")||yes(env,"AIWAMAIL_DAV_TEST")&&email(env.AIWAMAIL_DAV_TEST_EMAIL);
 const davWrite=dav&&(yes(env,"AIWAMAIL_DAV_WRITE_PILOT")||yes(env,"AIWAMAIL_DAV_WRITE_TEST"));
 const booking=dav&&(yes(env,"AIWAMAIL_BOOKING_PILOT")||yes(env,"AIWAMAIL_BOOKING_TEST"));
 const accountRequests=yes(env,"AIWAMAIL_ACCOUNT_TEST")&&email(env.AIWAMAIL_ACCOUNT_TEST_EMAIL);
 return Object.freeze({core:true,deliveryWrite:(yes(env,"MIAB_DELIVERY_TEST_SEND")&&email(env.MIAB_DELIVERY_TEST_EMAIL))||(env.AIWAMAIL_DELIVERY_MODE==="pilot"&&typeof env.AIWAMAIL_DELIVERY_RECIPIENTS==="string")||(env.AIWAMAIL_DELIVERY_MODE==="production"&&env.AIWAMAIL_RUNTIME==="production"&&yes(env,"AIWAMAIL_PRODUCTION_APPROVED")),aiSettings:true,ai:yes(env,"AIWAMAIL_AI_PILOT")||yes(env,"AIWAMAIL_AI_TEST")&&email(env.AIWAMAIL_AI_TEST_EMAIL),accountRequests,recoveryRequest:true,password:accountRequests&&yes(env,"MIAB_PASSWORD_CHANGE_ENABLED"),dav,davWrite,booking,bookingAdmission:booking,bookingConfirm:booking&&davWrite,drive:false,teams:false,mcp:false,jmap:false,admin:false,signup:false});
}
export function matchRoute(method,url,env){
 // Reject query parameters on the JSON API to avoid unreviewed inputs and secret leakage.
 if(url.search)return null;
 const route=routes.get(method+" "+url.pathname);
 return route&&features(env)[route.feature]?route:null;
}
// Only the exact existing staging and planned production hostnames can be admitted.
// A new hostname requires a reviewed code change, not just a config string.
const LOCAL="http://127.0.0.1:8790",STAGE="https://staging-mails.aiwamediagroup.com",PROD="https://mail.aiwamediagroup.com";
export function localOrigin(url,env){
 if(url.origin===LOCAL)return env.AIWAMAIL_AUTH_LOCAL==="yes"&&!env.AIWAMAIL_RUNTIME;
 if(env.AIWAMAIL_AUTH_LOCAL)return false;
 if(url.origin===STAGE)return env.AIWAMAIL_RUNTIME==="staging"&&env.AIWAMAIL_APPROVED_ORIGIN===STAGE;
 if(url.origin===PROD)return env.AIWAMAIL_RUNTIME==="production"&&env.AIWAMAIL_APPROVED_ORIGIN===PROD&&env.AIWAMAIL_PRODUCTION_APPROVED==="yes";
 return false;
}
export function trustedClientAddress(request,env){
 if(env.AIWAMAIL_AUTH_LOCAL==="yes"&&!env.AIWAMAIL_RUNTIME)return "local-test";
 // Cloudflare ingress supplies this header. Never use X-Forwarded-For.
 const ip=request.headers.get("CF-Connecting-IP");
 return typeof ip==="string"&&ip.length>=3&&ip.length<=64&&/^[a-f0-9:.]+$/i.test(ip)?ip:null;
}
export function d1Only(env){
 const forbidden=["DATABASE_URL","DATABASE_AUTH_TOKEN","HYPERDRIVE","R2","BUCKET","AI","SEND_EMAIL","GITHUB_UPDATE_TOKEN","CF_TOKEN","CLOUDFLARE_API_TOKEN"];
 if(forbidden.some(k=>env[k]!==undefined&&env[k]!==null&&env[k]!==""))return false;
 if(env.DATABASE_DRIVER&&env.DATABASE_DRIVER!=="d1"||env.MAILFLARE_DB_DIALECT&&env.MAILFLARE_DB_DIALECT!=="sqlite"||env.MAILFLARE_RUNTIME&&env.MAILFLARE_RUNTIME!=="worker")return false;
 return typeof env.DB?.prepare==="function"&&typeof env.DB?.batch==="function"&&typeof env.DB?.createDrizzle!=="function";
}

export function sessionFeatures(env,session){
 const flags=features(env),mailboxes=session.mailboxes??[];
 const has=k=>typeof env[k]==="string"&&mailboxes.some(m=>m.email===env[k].toLowerCase());
 const primary=k=>typeof env[k]==="string"&&session.primaryEmail===env[k].toLowerCase();
 const allowed=mailboxes.some(m=>pilotMailbox(env,m.email)),allowedPrimary=pilotMailbox(env,session.primaryEmail);
 const ai=flags.ai&&(yes(env,"AIWAMAIL_AI_PILOT")?allowedPrimary:primary("AIWAMAIL_AI_TEST_EMAIL"));
 const dav=flags.dav&&(yes(env,"AIWAMAIL_DAV_PILOT")?allowed:has("AIWAMAIL_DAV_TEST_EMAIL"));
 const davWrite=dav&&flags.davWrite&&(yes(env,"AIWAMAIL_DAV_WRITE_PILOT")?allowed:has("AIWAMAIL_DAV_TEST_EMAIL"));
 const booking=dav&&flags.booking&&(yes(env,"AIWAMAIL_BOOKING_PILOT")?allowedPrimary:primary("AIWAMAIL_DAV_TEST_EMAIL"));
 return {...flags,deliveryWrite:flags.deliveryWrite&&(has("MIAB_DELIVERY_TEST_EMAIL")||(env.AIWAMAIL_DELIVERY_MODE==="pilot"&&allowed)||(env.AIWAMAIL_DELIVERY_MODE==="production"&&env.AIWAMAIL_RUNTIME==="production"&&yes(env,"AIWAMAIL_PRODUCTION_APPROVED")&&allowed)),ai,accountRequests:flags.accountRequests&&primary("AIWAMAIL_ACCOUNT_TEST_EMAIL"),password:flags.password&&primary("AIWAMAIL_ACCOUNT_TEST_EMAIL"),dav,davWrite,booking,bookingAdmission:booking,bookingConfirm:booking&&davWrite};
}

export function pilotMailbox(env,email){
 if(typeof email!=="string"||!/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(email))return false;
 // Production admission requires exact operator-maintained domains; no wildcard
 // or client-provided hostname. The MIAB password is still verified remotely.
 if(env.AIWAMAIL_RUNTIME==="production"){
  if(env.AIWAMAIL_PRODUCTION_APPROVED!=="yes"||env.AIWAMAIL_APPROVED_ORIGIN!=="https://mail.aiwamediagroup.com")return false;
  const raw=env.AIWAMAIL_ALLOWED_MAILBOX_DOMAINS;
  if(typeof raw!=="string"||raw.length>1024)return false;
  const domains=raw.split(",").map(d=>d.trim().toLowerCase()).filter(Boolean);
  if(!domains.length||domains.length>15||new Set(domains).size!==domains.length||!domains.every(d=>/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(d)))return false;
  return domains.includes(email.toLowerCase().split("@")[1]);
 }
 if(typeof env.AIWAMAIL_PILOT_MAILBOXES!=="string")return false;
 const allowed=env.AIWAMAIL_PILOT_MAILBOXES.split(",").map(v=>v.trim().toLowerCase()).filter(Boolean);
 return allowed.length<=100&&new Set(allowed).size===allowed.length&&new Set(allowed.map(x=>x.split("@")[1])).size<=15&&allowed.every(v=>/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(v))&&allowed.includes(email.toLowerCase());
}
