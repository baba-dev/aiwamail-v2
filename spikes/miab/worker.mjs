import { connect } from "cloudflare:sockets";
import { validateConfig, equalToken, runProbe } from "./protocol.mjs";
const json=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    // Local-only even if someone accidentally uploads this isolated worker.
    if (!["localhost","127.0.0.1","[::1]"].includes(url.hostname) || url.pathname!=="/probe" || request.method!=="POST") return json({error:"not_found"},404);
    if (request.headers.has("Origin") || request.headers.has("Cookie")) return json({error:"forbidden"},403);
    let config;
    try { config=validateConfig(env); } catch { return json({error:"probe_not_configured"},503); }
    if (!equalToken(request.headers.get("Authorization"),"Bearer "+config.token)) return json({error:"unauthorized"},401);
    // No request body or caller-selected target/credentials. One synthetic mailbox only.
    if (request.body!==null) return json({error:"body_not_allowed"},400);
    const action=url.searchParams.get("action");
    if (action!=="check"&&action!=="send") return json({error:"invalid_action"},400);
    if (action==="send"&&(!config.allowSend||! /^[a-f0-9]{32}$/.test(url.searchParams.get("id")??""))) return json({error:"send_not_authorized"},403);
    const result=await runProbe(connect,config,{send:action==="send",id:url.searchParams.get("id")});
    return json(result,result.error?502:200);
  }
};
