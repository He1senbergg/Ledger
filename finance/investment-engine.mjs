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
 const products=new Map(),chartPending=new Map(),chartClosed=new Map();
 const clearCoverage=predicate=>{for(const map of [chartPending,chartClosed])for(const [key,row]of map)if(predicate(row))map.delete(key);};
 function chartEvent(r,market,position,action){
  const {platform}=position;
  const i=r.investment||{},stock=market==='cn'||market==='us';
  if(action==='valuation'){
   if(!stock){clearCoverage(p=>p.market===market);return;}
   if(i.positionValue!=null){
    const product=i.product||(market==='cn'?'lowVol':null);
    clearCoverage(p=>p.market===market&&p.platform===platform&&(!product||p.product===product));
   }else if(Array.isArray(i.breakdownPartial)&&!Array.isArray(i.breakdown)){
    // A combined value covers the total, but listed breakdown rows do not revalue other platforms.
    for(const p of chartPending.values())if(p.market==='cn'||p.market==='us')p.combinedCovered=true;
    for(const [key,p]of chartClosed)if(p.market==='cn'||p.market==='us')chartClosed.delete(key);
    clearCoverage(p=>i.breakdownPartial.some(row=>row.market===p.market&&row.platform===p.platform&&!p.product));
   }else{
    // Legacy combined NAV covers the whole equity balance even when the engine cannot split it.
    clearCoverage(p=>p.market==='cn'||p.market==='us');
   }
   return;
  }
  if(action==='buy'||action==='sell'){
   const product=i.product||(market==='cn'?'lowVol':null);
   const key=JSON.stringify([market,platform,product]);
   const scope={market,platform,product,date:r.date,id:r.id};
   if(action==='sell'&&i.closed===true){
    // An explicitly closed single position has no residual market value. This correction is chart-only.
    const scopeValue=!stock?position.value:product&&productStart?products.get(productKey(scope))?.value:!i.product?position.value:null;
    // Without a reliable allocation, leave a gap rather than assuming a whole platform was sold.
    if(Number.isFinite(scopeValue)&&scopeValue>=0){
     chartPending.delete(key);chartClosed.set(key,{...scope,value:scopeValue});return;
    }
   }
   chartClosed.delete(key);chartPending.set(key,scope);
  }
 }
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
  }else if(action==='sell'){
   p.sells=round(p.sells-amount);
   const costSold=i.costSold??(i.closed?p.cost:null);
   p.cost=p.cost===null||costSold==null?null:round(Math.max(0,p.cost-costSold));
  }else if(action==='dividend')p.distributed=round(p.distributed-amount);
 }
 function apply(r){latest=r.date;const market=marketOf(r),group=['bond','gold'].includes(market)?market:'fund',g=groups[group],c=classes[market],key=positionKey(market,platformOf(r));let p=positions.get(key);if(!p){p={...fresh(),market,platform:platformOf(r),key,placeholder:valuation(r)&&group==='fund'};positions.set(key,p);}const i=r.investment||{};
  if(valuation(r)){
   chartEvent(r,market,p,'valuation');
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
  const action=i.action||(r.amount>=0?'buy':'sell');
  chartEvent(r,market,p,action);
  const productPos=i.product?products.get(productKey(i)):null;
  const soldCost=i.costSold??(i.closed?(i.product?productPos?.cost:i.market?p.cost:g.cost):null);
  for(const target of [g,c,p]){
   target.first??=r.date;
   if(action==='dividend'){target.distributed=round(target.distributed-r.amount);continue;}
   if(action==='buy'){target.buys=round(target.buys+r.amount);if(target.cost!==null)target.cost=round(target.cost+r.amount);}
   else if(action==='sell'){target.sells=round(target.sells-r.amount);if(target.cost!==null&&soldCost!=null)target.cost=round(Math.max(0,target.cost-soldCost));else target.cost=null;}
  }
  applyProducts(i,r.date,market,p.platform,r.amount,action);
 }
 function snapshot(date){const decorate=(v,asset)=>({...v,asset,name:marketNames[asset]||'历史投资合计',profit:v.value===null?null:round(v.value+v.sells+v.distributed-v.buys),roi:v.value===null||!v.buys?null:round(v.value+v.sells+v.distributed-v.buys)/v.buys});const cards=Object.entries(classes).map(([m,c])=>decorate(c,m)),groupRows=Object.entries(groups).map(([m,g])=>decorate(g,m)),sum=k=>round(groupRows.reduce((n,g)=>n+g[k],0)),buys=sum('buys'),profit=sum('profit');const productPositions=[...products.values()].map(p=>({...decorate(p,p.product),key:productKey(p),name:productNames[p.product]}));
  const productProfits={lowVol:cards.find(c=>c.asset==='cn').profit,sp500:null,nasdaq100:null};
  if(productStart)for(const product of Object.keys(productNames)){
   const rows=productPositions.filter(p=>p.product===product);
   productProfits[product]=rows.length && rows.every(p=>p.profit!==null)?round(rows.reduce((n,p)=>n+p.profit,0)):null;
  }
  return {date,latest,splitDate,cards,productStart,productPositions,productProfits,positions:[...positions.values()].filter(p=>!p.placeholder&&(p.buys||p.value||p.value===null||p.lastValuation)).map(p=>{if(p.market==='mixed'){const children=[...positions.values()].filter(c=>['cn','us'].includes(c.market)&&c.platform===p.platform);p={...p,buys:round(children.reduce((n,c)=>n+c.buys,0)),sells:round(children.reduce((n,c)=>n+c.sells,0)),distributed:round(children.reduce((n,c)=>n+c.distributed,0))};}return {...decorate(p,p.market),market:p.market,platform:p.platform,key:p.key};}),groups:groupRows,overall:{buys,profit,roi:buys?profit/buys:null,value:sum('value'),sells:sum('sells'),distributed:sum('distributed')},unallocated:classes.cn.value===null||classes.us.value===null?groups.fund.value:0};}
 return {apply,snapshot,pending:()=>[...chartPending.values()],closed:()=>[...chartClosed.values()]};
}
export function portfolio(records,until='9999-12-31'){const e=engine();for(const r of sorted(records))if(r.date<=until)e.apply(r);return e.snapshot(until);}

