import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewFxRecords} from '../finance/overview-fx.mjs';
const date='2026-03-01',later='2026-03-02';
const row=(id,amount,currency='USD',extra={})=>({id,date,amount,currency,kind:'支出',category:'演示',description:'',...extra});
const purchase=(id,cny,usd,category='购汇')=>[row(id+'c',cny,'CNY',{category,description:id,kind:'-'}),row(id+'u',-usd,'USD',{category,description:id,kind:'-'})];
const reference={[date]:[null,null,null,null,1/6.5],[later]:[null,null,null,null,1/6.8]};
const project=(ids,rate)=>({fxSource:'manual',items:ids.map(recordId=>({recordId,role:'expense'})),rates:{USD:rate}});
test('overview FX documented precedence: explicit record, unique manual project, same-day purchase, reference',()=>{
 const records=[...purchase('one',700,100),...purchase('two',740,100),row('manual',100,'USD',{fxRate:6.1}),row('project',100),row('purchase',100),row('later',100,'USD',{date:later}),row('cny',42,'CNY')];
 const meta={'project:a':project(['manual','project'],6.3)};
 const result=overviewFxRecords(records,meta,reference);
 const indexed=new Map(result.records.map(x=>[x.id,x]));
 for(const [id,amount,source] of [['manual',610,'record'],['project',630,'project'],['purchase',720,'purchase'],['later',680,'reference']]){
  assert.equal(indexed.get(id).amount,amount);assert.equal(indexed.get(id)._overviewOriginal.source,source);
 }
 assert.equal(indexed.get('cny').amount,42);assert.equal(indexed.get('cny')._overviewOriginal,undefined);
 assert.equal(records.find(x=>x.id==='purchase').amount,100);
});
test('unidentified purchase, conflicting project rates and missing FX do not falsely supply a cost rate',()=>{
 const records=[...purchase('different',700,100,'充值'),row('a',100),row('missing',100,'USD',{date:'2026-03-03'})];
 const result=overviewFxRecords(records,{'project:a':project(['a'],6.1),'project:b':project(['a'],6.2)},reference);
 const a=result.records.find(x=>x.id==='a');
 assert.equal(a.amount,650);assert.equal(a._overviewOriginal.source,'reference');
 assert.deepEqual(result.missing.map(x=>x.id),['missing']);
});
