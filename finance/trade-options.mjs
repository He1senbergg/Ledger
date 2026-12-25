import {productNames,productRows} from './products.mjs';
import {marketNames,marketOf,platformOf,investmentRecord} from './investment-engine.mjs';
import {assetOf,isValuation} from './finance.mjs';

// Purchases can open a new exchange position, even before it appears in valuationRows.
const assets=new Map();
for(const {product,market,platform} of [...productRows,{market:'gold',platform:'中行'}]){
 const id=product||market;
 const label=product?`${productNames[product]}（${marketNames[market]}）`:marketNames[market];
 if(!assets.has(id))assets.set(id,{label,market,product,platforms:[]});
 assets.get(id).platforms.push(platform);
}

export function tradeOptions(record,quick){
 const choices=new Map(assets);
 if(quick){
  const matches=[...choices].filter(([,asset])=>asset.market===quick.market);
  const selected=quick.product||(matches.length===1?matches[0][0]:'');
  return {choices,selected,platform:quick.platform||''};
 }
 if(!record||!investmentRecord(record))return {choices,selected:'',platform:''};
 const info=record.investment||{};
 const merged=assetOf(record)==='fund'&&isValuation(record)&&!info.market;
 const market=merged?'fund':marketOf(record);
 const platform=info.platform||(!merged?platformOf(record):'');
 const selected=info.product||(market==='cn'&&choices.get('lowVol').platforms.includes(platform)?'lowVol':market);
 if(choices.has(selected)){
  const asset=choices.get(selected);
  if(platform&&!asset.platforms.includes(platform))
   choices.set(selected,{...asset,platforms:[...asset.platforms,platform]});
  return {choices,selected,platform};
 }
 // Only the original record can carry its unsplit market and historical platform.
 const label=merged?'历史股票合并（未拆分）':`历史${marketNames[market]}合计`;
 choices.set('legacy',{label,market,platforms:platform?[platform]:[]});
 return {choices,selected:'legacy',platform};
}

export function tradeKind(market,action){
 if(market==='bond')return action==='valuation'?'国债余额':'国债支出';
 return action==='valuation'?'投资余额':'投资支出';
}
