import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewFxRecords,historicalRate,historicalBalanceRates} from '../finance/overview-fx.mjs';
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
 const records=[...purchase('different',700,100,'充值'),row('a',100),row('missing',100,'USD',{date:'2026-03-10'})];
 const result=overviewFxRecords(records,{'project:a':project(['a'],6.1),'project:b':project(['a'],6.2)},reference);
 const a=result.records.find(x=>x.id==='a');
 assert.equal(a.amount,650);assert.equal(a._overviewOriginal.source,'reference');
 assert.deepEqual(result.missing.map(x=>x.id),['missing']);
});

test('historical rates use the nearest prior date without borrowing future or old outage rates',()=>{
 const weekend='2026-03-03';
 assert.deepEqual(historicalRate('USD',weekend,reference),{date:later,rate:6.8});
 assert.equal(historicalRate('USD','2026-02-28',reference),null);
 assert.equal(historicalRate('USD','2026-03-10',reference),null);
 assert.deepEqual(historicalBalanceRates([{currency:'USD'},{currency:'CNY'}],weekend,reference),{rates:{CNY:1,USD:6.8},dates:{USD:later,CNY:weekend}});
 const x=overviewFxRecords([row('weekend',100,'USD',{date:weekend})],{},reference).records[0];
 assert.equal(x.amount,680);assert.equal(x._overviewOriginal.rateDate,later);
});

test('persisted archive uses exact or prior calendar entry, actual source date, and no future rates',async()=>{
 const {readFxArchive,installFxArchive,archiveRate,historicalRate,overviewFxReference}=await import('../finance/overview-fx.mjs');
 const values=USD=>({USD,EUR:8,GBP:9,HKD:.9,JPY:.05});
 const archive={schema:1,base:'CNY',source:'Frankfurter / CFETS',start:'2026-03-06',asOf:'2026-03-09',currencies:['USD','EUR','GBP','HKD','JPY'],rates:{
  '2026-03-06':{sourceDate:'2026-03-06',values:values(7.1)},
  '2026-03-07':{sourceDate:'2026-03-06',values:values(7.1)},
  '2026-03-09':{sourceDate:'2026-03-09',values:values(7.2)},
 }};
 try{
  assert.ok(readFxArchive(archive));
  assert.deepEqual(archiveRate('USD','2026-03-08',archive),{rate:7.1,date:'2026-03-06',archiveDate:'2026-03-07',referenceType:'archive'});
  assert.equal(archiveRate('USD','2026-03-05',archive),null);
  assert.equal(archiveRate('USD','2026-03-27',archive).rate,7.2);
  assert.equal(readFxArchive({...archive,rates:{...archive.rates,'2026-03-07':{sourceDate:'2026-03-08',values:values(7.1)}}}),null);
  installFxArchive(archive);
  assert.equal(historicalRate('USD','2026-03-10',overviewFxReference).rate,7.2);
  const x=overviewFxRecords([row('archive',100,'USD',{date:'2026-03-08'}),row('actual',100,'USD',{date:'2026-03-08',fxRate:6.5})],{},overviewFxReference);
  assert.equal(x.records[0].amount,710);assert.equal(x.records[0]._overviewOriginal.rateDate,'2026-03-06');assert.equal(x.records[0]._overviewOriginal.referenceType,'archive');
  assert.equal(x.records[1].amount,650);assert.deepEqual(x.referenceCounts,{archive:1,fallback:0});
 }finally{installFxArchive(null);}
});

