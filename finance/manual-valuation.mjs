const bankPlatform='微众';
const c=n=>Math.round(n*100);
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e12;
const day=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const bank=x=>x.platform===bankPlatform&&['sp500','nasdaq100'].includes(x.product)&&x.code==='';
const fund=x=>['博时','支付宝'].includes(x.platform)&&['sp500','nasdaq100','lowVol','bond'].includes(x.product)&&typeof x.code==='string'&&/^\d{6}$/.test(x.code);
export function readManualNAV(meta){
 return Object.entries(meta||{}).flatMap(([id,x])=>/^nav-manual:[0-9a-f-]{36}$/i.test(id)&&x?.schema===1&&valid(x.value)&&day(x.asOf)&&typeof x.updatedAt==='string'&&Number.isFinite(Date.parse(x.updatedAt))&&((bank(x)&&day(x.baseDate)&&valid(x.baseValue))||(fund(x)&&x.reportAsOf===x.asOf))?[{...x,id}]:[])
  .sort((a,b)=>b.asOf.localeCompare(a.asOf)||Date.parse(b.updatedAt)-Date.parse(a.updatedAt)||b.id.localeCompare(a.id));
}
const m=(n,d)=>(c(n)+d)/100;
const move=(r,d)=>{if(!d)return r;const profit=Number.isFinite(r.profit)?m(r.profit,d):r.profit;return {...r,value:m(r.value,d),profit,roi:Number.isFinite(profit)&&r.buys?profit/r.buys:null};};
export function applyWeBankManual(b,bs,manual,{date,today}){
 const none={portfolio:b,balances:bs,manualApplied:[]};
 if(date!==today||!b.productStart||b.unallocated)return none;
 const us=b.cards.find(x=>x.asset==='us'),f=b.groups.find(x=>x.asset==='fund'),p=b.positions.find(x=>x.market==='us'&&x.platform===bankPlatform);
 const acct=bs.filter(x=>x.currency==='CNY'&&['理财余额','投资余额'].includes(x.account));
 if(![us?.value,f?.value,p?.value,acct[0]?.amount].every(valid)||acct.length!==1||c(f.value)!==c(acct[0].amount))return none;
 const t=b.productPositions.filter(x=>x.market==='us'&&x.platform===bankPlatform&&['sp500','nasdaq100'].includes(x.product));
 if(t.length!==2||new Set(t.map(x=>x.product)).size!==2||!t.every(x=>valid(x.value))||t.reduce((n,x)=>n+c(x.value),0)!==c(p.value))return none;
 const d={},applied=[];
 for(const x of t){
  const a=manual.find(y=>bank(y)&&y.product===x.product&&y.asOf<=date);
  if(!a||a.asOf<x.lastValuation||a.baseDate!==x.lastValuation||c(a.baseValue)!==c(x.value))continue;
  d[x.product]=c(a.value)-c(x.value);applied.push(a);
 }
 if(!applied.length)return none;
 const n=Object.values(d).reduce((v,x)=>v+x,0),profits={...b.productProfits};
 for(const [k,v] of Object.entries(d))if(Number.isFinite(profits[k]))profits[k]=m(profits[k],v);
 return {manualApplied:applied,portfolio:{...b,productPositions:b.productPositions.map(x=>t.includes(x)?move(x,d[x.product]):x),
   positions:b.positions.map(x=>x===p?move(x,n):x),cards:b.cards.map(x=>x===us?move(x,n):x),
   groups:b.groups.map(x=>x===f?move(x,n):x),overall:move(b.overall,n),productProfits:profits},
   balances:bs.map(x=>x===acct[0]&&n?{...x,amount:m(x.amount,n)}:x)};
}
export function applyFailedCodeManual(report,manual){
 const applied=[];
 if(!report?.positions?.length)return {report,applied};
 const positions=report.positions.map(x=>{
  if(x.status!=='failed')return x;
  const e=manual.find(a=>a.platform===x.platform&&a.code===x.code&&a.product===x.product&&a.reportAsOf===report.asOf);
  if(!e)return x; applied.push(e);return {...x,value:e.value,status:'manual',navDate:e.asOf};
 });
 return {report:applied.length?{...report,positions}:report,applied};
}
