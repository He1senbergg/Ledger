import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLedger,mergePending,accountBalances,currencyBalances} from '../finance/core.mjs';
import {balanceHistory} from '../finance/history.mjs';
import {convertedBalance} from '../finance/fx.mjs';
import {readLedgerEnvelope} from '../finance/sync-transport.mjs';
const rec=(id,amount,extra={})=>({id,version:id,date:'2026-12-01',amount,currency:'CNY',kind:'支出',category:'测试',description:'测试',account:'现金',updatedAt:'2026-12-01T10:00:00Z',...extra});
const ledger=(records=[],balances=[{account:'现金',currency:'CNY',amount:1000}])=>({schema:1,records,snapshots:[{month:'2026-12',position:'opening',balances}]});
const add=record=>({baseVersion:null,record});
const edit=(old,patch)=>({baseVersion:old.version,record:{...old,...patch,version:old.version+'-new'}});
const remove=old=>edit(old,{deleted:true});
const assertConflict=(initial,ops)=>{const saved=structuredClone(initial),r=mergePending(initial,ops);assert.equal(r.conflicts.length>0,true);assert.deepEqual(r.ledger,saved);assert.equal(r.applied.length,0);};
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
