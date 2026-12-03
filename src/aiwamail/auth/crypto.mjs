// No dependencies beyond Web Crypto. Credential data never leaves the server.
const utf8 = new TextEncoder();
const text = new TextDecoder("utf-8", {fatal:true});
const digits=new TextEncoder().encode("0123456789abcdef");
const hex = bytes => {
  const out=new Uint8Array(bytes.length*2);
  for(let i=0;i<bytes.length;i++){out[i*2]=digits[bytes[i]>>>4];out[i*2+1]=digits[bytes[i]&15];}
  return new TextDecoder().decode(out);
};
const unhex = value => {
  if(typeof value!=="string"||value.length%2||/[^a-f0-9]/i.test(value))throw new Error("invalid_hex");
  const out=new Uint8Array(value.length/2);
  const nibble=c=>c<=57?c-48:(c|32)-87;
  for(let i=0;i<out.length;i++)out[i]=(nibble(value.charCodeAt(i*2))<<4)|nibble(value.charCodeAt(i*2+1));
  return out;
};
export const randomToken = (bytes=32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export async function digest(value) {return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",utf8.encode(value))));}
export async function makeKeys(root,encryptionRoot=root,previousEncryptionRoot=null) {
  if(typeof root!=="string" || root.length!==64 || /[^a-f0-9]/i.test(root)) throw new Error("invalid_auth_key");
  const material=await crypto.subtle.importKey("raw",unhex(root),"HKDF",false,["deriveKey"]);
  const params=info=>({name:"HKDF",hash:"SHA-256",salt:utf8.encode("aiwamail-auth-v1"),info:utf8.encode(info)});
  const encrypt=await crypto.subtle.deriveKey(params("credential-encryption"),material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const rate=await crypto.subtle.deriveKey(params("rate-key"),material,{name:"HMAC",hash:"SHA-256",length:256},false,["sign"]);
  // Keep keyed hashes stable across encryption rotations: they protect replay fences.
  const active=encryptionRoot===root?encrypt:(await makeKeys(encryptionRoot)).encrypt;
  const previous=previousEncryptionRoot===null?null:(await makeKeys(previousEncryptionRoot)).encrypt;
  return {encrypt:active,rate,previous};
}
export async function rateKey(keys,kind,value) {
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC",keys.rate,utf8.encode(JSON.stringify([kind,value])))));
}
const aad = scope=>utf8.encode(JSON.stringify(["aiwamail-auth",1,...scope]));
export async function seal(keys,scope,value) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(scope),tagLength:128},keys.encrypt,utf8.encode(value));
  return "v1."+hex(iv)+"."+hex(new Uint8Array(encrypted));
}
export async function unseal(keys,scope,value,maxHex=4096) {
  const parts=typeof value==="string"?value.split("."):[];
  if(parts.length!==3 || parts[0]!=="v1" || parts[1].length!==24 || parts[2].length<32 || parts[2].length>maxHex) throw new Error("invalid_envelope");
  const params={name:"AES-GCM",iv:unhex(parts[1]),additionalData:aad(scope),tagLength:128};
  try{return text.decode(await crypto.subtle.decrypt(params,keys.encrypt,unhex(parts[2])));}
  catch(error){if(!keys.previous)throw error;return text.decode(await crypto.subtle.decrypt(params,keys.previous,unhex(parts[2])));}
}
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes) {
  let out="",bits=0,value=0;
  for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}
  if(bits)out+=alphabet[(value<<(5-bits))&31];return out;
}
function from32(s) {
  if(typeof s!=="string"||s.length!==32||/[^A-Z2-7]/.test(s))throw new Error("invalid_totp_secret");
  let bits=0,value=0;const out=[];
  for(const c of s){value=(value<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}
  return Uint8Array.from(out);
}
export const newTotpSecret=()=>base32(crypto.getRandomValues(new Uint8Array(20)));
export async function totpAt(secret,step) {
  if(!Number.isSafeInteger(step)||step<0)throw new Error("invalid_totp_step");
  const key=await crypto.subtle.importKey("raw",from32(secret),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
  const counter=new ArrayBuffer(8);new DataView(counter).setBigUint64(0,BigInt(step));
  const hash=new Uint8Array(await crypto.subtle.sign("HMAC",key,counter));
  const offset=hash[hash.length-1]&15;
  const number=(new DataView(hash.buffer,hash.byteOffset,hash.byteLength).getUint32(offset)&0x7fffffff)%1_000_000;
  return String(number).padStart(6,"0");
}
export async function verifyTotp(secret,code,now) {
  if(typeof code!=="string"||code.length!==6||/[^0-9]/.test(code))return null;
  const step=Math.floor(now/30_000);
  for(const candidate of [step,step-1,step+1]){
    if(candidate<0)continue;
    const expected=await totpAt(secret,candidate);
    let diff=0;for(let i=0;i<6;i++)diff|=code.charCodeAt(i)^expected.charCodeAt(i);
    if(diff===0)return candidate;
  }
  return null;
}
