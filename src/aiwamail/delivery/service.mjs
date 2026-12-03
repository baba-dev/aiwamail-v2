import {deliveryAllowed} from "./admission.mjs";
import {MAX_ATTACHMENT_BYTES} from "../mail/limits.mjs";
import {normalizeCompose} from "./compose.mjs";
import {bad,validGrant,ref} from "../mail/contract.mjs";
import {parseMessage,readEditableDraft} from "../mail/mime.mjs";
export function deliveryService({auth,ledger,submit,reconcile,backend,parser,env,reserveSmtp,now=Date.now}){
  // Local test profile: explicit operator switch and a single fixed synthetic mailbox.
  function testOnly(g,payload){
    if(!deliveryAllowed(env,g,payload))bad("test_delivery_not_authorized",403);
  }
  async function withAuthorizedMailbox(token,body,op){
    if(!validGrant(body.grantId))bad("invalid_grant");
    const result=await auth.withMailbox(token,body.grantId,g=>op(g,()=>auth.assertGrant(token,body.grantId)));
    await auth.assertGrant(token,body.grantId);return result;
  }
  async function send(g,authorize,id){
    // Check switch even on replay; status/reconciliation remain available without SMTP.
    const current=await ledger.settle(g,id);
    if(current.state!=="queued")return ledger.publicRow(current);
    const payload=await ledger.payload(g,current);
    testOnly(g,payload);
    await authorize();
    const claimed=await ledger.claimSend(g,id);
    if(!claimed)return ledger.publicRow(await ledger.settle(g,id));
    const result=await submit(g,payload,async()=>{await authorize();if(reserveSmtp)await reserveSmtp(g,payload.recipients.length);await ledger.armSend(g,id,claimed.claim);});
    const final=await ledger.finishSend(g,id,claimed.claim,result);
    // Persist SMTP acceptance first. Sent is deliberately an independent explicit call.
    return ledger.publicRow(final);
  }
  async function sent(g,authorize,id){
    const current=await ledger.settle(g,id);
    if(current.state!=="accepted"||!["pending","unknown"].includes(current.sent_state))return ledger.publicRow(current);
    const payload=await ledger.payload(g,current);
    testOnly(g,payload);
    await authorize();
    const claimed=await ledger.claimSent(g,id);
    if(!claimed)return ledger.publicRow(await ledger.settle(g,id));
    const result=await reconcile(g,claimed.row,payload,{allowAppend:claimed.allowAppend,beforeAppend:async()=>{await authorize();await ledger.armSent(g,id,claimed.claim);}});
    return ledger.publicRow(await ledger.finishSent(g,id,claimed.claim,result,claimed.allowAppend));
  }
  return {async dispatch(path,token,body){
    return withAuthorizedMailbox(token,body,async(g,authorize)=>{
      switch(path){
        case "/delivery/queue":{
          const input={to:body.to,cc:body.cc,bcc:body.bcc,subject:body.subject,text:body.text,attachments:body.attachments};
          if(body.resumeDraft!==undefined){
            if(body.replyTo!==undefined||body.forwardAttachments!==undefined)bad("invalid_compose_mode");
            const source=ref(body.resumeDraft);if(source.grantId!==g.grantId)bad("cross_mailbox_reply",409);
            const {parent}=await readEditableDraft(g,source,backend,parser);if(parent)input.parentMessageId=parent;
          }
          if(body.replyTo){
            const q=ref(body.replyTo);
            if(q.grantId!==g.grantId)bad("cross_mailbox_reply",409);
            const mail=await parseMessage(await backend.raw(g,q),parser);
            if(!mail.messageId)bad("reply_identity_unavailable",409);
            input.parentMessageId=mail.messageId;
          }
          // Explicitly selected forward attachments, from the same authenticated message only.
          if(body.forwardAttachments!==undefined){
            const source=ref(body.forwardAttachments?.source);
            const indexes=body.forwardAttachments?.indexes;
            if(source.grantId!==g.grantId||!Array.isArray(indexes)||indexes.length>5||new Set(indexes).size!==indexes.length||indexes.some(x=>!Number.isInteger(x)||x<0))bad("invalid_forward_attachments");
            const mail=await parseMessage(await backend.raw(g,source),parser);
            const parts=indexes.map(i=>{
              const part=mail.attachments[i];
              if(!part||part.size>MAX_ATTACHMENT_BYTES)bad("attachment_limit",413);
              let binary="";for(const byte of part.content)binary+=String.fromCharCode(byte);
              const name=part.name.replace(/[\x00-\x1f\x7f/\\]/g,"_").slice(0,100);
              return {name:!name||name==="."||name===".."?"attachment.bin":name,base64:btoa(binary)};
            });
            if(input.attachments!==undefined&&!Array.isArray(input.attachments))bad("invalid_attachments");
            input.attachments=[...(input.attachments??[]),...parts];
          }
          const normalized=normalizeCompose(input);
          testOnly(g,{recipients:normalized.envelope});
          await authorize();
          return ledger.enqueue(g,body.idempotencyKey,normalized,body.notBefore??0);
        }
        case "/delivery/send":return send(g,authorize,body.id);
        case "/delivery/sent":return sent(g,authorize,body.id);
        case "/delivery/status":return ledger.publicRow(await ledger.settle(g,body.id));
        case "/delivery/list":return {items:await ledger.list(g)};
        case "/delivery/cancel":return ledger.cancel(g,body.id);
        case "/delivery/discard":if(body.confirm!==true)bad("confirmation_required");return ledger.discard(g,body.id);
        default:bad("not_found",404);
      }
    });
  }};
}
