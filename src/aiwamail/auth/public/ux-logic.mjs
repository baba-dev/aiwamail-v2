// Pure browser-side helpers. No network and no storage: everything stays in memory.
const digits=s=>String(s??"").replace(/[٠-٩]/g,d=>d.charCodeAt(0)-0x660).replace(/[۰-۹]/g,d=>d.charCodeAt(0)-0x6f0);
export const normalizeText=s=>digits(s).normalize("NFKD").replace(/[̀-ًͯ-ٰٟـ]/g,"").replace(/ٱ/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").toLowerCase();
export function filterRows(rows,filter,query){
  const q=normalizeText(query).trim();
  return rows.filter(m=>(filter!=="unread"||!m.seen)&&(filter!=="starred"||m.starred)&&(!q||normalizeText((m.headers?.from??"")+" "+(m.headers?.subject??"")).includes(q)));
}
// Only what the author typed: stop at the signature, skip quoted lines.
const authored=text=>String(text??"").split(/\n-- \n/)[0].split("\n").filter(line=>!line.startsWith(">")).join("\n");
export function mentionsAttachment(subject,text){
  const body=authored(text),reply=/^\s*(re|fwd?)\s*:/i.test(subject??"");
  const value=normalizeText((reply?"":subject??"")+"\n"+body);
  return /\b(attached|attaching|attachments?|enclosed)\b/.test(value)||/مرفق|ارفقت|ارفقنا/.test(value);
}
export function findCode(subject,text){
  const value=normalizeText((subject??"")+"\n"+String(text??"").slice(0,4000));
  const key=/\b(otp|passcode|one[- ]time (?:code|password|pin)|(?:verification|security|login|log-in|sign[- ]?in|confirmation|authentication|access) (?:code|pin)|your code(?= is\b| ?:))\b|رمز (?:التحقق|الدخول|التاكيد|الامان)/g;
  const number=/(?<![\d.,/:#-])(\d{3}[ -]\d{3}|\d{4,8})(?![\d/:-]|[.,]\d)/g;
  const keys=[...value.matchAll(key)];if(!keys.length)return null;
  let best=null,distance=81;
  for(const n of value.matchAll(number))for(const k of keys){
    const gap=n.index>k.index?n.index-(k.index+k[0].length):k.index-(n.index+n[0].length);
    if(gap<distance){distance=gap;best=n[1].replace(/\D/g,"");}
  }
  return best;
}
const ADDRESS=/(?:"([^"]*)"\s*<|([^<>,;"]*)<)\s*([^\s<>,;"]+@[^\s<>,;"]+)\s*>|([^\s<>,;"]+@[^\s<>,;"]+)/g;
export function parseContacts(values,own=[]){
  const found=new Map(),mine=new Set(own.map(x=>x.toLowerCase()));
  for(const value of values){
    if(!value)continue;
    const entries=typeof value==="string"?[...value.matchAll(ADDRESS)].map(m=>({name:(m[1]??m[2]??"").trim(),address:m[3]??m[4]})):[value];
    for(const e of entries){
      const address=String(e.address??"").toLowerCase();if(!address.includes("@")||mine.has(address))continue;
      if(!found.get(address)?.name)found.set(address,{address,name:e.name??""});
    }
  }
  return [...found.values()];
}
export function suggestContacts(contacts,token,whole){
  const q=normalizeText(token).trim();if(!q)return [];
  const used=new Set(whole.toLowerCase().split(/[,;\n]/).map(x=>x.trim()));
  return contacts.filter(c=>!used.has(c.address)&&normalizeText(c.name+" "+c.address).includes(q)).slice(0,5);
}
export function insertSignature(text,signature,quoted){
  if(!signature)return text;
  const block="\n\n-- \n"+signature;if(text.includes(block))return text;
  return quoted&&text.endsWith(quoted)?text.slice(0,-quoted.length)+block+quoted:text+block;
}
export function deferred(){
  const pending=new Set();
  return {
    add(commit,ms){const item={cancel(){clearTimeout(item.timer);pending.delete(item);}};item.timer=setTimeout(()=>{pending.delete(item);commit();},ms);pending.add(item);return item;},
    clear(){for(const item of [...pending])item.cancel();},
    get size(){return pending.size;}
  };
}
