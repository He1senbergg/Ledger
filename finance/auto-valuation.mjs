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
// A view projection, never a synthetic valuation transaction or a mutation of account data.
export function applyAutoValuation(base,balances,input,{date,today,changed=()=>false}) {
 const none={portfolio:base,balances,applied:[]}, report=readAutoValuation(input);
 if(!report||date!==today||report.asOf>date||base.unallocated||!base.productStart)return none;
 const by=new Map();
 for(const row of report.positions){const k=key(row.platform,row.product);if(!by.has(k))by.set(k,[]);by.get(k).push(row);}
 const productDelta=new Map(),posDelta=new Map(),marketDelta=new Map(),applied=[];
 const acct=(a,bond)=>a.currency==='CNY'&&(bond?a.account==='国债余额':['理财余额','投资余额'].includes(a.account));
 for(const [k,rs] of by) {
   const {platform,product}=rs[0],market=markets[product],bond=market==='bond',pk=key(market,platform);
   const pos=base.positions.find(x=>x.key===pk), target=bond?pos:base.productPositions.find(x=>x.platform===platform&&x.product===product);
   const card=base.cards.find(x=>x.asset===market), group=base.groups.find(x=>x.asset===(bond?'bond':'fund'));
   const accounts=balances.filter(x=>acct(x,bond)), account=accounts[0];
   if(!target||!pos||!card||!group||accounts.length!==1||![target.value,pos.value,card.value,group.value,account.amount].every(isAmount)||
      cents(account.amount)!==cents(group.value)||!isDate(target.lastValuation)||report.asOf<=target.lastValuation||
      changed(platform,market,product,report.holdingsAsOf)||!isAmount(target.cost)||target.cost!==target.buys||target.sells!==0||
      rs.some(x=>!['ok','stale','failed','manual'].includes(x.status)||!isAmount(x.value)||!isAmount(x.principal)||!isDate(x.navDate)||x.navDate>report.asOf)||
      rs.reduce((n,x)=>n+cents(x.principal),0)!==cents(target.cost))continue;
   const d=rs.reduce((n,x)=>n+cents(x.value),0)-cents(target.value);
   movement(posDelta,pk,d);movement(marketDelta,market,d);
   if(!bond)movement(productDelta,k,d);
   applied.push({platform,product,asOf:report.asOf,navDates:[...new Set(rs.map(x=>x.navDate))].sort(),failedCodes:rs.filter(x=>x.status==='failed').map(x=>x.code),manualCodes:rs.filter(x=>x.status==='manual').map(x=>x.code)});
 }
 if(!applied.length)return none;
 const stocks=(marketDelta.get('cn')||0)+(marketDelta.get('us')||0),bonds=marketDelta.get('bond')||0;
 const portfolio={...base,
   positions:base.positions.map(x=>move(x,posDelta.get(x.key))),
   productPositions:base.productPositions.map(x=>move(x,productDelta.get(key(x.platform,x.product)))),
   cards:base.cards.map(x=>move(x,marketDelta.get(x.asset))),
   groups:base.groups.map(x=>move(x,x.asset==='fund'?stocks:x.asset==='bond'?bonds:0)),
   overall:move(base.overall,stocks+bonds),productProfits:{...base.productProfits}};
 for(const p of ['lowVol','sp500','nasdaq100']) if(Number.isFinite(base.productProfits[p]))portfolio.productProfits[p]=money(base.productProfits[p],
  base.productPositions.filter(x=>x.product===p).reduce((n,x)=>n+(productDelta.get(key(x.platform,x.product))||0),0));
 return {portfolio,balances:balances.map(x=>{const d=acct(x,false)?stocks:acct(x,true)?bonds:0;return d?{...x,amount:money(x.amount,d)}:x;}),applied};
}

export function valuationStatus(input,{today,readError=false,localMode=false}={}) {
 const report=readAutoValuation(input);
 if(localMode)return {state:'pending',title:'未更新',detail:'当前由本机服务读取账本，尚未取得 GitHub 更新状态。',failed:[]};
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
