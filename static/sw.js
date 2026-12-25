const CACHE_PREFIX='kaz-notebook-';
const CORE_CACHE=CACHE_PREFIX+'core-v5.8';
const RUNTIME_CACHE=CACHE_PREFIX+'runtime-v5.8';
const CORE=['/','/offline.html','/site.webmanifest','/search-index.json'];

const sameOrigin=request=>new URL(request.url).origin===self.location.origin;
const cacheable=response=>response&&response.ok&&response.type==='basic'&&
  !/no-store|private/i.test(response.headers.get('Cache-Control')||'')&&
  !/cookie|authorization|\*/i.test(response.headers.get('Vary')||'');

async function put(cacheName,request,response){
  // Storage errors cannot turn a successful network load into an offline response.
  try{
    const cache=await caches.open(cacheName);
    if(cacheable(response))await cache.put(request,response.clone());
    else if(response&&response.ok){
      await cache.delete(request);
      await (await caches.open(CORE_CACHE)).delete(request);
    }
  }catch{}
  return response;
}

async function networkFirst(request){
  try{
    const response=await fetch(request);
    if(sameOrigin(request))await put(RUNTIME_CACHE,request,response);
    return response;
  }catch{
    const cached=await caches.match(request);
    if(cached)return cached;
    if(request.mode==='navigate')return caches.match('/offline.html');
    return Response.error();
  }
}

async function staleWhileRevalidate(request){
  const cached=await caches.match(request);
  const network=fetch(request)
    .then(response=>sameOrigin(request)?put(RUNTIME_CACHE,request,response):response)
    .catch(()=>null);
  return cached||(await network)||Response.error();
}

async function precache(){
  const cache=await caches.open(CORE_CACHE);
  for(const path of CORE){
    const response=await fetch(path,{credentials:'omit',cache:'reload'});
    if(!response.ok)throw new Error('Unable to precache '+path);
    if(cacheable(response))await cache.put(path,response);
  }
}

self.addEventListener('install',event=>{
  event.waitUntil(precache().then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CORE_CACHE&&key!==RUNTIME_CACHE).map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||!sameOrigin(request)||request.headers.has('range'))return;
  const url=new URL(request.url);
  if(request.headers.has('Authorization')||url.search)return;
  if(request.mode==='navigate'||url.pathname==='/search-index.json'){
    event.respondWith(networkFirst(request));
    return;
  }
  if(['style','script','image','font'].includes(request.destination)){
    event.respondWith(staleWhileRevalidate(request));
  }
});
