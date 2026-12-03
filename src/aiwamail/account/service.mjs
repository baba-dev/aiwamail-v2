import {bad,validGrant} from "../mail/contract.mjs";
import {AuthError} from "../auth/service.mjs";
import {newPassword,adapterConfig} from "./password.mjs";
export function accountService({auth,store,quota,coordinator,change,env}){
 const pilot=g=>env.AIWAMAIL_ACCOUNT_TEST==="yes"&&typeof env.AIWAMAIL_ACCOUNT_TEST_EMAIL==="string"&&g.email===env.AIWAMAIL_ACCOUNT_TEST_EMAIL.toLowerCase();
 return {async dispatch(path,token,body,ip){
  if(!validGrant(body.grantId))bad("invalid_grant");
  const c=await auth.intelligenceContext(token);
  if(path==="/account/password/change"){
   return auth.withMailbox(token,body.grantId,async g=>{
    if(g.email!==c.primaryEmail||!pilot(g)||env.MIAB_PASSWORD_CHANGE_ENABLED!=="yes")bad("password_change_disabled",403);
    if(!adapterConfig(env))bad("password_adapter_unavailable",503);
    const next=newPassword(body.newPassword,body.password);
    await auth.intelligenceReauth(token,body,ip);
    await auth.assertGrant(token,g.grantId);
    const claim=await coordinator.begin(g);
    let result="unknown";
    try{result=await change(g.email,body.password,next);}catch{/* quarantine */}
    await coordinator.finish(g,claim,result);
    return {state:result,reauthenticate:true};
   });
  }
  try{
   const result=await auth.withMailbox(token,body.grantId,async g=>{
    switch(path){
     case "/account/overview":return {email:g.email,primary:g.email===c.primaryEmail,identities:[{email:g.email,verified:true}],profile:await store.profile(g),passwordChangeEnabled:g.email===c.primaryEmail&&pilot(g)&&env.MIAB_PASSWORD_CHANGE_ENABLED==="yes"&&!!adapterConfig(env),reviewRequestsEnabled:g.email===c.primaryEmail&&pilot(g),recoveryConfigured:g.email===c.primaryEmail&&await store.recoveryConfigured(g)};
     case "/account/quota":return quota(g);
     case "/account/profile":return store.save(g,body);
     case "/account/requests":if(g.email!==c.primaryEmail)bad("not_found",404);return {items:await store.requests(g)};
     case "/account/alias":if(g.email!==c.primaryEmail||!pilot(g))bad("account_request_disabled",403);await auth.intelligenceReauth(token,body,ip);return store.alias(g,body.alias);
     case "/account/request/cancel":if(g.email!==c.primaryEmail||!pilot(g))bad("account_request_disabled",403);return store.cancel(g,body.id);
     case "/account/recovery/revoke":if(g.email!==c.primaryEmail||!pilot(g))bad("account_request_disabled",403);await auth.intelligenceReauth(token,body,ip);return store.revokeRecovery(g);
     case "/account/recovery/enroll":if(g.email!==c.primaryEmail||!pilot(g))bad("account_request_disabled",403);await auth.intelligenceReauth(token,body,ip);return store.enroll(g);
     default:bad("not_found",404);
    }
   });
   await auth.assertGrant(token,body.grantId);return result;
  }catch(e){if(e instanceof AuthError&&e.code==="mailbox_reauth_required"){try{await auth.invalidateGrant(token,body.grantId);}catch{}}throw e;}
 }};
}
