import {compareLedgerRows,isOriginalExpense} from './refunds.mjs';
import {currencies, referenceRates} from './overview-fx-history.mjs';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const cashKinds=new Set(['支出','收入','其它','其他','历史净额','投资支出','理财支出','国债支出']);
const cents=n=>Math.round(n*100)/100;
const dayKey=(c,d)=>c+'|'+d;
// A persisted archive contains CNY per foreign unit, not the public feed's inverse.
const dayValid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function readFxArchive(input){
 if(!input||input.schema!==1||input.base!=='CNY'||!dayValid(input.start)||!dayValid(input.asOf)||input.start>input.asOf||
 !Array.isArray(input.currencies)||currencies.some(c=>!input.currencies.includes(c))||!input.rates||typeof input.rates!=='object')return null;
 const keys=Object.keys(input.rates).sort();
 if(!keys.length||keys.length>30000||keys[0]!==input.start||keys.at(-1)!==input.asOf)return null;
 for(const d of keys){const r=input.rates[d];if(!dayValid(d)||!r||!dayValid(r.sourceDate)||r.sourceDate>d||!r.values||currencies.some(c=>!valid(r.values[c])||r.values[c]>=1000))return null;}
 return input;
}
let archive=null, archiveDays=[];
export function installFxArchive(input){archive=readFxArchive(input);archiveDays=archive?Object.keys(archive.rates).sort():[];return archive;}
export function activeFxArchive(){return archive;}
export function archiveRate(currency,date,input=archive,days=input===archive?archiveDays:Object.keys(input?.rates||{}).sort()){
 if(!input||!dayValid(date)||date<input.start)return null;
 let lo=0,hi=days.length;
 while(lo<hi){const m=(lo+hi)>>1;if(days[m]<=date)lo=m+1;else hi=m;}
 for(let i=lo-1;i>=0;i--){const row=input.rates[days[i]];if(row.sourceDate<=date&&valid(row.values[currency]))return {rate:row.values[currency],date:row.sourceDate,archiveDate:days[i],referenceType:'archive'};}
 return null;
}
// Limit fallback to a holiday/weekend window; long outages must remain visible.
export function historicalRate(currency,date,reference=referenceRates,maxDays=7){
 if(currency==='CNY')return {rate:1,date};
 if(reference===overviewFxReference&&archive&&date>=archive.start)return archiveRate(currency,date);
 const idx=currencies.indexOf(currency), time=Date.parse(date+'T00:00:00Z');
 if(idx<0||!Number.isFinite(time))return null;
 for(let i=0;i<=maxDays;i++){
  const d=new Date(time-i*86400000).toISOString().slice(0,10),r=reference[d]?.[idx];
  if(valid(r))return {rate:1/r,date:d};
 }return null;
}
export function historicalBalanceRates(balances,date,reference=referenceRates){
 const rates={CNY:1},dates={};
 for(const b of balances){const hit=historicalRate(b.currency,date,reference);if(hit){rates[b.currency]=hit.rate;dates[b.currency]=hit.date;}}
 return {rates,dates};
}

