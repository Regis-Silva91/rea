const VERSION='timer-pro-edge-no-offline-v1';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key.startsWith('timer-pro-')).map(key=>caches.delete(key)));await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>new Response('O Timer Pro precisa de conexão para validar sua assinatura. Conecte-se à internet e atualize a página.',{status:503,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}})));
});
