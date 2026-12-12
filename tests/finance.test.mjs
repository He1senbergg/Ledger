import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolio,buildPlatformValuations,plotProfitHistory,seriesNames} from '../finance/investment-engine.mjs';
import {productRows,checkPrincipal} from '../finance/products.mjs';
import {validateLedger} from '../finance/core.mjs';
import {splitStockBalances} from '../finance/finance.mjs';
import {milestoneDates} from '../finance/finance-ui.mjs';

const date='2025-01-03';
function trade(id,market,amount,extra={},day='2025-01-01'){
 return {id,version:id,date:day,currency:'CNY',kind:'投资支出',category:'',description:'',account:'现金',
  amount,updatedAt:id,investment:{market,platform:'支付宝',asset:'fund',action:'buy',...extra}};
}
const old=[trade('1','cn',100),trade('2','us',300)];
const initial=productRows.map(row=>{
 const principal=row.platform==='支付宝'?(row.product==='sp500'?200:100):0;
 return {...row,value:principal?principal+(row.product==='sp500'?-10:20):0,
  ...(row.market==='us'?{principal}:{})};
});
function valuation(rows,day=date){
 return {...trade('3','cn',0,{},day),...buildPlatformValuations(rows)[0],account:'-'};
}
const opened=[...old,valuation(initial)];

test('only one contribution to equity, even with two US products at one platform',()=>{
 validateLedger({schema:1,records:opened});
 const s=portfolio(opened);
 checkPrincipal(opened[2].investment.products,portfolio(old));
 assert.deepEqual(s.productProfits,{lowVol:20,sp500:-10,nasdaq100:20});
 assert.equal(s.overall.buys,400);
 assert.equal(s.overall.profit,30);
 assert.deepEqual(splitStockBalances([{account:'投资余额',amount:430,currency:'CNY'}],s).map(p=>p.amount),[120,310]);
 const next=initial.map(({principal,...row})=>({...row,value:row.product==='sp500'&&row.platform==='支付宝'?210:row.value}));
 const after=portfolio([...opened,valuation(next,'2025-01-04')]);
 assert.equal(after.productProfits.sp500,10);
 assert.equal(after.overall.profit,50);
 assert.equal(after.overall.buys,400);
});

test('cannot omit rows, misstate opening principal or alter a product without reconciling',()=>{
 assert.throws(()=>valuation(initial.slice(1)),/缺少/);
 assert.throws(()=>valuation(initial.map((r,i)=>i===2?{...r,principal:''}:r)),/本金/);
 assert.throws(()=>checkPrincipal(opened[2].investment.products,portfolio([trade('4','us',301)])),/不符/);
 const copy=structuredClone(opened);
 copy[2].investment.products[0].value++;
 assert.throws(()=>validateLedger({schema:1,records:copy}),/不一致/);
});

test('daily and monthly charts preserve old US history and never backfill the new series',()=>{
 for(const unit of ['day','month','year']){
  const points=plotProfitHistory(opened,{from:'2025-01-01',to:'2025-02-01',unit},Object.keys(seriesNames));
  assert.ok(points.every(p=>p.cn===p.lowVol));
  assert.ok(points.some(p=>p.date<date && p.us===0));
  assert.ok(points.filter(p=>p.date<date).every(p=>p.sp500===null&&p.nasdaq100===null));
  assert.equal(points.find(p=>p.sp500!==null).date,date);
  assert.ok(points.filter(p=>p.date>=date).every(p=>p.sp500+p.nasdaq100===p.us));
 }
});

test('a sale, dividend and buy affect only the specified product',()=>{
 const trades=[
  trade('4','us',-210,{action:'sell',product:'sp500',closed:true,costSold:200,productRemainingValue:0,positionRemainingValue:120,remainingValue:240},date),
  trade('5','us',-5,{action:'dividend',product:'sp500'},date),
  trade('6','us',30,{product:'nasdaq100'},date)
 ];
 const s=portfolio([...opened,...trades]);
 assert.deepEqual(s.productProfits,{lowVol:20,sp500:15,nasdaq100:20});
 assert.equal(s.cards.find(c=>c.asset==='us').profit,35);
 assert.equal(s.overall.value,270);
 assert.equal(s.productPositions.find(p=>p.key==='nasdaq100|支付宝').value,150);
});

test('each milestone is write-once and ignores future balances and gaps in FX history',()=>{
 const points=[{date:'2025-01-01',amount:50},{date,amount:40},{date:'2025-01-04',amount:120}];
 const first=milestoneDates([50,100],{},date,()=>points);
 assert.deepEqual(first.realized,['2025-01-01',null]);
 const next=milestoneDates([50,100],first.additions,'2025-01-04',()=>points.slice(1));
 assert.deepEqual(next.realized,['2025-01-01','2025-01-04']);
 assert.deepEqual(next.additions,{'milestone:100':'2025-01-04'});
 assert.deepEqual(milestoneDates([50,100],{...first.additions,...next.additions},date,()=>assert.fail()).additions,{});
 assert.deepEqual(milestoneDates([50],{},date,()=>[{amount:null,date:'2025-01-01'},{date,amount:80}]).additions,{});
});
