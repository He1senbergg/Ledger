import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolio,buildPlatformValuations,plotProfitHistory,seriesNames} from '../finance/investment-engine.mjs';
import {valuationRows,checkPrincipal} from '../finance/products.mjs';
import {validateLedger,queueLedgerMove,compareDisplayRows,compareAccountRecord,visibleRecords,mergePending,acknowledge} from '../finance/core.mjs';
import {splitStockBalances} from '../finance/finance.mjs';
import {eventAsset} from '../finance/investment-events.mjs';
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
  assert.ok(points.some(p=>p.date<date && p.us===null && p.states.us==='awaiting-valuation'));
  assert.ok(points.filter(p=>p.date<date).every(p=>p.sp500===null&&p.nasdaq100===null));
  assert.equal(points.find(p=>p.sp500!==null).date,date);
  for(const p of points.filter(p=>p.date>=date)){
   if(unit==='month'&&p.date==='2025-02-01'){
    for(const k of ['sp500','nasdaq100','us','total']){
     assert.equal(p[k],null);
     assert.equal(p.states[k],'no-observation');
    }
   }else{
    assert.deepEqual([p.sp500,p.nasdaq100,p.us],[-10,20,10]);
    assert.equal(p.sp500+p.nasdaq100,p.us);
   }
  }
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
  assert.equal(combined.at(-1).date,options.to);
  const observed=unit==='month'?combined.at(-2):combined.at(-1);
  if(unit==='month'){
   assert.equal(observed.date,'2025-01-31');
   assert.equal(combined.at(-1).us,null);
   assert.equal(combined.at(-1).total,null);
  }
  assert.equal(observed.us,10);
  assert.equal(observed.total,30);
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

const histRange={from:'2025-01-01',to:'2025-01-12',unit:'day'};
const hday=n=>'2025-01-'+String(n).padStart(2,'0');
function hrow(n,id,market,action,amount,extra={}){
 const asset=market==='bond'||market==='gold'?market:'fund';
 const platform=market==='gold'?'中行':'支付宝';
 return {...trade(id,asset==='fund'?market:undefined,amount,{asset,platform,action,...extra},hday(n)),
  kind:action==='valuation'?(market==='bond'?'国债余额':'投资余额'):(market==='bond'?'国债支出':'投资支出')};
}
const hval=(n,id,rows)=>({...hrow(n,id,'us','valuation',0),...buildPlatformValuations(rows)[0]});
const hOpening=n=>hval(n,'b',valuationRows([]).filter(row=>row.product).map(row=>({...row,value:row.platform==='支付宝'&&row.product==='sp500'?110:0,...(row.market==='us'?{principal:row.platform==='支付宝'&&row.product==='sp500'?100:0}:{})})));
const hist=(rs,opts={})=>new Map(plotProfitHistory(rs,{...histRange,...opts},Object.keys(seriesNames)).map(p=>[p.date,p]));
const chk=(chart,n,key,value,state)=>{const row=chart.get(hday(n));assert.equal(row?.[key],value);if(state)assert.equal(row.states[key],state);};

test('first red-low-vol buy stays unknown until scoped NAV; other assets stay visible',()=>{
 const rs=[hrow(1,'a','us','buy',1000),hrow(2,'b','us','valuation',1150),hrow(3,'c','cn','buy',575,{product:'lowVol',platform:'博时'}),
 hrow(4,'d','bond','valuation',500),hval(5,'e',[{market:'us',platform:'支付宝',value:1160},{market:'cn',platform:'博时',value:587.50}])];
 const p=hist(rs);
 chk(p,2,'total',150);
 chk(p,3,'cn',null,'awaiting-valuation');chk(p,3,'lowVol',null,'awaiting-valuation');
 chk(p,3,'us',150);chk(p,4,'total',null,'awaiting-valuation');
 chk(p,5,'lowVol',12.50);chk(p,5,'total',672.50);
 const month=hist(rs,{unit:'month'});chk(month,3,'lowVol',null,'awaiting-valuation');
});

test('legacy combined market value restores total but does not invent a missing A/US split',()=>{
 const rs=[hrow(1,'a','us','buy',1000),hrow(2,'b','us','valuation',1150),hrow(3,'c','cn','buy',500),hrow(4,'d','us','valuation',1650)];
 const p=hist(rs);
 chk(p,3,'total',null,'awaiting-valuation');chk(p,4,'total',150);
 chk(p,4,'cn',null,'unknown');chk(p,4,'us',null,'unknown');
});

