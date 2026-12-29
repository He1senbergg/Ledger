/* Private data stays in the browser. No writes, analytics, token forwarding,
   or public copies. All reads are restricted to the same repositories as the
   existing ledger pages and to one verified immutable repository revision. */
import {validateLedger,accountBalances,currencyBalances} from '../finance/core.mjs';
import {periodStatistics} from '../finance/statistics.mjs';
import {refundLinks,refundOverviewRecords} from '../finance/refunds.mjs';
import {overviewFxRecords,overviewFxReference,installFxArchive,activeFxArchive,readFxArchive,historicalBalanceRates} from '../finance/overview-fx.mjs';
import {portfolio} from '../finance/investment-engine.mjs';
import {isInvestment,isValuation} from '../finance/finance.mjs';
import {applyAutoValuation,autoReportAsOf,readAutoValuation,readRowValuations} from '../finance/auto-valuation.mjs';
import {readManualNAV,applyWeBankManual,applyFailedCodeManual} from '../finance/manual-valuation.mjs';
import {convertedBalance} from '../finance/fx.mjs';
import {validate as validateTime,duration,isWork} from '../time/core.mjs';

import {BOOKS,BOOK_KEYS,ANNUAL_TOKEN_KEY,credentials} from './credentials.mjs';
export {BOOKS,BOOK_KEYS,ANNUAL_TOKEN_KEY,credentials};
const SHA=/^[a-f0-9]{40}$/i,DAY=/^\d{4}-\d{2}-\d{2}$/,MAX_FILE=20_000_000;
const own=(o,k)=>Object.hasOwn(o,k);
export function validDay(s){return typeof s==='string'&&DAY.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
export function shanghaiDay(now=new Date()){
 const fields=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const part=k=>fields.find(x=>x.type===k).value;
 return part('year')+'-'+part('month')+'-'+part('day');
}
export function annualWindow(year,today=shanghaiDay()){
 if(!/^(?:19|20)\d{2}$/.test(String(year))||!validDay(today)||String(year)>today.slice(0,4))throw Error('请选择已有年度。');
 const from=year+'-01-01',end=year+'-12-31',to=today<end?today:end;
 return {year:Number(year),from,to,yearEnd:end,provisional:today<=end};
}
const encodePath=p=>p.split('/').map(encodeURIComponent).join('/');
function requestError(status){
 const text=({401:'令牌无效或已过期',403:'没有读取权限或请求已达限额',404:'仓库或文件未找到／没有读取权限',429:'请求已达限额'})[status]||'读取失败';
 return Object.assign(Error('GitHub '+status+' · '+text),{status});
}
export function privateClient(book,token,{request=fetch,signal}={}){
 if(!own(BOOKS,book)||typeof token!=='string'||!/^[\x21-\x7e]{1,2048}$/.test(token))throw Error('未连接数据仓');
 const cfg=BOOKS[book],api='https://api.github.com/repos/'+cfg.repo;
 async function get(path,raw=false){
  if(typeof path!=='string'||(path!==''&&!path.startsWith('/'))||path.startsWith('//'))throw Error('无效数据路径');
  const res=await request(api+path,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,headers:{Authorization:'Bearer '+token,Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json'}});
  if(!res.ok)throw requestError(res.status);
  const bytes=await res.text();
  if(bytes.length>MAX_FILE)throw Error('文件过大，未读取');
  return raw?bytes:JSON.parse(bytes);
 }
 let pinned;
 async function pin(){
  if(pinned)return pinned;
  const repo=await get('');
  if(repo.private!==true||String(repo.full_name).toLowerCase()!==cfg.repo.toLowerCase()||typeof repo.default_branch!=='string')throw Error('数据源不是指定的私有仓库');
  const commit=await get('/commits/'+encodeURIComponent(repo.default_branch));
  if(!SHA.test(commit.sha||'')||!SHA.test(commit.commit?.tree?.sha||''))throw Error('无法确认数据源版本');
  return pinned={ref:commit.sha,tree:commit.commit.tree.sha,commitDate:commit.commit?.committer?.date||null};
 }
 async function file(path,{optional=false}={}){
  const {ref}=await pin();
  try{return await get('/contents/'+encodePath(path)+'?ref='+ref,true);}
  catch(e){if(optional&&e.status===404)return null;throw e;}
 }
 async function json(path,options){
  const text=await file(path,options);return text===null?null:JSON.parse(text);
 }
 async function tree(){
  const p=await pin(),data=await get('/git/trees/'+p.tree+'?recursive=1');
  if(data.truncated||!Array.isArray(data.tree))throw Error('仓库索引未完整返回');
  return data.tree.filter(x=>x?.type==='blob'&&typeof x.path==='string'&&SHA.test(x.sha||'')).map(x=>({path:x.path,sha:x.sha,size:x.size}));
 }
 return {pin,file,json,tree};
}
const pathFinance='账本软件/账本数据/';
const journal=/^每日复盘\/\d{4}\/\d{1,2}月\/(\d{4}-\d{2}-\d{2})\.md$/;
const meal=/^饮食记录\/\d{4}\/\d{1,2}月\/(\d{4}-\d{2}-\d{2})\.md$/;
const monthKeys=y=>Array.from({length:12},(_,i)=>y+'-'+String(i+1).padStart(2,'0'));
const windowed=(d,w)=>validDay(d)&&d>=w.from&&d<=w.to;
function countMonths(dates,w){
 return monthKeys(w.year).map(m=>{if(m>w.to.slice(0,7))return null;const n=dates.filter(d=>d.startsWith(m)).length;return n||null;});
}
function datedPaths(tree,pattern,w){
 return [...new Map(tree.flatMap(x=>{const m=pattern.exec(x.path);return m&&windowed(m[1],w)?[[m[1],{date:m[1],path:x.path,size:x.size}]]:[]})).values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function lifeSummary(tree,w){
 const review=datedPaths(tree,journal,w),meals=datedPaths(tree,meal,w);
 const annual=tree.flatMap(x=>{
  const m=/^年度复盘\/(\d{4}-\d{2}-\d{2})-[^/]+\.md$/.exec(x.path);
  return m&&windowed(m[1],w)?[{date:m[1],path:x.path}]:[];
 });
 return {reviewDays:review.length,mealDays:meals.length,reviewMonths:countMonths(review.map(x=>x.date),w),mealMonths:countMonths(meals.map(x=>x.date),w),reviewDates:review.map(x=>x.date),review,meals,annual,paths:tree.filter(x=>x.path.endsWith('.md')).map(x=>x.path),coverage:review.length?[review[0].date,review.at(-1).date]:null};
}
export function timeSummary(raw,w){
 validateTime(raw);const rows=Object.entries(raw.days).filter(([d])=>windowed(d,w)).sort(([a],[b])=>a.localeCompare(b));
 const complete=rows.filter(([d,r])=>isWork(d,r)&&r.leave!=='excluded'&&r.start&&r.end),incomplete=rows.filter(([d,r])=>isWork(d,r)&&r.leave!=='excluded'&&!(r.start&&r.end)),off=rows.filter(([d,r])=>!isWork(d,r)&&r.leave!=='excluded'),excluded=rows.filter(([,r])=>r.leave==='excluded');
 const minutes=complete.reduce((n,[,r])=>n+duration(r),0);
 return {minutes:complete.length?minutes:null,complete:complete.length,incomplete:incomplete.length,off:off.length,excluded:excluded.length,registeredBreakMinutes:complete.reduce((n,[,r])=>n+(Number(r.breakMinutes)||0),0),completeCoverage:complete.length?[complete[0][0],complete.at(-1)[0]]:null,recorded:rows.length,coverage:rows.length?[rows[0][0],rows.at(-1)[0]]:null,months:monthKeys(w.year).map(m=>{
  const rs=complete.filter(([d])=>d.startsWith(m));return rs.length?rs.reduce((n,[,r])=>n+duration(r),0):null;
 }),recordedMonths:countMonths(rows.map(([d])=>d),w)};
}
export function learnSummary(tasks,w){
 if(!Array.isArray(tasks)||tasks.length>100000||tasks.some(t=>!t||typeof t.id!=='string'||typeof t.title!=='string'||typeof t.completed!=='boolean'||!['now','plan','quick','later'].includes(t.quadrant))||new Set(tasks.map(t=>t.id)).size!==tasks.length)throw Error('学习事项格式无效');
 // Only explicit completion dates count; undated current tasks remain current, never a year total.
 const asDate=x=>typeof x==='string'?(validDay(x)?x:/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(x)&&Number.isFinite(Date.parse(x))?shanghaiDay(new Date(x)):null):null;
 const dated=tasks.filter(t=>t.completed&&windowed(asDate(t.completedAt),w));
 const undated=tasks.filter(t=>t.completed&&!asDate(t.completedAt)).length;
 return {current:tasks.length,currentDone:tasks.filter(t=>t.completed).length,recordedCompletions:dated.length?dated.length:null,undated,hours:null,months:countMonths(dated.map(t=>asDate(t.completedAt)),w)};
}
export function localStudySummary(entries,w){
 if(!Array.isArray(entries)||entries.length>100000)return null;
 const valid=entries.filter(x=>x&&windowed(x.date,w)&&Number.isFinite(x.minutes)&&x.minutes>=0&&x.minutes<=1440),seen=new Set(),rows=[];
 for(const x of valid){const key=typeof x.id==='string'&&x.id?x.id:JSON.stringify([x.date,x.minutes,x.topic,x.outcome,x.next]);if(seen.has(key))continue;seen.add(key);rows.push(x);}
 return rows.length?{recorded:rows.length,minutes:rows.reduce((n,x)=>n+x.minutes,0),months:monthKeys(w.year).map(m=>{const r=rows.filter(x=>x.date.startsWith(m));return r.length?r.reduce((n,x)=>n+x.minutes,0):null;})}:null;
}
export function weeklySummary(index,w){
 if(!Array.isArray(index?.reports)||index.reports.length>100000||index.reports.some(r=>!r||! /^(?:ai-infra|agent)\/\d{4}\/W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(r.id)||!r.id.startsWith(r.topic+'/')||!validDay(r.date)||typeof r.title!=='string')||new Set(index.reports.map(r=>r.id)).size!==index.reports.length)throw Error('周报索引无效');
 const rows=index.reports.filter(r=>windowed(r.date,w)).sort((a,b)=>a.date.localeCompare(b.date));
 return {published:rows.length,agent:rows.filter(r=>r.topic==='agent').length,infra:rows.filter(r=>r.topic==='ai-infra').length,coverage:rows.length?[rows[0].date,rows.at(-1).date]:null,months:countMonths(rows.map(r=>r.date),w),reports:rows.map(({id,date,title,topic})=>({id,date,title,topic})),read:null};
}
function financePoint(ledger,records,date,auto){
 const meta=ledger.meta||{},base=portfolio(records,date);
 const balances=accountBalances(ledger,records,date.slice(0,7),date);
 if(!balances.length)return {date,amount:null,missing:['缺少期初余额快照'],fxDates:{},nav:[],warnings:['缺少期初余额快照'],autoAsOf:null,autoGeneratedAt:null};
 const report=autoReportAsOf(auto,date),manual=readManualNAV(meta);
 const bank=applyWeBankManual(base,balances,manual,{date,today:date});
 const feed=applyFailedCodeManual(report,manual);
 const changed=(platform,market,product,holdingsDate)=>records.some(r=>!r.deleted&&r.date>=holdingsDate&&r.date<=date&&isInvestment(r)&&!isValuation(r)&&r.investment?.platform===platform&&(!r.investment?.product||r.investment.product===product));
 const estimate=applyAutoValuation(bank.portfolio,bank.balances,feed.report,{date,today:date,changed,manualRows:readRowValuations(meta)});
 const cs=currencyBalances(estimate.balances),quotes=historicalBalanceRates(cs,date,overviewFxReference),converted=convertedBalance(cs,quotes.rates);
 const nav=(estimate.applied||[]).map(x=>({platform:x.platform,product:x.product,asOf:x.asOf,navDates:x.navDates,failed:x.failedCodes?.length||0,manual:x.manualCodes?.length||0}));
 const manualNotes=[...(estimate.rowManualApplied||[]),...(bank.manualApplied||[])].map(x=>({platform:x.platform,product:x.product,asOf:x.asOf,navDates:[],manual:1}));
 const actualPositions=(estimate.portfolio.positions||[]).filter(p=>p.value>0||p.cost>0);
 const warnings=[];
 if(converted.unknown?.length)warnings.push('部分账户缺少有效期初余额，无法确认 '+converted.unknown.join('、')+' 资产；不显示不完整人民币总额');
 if(converted.missing.length)warnings.push('资产折算缺少 '+converted.missing.join('、')+' 有效汇率；不显示人民币不完整总额');
 if(Object.entries(quotes.dates).some(([k,d])=>k!=='CNY'&&d<date&&cs.some(c=>c.currency===k&&c.amount!==0)))warnings.push('非交易日或未更新汇率时沿用此前实际有效汇率，详见日期');
 if(actualPositions.some(p=>!p.lastValuation||p.lastValuation<date)&&!nav.length)warnings.push('部分持仓估值日期早于截止日，以最晚可用账本估值展示');
 if(nav.some(x=>x.navDates.some(d=>d<date)||x.failed)||report?.asOf&&report.asOf<date)warnings.push('存在沿用旧净值或尚未披露的净值');
 if(actualPositions.length)warnings.push('年度截止为上海日期；QDII 年末最后交易日净值可能次年披露，不能用次年新增持仓或汇总值回填');
 if(estimate.reconciliation?.length)warnings.push('有 '+estimate.reconciliation.length+' 组估值未采纳，保留原账本估值');
 return {date,amount:converted.amount,missing:converted.missing,fxDates:quotes.dates,nav:[...nav,...manualNotes],recordValuationDates:[...new Set(actualPositions.map(x=>x.lastValuation).filter(d=>validDay(d)&&d<=date))].sort(),warnings,autoAsOf:report?.asOf||null,autoGeneratedAt:report?.generatedAt||null};
}
export function financeSummary(ledger,fxInput,autoInput,w){
 validateLedger(ledger);
 const fx=readFxArchive(fxInput);if(fxInput!==null&&fxInput!==undefined&&!fx)throw Error('历史汇率归档校验失败');
 const auto=readAutoValuation(autoInput);if(autoInput!==null&&autoInput!==undefined&&!auto)throw Error('自动估值归档校验失败');
 const priorArchive=activeFxArchive();installFxArchive(fx);
 try{
  const records=ledger.records.filter(r=>!r.deleted);
  const visible=records.filter(r=>windowed(r.date,w));
  const conversion=overviewFxRecords(records,ledger.meta||{},overviewFxReference);
  const links=refundLinks(records);
  const rr=refundOverviewRecords(conversion.records,ledger.meta||{},links,{convertedView:true});
  const misses=refundOverviewRecords(conversion.missing,ledger.meta||{},links,{convertedView:true}).filter(r=>windowed(r.date,w)&&['收入','支出','其它','其他','历史净额'].includes(r.kind));
  const opt={from:w.from,to:w.to,currency:'CNY',meta:ledger.meta||{}};
  const income=periodStatistics(rr,{...opt,side:'income'}),expense=periodStatistics(rr,{...opt,side:'expense'});
  const historical=income.legacyCount||income.early||expense.early;
  const comparable=!misses.length&&!historical;
  const partial=!misses.length&&(income.count||expense.count);
  const before=new Date(Date.parse(w.from+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  const start=financePoint(ledger,records,before,auto),end=financePoint(ledger,records,w.to,auto);
  return {recorded:visible.length,coverage:visible.length?[visible.map(x=>x.date).sort()[0],visible.map(x=>x.date).sort().at(-1)]:null,
   income:partial?income.total:null,expense:partial?expense.total:null,net:comparable&&partial?Math.round((income.total-expense.total)*100)/100:null,
   incomeCount:income.count,expenseCount:expense.count,legacyCount:income.legacyCount,legacyNet:income.legacyNet,earlyIncome:income.early,earlyExpense:expense.early,
   excludedUnconverted:misses.length,invalidLinks:links.invalid.size,classifiedOnly:!!historical,assetStart:start,assetEnd:end,fxArchiveAsOf:fx?.asOf||null,
   months:monthKeys(w.year).map(m=>{const row=income.months.find(x=>x.month===m);return row&&!misses.some(r=>r.date.startsWith(m))?{month:m,income:row.income,expense:row.expense}:null;}),
   expenseGroups:misses.length?[]:expense.groups.filter(x=>x.count).map(({tag,amount,count})=>({tag,amount,count})),
   warnings:[...(!fx?['没有历史汇率归档；仅按账本支持的汇率或公开备用历史汇率折算']:[]),...(!auto?['没有自动估值归档，资产为账本原估值']:[]),...(historical?['历史净额或旧流水没有完整收支拆分；下列分类合计只对应可拆分区间']:[]),...(misses.length?['有 '+misses.length+' 笔缺少汇率；不展示不完整的人民币收支合计']:[])]};
 }finally{installFxArchive(priorArchive);}
}
async function withClient(book,tokens,callback,options){
 if(!tokens?.length)return {state:'unconnected',error:'未连接：请在该账本记住访问令牌，或在本页临时填写只读令牌'};
 let error;
 for(const token of tokens){
  try{const c=privateClient(book,token,options),source=await c.pin(),value=await callback(c);return {state:'ready',source,value};}
  catch(e){if(options?.signal?.aborted)throw e;error=e;if(![401,403,404].includes(e.status))break;}
 }
 return {state:'failed',error:String(error?.message||'数据读取失败').slice(0,200)};
}
export async function collectAnnual(year,{today=shanghaiDay(),tokens=credentials(),request=fetch,signal}={}){
 const w=annualWindow(year,today),opts={request,signal};
 const source=await Promise.all(BOOK_KEYS.map(key=>withClient(key,tokens[key],async c=>{
  switch(key){
   case 'life':return lifeSummary(await c.tree(),w);
   case 'time':return timeSummary(await c.json('workhours.json'),w);
   case 'learn':return learnSummary(await c.json('tasks.json'),w);
   case 'weekly':return weeklySummary(await c.json('index.json'),w);
   case 'finance':{
    const [ledger,fx,nav]=await Promise.all([c.json(pathFinance+'账本.json'),c.json(pathFinance+'历史汇率.json',{optional:true}),c.json(pathFinance+'自动估值.json',{optional:true})]);
    return financeSummary(ledger,fx,nav,w);
   }
  }
 },opts)));
 const sections=Object.fromEntries(BOOK_KEYS.map((key,i)=>[key,source[i]]));
 const hasEvidence=!!(sections.life.value?.reviewDays||sections.life.value?.mealDays||sections.life.value?.annual?.length||sections.finance.value?.recorded||sections.finance.value?.assetEnd?.amount!=null||sections.time.value?.recorded||sections.learn.value?.recordedCompletions||sections.weekly.value?.published);
 return {schema:1,...w,generatedAt:new Date().toISOString(),sections,hasEvidence,ready:BOOK_KEYS.every(k=>sections[k].state==='ready')};
}
// Raw note body never persisted. Fetch only the dated review files already
// present in the pinned LifeLedger snapshot, not arbitrary paths.
export async function readTravelNotes(report,{tokens=credentials(),request=fetch,signal,max=366}={}){
 const section=report.sections.life;if(section.state!=='ready')return {notes:[],complete:false};
 const list=section.value.review.slice(0,max),notes=[],errors=[];
 for(const token of tokens.life||[]){
  const c=privateClient('life',token,{request,signal});let pinned;
  try{pinned=await c.pin();}catch(e){continue;}
  if(pinned.ref!==section.source.ref)return {notes:[],complete:false,reason:'LifeLedger 已更新；请先刷新年报以保持来源版本一致'};
  let i=0;
  await Promise.all(Array.from({length:Math.min(4,list.length)},async ()=>{
   for(;;){const at=i++;if(at>=list.length)return;const x=list[at];
    if(x.size>250000){errors.push(x.date);continue;}
    try{const text=await c.file(x.path);notes.push({date:x.date,text,path:x.path});}catch{errors.push(x.date);}
   }
  }));
  let curated=[];try{const input=await c.json('年度复盘/足迹证据.json',{optional:true});if(input?.schema===1&&Array.isArray(input.entries))curated=input.entries.filter(x=>windowed(x.date,report)&&section.value.paths?.includes(x.path));}catch{errors.push('足迹证据索引');}
  return {notes,curated,complete:errors.length===0&&section.value.review.length<=max,errors};
 }
 return {notes:[],complete:false,reason:'LifeLedger 令牌不可用'};
}
