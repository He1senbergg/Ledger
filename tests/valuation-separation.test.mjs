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
