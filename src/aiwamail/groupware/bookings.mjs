import {bad} from "../mail/contract.mjs";
import {randomToken,seal,unseal,rateKey} from "../auth/crypto.mjs";
import {timeRange} from "./dav.mjs";
import {readEvent,eventData} from "./objects.mjs";
const MINUTE=60000,DAY=86400000;
const live="EXISTS(SELECT 1 FROM aw_sessions s JOIN aw_accounts a ON a.id=s.account_id JOIN aw_grants g ON g.session_id=s.id WHERE s.id=? AND a.id=? AND g.id=? AND g.email=a.primary_email AND g.is_primary=1 AND s.epoch=a.epoch AND a.disabled=0 AND s.expires_at>?)";
const opaque=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x);
const text=(x,max)=>{if(typeof x!=="string"||!x.trim()||new TextEncoder().encode(x).length>max||/[\x00-\x1f\x7f]/.test(x))bad("invalid_booking_input");return x.trim();};
export function proposedSlots(input,now){
 if(!Array.isArray(input)||!input.length||input.length>24)bad("invalid_booking_slots");
 const slots=input.map(s=>{
  const {start,end}=timeRange(s?.start,s?.end,120*MINUTE);
  if(start<now+15*MINUTE||end>now+14*DAY||start%(15*MINUTE)||end%(15*MINUTE)||end-start<15*MINUTE)bad("invalid_booking_slots");
  return {start,end};
 }).sort((a,b)=>a.start-b.start);
 if(slots.some((s,i)=>i&&slots[i-1].end>s.start))bad("overlapping_slots");
 return slots;
}
export function available(records,slots){
 // Refuse to guess when server results contain floating/all-day/recurring or complex time data.
 const events=records.map(readEvent);
 if(events.some(e=>e.complex))bad("calendar_availability_unverified",409);
 return slots.filter(s=>!events.some(e=>e.start<s.end&&e.end>s.start));
}
const safeRow=r=>({id:r.id,start:r.start_at,end:r.end_at,state:r.state,createdAt:r.created_at});
export function bookingStore(db,keys,now=Date.now,admissionMailbox=null){
 const stmt=(s,...p)=>db.prepare(s).bind(...p),first=(s,...p)=>stmt(s,...p).first(),run=(s,...p)=>stmt(s,...p).run(),all=async(s,...p)=>(await stmt(s,...p).all()).results;
 const active=g=>[g.sessionId,g.accountId,g.grantId,now()];
 const scope=(p,id)=>["booking-guest-v1",p,id];
 async function owner(g){return first("SELECT * FROM aw_booking_pages WHERE account_id=? AND mailbox=? AND "+live,g.accountId,g.email,...active(g));}
 async function publish(g,title,calendarId,slots){
  title=text(title,120);const prior=await owner(g),id=prior?.id??randomToken(16),rev=randomToken(16),t=now();
  // Page is pinned to one calendar after creation, to avoid orphaned confirmed/unknown events.
  if(prior&&prior.calendar_id!==calendarId)bad("booking_calendar_fixed",409);
  const guard="EXISTS(SELECT 1 FROM aw_booking_pages WHERE id=? AND revision=?)";
  const results=await db.batch([
   stmt("INSERT INTO aw_booking_pages(id,account_id,mailbox,calendar_id,title,revision,published_until,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE "+live+" ON CONFLICT(account_id) DO UPDATE SET title=excluded.title,revision=excluded.revision,published_until=excluded.published_until,updated_at=excluded.updated_at WHERE aw_booking_pages.calendar_id=excluded.calendar_id AND aw_booking_pages.revision=? AND aw_booking_pages.id=excluded.id",id,g.accountId,g.email,calendarId,title,rev,t+15*MINUTE,t,...active(g),prior?.revision??""),
   stmt("DELETE FROM aw_booking_slots WHERE page_id=? AND "+guard,id,id,rev),
   ...slots.map(s=>stmt("INSERT INTO aw_booking_slots(page_id,start_at,end_at) SELECT ?,?,? WHERE "+guard,id,s.start,s.end,id,rev))
  ]);
  if(Number(results[0]?.meta?.changes)!==1)bad("booking_publish_conflict",409);
  return {id,title,publishedUntil:t+15*MINUTE,slots};
 }
 async function unpublish(g){
  await run("UPDATE aw_booking_pages SET published_until=0,revision=?,updated_at=? WHERE account_id=? AND mailbox=? AND "+live,randomToken(16),now(),g.accountId,g.email,...active(g));return {ok:true};
 }
 // Production pages are scoped to their owner at publication and use opaque IDs.
 // The single-account test restriction remains for local-only acceptance.
 const openPage=(admissionMailbox?"p.mailbox=? AND ":"")+"EXISTS(SELECT 1 FROM aw_accounts a WHERE a.id=p.account_id AND a.disabled=0) AND NOT EXISTS(SELECT 1 FROM aw_mailbox_security m WHERE m.email=p.mailbox AND m.change_claim IS NOT NULL)";
 const admissionParams=admissionMailbox?[admissionMailbox]:[];
 const free="NOT EXISTS(SELECT 1 FROM aw_booking_requests r WHERE r.page_id=s.page_id AND r.state IN ('pending','confirming','confirmed','unknown') AND r.start_at<s.end_at AND r.end_at>s.start_at)";
 async function publicPage(id){
  if(!opaque(id))bad("not_found",404);const t=now();
  const page=await first("SELECT id,title,published_until FROM aw_booking_pages p WHERE id=? AND published_until>? AND "+openPage,id,t,...admissionParams);
  if(!page)bad("not_found",404);
  const slots=await all("SELECT s.start_at AS start,s.end_at AS end FROM aw_booking_slots s WHERE s.page_id=? AND s.start_at>=? AND "+free+" ORDER BY s.start_at LIMIT 24",id,t+15*MINUTE);
  return {id:page.id,title:page.title,expiresAt:page.published_until,slots};
 }
 async function request(body){
  const {pageId,idem,start,end}=body;if(!opaque(pageId)||!opaque(idem))bad("invalid_booking_input");
  timeRange(start,end,120*MINUTE);
  const name=text(body.name,120),email=text(body.email,254);
  if(!/^[a-z0-9][a-z0-9._+-]*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email))bad("invalid_booking_email");
  const fp=await rateKey(keys,"booking-request",JSON.stringify([start,end,name,email.toLowerCase()]));
  const receipt=await rateKey(keys,"booking-receipt",JSON.stringify([pageId,idem]));
  const previous=await first("SELECT * FROM aw_booking_requests WHERE page_id=? AND idem=?",pageId,receipt);
  if(previous){if(previous.fingerprint!==fp)bad("idempotency_conflict",409);return safeRow(previous);}
  const id=randomToken(16),t=now(),envelope=await seal(keys,scope(pageId,id),JSON.stringify({name,email:email.toLowerCase()}));
  await run("INSERT INTO aw_booking_requests(id,page_id,start_at,end_at,idem,fingerprint,guest_envelope,state,created_at,updated_at) SELECT ?,s.page_id,s.start_at,s.end_at,?,?,?,'pending',?,? FROM aw_booking_slots s JOIN aw_booking_pages p ON p.id=s.page_id WHERE s.page_id=? AND s.start_at=? AND s.end_at=? AND p.published_until>? AND s.start_at>=? AND "+openPage+" AND "+free+" AND (SELECT COUNT(*) FROM aw_booking_requests WHERE page_id=?)<100 AND (SELECT COUNT(*) FROM aw_booking_requests WHERE page_id=? AND state='pending')<10 ON CONFLICT DO NOTHING",id,receipt,fp,envelope,t,t,pageId,start,end,t,t+15*MINUTE,...admissionParams,pageId,pageId);
  const row=await first("SELECT * FROM aw_booking_requests WHERE page_id=? AND idem=?",pageId,receipt);
  if(!row)bad("booking_slot_unavailable",409);
  if(row.fingerprint!==fp)bad("idempotency_conflict",409);return safeRow(row);
 }
 async function guestStatus(body,cancel=false){
  if(!opaque(body.pageId)||!opaque(body.idem))bad("not_found",404);
  const receipt=await rateKey(keys,"booking-receipt",JSON.stringify([body.pageId,body.idem]));
  if(cancel)await run("UPDATE aw_booking_requests SET state='cancelled',updated_at=? WHERE page_id=? AND idem=? AND state='pending'",now(),body.pageId,receipt);
  const row=await first("SELECT * FROM aw_booking_requests WHERE page_id=? AND idem=?",body.pageId,receipt);
  if(!row)bad("not_found",404);return safeRow(row);
 }
 async function list(g){
  const page=await owner(g);if(!page)return {page:null,items:[]};
  const rows=await all("SELECT * FROM aw_booking_requests WHERE page_id=? ORDER BY created_at DESC LIMIT 100",page.id);
  const items=[];
  for(const r of rows)items.push({...safeRow(r),guest:JSON.parse(await unseal(keys,scope(page.id,r.id),r.guest_envelope,4096))});
  return {page:{id:page.id,title:page.title,calendarId:page.calendar_id,publishedUntil:page.published_until},items};
 }
 async function get(g,id){
  if(!opaque(id))bad("not_found",404);const page=await owner(g);
  const row=page&&await first("SELECT * FROM aw_booking_requests WHERE id=? AND page_id=?",id,page.id);
  if(!row)bad("not_found",404);return {page,row};
 }
 async function claim(g,id){
  const {page,row}=await get(g,id),claim=randomToken(16),t=now();
  if(row.start_at<t+MINUTE)bad("booking_slot_expired",409);
  const claimed=await first("UPDATE aw_booking_requests SET state='confirming',claim=?,updated_at=? WHERE id=? AND page_id=? AND state='pending' AND "+live+" RETURNING id",claim,t,id,page.id,...active(g));
  if(!claimed)bad("booking_state_changed",409);return {page,row,claim};
 }
 async function finish(page,id,claim,state){
  if(!["confirmed","unknown","pending"].includes(state))bad("invalid_booking_state",500);
  await run("UPDATE aw_booking_requests SET state=?,claim=NULL,updated_at=? WHERE id=? AND page_id=? AND state='confirming' AND claim=?",state,now(),id,page.id,claim);
 }
 async function reconcile(g,id,dav,authorize){
  const {page,row}=await get(g,id);
  if(!["confirming","unknown"].includes(row.state))bad("booking_state_changed",409);
  if(row.state==="confirming"&&row.updated_at>now()-120000)bad("booking_confirmation_in_progress",409);
  const records=await dav.report(g,"calendar",page.calendar_id,{start:row.start_at,end:row.end_at});
  const found=records.find(x=>x.id===page.calendar_id+id+".ics");
  const event=found&&readEvent(found);
  // Only positive proof of the expected event can resolve a lost response.
  // Missing or modified event never frees the slot or authorizes another write.
  const verified=!!event&&!event.complex&&event.uid===id+"@aiwamail"&&event.description==="AiwaMail booking "+id&&event.start===row.start_at&&event.end===row.end_at;
  await authorize();
  const changed=await first("UPDATE aw_booking_requests SET state=?,claim=NULL,updated_at=? WHERE id=? AND page_id=? AND state=? AND updated_at=? AND "+live+" RETURNING id",verified?"confirmed":"unknown",now(),id,page.id,row.state,row.updated_at,...active(g));
  if(!changed)bad("booking_state_changed",409);
  return {state:verified?"confirmed":"unknown"};
 }
 async function decline(g,id){
  const {page}=await get(g,id);
  const row=await first("UPDATE aw_booking_requests SET state='declined',updated_at=? WHERE id=? AND page_id=? AND state='pending' AND "+live+" RETURNING id",now(),id,page.id,...active(g));
  if(!row)bad("booking_state_changed",409);return {ok:true};
 }
 return {publish,unpublish,publicPage,request,guestStatus,list,get,claim,finish,reconcile,decline};
}
export async function confirmBooking(g,id,store,dav,authorize){
 const {page,row}=await store.get(g,id);
 if(row.state!=="pending")bad("booking_state_changed",409);
 const slot={start:row.start_at,end:row.end_at};
 if(!available(await dav.report(g,"calendar",page.calendar_id,slot),[slot]).length)bad("booking_slot_busy",409);
 await authorize();
 const claim=await store.claim(g,id);
 // No unattended retry. A crash after claim blocks the slot until operator reconciliation.
 // A deterministic resource ID lets an operator locate an uncertain write.
 const uid=id+"@aiwamail",target=page.calendar_id+id+".ics";
 try{
  const data=eventData({summary:"Appointment",description:"AiwaMail booking "+id,location:"",...slot},uid,row.created_at);
  await dav.write(g,"calendar",page.calendar_id,target,null,data,authorize);
 }catch{await store.finish(page,id,claim.claim,"unknown");return {state:"unknown"};}
 await store.finish(page,id,claim.claim,"confirmed");return {state:"confirmed"};
}
