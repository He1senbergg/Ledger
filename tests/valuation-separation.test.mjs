import assert from 'node:assert/strict';
import test from 'node:test';
import { accountBalances, currencyBalances } from '../finance/core.mjs';
import { balanceHistory } from '../finance/history.mjs';
import { portfolio } from '../finance/investment-engine.mjs';

const month = '2026-12';
const ledger = { snapshots: [{ month, position: 'opening', balances: [
  { account: '微众', currency: 'CNY', amount: 1000 },
] }] };
const record = (id, day, kind, amount, investment, hour = '10') => ({
  id, date: `${month}-${day}`, updatedAt: `${month}-${day}T${hour}:00:00Z`,
  currency: 'CNY', account: '微众', category: '微众', description: '', kind, amount, investment,
});
const buy = record('buy', '17', '投资支出', 100, { asset: 'fund', action: 'buy', market: 'us', platform: '微众' });
const valuation = (id, day, amount, hour) => record(id, day, '投资余额', amount, {
  asset: 'fund', action: 'valuation', breakdown: [{ market: 'us', platform: '微众', value: amount }],
}, hour);
const initial = valuation('initial', '16', 2000);
const total = bs => currencyBalances(bs)[0].amount;
const rows = (records, date) => accountBalances(ledger, records, month, date);
const value = (bs, account) => bs.find(b => b.account === account)?.amount;

test('a purchase reduces cash and raises cost without changing recorded market value', () => {
  const records = [initial, buy];
  const bs = rows(records);
  const p = portfolio(records);
  assert.equal(value(bs, '微众'), 900);
  assert.equal(value(bs, '理财余额'), 2000);
  assert.equal(total(bs), 2900);
  assert.equal(p.groups[0].cost, 100);
  assert.equal(p.groups[0].value, 2000);
  assert.equal(p.positions.find(p => p.key === 'us|微众').value, 2000);
  for (const unit of ['day', 'month', 'year']) {
    assert.equal(total(balanceHistory(ledger, records, unit).at(-1).balances), 2900);
  }
});

test('a same-day valuation that includes a buy is independent of entry order', () => {
  for (const hour of ['09', '11']) {
    const records = [initial, buy, valuation('latest', '17', 2080, hour)];
    assert.equal(total(rows(records)), 2980);
    assert.equal(total(rows(records, '2026-12-16')), 3000);
    assert.equal(portfolio(records).groups[0].value, 2080);
    assert.equal(portfolio(records).groups[0].cost, 100);
  }
});

test('sell and dividend affect cash and cost or proceeds, not recorded valuations', () => {
  const sold = record('sell', '18', '投资支出', -90, {
    asset: 'fund', action: 'sell', market: 'us', platform: '微众',
    costSold: 80, remainingValue: 500, positionRemainingValue: 500,
  });
  const div = record('div', '19', '投资支出', -10, { asset: 'fund', action: 'dividend', market: 'us', platform: '微众' });
  const records = [initial, buy, sold, div];
  const p = portfolio(records).groups[0];
  assert.equal(value(rows(records), '微众'), 1000);
  assert.equal(value(rows(records), '理财余额'), 2000);
  assert.deepEqual([p.cost, p.sells, p.distributed, p.value], [20, 90, 10, 2000]);
});

test('no valuation is manufactured from bond or gold buys, including across an opening snapshot', () => {
  const bond = record('bond-buy', '18', '国债支出', 100, { asset: 'bond', action: 'buy' });
  const gold = { ...record('gold-buy', '18', '投资支出', 200, { asset: 'gold', action: 'buy' }),
    date: '2026-11-18', updatedAt: '2026-11-18T10:00:00Z' };
  assert.equal(value(rows([bond, gold]), '国债余额'), undefined);
  assert.equal(value(rows([bond, gold]), '黄金余额'), undefined);
  assert.equal(portfolio([bond, gold]).overall.value, 0);
  assert.equal(portfolio([bond, gold]).overall.buys, 300);
});

test('auto report cannot override mismatched or changed holdings and explains why',async()=>{
 const {applyAutoValuation}=await import('../finance/auto-valuation.mjs');
 const date='2026-12-19',previous='2026-12-18';
 const pos={key:'us|博时',market:'us',platform:'博时',product:'sp500',value:100,cost:100,buys:100,sells:0,lastValuation:previous};
 const base={productStart:previous,positions:[pos],productPositions:[pos],cards:[{asset:'us',value:100}],groups:[{asset:'fund',value:100}],overall:{value:100},productProfits:{}};
 const balances=[{account:'投资余额',currency:'CNY',amount:100}];
 const input={schema:1,asOf:date,holdingsAsOf:previous,state:'ok',positions:[{platform:'博时',product:'sp500',code:'000001',principal:100,value:110,status:'ok',navDate:date}]};
 const valid=applyAutoValuation(base,balances,input,{date,today:date});
 assert.equal(valid.applied.length,1);assert.equal(valid.balances[0].amount,110);
 const unsplit=applyAutoValuation({...base,unallocated:10},balances,input,{date,today:date});
 assert.equal(unsplit.applied.length,0);assert.match(unsplit.reconciliation[0].reason,/未拆分/);assert.equal(unsplit.balances[0].amount,100);
 const blocked=applyAutoValuation(base,balances,input,{date,today:date,changed:()=>true});
 assert.equal(blocked.applied.length,0);assert.equal(blocked.balances[0].amount,100);
 assert.match(blocked.reconciliation[0].reason,/份额/);
 const mismatch=applyAutoValuation(base,balances,{...input,positions:[{...input.positions[0],principal:99}]},{date,today:date});
 assert.match(mismatch.reconciliation[0].reason,/本金/);
 const stale=applyAutoValuation(base,balances,{...input,positions:[{...input.positions[0],value:100,status:'stale',navDate:previous}]},{date,today:date});
 assert.equal(stale.applied[0].navDates[0],previous);
 assert.equal(stale.balances[0].amount,100);
 const failed=applyAutoValuation(base,balances,{...input,positions:[{...input.positions[0],value:100,status:'failed',navDate:previous}]},{date,today:date});
 assert.deepEqual(failed.applied[0].failedCodes,['000001']);
 assert.equal(failed.balances[0].amount,100);
});