test('partial sell cannot use unsold valuation plus proceeds; later real zero remains visible',()=>{
 const rs=[hrow(1,'a','gold','buy',100),hrow(2,'b','gold','valuation',120),hrow(3,'c','gold','sell',-60,{costSold:50}),
  hrow(5,'e','gold','valuation',60),hrow(6,'f','gold','sell',-61,{closed:true,costSold:50}),hrow(6,'g','gold','valuation',0)];
 const p=hist(rs);chk(p,2,'gold',20);chk(p,3,'gold',null,'awaiting-valuation');chk(p,4,'total',null,'awaiting-valuation');chk(p,5,'gold',20);chk(p,6,'gold',21);
 assert.equal(portfolio(rs).groups.find(x=>x.asset==='gold').value,0);
});

test('same-day valuation before a new bond buy is not reused; post-buy valuation and dividends behave distinctly',()=>{
 const rs=[hrow(1,'a','bond','buy',50),hrow(2,'b','bond','valuation',51),hrow(2,'c','bond','buy',100),
  hrow(4,'d','bond','valuation',150),hrow(5,'e','bond','dividend',-2)];
 const p=hist(rs);chk(p,2,'bond',null,'awaiting-valuation');chk(p,4,'bond',0,'known');chk(p,5,'bond',2,'known');
 assert.equal(portfolio(rs,hday(2)).groups.find(x=>x.asset==='bond').value,51);
});

test('an aggregate NAV with partial breakdown preserves total without clearing other platform waits',()=>{
 const rs=[hrow(1,'a','us','buy',100),hrow(2,'b','us','valuation',110),
  hrow(3,'c','cn','buy',200,{product:'lowVol',platform:'博时'}),
  hrow(4,'d','us','valuation',320,{breakdownPartial:[{market:'us',platform:'支付宝',value:110}]})];
 const p=hist(rs);chk(p,4,'total',20);chk(p,4,'lowVol',null,'awaiting-valuation');
});

test('confirmation is per platform, product and date, and cannot use a future or old overlay',()=>{
 const rs=[hrow(1,'a','us','buy',100),hOpening(2),
  hrow(3,'c','us','buy',20,{product:'sp500'}),hrow(4,'d','cn','buy',25,{platform:'博时',product:'lowVol'})];
 let cover=[];
 const project=(base)=>({...base,chartCoverage:cover});
 const query=()=>hist(rs,{project});
 cover=[{platform:'博时',product:'sp500',asOf:hday(3)},{platform:'支付宝',product:'sp500',asOf:hday(2)},{platform:'支付宝',product:'sp500',asOf:hday(5)}];
 chk(query(),4,'sp500',null,'awaiting-valuation');
 cover=[{platform:'支付宝',product:'sp500',asOf:hday(3)}];
 assert.notEqual(query().get(hday(4)).states.sp500,'awaiting-valuation');
 chk(query(),4,'lowVol',null,'awaiting-valuation');chk(query(),4,'total',null,'awaiting-valuation');
});

test('one product or platform refresh never clears another instrument trade',()=>{
 const rs=[hrow(1,'a','us','buy',100),hOpening(2),
  hrow(3,'c','us','buy',20,{product:'sp500'}),hrow(3,'d','cn','buy',25,{platform:'博时',product:'lowVol'}),
  hrow(4,'e','us','valuation',155,{product:'sp500',positionValue:130,breakdown:[{market:'us',platform:'支付宝',value:130},{market:'cn',platform:'博时',value:25}]})];
 const p=hist(rs);chk(p,4,'lowVol',null,'awaiting-valuation');chk(p,4,'total',null,'awaiting-valuation');
});

test('a confirmed clean close keeps realized gains; a later reopen needs a new quote',()=>{
 const rs=[hrow(1,'a','gold','buy',100),hrow(2,'b','gold','valuation',110),
  hrow(3,'c','gold','sell',-115,{closed:true,costSold:100}),hrow(5,'d','gold','buy',50),hrow(7,'e','gold','valuation',48)];
 const p=hist(rs);chk(p,3,'gold',15);chk(p,4,'total',15);chk(p,5,'gold',null,'awaiting-valuation');chk(p,6,'total',null,'awaiting-valuation');chk(p,7,'gold',13);
 // Curve corrections must not rewrite the account/portfolio valuation snapshot.
 assert.equal(portfolio(rs,hday(3)).groups.find(x=>x.asset==='gold').value,110);
});

