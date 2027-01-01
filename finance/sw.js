const CACHE='ledger-finance-v144';
const ASSETS=['./ledger-layout.css?v=move-0101-1','./ledger-tools.css?v=dark-1229-1','./ledger-tools.js?v=move-0101-1','./ledger-help.js','./dialog-back.js?v=2','./overview-v6.mjs','./overview-fx.mjs','./overview-fx-history.mjs','./','./index.html','./style.css?v=daily-nav-1230-1','./app.mjs?v=move-0101-1','./backup-config.mjs','./sync-transport.mjs','./core.mjs','./refunds.mjs','./products.mjs','./trade-options.mjs','./fx.mjs','./projects.mjs','./history.mjs','./finance.mjs','./finance-ui.mjs','./wealth-ui.mjs','./investment-engine.mjs','./auto-valuation.mjs','./nav-direct.mjs','./manual-valuation.mjs','./investment-ui.mjs','./investment-carousel.mjs','./mobile-pickers.mjs?v=4','./chart-metrics.mjs','./investment-events.mjs','./data-store.mjs','./tags.mjs','./statistics.mjs','./statistics-ui.mjs','./icon.svg','./manifest.webmanifest'];
const assetURLs=new Set(ASSETS.map(asset=>new URL(asset,self.location.href).origin+new URL(asset,self.location.href).pathname));
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(asset=>new Request(new URL(asset,self.location.href),{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('ledger-finance-v')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||!assetURLs.has(url.origin+url.pathname))return;
 const cached=()=>caches.open(CACHE).then(cache=>cache.match(url.origin+url.pathname,{ignoreSearch:true}));
 const pages=self.location.hostname==='he1senbergg.github.io';
 const refresh=event.request.mode==='navigate'||['reload','no-cache'].includes(event.request.cache);
 if(pages&&!refresh)event.respondWith(cached().then(response=>response||fetch(event.request)));
 else event.respondWith((async()=>{
  if(!pages)return fetch(event.request);
  const response=await fetch(event.request,{cache:'no-cache'});
  if(!response.ok)throw new Error('Unable to refresh FinanceLedger assets');
  return response;
 })().catch(async error=>{
  const response=await cached();
  if(response)return response;
  throw error;
 }));
});