// CFETS publishes daily central parity, not an intraday executable quote.
// Match the archive's direction and provider, require complete common dates.
export const fxArchiveSource='Frankfurter / CFETS';
const dayOffset=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export async function fetchCfetsSeries(from,to,request=fetch){
 if(!dayValid(from)||!dayValid(to)||from>to)throw Error('无效汇率日期');
 const all=await Promise.all(currencies.map(async c=>{
  const q=new URLSearchParams({base:c,quotes:'CNY',from,to});
  const response=await request('https://api.frankfurter.dev/v2/providers/cfets/rates?'+q,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('CFETS 汇率更新失败');
  const rows=await response.json(),dates=new Map();
  if(!Array.isArray(rows)||!rows.length)throw Error('CFETS 汇率缺失');
  for(const r of rows){
   if(r.base!==c||r.quote!=='CNY'||!dayValid(r.date)||r.date<dayOffset(from,-14)||r.date>to||!valid(r.rate)||r.rate>=1000||(dates.has(r.date)&&dates.get(r.date)!==r.rate))throw Error('CFETS 返回无效汇率');
   dates.set(r.date,r.rate);
  }
  return dates;
 }));
 const days=[...all[0].keys()].sort();
 if(all.some(m=>m.size!==days.length||days.some(d=>!m.has(d))))throw Error('CFETS 五币种报价日期不完整');
 return Object.fromEntries(days.map(d=>[d,Object.fromEntries(currencies.map((c,i)=>[c,all[i].get(d)]))]));
}
// Exactly one Actions dispatch per missing day per device window; the job
// itself deduplicates all devices against the current cloud file.
export function needsDailyFx(today,archive,phase='daytime'){
 if(!dayValid(today)||!archive)return false;
 if(archive.asOf<today)return true;
 if(archive.asOf>today||archive.rates[today]?.sourceDate===today)return false;
 const weekday=new Date(today+'T00:00:00Z').getUTCDay(),check=archive.lastCheck;
 return phase==='daytime'&&weekday>0&&weekday<6&&(check?.day!==today||check?.phase==='early');
}
export function shouldRequestFx(today,archive,lastRequest,now,windowMs=10*60_000,phase='daytime'){
 return needsDailyFx(today,archive,phase)&&(!lastRequest||lastRequest.day!==today||lastRequest.phase!==phase||!Number.isFinite(lastRequest.at)||now-lastRequest.at>=windowMs||now<lastRequest.at);
}
// A newer archive date cannot be overwritten by a stale cached snapshot;
// prefer a later check timestamp when two devices update the same day.
export function newestFxArchive(old,incoming){
 old=readFxArchive(old);incoming=readFxArchive(incoming);
 if(!old)return incoming;if(!incoming)return old;
 if(old.asOf>incoming.asOf)return old;if(old.asOf<incoming.asOf)return incoming;
 const a=Date.parse(old.lastCheck?.checkedAt||''),b=Date.parse(incoming.lastCheck?.checkedAt||'');
 return Number.isFinite(a)&&Number.isFinite(b)&&a>b?old:incoming;
}
// A purchase lot is identified by its unique foreign-credit record; ambiguous
// same-day/memo groups are never inferred as a selectable lot.
export function fxPurchaseLots(records){
 const groups=new Map(),lots=new Map(),usedRows=new Set(),live=records.filter(r=>!r.deleted);
 const byId=new Map(live.map(r=>[r.id,r])),claims=new Map(),reserved=new Set();
 // Imported exchange rows may have different descriptions. An explicitly
 // verified link to the original CNY debit(s) takes precedence. Do not
 // use a debit claimed by two different credits or guess a replacement.
 const explicit=live.filter(r=>Array.isArray(r.fxPurchaseDebitIds)&&r.fxPurchaseDebitIds.length);
 for(const r of explicit){reserved.add(r.id);for(const id of r.fxPurchaseDebitIds){reserved.add(id);claims.set(id,(claims.get(id)||0)+1);}}
 function add(foreign,credits){
  const n=Math.round(-foreign.amount*100),cost=credits.reduce((sum,x)=>sum+Math.round(x.amount*100),0);
  if(n<=0||cost<=0||!Number.isSafeInteger(n)||!Number.isSafeInteger(cost))return;
  const sourceIds=[foreign.id,...credits.map(x=>x.id)];
  if(sourceIds.some(id=>usedRows.has(id)))return;
  for(const id of sourceIds)usedRows.add(id);
  lots.set(foreign.id,{...foreign,description:credits[0].description,foreign:n,cost,rate:cost/n,sourceIds});
 }
 for(const r of explicit.sort((a,b)=>a.id.localeCompare(b.id))){
  const ids=r.fxPurchaseDebitIds,cs=ids.map(id=>byId.get(id));
  if(r.currency==='CNY'||r.amount>=0||r.investment||r.provident||new Set(ids).size!==ids.length||
   cs.some((c,i)=>!c||claims.get(ids[i])!==1||c.currency!=='CNY'||c.amount<=0||c.date!==r.date||c.investment||c.provident))continue;
  add(r,cs);
 }
 for(const r of live){if(reserved.has(r.id)||!r.description||!(r.category==='购汇'||/^(购汇|换汇)/.test(r.description.trim())))continue;
  const k=JSON.stringify([r.date,r.category,r.description]),rs=groups.get(k)||[];rs.push(r);groups.set(k,rs);}
 for(const rows of groups.values()){
  const f=rows.filter(r=>r.currency!=='CNY'&&r.amount<0),c=rows.filter(r=>r.currency==='CNY'&&r.amount>0);
  if(f.length!==1||!c.length||f.length+c.length!==rows.length)continue;
  add(f[0],c);
 }
 // Differing notes: only explicit FX amount/currency plus a unique matching credit.
 // Competing debit/credit candidates are rejected rather than guessed.
 const codes={'美元':'USD','美金':'USD','USD':'USD','日元':'JPY','JPY':'JPY','英镑':'GBP','GBP':'GBP','港币':'HKD','港元':'HKD','HKD':'HKD','欧元':'EUR','EUR':'EUR'};
 const candidates=new Map();
 for(const r of live){if(reserved.has(r.id)||usedRows.has(r.id)||r.currency!=='CNY'||r.amount<=0)continue;
  const m=r.description?.trim().match(/^(?:购汇|换汇)\s*(\d+(?:\.\d+)?)\s*(美元|美金|USD|日元|JPY|英镑|GBP|港币|港元|HKD|欧元|EUR)(?:$|\s|转|到)/i);
  if(!m)continue;const currency=codes[m[2].toUpperCase()]||codes[m[2]],amount=Math.round(Number(m[1])*100);
  if(!amount||!currency)continue;
  const k=JSON.stringify([r.date,r.category,currency,amount]),group=candidates.get(k)||{date:r.date,category:r.category,currency,amount,debits:[]};
  group.debits.push(r);candidates.set(k,group);
 }
 for(const {date,category,currency,amount,debits} of candidates.values()){
  if(debits.length!==1)continue;
  const credits=live.filter(r=>!reserved.has(r.id)&&!usedRows.has(r.id)&&r.date===date&&r.category===category&&r.currency===currency&&Math.round(-r.amount*100)===amount);
  if(credits.length===1)add(credits[0],debits);
 }
 return lots;
}
// The old app's schema rejects fxPurchaseIds on historical-net rows.
// Keep the original kind and a separate backward-compatible link field.
export const fxPurchaseTargetIds=r=>r?.kind==='历史净额'?(r.legacyFxPurchaseIds||[]):(r?.fxPurchaseIds||[]);
export const fxPurchaseLaterAllowed=r=>r?.kind==='历史净额'?!!r.legacyFxPurchaseIncludeLater:!!r?.fxPurchaseIncludeLater;
export const fxExpenseEligible=r=>!!r&&r.currency!=='CNY'&&(isOriginalExpense(r)||(!r.deleted&&!r.transferGroup&&!r.provident&&!r.investment&&r.kind==='历史净额'&&!!r.source&&Number.isFinite(r.amount)&&Math.round(r.amount*100)>0));
const newestFirst=(a,b)=>compareLedgerRows(a,b)||a.id.localeCompare(b.id);
export function fxPurchaseAllocations(records){
 const lots=fxPurchaseLots(records),used=new Map(),links=new Map(),invalid=new Map(),counts=new Map();
 for(const r of records.filter(r=>!r.deleted&&fxPurchaseTargetIds(r).length).sort((a,b)=>a.date.localeCompare(b.date)||compareLedgerRows(b,a)||a.id.localeCompare(b.id))){
  const targets=[],bad=[];
  for(const id of fxPurchaseTargetIds(r)){const p=lots.get(id);
   if(!fxExpenseEligible(r)||!p||p.currency!==r.currency||(p.date>r.date&&!fxPurchaseLaterAllowed(r))){bad.push(id);continue;}
   targets.push(p);counts.set(id,(counts.get(id)||0)+1);}
  if(bad.length)invalid.set(r.id,bad);
  let outstanding=Math.max(0,Math.round(r.amount*100)),cost=0;const allocations=[];
  for(const p of targets.sort(newestFirst)){
   const prior=used.get(p.id)||0,take=Math.min(outstanding,Math.max(0,p.foreign-prior));
   if(!take)continue;
   const rounded=x=>Number((BigInt(x)*BigInt(p.cost)+BigInt(Math.floor(p.foreign/2)))/BigInt(p.foreign));
   const yuan=rounded(prior+take)-rounded(prior);
   used.set(p.id,prior+take);outstanding-=take;cost+=yuan;allocations.push({id:p.id,date:p.date,foreign:take,cny:yuan,rate:p.rate});
  }
  links.set(r.id,{allocations,unallocated:outstanding,cny:cost,invalidIds:bad});
 }
 return {lots,used,links,invalid,counts};
}
export function validateFxPurchaseChange(records,record){
 const before=fxPurchaseAllocations(records),after=fxPurchaseAllocations(records.filter(r=>r.id!==record.id).concat(record));
 if(!record.deleted&&record.fxPurchaseDebitIds?.length&&!after.lots.has(record.id))throw Error('原购汇收付款配对失效，请核对日期、币种和金额。');
 if(!record.deleted&&fxPurchaseTargetIds(record).length&&after.invalid.has(record.id))throw Error('购汇关联已失效、币种或日期不符；请重新选择或取消关联。');
 for(const [id,bad] of after.invalid)if(id!==record.id&&bad.some(x=>!before.invalid.get(id)?.includes(x)))throw Error('本次修改会使已有购汇关联失效，请先调整对应的支出关联。');
 return record;
}
export function overviewFxRecords(records,meta={},reference=referenceRates){
 const manual=new Map(),paired=new Map(),linked=fxPurchaseAllocations(records);
 for(const [key,p] of Object.entries(meta)){
  if(!key.startsWith('project:')||!p||p.deleted||p.fxSource!=='manual')continue;
  for(const i of p.items||[]){
   if(i.role==='exclude'||i.role==='review')continue;
   const list=manual.get(i.recordId)||[];list.push(p.rates||{});manual.set(i.recordId,list);
  }
 }
 // A matching original CNY cash-out / foreign currency cash-in in the same exchange
 // is evidence of the rate, not permission to change or reclassify either record.
 for(const r of linked.lots.values()){
  const key=dayKey(r.currency,r.date),rates=paired.get(key)||[];rates.push(r.rate);paired.set(key,rates);
 }
 const sourceCounts={record:0,purchase:0,project:0,reference:0,linked:0},missing=[],converted=[],referenceCounts={archive:0,fallback:0};
 for(const r of records){
  if(r.deleted)continue;
  if(r.currency==='CNY'){converted.push(r);continue;}
  if(!cashKinds.has(r.kind))continue;
  const rates=paired.get(dayKey(r.currency,r.date))||[];
  const choices=[...new Set((manual.get(r.id)||[]).map(x=>x[r.currency]).filter(valid))];
  const publicRate=historicalRate(r.currency,r.date,reference);
  const allocation=fxExpenseEligible(r)?linked.links.get(r.id):null;
  const remainder=allocation?allocation.unallocated/100:r.amount;
  let rate,source;
  if(allocation&&remainder===0){rate=0;source='linked';}
  else if(linked.lots.has(r.id)){rate=linked.lots.get(r.id).rate;source='purchase';}
  else if(valid(r.fxRate)){rate=r.fxRate;source='record';}
  else if(choices.length===1){rate=choices[0];source='project';}
  else if(rates.length){rate=rates.reduce((s,x)=>s+x,0)/rates.length;source='purchase';}
  else if(publicRate){rate=publicRate.rate;source='reference';}
  else if(r.amount===0){rate=1;source='reference';}
  else {missing.push(r);continue;}
  sourceCounts[source]++;
  if(source==='reference'&&publicRate)referenceCounts[publicRate.referenceType==='archive'?'archive':'fallback']++;
  const convertedAmount=allocation?(allocation.cny/100+cents(remainder*rate)):cents(r.amount*rate);
  converted.push({...r,currency:'CNY',amount:cents(convertedAmount),_overviewOriginal:{currency:r.currency,amount:r.amount,rate:allocation?convertedAmount/r.amount:rate,source:allocation?.allocations.length?'linked':source,...(allocation?{allocation,remainderSource:source,remainderRate:rate}:{}),...(source==='reference'&&publicRate?{rateDate:publicRate.date,referenceType:publicRate.referenceType||'fallback',...(publicRate.archiveDate?{archiveDate:publicRate.archiveDate}:{})}:{})}});
 }
 return {records:converted,sourceCounts,referenceCounts,missing,fxPurchaseLinks:linked.links,fxPurchaseInvalid:linked.invalid};
}
export const overviewFxSourceLabels={linked:'实际购汇关联（含未分配部分）',record:'流水实际汇率',purchase:'同日实际购汇',project:'项目手工汇率',reference:'交易日或此前最近公开参考汇率'};
export function overviewFxDetailLabel(original){
 if(original?.allocation){const x=original.allocation;const remainder=x.unallocated?('；未分配 '+(x.unallocated/100).toFixed(2)+' '+original.currency+' · '+(overviewFxSourceLabels[original.remainderSource]||'普通汇率')+(original.rateDate?' '+original.rateDate:'')):'';return (x.allocations.length?'实际购汇关联 '+x.allocations.length+' 组':'实际购汇未分配')+remainder+(x.invalidIds.length?'；关联已失效':'');}
 if(original?.source==='reference'){
  const label=original.referenceType==='archive'?'归档参考汇率':'公开备选汇率';
  return label+(original.rateDate?' · '+original.rateDate:'');
 }
 return overviewFxSourceLabels[original?.source]||'';
}
export const overviewFxReference=Object.assign({},referenceRates);
let pending=null,attempted='';
export function refreshOverviewFx(today,{force=false}={}){
 if(archive)return Promise.resolve(false);
 const last=Object.keys(overviewFxReference).sort().at(-1);
 if(!force&&(today<=last||attempted===today))return Promise.resolve(false);
 if(pending)return pending;
 attempted=today;
 // Request only generic currency/date data, never transaction information.
 const from=force?dayOffset(today,-14):last;
 pending=fetchCfetsSeries(from,today).then(series=>{
  let changed=false;
  for(const [d,values] of Object.entries(series)){
   const row=currencies.map(c=>1/values[c]);
   if(JSON.stringify(overviewFxReference[d])!==JSON.stringify(row)){overviewFxReference[d]=row;changed=true;}
  }
  return changed;
 }).catch(()=>false).finally(()=>{pending=null;});return pending;
}
