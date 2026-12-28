/* Only small, anonymous control state in shared same-origin storage.
   No account data or credentials in receipts. */
export const STATE_KEY='annual.newyear.manual-state.v2';
export const FIRST_REVIEW_YEAR=2026;
const empty=()=>({schema:1,years:{}});
export function localDay(now=new Date()){
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=k=>f.find(x=>x.type===k).value;
 return p('year')+'-'+p('month')+'-'+p('day');
}
export function promptYear(now=new Date()){
 const day=localDay(now),year=Number(day.slice(0,4))-1;return year>=FIRST_REVIEW_YEAR?year:null;
}
export function getState(store=globalThis.localStorage){
 try{const x=JSON.parse(store.getItem(STATE_KEY));if(x?.schema===1&&x.years&&typeof x.years==='object')return x;}catch{}
 return empty();
}
export function statusFor(year,store=globalThis.localStorage){return getState(store).years[year]||{};}
export function patchState(year,patch,store=globalThis.localStorage){
 try{const s=getState(store);s.years[year]={...s.years[year],...patch};store.setItem(STATE_KEY,JSON.stringify(s));return true;}catch{return false;}
}
export function shouldCheck(year,day,store=globalThis.localStorage){const s=statusFor(year,store);return !s.viewedAt&&s.promptDay!==day;}
