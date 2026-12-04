import {localOrigin} from "./policy.mjs";
const ASSETS=new Set(["/","/index.html","/workspace.css","/workspace.mjs","/client.mjs","/ux.mjs","/ux-logic.mjs","/safe-html.mjs","/arabic.mjs","/icon.svg","/aiwa-icon.png","/aiwa-logo.webp","/icon-192.png","/icon-512.png","/icon-maskable.png","/manifest.webmanifest","/sw.js","/offline.html"]);
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; frame-src 'self'";
export function workspaceRouter(api){
  return async(request,env)=>{
    const url=new URL(request.url);
    if(!localOrigin(url,env))return new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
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
