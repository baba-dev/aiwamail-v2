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
export function makeVerifier(connect,host) {
  const fixed=configuredHost(host);
  return async ({email,password})=>verifyImapLogin(connect,{host:fixed,email,password});
}
