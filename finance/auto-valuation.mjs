const markets = {lowVol:'cn',sp500:'us',nasdaq100:'us',bond:'bond'};
const platforms = new Set(['博时','支付宝']);
const key = (platform, product) => platform+'|'+product;
const cents = value => Math.round(value*100);
const money = (value, delta) => (cents(value)+delta)/100;
const isAmount = value => Number.isFinite(value)&&value>=0&&value<=1e12;
const isDate = value => typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
 Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const movement = (map,k,v) => map.set(k,(map.get(k)||0)+v);
function move(r,delta) {
 if(!delta)return r;
 const profit=Number.isFinite(r.profit)?money(r.profit,delta):r.profit;
 return {...r,value:money(r.value,delta),profit,roi:Number.isFinite(profit)&&r.buys?profit/r.buys:null};
}
export function readAutoValuation(input) {
 if(input?.schema!==1||!isDate(input.asOf)||!isDate(input.holdingsAsOf)||input.holdingsAsOf>input.asOf||
    !Array.isArray(input.positions)||(!input.positions.length&&input.state!=='failed')||input.positions.length>100)return null;
 const seen=new Set();
 for(const x of input.positions) {
   if(!x||!platforms.has(x.platform)||!Object.hasOwn(markets,x.product)||
      (x.product==='bond'&&x.platform!=='支付宝')||typeof x.code!=='string'||
      !/^\d{6}$/.test(x.code)||seen.has(key(x.platform,x.code)))return null;
   seen.add(key(x.platform,x.code));
 }
 return input;
}
// Prefer a newer validated snapshot, including revisions of the same ledger day.
export function newestAutoValuation(current,incoming) {
 const a=readAutoValuation(current),b=readAutoValuation(incoming);
 if(!b)return a;
 if(!a||b.asOf>a.asOf)return b;
 if(b.asOf<a.asOf)return a;
 const at=Date.parse(a.generatedAt),bt=Date.parse(b.generatedAt);
 return Number.isFinite(at)&&(!Number.isFinite(bt)||bt<at)?a:b;
}
// The private journal indexes each run by ledger day, not by fund disclosure date.
const journals=new WeakMap();
export function autoReportAsOf(input,date) {
 const latest=readAutoValuation(input);
 if(!latest||!isDate(date))return null;
 if(latest.asOf<=date)return latest;
 let days=journals.get(latest);
 if(!days){
  const history=latest.history||{};
  days=Object.keys(history).filter(d=>isDate(d)&&d<latest.asOf).sort().reverse().flatMap(asOf=>{
   const v=history[asOf];
   if(!Array.isArray(v)||!Array.isArray(v[3])||v[3].length>100)return [];
   const positions=v[3].flatMap(x=>Array.isArray(x)&&x.length===7?[{platform:x[0],product:x[1],code:x[2],principal:x[3],value:x[4],navDate:x[5],status:x[6]}]:[]);
   const report=readAutoValuation({schema:1,asOf,holdingsAsOf:v[0],state:v[1],generatedAt:v[2],positions});
   return report?[report]:[];
  });journals.set(latest,days);
 }
 return days.find(x=>x.asOf<=date)||null;
}
export function readRowValuations(meta) {
 return Object.entries(meta||{}).flatMap(([id,x])=>/^nav-row:[0-9a-f-]{36}$/i.test(id)&&x?.schema===1&&
  Object.hasOwn(markets,x.product)&&typeof x.platform==='string'&&x.platform.length>0&&x.platform.length<=80&&!/[|｜+＋]/.test(x.platform)&&
  isAmount(x.value)&&isDate(x.asOf)&&typeof x.updatedAt==='string'&&Number.isFinite(Date.parse(x.updatedAt))?[{...x,id}]:[])
  .sort((a,b)=>b.asOf.localeCompare(a.asOf)||Date.parse(b.updatedAt)-Date.parse(a.updatedAt)||b.id.localeCompare(a.id));
}
// A view projection, never a synthetic valuation transaction or a mutation of account data.
export function applyAutoValuation(base,balances,input,{date,today,changed=()=>false,manualRows=[]}) {
 const none={portfolio:base,balances,applied:[],reconciliation:[],rowManualApplied:[]}, report=readAutoValuation(input);
 if(date>today)return none;
 const by=new Map();
 for(const row of (report&&report.asOf<=date?report.positions:[])){const k=key(row.platform,row.product);if(!by.has(k))by.set(k,[]);by.get(k).push(row);}
 if(base.unallocated||!base.productStart)return {...none,reconciliation:[...by.values()].map(rs=>({platform:rs[0].platform,product:rs[0].product,asOf:report.asOf,reason:base.unallocated?'尚有未拆分持仓，需核对':'尚无可核对的平台拆分估值'}))};
 const productDelta=new Map(),posDelta=new Map(),marketDelta=new Map(),applied=[],reconciliation=[];
 const rowManualApplied=[];
 const acct=(a,bond)=>a.currency==='CNY'&&(bond?a.account==='国债余额':['理财余额','投资余额'].includes(a.account));
 for(const [k,rs] of by) {
   const {platform,product}=rs[0],market=markets[product],bond=market==='bond',pk=key(market,platform);
   const pos=base.positions.find(x=>x.key===pk), target=bond?pos:base.productPositions.find(x=>x.platform===platform&&x.product===product);
   const card=base.cards.find(x=>x.asset===market), group=base.groups.find(x=>x.asset===(bond?'bond':'fund'));
   const accounts=balances.filter(x=>acct(x,bond)), account=accounts[0];
   let reason='';
   if(target?.lastValuation>=report.asOf)continue;
   if(!target||!pos||!card||!group||accounts.length!==1||![target.value,pos.value,card.value,group.value,account.amount].every(isAmount))reason='缺少可核对的持仓或账户';
   else if(cents(account.amount)!==cents(group.value))reason='账户总额与持仓不一致';
   else if(!isDate(target.lastValuation))reason='缺少历史估值日';
   else if(changed(platform,market,product,report.holdingsAsOf))reason='近期交易后需核对份额';
   else if(!isAmount(target.cost)||target.cost!==target.buys||target.sells!==0)reason='本金或卖出记录需核对';
   else if(rs.some(x=>!['ok','stale','failed','manual'].includes(x.status)||!isAmount(x.value)||!isAmount(x.principal)||!isDate(x.navDate)||x.navDate>report.asOf))reason='日报数值或日期无效';
   else if(rs.reduce((n,x)=>n+cents(x.principal),0)!==cents(target.cost))reason='日报本金与账本不一致';
   if(reason){reconciliation.push({platform,product,asOf:report.asOf,reason});continue;}
   const d=rs.reduce((n,x)=>n+cents(x.value),0)-cents(target.value);
   movement(posDelta,pk,d);movement(marketDelta,market,d);
   if(!bond)movement(productDelta,k,d);
   applied.push({platform,product,asOf:report.asOf,value:money(target.value,d),navDates:[...new Set(rs.map(x=>x.navDate))].sort(),failedCodes:rs.filter(x=>x.status==='failed').map(x=>x.code),manualCodes:rs.filter(x=>x.status==='manual').map(x=>x.code)});
 }
 const keys=new Set();
 for(const x of manualRows){
   const k=key(x.platform,x.product),market=markets[x.product],bond=market==='bond',pk=key(market,x.platform);
   if(x.asOf>date||keys.has(k))continue;
   keys.add(k);
   const a=applied.find(y=>key(y.platform,y.product)===k);
   const pos=base.positions.find(y=>y.key===pk),target=bond?pos:base.productPositions.find(y=>key(y.platform,y.product)===k);
   const card=base.cards.find(y=>y.asset===market),group=base.groups.find(y=>y.asset===(bond?'bond':'fund'));
   const accounts=balances.filter(y=>acct(y,bond));
   if(!target||!pos||!card||!group||accounts.length!==1||![target.value,pos.value,card.value,group.value,accounts[0].amount].every(isAmount)||
      cents(group.value)!==cents(accounts[0].amount)||(target.lastValuation&&target.lastValuation>x.asOf)||(a&&a.asOf>x.asOf&&!a.failedCodes.length))continue;
   const d=cents(x.value)-cents(target.value)-(a?cents(a.value)-cents(target.value):0);
   movement(posDelta,pk,d);movement(marketDelta,market,d);
   if(!bond)movement(productDelta,k,d);
   rowManualApplied.push(x);
 }
 if(!applied.length&&!rowManualApplied.length)return {...none,reconciliation};
 const stocks=(marketDelta.get('cn')||0)+(marketDelta.get('us')||0),bonds=marketDelta.get('bond')||0;
 const portfolio={...base,
   positions:base.positions.map(x=>move(x,posDelta.get(x.key))),
   productPositions:base.productPositions.map(x=>move(x,productDelta.get(key(x.platform,x.product)))),
   cards:base.cards.map(x=>move(x,marketDelta.get(x.asset))),
   groups:base.groups.map(x=>move(x,x.asset==='fund'?stocks:x.asset==='bond'?bonds:0)),
   overall:move(base.overall,stocks+bonds),productProfits:{...base.productProfits}};
 for(const p of ['lowVol','sp500','nasdaq100']) if(Number.isFinite(base.productProfits[p]))portfolio.productProfits[p]=money(base.productProfits[p],
  base.productPositions.filter(x=>x.product===p).reduce((n,x)=>n+(productDelta.get(key(x.platform,x.product))||0),0));
 return {portfolio,balances:balances.map(x=>{const d=acct(x,false)?stocks:acct(x,true)?bonds:0;return d?{...x,amount:money(x.amount,d)}:x;}),applied,reconciliation,rowManualApplied};
}

