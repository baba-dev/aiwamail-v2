// Only public offline shell; never cache API requests, authenticated pages, or responses.
const CACHE="aiwamail-public-v2";
const PUBLIC=["/offline.html","/workspace.css","/aiwa-icon.png"];
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const c=await caches.open(CACHE);
  for(const path of PUBLIC){
    const request=new Request(path,{credentials:"omit",cache:"reload"});
    const response=await fetch(request);
    if(!response.ok||response.redirected)throw Error("offline shell unavailable");
    await c.put(request,response);
  }
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith("aiwamail-public-")&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const r=event.request,u=new URL(r.url);
  if(r.method!=="GET"||u.origin!==self.location.origin||u.search||u.pathname.startsWith("/api/"))return;
  if(r.mode==="navigate")event.respondWith(fetch(r,{cache:"no-store"}).catch(async()=>await caches.match("/offline.html",{cacheName:CACHE})??Response.error()));
  else if(PUBLIC.includes(u.pathname))event.respondWith(fetch(r).catch(async()=>await caches.match(u.pathname,{cacheName:CACHE})??Response.error()));
});