test('legacy missing breakdown is not backfilled from an earlier quote',()=>{
 const rs=[hrow(1,'a','us','buy',100),hrow(1,'b','cn','buy',100),
  hval(2,'c',[{market:'us',platform:'支付宝',value:115},{market:'cn',platform:'支付宝',value:105}]),hrow(3,'d','us','valuation',240)];
 const p=hist(rs);
 chk(p,2,'us',15);chk(p,2,'cn',5);chk(p,3,'total',40);chk(p,3,'cn',null,'unknown');chk(p,3,'us',null,'unknown');
});

test('a gold valuation is never labeled as an aggregate stock valuation',()=>{
 assert.equal(eventAsset(hrow(1,'a','gold','valuation',0)),'黄金');
 assert.equal(eventAsset(hrow(1,'b','us','valuation',100)),'股票合并估值');
});

test('period metrics expand to max, shrink only as needed and stop at the old minimum',async()=>{
 const {maxFittingMetricFont}=await import('../finance/finance-ui.mjs');
 assert.equal(maxFittingMetricFont(12,27,()=>true),27);
 assert.equal(maxFittingMetricFont(12,27,n=>n<=19),19);
 assert.equal(maxFittingMetricFont(12,22,n=>n<=12),12);
 assert.equal(maxFittingMetricFont(12,22,()=>false),12);
});
test('period and investment amounts use the same ordered currency and digit wrapping',async()=>{
 const {amountTextChunks}=await import('../finance/investment-ui.mjs');
 for(const str of ['-¥1,2345,6789.01','US$1,2345.67','-HK$999,9999.99','¥0.00','¥9,9999.99']){
  const chunks=amountTextChunks(str);
  assert.match(chunks[0],/^[^\d]*\d,?$/);
  assert.equal(chunks.join(''),str);
  assert.ok(chunks.slice(1).every(chunk=>Array.from(chunk).length===1||/^\d,$/.test(chunk)));
  assert.ok(!chunks.includes(','));
 }
});


test('money groups integer digits by four while preserving currency, decimals and sign',async()=>{
 const {formatMoney,formatAmountAxis,formatPercentAxis}=await import('../finance/chart-metrics.mjs');
 assert.equal(formatMoney(9999.99),'¥9999.99');
 assert.equal(formatMoney(10000),'¥1,0000.00');
 assert.equal(formatMoney(-123456789.12),'-¥1,2345,6789.12');
 assert.equal(formatMoney(9999.999),'¥1,0000.00');
 assert.equal(formatMoney(12345.67,'USD','narrowSymbol'),'$1,2345.67');
 assert.equal(formatMoney(12345.67,'USD'),'US$1,2345.67');
 assert.equal(formatMoney(12345,'JPY','symbol',null),'JP¥1,2345');
 assert.equal(formatMoney(0),'¥0.00');
 assert.equal(formatAmountAxis(99999),'9,9999');
 assert.equal(formatAmountAxis(-12345.125),'-1,2345.125');
 assert.equal(formatAmountAxis(100000),'10万');
 assert.equal(formatPercentAxis(12345.125),'12345.125%');
});

test('account tool accepts four-digit formatted amounts and preserves legacy input',async()=>{
 const {default:tools}=await import('../finance/ledger-tools.js');
 const account={id:'a',currency:'CNY'};
 assert.equal(tools.reconciliation(account,'2026-12-27','1,2345.67','12,345.67').difference,0);
 assert.equal(tools.reconciliation(account,'2026-12-27','-1,2345,6789.12','-123456789.12').difference,0);
 assert.throws(()=>tools.reconciliation(account,'2026-12-27','1,234,5678.90','0'),/有效/);
});

const ordinary=(id,extra={})=>({id,version:'v-'+id,date,amount:20,kind:'支出',currency:'CNY',account:'现金',category:id,description:'',updatedAt:'2025-01-03T08:00:00Z',...extra});
const sortable=records=>({ledger:{schema:1,records},pending:[],pendingMeta:{}});
const displayIds=state=>visibleRecords(state.ledger,state.pending).sort(compareDisplayRows).map(r=>r.id);

