// The canonical annual state lives in one isolated private repository.
// This module is deliberately small; secondary ledgers never import the
// finance/annual calculation engines or read five source repositories.
import {BOOKS,BOOK_KEYS,ANNUAL_TOKEN_KEY} from './credentials.mjs';
import {validNarrative} from './narrative.mjs';
export const CLOUD_REPO='He1senbergg/AnnualReview-Data';
const BASE='https://api.github.com/repos/'+CLOUD_REPO;
const ATLAS_ROUTE='/contents/atlas/visits.json';
const KEYS=[ANNUAL_TOKEN_KEY,...BOOK_KEYS.flatMap(k=>BOOKS[k].keys)];
const SHA=/^[a-f0-9]{40}$/i,validYear=y=>Number.isInteger(y)&&y>=1900&&y<=9999;
const validToken=t=>typeof t==='string'&&/^[\x21-\x7e]{1,2048}$/.test(t);
export function cloudTokens({storage=globalThis.localStorage,session=globalThis.sessionStorage,persistentOnly=false}={}){
 const read=(s,k)=>{try{return s?.getItem(k)||'';}catch{return '';}};
 return [...new Set(KEYS.flatMap(k=>[...(persistentOnly?[]:[read(session,k)]),read(storage,k)]).filter(validToken))];
}
const validDayForYear=(day,year)=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&day.startsWith((year+1)+'-')&&Number.isFinite(Date.parse(day+'T00:00:00Z'))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
const path=(year,kind,day)=>{
 if(!validYear(year))throw Error('无效年度');
 if(kind==='report')return 'reports/'+year+'.json';
 if(kind==='narrative')return 'narratives/'+year+'.json';
 if(kind==='viewed')return 'state/'+year+'.manual-viewed.json';
 if(kind==='prompt'&&validDayForYear(day,year))return 'state/'+year+'.reminded-'+day+'.json';
 throw Error('无效年报路径');
};
const contentRoute=(y,k,d)=>'/contents/'+path(y,k,d);
function encode(value){const bytes=new TextEncoder().encode(JSON.stringify(value)+'\n');let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.slice(i,i+8192));return btoa(s);}
function decode(value){return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value.replace(/\s/g,'')),c=>c.charCodeAt(0))));}
const error=status=>Object.assign(Error('年度私仓 HTTP '+status),{status});
export function validCloudReport(r,y){
 return r?.schema===1&&r.year===y&&r.ready===true&&typeof r.generatedAt==='string'&&Number.isFinite(Date.parse(r.generatedAt))&&typeof r.hasEvidence==='boolean'&&r.from===y+'-01-01'&&typeof r.to==='string'&&r.to.startsWith(y+'-')&&BOOK_KEYS.every(k=>r.sections?.[k]?.state==='ready'&&SHA.test(r.sections[k].source?.ref||'')&&r.sections[k].value);
}
export function readyForPrompt(r,y){return validNarrative(r,y)&&r.status==='ready';}
const validReceipt=(v,y)=>v?.schema===1&&v.year===y&&v.viewed===true;
export const PROMPT_LEASE_MS=60_000;
const validPrompt=(v,y,day)=>v?.schema===1&&v.year===y&&v.day===day&&['missing','ready'].includes(v.kind)&&(
 v.phase===undefined||v.phase==='shown'||v.phase==='claimed'&&typeof v.claimId==='string'&&v.claimId.length>0&&Number.isFinite(v.leaseUntil));
