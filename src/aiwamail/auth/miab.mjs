// Reuse the reviewed A1 socket parser, but perform authentication only.
import { verifyImapLogin } from "../../../spikes/miab/protocol.mjs";
export function configuredHost(value) {
  if(typeof value!=="string"||value.length>253||/[\s\r\n]/.test(value)||!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value)||/\.(?:local|internal|localhost|invalid|test)$/i.test(value))throw new Error("invalid_miab_host");
  return value.toLowerCase();
}
export function credentials(body) {
  if(!body||typeof body!=="object"||Array.isArray(body))return null;
  const {email,password}=body;
  if(typeof email!=="string"||email.length>254||/[\s\r\n]/.test(email)||!/^[a-z0-9][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(email))return null;
  // Initial MIAB transport uses quoted IMAP LOGIN. Unsupported credentials are rejected, never altered.
  if(typeof password!=="string"||password.length<1||password.length>512||/[^\x20-\x7e]/.test(password))return null;
  return {email:email.toLowerCase(),password};
}
// Only an operator-owned domain-to-host registry may select a personal MIAB.
// No browser API accepts a host parameter. Unmapped office domains use the fixed host.
export function mailboxHost(env,email) {
 const primary=configuredHost(env.MIAB_AUTH_HOST);
 const domain=typeof email==="string"?email.toLowerCase().split("@")[1]:null;
 if(!domain||!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(domain))throw Error("invalid_mailbox_domain");
 const raw=env.AIWAMAIL_MIAB_DOMAIN_ROUTES??"{}";
 if(typeof raw!=="string"||raw.length>4096)throw Error("invalid_miab_routes");
 let routes;try{routes=JSON.parse(raw);}catch{throw Error("invalid_miab_routes");}
 if(!routes||typeof routes!=="object"||Array.isArray(routes)||Object.keys(routes).length>15)throw Error("invalid_miab_routes");
 for(const [key,value] of Object.entries(routes)){
  if(!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(key)||key!==key.toLowerCase())throw Error("invalid_miab_routes");
  configuredHost(value);
 }
 return Object.prototype.hasOwnProperty.call(routes,domain)?configuredHost(routes[domain]):primary;
}
// The encrypted grant records the MIAB endpoint selected during authentication.
// Moving an email domain to a different host forces reauthentication rather
// than silently replaying a still-decryptable password to another server.
export function bindMailboxCredential(host,password) {
 if(typeof password!=="string"||password.length<1||password.length>512)throw Error("invalid_password");
 return JSON.stringify({version:1,host:configuredHost(host),password});
}
export function openMailboxCredential(value,host) {
 let stored;try{stored=JSON.parse(value);}catch{throw Error("mailbox_reauth_required");}
 if(!stored||stored.version!==1||typeof stored.host!=="string"||stored.host!==configuredHost(host)||
    typeof stored.password!=="string"||stored.password.length<1||stored.password.length>512)throw Error("mailbox_reauth_required");
 return stored.password;
}
export function makeVerifier(connect,hostOrEnv) {
 const resolve=typeof hostOrEnv==="string"?()=>configuredHost(hostOrEnv):email=>mailboxHost(hostOrEnv,email);
 return async ({email,password})=>verifyImapLogin(connect,{host:resolve(email),email,password});
}
