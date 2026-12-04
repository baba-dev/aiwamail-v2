import {bad,validGrant} from "../mail/contract.mjs";
import {randomToken} from "../auth/crypto.mjs";
import {pilotMailbox} from "../auth/policy.mjs";
import {timeRange} from "./dav.mjs";
import {eventData,contactData,readEvent,readContact} from "./objects.mjs";
import {proposedSlots,available,confirmBooking} from "./bookings.mjs";
export function groupwareService({auth,dav,bookings,env,now=Date.now}){
 const pilot=g=>env.AIWAMAIL_DAV_PILOT==="yes"&&pilotMailbox(env,g.email)||env.AIWAMAIL_DAV_TEST==="yes"&&typeof env.AIWAMAIL_DAV_TEST_EMAIL==="string"&&g.email===env.AIWAMAIL_DAV_TEST_EMAIL.toLowerCase();
 const canBook=g=>pilot(g)&&(env.AIWAMAIL_BOOKING_TEST==="yes"||env.AIWAMAIL_BOOKING_PILOT==="yes");
 return {async dispatch(path,token,body){
  if(!validGrant(body.grantId))bad("invalid_grant");
  const context=await auth.intelligenceContext(token);
  const result=await auth.withMailbox(token,body.grantId,async g=>{
   if(!pilot(g))bad("dav_test_not_authorized",403);
   const authorize=()=>auth.assertGrant(token,g.grantId);
   if(path.startsWith("/groupware/bookings/")){
    if(g.email!==context.primaryEmail||!canBook(g))bad("booking_test_disabled",403);
    switch(path){
     case "/groupware/bookings/list":return bookings.list(g);
     case "/groupware/bookings/publish":{
      const slots=proposedSlots(body.slots,now()),range={start:slots[0].start,end:slots.at(-1).end};
      const free=available(await dav.report(g,"calendar",body.collectionId,range),slots);
      if(!free.length)bad("booking_no_free_slots",409);
      await authorize();return bookings.publish(g,body.title,body.collectionId,free);
     }
     case "/groupware/bookings/unpublish":return bookings.unpublish(g);
     case "/groupware/bookings/confirm":if(env.AIWAMAIL_DAV_WRITE_TEST!=="yes"&&env.AIWAMAIL_DAV_WRITE_PILOT!=="yes")bad("dav_write_disabled",403);return confirmBooking(g,body.id,bookings,dav,authorize);
     case "/groupware/bookings/reconcile":return bookings.reconcile(g,body.id,dav,authorize);
     case "/groupware/bookings/decline":return bookings.decline(g,body.id);
     default:bad("not_found",404);
    }
   }
   const kind=body.kind;if(!["calendar","contacts"].includes(kind))bad("invalid_groupware_kind");
   if(path==="/groupware/collections")return {items:await dav.discover(g,kind)};
   const range=kind==="calendar"?timeRange(body.start,body.end):null;
   const read=kind==="calendar"?readEvent:readContact;
   if(path==="/groupware/list")return {items:(await dav.report(g,kind,body.collectionId,range)).map(read)};
   if(env.AIWAMAIL_DAV_WRITE_TEST!=="yes"&&env.AIWAMAIL_DAV_WRITE_PILOT!=="yes")bad("dav_write_disabled",403);
   const encode=kind==="calendar"?eventData:contactData;
   if(path==="/groupware/create"){
    // Client idempotency token selects a stable resource; repeated PUT cannot overwrite.
    if(typeof body.operationId!=="string"||!/^[a-f0-9]{32}$/.test(body.operationId))bad("invalid_operation_id");
    const uid=body.operationId+"@aiwamail",id=body.collectionId+body.operationId+(kind==="calendar"?".ics":".vcf");
    await dav.write(g,kind,body.collectionId,id,null,encode(body.item,uid,now()),authorize);return {id};
   }
   if(!["/groupware/update","/groupware/delete"].includes(path))bad("not_found",404);
   const current=(await dav.report(g,kind,body.collectionId,range)).map(read).find(x=>x.id===body.id);
   // Never destructively rewrite unknown/complex externally created objects or booking-owned events.
   if(!current?.editable||!current.etag||current.etag!==body.etag||kind==="calendar"&&current.description.startsWith("AiwaMail booking "))bad("dav_object_read_only_or_changed",409);
   await dav.write(g,kind,body.collectionId,current.id,current.etag,path.endsWith("/delete")?null:encode(body.item,current.uid,now()),authorize);
   return {ok:true};
  });
  await auth.assertGrant(token,body.grantId);return result;
 }};
}