test('explicit FX lots allocate newest remaining first, conserve cost, reuse and fall back only for remainder',async()=>{
 const {fxPurchaseLots,fxPurchaseAllocations,validateFxPurchaseChange}=await import('../finance/overview-fx.mjs');
 const make=(id,d,cny,usd,category='购汇',description=id)=>[
  row(id+'c',cny,'CNY',{date:d,category,description,kind:'支出'}),
  row(id+'u',-usd,'USD',{date:d,category,description,kind:'支出'}),
 ];
 const a=make('old','2026-03-01',700,100),b=make('new','2026-03-02',24.48,3.64,'ChatGPT','购汇美元3.64刀');
 const first=row('first',100,'USD',{date:'2026-03-03',fxPurchaseIds:['oldu','newu'],orderAt:'2026-03-03T08:00:00Z'});
 const second=row('second',10,'USD',{date:'2026-03-04',fxPurchaseIds:['newu','oldu'],fxRate:6.5});
 const rows=[...a,...b,second,first];
 assert.equal(fxPurchaseLots(rows).size,2);
 const x=fxPurchaseAllocations(rows);
 assert.deepEqual(x.links.get('first').allocations.map(x=>[x.id,x.foreign]),[['newu',364],['oldu',9636]]);
 assert.equal(x.links.get('second').allocations[0].foreign,364);assert.equal(x.links.get('second').unallocated,636);
 assert.equal(x.used.get('oldu'),10000);assert.equal(x.used.get('newu'),364);
 assert.deepEqual(fxPurchaseAllocations([...rows].reverse()).links,x.links);
 const y=overviewFxRecords(rows,{},reference).records.find(r=>r.id==='second');
 assert.equal(y.amount,66.82);assert.equal(y._overviewOriginal.remainderSource,'record');
 const unlinked=overviewFxRecords([...a,row('unlinked',100,'USD',{date:'2026-03-01'})],{},reference).records.find(r=>r.id==='unlinked');
 assert.equal(unlinked._overviewOriginal.allocation,undefined);
 assert.throws(()=>validateFxPurchaseChange(rows,{...a[0],deleted:true}),/失效/);
 const early={...first,date:'2026-03-01'};assert.throws(()=>validateFxPurchaseChange(rows,early),/日期/);
 assert.doesNotThrow(()=>validateFxPurchaseChange(rows,{...early,fxPurchaseIncludeLater:true}));
 assert.throws(()=>validateFxPurchaseChange(rows,{...first,currency:'JPY'}),/币种/);
 const ambiguous=[...b,{...b[1],id:'copy'}];assert.equal(fxPurchaseLots(ambiguous).size,0);
 const sameDay=[...a,...b,{...first,id:'priority',orderAt:'2026-03-03T09:00:00Z'},first];
 assert.equal(fxPurchaseAllocations(sameDay).links.get('priority').unallocated,9636);
 assert.equal(fxPurchaseAllocations(sameDay).links.get('first').unallocated,0);
});

test('explicit differing notes pair only a unique matching foreign credit',async()=>{
 const {fxPurchaseLots}=await import('../finance/overview-fx.mjs');
 const a=row('debit',3343,'CNY',{category:'美国旅游',description:'购汇500美元',kind:'-'});
 const b=row('credit',-500,'USD',{category:'美国旅游',description:'500美元转莫奈卡',kind:'-'});
 assert.equal(fxPurchaseLots([a,b]).get('credit').cost,334300);
 assert.equal(fxPurchaseLots([a,b,{...b,id:'other'}]).size,0);
 assert.equal(fxPurchaseLots([a,b,{...a,id:'debit2'}]).size,0);
 assert.equal(fxPurchaseLots([a,{...b,currency:'JPY'}]).size,0);
});

test('explicit imported debit links are exact and preserve legacy net record type',async()=>{
 const {fxPurchaseLots,fxPurchaseAllocations,validateFxPurchaseChange,fxPurchaseTargetIds}=await import('../finance/overview-fx.mjs');
 const {validateRecord}=await import('../finance/core.mjs');
 const legacy={kind:'历史净额',source:{file:'synthetic.xlsx',row:1},version:'1',account:'cash'};
 const debit=row('debit',72,'CNY',{...legacy,description:'买入',date:'2026-03-01'});
 const credit=row('credit',-10,'USD',{...legacy,description:'转入',fxPurchaseDebitIds:['debit']});
 const old=row('old',7,'USD',{...legacy,date:'2026-03-02',legacyFxPurchaseIds:['credit']});
 const modern=row('modern',5,'USD',{version:'1',account:'cash',date:'2026-03-03',fxPurchaseIds:['credit'],fxRate:6.5});
 const rows=[modern,old,debit,credit];
 for(const r of rows)assert.doesNotThrow(()=>validateRecord(r));
 const x=fxPurchaseAllocations(rows);
 assert.equal(x.lots.get('credit').rate,7.2);
 assert.equal(x.links.get('old').cny,5040);
 assert.equal(x.links.get('modern').unallocated,200);
 assert.equal(x.links.get('modern').cny,2160);
 assert.deepEqual(fxPurchaseTargetIds(old),['credit']);
 const converted=overviewFxRecords(rows,{},reference).records.find(r=>r.id==='old');
 assert.equal(converted.kind,'历史净额');assert.equal(converted.amount,50.4);
 assert.throws(()=>validateFxPurchaseChange(rows,{...debit,deleted:true}),/失效/);
 assert.equal(fxPurchaseLots([...rows,{...credit,id:'dup'}]).size,0);
 assert.equal(fxPurchaseLots([credit,{...debit,date:'2026-03-02'}]).size,0);
 assert.throws(()=>validateRecord({...old,fxPurchaseIds:['credit']}),/购汇关联/);
 assert.throws(()=>validateRecord({...old,source:undefined}),/历史购汇关联/);
 assert.throws(()=>validateRecord({...old,legacyFxPurchaseIds:['old']}),/历史购汇关联/);
});

