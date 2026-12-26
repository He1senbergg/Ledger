import {tagsOf} from './finance.mjs';

const cents=n=>Math.round(n*100);
export const isRefundInflow=r=>!!r&&!r.deleted&&!r.transferGroup&&!r.provident&&!r.investment&&['支出','其它','其他','收入'].includes(r.kind)&&Number.isFinite(r.amount)&&cents(r.amount)<0;
export const isOriginalExpense=r=>!!r&&!r.deleted&&!r.transferGroup&&!r.provident&&!r.investment&&r.kind==='支出'&&Number.isFinite(r.amount)&&cents(r.amount)>0;
export function canLinkRefund(refund,original){
 return isRefundInflow(refund)&&isOriginalExpense(original)&&refund.id!==original.id&&refund.currency===original.currency&&original.date<=refund.date;
}
// Links are validated against the original currency and full live ledger, never
// a filtered interval or currency-converted copy. Invalid/orphaned links fall
// back to their original cash-flow classification instead of hiding money.
export function refundLinks(records){
 const byId=new Map(records.filter(r=>!r.deleted).map(r=>[r.id,r]));
 const groups=new Map(),links=new Map(),invalid=new Set();
 for(const r of byId.values()){
  if(!r.refundOf)continue;
  const target=byId.get(r.refundOf);
  if(!canLinkRefund(r,target)){invalid.add(r.id);continue;}
  const group=groups.get(target.id)||{target,rows:[],total:0};
  group.rows.push(r);group.total-=cents(r.amount);groups.set(target.id,group);
 }
 for(const {target,rows,total} of groups.values()){
  if(total>cents(target.amount)){for(const r of rows)invalid.add(r.id);continue;}
  for(const r of rows)links.set(r.id,target);
 }
 return {links,invalid};
}
export function refundCandidates(records,refund,{query='',selected='',limit=80}={}){
 const spent=new Map();
 for(const r of records)if(r.id!==refund.id&&r.refundOf&&isRefundInflow(r))spent.set(r.refundOf,(spent.get(r.refundOf)||0)-cents(r.amount));
 const q=query.trim().toLowerCase();
 const eligible=records.filter(r=>canLinkRefund(refund,r)&&cents(r.amount)-(spent.get(r.id)||0)>=-cents(refund.amount));
 const matches=eligible.filter(r=>!q||[r.date,r.category,r.description,r.account,r.amount].join(' ').toLowerCase().includes(q)).sort((a,b)=>b.date.localeCompare(a.date)||b.amount-a.amount);
 const rows=matches.slice(0,limit);
 const current=eligible.find(r=>r.id===selected);
 if(current&&!rows.some(r=>r.id===selected))rows.unshift(current);
 return {rows,total:matches.length};
}
// Reject new invalid links and edits/deletions that would break an existing
// valid link. Imported/concurrent orphan links can be cleared or repaired.
export function validateRefundChange(records,record){
 const before=refundLinks(records);
 const next=records.filter(r=>r.id!==record.id).concat(record);
 const after=refundLinks(next);
 if(!record.deleted&&record.refundOf&&!after.links.has(record.id))throw Error('原支出已失效、币种或日期不符，或累计退款超过原支出；请重新选择或取消关联。');
 for(const [id,target] of before.links)if(target.id===record.id&&!after.links.has(id))throw Error('这笔支出已有退款关联，请先取消或调整相关退款。');
 return record;
}
// Only the statistical view is projected. Cash records, account balances,
// actual transaction dates, investment events and project links stay intact.
export function refundOverviewRecords(records,meta={},resolution=refundLinks(records)){
 if(!resolution.links.size)return records;
 return records.map(r=>{
  const target=resolution.links.get(r.id);
  if(!target)return r;
  return {...r,kind:'支出',date:target.date,tags:tagsOf(target,meta),tagSource:{method:'manual'},_refundActualDate:r.date,_refundOriginalId:target.id};
 });
}
