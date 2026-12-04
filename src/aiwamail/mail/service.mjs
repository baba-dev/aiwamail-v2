import {randomToken} from "../auth/crypto.mjs";
import {AuthError} from "../auth/service.mjs";
import {bad,ref,page,folder,validGrant,flagChange,searchTerm} from "./contract.mjs";
import {parseMessage,draftMime,attachmentResponse,readEditableDraft} from "./mime.mjs";
export function mailService({auth,backend,cache,parser,drafts}){
  async function withAuthorizedMailbox(token,id,operation){
    if(!validGrant(id))bad("invalid_grant");
    try{
      const result=await auth.withMailbox(token,id,grant=>operation(grant,()=>auth.assertGrant(token,id)));
      await auth.assertGrant(token,id);
      return result;
    }catch(e){
      if(e instanceof AuthError&&e.code==="mailbox_reauth_required"){
        try{await auth.invalidateGrant(token,id);}catch{/* Access already revoked or storage unavailable. */}
      }
      throw e;
    }
  }
  async function getPage(token,body,search=false){
    const q=page(body);
    if(search)q.term=searchTerm(body.term);
    return withAuthorizedMailbox(token,q.grantId,g=>backend.listing(g,q,cache));
  }
  async function unified(token,body){
    const info=await auth.info(token);
    const allowed=new Set(info.mailboxes.map(x=>x.id));
    const selected=body.grants??info.mailboxes.slice(0,4).map(x=>({grantId:x.id}));
    if(!Array.isArray(selected)||selected.length<1||selected.length>4)bad("unified_batch_limit");
    const seen=new Set();
    const queries=selected.map(x=>{
      const q=page({...x,folder:"INBOX",limit:x?.limit??10});
      if(!allowed.has(q.grantId))bad("not_found",404);
      if(seen.has(q.grantId))bad("duplicate_grant");
      seen.add(q.grantId);return q;
    });
    const results=[];
    // At most two active sockets; caller can request further mailbox batches.
    for(let i=0;i<queries.length;i+=2){
      results.push(...await Promise.all(queries.slice(i,i+2).map(async q=>{
        try{return {grantId:q.grantId,...await withAuthorizedMailbox(token,q.grantId,g=>backend.listing(g,q,cache))};}
        catch(e){return {grantId:q.grantId,error:e instanceof AuthError?e.code:"mail_server_unavailable",items:[]};}
      })));
    }
    // A primary grant failure can revoke the whole session during fanout. Do not return other data.
    const current=await auth.info(token),active=new Set(current.mailboxes.map(x=>x.id));
    const safe=results.map(x=>active.has(x.grantId)?x:{grantId:x.grantId,error:"mailbox_reauth_required",items:[]});
    const items=safe.flatMap(x=>x.items).sort((a,b)=>b.receivedAt-a.receivedAt||a.grantId.localeCompare(b.grantId)||b.uid-a.uid);
    return {items,mailboxes:safe.map(({items,...rest})=>rest),omittedGrantIds:[...allowed].filter(id=>!seen.has(id)),ordering:"received_at_within_returned_windows"};
  }
  async function message(token,body,download=false){
    const q=ref(body);
    return withAuthorizedMailbox(token,q.grantId,async g=>{
      const raw=await backend.raw(g,q);
      if(download)return attachmentResponse(raw,"message.eml");
      const parsed=await parseMessage(raw,parser);
      if(body.attachmentIndex!==undefined){
        if(!Number.isInteger(body.attachmentIndex)||body.attachmentIndex<0)bad("invalid_attachment");
        const part=parsed.attachments[body.attachmentIndex];
        if(!part)bad("not_found",404);
        return attachmentResponse(part.content,part.name);
      }
      return {...q,...parsed,attachments:parsed.attachments.map(({content,...meta})=>meta)};
    });
  }
  async function mutate(token,body,op){
    const q=ref(body);
    if(op==="flag")Object.assign(q,flagChange(body));
    if(op==="move"||op==="copy")q.destination=folder(body.destination??"");
    return withAuthorizedMailbox(token,q.grantId,async(g,authorize)=>{
      try{return await backend.change(g,q,op,authorize);}
      finally{await cache.invalidate(g.grantId);}
    });
  }
  async function draft(token,body){
    return withAuthorizedMailbox(token,body.grantId,async(g,authorize)=>{
      const input={to:body.to,cc:body.cc,bcc:body.bcc,subject:body.subject,text:body.text};
      if(body.resumeDraft!==undefined){
        if(body.replyTo!==undefined)bad("invalid_compose_mode");
        const source=ref(body.resumeDraft);if(source.grantId!==g.grantId)bad("cross_mailbox_reply",409);
        const {parent}=await readEditableDraft(g,source,backend,parser);if(parent)input.parentMessageId=parent;
      }
      if(body.replyTo){
        const parent=ref(body.replyTo);
        if(parent.grantId!==body.grantId)bad("cross_mailbox_reply",409);
        const parsed=await parseMessage(await backend.raw(g,parent),parser);
        if(!parsed.messageId)bad("reply_identity_unavailable",409);
        input.parentMessageId=parsed.messageId;
      }
      // Validate before reserving a durable APPEND fence.
      draftMime(g,input,"0".repeat(32));
      if(drafts)return drafts.save(g,body.idempotencyKey,input,(id,created)=>backend.appendDraft(g,draftMime(g,input,id,new Date(created)),authorize));
      const id=randomToken(16),raw=draftMime(g,input,id);
      return {...await backend.appendDraft(g,raw,authorize),draftMessageId:"<aiwamail-draft-"+id+"@"+g.email.split("@")[1]+">"};
    });
  }
  return {async dispatch(path,token,body){
    switch(path){
      case "/folders":return withAuthorizedMailbox(token,body.grantId,g=>backend.folders(g));
      case "/page":return getPage(token,body);
      case "/search":return getPage(token,body,true);
      case "/unified":return unified(token,body);
      case "/message":return message(token,body);
      case "/download":return message(token,body,true);
      case "/flag":return mutate(token,body,"flag");
      case "/move":return mutate(token,body,"move");
      case "/copy":return mutate(token,body,"copy");
      case "/trash":return mutate(token,body,"trash");
      case "/folder/create":return withAuthorizedMailbox(token,body.grantId,(g,authorize)=>backend.createFolder(g,body.name,authorize));
      case "/draft/create":return draft(token,body);
      case "/compose/context":{
        if(body.mode==="draft"){
        const q=ref(body);
        return withAuthorizedMailbox(token,q.grantId,async g=>{
          const {mail,parent}=await readEditableDraft(g,q,backend,parser);
          return {source:q,mode:"draft",to:mail.to,cc:mail.cc,bcc:mail.bcc,subject:mail.subject??"",quotedText:mail.text,hasReplyParent:parent!==null};
        });
      }

        const q=ref(body);
        if(!["reply","reply-all","forward"].includes(body.mode))bad("invalid_compose_mode");
        return withAuthorizedMailbox(token,q.grantId,async g=>{
          const mail=await parseMessage(await backend.raw(g,q),parser);
          const recipients=body.mode==="forward"?[]:(mail.replyTo.length?mail.replyTo:[mail.from]).filter(Boolean);
          const seen=new Set([g.email.toLowerCase()]);
          const suggested=[];
          for(const a of [...recipients,...(body.mode==="reply-all"?[...mail.to,...mail.cc]:[])]){
            if(typeof a?.address!=="string"||seen.has(a.address.toLowerCase()))continue;
            seen.add(a.address.toLowerCase());suggested.push(a);
          }
          const prefix=body.mode==="forward"?"Fwd: ":"Re: ";
          return {source:q,mode:body.mode,to:suggested,subject:mail.subject?.toLowerCase().startsWith(prefix.toLowerCase())?mail.subject:prefix+(mail.subject??""),quotedText:mail.text,originalFrom:mail.from,originalTo:mail.to,attachmentCount:mail.attachments.length,availableAttachments:body.mode==='forward'?mail.attachments.map(({content,...metadata})=>metadata):[],htmlAvailable:mail.htmlAvailable};
        });
      }
      case "/folder/rename":return withAuthorizedMailbox(token,body.grantId,async(g,authorize)=>{
        try{return await backend.renameFolder(g,folder(body.folder),body.name,authorize);}
        finally{await cache.invalidate(g.grantId);}
      });
      default:bad("not_found",404);
    }
  }};
}
