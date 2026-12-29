import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../finance/core.mjs';
import {createLedgerCache} from '../finance/data-store.mjs';
import {balanceHistory} from '../finance/history.mjs';

const rec=(id, account, currency, amount, extra={})=>({id,version:id,date:'2025-04-19',kind:amount<0?'其它':'支出',category:'测试',description:'测试',account,currency,amount,updatedAt:'2025-04-19T10:00:00Z',orderAt:'2025-04-19T10:00:00Z',source:{file:'test.xlsx',sheet:'2025年04月',row:1},...extra});
const make=()=>({schema:1,records:[rec('u','莫奈卡','USD',10),rec('g','莫奈卡英','GBP',4),rec('f','莫奈卡英','GBP',-2,{refundOf:'g'}),rec('x','另一账户英','GBP',1)],snapshots:[{month:'2025-04',position:'opening',balances:[{account:'莫奈卡($)',currency:'USD',amount:100},{account:'莫奈卡英',currency:'GBP',amount:20},{account:'另一账户英',currency:'GBP',amount:10}]}],meta:{sample:true}});
test('one visible account name, independent currency pockets, unchanged unrelated names and raw input',()=>{
 const l=make(),base=structuredClone(l),state={ledger:l,pending:[],pendingMeta:{}};
 const records=createLedgerCache().get(state).records;
 assert.deepEqual(records.map(x=>[x.account,x.currency]),[['莫奈卡','USD'],['莫奈卡','GBP'],['莫奈卡','GBP'],['另一账户英','GBP']]);
 assert.equal(core.accountKey('莫奈卡英','GBP'),core.accountKey('莫奈卡','GBP'));
 assert.notEqual(core.accountKey('莫奈卡','GBP'),core.accountKey('莫奈卡','USD'));
 const bs=core.accountBalances(l,records,'2025-04');assert.deepEqual(bs.filter(b=>b.currency!=='CNY').map(b=>[b.account,b.currency,b.amount]),[['莫奈卡','USD',90],['莫奈卡','GBP',18],['另一账户英','GBP',9]]);
 assert.deepEqual(balanceHistory(l,records,'day').at(-1).balances,bs);
 assert.deepEqual(l,base);
});
test('existing and offline old versions converge without changing ID, version, currency, amount, source or relationships',()=>{
 const l=make(); const normalized=core.normalizeAccountAliases(l);
 assert.equal(core.normalizeAccountAliases(normalized),normalized);
 assert.equal(normalized.records[1].version,l.records[1].version);
 assert.deepEqual({...normalized.records[1],account:l.records[1].account},l.records[1]);
 assert.equal(normalized.snapshots[0].balances[0].account,'莫奈卡');
 const old=l.records[1],edit={...old,version:'new',description:'补充'};
 const merge=core.mergePending(normalized,[{baseVersion:old.version,record:edit}]);
 assert.equal(merge.conflicts.length,0);assert.equal(merge.ledger.records[1].account,'莫奈卡');assert.equal(merge.ledger.records[1].description,'补充');assert.equal(merge.ledger.records[2].refundOf,'g');
 assert.equal(core.mergePending(merge.ledger,[{baseVersion:old.version,record:edit}]).conflicts.length,0);
 const state={ledger:l,pending:[],pendingMeta:{}};
 assert.equal(core.queueRecord(state,edit,old).pending[0].record.account,'莫奈卡');
 assert.equal(core.queueRecordBatch(state,[{record:edit,old}]).pending[0].record.account,'莫奈卡');
 assert.equal(core.visibleRecords(l,[])[1].account,'莫奈卡');
 assert.ok(core.csv(l.records).includes('"莫奈卡","GBP"'));assert.ok(!core.csv(l.records).includes('"莫奈卡英"'));
});
test('same canonical account and same currency duplicate snapshot cannot silently overwrite',()=>{
 const l=make();l.snapshots[0].balances.push({account:'莫奈卡',currency:'GBP',amount:5});
 assert.throws(()=>core.validateLedger(l),/重复账户和币种/);
});
test('GBP without opening balance remains unknown and never borrows USD opening',()=>{
 const l=make();l.snapshots[0].balances=l.snapshots[0].balances.filter(b=>b.currency!=='GBP');
 const bs=core.accountBalances(l,l.records,'2025-04');
 assert.equal(bs.find(b=>b.account==='莫奈卡'&&b.currency==='USD').amount,90);
 assert.equal(bs.find(b=>b.account==='莫奈卡'&&b.currency==='GBP').amount,null);
});
