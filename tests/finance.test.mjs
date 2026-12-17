import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolio,buildPlatformValuations,plotProfitHistory,seriesNames} from '../finance/investment-engine.mjs';
import {valuationRows,checkPrincipal} from '../finance/products.mjs';
import {validateLedger} from '../finance/core.mjs';
import {splitStockBalances} from '../finance/finance.mjs';
import {milestoneDates} from '../finance/finance-ui.mjs';
import {tradeOptions,tradeKind} from '../finance/trade-options.mjs';

const date='2025-01-03';
function trade(id,market,amount,extra={},day='2025-01-01'){
 return {id,version:id,date:day,currency:'CNY',kind:'投资支出',category:'',description:'',account:'现金',
  amount,updatedAt:id,investment:{market,platform:'支付宝',asset:'fund',action:'buy',...extra}};
}
const old=[trade('1','cn',100),trade('2','us',300)];
const initial=valuationRows([]).map(row=>{
 const principal=row.platform==='支付宝'?(row.product==='sp500'?200:100):0;
 return {...row,value:principal?principal+(row.product==='sp500'?-10:20):0,
  ...(row.market==='us'?{principal}:{})};
});
function valuation(rows,day=date){
 return {...trade('3','cn',0,{},day),...buildPlatformValuations(rows)[0],account:'-'};
}
const opened=[...old,valuation(initial)];

test('ledger trade choices use the valuation products and include new exchange purchases',()=>{
 const {choices,selected}=tradeOptions();
 assert.equal(selected,'');
 assert.deepEqual([...choices.keys()],['lowVol','sp500','nasdaq100','bond','gold']);
 assert.deepEqual(choices.get('lowVol').platforms,['支付宝','博时','场内']);
 for(const product of ['sp500','nasdaq100']){
  assert.deepEqual(choices.get(product).platforms,['支付宝','博时','微众','场内']);
 }
 assert.deepEqual(choices.get('bond').platforms,['支付宝']);
 assert.deepEqual(choices.get('gold').platforms,['中行']);
 for(const [id,{market,product,platforms}] of choices){
  for(const platform of platforms){
   const asset=product?'fund':market;
   const r=trade('buy',product?market:undefined,100,{platform,product,asset});
   r.kind=tradeKind(market,'buy');
   validateLedger({schema:1,records:[r]});
   assert.equal(tradeOptions(r).selected,id);
   assert.equal(tradeOptions(r).platform,platform);
   assert.equal(tradeOptions(null,{market,platform,product}).selected,id);
   assert.equal(portfolio([r]).cards.find(c=>c.asset===market).buys,100);
  }
 }
 assert.equal(tradeKind('bond','valuation'),'国债余额');
 assert.equal(tradeKind('gold','buy'),'投资支出');
});

test('older aggregate records never supply a default US product or leak their platform to new trades',()=>{
 assert.equal(tradeOptions(old[0]).selected,'lowVol');
 const us=tradeOptions(old[1]);
 assert.equal(us.selected,'legacy');
 assert.equal(us.choices.get('legacy').market,'us');
 assert.equal(tradeOptions(null,{market:'us',platform:'博时'}).selected,'');
 const merged=tradeOptions({kind:'理财余额',investment:{asset:'fund',platform:'历史合并'}});
 assert.equal(merged.choices.get('legacy').market,'fund');
 assert.equal(tradeOptions().choices.has('legacy'),false);
 const gold=tradeOptions(trade('g',undefined,10,{asset:'gold',platform:'旧平台'}));
 assert.ok(gold.choices.get('gold').platforms.includes('旧平台'));
 assert.deepEqual(tradeOptions().choices.get('gold').platforms,['中行']);
});

