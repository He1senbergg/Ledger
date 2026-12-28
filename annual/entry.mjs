/* Only Jan 1, non-blocking private report/status checks. No annual data
   computation or requests to the five source repositories from this module. */
import {promptYear,statusFor,patchState,STATE_KEY} from './prompt-state.mjs';
import {cloudTokens,createCloudClient,readyForPrompt} from './cloud.mjs';
import {BOOK_KEYS} from './credentials.mjs';
function browserEntry(){
 return !location.hostname.endsWith('.appassets.androidplatform.net')&&!(location.port==='8768'&&['localhost','127.0.0.1','[::1]'].includes(location.hostname));
}
function bookForPath(path=location.pathname){return path.split('/').filter(Boolean).findLast(k=>BOOK_KEYS.includes(k))||null;}
let checking=false,opened=false;
export async function checkAnnualPrompt({now=new Date(),store=globalThis.localStorage}={}){
 const year=promptYear(now),book=bookForPath();
 if(checking||year===null||!book||!browserEntry()||document.visibilityState==='hidden')return;
 checking=true;
 try{
  const tokens=cloudTokens({storage:store,persistentOnly:true});
  const readOnly=book==='learn'&&new URLSearchParams(location.search).get('readonly')==='1';
  if(!tokens.length)return;
  const c=createCloudClient(tokens,{signal:AbortSignal.timeout(20000)});
  // Cloud is authoritative. A local receipt is written only after verified
  // cloud acknowledgement, allowing immediate same-origin dialog closure.
  if(await c.getViewed(year)){patchState(year,{viewedAt:new Date().toISOString()},store);document.getElementById('ledgerAnnualNewYearPrompt')?.close();return;}
  if(statusFor(year,store).viewedAt)patchState(year,{viewedAt:null},store); // remote unread overrides any stale local cache
  const report=await c.getReport(year);
  if(!readyForPrompt(report,year)){
   if(!readOnly)await c.requestGeneration(year);return;
  }
  if(!readOnly&&report.generation?.phase==='preclose')void c.requestGeneration(year,{refresh:true,autoClose:true}).catch(()=>{});
  if(opened||statusFor(year,store).shown?.[book]||document.querySelector('dialog[open]'))return;
  if(await c.getViewed(year))return;
  const show=()=>{
   if(opened||statusFor(year,store).shown?.[book]||statusFor(year,store).viewedAt||document.visibilityState==='hidden'||promptYear()!==year||document.querySelector('dialog[open]'))return;
   const state=statusFor(year,store);patchState(year,{shown:{...state.shown,[book]:new Date().toISOString()}},store);
   opened=true;showPrompt(year,store);
  };
  if(navigator.locks)await navigator.locks.request('ledger-annual-prompt:'+year,show);else show();
 }catch{}finally{checking=false;}
}
function showPrompt(year,store){
 const dialog=document.createElement('dialog');dialog.id='ledgerAnnualNewYearPrompt';dialog.setAttribute('aria-labelledby','ledgerAnnualNewYearTitle');
 const h=document.createElement('h2');h.id='ledgerAnnualNewYearTitle';h.textContent=year+' 年度回顾已可阅读';
 const p=document.createElement('p');p.textContent='五个账本 · 回望过去一年。年度报告已生成，晚到的估值或补录会在更新后体现。';
 const a=document.createElement('a');a.textContent='打开年度回顾';a.href=new URL('./?year='+year+(location.pathname.split('/').includes('learn')&&new URLSearchParams(location.search).get('readonly')==='1'?'&readonly=1':''),import.meta.url).href;a.target='_blank';a.rel='noopener noreferrer';
 const b=document.createElement('button');b.type='button';b.textContent='稍后再看';
 const buttons=document.createElement('div');buttons.append(a,b);dialog.append(h,p,buttons);
 const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./prompt.css',import.meta.url).href;document.head.append(css);
 const close=()=>{if(dialog.open)dialog.close();};a.addEventListener('click',close);b.addEventListener('click',close);
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 const otherTab=e=>{if(e.key===STATE_KEY&&statusFor(year,store).viewedAt)close();};
 window.addEventListener('storage',otherTab);
 dialog.addEventListener('close',()=>{window.removeEventListener('storage',otherTab);dialog.remove();css.remove();});
 document.body.append(dialog);dialog.showModal();
}
function boot(){
 if(promptYear()===null||!browserEntry())return;
 const run=()=>{if(document.visibilityState!=='hidden')void checkAnnualPrompt();};
 if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:3500});else setTimeout(run,1500);
 document.addEventListener('visibilitychange',run);
 // While waiting for a job, poll once per minute; once marked read the
 // positive local cache prevents repeated network checks in this tab.
 const retry=setInterval(()=>{if(promptYear()===null||statusFor(promptYear()).viewedAt){clearInterval(retry);document.removeEventListener('visibilitychange',run);return;}run();},60000);
}
if(typeof window!=='undefined')boot();