// Exact-date, source-checked evidence is display-only. No stored NAV or balance is changed.
export function historyChartEvidence(records, entries) {
 const byId=new Map(records.filter(r=>!r.deleted&&r.currency==='CNY'&&investmentRecord(r)).map(r=>[r.id,r]));
 const byDate=new Map(),duplicates=new Set();
 for(const item of Array.isArray(entries)?entries:[]){
  const date=item?.date;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(item.sources)||!item.sources.length)continue;
  const rows=item.sources.map(ref=>{
   const row=byId.get(ref?.id);
   return row&&row.date===ref?.date&&row.date<=date&&row.version===ref?.version?row:null;
  });
  if(rows.some(r=>!r)||new Set(rows).size!==rows.length)continue;
  const equity=r=>['us','cn'].includes(marketOf(r));
  const marks=rows.filter(r=>valuation(r)&&equity(r));
  if(marks.length!==1)continue;
  const mark=marks[0], ordered=sorted(records);
  if(ordered.filter(r=>r.date<=date&&valuation(r)&&equity(r)).at(-1)?.id!==mark.id)continue;
  if(item.kind==='carry-delta'){
   if(!['us','cn'].includes(item.market)||!Number.isFinite(item.delta)||item.delta<=0||!Array.isArray(item.scopes)||!item.scopes.length)continue;
   const buys=rows.filter(r=>flow(r)&&marketOf(r)===item.market&&r.date>mark.date&&r.amount>0&&(!r.investment?.action||r.investment.action==='buy'));
   const belongs=(r,q)=>q?.market===item.market&&platformOf(r)===q.platform&&(r.investment?.product||(item.market==='cn'?'lowVol':null))===(q.product||null);
   if(buys.length!==rows.length-1||!buys.some(r=>r.date===date)||round(buys.reduce((n,r)=>n+r.amount,0))!==round(item.delta)||item.scopes.some(q=>!buys.some(r=>belongs(r,q)))||buys.some(r=>!item.scopes.some(q=>belongs(r,q))))continue;
   if(records.some(r=>!r.deleted&&r.currency==='CNY'&&flow(r)&&marketOf(r)===item.market&&r.date>mark.date&&r.date<=date&&!buys.includes(r)))continue;
   if(mark.date===date)continue;
   if(byDate.has(date))duplicates.add(date);
   byDate.set(date,{kind:item.kind,market:item.market,delta:round(item.delta),mark,buyIds:new Set(buys.map(r=>r.id))});
  }else if(item.kind==='confirmed-coverage'){
   const breakdown=mark.investment?.breakdown,products=mark.investment?.products;
   if(mark.date!==date||!Array.isArray(breakdown)||!Array.isArray(products))continue;
   const later=new Set(ordered.slice(ordered.indexOf(mark)+1));
   const buys=rows.filter(r=>{
    if(!flow(r)||!equity(r)||r.date!==date||r.amount<=0||(r.investment?.action&&r.investment.action!=='buy')||!later.has(r))return false;
    const market=marketOf(r),platform=platformOf(r),product=r.investment?.product||(market==='cn'?'lowVol':null);
    return !!product&&breakdown.some(p=>p.market===market&&p.platform===platform&&Number.isFinite(p.value))
     &&products.some(p=>p.market===market&&p.platform===platform&&p.product===product&&Number.isFinite(p.value));
   });
   if(!buys.length||buys.length!==rows.length-1)continue;
   if(byDate.has(date))duplicates.add(date);
   byDate.set(date,{kind:item.kind,buyIds:new Set(buys.map(r=>r.id))});
  }else if(item.kind==='aggregate-split'){
   if(mark.date!==date||Array.isArray(mark.investment?.breakdown)||![item.cnValue,item.usValue].every(v=>Number.isFinite(v)&&v>=0)||round(item.cnValue+item.usValue)!==round(mark.amount))continue;
   if(byDate.has(date))duplicates.add(date);
   byDate.set(date,{kind:item.kind,cnValue:item.cnValue,usValue:item.usValue,mark});
  }
 }
 for(const date of duplicates)byDate.delete(date);
 return byDate;
}
function applyChartEvidence(point, state, raw, unresolved, evidence) {
 if(!evidence||evidence.kind==='confirmed-coverage')return;
 const fund=raw.groups.find(g=>g.asset==='fund');
 if(fund?.lastValuation!==evidence.mark.date||fund.value!==evidence.mark.amount)return;
 const rawClass=market=>raw.cards.find(c=>c.asset===market);
 const set=(key,value,label)=>{if(!Number.isFinite(value))return;point[key]=round(value);point.states[key]='known';(point.evidenceLabels??={})[key]=label;};
 if(evidence.kind==='carry-delta'){
  const {market,delta,buyIds}=evidence;
  const same=unresolved.filter(t=>t.market===market);
  if(!same.length||same.some(t=>!buyIds.has(t.id))||rawClass(market).lastValuation===point.date)return;
  // Without the carried class value it is unsafe to infer the other side from cost alone.
  const c=state.cards.find(c=>c.asset===market);
  if(!Number.isFinite(c?.profit))return;
  set(market,c.profit+delta,'estimated');
  if(market==='cn'&&!state.productStart)set('lowVol',c.profit+delta,'estimated');
  if(unresolved.every(t=>t.combinedCovered||buyIds.has(t.id)))set('total',state.overall.profit+delta,'estimated');
  if(market==='cn'&&Number.isFinite(point.us)&&rawClass('us').lastValuation<point.date)(point.evidenceLabels??={}).us='carried';
 }else if(rawClass('cn').value===null&&rawClass('us').value===null&&
     !unresolved.some(t=>(t.market==='us'||t.market==='cn')&&!t.combinedCovered)){
  for(const [market,value]of [['cn',evidence.cnValue],['us',evidence.usValue]]){
   if(point.states[market]!=='unknown'&&point.states[market]!=='awaiting-valuation')continue;
   const c=rawClass(market);
   set(market,value+c.sells+c.distributed-c.buys,'reconstructed');
   if(market==='cn'&&!state.productStart)set('lowVol',value+c.sells+c.distributed-c.buys,'reconstructed');
  }
 }
}

