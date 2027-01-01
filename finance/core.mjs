import {refundLinks,refundTargetIds,canLinkRefund,isOriginalExpense} from './refunds.mjs';
import {fxPurchaseAllocations,fxPurchaseLots} from './overview-fx.mjs';
import {validateProducts} from './products.mjs';
import {isInvestment,isValuation,assetOf,accountOfAsset,kindLabel} from './finance.mjs';
export const KINDS=['支出','收入','其它','-','投资支出','投资余额','国债支出','国债余额','历史净额','未分类'];
export const ACCOUNTS=['微信','支付宝','中行','招行','建行','微众','现金','校园卡','莫奈卡','日元现金','ICOCA','理财余额','国债余额','历史未记录','公积金','补充公积金'];
const currencies=['CNY','USD','JPY','GBP','HKD','EUR'];
export const accountName=name=>{const normalized=name.replace(/\s*\(\$\)/g,'').trim();return normalized==='莫奈卡英'?'莫奈卡':normalized;};
export const accountKey=(name,currency)=>JSON.stringify([accountName(name),currency]);
export const canonicalAccountName=name=>accountName(name)==='莫奈卡'?'莫奈卡':name;
export function normalizeAccountRecord(record){
 if(record.dayOrder&&record.dayOrder.date!==record.date){record={...record};delete record.dayOrder;}
 const name=canonicalAccountName(record.account);
 return record.account!==name?{...record,account:name}:record;
}
export function normalizeAccountAliases(ledger){
 const records=ledger.records.map(normalizeAccountRecord),snapshotList=ledger.snapshots;
 const snapshots=snapshotList?.map(s=>{
  const balances=s.balances.map(normalizeAccountRecord);
  return balances.some((b,i)=>b!==s.balances[i])?{...s,balances}:s;
 });
 const recordsChanged=records.some((r,i)=>r!==ledger.records[i]),snapshotsChanged=snapshots?.some((s,i)=>s!==snapshotList[i]);
 if(!recordsChanged&&!snapshotsChanged)return ledger;
 return {...ledger,...(recordsChanged?{records}:{}),...(snapshotsChanged?{snapshots}:{})};
}
// Display order must not change the order used to allocate refunds, FX or investment costs.
function displayPosition(r){
 return r.dayOrder?.date===r.date?r.dayOrder:{row:r.source?.row??0,at:r.orderAt||r.updatedAt||'',offset:0};
}
export function compareDisplayRows(a,b){
 if(a.date!==b.date)return b.date.localeCompare(a.date);
 if(!a.id||!b.id)return Number(!a.id)-Number(!b.id);
 const x=displayPosition(a),y=displayPosition(b);
 return y.row-x.row||y.at.localeCompare(x.at)||x.offset-y.offset;
}
export function sameMoveGroup(a,b){
 return a.id===b.id||!!a.transferGroup&&a.transferGroup===b.transferGroup||
  !!a.provident?.group&&a.provident.group===b.provident?.group;
}
export function queueLedgerMove(state,seen,{id,date,targetId,after=false}){
 const records=visibleRecords(state.ledger,state.pending),source=seen.find(r=>r.id===id);
 const stale=()=>{throw Error('流水已有变化，请刷新后重新移动。');};
 if(!source)stale();
 const moving=records.filter(r=>sameMoveGroup(source,r)).sort(compareDisplayRows);
 const previous=seen.filter(r=>sameMoveGroup(source,r));
 if(!moving.length||moving.length!==previous.length||moving.some(r=>!previous.some(old=>old.id===r.id&&old.version===r.version)))stale();
 if(source.transferGroup)transferParts(moving);
 if(source.provident?.group&&(moving.length!==(source.provident.action==='withdraw'?2:1)||moving.some(r=>r.date!==source.date)))throw Error('公积金记录不完整，请先核对。');
 if(date!==source.date&&(source.investment||isInvestment(source)||isValuation(source)))throw Error('投资和估值改日期需重新核对持仓，请点击流水编辑。');
 const day=records.filter(r=>r.date===date).sort(compareDisplayRows);
 const rest=day.filter(r=>!sameMoveGroup(source,r));
 let index=after?rest.length:0;
 if(targetId){
  const target=day.find(r=>r.id===targetId);
  if(!target||!seen.some(r=>r.id===targetId&&r.version===target.version))stale();
  if(sameMoveGroup(source,target))return state;
  index=after?rest.findLastIndex(r=>sameMoveGroup(target,r))+1:rest.findIndex(r=>sameMoveGroup(target,r));
 }
 const ordered=[...rest.slice(0,index),...moving,...rest.slice(index)];
 if(ordered.every((r,i)=>day[i]===r))return state;
 // Anchor to an existing display slot. Only shift neighbours that tie at that slot.
 const anchor=displayPosition(rest[index]||rest[index-1]||source);
 const {row,at}=anchor,changes=[],updatedAt=new Date().toISOString();
 let offset=anchor.offset+(index===rest.length?1:-moving.length);
 if(index){
  const left=displayPosition(rest[index-1]);
  if(left.row===row&&left.at===at)offset=Math.max(offset,left.offset+1);
 }
 for(let i=index;i<ordered.length;i++){
  const old=ordered[i],pos=displayPosition(old);
  if(i>=index+moving.length&&(pos.row!==row||pos.at!==at||pos.offset>=offset))break;
  changes.push({old,record:{...old,date,dayOrder:{date,row,at,offset:offset++},updatedAt,version:crypto.randomUUID()}});
 }
 const next=queueRecordBatch(state,changes);
 if(date!==source.date){
  const before=fxPurchaseLots(records),newLots=fxPurchaseLots(visibleRecords(next.ledger,next.pending));
  for(const [key,lot] of before)if(JSON.stringify(lot.sourceIds)!==JSON.stringify(newLots.get(key)?.sourceIds))throw Error('移动会拆开购汇收付款配对，请先核对关联。');
 }
 return next;
}

