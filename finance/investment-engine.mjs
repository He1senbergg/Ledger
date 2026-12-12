import {productNames,productKey,groupProducts,exchange} from './products.mjs';
export const marketNames={cn:'A股',us:'美股',bond:'国债',gold:'黄金'};
export const seriesNames={total:'总收益',cn:'A股',lowVol:productNames.lowVol,us:'美股',sp500:productNames.sp500,nasdaq100:productNames.nasdaq100,bond:'国债',gold:'黄金'};
export const marketColors={lowVol:'#983760',sp500:'#008e8a',nasdaq100:'#b56634',total:'#203f36',cn:'#d15a55',us:'#437fbd',bond:'#8e71b5',gold:'#b88b24'};
export const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const flow=r=>['理财支出','投资支出','国债支出'].includes(r.kind);
const valuation=r=>['理财余额','投资余额','国债余额'].includes(r.kind);
export const investmentRecord=r=>flow(r)||valuation(r);
export function marketOf(r){const i=r.investment||{};return i.asset==='gold'?'gold':i.asset==='bond'||r.kind.startsWith('国债')?'bond':['cn','us'].includes(i.market)?i.market:/红利低波/.test(r.description+' '+r.category)?'cn':'us';}
export function platformOf(r){const p=r.investment?.platform;const text=p&&p!=='跨平台合计'?p:r.category;return /[|｜+＋]/.test(text)?'历史合并':/博时/.test(text)?'博时':/微众/.test(text)?'微众':/支付宝/.test(text)?'支付宝':/中行|黄金/.test(text)?'中行':text||r.account||'未指定';}
export const positionKey=(market,platform)=>market+'|'+platform;
const sorted=records=>records.filter(r=>!r.deleted&&investmentRecord(r)&&r.currency==='CNY').sort((a,b)=>a.date.localeCompare(b.date)||(a.source?.row??1e9)-(b.source?.row??1e9)||(a.orderAt||a.updatedAt).localeCompare(b.orderAt||b.updatedAt)||a.id.localeCompare(b.id));
const fresh=()=>({buys:0,sells:0,distributed:0,value:0,cost:0,lastValuation:null,first:null});
function engine(){
 const classes=Object.fromEntries(Object.keys(marketNames).map(k=>[k,fresh()])),groups={fund:fresh(),bond:fresh(),gold:fresh()},positions=new Map();let mixed=false,latest=null,splitDate=null;
 // Product positions allocate existing equity. They never feed group totals or cash flows.
 const products=new Map();
 let productStart=null;
 function applyProducts(i,date,market,platform,amount,action) {
  if(i.products){
   if(i.products.some(row=>row.principal!==undefined))productStart=date;
   for(const row of i.products){
    const key=productKey(row);
    if(row.principal!==undefined){
     products.set(key,{...fresh(),...row,first:date,buys:row.principal,cost:row.principal});
    }
    if(!productStart)continue;
    if(!products.has(key) && row.market==='us' && row.platform===exchange){
     products.set(key,{...fresh(),...row,first:date});
    }
    if(!products.has(key) && row.market==='cn'){
     const prior=positions.get(positionKey('cn',row.platform));
     products.set(key,{...fresh(),...prior,...row});
    }
    const pos=products.get(key);
    if(pos){pos.value=row.value;pos.lastValuation=date;}
   }
   return;
  }
  if(!['cn','us'].includes(market))return;
  if(!productStart && platform!==exchange)return;
  if(action==='valuation'){
   // A total from an older client cannot be allocated to the two US products.
   for(const p of products.values()){
    p.value=p.market==='cn'?positions.get(positionKey('cn',p.platform))?.value??0:null;
   }
   return;
  }
  const product=i.product || (market==='cn'?'lowVol':null);
  const key=productKey({product,platform});
  if(platform===exchange && product && action==='buy' && !products.has(key)){
   products.set(key,{...fresh(),market,platform,product,first:date});
  }
  const p=products.get(key);
  if(!p)return;
  if(action==='buy'){
   p.buys=round(p.buys+amount);
   if(p.cost!==null)p.cost=round(p.cost+amount);
   if(p.value!==null)p.value=round(p.value+amount);
  }else if(action==='sell'){
   p.sells=round(p.sells-amount);
   p.cost=p.cost===null||i.costSold==null?null:round(Math.max(0,p.cost-i.costSold));
   p.value=i.productRemainingValue??i.positionRemainingValue??null;
  }else if(action==='dividend')p.distributed=round(p.distributed-amount);
 }
 function apply(r){latest=r.date;const market=marketOf(r),group=['bond','gold'].includes(market)?market:'fund',g=groups[group],c=classes[market],key=positionKey(market,platformOf(r));let p=positions.get(key);if(!p){p={...fresh(),market,platform:platformOf(r),key,placeholder:valuation(r)&&group==='fund'};positions.set(key,p);}const i=r.investment||{};
  if(valuation(r)){
   g.value=r.amount;g.lastValuation=r.date;
   if(group==='fund'&&Array.isArray(i.breakdown)){
    const entries=new Map(i.breakdown.map(b=>[positionKey(b.market,b.platform),b]));for(const pos of positions.values())if(['cn','us'].includes(pos.market)){pos.value=entries.has(pos.key)?entries.get(pos.key).value:0;pos.lastValuation=r.date;}
    for(const [k,b]of entries){if(!positions.has(k))positions.set(k,{...fresh(),...b,key:k,lastValuation:r.date,placeholder:false});else{positions.get(k).value=b.value;positions.get(k).placeholder=false;}}
    for(const m of ['cn','us']){classes[m].value=round([...positions.values()].filter(p=>p.market===m).reduce((n,p)=>n+(p.value||0),0));classes[m].lastValuation=r.date;}
    for(const [key,p]of positions)if(p.market==='mixed')positions.delete(key);splitDate=r.date;
   }else if(group==='fund'){
    if(mixed){classes.cn.value=null;classes.us.value=null;}else{classes.cn.value=0;classes.us.value=r.amount;classes.us.lastValuation=r.date;}
    for(const p of positions.values())if(p.market==='mixed')p.value=null;const relevant=[...positions.values()].filter(p=>['cn','us'].includes(p.market)&&p.buys>0);for(const pos of relevant){pos.value=relevant.length===1?r.amount:null;pos.lastValuation=relevant.length===1?r.date:null;}if(Array.isArray(i.breakdownPartial))for(const part of i.breakdownPartial){const k=positionKey(part.market,part.platform),prior=positions.get(k)||{...fresh(),key:k,market:part.market,platform:part.platform};positions.set(k,{...prior,value:part.value,lastValuation:r.date});}
   }else{c.value=r.amount;c.lastValuation=r.date;p.value=r.amount;p.lastValuation=r.date;}
   if(group==='fund')applyProducts(i,r.date,market,p.platform,r.amount,'valuation');
   return;
  }
  p.placeholder=false;if(market==='cn')mixed=true;
  const action=i.action||(r.amount>=0?'buy':'sell'),soldCost=i.costSold??(i.closed&&(!i.market||group!=='fund')?g.cost:null);const combined=positions.get(positionKey('mixed',platformOf(r)));if(combined&&combined.value!==null&&action==='buy')combined.value=round(combined.value+r.amount);for(const target of [g,c,p]){target.first??=r.date;if(action==='dividend'){target.distributed=round(target.distributed-r.amount);continue;}if(r.amount>=0){target.buys=round(target.buys+r.amount);if(target.cost!==null)target.cost=round(target.cost+r.amount);if(target.value!==null)target.value=round(target.value+r.amount);}else{target.sells=round(target.sells-r.amount);const costSold=soldCost;if(target.cost!==null&&costSold!=null)target.cost=round(Math.max(0,target.cost-costSold));else target.cost=null;}}
  applyProducts(i,r.date,market,p.platform,r.amount,action);
  if(action==='sell'){
   if(i.remainingValue!=null)g.value=i.remainingValue;
   if(i.market&&i.positionRemainingValue!=null){const previous=p.value;c.value=c.value===null?null:round(c.value-(previous||0)+i.positionRemainingValue);p.value=i.positionRemainingValue;}
   else if(group!=='fund'&&i.remainingValue!=null){c.value=i.remainingValue;p.value=i.remainingValue;}
   else if(group==='fund'&&i.remainingValue!=null){c.value=null;p.value=null;}
  }
 }
 function snapshot(date){const decorate=(v,asset)=>({...v,asset,name:marketNames[asset]||'历史投资合计',profit:v.value===null?null:round(v.value+v.sells+v.distributed-v.buys),roi:v.value===null||!v.buys?null:round(v.value+v.sells+v.distributed-v.buys)/v.buys});const cards=Object.entries(classes).map(([m,c])=>decorate(c,m)),groupRows=Object.entries(groups).map(([m,g])=>decorate(g,m)),sum=k=>round(groupRows.reduce((n,g)=>n+g[k],0)),buys=sum('buys'),profit=sum('profit');const productPositions=[...products.values()].map(p=>({...decorate(p,p.product),key:productKey(p),name:productNames[p.product]}));
  const productProfits={lowVol:cards.find(c=>c.asset==='cn').profit,sp500:null,nasdaq100:null};
  if(productStart)for(const product of Object.keys(productNames)){
   const rows=productPositions.filter(p=>p.product===product);
   productProfits[product]=rows.length && rows.every(p=>p.profit!==null)?round(rows.reduce((n,p)=>n+p.profit,0)):null;
  }
  return {date,latest,splitDate,cards,productStart,productPositions,productProfits,positions:[...positions.values()].filter(p=>!p.placeholder&&(p.buys||p.value||p.value===null||p.lastValuation)).map(p=>{if(p.market==='mixed'){const children=[...positions.values()].filter(c=>['cn','us'].includes(c.market)&&c.platform===p.platform);p={...p,buys:round(children.reduce((n,c)=>n+c.buys,0)),sells:round(children.reduce((n,c)=>n+c.sells,0)),distributed:round(children.reduce((n,c)=>n+c.distributed,0))};}return {...decorate(p,p.market),market:p.market,platform:p.platform,key:p.key};}),groups:groupRows,overall:{buys,profit,roi:buys?profit/buys:null,value:sum('value'),sells:sum('sells'),distributed:sum('distributed')},unallocated:classes.cn.value===null||classes.us.value===null?groups.fund.value:0};}
 return {apply,snapshot};
}
export function portfolio(records,until='9999-12-31'){const e=engine();for(const r of sorted(records))if(r.date<=until)e.apply(r);return e.snapshot(until);}
const historyCache=new WeakMap();
export function profitHistory(records,{from,to,unit='month'}){let cache=historyCache.get(records);if(!cache){cache=new Map();historyCache.set(records,cache);}const key=[from,to,unit].join('|');if(cache.has(key))return cache.get(key);const rs=sorted(records).filter(r=>r.date<=to);if(!rs.length)return [];const e=engine(),points=[];let i=0;const first=rs[0].date,cursor=new Date((from>first?from:first)+'T00:00:00Z');
 while(cursor.toISOString().slice(0,10)<=to){const date=cursor.toISOString().slice(0,10);while(i<rs.length&&rs[i].date<=date)e.apply(rs[i++]);const next=new Date(cursor);next.setUTCDate(next.getUTCDate()+1);const nextDate=next.toISOString().slice(0,10);if(unit==='day'||date===to||(unit==='month'?date.slice(0,7)!==nextDate.slice(0,7):date.slice(0,4)!==nextDate.slice(0,4))){const s=e.snapshot(date),active=c=>!!(c.buys||c.sells||c.distributed||(c.value!==null&&c.value)),states=Object.fromEntries(s.cards.map(c=>[c.asset,c.value===null?'unknown':active(c)?'known':'not-started']));states.lowVol=states.cn;
  for(const key of ['sp500','nasdaq100'])states[key]=!s.productStart?'not-started':s.productProfits[key]===null?'unknown':'known';
  points.push({...s.productProfits,lowVol:active(s.cards.find(c=>c.asset==='cn'))?s.productProfits.lowVol:null,date,key:unit==='day'?date:unit==='year'?date.slice(0,4):date.slice(0,7),total:active(s.overall)?s.overall.profit:null,states,...Object.fromEntries(s.cards.map(c=>[c.asset,active(c)?c.profit:null]))});}cursor.setUTCDate(cursor.getUTCDate()+1);}
 if(cache.size>12)cache.clear();cache.set(key,points);return points;
}
export function buildBreakdown(rows){const seen=new Set(),result=[];for(const row of rows){const platform=String(row.platform||'').trim(),market=row.market,value=Number(row.value);if(!['cn','us'].includes(market)||!platform||/[|｜+＋]/.test(platform)||row.value===''||!Number.isFinite(value)||value<0)throw Error('请为每个平台填写非负持仓市值（无持仓填0），平台名称不能合并填写。');const key=positionKey(market,platform);if(seen.has(key))throw Error('同一平台和资产类别重复，请合并为一行。');seen.add(key);result.push({market,platform,value:round(value)});}if(!result.length)throw Error('请至少填写一项估值。');return result;}