function chartSamples(point,state,keys,observed){
 const row=key=>state.cards.find(c=>c.asset===key);
 const combine=positions=>{
  if(!positions.length)return null;
  const sum=k=>positions.every(p=>Number.isFinite(p[k]))?round(positions.reduce((n,p)=>n+p[k],0)):null;
  return {value:sum('value'),buys:sum('buys'),sells:sum('sells'),distributed:sum('distributed'),
   lastValuation:positions.map(p=>p.lastValuation).filter(Boolean).sort().at(-1)};
 };
 const base=key=>key==='total'?state.overall:key==='lowVol'&&!state.productStart?row('cn'):
  ['sp500','nasdaq100','lowVol'].includes(key)?combine(state.productPositions.filter(p=>p.product===key)):row(key);
 const parts=key=>key==='total'?(state.cards.some(c=>c.value===null)
  ?state.groups.map(c=>[c.asset==='fund'?'A股＋美股（合计）':c.name,c]):state.cards.map(c=>[c.name,c])):[];
 return Object.fromEntries(keys.filter(k=>Number.isFinite(point[k])).map(k=>{
  const b=base(k), amount=point[k], buys=b?.buys??null;
  const expected=b&&[b.value,b.buys,b.sells,b.distributed].every(Number.isFinite)?round(b.value+b.sells+b.distributed-b.buys):null;
  const breakdown=parts(k).filter(([,p])=>Number.isFinite(p.profit)&&(p.buys||p.sells||p.value||p.distributed))
   .map(([name,p])=>({name,profit:p.profit,date:p.lastValuation}));
  return [k,{amount,rate:buys>0?amount/buys*100:null,date:point.date,observed:observed.has(k),
   label:point.evidenceLabels?.[k]||(expected!==null&&expected!==amount?'adjusted':null),buys,
   value:b?.value??null,sells:b?.sells??null,distributed:b?.distributed??null,
   adjustment:expected===null?null:round(amount-expected),
   navDate:b?.lastValuation??null,productStart:state.productStart,
   breakdown:breakdown.length&&round(breakdown.reduce((n,p)=>n+p.profit,0))===amount?breakdown:[]}];
 }));
}

