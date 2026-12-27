// All amount axes share one display rule; quantities and ledger data are unchanged.
// Group integer digits by 万 (four digits from the decimal point), leaving
// currency symbols, signs, fraction precision and non-amount numbers intact.
export function groupAmountInteger(digits){
 return digits.replace(/\B(?=(\d{4})+(?!\d))/g,',');
}
function groupedFormat(formatter,value){
 return formatter.formatToParts(value).map(part=>part.type==='integer'?groupAmountInteger(part.value):part.value).join('');
}
const moneyFormats=new Map();
export function formatMoney(value,currency='CNY',currencyDisplay='symbol',fractionDigits=2){
 const key=currency+'|'+currencyDisplay+'|'+fractionDigits;
 if(!moneyFormats.has(key))moneyFormats.set(key,new Intl.NumberFormat('zh-CN',{style:'currency',currency,currencyDisplay,useGrouping:false,...(fractionDigits===null?{}:{minimumFractionDigits:fractionDigits,maximumFractionDigits:fractionDigits})}));
 return groupedFormat(moneyFormats.get(key),value);
}
// Preserve the established 万 axis abbreviation above 100000.
const fullAxisNumber=new Intl.NumberFormat('zh-CN',{useGrouping:false,maximumFractionDigits:3});
const compactAxisNumber=new Intl.NumberFormat('zh-CN',{useGrouping:false,maximumFractionDigits:1});
export function formatAmountAxis(value){
 return Math.abs(value)>=100000?groupedFormat(compactAxisNumber,value/10000)+'万':groupedFormat(fullAxisNumber,value===0?0:value);
}
export function formatPercentAxis(value){
 return fullAxisNumber.format(value===0?0:value)+'%';
}

export function sampleRange(points, key, metric){
 const verified=points.flatMap(point=>{
  const sample=point.observations?.[key];
  return sample?.observed&&!sample.label&&Number.isFinite(sample[metric])?[{sample,point}]:[];
 }).sort((a,b)=>a.sample.date.localeCompare(b.sample.date));
 const extreme=(cmp)=>verified.reduce((best,row)=>!best||cmp(row.sample[metric],best.sample[metric])?row:best,null);
 let peak=verified[0], drawdown=verified.length>1?{value:0}:null;
 for(const row of verified.slice(1)){
  const value=row.sample[metric]-peak.sample[metric];
  if(value<drawdown.value)drawdown={value,peak,trough:row};
  if(row.sample[metric]>peak.sample[metric])peak=row;
 }
 return {high:extreme((a,b)=>a>b),low:extreme((a,b)=>a<b),latest:verified.at(-1)??null,drawdown};
}