export function portfolioBefore(records,old,date){if(!old||old.date!==date)return portfolio(records.filter(r=>r.id!==old?.id),date);const rs=sorted(records),index=rs.findIndex(r=>r.id===old.id);return portfolio(index<0?rs:rs.slice(0,index),date);}

// Crop only the unused prefix. Keep real zeroes, later missing periods and explicit unknown gaps.
export function visibleProfitPoints(points,series){const first=points.findIndex(p=>series.some(key=>Number.isFinite(p[key])));return first<0?[]:points.slice(first);}

// Chart-only values: preserve ledger/history nulls and never draw before an asset starts.
export function plotProfitHistory(records,options,series){
 const raw=profitHistory(records,options),byDate=new Map(raw.map(p=>[p.date,{...p,filled:{}}]));
 const starts={};for(const r of sorted(records)){const m=marketOf(r);if(r.investment?.products?.some(p=>p.principal!==undefined)){starts.sp500??=r.date;starts.nasdaq100??=r.date;}
  if(flow(r)){if(m==='cn')starts.lowVol??=r.date;starts[m]??=r.date;starts.total??=r.date;}}
 for(const key of series){const date=starts[key];if(date&&date>=options.from&&date<=options.to&&!byDate.has(date)){const p=profitHistory(records,{from:date,to:date,unit:'day'})[0];if(p)byDate.set(date,{...p,filled:{}});}}
 const points=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
 for(const key of Object.keys(seriesNames)){
  const known=points.map((p,i)=>Number.isFinite(p[key])?i:-1).filter(i=>i>=0);if(!known.length)continue;
  let right=0;for(let i=0;i<points.length;i++){const p=points[i];if(Number.isFinite(p[key])||p.states?.[key]==='not-started'||(starts[key]&&p.date<starts[key]))continue;
   while(right<known.length&&known[right]<i)right++;
   const left=right?points[known[right-1]]:null,next=right<known.length?points[known[right]]:null;
   if(!left&&!next)continue;const ratio=left&&next?(Date.parse(p.date)-Date.parse(left.date))/(Date.parse(next.date)-Date.parse(left.date)):0;
   p[key]=round(left&&next?left[key]+(next[key]-left[key])*ratio:(left||next)[key]);p.filled[key]=true;
  }
 }
 return visibleProfitPoints(points,series);
}

