import {MAX_PAYLOAD_BYTES} from "../../src/aiwamail/mail/limits.mjs";
// A1 synthetic-only protocol spike. Not an application mail engine.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_LINE = 16 * 1024;
const MAX_RESPONSE = 256 * 1024;
const MAX_LITERAL = 16 * 1024;
const MAX_SECONDS = 20_000;
export class ProbeError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = (code) => { throw new ProbeError(code); };
export function validateConfig(env) {
  const host = env.MIAB_TEST_HOST;
  const email = env.MIAB_TEST_EMAIL;
  const password = env.MIAB_TEST_PASSWORD;
  const token = env.MIAB_PROBE_TOKEN;
  if (typeof host !== "string" || /[\r\n\s]/.test(host) || host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host) || /\.(?:local|internal|localhost|invalid|test)$/i.test(host)) fail("invalid_host");
  if (typeof email !== "string" || /[\r\n\s]/.test(email) || email.length > 254 || !/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(email)) fail("invalid_test_email");
  // This spike supports quoted-string IMAP LOGIN with printable ASCII only.
  if (typeof password !== "string" || /[^\x20-\x7e]/.test(password) || !/^[\x20-\x7e]{1,512}$/.test(password)) fail("invalid_test_password");
  if (typeof token !== "string" || /[^A-Za-z0-9_-]/.test(token) || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) fail("invalid_probe_token");
  return {host, email, password, token, allowSend: env.MIAB_ALLOW_TEST_SEND === "yes"};
}
const quote = (s) => {
  if (typeof s !== "string" || /[^\x20-\x7e]/.test(s)) fail("invalid_imap_string");
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
};
export function equalToken(a,b) {
  if (typeof a !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
class Wire {
  constructor(socket, deadline, limits={}) {
    this.maxResponse=limits.response??MAX_RESPONSE; this.maxLiteral=limits.literal??MAX_LITERAL;
    this.socket = socket; this.deadline = deadline;
    this.reader = socket.readable.getReader(); this.writer = socket.writable.getWriter();
    this.buf = new Uint8Array(4096); this.start=0; this.end=0; this.scan=0; this.total = 0;
    // Avoid unhandled rejection from a closed socket; reads/writes still report failure.
    socket.closed?.catch(() => {});
  }
  async within(promise) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new ProbeError("timeout")), Math.max(0, this.deadline - Date.now()));
      })]);
    } finally { clearTimeout(timer); }
  }
  async more() {
    const {done,value} = await this.within(this.reader.read());
    if (done || !value) fail("connection_closed");
    this.total += value.byteLength;
    if (this.total > this.maxResponse) fail("response_limit");
    const unread=this.end-this.start;
    if(this.end+value.byteLength>this.buf.length){
      const needed=unread+value.byteLength;
      if(needed<=this.buf.length)this.buf.copyWithin(0,this.start,this.end);
      else{
        const next=new Uint8Array(Math.min(this.maxResponse,Math.max(needed,this.buf.length*2)));
        next.set(this.buf.subarray(this.start,this.end));this.buf=next;
      }
      this.scan=Math.max(0,this.scan-this.start);
      this.start=0;this.end=unread;
    }
    this.buf.set(value,this.end);this.end+=value.byteLength;
  }
  async line() {
    for (;;) {
      for (let i = Math.max(this.start,this.scan); i + 1 < this.end; i++) {
        if (this.buf[i] === 13 && this.buf[i+1] === 10) {
          if (i-this.start > MAX_LINE) fail("line_limit");
          const line = decoder.decode(this.buf.subarray(this.start,i));
          this.start=i+2;this.scan=this.start;
          return line;
        }
      }
      if (this.end-this.start > MAX_LINE + 1) fail("line_limit");
      this.scan=Math.max(this.start,this.end-1);
      await this.more();
    }
  }
  async bytes(n) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.maxLiteral) fail("literal_limit");
    while (this.end-this.start < n) await this.more();
    const out = this.buf.slice(this.start,this.start+n);
    this.start+=n;this.scan=this.start;
    return out;
  }
  async write(s) { await this.within(this.writer.write(encoder.encode(s))); }
  async close() {
    // close() tears down both streams even when a read is pending. Never wait indefinitely.
    try { await Promise.race([this.socket.close(), new Promise(resolve => setTimeout(resolve, 100))]); } catch {}
    try { this.reader.releaseLock(); } catch {}
    try { this.writer.releaseLock(); } catch {}
  }
}
async function openWire(connect, host, port, deadline, limits) {
  let wire;
  try {
    wire = new Wire(connect({hostname:host, port}, {secureTransport:"on", allowHalfOpen:false}), deadline, limits);
    if (wire.socket.opened) await wire.within(wire.socket.opened);
    return wire;
  } catch (err) { if (wire) await wire.close(); throw err; }
}
class Imap {
  constructor(wire) { this.wire = wire; this.seq = 0; }
  async frames(tag, allowContinue = false) {
    const frames = [];
    for (let i=0; i<1000; i++) {
      const line = await this.wire.line();
      if (/^\* BYE\b/i.test(line)) fail("imap_bye");
      if (allowContinue && /^\+(?: |$)/.test(line)) return {frames, continuation:true};
      if (line.startsWith(tag+" ")) {
        if (!new RegExp("^"+tag+" OK(?: |$)","i").test(line)) fail("imap_command_rejected");
        return {frames, continuation:false};
      }
      const literal = /\{(\d+)\+?\}$/.exec(line);
      const bytes = literal ? await this.wire.bytes(Number(literal[1])) : undefined;
      frames.push({line,bytes});
    }
    fail("imap_frame_limit");
  }
  async command(command) {
    const tag = "A"+(++this.seq);
    await this.wire.write(tag+" "+command+"\r\n");
    return (await this.frames(tag)).frames;
  }
  async searchUtf8(low,high,term) {
    if(!Number.isSafeInteger(low)||!Number.isSafeInteger(high)||low<1||high<low||high>4294967295||typeof term!=="string"||encoder.encode(term).length>480||/[\x00-\x1f\x7f]/.test(term))fail("invalid_search");
    const tag="A"+(++this.seq);
    await this.wire.write(tag+" UID SEARCH CHARSET UTF-8 UID "+low+":"+high+" TEXT {"+encoder.encode(term).length+"}\r\n");
    const response=await this.frames(tag,true);
    if(!response.continuation)fail("imap_search_no_continuation");
    await this.wire.write(term+"\r\n");
    return (await this.frames(tag)).frames;
  }
  async login(config) {
    if (!/^\* OK(?: |$)/i.test(await this.wire.line())) fail("imap_bad_greeting");
    await this.command("LOGIN "+quote(config.email)+" "+quote(config.password));
  }
  async append(folder, raw, flags="\\Seen") {
    if(flags!=="\\Seen"&&flags!=="\\Draft \\Seen")fail("invalid_append_flags");
    const tag = "A"+(++this.seq);
    await this.wire.write(tag+" APPEND "+quote(folder)+" ("+flags+") {"+encoder.encode(raw).length+"}\r\n");
    const response = await this.frames(tag,true);
    if (!response.continuation) fail("imap_append_no_continuation");
    await this.wire.write(raw+"\r\n");
    await this.frames(tag);
  }
}
function listFolder(frame) {
  const match = /^\* LIST \(([^)]*)\) (?:NIL|"(?:[^"\\]|\\.)*") (.+)$/i.exec(frame.line);
  if (!match) return null;
  let name = match[2];
  if (frame.bytes) name = decoder.decode(frame.bytes);
  else if (name.startsWith('"') && name.endsWith('"')) name = name.slice(1,-1).replace(/\\(["\\])/g,"$1");
  else if (!/^[^\s{}"]+$/.test(name)) return null;
  if (!name || !/^[\x20-\x7e]+$/.test(name)) return null;
  return {name,flags:match[1].toUpperCase().split(/\s+/)};
}
const searchCount = (frames) => {
  const line = frames.find(f=>/^\* SEARCH(?: |$)/i.test(f.line))?.line;
  if (line === undefined || !/^\* SEARCH(?: \d+)*$/i.test(line)) fail("imap_search_unrecognized");
  return line.slice(8).trim().split(/\s+/).filter(Boolean).length;
};
function inboxFacts(frames) {
  const exists = frames.map(f=>/^\* (\d+) EXISTS$/i.exec(f.line)).find(Boolean);
  const validity = frames.map(f=>/\[UIDVALIDITY (\d+)\]/i.exec(f.line)).find(Boolean);
  if (!exists || !validity) fail("imap_missing_identity");
  const count = Number(exists[1]), uidValidity = Number(validity[1]);
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(uidValidity) || uidValidity < 1) fail("imap_missing_identity");
  return {count,uidValidity};
}
async function smtpReply(wire) {
  let code;const lines=[];
  for (let i=0;i<50;i++) {
    const line = await wire.line();
    const m = /^(\d{3})([- ])(.*)$/.exec(line);
    if (!m || (code && code!==Number(m[1]))) fail("smtp_bad_reply");
    code=Number(m[1]); lines.push(m[3]);
    if (m[2]===" ") return {code,lines};
  }
  fail("smtp_reply_limit");
}
async function expect(wire, command, codes) {
  if (command!==null) await wire.write(command+"\r\n");
  const reply=await smtpReply(wire);
  if (!codes.includes(reply.code)) fail("smtp_rejected");
  return reply;
}
async function smtpAuth(wire, config) {
  await expect(wire,null,[220]);
  const ehlo=await expect(wire,"EHLO aiwamail-probe.invalid",[250]);
  if (!ehlo.lines.some(l=>/^AUTH(?:=|\s).*?\bPLAIN\b/i.test(l))) fail("smtp_plain_unavailable");
  // Base64 only inside an implicit TLS connection.
  const auth=btoa("\0"+config.email+"\0"+config.password);
  const result=await expect(wire,"AUTH PLAIN "+auth,[235,334]);
  if (result.code===334) await expect(wire,auth,[235]);
}
const safeCode = err => err instanceof ProbeError ? err.code : "transport_failure";
export async function runProbe(connect, config, options={}) {
  const started=Date.now(), deadline=started+MAX_SECONDS;
  const out={imap:"not_tested",smtp:"not_tested",delivery:"not_requested",sentCopy:"not_requested"};
  let imapWire,smtpWire,phase="imap";
  try {
    imapWire=await openWire(connect,config.host,993,deadline);
    const imap=new Imap(imapWire);
    await imap.login(config);
    const caps=await imap.command("CAPABILITY");
    out.capabilities=caps.filter(f=>/^\* CAPABILITY /i.test(f.line)).flatMap(f=>f.line.slice(13).split(/\s+/)).filter(c=>/^[A-Z0-9=._+-]{1,64}$/i.test(c)).slice(0,64);
    const folders=(await imap.command('LIST "" "*"')).map(listFolder).filter(Boolean);
    out.folderCount=folders.length;
    const sent=folders.filter(f=>f.flags.includes("\\SENT")&&!f.flags.includes("\\NOSELECT"));
    out.sentFolderDetected=sent.length===1;
    const facts=inboxFacts(await imap.command("EXAMINE INBOX"));
    out.inbox=facts;
    if (facts.count>0) {
      // Sequence number is temporary within this EXAMINE only, never an API identifier.
      const frames=await imap.command("FETCH "+facts.count+" (UID RFC822.SIZE BODY.PEEK[]<0.4096>)");
      const item=frames.find(f=>f.bytes && /FETCH\b/i.test(f.line));
      if (!item || item.bytes.length>4096) fail("imap_sample_unavailable");
      const joined=frames.map(f=>f.line).join(" ");
      const uid=/\bUID (\d+)/i.exec(joined)?.[1];
      if (!uid) fail("imap_sample_uid_missing");
      out.sample={uid:Number(uid),bytes:item.bytes.length};
    } else out.sample=null;
    out.imap="ok";
    phase="smtp";
    smtpWire=await openWire(connect,config.host,465,deadline);
    await smtpAuth(smtpWire,config);
    out.smtp="ok";
    if (!options.send) return out;
    if (!config.allowSend || typeof options.id!=="string" || options.id.length!==32 || !/^[a-f0-9]{32}$/.test(options.id)) fail("test_send_not_authorized");
    if (sent.length!==1) fail("sent_folder_ambiguous");
    const id="<aiwamail-a1-"+options.id+"@"+config.email.split("@")[1]+">";
    out.messageId=id;
    const query="UID SEARCH HEADER Message-ID "+quote(id);
    await imap.command("EXAMINE "+quote(sent[0].name));
    if (searchCount(await imap.command(query))!==0) fail("test_id_already_present");
    await imap.command("EXAMINE INBOX");
    if (searchCount(await imap.command(query))!==0) fail("test_id_already_present");
    const raw=["From: "+config.email,"To: "+config.email,"Date: "+new Date().toUTCString(),"Message-ID: "+id,"Subject: AiwaMail synthetic A1 connectivity test","MIME-Version: 1.0","Content-Type: text/plain; charset=us-ascii","","Synthetic connectivity test. No customer data.",""].join("\r\n");
    await expect(smtpWire,"MAIL FROM:<"+config.email+">",[250]);
    await expect(smtpWire,"RCPT TO:<"+config.email+">",[250,251]);
    await expect(smtpWire,"DATA",[354]);
    // After DATA is attempted, connection loss is ambiguous: no automatic retry.
    out.delivery="unknown";
    await smtpWire.write(raw.replace(/(^|\r\n)\./g,"$1..")+".\r\n");
    const response=await smtpReply(smtpWire);
    if (response.code!==250) {
      if (response.code>=400&&response.code<=599) out.delivery="rejected";
      fail("smtp_data_not_accepted");
    }
    out.delivery="accepted";
    out.sentCopy="pending";
    phase="sent";
    await imap.command("EXAMINE "+quote(sent[0].name));
    const copies=searchCount(await imap.command(query));
    if (copies===0) await imap.append(sent[0].name,raw);
    else if (copies!==1) fail("sent_duplicate_detected");
    await imap.command("EXAMINE "+quote(sent[0].name));
    if (searchCount(await imap.command(query))!==1) fail("sent_reconciliation_failed");
    out.sentCopy="verified";
    return out;
  } catch(err) {
    if (phase==="imap"&&out.imap!=="ok") out.imap="failed";
    if (phase==="smtp"&&out.smtp!=="ok") out.smtp="failed";
    out.error={phase,code:safeCode(err)};
    return out;
  } finally {
    await Promise.all([imapWire?.close(),smtpWire?.close()]);
    out.elapsedMs=Date.now()-started;
  }
}

// Auth-only entry point for Phase B; no LIST/FETCH/SMTP and no mailbox mutations.
// A tagged NO/BAD is not necessarily bad credentials (e.g. policy or throttling).
// Return a generic denied result, not a server response or a claim about the password.
export async function verifyImapLogin(connect,config) {
  let wire;
  try {
    wire=await openWire(connect,config.host,993,Date.now()+10_000);
    const imap=new Imap(wire);
    await imap.login(config);
    return "verified";
  } catch(err) {
    return err instanceof ProbeError && err.code==="imap_command_rejected" ? "denied" : "unavailable";
  } finally {if(wire)await wire.close();}
}

// Phase C: fixed host, authenticated operation, bounded response; no caller-supplied raw commands at HTTP boundary.
export async function withImapConnection(connect,config,operation,limits={}) {
  let wire;
  try {
    wire=await openWire(connect,config.host,993,Date.now()+(limits.timeout??15_000),limits);
    const imap=new Imap(wire);
    try {await imap.login(config);}
    catch(err){if(err instanceof ProbeError&&err.code==="imap_command_rejected")fail("imap_login_denied");throw err;}
    return await operation(imap);
  } finally {if(wire)await wire.close();}
}

// Phase D submission: only the caller's durable fence permits DATA bytes.
// No retry; every RCPT must be accepted before DATA; no partial submission.
export async function submitSmtp(connect,config,payload,beforeData) {
  let wire,armed=false;
  const validAddress=v=>typeof v==="string"&&v.length<=254&&!/[\s\x00-\x1f\x7f]/.test(v)&&/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(v);
  if(!validAddress(config.email)||!Array.isArray(payload.recipients)||payload.recipients.length<1||payload.recipients.length>25||!payload.recipients.every(validAddress)||typeof payload.raw!=="string"||!payload.raw.endsWith("\r\n")||encoder.encode(payload.raw).length>MAX_PAYLOAD_BYTES||/[^\x20-\x7e\r\n\t]/.test(payload.raw)||/\r(?!\n)|(?<!\r)\n/.test(payload.raw))return {state:"failed_safe",code:"invalid_payload"};
  try{
    wire=await openWire(connect,config.host,465,Date.now()+20_000);
    await smtpAuth(wire,config);
    await expect(wire,"MAIL FROM:<"+config.email+">",[250]);
    for(const rcpt of payload.recipients){
      const reply=await expect(wire,"RCPT TO:<"+rcpt+">",[250,251,252]);
    }
    await expect(wire,"DATA",[354]);
    // The callback checks the live grant and commits the data_pending state
    // with a matching unexpired claim. If it fails, close without transmitting.
    await beforeData();
    armed=true;
    await wire.write(payload.raw.replace(/(^|\r\n)\./g,"$1..")+".\r\n");
    const response=await smtpReply(wire);
    if(response.code===250)return {state:"accepted",code:null};
    if(response.code>=400&&response.code<=599)return {state:"rejected",code:"smtp_data_rejected"};
    return {state:"unknown",code:"smtp_unexpected_response"};
  }catch(e){
    return {state:armed?"unknown":"failed_safe",code:armed?"smtp_outcome_unknown":"smtp_pre_data_failed"};
  }finally{if(wire)await wire.close();}
}
