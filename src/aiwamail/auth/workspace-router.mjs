import {localOrigin} from "./policy.mjs";
const ASSETS=new Set(["/","/index.html","/workspace.css","/workspace.mjs","/client.mjs","/ux.mjs","/ux-logic.mjs","/safe-html.mjs","/arabic.mjs","/icon.svg","/aiwa-icon.png","/aiwa-logo.webp","/icon-192.png","/icon-512.png","/icon-maskable.png","/manifest.webmanifest","/sw.js","/offline.html"]);
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; frame-src 'self'";
export function workspaceRouter(api){
  return async(request,env)=>{
    const url=new URL(request.url);
    // The existing staging hostname remains a navigation-only redirect after
    // promotion; never redirect credential-bearing methods across origins.
    if(env.AIWAMAIL_RUNTIME==="production"&&url.origin==="https://staging-mails.aiwamediagroup.com"){
      if((request.method==="GET"||request.method==="HEAD")&&!url.pathname.startsWith("/api/"))
        return new Response(null,{status:308,headers:{"Location":"https://mail.aiwamediagroup.com"+url.pathname,"Cache-Control":"no-store"}});
      return new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
    }
    if(!localOrigin(url,env))return new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
    if(url.pathname==="/__health"&&["GET","HEAD"].includes(request.method)){
      // Configured does not mean MIAB round-trip or production readiness.
      const configured=typeof env.DB?.prepare==="function"&&typeof env.AUTH_RATE_LIMIT?.limit==="function"&&
       /^[0-9a-f]{64}$/i.test(env.AIWAMAIL_AUTH_KEY??"")&&typeof env.MIAB_AUTH_HOST==="string"&&
       (env.AIWAMAIL_RUNTIME==="production"
         ?env.AIWAMAIL_PRODUCTION_APPROVED==="yes"&&typeof env.AIWAMAIL_ALLOWED_MAILBOX_DOMAINS==="string"&&env.AIWAMAIL_ALLOWED_MAILBOX_DOMAINS.trim().length>0
         :typeof env.AIWAMAIL_PILOT_MAILBOXES==="string"&&env.AIWAMAIL_PILOT_MAILBOXES.trim().length>0);
      const body=JSON.stringify({status:configured?"configured":"unconfigured",mailTransportVerified:false,release:env.AIWAMAIL_RELEASE_SHA??"unknown"});
      return new Response(request.method==="HEAD"?null:body,{status:configured?200:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    }
    if(url.pathname.startsWith("/api/v2/"))return api(request,env);
    if(!ASSETS.has(url.pathname)||!["GET","HEAD"].includes(request.method)||!env.ASSETS)return new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
    const target=new URL(url);if(target.pathname==="/")target.pathname="/index.html";target.search="";
    const response=await env.ASSETS.fetch(new Request(target,{method:request.method}));
    const headers=new Headers(response.headers);
    headers.set("Content-Security-Policy",CSP);
    headers.set("X-Content-Type-Options","nosniff");headers.set("Referrer-Policy","no-referrer");
    headers.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");
    headers.set("Cache-Control",url.pathname==="/sw.js"?"no-cache":"no-store");
    if(url.pathname==="/sw.js")headers.set("Service-Worker-Allowed","/");
    return new Response(response.body,{status:response.status,headers});
  };
}
