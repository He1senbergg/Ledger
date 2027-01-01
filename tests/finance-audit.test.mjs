import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLedger,mergePending,accountBalances,currencyBalances,queueTransfer,transferParts,resolveTransferConflict,visibleRecords,totals} from '../finance/core.mjs';
import {balanceHistory} from '../finance/history.mjs';
import {convertedBalance} from '../finance/fx.mjs';
import {readLedgerEnvelope} from '../finance/sync-transport.mjs';
const rec=(id,amount,extra={})=>({id,version:id,date:'2026-12-01',amount,currency:'CNY',kind:'支出',category:'测试',description:'测试',account:'现金',updatedAt:'2026-12-01T10:00:00Z',...extra});
const ledger=(records=[],balances=[{account:'现金',currency:'CNY',amount:1000}])=>({schema:1,records,snapshots:[{month:'2026-12',position:'opening',balances}]});
const add=record=>({baseVersion:null,record});
const edit=(old,patch)=>({baseVersion:old.version,record:{...old,...patch,version:old.version+'-new'}});
const remove=old=>edit(old,{deleted:true});
const assertConflict=(initial,ops)=>{const saved=structuredClone(initial),r=mergePending(initial,ops);assert.equal(r.conflicts.length>0,true);assert.deepEqual(r.ledger,saved);assert.equal(r.applied.length,0);};
function transfer(amount,fee=0,version='first'){
 const t={transferGroup:'t',kind:'-',category:'账户转账',date:'2026-12-03'};
 const pair=[rec('t-out',amount,t),rec('t-in',-amount,{...t,account:'中行'})];
 if(fee)pair.push(rec('t-fee',fee,{...t,kind:'支出',category:'手续费'}));
 return pair.map(r=>({...r,version:version+'-'+r.id}));
}
test('expense conversion keeps source and deduplication on the original ID, totals count only the fee',()=>{
 const expense=rec('auto',138,{source:{row:9},importSourceKey:'example',payment:{signal:'sample'},tags:['测试']});
 const s={ledger:ledger([expense]),pending:[]};
 const next=queueTransfer(s,[expense],transfer(130,8));
 const rows=visibleRecords(next.ledger,next.pending),{out,incoming,fee}=transferParts(rows);
 assert.deepEqual([out.id,out.amount,incoming.amount,fee.amount],['auto',130,-130,8]);
 for(const field of ['payment','importSourceKey','source','tags']){
  assert.deepEqual(out[field],expense[field]);assert.equal(incoming[field],undefined);assert.equal(fee[field],undefined);
 }
 assert.equal(totals(rows).expense,8);
 assert.deepEqual(next.pending.map(p=>p.baseVersion),[expense.version,null,null]);
 const remote=mergePending(s.ledger,next.pending);
 assert.equal(remote.conflicts.length,0);
 assert.equal(remote.ledger.records.length,3);
 assert.equal(mergePending(remote.ledger,next.pending).conflicts.length,0);
 assert.deepEqual(s.pending,[]);
});
test('transfer edits retain legacy leg IDs and metadata through fee removal, sync and restoration',()=>{
 const original=transfer(20,1).map((r,i)=>({...r,id:['old-out','old-in','old-fee'][i],extra:i}));
 let state={ledger:ledger(original),pending:[]};
 state=queueTransfer(state,original,transfer(100,0,'edited'));
 const edited=visibleRecords(state.ledger,state.pending);
 assert.deepEqual(edited.map(r=>[r.id,r.amount,r.extra]),[['old-out',100,0],['old-in',-100,1]]);
 const remote=mergePending(state.ledger,state.pending).ledger;
 for(const s of [state,{ledger:remote,pending:[]}]){
  const next=queueTransfer(s,edited,transfer(55,2,'restored'));
  const rows=visibleRecords(next.ledger,next.pending);
  assert.equal(transferParts(rows).fee.id,'old-fee');
  assert.equal(transferParts(rows).fee.extra,2);
  assert.equal(transferParts(rows).fee.amount,2);
  assert.deepEqual(next.pending.map(p=>p.baseVersion),s.ledger.records.map(r=>r.version));
  assert.equal(mergePending(s.ledger,next.pending).conflicts.length,0);
  const gone=queueTransfer(next,rows,[]);
  assert.equal(visibleRecords(gone.ledger,gone.pending).length,0);
 }
});
test('edits reject stale versions, membership changes and invalid conversions atomically',()=>{
 const pair=transfer(50),s={ledger:ledger(pair),pending:[]};
 const next=queueTransfer(s,pair,transfer(60,0,'next'));
 assert.throws(()=>queueTransfer(next,pair,transfer(100)),/修改/);
 assert.throws(()=>queueTransfer({...s,ledger:ledger(transfer(50,1))},pair,[]),/修改/);
 assert.throws(()=>queueTransfer(s,pair,[pair[0]]),/不匹配/);
 const x=rec('x',100),refund=rec('refund',-10,{refundOf:'x',kind:'其它'});
 assert.throws(()=>queueTransfer({...s,ledger:ledger([x,refund])},[x],transfer(100)),/关联/);
 const fx=rec('fx',10,{currency:'USD',fxPurchaseIds:['lot']});
 assert.throws(()=>queueTransfer({...s,ledger:ledger([fx])},[fx],transfer(10)),/购汇/);
 assert.deepEqual(s.pending,[]);
});
test('a concurrent transfer conflict never merges a single leg or leaves the other side queued',()=>{
 const pair=transfer(30),s={ledger:ledger(pair),pending:[]};
 const a=queueTransfer(s,pair,transfer(40,1,'local'));
 const remote=ledger([edit(pair[0],{description:'remote'}).record,pair[1]]);
 assertConflict(remote,a.pending);
 const [conflict]=mergePending(remote,a.pending).conflicts;
 const state={...a,ledger:remote};
 const saved=resolveTransferConflict(state,conflict,'remote');
 assert.deepEqual(saved.pending,[]);
 const chosen=resolveTransferConflict(state,conflict,'local');
 const merged=mergePending(remote,chosen.pending);
 assert.equal(merged.conflicts.length,0);
 assert.deepEqual(merged.ledger.records.map(r=>r.amount),[40,-40,1]);
});
test('choosing a local two-leg edit removes a fee introduced by a conflicting remote edit',()=>{
 const pair=transfer(20),remote=ledger(transfer(30,2,'other'));
 const {pending}=queueTransfer({ledger:ledger(pair),pending:[]},pair,transfer(50,0,'local'));
 const [conflict]=mergePending(remote,pending).conflicts;
 const state=resolveTransferConflict({ledger:remote,pending},conflict,'local');
 const merged=mergePending(remote,state.pending);
 assert.equal(merged.conflicts.length,0);
 assert.deepEqual(visibleRecords(merged.ledger,[]).map(r=>r.amount),[50,-50]);
});
test('unrelated old invalid refund is tolerated, but neither order of concurrent refund and original deletion can introduce a new invalid association',()=>{
 const x=rec('x',100),refund=rec('refund',-50,{refundOf:'x',kind:'其它'}),old=rec('old',-100,{refundOf:'missing',kind:'其它'}),base=ledger([x,old]);
 for(const [first,second] of [[add(refund),remove(x)],[remove(x),add(refund)]]){
  const a=mergePending(base,[first]);assert.equal(a.conflicts.length,0);assertConflict(a.ledger,[second]);
 }
 const r=mergePending(ledger([x,refund,old]),[remove(x),edit(refund,{refundOf:undefined})]);assert.equal(r.conflicts.length,0);assert.equal(r.ledger.records[0].deleted,true);
});
test('FX debit/credit competition and dependent expense links fail atomically in either order; valid complete batch accepted',()=>{
 const debit=rec('debit',700),credit=rec('credit',-100,{kind:'其它',currency:'USD',fxPurchaseDebitIds:['debit']}),expense=rec('expense',10,{currency:'USD',fxPurchaseIds:['credit']});
 const competing=rec('competing',-90,{kind:'其它',currency:'USD',fxPurchaseDebitIds:['debit']});
 const base=ledger([debit]);
 for(const [first,second] of [[add(credit),add(competing)],[add(competing),add(credit)],[add(credit),remove(debit)],[remove(debit),add(credit)]]){
  const a=mergePending(base,[first]);assert.equal(a.conflicts.length,0);assertConflict(a.ledger,[second]);
 }
 const pair=ledger([debit,credit]);for(const [first,second] of [[add(expense),remove(credit)],[remove(credit),add(expense)]]){const a=mergePending(pair,[first]);assert.equal(a.conflicts.length,0);assertConflict(a.ledger,[second]);}
 const r=mergePending(base,[add(expense),add(credit)]);assert.equal(r.conflicts.length,0);
 const cleared=mergePending(ledger([debit,credit,expense]),[remove(debit),remove(credit),edit(expense,{fxPurchaseIds:undefined})]);assert.equal(cleared.conflicts.length,0);
});
test('malformed snapshots rejected at input boundary, remote envelopes rejected before replacing cache',async()=>{
 for(const snapshot of [{month:'2026-12',position:'opening',balances:null},{month:'2026-13',position:'opening',balances:[]},{month:'2026-12',position:'invalid',balances:[]},{month:'2026-12',position:'opening',balances:[{account:'现金',currency:'CNY',amount:Infinity}]},{month:'2026-12',position:'opening',balances:[{account:'现金',currency:'CNY',amount:'7'}]},{month:'2026-12',position:'opening',balances:[{account:' ',currency:'CNY',amount:1}]},{month:'2026-12',position:'opening',balances:[{account:'现金',currency:'BTC',amount:1}]},{month:'2026-12',position:'opening',balances:[{account:'现金',currency:'USD',amount:1},{account:'现金 ($)',currency:'USD',amount:2}]}])assert.throws(()=>validateLedger({...ledger(),snapshots:[snapshot]}),/期初/);
 assert.throws(()=>validateLedger({...ledger(),snapshots:null}),/期初/);assert.doesNotThrow(()=>validateLedger({...ledger(),snapshots:[...ledger().snapshots,{...ledger().snapshots[0],position:'closing'}]}));
 const current=ledger(),bad={...current,snapshots:[{month:'2026-12',position:'opening',balances:null}]};let saved=current;
 await assert.rejects(async()=>{saved=(await readLedgerEnvelope({sha:'a'.repeat(40),encoding:'base64',content:'x'},null,()=>JSON.stringify(bad),validateLedger)).ledger},/期初/);assert.equal(saved,current);
});
test('same name CNY and USD preserved separately in current and daily/month history; unknown account not treated as zero',()=>{
 const records=[rec('c',100),rec('u',50,{currency:'USD'}),rec('missing',40,{account:'新账户',date:'2026-12-02'})];
 const fixture=ledger(records,[{account:'现金',currency:'CNY',amount:1000},{account:'现金 ($)',currency:'USD',amount:500}]);validateLedger(fixture);
 for(const balances of [accountBalances(fixture,records,'2026-12','2026-12-01'),balanceHistory(fixture,records,'day')[0].balances]){
  assert.equal(balances.find(b=>b.currency==='CNY'&&b.account==='现金').amount,900);assert.equal(balances.find(b=>b.currency==='USD'&&b.account==='现金').amount,450);
 }
 const now=accountBalances(fixture,records,'2026-12','2026-12-02'),monthly=balanceHistory(fixture,records,'month').at(-1).balances;
 for(const bs of [now,monthly]){assert.equal(bs.find(b=>b.account==='新账户').amount,null);assert.equal(currencyBalances(bs).find(b=>b.currency==='CNY').amount,null);assert.equal(convertedBalance(currencyBalances(bs),{USD:7}).amount,null);}
});
test('a pre-existing invalid multi-link does not mask a newly invalid target',()=>{
 const x=rec('x',100),refund=rec('refund',-50,{refundOfIds:['missing','x'],kind:'其它'});
 assertConflict(ledger([x,refund]),[remove(x)]);
 const debit=rec('debit',700),credit=rec('credit',-100,{kind:'其它',currency:'USD',fxPurchaseDebitIds:['missing','debit']});
 assertConflict(ledger([debit,credit]),[remove(debit)]);
});
