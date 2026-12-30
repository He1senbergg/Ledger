import test from 'node:test';
import assert from 'node:assert/strict';
import {valuationDays,valuationLines,valuationStatus,readRowValuations,applyAutoValuation} from '../finance/auto-valuation.mjs';
import {accountBalances,totals,csv} from '../finance/core.mjs';
import {portfolio,buildPlatformValuations} from '../finance/investment-engine.mjs';
import {valuationRows} from '../finance/products.mjs';

const date='2026-12-30',month='2026-12';
const item={platform:'支付宝',product:'sp500'};
const nav={schema:1,asOf:date,holdingsAsOf:'2026-12-10',state:'ok',positions:[
 {...item,code:'123456',principal:100,value:120,navDate:date,status:'ok'},
 {...item,code:'123457',principal:100,value:110,navDate:date,status:'ok'},
],history:{'2026-12-18':['2026-12-10','ok','2026-12-18T13:00:00Z',[
 ['支付宝','sp500','123456',100,105,'2026-12-17','ok']
]]}};
const row=(value,hour)=>({...item,schema:1,value,asOf:date,updatedAt:date+'T'+hour+':00:00Z'});
const manual=readRowValuations({['nav-row:'+'a'.repeat(36)]:row(220,13),['nav-row:'+'b'.repeat(36)]:row(245,14)});

test('one observation per reporting day and holding, including manual-only and historical days',()=>{
 const days=valuationDays(nav,manual,month,month,date);
 assert.deepEqual(days.map(d=>d.date).sort(),['2026-12-18',date]);
 assert.ok(days.every(d=>d.items.length===1));
 assert.equal(valuationDays(null,manual,month,month,date).length,1);
 assert.equal(valuationDays(nav,manual,month,month,'2026-12-17').length,0);
 assert.equal(valuationDays(nav,manual,'2026-11','2026-11',date).length,0);
 assert.equal(valuationStatus(nav,{today:date,localMode:true}).state,'ok');
});

test('manual price wins once over a multi-fund group without changing the ledger or cash flow',()=>{
 const trade=(id,market,amount)=>({id,version:id,date:'2026-12-01',currency:'CNY',kind:'投资支出',category:'',description:'',account:'现金',amount,updatedAt:id,investment:{market,platform:'支付宝',asset:'fund',action:'buy'}});
 const opening=valuationRows([]).map(r=>{
  const principal=r.platform==='支付宝'?(r.product==='sp500'?200:100):0;
  return {...r,value:principal,...(r.market==='us'?{principal}:{})};
 });
 const records=[trade('1','cn',100),trade('2','us',300),{...trade('3','cn',0),date:'2026-12-03',...buildPlatformValuations(opening)[0],account:'-'}];
 const ledger={records,snapshots:[{month,position:'opening',balances:[{account:'现金',amount:5000,currency:'CNY'}]}]};
 const base=portfolio(records,date),balances=accountBalances(ledger,records,month,date);
 const before=structuredClone({ledger,balances,base,nav,manual}),flow=totals(records),exported=csv(records);
 const day=valuationDays(nav,manual,month,month,date).find(d=>d.date===date);
 for(const rows of [[],manual,manual]){
  const projection=applyAutoValuation(base,balances,nav,{date,today:date,manualRows:rows});
  const lines=valuationLines(day,projection);
  assert.equal(lines.length,1);
  assert.equal(lines[0].source,rows.length?'手动估值':'自动估值');
  assert.equal(lines[0].value,rows.length?245:230);
  assert.equal(projection.portfolio.overall.value,base.overall.value+lines[0].value-200);
 }
 assert.deepEqual({ledger,balances,base,nav,manual},before);
 assert.deepEqual(totals(records),flow);
 assert.equal(csv(records),exported);
});
test('unreconciled or earlier values cannot appear as a fresh amount',()=>{
 const day={date,items:[item]};
 const [line]=valuationLines(day,{applied:[{...item,value:10,asOf:'2026-12-29'}],reconciliation:[{...item,asOf:date,reason:'本金待核对'}]});
 assert.equal(line.value,null);
 assert.equal(line.note,'本金待核对');
});
