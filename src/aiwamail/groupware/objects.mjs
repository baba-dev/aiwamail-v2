import {bad} from "../mail/contract.mjs";
import {timeRange} from "./dav.mjs";
const enc=new TextEncoder();
const bounded=(x,max)=>{if(typeof x!=="string"||enc.encode(x).length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x))bad("invalid_groupware_text");return x;};
const escapeText=s=>s.replace(/\\/g,"\\\\").replace(/\r\n|\n|\r/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;");
const unescapeText=s=>s.replace(/\\([nN,;\\])/g,(_,c)=>c.toLowerCase()==="n"?"\n":c);
const utc=n=>new Date(n).toISOString().replace(/[-:]|\.\d{3}/g,"");
const safeUid=x=>typeof x==="string"&&/^[a-f0-9]{32}@aiwamail$/.test(x);
function lines(raw){return raw.replace(/\r\n[ \t]|\n[ \t]/g,"").split(/\r?\n/);}
function properties(raw){
 return lines(raw).map(line=>{const i=line.indexOf(":");if(i<0)return null;const [name,...params]=line.slice(0,i).split(";");return {name:name.toUpperCase(),params,value:line.slice(i+1)};}).filter(Boolean);
}
function parseUtc(s){
 if(!/^\d{8}T\d{6}Z$/.test(s))return null;
 const x=Date.parse(s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8)+"T"+s.slice(9,11)+":"+s.slice(11,13)+":"+s.slice(13,15)+"Z");
 return Number.isFinite(x)&&utc(x)===s?x:null;
}
export function readEvent(record){
 const p=properties(record.data),get=n=>p.find(x=>x.name===n)?.value??"",start=parseUtc(get("DTSTART")),end=parseUtc(get("DTEND")),uid=get("UID");
 const complex=p.filter(x=>x.name==="BEGIN"&&x.value==="VCALENDAR").length!==1||p.filter(x=>x.name==="END"&&x.value==="VCALENDAR").length!==1||p.filter(x=>x.name==="END"&&x.value==="VEVENT").length!==1||p.filter(x=>x.name==="BEGIN"&&x.value==="VEVENT").length!==1||p.some(x=>["RRULE","RDATE","EXDATE","RECURRENCE-ID","VTIMEZONE","DURATION","ATTENDEE","ORGANIZER","VALARM","EXRULE"].includes(x.name)||x.name==="BEGIN"&&!["VCALENDAR","VEVENT"].includes(x.value))||p.filter(x=>x.name==="DTSTART").length!==1||p.filter(x=>x.name==="DTEND").length!==1||p.some(x=>["DTSTART","DTEND"].includes(x.name)&&x.params.length)||start===null||end===null||end<=start;
 // Only objects exactly produced by this client are editable; preserve unknown properties on foreign objects.
 const summary=unescapeText(get("SUMMARY")),description=unescapeText(get("DESCRIPTION")),location=unescapeText(get("LOCATION"));
 let editable=false;
 if(!complex&&safeUid(uid)&&get("X-AIWAMAIL-OBJECT")==="1"){try{editable=eventData({summary,description,location,start,end},uid,parseUtc(get("DTSTAMP")))===record.data.replace(/\r?\n/g,"\r\n");}catch{}}
 return {id:record.id,etag:record.etag,uid,summary,description,location,start,end,originalStart:get("DTSTART"),originalEnd:get("DTEND"),complex,editable};
}
function fold(s){let out="",line="";for(const ch of s){if(enc.encode(line+ch).length>75){out+=line+"\r\n";line=" ";}line+=ch;}return out+line;}
const serialize=items=>items.map(fold).join("\r\n")+"\r\n";
export function eventData(input,uid,now=Date.now()){
 if(!safeUid(uid)||!Number.isFinite(now))bad("invalid_event");
 const {start,end}=timeRange(input.start,input.end,7*86400000);
 const summary=bounded(input.summary,240);if(!summary.trim())bad("invalid_event");
 return serialize(["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//AiwaMail//Workspace//EN","BEGIN:VEVENT","UID:"+uid,"DTSTAMP:"+utc(now),"DTSTART:"+utc(start),"DTEND:"+utc(end),"SUMMARY:"+escapeText(summary),"DESCRIPTION:"+escapeText(bounded(input.description??"",2000)),"LOCATION:"+escapeText(bounded(input.location??"",300)),"X-AIWAMAIL-OBJECT:1","END:VEVENT","END:VCALENDAR"]);
}
export function readContact(record){
 const p=properties(record.data),get=n=>p.find(x=>x.name===n)?.value??"",uid=get("UID"),name=unescapeText(get("FN")),email=unescapeText(get("EMAIL")),phone=unescapeText(get("TEL"));
 let editable=false;
 if(safeUid(uid)&&get("X-AIWAMAIL-OBJECT")==="1"){try{editable=contactData({name,email,phone},uid)===record.data.replace(/\r?\n/g,"\r\n");}catch{}}
 return {id:record.id,etag:record.etag,uid,name,email,phone,emails:p.filter(x=>x.name==="EMAIL").map(x=>unescapeText(x.value)).slice(0,10),editable};
}
export function contactData(input,uid){
 if(!safeUid(uid))bad("invalid_contact");
 const name=bounded(input.name,200),email=bounded(input.email??"",254),phone=bounded(input.phone??"",80);
 if(!name.trim()||email&&!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)||/[\r\n]/.test(phone))bad("invalid_contact");
 return serialize(["BEGIN:VCARD","VERSION:3.0","UID:"+uid,"FN:"+escapeText(name),"N:"+escapeText(name)+";;;;","EMAIL;TYPE=INTERNET:"+escapeText(email),"TEL:"+escapeText(phone),"X-AIWAMAIL-OBJECT:1","END:VCARD"]);
}