export const promptShown=v=>!!v&&(v.phase===undefined||v.phase==='shown');
export const promptRetryAt=v=>v?.phase==='claimed'?v.leaseUntil:0;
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
 async function readFile(route){
  const res=await call(route);
  if(res?.status===404)return null;
  if(!res?.ok)throw error(res?.status||0);
  const x=await res.json();if(!SHA.test(x.sha||'')||x.type!=='file'||x.encoding!=='base64'||typeof x.content!=='string')throw Error('年度私仓返回格式无效');
  return {sha:x.sha,value:decode(x.content)};
 }
 const read=(year,kind,day)=>readFile(contentRoute(year,kind,day));
 async function listAnnualYears(){
  const groups=await Promise.all(['narratives','reports'].map(async dir=>{
   const r=await call('/contents/'+dir);
   if(r?.status===404)return [];
   if(!r?.ok)throw error(r?.status||0);
   const items=await r.json();
   return items.filter(x=>x.type==='file'&&/^\d{4}\.json$/.test(x.name)).map(x=>Number(x.name.slice(0,4))).filter(validYear);
  }));
  return [...new Set(groups.flat())].sort((a,b)=>a-b);
 }
 async function getEdition(year){
  if(!validYear(year))throw Error('无效年度');
  const r=await call('/contents/editions/'+year+'.json',{accept:'application/vnd.github.raw+json'});
  if(r?.status===404)return null;
  if(!r?.ok)throw error(r?.status||0);
  const raw=await r.text();
  if(raw.length>100000)throw Error('年度故事文件过大');
  const edition=JSON.parse(raw);
  if(!edition||typeof edition!=='object'||Array.isArray(edition))throw Error('年度故事格式无效');
  return edition;
 }
 const getAtlas=()=>readFile(ATLAS_ROUTE);
 async function putAtlas(value,sha){
  if(sha!==undefined&&!SHA.test(sha))throw Error('足迹版本无效');
  const body={message:'Update AtlasLedger visits',content:encode(value),sha};
  const r=await call(ATLAS_ROUTE,{method:'PUT',body});
  if([409,422].includes(r?.status))return false;
  if(!r?.ok)throw error(r?.status||0);
  return true;
 }
 async function put(year,kind,value,sha,day){
  if(kind==='narrative')throw Error('年度纪实仅由私仓独立归档');
  const r=await call(contentRoute(year,kind,day),{method:'PUT',body:{message:'Annual Review '+year+' '+kind,content:encode(value),...(sha?{sha}:{})}});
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
 async function readPrompt(year,day){const r=await read(year,'prompt',day);if(!r)return null;if(!validPrompt(r.value,year,day))throw Error('年度提醒状态格式无效');return r;}
 async function getDailyPrompt(year,day){return (await readPrompt(year,day))?.value||null;}
 async function claimDailyPrompt(year,day,kind){
  if(!['missing','ready'].includes(kind))throw Error('无效提示类型');
  if(await getViewed(year))return false;
  const old=await readPrompt(year,day),v=old?.value;
  if(promptShown(v)||promptRetryAt(v)>now())return false;
  const claim={schema:1,year,day,kind,phase:'claimed',claimId:uuid(),leaseUntil:now()+PROMPT_LEASE_MS};
  return await put(year,'prompt',claim,old?.sha,day)?claim:false;
 }
 async function showDailyPrompt(claim){
  const {year,day,kind,claimId}=claim;
  const old=await readPrompt(year,day),v=old?.value;
  if(v?.phase==='shown'&&v.claimId===claimId)return true;
  if(v?.phase!=='claimed'||v.claimId!==claimId||v.leaseUntil<=now())return false;
  return await put(year,'prompt',{schema:1,year,day,kind,phase:'shown',claimId},old.sha,day);
 }
 async function releaseDailyPrompt(claim){
  const {year,day,claimId}=claim;
  const old=await readPrompt(year,day),v=old?.value;
  if(v?.phase!=='claimed'||v.claimId!==claimId)return false;
  return await put(year,'prompt',{...v,leaseUntil:0},old.sha,day);
 }
 return {getReport,getNarrative,getEdition,listAnnualYears,getAtlas,putAtlas,getViewed,markViewed,getDailyPrompt,claimDailyPrompt,showDailyPrompt,releaseDailyPrompt,read,put,verified};
}
