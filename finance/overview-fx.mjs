import {currencies, referenceRates} from './overview-fx-history.mjs';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const cashKinds=new Set(['支出','收入','其它','其他','历史净额','投资支出','理财支出','国债支出']);
const cents=n=>Math.round(n*100)/100;
const dayKey=(c,d)=>c+'|'+d;
export function overviewFxRecords(records,meta={},reference=referenceRates){
 const manual=new Map(),paired=new Map(),purchases=new Map();
 for(const [key,p] of Object.entries(meta)){
  if(!key.startsWith('project:')||!p||p.deleted||p.fxSource!=='manual')continue;
  for(const i of p.items||[]){
   if(i.role==='exclude'||i.role==='review')continue;
   const list=manual.get(i.recordId)||[];list.push(p.rates||{});manual.set(i.recordId,list);
  }
 }
 // A matching original CNY cash-out / foreign currency cash-in in the same exchange
 // is evidence of the rate, not permission to change or reclassify either record.
 for(const r of records){
  if(r.deleted||r.category!=='购汇'||!r.description)continue;
  const key=r.date+'|'+r.description,list=purchases.get(key)||[];list.push(r);purchases.set(key,list);
 }
 for(const list of purchases.values()){
  const foreign=list.filter(r=>r.currency!=='CNY'&&r.amount<0);
  const cny=list.filter(r=>r.currency==='CNY'&&r.amount>0);
  if(foreign.length!==1||!cny.length)continue;
  const r=foreign[0],rate=cny.reduce((s,x)=>s+x.amount,0)/-r.amount;
  if(!valid(rate))continue;
  const key=dayKey(r.currency,r.date),rates=paired.get(key)||[];rates.push(rate);paired.set(key,rates);
 }
 const sourceCounts={record:0,purchase:0,project:0,reference:0},missing=[],converted=[];
 for(const r of records){
  if(r.deleted)continue;
  if(r.currency==='CNY'){converted.push(r);continue;}
  if(!cashKinds.has(r.kind))continue;
  const rates=paired.get(dayKey(r.currency,r.date))||[];
  const choices=[...new Set((manual.get(r.id)||[]).map(x=>x[r.currency]).filter(valid))];
  const publicRate=reference[r.date]?.[currencies.indexOf(r.currency)];
  let rate,source;
  if(valid(r.fxRate)){rate=r.fxRate;source='record';}
  else if(choices.length===1){rate=choices[0];source='project';}
  else if(rates.length){rate=rates.reduce((s,x)=>s+x,0)/rates.length;source='purchase';}
  else if(valid(publicRate)){rate=1/publicRate;source='reference';}
  else if(r.amount===0){rate=1;source='reference';}
  else {missing.push(r);continue;}
  sourceCounts[source]++;
  converted.push({...r,currency:'CNY',amount:cents(r.amount*rate),_overviewOriginal:{currency:r.currency,amount:r.amount,rate,source}});
 }
 return {records:converted,sourceCounts,missing};
}
export const overviewFxSourceLabels={record:'流水实际汇率',purchase:'同日实际购汇',project:'项目手工汇率',reference:'当日公开参考汇率'};
export const overviewFxReference=Object.assign({},referenceRates);
let pending=null,attempted='';
export function refreshOverviewFx(today){
 const last=Object.keys(overviewFxReference).sort().at(-1);
 if(today<=last||attempted===today)return Promise.resolve(false);
 if(pending)return pending;
 attempted=today;
 // Request a generic calendar interval, not a user's individual transactions.
 pending=fetch('https://api.frankfurter.dev/v2/rates?base=CNY&quotes='+currencies.join(',')+'&from='+last+'&to='+today,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
 .then(r=>{if(!r.ok)throw Error('参考汇率暂不可用');return r.json();})
 .then(rows=>{if(!Array.isArray(rows))throw Error('参考汇率格式异常');let changed=false;for(const r of rows){if(r.base!=='CNY'||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!valid(r.rate)||!currencies.includes(r.quote))continue;overviewFxReference[r.date]??=Array(currencies.length).fill(null);overviewFxReference[r.date][currencies.indexOf(r.quote)]=r.rate;changed=true;}return changed;})
 .catch(()=>false).finally(()=>{pending=null;});return pending;
}
