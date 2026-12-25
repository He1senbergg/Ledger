import {readAutoValuation} from './auto-valuation.mjs';
export const NAV='账本软件/账本数据/自动估值.json', CONFIG='.github/workflows/auto-fund-holdings.json';
export const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const sort=o=>Array.isArray(o)?o.map(sort):obj(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,sort(o[k])])):o;
const eq=(a,b)=>JSON.stringify(sort(a))===JSON.stringify(sort(b));
const fields=(r,ks)=>obj(r)&&Object.keys(r).every(k=>ks.includes(k));
const finite=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e12;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const check=(condition,message)=>{if(!condition)throw Error(message);};
const success=(doc,today)=>doc?.asOf===today&&doc.state==='ok';
const decimals=x=>{const [a,b='']=x.split('.');return [BigInt(a+b),10n**BigInt(b.length)];};
function amountCents(shares, price) {
 const [a,b]=decimals(shares),[c,d]=decimals(price);
 return Number((2n*a*c*100n+b*d)/(2n*b*d));
}
export async function publishNAV(payload,{today,head,read,commit,hash}){
 const {expectedHead:h,expectedSha:s,candidateText:raw,evidenceId:id}=payload||{};
 check(payload?.schema===1&&sha(h)&&sha(s)&&typeof raw==='string'&&raw.length<=20_000_000&&/^[0-9a-f]{64}$/.test(id||''),'发布包格式不符');
 check(await hash(raw)===id,'发布包校验失败');
 const data=JSON.parse(raw),candidate=readAutoValuation(data);
 check(candidate&&fields(data,['schema','asOf','holdingsAsOf','generatedAt','state','positions','failures','history'])&&success(candidate,today())&&candidate.failures?.length===0&&Array.isArray(candidate.failures)&&Number.isFinite(Date.parse(candidate.generatedAt)),'只接受北京时间今天的完整成功结果');
 const current=await head(),live=await read(NAV,current);
 if(success(live.json,today()))return {state:'already'};
 check(current===h&&live.sha===s,'仓库已有变化，未发布');
 const old=readAutoValuation(live.json),config=(await read(CONFIG,h)).json;
 check(old&&old.asOf<=candidate.asOf,'初始版本或日期不符');
 check(config?.schema===1&&config.holdingsAsOf===candidate.holdingsAsOf&&Array.isArray(config.positions)&&config.positions.length===candidate.positions.length,'持仓配置不符');
 const rows=new Map();for(const x of config.positions){
  check(Array.isArray(x)&&x.length===5,'持仓配置不符');const [p,c,g,shares,principal]=x,k=p+'|'+c;
  check(!rows.has(k),'持仓配置重复');rows.set(k,{g,shares,principal});
 }
 for(const x of candidate.positions){
  const key=x.platform+'|'+x.code,b=rows.get(key);
  check(fields(x,['platform','code','product','shares','principal','source','navDate','unitNav','value','profit','change','status','reason'])&&b&&b.g===x.product&&b.shares===x.shares&&b.principal===x.principal&&finite(x.principal)&&x.principal>0&&finite(x.value)&&x.value>=0&&date(x.navDate)&&x.navDate<=candidate.asOf&&typeof x.unitNav==='string'&&/^\d{1,5}(?:\.\d{1,12})?$/.test(x.unitNav)&&Number(x.unitNav)>0&&typeof x.shares==='string'&&/^\d{1,12}(?:\.\d{1,6})?$/.test(x.shares)&&['ok','stale'].includes(x.status)&&x.source==='https://fund.eastmoney.com/'+x.code+'.html','基金明细不符或超出自动估值范围');
  check(finite(x.profit)&&(x.change===null||finite(x.change))&&Math.round(x.value*100)===amountCents(x.shares,x.unitNav)&&Math.round(x.profit*100)===Math.round(x.value*100)-Math.round(x.principal*100),'份额与估值计算不一致');
  rows.delete(key);
 }
 check(rows.size===0&&obj(old.history||{})&&obj(candidate.history),'历史估值格式不符');
 const history={...(old.history||{})};
 if(old.asOf<candidate.asOf&&!Object.hasOwn(history,old.asOf)){
  const positions=old.positions.map(x=>['platform','product','code','principal','value','navDate','status'].map(k=>x[k]??null));
  if(positions.length||old.state==='failed')history[old.asOf]=[old.holdingsAsOf,old.state,old.generatedAt,positions];
 }
 check(eq(history,candidate.history),'历史估值不一致，未发布');
 check(candidate.asOf===today(),'日期已变化，未发布');
 let commitId=null;try{commitId=await commit(h,raw);}catch{}
 let after;
 try{after=await read(NAV,await head());}catch{throw Error('写入回执未确认，回读失败；未重试，请核对云端。');}
 if(eq(after.json,candidate))return {state:commitId?'published':'verified',commit:commitId};
 if(success(after.json,today()))return {state:'already'};
 throw Error('未能确认发布，未再次写入；请核对云端。');
}
