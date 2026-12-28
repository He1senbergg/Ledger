/* Each local day, first eligible ledger across connected devices checks the
   previous year's manually authored annual review. No Actions or source reads. */
import {promptYear,localDay,statusFor,patchState,shouldCheck,STATE_KEY} from './prompt-state.mjs?v=manual-annual-1';
import {cloudTokens,createCloudClient,readyForPrompt} from './cloud.mjs?v=manual-annual-1';
import {BOOK_KEYS} from './credentials.mjs';
function browserEntry(){return !location.hostname.endsWith('.appassets.androidplatform.net')&&!(location.port==='8768'&&['localhost','127.0.0.1','[::1]'].includes(location.hostname));}
function bookForPath(path=location.pathname){return path.split('/').filter(Boolean).findLast(k=>BOOK_KEYS.includes(k))||null;}
let checking=false;
export async function checkAnnualPrompt({now=new Date(),store=globalThis.localStorage}={}){
 const year=promptYear(now),day=localDay(now),book=bookForPath();
 if(checking||year===null||!book||!browserEntry()||document.visibilityState==='hidden'||!shouldCheck(year,day,store))return;
 if(book==='learn'&&new URLSearchParams(location.search).get('readonly')==='1')return;
 if(document.querySelector('dialog[open]'))return;
 checking=true;
 try{
  const c=createCloudClient(cloudTokens({storage:store,persistentOnly:true}),{signal:AbortSignal.timeout(20000)});
  if(await c.getViewed(year)){patchState(year,{viewedAt:new Date().toISOString()},store);return;}
  if(await c.getDailyPrompt(year,day)){patchState(year,{promptDay:day},store);return;}
  const narrative=await c.getNarrative(year);const kind=readyForPrompt(narrative,year)?'ready':'missing';
  if(document.visibilityState==='hidden'||document.querySelector('dialog[open]')||localDay()!==day)return;
  // Canonical cross-device claim, not a local browser flag. A losing writer
  // checks that another device actually wrote the receipt before caching.
  const won=await c.claimDailyPrompt(year,day,kind);
  if(!won){if(await c.getViewed(year))patchState(year,{viewedAt:new Date().toISOString()},store);else if(await c.getDailyPrompt(year,day))patchState(year,{promptDay:day},store);return;}
  patchState(year,{promptDay:day},store);
  if(await c.getViewed(year)){patchState(year,{viewedAt:new Date().toISOString()},store);return;}
  if(document.visibilityState==='visible'&&localDay()===day&&!document.querySelector('dialog[open]'))showPrompt(year,kind,store);
 }catch{}finally{checking=false;}
}
function showPrompt(year,kind,store){
 const dialog=document.createElement('dialog');dialog.id='ledgerAnnualNewYearPrompt';dialog.setAttribute('aria-labelledby','ledgerAnnualNewYearTitle');
 const h=document.createElement('h2');h.id='ledgerAnnualNewYearTitle';h.textContent=kind==='ready'?year+' 年度回顾已完成':year+' 年度回顾待制作';
 const p=document.createElement('p');p.textContent=kind==='ready'?'这一年的故事已经写好。打开年度回顾，阅读后所有设备不再提醒。':'这一年的年度回顾还未完成。找 dot 一起核对真实记录、制作属于你的年报。';
 const a=document.createElement('a');a.textContent=kind==='ready'?'打开年度回顾':'查看年度回顾';a.href=new URL('./?year='+year,import.meta.url).href;a.target='_blank';a.rel='noopener noreferrer';
 const b=document.createElement('button');b.type='button';b.textContent='稍后再看';
 const buttons=document.createElement('div');buttons.append(a,b);dialog.append(h,p,buttons);
 const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./prompt.css',import.meta.url).href;document.head.append(css);
 const close=()=>{if(dialog.open)dialog.close();};a.addEventListener('click',close);b.addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 const otherTab=e=>{if(e.key===STATE_KEY&&statusFor(year,store).viewedAt)close();};
 window.addEventListener('storage',otherTab);
 dialog.addEventListener('close',()=>{window.removeEventListener('storage',otherTab);dialog.remove();css.remove();});
 document.body.append(dialog);dialog.showModal();
}
function boot(){if(!browserEntry())return;const run=()=>{if(document.visibilityState!=='hidden')void checkAnnualPrompt();};
 if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:3500});else setTimeout(run,1500);
 document.addEventListener('visibilitychange',run);setInterval(run,5*60_000);
}
if(typeof window!=='undefined')boot();
