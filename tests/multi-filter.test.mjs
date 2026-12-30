import test from 'node:test';
import assert from 'node:assert/strict';
import {periodStatistics,scopeOverviewCurrencies} from '../finance/statistics.mjs';
import {overviewFxRecords} from '../finance/overview-fx.mjs';
import {refundOverviewRecords,refundLinks} from '../finance/refunds.mjs';

const record=(id,date,amount,currency,tags,extra={})=>({id,date,kind:'支出',currency,amount,tags,tagSource:{method:'manual'},...extra});
const rows=[
 record('both','2026-12-10',100,'CNY',['饮食','交通']),
 record('travel','2026-12-11',20,'CNY',['旅行']),
 record('one','2026-12-12',10,'USD',['交通'],{fxRate:7}),
 record('excluded','2026-12-12',200,'JPY',['饮食'],{fxRate:.05}),
 record('missing','2026-12-12',10,'EUR',['饮食']),
 record('prior','2026-11-10',60,'CNY',['交通','饮食']),
];
test('multiple tags match any once, retain primary grouping and previous period',()=>{
 const s=periodStatistics(rows,{from:'2026-12-01',to:'2026-12-31',tag:['饮食','交通'],includeEntries:true});
 assert.equal(s.total,100);assert.equal(s.count,1);assert.equal(s.previousTotal,60);
 assert.deepEqual(s.groups.filter(x=>x.count).map(x=>[x.tag,x.amount]),[['饮食',100]]);
 assert.equal(periodStatistics(rows,{from:s.from,to:s.to,tag:[]}).total,120);
 assert.equal(periodStatistics(rows,{from:s.from,to:s.to,tag:'交通'}).total,100);
});
test('currency scope applies before converted aggregation, excluded missing FX cannot block it',()=>{
 const fx=overviewFxRecords(rows,{},{}),scope=scopeOverviewCurrencies(rows,{...fx,rawMissing:fx.missing},['CNY','USD']);
 assert.deepEqual(scope.records.map(r=>r.id),['both','travel','one','prior']);
 assert.deepEqual(scope.fx.missing,[]);
 assert.equal(periodStatistics(scope.fx.records,{from:'2026-12-01',to:'2026-12-31',tag:['饮食','交通']}).total,170);
 assert.equal(scopeOverviewCurrencies(rows,fx,[]).records,rows);
});
test('cross-currency refund attribution follows original expense for selected currency aggregate',()=>{
 const original=record('purchase','2026-12-10',100,'CNY',['饮食']);
 const receipt=record('refund','2026-12-12',-10,'USD',['退款'],{fxRate:7,refundOf:original.id,refundEquivalent:{currency:'CNY',amount:70}});
 const records=[original,receipt],res=refundLinks(records),fx=overviewFxRecords(records,{},{}),stat=refundOverviewRecords(records,{},res);
 const converted=refundOverviewRecords(fx.records,{},res,{convertedView:true});
 const scope=scopeOverviewCurrencies(stat,{...fx,records:converted,rawMissing:fx.missing},['CNY','JPY']);
 assert.equal(scope.fx.records.length,2);
 assert.equal(periodStatistics(scope.fx.records,{from:'2026-12-01',to:'2026-12-31',tag:['饮食']}).total,30);
});
