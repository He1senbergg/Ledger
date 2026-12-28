/* Only small, anonymous control state in shared same-origin storage.
   No account data or credentials in receipts. */
export const STATE_KEY='annual.newyear.state.v1';
export const TTL=30*60_000,RETRY=10*60_000,LEASE=2*60_000;
const empty=()=>({schema:1,years:{}});
export function localDay(now=new Date()){
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=k=>f.find(x=>x.type===k).value;
 return p('year')+'-'+p('month')+'-'+p('day');
}
export function promptYear(now=new Date()){
 const day=localDay(now);return day.endsWith('-01-01')?Number(day.slice(0,4))-1:null;
}
export function getState(store=globalThis.localStorage){
 try{const x=JSON.parse(store.getItem(STATE_KEY));if(x?.schema===1&&x.years&&typeof x.years==='object')return x;}catch{}
 return empty();
}
export function statusFor(year,store=globalThis.localStorage){return getState(store).years[year]||{};}
export function patchState(year,patch,store=globalThis.localStorage){
 try{const s=getState(store);s.years[year]={...s.years[year],...patch};store.setItem(STATE_KEY,JSON.stringify(s));return true;}catch{return false;}
}
export function markViewed(report,store=globalThis.localStorage,now=new Date()){
 if(!report?.ready||report.hasEvidence===false||report.provisional||report.year!==promptYear(now)||report.to!==report.year+'-12-31')return false;
 return patchState(report.year,{viewedAt:now.toISOString(),lease:null},store);
}
export function promptDecision(state,fingerprint,book,now=Date.now()){
 if(state.viewedAt||state.shown?.[book])return 'skip';
 if(state.lease&&state.lease.book!==book&&state.lease.expiresAt>now)return 'wait';
 if(state.fingerprint!==fingerprint)return 'check';
 if(Number.isFinite(state.checkedAt)&&now>=state.checkedAt&&now-state.checkedAt<TTL&&state.ready===true)return 'show';
 if(Number.isFinite(state.checkedAt)&&now>=state.checkedAt&&now-state.checkedAt<RETRY)return 'wait';
 return 'check';
}
export async function credentialFingerprint(tokens){
 // Hash high-entropy credentials only to invalidate a cached readiness on
 // disconnect/change. Never store or log the actual credential.
 const raw=JSON.stringify(tokens);
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
 return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
