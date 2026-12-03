// The only customer runtime is the isolated D1 Worker. Production remains explicitly blocked.
const AUTH="/api/v2/auth",MAIL="/api/v2/mail";
const entries=[];
function add(prefix,method,paths,feature,max=4096,authenticated=prefix===MAIL){
 for(const path of paths)entries.push(Object.freeze({url:prefix+path,path,method,feature,max,authenticated,isMail:prefix===MAIL}));
}
add(AUTH,"GET",["/session","/sessions","/features"],"core",0,true);
add(AUTH,"POST",["/login","/link","/unlink","/revoke","/logout","/mfa/start","/mfa/confirm","/mfa/disable"],"core");
add(AUTH,"POST",["/recovery/request"],"recoveryRequest");
add(AUTH,"POST",["/booking/page","/booking/request"],"bookingAdmission");
add(AUTH,"POST",["/booking/status","/booking/cancel"],"booking");
add(MAIL,"POST",["/folders","/page","/search","/unified","/message","/download","/flag","/move","/copy","/trash","/folder/create","/folder/rename","/compose/context"],"core");
add(MAIL,"POST",["/draft/create"],"core",32768);
add(MAIL,"POST",["/delivery/queue"],"deliveryWrite",128*1024);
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
 const dav=yes(env,"AIWAMAIL_DAV_TEST")&&email(env.AIWAMAIL_DAV_TEST_EMAIL);
 const davWrite=dav&&yes(env,"AIWAMAIL_DAV_WRITE_TEST");
 const booking=dav&&yes(env,"AIWAMAIL_BOOKING_TEST");
 const accountRequests=yes(env,"AIWAMAIL_ACCOUNT_TEST")&&email(env.AIWAMAIL_ACCOUNT_TEST_EMAIL);
 return Object.freeze({core:true,deliveryWrite:yes(env,"MIAB_DELIVERY_TEST_SEND")&&email(env.MIAB_DELIVERY_TEST_EMAIL),aiSettings:true,ai:yes(env,"AIWAMAIL_AI_TEST")&&email(env.AIWAMAIL_AI_TEST_EMAIL),accountRequests,recoveryRequest:true,password:accountRequests&&yes(env,"MIAB_PASSWORD_CHANGE_ENABLED"),dav,davWrite,booking,bookingAdmission:booking,bookingConfirm:booking&&davWrite,drive:false,teams:false,mcp:false,jmap:false,admin:false,signup:false});
}
export function matchRoute(method,url,env){
 // Reject query parameters on the JSON API to avoid unreviewed inputs and secret leakage.
 if(url.search)return null;
 const route=routes.get(method+" "+url.pathname);
 return route&&features(env)[route.feature]?route:null;
}
export function localOrigin(url,env){
 return url.origin==="http://127.0.0.1:8790"&&env.AIWAMAIL_AUTH_LOCAL==="yes";
}
export function d1Only(env){
 const forbidden=["DATABASE_URL","DATABASE_AUTH_TOKEN","HYPERDRIVE","R2","BUCKET","AI","SEND_EMAIL","GITHUB_UPDATE_TOKEN","CF_TOKEN","CLOUDFLARE_API_TOKEN"];
 if(forbidden.some(k=>env[k]!==undefined&&env[k]!==null&&env[k]!==""))return false;
 if(env.DATABASE_DRIVER&&env.DATABASE_DRIVER!=="d1"||env.MAILFLARE_DB_DIALECT&&env.MAILFLARE_DB_DIALECT!=="sqlite"||env.MAILFLARE_RUNTIME&&env.MAILFLARE_RUNTIME!=="worker")return false;
 return typeof env.DB?.prepare==="function"&&typeof env.DB?.batch==="function"&&typeof env.DB?.createDrizzle!=="function";
}