const historyCache=new WeakMap();
export function profitHistory(records,{from,to,unit='month',project,observationsOnly=false}){let cache=project?null:historyCache.get(records);if(!cache){cache=new Map();if(!project)historyCache.set(records,cache);}const key=[from,to,unit,observationsOnly].join('|');if(cache.has(key))return cache.get(key);const rs=sorted(records).filter(r=>r.date<=to);if(!rs.length)return [];const e=engine(),points=[];let i=0;const first=rs[0].date,cursor=new Date((from>first?from:first)+'T00:00:00Z');
  const keys=Object.keys(seriesNames),slice=unit==='year'?4:7,observations=new Map(),projectionDates=new Set(project?.observationDates||[]);
 while(cursor.toISOString().slice(0,10)<=to){
  const date=cursor.toISOString().slice(0,10),flows=[];
  let hasRecord=false;
  while(i<rs.length&&rs[i].date<=date){
   const row=rs[i++];e.apply(row);
   if(row.date===date){hasRecord=true;if(flow(row))flows.push(row);}
  }
  const next=new Date(cursor);next.setUTCDate(next.getUTCDate()+1);
  const boundary=date===to||date.slice(0,slice)!==next.toISOString().slice(0,slice);
  if((unit==='day'&&!observationsOnly)||boundary||hasRecord||projectionDates.has(date)){
   const raw=e.snapshot(date),s=project?project(raw,date):raw,active=c=>!!(c.buys||c.sells||c.distributed||(c.value!==null&&c.value)),states=Object.fromEntries(s.cards.map(c=>[c.asset,c.value===null?'unknown':active(c)?'known':'not-started']));states.lowVol=states.cn;
  for(const key of ['sp500','nasdaq100'])states[key]=!s.productStart?'not-started':s.productProfits[key]===null?'unknown':'known';
  const point={...s.productProfits,lowVol:active(s.cards.find(c=>c.asset==='cn'))?s.productProfits.lowVol:null,date,key:unit==='day'?date:unit==='year'?date.slice(0,4):date.slice(0,7),total:active(s.overall)?s.overall.profit:null,states,...Object.fromEntries(s.cards.map(c=>[c.asset,active(c)?c.profit:null]))};
  const wait=key=>{states[key]='awaiting-valuation';point[key]=null;};
  const covered=trade=>s.chartCoverage?.some(q=>q.platform===trade.platform&&q.asOf>=trade.date&&q.asOf<=date&&q.product===(trade.product||trade.market));
  for(const trade of e.closed()){
   if(covered(trade))continue;
   for(const key of new Set([trade.market,'total',trade.product].filter(Boolean)))if(Number.isFinite(point[key]))point[key]=round(point[key]-trade.value);
  }
  const evidence=project?.chartEvidence?.get(date);
  const isConfirmed=trade=>evidence?.kind==='confirmed-coverage'&&evidence.buyIds.has(trade.id);
  const unresolved=e.pending().filter(trade=>!covered(trade)&&!isConfirmed(trade));
  for(const trade of unresolved){
   wait(trade.market);if(!trade.combinedCovered)wait('total');
   if(trade.market==='cn')wait('lowVol');
   if(trade.market==='us'&&s.productStart)for(const k of ['sp500','nasdaq100'])if(trade.product===k||!trade.product)wait(k);
  }
   applyChartEvidence(point,s,raw,unresolved,evidence);
   const observed=new Set();
    const mark=k=>{observed.add(k);observed.add('total');};
    for(const card of s.cards)if(card.lastValuation===date){
     mark(card.asset);
     if(card.asset==='cn')mark('lowVol');
    }
    if(s.groups.some(g=>g.lastValuation===date))observed.add('total');
    for(const pos of s.productPositions)if(pos.lastValuation===date)mark(pos.product);
    for(const row of s.chartCoverage||[])if(row.asOf===date){
     mark(row.product);
     if(row.product==='sp500'||row.product==='nasdaq100')mark('us');
     if(row.product==='lowVol')mark('cn');
    }
    for(const row of flows){
     const market=marketOf(row),product=row.investment?.product||(market==='cn'&&!s.productStart?'lowVol':null);
     const realized=row.investment?.action==='dividend'||e.closed().some(c=>c.date===date&&c.market===market&&c.platform===platformOf(row)&&c.product===(row.investment?.product||(market==='cn'?'lowVol':null)));
     if(realized){mark(market);if(product)mark(product);}
    }
    for(const k of Object.keys(point.evidenceLabels||{}))observed.add(k);
    point.observations=chartSamples(point,s,keys,observed);
    if(unit==='day'){if(!observationsOnly||Object.values(point.observations).some(o=>o.observed&&!o.label))points.push(point);}
    else{
    for(const k of observed)if(Number.isFinite(point[k])){
     const label=point.evidenceLabels?.[k];
     if(!label||!observations.has(k)||observations.get(k).label)observations.set(k,{date,value:point[k],label,sample:point.observations[k]});
    }
    if(boundary){
     point.observedDates={};point.evidenceLabels={};point.observations={};
     for(const k of keys){
      const sample=observations.get(k);
      if(sample){point[k]=sample.value;point.states[k]='known';point.observedDates[k]=sample.date;point.observations[k]=sample.sample;if(sample.label)point.evidenceLabels[k]=sample.label;}
      else if(Number.isFinite(point[k])){point[k]=null;point.states[k]='no-observation';}
     }
     points.push(point);observations.clear();
    }
   }
  }
  cursor.setUTCDate(cursor.getUTCDate()+1);
 }
 if(cache.size>12)cache.clear();cache.set(key,points);return points;
}
export function buildBreakdown(rows){const seen=new Set(),result=[];for(const row of rows){const platform=String(row.platform||'').trim(),market=row.market,value=Number(row.value);if(!['cn','us'].includes(market)||!platform||/[|｜+＋]/.test(platform)||row.value===''||!Number.isFinite(value)||value<0)throw Error('请为每个平台填写非负持仓市值（无持仓填0），平台名称不能合并填写。');const key=positionKey(market,platform);if(seen.has(key))throw Error('同一平台和资产类别重复，请合并为一行。');seen.add(key);result.push({market,platform,value:round(value)});}if(!result.length)throw Error('请至少填写一项估值。');return result;}