export const compareAccountRecord=(a,b)=>a.date.localeCompare(b.date)||(a.source?.row??1e9)-(b.source?.row??1e9)||(a.orderAt||a.updatedAt||'').localeCompare(b.orderAt||b.updatedAt||'')||a.id.localeCompare(b.id);
export function validateRecord(r){
 if(!r || typeof r.id!=='string'||!r.id||typeof r.version!=='string')throw Error('记录缺少编号或版本');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||Number.isNaN(Date.parse(r.date+'T00:00:00Z'))||new Date(r.date+'T00:00:00Z').toISOString().slice(0,10)!==r.date)throw Error('日期无效');
 if(typeof r.amount!=='number'||!Number.isFinite(r.amount)||Math.abs(r.amount)>1e12)throw Error('金额无效');
 if(!['CNY','USD','JPY','GBP','HKD','EUR'].includes(r.currency))throw Error('币种无效');
 for(const k of ['kind','category','description','account'])if(typeof r[k]!=='string'||r[k].length>10000)throw Error('字段无效：'+k);
 for(const key of ['updatedAt','orderAt'])if(r[key]!==undefined&&typeof r[key]!=='string')throw Error('排序字段无效：'+key);
 if(r.dayOrder!==undefined){
  const o=r.dayOrder;
  if(!o||typeof o.date!=='string'||!Number.isSafeInteger(o.row)||typeof o.at!=='string'||!Number.isSafeInteger(o.offset))throw Error('流水显示顺序无效');
 }
 if(r.source?.row!==undefined&&(!Number.isSafeInteger(r.source.row)||r.source.row<0))throw Error('来源行号无效');
 if(r.fxPurchaseIds!==undefined&&(!Array.isArray(r.fxPurchaseIds)||!r.fxPurchaseIds.length||r.fxPurchaseIds.length>1000||new Set(r.fxPurchaseIds).size!==r.fxPurchaseIds.length||r.fxPurchaseIds.some(id=>typeof id!=='string'||!id||id===r.id||id.length>10000)||r.currency==='CNY'||r.kind!=='支出'||r.amount<=0))throw Error('购汇关联无效');
 if(r.fxPurchaseIncludeLater!==undefined&&(typeof r.fxPurchaseIncludeLater!=='boolean'||!r.fxPurchaseIds?.length))throw Error('购汇日期选项无效');
 const validIds=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=1000&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&id&&id!==r.id&&id.length<=10000);
 if(r.legacyFxPurchaseIds!==undefined&&(!validIds(r.legacyFxPurchaseIds)||r.kind!=='历史净额'||!r.source||r.currency==='CNY'||r.amount<=0||r.fxPurchaseIds!==undefined))throw Error('历史购汇关联无效');
 if(r.legacyFxPurchaseIncludeLater!==undefined&&(typeof r.legacyFxPurchaseIncludeLater!=='boolean'||!r.legacyFxPurchaseIds?.length))throw Error('历史购汇日期选项无效');
 if(r.fxPurchaseDebitIds!==undefined&&(!validIds(r.fxPurchaseDebitIds)||r.currency==='CNY'||r.amount>=0||r.investment||r.provident))throw Error('购汇收付款配对无效');
 if(r.refundOf!==undefined&&(typeof r.refundOf!=='string'||!r.refundOf||r.refundOf===r.id||r.refundOf.length>10000))throw Error('退款关联无效');
 if(r.refundOfIds!==undefined&&(!Array.isArray(r.refundOfIds)||!r.refundOfIds.length||r.refundOfIds.length>1000||r.refundOf!==undefined||new Set(r.refundOfIds).size!==r.refundOfIds.length||r.refundOfIds.some(id=>typeof id!=='string'||!id||id===r.id||id.length>10000)))throw Error('退款关联无效');
 if(r.refundEquivalent!==undefined&&(!r.refundOf||!r.refundEquivalent||!['CNY','USD','JPY','GBP','HKD','EUR'].includes(r.refundEquivalent.currency)||r.refundEquivalent.currency===r.currency||!Number.isFinite(r.refundEquivalent.amount)||r.refundEquivalent.amount<.01||r.refundEquivalent.amount>1e12))throw Error('跨币种退款折算金额无效');
 if(r.refundMultiEquivalent!==undefined&&(!r.refundOfIds||r.refundOfIds.length<2||r.refundEquivalent!==undefined||!r.refundMultiEquivalent||!['CNY','USD','JPY','GBP','HKD','EUR'].includes(r.refundMultiEquivalent.currency)||r.refundMultiEquivalent.currency===r.currency||!Number.isFinite(r.refundMultiEquivalent.amount)||r.refundMultiEquivalent.amount<.01||r.refundMultiEquivalent.amount>1e12))throw Error('跨币种多笔退款折算金额无效');
 if(r.tags!==undefined&&(!Array.isArray(r.tags)||r.tags.length>12||r.tags.some(t=>typeof t!=='string'||!t.trim()||t.length>80)))throw Error('标签无效');
 if(r.investment!==undefined){const i=r.investment;if(i)validateProducts(i);if(!i||!['fund','bond','gold'].includes(i.asset)||!['buy','sell','valuation','dividend'].includes(i.action))throw Error('投资信息无效');if(i.market!=null&&!['cn','us'].includes(i.market))throw Error('投资市场无效');for(const field of ['breakdown','breakdownPartial'])if(i[field]!=null){if(!Array.isArray(i[field])||i[field].length>100)throw Error('平台拆分无效');const keys=new Set();for(const p of i[field]){const key=p.market+'|'+p.platform;if(!['cn','us',...(field==='breakdownPartial'?['mixed']:[])].includes(p.market)||typeof p.platform!=='string'||!p.platform.trim()||p.platform.length>80||!Number.isFinite(p.value)||p.value<0||p.value>1e12||keys.has(key))throw Error('平台拆分无效');keys.add(key);}if(Math.abs(i[field].reduce((n,p)=>n+p.value,0)-r.amount)>.011)throw Error('平台拆分之和须等于总估值');if(i.action!=='valuation'||i.asset!=='fund')throw Error('平台拆分只能用于股票估值');}if(i.positionRemainingValue!=null&&(!Number.isFinite(i.positionRemainingValue)||i.positionRemainingValue<0))throw Error('平台剩余估值无效');if(i.remainingValue!=null&&(!Number.isFinite(i.remainingValue)||i.remainingValue<0))throw Error('剩余估值无效');if(i.costSold!=null&&(!Number.isFinite(i.costSold)||i.costSold<0))throw Error('卖出本金无效');}
 return r;
}
export function validateLedger(d){
 if(!d||d.schema!==1||!Array.isArray(d.records)||d.records.length>100000)throw Error('不是支持的账本文件');
 const ids=new Set; for(const r of d.records){validateRecord(r);if(ids.has(r.id))throw Error('账本含重复编号');ids.add(r.id);}
 if(d.snapshots!==undefined){
  if(!Array.isArray(d.snapshots)||d.snapshots.length>10000)throw Error('期初快照无效');
  const months=new Set();
  for(const [i,s] of d.snapshots.entries()){
   const location='期初快照 '+(i+1);
   if(!s||!['opening','closing'].includes(s.position)||typeof s.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month)||months.has(s.position+':'+s.month)||!Array.isArray(s.balances))throw Error(location+'：月份、位置、重复月份或余额列表无效');
   months.add(s.position+':'+s.month);const keys=new Set();
   for(const [j,b] of s.balances.entries()){
    if(!b||typeof b.account!=='string'||!accountName(b.account)||b.account.length>10000||!currencies.includes(b.currency)||!Number.isFinite(b.amount)||Math.abs(b.amount)>1e12)throw Error(location+' · 账户 '+(j+1)+' 无效');
    const key=accountKey(b.account,b.currency);if(keys.has(key))throw Error(location+'：重复账户和币种');keys.add(key);
   }
  }
 }
 return d;
}
function invalidRelations(records){
 const result=new Set(),live=records.filter(r=>!r.deleted),byId=new Map(live.map(r=>[r.id,r])),claims=new Map();
 for(const id of refundLinks(records).invalid){
  const r=byId.get(id),ids=refundTargetIds(r),bad=ids.filter(target=>!canLinkRefund(r,byId.get(target)));
  for(const target of bad.length?bad:[ids])result.add(JSON.stringify(['退款关联',id,target]));
 }
 const fx=fxPurchaseAllocations(records);
 for(const [id,bad] of fx.invalid)for(const target of bad)result.add(JSON.stringify(['购汇支出关联',id,target]));
 for(const r of live)for(const id of r.fxPurchaseDebitIds||[])claims.set(id,(claims.get(id)||0)+1);
 for(const r of live)if(r.fxPurchaseDebitIds?.length&&!fx.lots.has(r.id)){
  const ids=r.fxPurchaseDebitIds,bad=ids.filter(id=>{const c=byId.get(id);return !c||claims.get(id)!==1||c.currency!=='CNY'||c.amount<=0||c.date!==r.date||c.investment||c.provident;});
  for(const target of bad.length?bad:[ids])result.add(JSON.stringify(['购汇收付款配对',r.id,target]));
 }
 return result;
}
export function newInvalidRelations(before,after){
 const prior=invalidRelations(before);return [...invalidRelations(after)].filter(key=>!prior.has(key)).map(key=>JSON.parse(key));
}
export function mergePending(remote,pending){
 validateLedger(remote); const normalized=normalizeAccountAliases(remote),records=new Map(normalized.records.map(r=>[r.id,r])); const conflicts=[]; const applied=[];
 for(const op of pending){validateRecord(op.record);const current=records.get(op.record.id);
  if(current?.version===op.record.version){applied.push(op.record.id);continue;}
  if((current?.version??null)!==op.baseVersion){conflicts.push({id:op.record.id,local:op.record,remote:current??null,baseVersion:op.baseVersion});continue;}
  records.set(op.record.id,normalizeAccountRecord(op.record));applied.push(op.record.id);
 }
 if(conflicts.some(c=>c.local.transferGroup||c.remote?.transferGroup))return {ledger:remote,conflicts,applied:[]};
 const next=[...records.values()];
 if(!conflicts.length&&applied.length){
  const broken=newInvalidRelations(remote.records,next);
  if(broken.length){
   const reason=broken.map(([kind])=>kind).filter((kind,i,list)=>list.indexOf(kind)===i).join('、')+'将失效；请先修正关联，再同步整批修改。';
   const byId=new Map(remote.records.map(r=>[r.id,r]));
   return {ledger:remote,applied:[],conflicts:pending.map(op=>({id:op.record.id,local:op.record,remote:byId.get(op.record.id)??null,baseVersion:op.baseVersion,reason})),relationshipConflicts:broken};
  }
 }
 return {ledger:{...normalized,records:next},conflicts,applied};
}
export function visibleRecords(ledger,pending){const m=new Map(ledger.records.map(r=>[r.id,r]));for(const p of pending)m.set(p.record.id,p.record);return [...m.values()].filter(r=>!r.deleted).map(normalizeAccountRecord);}
export function queueRecord(state,record,old){
 record=normalizeAccountRecord({...record,orderAt:old?.orderAt||old?.updatedAt||record.orderAt||record.updatedAt});
 const first=state.pending.find(p=>p.record.id===record.id);
 if(first&&first.record.version!==old?.version)throw Error('这笔记录已在另一个窗口修改，请重新打开后编辑。');
 const baseVersion=first?first.baseVersion:old?.version??null;
 const next={...state,pending:state.pending.filter(p=>p.record.id!==record.id).concat({baseVersion,record})};
 if(newInvalidRelations(visibleRecords(state.ledger,state.pending),visibleRecords(next.ledger,next.pending)).length)throw Error('本次修改会使退款或购汇关联失效，请先调整关联。');
 return next;
}
export function acknowledge(state,ledger,ops,metaOps,lastSync){
 const processed=new Map(ops.map(o=>[o.record.id,o]));
 const pending=state.pending.filter(o=>processed.get(o.record.id)?.record.version!==o.record.version).map(o=>{const done=processed.get(o.record.id);return done&&o.baseVersion===done.baseVersion?{...o,baseVersion:done.record.version}:o;});
 const pendingMeta={...state.pendingMeta};for(const[k,v]of Object.entries(metaOps)){if(JSON.stringify(pendingMeta[k])===JSON.stringify(v))delete pendingMeta[k];else if(k.startsWith('project:')&&pendingMeta[k]&&pendingMeta[k]._baseVersion===v._baseVersion)pendingMeta[k]={...pendingMeta[k],_baseVersion:v.version};}
 return {...state,ledger,pending,pendingMeta,lastSync};
}
export function totals(records,currency='CNY'){
 let income=0,expense=0,investment=0,legacyNet=0;const cents=v=>Math.round(v*100);
 for(const r of records){if(r.deleted||r.currency!==currency)continue;
  if(['收入','其它'].includes(r.kind))income-=cents(r.amount);
  if(r.kind==='支出')expense+=cents(r.amount);
  if(isInvestment(r))investment+=cents(r.amount);
  if(r.kind==='历史净额')legacyNet+=cents(r.amount);
 }return {income:income/100,expense:expense/100,investment:investment/100,legacyNet:legacyNet/100,net:(income-expense-investment)/100};
}
export function accountBalances(ledger,records,month,asOf=null){
 const openings=(ledger.snapshots??[]).filter(s=>s.position==='opening'),last=openings.reduce((latest,s)=>!latest||s.month>latest.month?s:latest,null),snapshot=openings.find(s=>s.month===month)||(last&&month>last.month?last:null); if(!snapshot)return [];
 const map=new Map(snapshot.balances.map(b=>[accountKey(b.account,b.currency),{...b,account:accountName(b.account)}]));
 for(const account of ['公积金','补充公积金'])if(!map.has(accountKey(account,'CNY'))){const prior=records.filter(r=>!r.deleted&&r.account===account&&r.currency==='CNY'&&r.date<snapshot.month+'-01');map.set(accountKey(account,'CNY'),{account,currency:'CNY',amount:Math.round(prior.reduce((n,r)=>n-r.amount,0)*100)/100});}
 // Gold was absent from the old monthly snapshots. Rebuild this holding only, without adding it twice.
 if(!map.has(accountKey('黄金余额','CNY'))){
  const gold=records.filter(r=>!r.deleted&&r.date<snapshot.month+'-01'&&assetOf(r)==='gold'&&isValuation(r)).sort(compareAccountRecord).at(-1);
  if(gold)map.set(accountKey('黄金余额',gold.currency),{account:'黄金余额',currency:gold.currency,amount:gold.amount});
 }
 const rs=records.filter(r=>!r.deleted&&r.date>=snapshot.month+'-01'&&r.date.slice(0,7)<=month&&(!asOf||r.date<=asOf)).sort(compareAccountRecord);
 for(const r of rs)applyBalanceRecord(map,r);
 return [...map.values()];
}
export function applyBalanceRecord(map,r){
  if(isValuation(r)){const name=accountOfAsset[assetOf(r)];map.set(accountKey(name,r.currency),{account:name,currency:r.currency,amount:r.amount});return;}
  // Holding values are set by explicit valuations only.
  const name=accountName(r.account),key=accountKey(name,r.currency);
  if(['公积金','补充公积金'].includes(name)&&r.currency==='CNY'&&!map.has(key))map.set(key,{account:name,currency:r.currency,amount:0});
  const b=map.get(key);
  if(b){if(b.amount!==null)b.amount=Math.round((b.amount-r.amount)*100)/100;}
  else if(name&&!['-','历史未记录','理财余额','投资余额','国债余额','黄金余额'].includes(name)&&r.kind!=='历史净额')map.set(key,{account:name,currency:r.currency,amount:null});
}
export function currencyBalances(balances){
 const totals=new Map();
 for(const b of balances){const total=totals.get(b.currency)||{currency:b.currency,cents:0,accounts:0};if(b.amount===null)total.unknown=true;else total.cents+=Math.round(b.amount*100);total.accounts++;totals.set(b.currency,total);}
 const order=['CNY','USD','JPY','GBP','HKD','EUR'];
 return [...totals.values()].sort((a,b)=>order.indexOf(a.currency)-order.indexOf(b.currency)).map(({currency,cents,accounts,unknown})=>({currency,amount:unknown?null:cents/100,accounts}));
}
export function csv(records){
 const safe=v=>{let s=String(v??'');if(/^[=+@\t\r]/.test(s)||(/^\-/.test(s)&&Number.isNaN(Number(s))))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const rows=[['日期','类型','类1','类2 / 备注','账户','币种','原始金额（支出正、入账负）','来源文件','来源月份','来源行','标签','投资资产','投资动作','卖出后估值'],...records.filter(r=>!r.deleted).map(r=>[r.date,kindLabel(r.kind),r.category,r.description,normalizeAccountRecord(r).account,r.currency,r.amount,r.source?.file,r.source?.sheet,r.source?.row,(r.tags||[]).join('，'),r.investment?.asset,r.investment?.action,r.investment?.remainingValue])];
 return '\ufeff'+rows.map(r=>r.map(safe).join(',')).join('\r\n');
}

export function transferParts(rows){
 const out=rows.find(r=>r.kind==='-'&&r.amount>0);
 const incoming=rows.find(r=>r.kind==='-'&&r.amount<0);
 const fee=rows.find(r=>r.kind==='支出');
 if(!out?.transferGroup||!incoming||rows.length!==(fee?3:2)||out.amount!==-incoming.amount||
    accountKey(out.account,out.currency)===accountKey(incoming.account,incoming.currency)||
    rows.some(r=>r.deleted||r.transferGroup!==out.transferGroup||r.date!==out.date||r.currency!==out.currency)||
    (fee&&(fee.amount<=0||accountName(fee.account)!==accountName(out.account)))){
  throw Error('转账两侧或手续费不匹配，请先核对整组流水。');
 }
 return {out,incoming,fee};
}

export function queueTransfer(state,originals,records){
 const group=originals[0].transferGroup;
 const current=new Map(state.ledger.records.map(r=>[r.id,r]));
 for(const {record} of state.pending)current.set(record.id,record);
 if(originals.some(r=>current.get(r.id)?.version!==r.version)||
    (group&&[...current.values()].filter(r=>r.transferGroup===group&&!r.deleted).length!==originals.length)){
  throw Error('流水已在其他窗口或设备修改，请重新打开。');
 }
 const changes=[],additions=[];
 const remove=old=>changes.push({old,record:{...old,deleted:true,version:crypto.randomUUID(),updatedAt:new Date().toISOString()}});
 if(!records.length){
  if(!group)throw Error('请选择整组转账。');
  originals.forEach(remove);
 }else{
  const before=group?transferParts(originals):{out:originals[0]};
  if(!group&&(!isOriginalExpense(before.out)||originals.length!==1))throw Error('只能将普通支出改为转账。');
  if(!group&&before.out.fxPurchaseIds?.length)throw Error('请先取消这笔支出的购汇关联并保存。');
  const after=transferParts(records);
  if(group&&after.out.transferGroup!==group)throw Error('转账组已变化，请重新打开。');
  for(const key of ['out','incoming','fee']){
   const next=after[key];
   let old=before[key];
   if(!next){if(old)remove(old);continue;}
   if(!old){
    const prior=current.get(next.id)||(key==='fee'&&group&&[...current.values()].find(r=>r.transferGroup===group&&r.kind==='支出'&&r.deleted));
    if(!prior){additions.push(next);continue;}
    if(key!=='fee'||!prior.deleted||prior.transferGroup!==group||prior.kind!=='支出')throw Error('流水编号冲突，请重新打开。');
    old=prior;
   }
   const record={...old,...next,id:old.id};
   delete record.deleted;
   changes.push({old,record});
  }
 }
 validateLedger({schema:1,records:[...changes.map(c=>c.record),...additions]});
 return additions.reduce((s,r)=>queueRecord(s,r),queueRecordBatch(state,changes));
}

export function resolveTransferConflict(state,conflict,choice){
 const group=conflict.local.transferGroup;
 const remote=new Map(state.ledger.records.map(r=>[r.id,r]));
 const matching=op=>op.record.id===conflict.id||!!group&&op.record.transferGroup===group;
 const local=state.pending.filter(matching);
 if(local.find(p=>p.record.id===conflict.id)?.record.version!==conflict.local.version||
    remote.get(conflict.id)?.version!==conflict.remote?.version)throw Error('流水已变化，请重新同步后选择。');
 const pending=state.pending.filter(p=>!matching(p));
 if(choice==='remote')return {...state,pending};
 if(choice!=='local'||conflict.remote?.transferGroup&&conflict.remote.transferGroup!==group){
  throw Error('云端已将这笔账改为另一组转账，请保留云端版本后再编辑。');
 }
 const updatedAt=new Date().toISOString();
 for(const {record} of local){
  pending.push({baseVersion:remote.get(record.id)?.version??null,record:{...record,version:crypto.randomUUID(),updatedAt}});
 }
 // A fee added only on the other device has no local operation to rebase.
 if(local.filter(op=>op.record.kind==='-').length===2&&!local.some(op=>op.record.kind==='支出')){
  const fee=state.ledger.records.find(r=>!r.deleted&&r.transferGroup===group&&r.kind==='支出');
  if(fee)pending.push({baseVersion:fee.version,record:{...fee,deleted:true,version:crypto.randomUUID(),updatedAt}});
 }
 const merged=visibleRecords(state.ledger,pending).filter(r=>r.transferGroup===group);
 if(merged.length)transferParts(merged);
 return {...state,pending};
}

// Validate the entire batch before returning a new state; preserve original sync bases.
export function queueRecordBatch(state,changes){const current=new Map(state.ledger.records.map(r=>[r.id,r])),pending=new Map(state.pending.map(p=>[p.record.id,p]));for(const p of pending.values())current.set(p.record.id,p.record);for(const {record,old} of changes){if(current.get(old.id)?.version!==old.version)throw Error('选中的流水已发生变化，请重新选择后再试。');validateLedger({schema:1,records:[record]});}for(const {record,old}of changes)pending.set(record.id,{baseVersion:pending.has(record.id)?pending.get(record.id).baseVersion:old.version,record:normalizeAccountRecord({...record,orderAt:old.orderAt||old.updatedAt})});const next={...state,pending:[...pending.values()]};if(newInvalidRelations(visibleRecords(state.ledger,state.pending),visibleRecords(next.ledger,next.pending)).length)throw Error('批量修改会使退款或购汇关联失效，请先调整关联。');return next;}
