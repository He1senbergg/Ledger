import {groupAmountInteger} from './chart-metrics.mjs';
export const productNames = {lowVol:'红利低波', sp500:'标普500', nasdaq100:'纳斯达克100'};
export const platformName = name => name === '微众' ? '微众银行' : name;
export const exchange = '场内';
export const productRows = [
  ...['支付宝','博时',exchange].map(platform => ({market:'cn', product:'lowVol', platform})),
  ...['sp500','nasdaq100'].flatMap(product =>
    ['支付宝','博时','微众',exchange].map(platform => ({market:'us', product, platform}))),
  {market:'bond', platform:'支付宝'}
];
export const productKey = row => row.product + '|' + row.platform;
const cents = value => Math.round(value * 100);
const valid = n => Number.isFinite(n) && n >= 0 && n <= 1e12;
const required = productRows.filter(r=>r.product && r.platform!==exchange).map(productKey);
const supported = row => productRows.some(r=>r.product===row.product && r.market===row.market && r.platform===row.platform);

// Existing snapshots have no exchange rows. Each fund opts in with its first purchase.
export function valuationRows(positions) {
  const active = new Set(positions.map(productKey));
  return productRows.filter(row=>row.platform!==exchange || active.has(productKey(row)));
}

// The market/platform breakdown remains the only balance input, including for older clients.
export function groupProducts(products) {
  const grouped = new Map(), seen = new Set();
  const opening = products.some(p=>p.principal !== undefined);
  for (const row of products) {
    const {product,market,platform,value,principal} = row;
    const key = productKey(row);
    if (!product || !supported(row) || seen.has(key) || !valid(value))
      throw Error('请按标的和平台完整填写持仓市值，无持仓填 0。');
    if (opening && market==='us' ? !valid(principal) : principal!==undefined)
      throw Error('首次拆分请填写各平台的美股本金，无持仓填 0。');
    seen.add(key);
    const id = market+'|'+platform;
    const total = grouped.get(id) || {market,platform,value:0};
    total.value = (cents(total.value)+cents(value))/100;
    grouped.set(id,total);
  }
  if (required.some(key=>!seen.has(key))) throw Error('缺少标的估值，请核对所有平台。');
  return [...grouped.values()];
}

export function validateProducts(i) {
  if (i.product && !supported(i))
    throw Error('标的与市场或平台不匹配。');
  if (i.productRemainingValue!==undefined && !valid(i.productRemainingValue)) throw Error('标的剩余市值无效。');
  if (i.products===undefined) return;
  if (!Array.isArray(i.products) || !Array.isArray(i.breakdown)) throw Error('缺少标的或平台估值。');
  const grouped=groupProducts(i.products);
  if (grouped.length!==i.breakdown.length || grouped.some(g=>!i.breakdown.some(b=>
    b.market===g.market && b.platform===g.platform && cents(b.value)===cents(g.value))))
    throw Error('标的市值和平台合计不一致。');
}

export function checkPrincipal(products,portfolio) {
  const us = portfolio.cards.find(c=>c.asset==='us');
  const sum = products.reduce((n,p)=>n+cents(p.principal||0),0);
  if (us.cost===null || sum!==cents(us.cost))
    throw Error('美股本金合计 '+(sum/100).toFixed(2).replace(/^\d+/,groupAmountInteger)+' 元，与账本剩余本金 '+String(us.cost??'未知').replace(/^\d+/,groupAmountInteger)+' 元不符，请核对后再保存。');
}