// Keep bond snapshots separate from the aggregate equity account.
export function buildPlatformValuations(rows){
 if(!rows.length)throw Error('请至少填写一项估值。');
 if(rows.some(r=>!['cn','us','bond'].includes(r.market)))throw Error('资产类别无效。');
 const stocks=rows.filter(r=>r.market!=='bond'),bonds=rows.filter(r=>r.market==='bond'),result=[];
 if(stocks.length){
  const number=v=>String(v??'').trim()===''?NaN:round(Number(v));
  const products=stocks.some(r=>r.product)?stocks.map(({market,platform,product,value,principal})=>({
   market,platform,product,value:number(value),...(principal!==undefined?{principal:number(principal)}:{})
  })):null;
  const breakdown=buildBreakdown(products?groupProducts(products):stocks);result.push({kind:'投资余额',category:'股票平台拆分',description:'各平台A股与美股持仓市值合计',amount:round(breakdown.reduce((n,p)=>n+p.value,0)),investment:{asset:'fund',action:'valuation',platform:'各平台拆分',breakdown,...(products?{products}:{})}});}
 if(bonds.length>1)throw Error('国债目前按一个持仓账户汇总，请将国债市值合并为一行。');
 if(bonds.length){const b=bonds[0],platform=String(b.platform||'').trim(),value=Number(b.value);if(!platform||platform.length>80||/[|｜+＋]/.test(platform)||String(b.value??'').trim()===''||!Number.isFinite(value)||value<0||value>1e12)throw Error('请填写国债平台及有效的非负持仓市值，无持仓填0。');result.push({kind:'国债余额',category:platform,description:'国债持仓估值',amount:round(value),investment:{asset:'bond',action:'valuation',platform}});}
 return result;
}
