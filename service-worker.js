const C='timer-pro-premium-v1',A=['./manifest.json'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(A)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(a=>Promise.all(a.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  const isPage=e.request.mode==='navigate'||url.pathname.endsWith('/index.html')||url.pathname.endsWith('/');
  if(isPage){
    e.respondWith(fetch(e.request,{cache:'no-store'}).catch(()=>new Response('O Timer Pro precisa de conexão para validar sua assinatura. Conecte-se à internet e atualize a página.',{status:503,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}})));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(r=>{
    if(r.ok&&url.origin===self.location.origin&&url.pathname.endsWith('/manifest.json')){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}
    return r;
  })));
});
