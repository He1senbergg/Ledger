// The canonical annual state lives in one isolated private repository.
// This module is deliberately small; secondary ledgers never import the
// finance/annual calculation engines or read five source repositories.
import {BOOKS,BOOK_KEYS,ANNUAL_TOKEN_KEY} from './credentials.mjs';
import {validNarrative} from './narrative.mjs';
export const CLOUD_REPO='He1senbergg/AnnualReview-Data';
export const WORKFLOW='annual-review.yml';
export const LEASE_MS=10*60_000;
const BASE='https://api.github.com/repos/'+CLOUD_REPO;
const KEYS=[ANNUAL_TOKEN_KEY,...BOOK_KEYS.flatMap(k=>BOOKS[k].keys)];
const SHA=/^[a-f0-9]{40}$/i,validYear=y=>Number.isInteger(y)&&y>=1900&&y<=9999;
const validToken=t=>typeof t==='string'&&/^[\x21-\x7e]{1,2048}$/.test(t);
export function cloudTokens({storage=globalThis.localStorage,session=globalThis.sessionStorage,persistentOnly=false}={}){
 const read=(s,k)=>{try{return s?.getItem(k)||'';}catch{return '';}};
 return [...new Set(KEYS.flatMap(k=>[...(persistentOnly?[]:[read(session,k)]),read(storage,k)]).filter(validToken))];
}
const path=(year,kind)=>{
 if(!validYear(year))throw Error('无效年度');
 if(kind==='report')return 'reports/'+year+'.json';
 if(kind==='narrative')return 'narratives/'+year+'.json';
 if(kind==='viewed')return 'state/'+year+'.viewed.json';
 if(kind==='dispatch')return 'state/'+year+'.dispatch.json';
 throw Error('无效年报路径');
};
const contentRoute=(y,k)=>'/contents/'+path(y,k);
function encode(value){const bytes=new TextEncoder().encode(JSON.stringify(value)+'\n');let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.slice(i,i+8192));return btoa(s);}
function decode(value){return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value.replace(/\s/g,'')),c=>c.charCodeAt(0))));}
const error=status=>Object.assign(Error('年度私仓 HTTP '+status),{status});
export function validCloudReport(r,y){
 return r?.schema===1&&r.year===y&&r.ready===true&&typeof r.generatedAt==='string'&&Number.isFinite(Date.parse(r.generatedAt))&&typeof r.hasEvidence==='boolean'&&r.from===y+'-01-01'&&typeof r.to==='string'&&r.to.startsWith(y+'-')&&BOOK_KEYS.every(k=>r.sections?.[k]?.state==='ready'&&SHA.test(r.sections[k].source?.ref||'')&&r.sections[k].value);
}
export function readyForPrompt(r,y){return validCloudReport(r,y)&&r.hasEvidence&&r.to===y+'-12-31';}
const validReceipt=(v,y)=>v?.schema===1&&v.year===y&&v.viewed===true;
const pendingStatus=s=>['queued','in_progress','pending','requested','waiting'].includes(s);
export function createCloudClient(tokens,{request=fetch,signal,now=()=>Date.now(),uuid=()=>globalThis.crypto.randomUUID()}={}){
 tokens=[...new Set((tokens||[]).filter(validToken))];let usable;
 async function raw(token,route,{method='GET',body,accept='application/vnd.github+json'}={}){
  return request(BASE+route,{method,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,headers:{Authorization:'Bearer '+token,Accept:accept,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 }
 async function verified(){
  if(usable)return usable;
  usable=(async()=>{const out=[];
   for(const t of tokens){try{const r=await raw(t,'');if(!r.ok)continue;const v=await r.json();if(v.private===true&&String(v.full_name).toLowerCase()===CLOUD_REPO.toLowerCase()&&typeof v.default_branch==='string'){const access=await raw(t,'/contents/README.md',{accept:'application/vnd.github.raw+json'});if(access.ok)out.push({t,branch:v.default_branch});}}catch{if(signal?.aborted)break;}}
   if(!out.length)throw Error('年度私仓尚未连接或无法确认私有性');return out;
  })();return usable;
 }
 async function call(route,options={}){
  let last;
  for(const a of await verified()){
   const r=await raw(a.t,route,options);if([401,403].includes(r.status)){last=r;continue;}return r;
  }return last;
 }
 async function read(year,kind){
  const res=await call(contentRoute(year,kind));
  if(res?.status===404)return null;
  if(!res?.ok)throw error(res?.status||0);
  const x=await res.json();if(!SHA.test(x.sha||'')||x.type!=='file'||x.encoding!=='base64'||typeof x.content!=='string')throw Error('年度私仓返回格式无效');
  return {sha:x.sha,value:decode(x.content)};
 }
 async function put(year,kind,value,sha){
  if(kind==='narrative')throw Error('年度纪实仅由私仓独立归档');
  const r=await call(contentRoute(year,kind),{method:'PUT',body:{message:'Annual Review '+year+' '+kind,content:encode(value),...(sha?{sha}:{})}});
  if(!r?.ok){if([409,422].includes(r?.status))return false;throw error(r?.status||0);}
  return true;
 }
 async function getReport(year){
  const r=await call(contentRoute(year,'report'),{accept:'application/vnd.github.raw+json'});
  if(r?.status===404)return null;if(!r?.ok)throw error(r?.status||0);const v=await r.json();
  if(!validCloudReport(v,year))throw Error('年报文件不完整');return v;
 }
 async function getNarrative(year){
  const r=await call(contentRoute(year,'narrative'),{accept:'application/vnd.github.raw+json'});
  if(r?.status===404)return null;if(!r?.ok)throw error(r?.status||0);
  const raw=await r.text();if(raw.length>150000)throw Error('年度纪实文件过大');
  const v=JSON.parse(raw);if(!validNarrative(v,year))throw Error('年度纪实格式无效');return v;
 }
 async function getViewed(year){const r=await read(year,'viewed');if(!r)return false;if(!validReceipt(r.value,year))throw Error('年度已读状态格式无效');return true;}
 async function markViewed(year){
  // Independent receipt, create-only. A racing reader can win the write.
  for(let i=0;i<3;i++){
   if(await getViewed(year))return true;
   try{await put(year,'viewed',{schema:1,year,viewed:true});}catch(e){if(signal?.aborted)throw e;if(![409,422].includes(e.status))return false;}
   if(await getViewed(year))return true;
  }
  return false;
 }
 async function running(){
  const r=await call('/actions/workflows/'+WORKFLOW+'/runs?per_page=20');
  if(!r?.ok)throw error(r?.status||0);
  const v=await r.json();if(!Array.isArray(v.workflow_runs))throw Error('无法确认年度任务状态');
  // One serial generator for all targets. Never enqueue behind an active
  // generator from another ledger/device. A recent failed run gets backoff.
  const active=v.workflow_runs.some(x=>pendingStatus(x.status));
  const recentFailure=v.workflow_runs.some(x=>x.status==='completed'&&['failure','timed_out','cancelled','action_required','startup_failure'].includes(x.conclusion)&&now()-Date.parse(x.updated_at||x.created_at)<120000&&now()>=Date.parse(x.updated_at||x.created_at));
  return {active,recentFailure};
 }
 async function requestGeneration(year,{refresh=false,autoClose=false}={}){
  // A loaded prior-day snapshot is usable immediately; refresh is separate.
  // Never send duplicates when a valid report (or final refresh) already exists.
  const existing=await getReport(year);
  if(existing&&!refresh)return {state:'ready',report:existing};
  if(existing&&autoClose&&existing.generation?.phase==='closed')return {state:'ready',report:existing};
  const activity=await running();if(activity.active||activity.recentFailure)return {state:activity.active?'running':'retry-later',report:existing};
  const old=await read(year,'dispatch'),when=now();
  if(old&&old.value?.schema!==1)throw Error('年度任务锁格式无效');
  if(old&&Number.isFinite(old.value?.expiresAt)&&old.value.expiresAt>when)return {state:'queued',report:existing};
  const lease={schema:1,year,id:uuid(),expiresAt:when+LEASE_MS};
  // Contents API update SHA acts as compare-and-swap. No sha for creation.
  if(!await put(year,'dispatch',lease,old?.sha))return {state:'queued',report:existing};
  // Recheck cloud state after taking lease, before any dispatch.
  const latest=await getReport(year);
  if((latest&&!refresh)||(latest&&autoClose&&latest.generation?.phase==='closed'))return {state:'ready',report:latest};
  if((await running()).active)return {state:'running',report:latest};
  const branch=(await verified())[0].branch;
  // Do not retry an uncertain dispatch immediately. A later check sees the
  // actual run or waits for the lease to expire. No cancel API is ever used.
  const res=await call('/actions/workflows/'+WORKFLOW+'/dispatches',{method:'POST',body:{ref:branch,inputs:{year:String(year),refresh:String(refresh),fixture:'false'}}});
  if(!res?.ok)throw error(res?.status||0);
  return {state:'dispatched',report:latest};
 }
 return {getReport,getNarrative,getViewed,markViewed,requestGeneration,running,read,put,verified};
}