export function portfolioBefore(records,old,date){if(!old||old.date!==date)return portfolio(records.filter(r=>r.id!==old?.id),date);const rs=sorted(records),index=rs.findIndex(r=>r.id===old.id);return portfolio(index<0?rs:rs.slice(0,index),date);}

// Crop only the unused prefix. Keep real zeroes, later missing periods and explicit unknown gaps.
export function visibleProfitPoints(points,series){const first=points.findIndex(p=>series.some(key=>Number.isFinite(p[key])||['awaiting-valuation','unknown'].includes(p.states?.[key])));return first<0?[]:points.slice(first);}

// Chart-only values: preserve ledger/history nulls and never draw before an asset starts.
export function plotProfitHistory(records,options,series){
 const raw=profitHistory(records,options),byDate=new Map(raw.map(p=>[p.date,p]));
 const starts={};for(const r of sorted(records)){const m=marketOf(r);if(r.investment?.products?.some(p=>p.principal!==undefined)){starts.sp500??=r.date;starts.nasdaq100??=r.date;}
  if(flow(r)){if(m==='cn')starts.lowVol??=r.date;starts[m]??=r.date;starts.total??=r.date;}}
 for(const key of series){const date=starts[key];if(date&&date>=options.from&&date<=options.to&&!byDate.has(date)){const p=profitHistory(records,{from:date,to:date,unit:'day',project:options.project})[0];if(p)byDate.set(date,p);}}
 const points=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
 // Unknown coverage and missing splits stay gaps; numeric zero remains a genuine point.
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
