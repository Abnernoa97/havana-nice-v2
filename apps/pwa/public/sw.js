// HAVANA NICE V2 — static shell only. Never intercept/cache private chat,
// credentials, cross-origin Worker requests, media, or dynamic endpoints.
const CACHE = 'havana-nice-v2-static-v5';
const PREFIX = 'havana-nice-v2-';
const APP_SHELL = ['/', '/visual.html', '/book.html', '/manifest.webmanifest'];
const MAX_VERSIONED_ASSETS = 40;

// One bounded static cache, not a new cache for every build.
// Keep the most recent versioned app assets for offline navigation. Never
// inspect or store private Chat/Admin/Worker API responses.
async function cacheVersionedAsset(request,response){
  const cache=await caches.open(CACHE);
  await cache.put(request,response);
  const entries=await cache.keys();
  const assets=entries.filter(key=>{
    const url=new URL(key.url);
    return url.origin===self.location.origin&&url.pathname.startsWith('/assets/');
  });
  const excess=Math.max(0,assets.length-MAX_VERSIONED_ASSETS);
  await Promise.all(assets.slice(0,excess).map(key=>cache.delete(key)));
}


self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(PREFIX) && key !== CACHE)
      .map(key => caches.delete(key))
  )));
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('authorization')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const path = url.pathname;
  // APK alias is network-only: never replace a download with cached app HTML.
  if (path === '/android' || path === '/android/') return;
  const navigation = req.mode === 'navigate';
  // Admin HTML is strictly network-only; never serve cached Chat HTML instead.
  if (navigation && path === '/admin.html') return;
  const staticAsset = path.startsWith('/assets/') || path.startsWith('/icons/') ||
    path === '/manifest.webmanifest' || path === '/admin.webmanifest';
  if (!navigation && !staticAsset) return;

  // Visual and BOOK are independent entries. Never let BOOK overwrite Chat
  // offline HTML, or show Chat while an authorized musician opens BOOK.
  const shellKey = navigation && path === '/visual.html' ? '/visual.html' :
    navigation && path === '/book.html' ? '/book.html' : '/';
  event.respondWith(
    fetch(req).then(response => {
      if (response.ok && response.type === 'basic') {
        // Only app shell/static assets, never private responses.
        const write=!navigation&&path.startsWith('/assets/')?
          cacheVersionedAsset(req,response.clone()):
          caches.open(CACHE).then(cache=>cache.put(navigation?shellKey:req,response.clone()));
        event.waitUntil(write.catch(()=>{}));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(navigation ? shellKey : req);
      return cached || Response.error();
    })
  );
});

// Web Push is independent of shell caching. Never cache a push payload,
// private API response, auth token, media URL or notification subscription.
self.addEventListener('push',event=>{
 let data={};
 try{data=event.data?.json()||{};}catch{}
 const title=typeof data.title==='string'?data.title.slice(0,80):'HAVANA NICE';
 const body=typeof data.body==='string'?data.body.slice(0,160):'Nueva actividad del equipo';
 const kind=typeof data.kind==='string'?data.kind.slice(0,60):'activity';
 const targetId=typeof data.targetId==='string'?data.targetId.slice(0,100):'';
 event.waitUntil(self.registration.showNotification(title,{
  body,icon:'/icons/havana-nice-192.png',badge:'/icons/havana-nice-192.png',
  tag:typeof data.id==='string'?data.id.slice(0,60):kind+':'+targetId,renotify:false,
  data:{kind,targetId,noticeId:typeof data.id==='string'?data.id.slice(0,60):''}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const data=event.notification.data||{};
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const app=windows.find(client=>{
   try{return new URL(client.url).origin===self.location.origin;}catch{return false;}
  });
  if(app){
   await app.focus();
   app.postMessage({type:'havana-push-open',kind:data.kind,targetId:data.targetId});
  }else await self.clients.openWindow('/?push='+encodeURIComponent(typeof data.kind==='string'?data.kind.slice(0,60):'activity'));
 })());
});

// Only exact server-confirmed IDs from the authorized page, never dismiss all.
// A foreground message is not a silent push and does not create a notification.
self.addEventListener('message',event=>{
 const payload=event.data;
 if(payload?.type!=='havana-close-read-notices'||!Array.isArray(payload.ids))return;
 if(!event.source?.url||new URL(event.source.url).origin!==self.location.origin)return;
 const ids=new Set(payload.ids.slice(0,180).filter(id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)));
 if(!ids.size||typeof self.registration.getNotifications!=='function')return;
 event.waitUntil((async()=>{
  try{
   const shown=await self.registration.getNotifications();
   for(const notice of shown)if(ids.has(notice.tag)||ids.has(notice.data?.noticeId))notice.close();
   // Targeted enumeration also covers implementations with an incomplete
   // unfiltered list. Bounded by the confirmed current inbox.
   for(const tag of ids){
    try{for(const notice of await self.registration.getNotifications({tag})){
     if(ids.has(notice.tag)||ids.has(notice.data?.noticeId))notice.close();
    }}catch{}
   }
  }catch{}
 })());
});
