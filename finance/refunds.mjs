import {tagsOf} from './finance.mjs';

const cents=n=>Math.round(n*100);
export const isRefundInflow=r=>!!r&&!r.deleted&&!r.transferGroup&&!r.provident&&!r.investment&&['支出','其它','其他','收入'].includes(r.kind)&&Number.isFinite(r.amount)&&cents(r.amount)<0;
export const isOriginalExpense=r=>!!r&&!r.deleted&&!r.transferGroup&&!r.provident&&!r.investment&&r.kind==='支出'&&Number.isFinite(r.amount)&&cents(r.amount)>0;
// Existing one-to-one records use refundOf. The optional array adds multi-link
// support without changing the ledger schema or making older records unreadable.
export function refundTargetIds(r){
 return Array.isArray(r?.refundOfIds)?r.refundOfIds:r?.refundOf?[r.refundOf]:[];
}
export const refundEquivalentOf=r=>r?.refundMultiEquivalent||r?.refundEquivalent;
export function canLinkRefund(refund,original){
 return isRefundInflow(refund)&&isOriginalExpense(original)&&refund.id!==original.id&&(refund.currency===original.currency||refundEquivalentOf(refund)?.currency===original.currency);
}
// Largest-remainder allocation in cents, in selection order for equal remainders.
// BigInt avoids multiplication overflow for large but valid ledger amounts.
export function splitRefundCents(total,weights){
 const w=weights.map(n=>BigInt(Math.max(0,n)));
 const sum=w.reduce((a,b)=>a+b,0n);
 if(!sum||!total)return w.map(()=>0);
 const t=BigInt(total),parts=w.map((n,i)=>({i,amount:t*n/sum,remainder:t*n%sum}));
 let left=t-parts.reduce((a,p)=>a+p.amount,0n);
 for(const p of [...parts].sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1)){
  if(!left)break;p.amount++;left--;
 }
 return parts.map(p=>Number(p.amount));
}
const compareRefunds=(a,b)=>a.date.localeCompare(b.date)||(a.orderAt||a.updatedAt||'').localeCompare(b.orderAt||b.updatedAt||'')||a.id.localeCompare(b.id);
// Allocate chronologically to the still-unrecovered principal. A later receipt
// may link to an exhausted original: it remains associated, but excess is real
// income at the actual receipt date, not negative spending in an earlier month.
export function refundLinks(records){
 const byId=new Map(records.filter(r=>!r.deleted).map(r=>[r.id,r]));
 const links=new Map(),invalid=new Set(),used=new Map();
 for(const r of [...byId.values()].filter(r=>refundTargetIds(r).length).sort(compareRefunds)){
  const ids=refundTargetIds(r),targets=ids.map(id=>byId.get(id));
  const eq=refundEquivalentOf(r);
  const cross=targets.length>0&&targets.every(t=>t&&t.currency!==r.currency&&t.currency===targets[0].currency);
  if(new Set(ids).size!==ids.length||targets.some(t=>!canLinkRefund(r,t))||!!eq!==!!cross||(r.refundMultiEquivalent!==undefined&&(ids.length<2||r.refundEquivalent!==undefined))||(r.refundEquivalent!==undefined&&ids.length!==1)||(eq&&(!Number.isFinite(eq.amount)||cents(eq.amount)<=0||eq.amount>1e12))){invalid.add(r.id);continue;}
  const refundCents=-cents(r.amount);
  const remaining=targets.map(t=>Math.max(0,cents(t.amount)-(used.get(t.id)||0)));
  const equivalentCents=cross?cents(eq.amount):refundCents;
  const applied=Math.min(equivalentCents,remaining.reduce((n,x)=>n+x,0));
  const parts=splitRefundCents(applied,remaining);
  const receiptParts=cross?splitRefundCents(refundCents,[...parts,equivalentCents-applied]):[...parts,refundCents-applied];
  const allocations=targets.map((target,i)=>({target,cents:parts[i],receiptCents:receiptParts[i]}));
  for(const a of allocations)used.set(a.target.id,(used.get(a.target.id)||0)+a.cents);
  links.set(r.id,{targets,allocations,refundCents,excessCents:receiptParts.at(-1),cross:!!cross});
 }
 return {links,invalid};
}
// Keep the candidate display in exactly the same order as the ledger list.
export const compareLedgerRows=(a,b)=>b.date.localeCompare(a.date)||(b.source?.row??0)-(a.source?.row??0)||(b.orderAt||b.updatedAt||'').localeCompare(a.orderAt||a.updatedAt||'');
export function refundCandidates(records,refund,{query='',selected=[],limit=80,includeLater=false,includeOtherCurrencies=false}={}){
 const ids=typeof selected==='string'?(selected?[selected]:[]):[...selected];
 const linkedCounts=new Map();
 for(const r of records){
  if(r.id===refund.id||!isRefundInflow(r))continue;
  for(const id of new Set(refundTargetIds(r)))linkedCounts.set(id,(linkedCounts.get(id)||0)+1);
 }
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const eligible=records.filter(r=>isOriginalExpense(r)&&r.id!==refund.id&&(r.currency===refund.currency||includeOtherCurrencies||ids.includes(r.id))&&(r.date<=refund.date||includeLater||ids.includes(r.id)));
 const matches=eligible.filter(r=>{
  const hay=[r.date,r.category,r.description,r.account,r.amount].join(' ').toLowerCase();
  return words.every(q=>hay.includes(q));
 }).sort(compareLedgerRows);
 const selectedRows=ids.map(id=>eligible.find(r=>r.id===id)).filter(Boolean);
 const visible=matches.slice(0,limit);
 const rows=[...selectedRows.filter(r=>!visible.some(v=>v.id===r.id)),...visible].sort(compareLedgerRows);
 return {rows,total:matches.length,linkedCounts,invalidSelected:ids.filter(id=>!selectedRows.some(r=>r.id===id))};
}
// Refuse genuinely broken links, not multiple receipts or overpayment.
// An edit/deletion that would invalidate an existing target must be resolved.
export function validateRefundChange(records,record){
 const before=refundLinks(records);
 const next=records.filter(r=>r.id!==record.id).concat(record);
 const after=refundLinks(next);
 if(!record.deleted&&refundTargetIds(record).length&&!after.links.has(record.id))throw Error('原支出已失效、币种或折算金额不符；请重新选择或取消关联。');
 for(const [id,link] of before.links)if(link.targets.some(t=>t.id===record.id)&&!after.links.has(id))throw Error('这笔支出已有退款关联，请先取消或调整相关退款。');
 return record;
}
// Only the statistical view is projected. Split the receipt, never duplicate it;
// converted records preserve the actual receipt-day exchange rate and cent total.
export function refundOverviewRecords(records,meta={},resolution=refundLinks(records),{convertedView=false}={}){
 if(!resolution.links.size)return records;
 return records.flatMap(r=>{
  const link=resolution.links.get(r.id);
  if(!link)return [r];
  const applied=link.allocations.filter(a=>a.cents>0);
  const weights=[...applied.map(a=>a.receiptCents),...(link.excessCents?[link.excessCents]:[])];
  const converted=splitRefundCents(-cents(r.amount),weights);
  const multiple=weights.length>1;
  const slice=(n,i)=>({...r,amount:-converted[i]/100,...(r._overviewOriginal?{_overviewOriginal:{...r._overviewOriginal,amount:-n/100}}:{})});
  const result=applied.map((a,i)=>({
   ...slice(a.receiptCents,i),...(link.cross&&!convertedView?{currency:a.target.currency,amount:-a.cents/100,_refundReceiptCurrency:r.currency,_refundReceiptAmount:-a.receiptCents/100}:{}),id:multiple?r.id+'#refund:'+i:r.id,kind:'支出',date:a.target.date,
   tags:tagsOf(a.target,meta),tagSource:{method:'manual'},_refundActualDate:r.date,_refundOriginalId:a.target.id,...(link.cross?{_refundTargetCurrency:a.target.currency,_refundTargetAmount:-a.cents/100}:{})
  }));
  if(link.excessCents){
   result.push({...slice(link.excessCents,applied.length),id:multiple?r.id+'#refund:excess':r.id,
    kind:r.kind==='支出'?'其它':r.kind,_refundExcess:true});
  }
  return result;
 });
}