export function valuationStatus(input,{today,readError=false}={}) {
 const report=readAutoValuation(input);
 if(!report||report.asOf!==today) return {state:'pending',title:'今日尚未更新',
  detail:readError?'暂未能核实 GitHub 状态；原估值不变。':report?`上次记录：${report.asOf}。`:'尚未收到今日结果；原估值不变。',failed:[]};
 const failed=report.positions.filter(r=>r.status==='failed').map(r=>({platform:r.platform,code:r.code,navDate:r.navDate}));
 const terminal=report.state==='failed'||failed.length>0;
 const time=typeof report.generatedAt==='string'&&Number.isFinite(Date.parse(report.generatedAt))
  ?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(report.generatedAt)):'';
 const detail=[time&&`北京时间 ${time}`,terminal?(typeof report.error==='string'?report.error.slice(0,160):'失败项保留上次核实值；其他项目已独立处理。'):
  report.positions.some(r=>r.status==='stale')?'已完成检查；未披露新净值的基金保留原日期。':'已完成今日净值核对。'].filter(Boolean).join(' · ');
 return {state:terminal?'failed':'ok',title:terminal?'更新失败':'更新成功',detail,failed};
}
export function paintValuationStatus(element,status) {
 if(!element)return;
 const doc=element.ownerDocument;
 const badge=doc.createElement('strong'),detail=doc.createElement('span');
 badge.className='auto-nav-badge';badge.textContent=status.title;
 detail.className='auto-nav-detail';detail.textContent=status.detail;
 element.className='auto-nav-status auto-nav-'+status.state;
 element.replaceChildren(badge,detail);
 if(status.failed.length){
  const list=doc.createElement('ul');list.className='auto-nav-failures';
  for(const row of status.failed){
   const item=doc.createElement('li');
   item.textContent=`${row.platform} ${row.code} · ${row.navDate?'沿用 '+row.navDate:'暂无可用旧值'}`;list.append(item);
  }
  element.append(list);
 }
}