test('CFETS supplement validates the same provider, full currency set, date and direction',async()=>{
 const {fetchCfetsSeries}=await import('../finance/overview-fx.mjs');
 const codes=['EUR','GBP','HKD','JPY','USD'],calls=[];
 const request=async url=>{
  const u=new URL(url),c=u.searchParams.get('base');calls.push(c);
  assert.equal(u.pathname,'/v2/providers/cfets/rates');assert.equal(u.searchParams.get('quotes'),'CNY');
  return {ok:true,json:async()=>[{base:c,quote:'CNY',date:'2026-12-25',rate:c==='JPY'?0.041342:7}]};
 };
 const s=await fetchCfetsSeries('2026-12-20','2026-12-27',request);
 assert.deepEqual(calls.sort(),codes);assert.equal(s['2026-12-25'].JPY,.041342);
 for(const bad of ['2026-12-28','2026-12-26']){
  await assert.rejects(fetchCfetsSeries('2026-12-20','2026-12-27',async url=>{
   const c=new URL(url).searchParams.get('base');
   return {ok:true,json:async()=>[{base:c,quote:'CNY',date:c==='JPY'?bad:'2026-12-25',rate:1}]};
  }));
 }
});
const fxValues=JPY=>({EUR:7.16,GBP:8.55,HKD:.85,JPY,USD:6.7});
const fxFriday={schema:1,base:'CNY',source:'Frankfurter / CFETS',start:'2026-12-25',asOf:'2026-12-25',currencies:['EUR','GBP','HKD','JPY','USD'],rates:{'2026-12-25':{sourceDate:'2026-12-25',values:fxValues(.041342)}}};
test('missing-day dispatch dedup and explicit source-day as-of values',async()=>{
 const {shouldRequestFx,needsDailyFx,installFxArchive,overviewFxReference,newestFxArchive}=await import('../finance/overview-fx.mjs');
 const {convertedBalance}=await import('../finance/fx.mjs');
 const now=1_000_000,today='2026-12-27';
 const sunday={...fxFriday,asOf:today,rates:{...fxFriday.rates,[today]:fxFriday.rates['2026-12-25']}};
 assert.equal(shouldRequestFx(today,fxFriday,null,now),true);
 assert.equal(shouldRequestFx(today,fxFriday,{day:today,at:now-100,phase:'daytime'},now),false);
 assert.equal(shouldRequestFx(today,fxFriday,{day:today,at:now-600000,phase:'daytime'},now),true);
 assert.equal(shouldRequestFx(today,sunday,null,now),false);
  const monday='2026-12-28',early={...sunday,asOf:monday,rates:{...sunday.rates,[monday]:fxFriday.rates['2026-12-25']},lastCheck:{day:monday,phase:'early',state:'carried'}};
  assert.equal(needsDailyFx(monday,early,'early'),false);
  assert.equal(needsDailyFx(monday,early,'daytime'),true);
  assert.equal(shouldRequestFx(monday,early,{day:monday,at:now,phase:'early'},now,600000,'daytime'),true);
  const checked={...early,lastCheck:{...early.lastCheck,phase:'daytime'}};
  assert.equal(needsDailyFx(monday,checked,'daytime'),false);
  const published={...checked,rates:{...checked.rates,[monday]:{sourceDate:monday,values:fxValues(.0415)}}};
  assert.equal(needsDailyFx(monday,published,'daytime'),false);
 assert.equal(newestFxArchive(sunday,fxFriday),sunday);
 try{
  installFxArchive(sunday);
  const items=[{currency:'CNY',amount:499587},{currency:'JPY',amount:10000}];
  const q=historicalBalanceRates(items,today,overviewFxReference);
  assert.equal(convertedBalance(items,q.rates).amount,500000.42);
  const x=overviewFxRecords([row('actual',100,'JPY',{date:today,fxRate:.05})],{},overviewFxReference);
  assert.equal(x.records[0].amount,5);
 }finally{installFxArchive(null);}
});