test('display order survives serialisation and sync without changing imported or accounting order',()=>{
 const rows=[ordinary('a',{source:{row:21}}),ordinary('b',{source:{row:20}}),ordinary('c'),ordinary('d')];
 const state=sortable(rows);
 const first=queueLedgerMove(state,rows,{id:'b',date,targetId:'a'});
 assert.deepEqual(displayIds(first),['b','a','c','d']);
 assert.deepEqual(first.pending.map(op=>op.record.id),['b']);
 const moved=queueLedgerMove(first,visibleRecords(first.ledger,first.pending),{id:'b',date,targetId:'c',after:true});
 assert.deepEqual(displayIds(moved),['a','c','b','d']);
 const ops=JSON.parse(JSON.stringify(moved.pending));
 assert.equal(ops.find(o=>o.record.id==='b').baseVersion,'v-b');
 const result=mergePending(state.ledger,ops);
 assert.deepEqual(result.conflicts,[]);
 const synced=acknowledge(moved,result.ledger,ops,{},'2025-01-03T08:01:00Z');
 assert.deepEqual(synced.pending,[]);
 assert.deepEqual(displayIds(synced),['a','c','b','d']);
 const b=synced.ledger.records.find(r=>r.id==='b');
 assert.deepEqual(b.source,{row:20});
 assert.equal(b.orderAt,rows[1].updatedAt);
 assert.deepEqual([...synced.ledger.records].sort(compareAccountRecord).map(r=>r.id),['b','a','c','d']);
 assert.equal(queueLedgerMove(synced,synced.ledger.records,{id:'b',date,targetId:'d'}),synced);
});

test('moving a filtered fee moves both transfer legs and rejects stale or incomplete groups',()=>{
 const prior='2025-01-02';
 const rows=[ordinary('out',{kind:'-',transferGroup:'t'}),ordinary('in',{kind:'-',amount:-20,account:'微信',transferGroup:'t'}),
  ordinary('fee',{amount:1,transferGroup:'t'}),ordinary('previous',{date:prior})];
 const move={id:'fee',date:prior,targetId:'previous',after:true};
 const state=queueLedgerMove(sortable(rows),rows,move);
 assert.deepEqual(displayIds(state),['previous','out','in','fee']);
 assert.deepEqual(state.pending.map(({record:r})=>[r.id,r.date,r.amount]),[['out',prior,20],['in',prior,-20],['fee',prior,1]]);
 assert.throws(()=>queueLedgerMove(state,rows,move),/变化/);
 const broken=rows.slice(1);
 assert.throws(()=>queueLedgerMove(sortable(broken),broken,move),/转账/);
 assert.equal(rows[2].date,date);
});

test('date moves respect FX purchase dates, linked payments, provident groups and investment valuation checks',()=>{
 const prior='2025-01-02',move=id=>({id,date:prior});
 const rows=[ordinary('debit'),ordinary('credit',{kind:'其它',currency:'USD',amount:-3,fxPurchaseDebitIds:['debit']}),
  ordinary('linked',{currency:'USD',amount:3,fxPurchaseIds:['credit']}),ordinary('anchor',{date:prior}),trade('buy','cn',20,{},date)];
 for(const id of ['debit','credit','linked'])assert.throws(()=>queueLedgerMove(sortable(rows),rows,move(id)),/购汇/);
 assert.throws(()=>queueLedgerMove(sortable(rows),rows,move('buy')),/持仓/);
 const pair=[ordinary('pf',{kind:'-',account:'公积金',provident:{group:'p',action:'withdraw',side:0}}),
  ordinary('bank',{kind:'-',amount:-20,provident:{group:'p',action:'withdraw',side:1}})];
 const moved=queueLedgerMove(sortable(pair),pair,move('bank'));
 assert.deepEqual(moved.pending.map(o=>[o.record.id,o.record.date]),[['pf',prior],['bank',prior]]);
 const implicit=[ordinary('cny',{category:'购汇',description:'购汇'}),ordinary('usd',{category:'购汇',description:'购汇',currency:'USD',amount:-3})];
 assert.throws(()=>queueLedgerMove(sortable(implicit),implicit,move('usd')),/配对/);
});