// Display only. Never turn these observations into transactions, even temporarily.
export function valuationDays(feed,manual,start,end,today){
 const days=new Map();
 function add(date,row){
  if(!isDate(date)||date>today||date.slice(0,7)<start||date.slice(0,7)>end)return;
  if(!days.has(date))days.set(date,new Map());
  const items=days.get(date),id=key(row.platform,row.product);
  if(!items.has(id))items.set(id,{platform:row.platform,product:row.product});
 }
 if(feed)for(const date of new Set([feed.asOf,...Object.keys(feed.history||{})])){
  if(date.slice(0,7)<start||date.slice(0,7)>end)continue;
  const report=autoReportAsOf(feed,date);
  if(report?.asOf===date)for(const row of report.positions)add(date,row);
 }
 for(const row of manual)add(row.asOf,row);
 return Array.from(days,([date,items])=>({date,items:[...items.values()]}));
}

// Reuse the same reconciled values as the investment chart. The final manual
// correction for a platform/product supersedes its automatic value for that day.
export function valuationLines(day,estimate){
 const values=new Map();
 for(const group of [estimate.applied,estimate.manualApplied,estimate.rowManualApplied]){
  for(const row of group||[]){
   if(row.asOf!==day.date)continue;
   const manual=group!==estimate.applied||row.manualCodes?.length>0;
   const note=row.failedCodes?.length?'抓取失败，沿用旧值':row.navDates?.length?'净值日 '+row.navDates.join('、'):'';
   values.set(key(row.platform,row.product),{value:row.value,source:manual?'手动估值':'自动估值',note});
  }
 }
 return day.items.map(row=>{
  const id=key(row.platform,row.product);
  const pending=estimate.reconciliation?.find(x=>x.asOf===day.date&&key(x.platform,x.product)===id);
  return {...row,...(values.get(id)||{source:'待核对',value:null,note:pending?.reason||'未采纳该日估值'})};
 });
}
