import {promptYear,localDay,statusFor,patchState,shouldCheck,STATE_KEY} from './prompt-state.mjs?v=annual-audit-1';
import {cloudTokens,createCloudClient,readyForPrompt,promptShown,promptRetryAt} from './cloud.mjs?v=annual-audit-1';
import {BOOK_KEYS} from './credentials.mjs';
function browserEntry(){return !location.hostname.endsWith('.appassets.androidplatform.net')&&!(location.port==='8768'&&['localhost','127.0.0.1','[::1]'].includes(location.hostname));}
function bookForPath(path=location.pathname){return path.split('/').filter(Boolean).findLast(k=>BOOK_KEYS.includes(k))||null;}
const client=store=>createCloudClient(cloudTokens({storage:store,persistentOnly:true}),{signal:AbortSignal.timeout(20000)});
const eligible=day=>document.visibilityState==='visible'&&localDay()===day&&!document.querySelector('dialog[open]');
let checking=false,retryTimer=0;
function retryAt(at){clearTimeout(retryTimer);retryTimer=setTimeout(()=>void checkAnnualPrompt(),Math.max(500,at-Date.now()+100));}
function painted(prompt,deadline){
 return new Promise(resolve=>{
  let frame=0,timer=0,finished=false;
  const done=ok=>{if(finished)return;finished=true;cancelAnimationFrame(frame);clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);prompt.dialog.removeEventListener('close',visibility);resolve(ok);};
  const visible=()=>document.visibilityState==='visible'&&prompt.dialog.open&&document.querySelectorAll('dialog[open]').length===1;
  const visibility=()=>{if(!visible())done(prompt.acknowledged());};
  document.addEventListener('visibilitychange',visibility);prompt.dialog.addEventListener('close',visibility);
  timer=setTimeout(()=>done(false),Math.max(0,deadline-Date.now()));
  frame=requestAnimationFrame(()=>{if(!visible())return done(prompt.acknowledged());frame=requestAnimationFrame(()=>done((visible()||prompt.acknowledged())&&Date.now()<deadline));});
 });
}
export async function checkAnnualPrompt({now=new Date(),store=globalThis.localStorage}={}){
 const year=promptYear(now),day=localDay(now),book=bookForPath();
 if(checking||year===null||!book||!browserEntry()||document.visibilityState!=='visible'||localDay()!==day||!shouldCheck(year,day,store))return;
 if(book==='learn'&&new URLSearchParams(location.search).get('readonly')==='1')return;
 if(document.querySelector('dialog[open]')){retryAt(Date.now()+3000);return;}
 checking=true;clearTimeout(retryTimer);let claim=null,prompt=null,confirmed=false;
 try{
  const c=client(store);
  if(await c.getViewed(year)){patchState(year,{viewedAt:new Date().toISOString()},store);return;}
  const previous=await c.getDailyPrompt(year,day);
  if(promptShown(previous)){patchState(year,{promptDay:day},store);return;}
  if(promptRetryAt(previous)>Date.now()){retryAt(promptRetryAt(previous));return;}
  const narrative=await c.getNarrative(year);const kind=readyForPrompt(narrative,year)?'ready':'missing';
  if(!eligible(day)){retryAt(Date.now()+3000);return;}
  claim=await c.claimDailyPrompt(year,day,kind);
  if(!claim){
   if(await c.getViewed(year))patchState(year,{viewedAt:new Date().toISOString()},store);
   else{const current=await c.getDailyPrompt(year,day);if(promptShown(current))patchState(year,{promptDay:day},store);else retryAt(promptRetryAt(current)||Date.now()+1000);}
   return;
  }
  if(await c.getViewed(year)){patchState(year,{viewedAt:new Date().toISOString()},store);return;}
  if(!eligible(day)||Date.now()>=claim.leaseUntil)return;
  prompt=showPrompt(year,kind,store);
  if(!await painted(prompt,claim.leaseUntil))return;
  const deadline=setTimeout(()=>{if(!confirmed)prompt.close();},Math.max(0,claim.leaseUntil-Date.now()));
  try{confirmed=await client(store).showDailyPrompt(claim);}finally{clearTimeout(deadline);}
  if(confirmed)patchState(year,{promptDay:day},store);
 }catch{}finally{
  if(claim&&!confirmed){prompt?.close();try{await client(store).releaseDailyPrompt(claim);}catch{}retryAt(Date.now()+3000);}
  checking=false;
 }
}
function showPrompt(year,kind,store){
 const dialog=document.createElement('dialog');dialog.id='ledgerAnnualNewYearPrompt';dialog.setAttribute('aria-labelledby','ledgerAnnualNewYearTitle');
 const h=document.createElement('h2');h.id='ledgerAnnualNewYearTitle';h.textContent=kind==='ready'?year+' 年度回顾已完成':year+' 年度回顾待制作';
 const p=document.createElement('p');p.textContent=kind==='ready'?'这一年的故事已经写好。打开年度回顾，阅读后所有设备不再提醒。':'这一年的年度回顾还未完成。找 dot 一起核对真实记录、制作属于你的年报。';
 const a=document.createElement('a');a.textContent=kind==='ready'?'打开年度回顾':'查看年度回顾';a.href=new URL('./?year='+year,import.meta.url).href;a.target='_blank';a.rel='noopener noreferrer';
 const b=document.createElement('button');b.type='button';b.textContent='稍后再看';
 const buttons=document.createElement('div');buttons.append(a,b);dialog.append(h,p,buttons);
 const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./prompt.css',import.meta.url).href;document.head.append(css);
 const close=()=>{if(dialog.open)dialog.close();};let acknowledged=false;const dismiss=()=>{acknowledged=true;close();};a.addEventListener('click',dismiss);b.addEventListener('click',dismiss);dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
 const otherTab=e=>{if(e.key===STATE_KEY&&statusFor(year,store).viewedAt)close();};
 window.addEventListener('storage',otherTab);
 let reading=false;const poll=()=>{if(document.visibilityState!=='visible'||!dialog.open||reading)return;reading=true;void client(store).getViewed(year).then(viewed=>{if(viewed){patchState(year,{viewedAt:new Date().toISOString()},store);close();}}).catch(()=>{}).finally(()=>{reading=false;});};
 const interval=setInterval(poll,15_000);document.addEventListener('visibilitychange',poll);
 dialog.addEventListener('close',()=>{window.removeEventListener('storage',otherTab);document.removeEventListener('visibilitychange',poll);clearInterval(interval);dialog.remove();css.remove();});
 document.body.append(dialog);dialog.showModal();return {dialog,close,acknowledged:()=>acknowledged};
}
function boot(){if(!browserEntry())return;const run=()=>{if(document.visibilityState==='visible')void checkAnnualPrompt();};
 if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:3500});else setTimeout(run,1500);
 document.addEventListener('visibilitychange',run);window.addEventListener('online',run);setInterval(run,5*60_000);
}
if(typeof window!=='undefined')boot();