test('exchange rows appear per product without changing historical valuations',()=>{
 const buy=(id,market,product,amount)=>trade(id,market,amount,{product,platform:'场内'},'2025-01-04');
 const trades=[buy('4','cn','lowVol',50),buy('5','us','sp500',80),buy('6','us','nasdaq100',90)];
 validateLedger({schema:1,records:[...opened,...trades]});
 const rowsAt=n=>valuationRows(portfolio([...opened,...trades.slice(0,n)]).productPositions);
 assert.deepEqual([0,1,2,3].map(n=>rowsAt(n).length),[9,10,11,12]);
 const before=portfolio([...opened,...trades]);
 assert.equal(before.overall.buys,620);
 assert.equal(before.overall.value,430);
 assert.equal(before.overall.profit,-190);
 assert.ok(before.productPositions.filter(p=>p.platform==='场内').every(p=>p.value===0&&!p.lastValuation));
 const next=before.productPositions.map(({market,platform,product,value})=>({
  market,platform,product,value:platform==='场内'?({lowVol:55,sp500:85,nasdaq100:95})[product]:value
 }));
 const update=valuation(next,'2025-01-05');
 validateLedger({schema:1,records:[update]});
 const after=portfolio([...opened,...trades,update]);
 assert.deepEqual(after.productProfits,{lowVol:25,sp500:-5,nasdaq100:25});
 assert.equal(after.overall.value,665);
 assert.deepEqual(after.cards.slice(0,2).map(p=>p.value),[175,490]);
 assert.equal(after.positions.find(p=>p.market==='us'&&p.platform==='场内').value,180);
 assert.throws(()=>valuation(next.filter(r=>r.platform!=='博时')),/缺少/);
});

test('a first exchange buy before the US split carries its original cost only once',()=>{
 const order=trade('0','us',80,{platform:'场内',product:'sp500'});
 const before=portfolio([...old,order]);
 assert.equal(before.productPositions[0].cost,80);
 assert.equal(before.productProfits.sp500,null);
 const rows=[...initial,{platform:'场内',market:'us',product:'sp500',principal:80,value:85}];
 checkPrincipal(rows,before);
 const result=portfolio([...old,order,valuation(rows)]);
 assert.equal(result.overall.buys,480);
 assert.equal(result.productProfits.sp500,-5);
 assert.equal(result.overall.profit,35);
});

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
  assert.ok(points.some(p=>p.date<date && p.us===-300));
  assert.ok(points.filter(p=>p.date<date).every(p=>p.sp500===null&&p.nasdaq100===null));
  assert.equal(points.find(p=>p.sp500!==null).date,date);
  assert.ok(points.filter(p=>p.date>=date).every(p=>p.sp500+p.nasdaq100===p.us));
 }
});

test('custom curves start at the first selected investment and keep each series independent',()=>{
 for(const unit of ['day','month','year']){
  const options={from:'2025-01-01',to:'2025-02-01',unit};
  const funds=['sp500','nasdaq100'];
  const selected=plotProfitHistory(opened,options,funds);
  assert.equal(selected[0].date,date);
  const combined=plotProfitHistory(opened,options,['us',...funds]);
  assert.equal(combined[0].date,options.from);
  assert.equal(combined[0].sp500,null);
  assert.equal(combined[0].nasdaq100,null);
  assert.deepEqual(combined.filter(p=>p.date>=date),selected);
  assert.equal(combined.at(-1).us,10);
  assert.equal(combined.at(-1).total,30);
 }
});

test('a sale, dividend and buy affect only the specified product cash flows',()=>{
 const trades=[
  trade('4','us',-210,{action:'sell',product:'sp500',closed:true,costSold:200,productRemainingValue:0,positionRemainingValue:120,remainingValue:240},date),
  trade('5','us',-5,{action:'dividend',product:'sp500'},date),
  trade('6','us',30,{product:'nasdaq100'},date)
 ];
 const s=portfolio([...opened,...trades]);
 assert.deepEqual(s.productProfits,{lowVol:20,sp500:205,nasdaq100:-10});
 assert.equal(s.cards.find(c=>c.asset==='us').profit,195);
 assert.equal(s.overall.value,430);
 assert.equal(s.productPositions.find(p=>p.key==='nasdaq100|支付宝').value,120);
 assert.equal(s.productPositions.find(p=>p.key==='sp500|支付宝').cost,0);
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
