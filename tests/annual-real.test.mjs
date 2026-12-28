import test from 'node:test';
import assert from 'node:assert/strict';
import {annualWindow,shanghaiDay,credentials,BOOKS,BOOK_KEYS,ANNUAL_TOKEN_KEY,privateClient,collectAnnual,financeSummary,lifeSummary,timeSummary,learnSummary,localStudySummary,weeklySummary,readTravelNotes} from '../annual/data.mjs';
import {extractFootprint} from '../annual/travel.mjs';
import {promptYear,promptDecision,markViewed,patchState,statusFor,STATE_KEY} from '../annual/prompt-state.mjs';
import {installFxArchive,activeFxArchive} from '../finance/overview-fx.mjs';
const date='2027-01-01',w=annualWindow(2026,date);
const record=(id,date,amount,extra={})=>({id,version:id,date,amount,currency:'CNY',kind:'支出',category:'测试记录',description:'测试说明',account:'现金',updatedAt:date+'T12:00:00Z',...extra});
const ledger={schema:1,records:[
 record('income','2026-01-02',-100,{kind:'收入'}),record('expense','2026-02-01',30),
 record('foreign','2026-03-01',10,{currency:'USD',fxRate:7,account:'美元现金'}),
 record('refund','2026-12-20',-20,{kind:'其他',refundOf:'expense'}),
 record('future','2027-01-02',999),record('deleted','2026-12-20',999,{deleted:true}),
],meta:{},snapshots:[{month:'2025-12',position:'opening',balances:[{account:'现金',currency:'CNY',amount:1000},{account:'美元现金',currency:'USD',amount:0}]}]};
const currencies=['USD','JPY','EUR','GBP','HKD'];
const fx={schema:1,base:'CNY',start:'2025-12-31',asOf:'2026-12-31',currencies,rates:{'2025-12-31':{sourceDate:'2025-12-31',values:{USD:7,JPY:.05,EUR:8,GBP:9,HKD:.9}},'2026-12-31':{sourceDate:'2026-12-30',values:{USD:7.1,JPY:.05,EUR:8,GBP:9,HKD:.9}}}};
const ftime={schema:1,days:{
 '2026-01-03':{type:'work',start:'09:00',end:'19:30',breakMinutes:30,note:'',version:'a'},
 '2026-01-04':{type:'off',breakMinutes:0,note:'',version:'b'},
 '2026-01-05':{type:'work',start:'09:00',breakMinutes:0,note:'',version:'c'},
 '2027-01-01':{type:'work',start:'00:00',end:'12:00',breakMinutes:0,note:'',version:'d'}
}};
const ftasks=[{id:'a',title:'测试',quadrant:'now',completed:true},{id:'b',title:'测试2',quadrant:'plan',completed:true,completedAt:'2026-12-31T23:59:00Z'},{id:'c',title:'测试3',quadrant:'later',completed:true,completedAt:'2026-09-10'}];
const fweekly={reports:[{id:'ai-infra/2026/W01',topic:'ai-infra',date:'2026-01-03',title:'示例甲'},{id:'agent/2026/W02',topic:'agent',date:'2026-01-10',title:'示例乙'},{id:'agent/2027/W01',topic:'agent',date:'2027-01-02',title:'示例丙'}]};
const lifePath='每日复盘/2026/1月/2026-01-03.md';
const SHA='a'.repeat(40),tree='b'.repeat(40);
const flife=[{type:'blob',path:lifePath,sha:SHA,size:120},{type:'blob',path:'饮食记录/2026/1月/2026-01-03.md',sha:SHA,size:20},{type:'blob',path:'年度复盘/2026-12-28-测试.md',sha:SHA,size:100},{type:'blob',path:'每日复盘/2027/1月/2027-01-01.md',sha:SHA,size:100}];
const store=initial=>{const m=new Map(Object.entries(initial||{}));return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const tokens=Object.fromEntries(BOOK_KEYS.map(k=>[k,['SYNTHETIC_ABC']]));
function apiMock({failBook,publicBook,log=[]}={}){
 return async (url,opt)=>{
  const u=new URL(url),[empty,repos,owner,name,...p]=u.pathname.split('/'),repo=owner+'/'+name;
  const book=BOOK_KEYS.find(k=>BOOKS[k].repo.toLowerCase()===repo.toLowerCase());
  assert.equal(u.origin,'https://api.github.com');assert.ok(book,repo);assert.equal(opt.method,'GET');assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
  assert.match(opt.headers.Authorization,/^Bearer SYNTHETIC_/);
  log.push([book,p.join('/'),u.searchParams.get('ref')]);
  const respond=(x,status=200)=>new Response(typeof x==='string'?x:JSON.stringify(x),{status});
  if(book===failBook)return respond({},403);
  if(!p.length)return respond({private:book!==publicBook,full_name:repo,default_branch:'main'});
  if(p[0]==='commits')return respond({sha:SHA,commit:{tree:{sha:tree},committer:{date:'2027-01-01T00:00:00Z'}}});
  if(p[0]==='git')return respond({truncated:false,tree:flife});
  assert.equal(p[0],'contents');assert.equal(u.searchParams.get('ref'),SHA);
  const path=p.slice(1).map(decodeURIComponent).join('/');
  switch(book){
   case 'life':if(path===lifePath)return respond('今天我抵达东京。');return respond({},404);
   case 'finance':if(path.endsWith('/账本.json'))return respond(ledger);if(path.endsWith('/历史汇率.json'))return respond(fx);return respond({},404);
   case 'time':return respond(ftime);
   case 'learn':return respond(ftasks);
   case 'weekly':return respond(fweekly);
  }
 };
}
test('Shanghai year boundary and current-year provisional cutoff',()=>{
 assert.equal(shanghaiDay(new Date('2026-12-31T16:00:00Z')),'2027-01-01');
 assert.equal(promptYear(new Date('2026-12-31T15:59:59Z')),null);
 assert.equal(promptYear(new Date('2026-12-31T16:00:00Z')),2026);
 assert.equal(promptYear(new Date('2027-01-01T16:00:00Z')),null);
 assert.deepEqual(w,{year:2026,from:'2026-01-01',to:'2026-12-31',yearEnd:'2026-12-31',provisional:false});
 assert.equal(annualWindow(2026,'2026-12-31').provisional,true);
 assert.equal(annualWindow(2026,'2026-12-28').to,'2026-12-28');
 assert.throws(()=>annualWindow(2028,date));
});
test('existing and dedicated token read, session-only not available in background tab',()=>{
 const local=store({'lifeledger-token':'old-life',[ANNUAL_TOKEN_KEY]:'annual-remembered'}),session=store({[ANNUAL_TOKEN_KEY]:'annual-session','wl-token':'time-session'});
 assert.deepEqual(credentials({storage:local,session}).life,['annual-session','annual-remembered','old-life']);
 assert.deepEqual(credentials({storage:local,session,persistentOnly:true}).time,['annual-remembered']);
 assert.equal(local.getItem('lifeledger-token'),'old-life');
});
test('private client rejects public or wrong repositories before file reads',async()=>{
 const log=[];await assert.rejects(privateClient('life','SYNTHETIC_ABC',{request:apiMock({publicBook:'life',log})}).tree(),/私有仓库/);
 assert.equal(log.length,1);
});
test('all five actual source schema calculations, immutable private GET only',async()=>{
 const log=[],r=await collectAnnual(2026,{today:date,tokens,request:apiMock({log})});
 assert.equal(r.ready,true);assert.equal(r.hasEvidence,true);assert.equal(r.provisional,false);
 assert.equal(r.sections.life.value.reviewDays,1);assert.equal(r.sections.life.value.mealDays,1);
 assert.equal(r.sections.time.value.minutes,600);assert.equal(r.sections.time.value.incomplete,1);
 assert.equal(r.sections.learn.value.recordedCompletions,1);assert.equal(r.sections.learn.value.hours,null);
 assert.equal(r.sections.weekly.value.published,2);assert.equal(r.sections.weekly.value.agent,1);
 assert.equal(r.sections.finance.value.income,100);assert.equal(r.sections.finance.value.expense,80);assert.equal(r.sections.finance.value.net,20);
 assert.equal(r.sections.finance.value.assetEnd.date,'2026-12-31');
 assert.equal(r.sections.finance.value.assetEnd.fxDates.USD,'2026-12-30');
 assert.equal(r.sections.finance.value.assetEnd.amount,1019);
 assert.equal(log.filter(x=>x[1]==='').length,5);
 assert.equal(JSON.stringify(r).includes('SYNTHETIC_ABC'),false);
});
test('partial and missing data never masquerade as ready',async()=>{
 const r=await collectAnnual(2026,{today:date,tokens:{...tokens,time:[]},request:apiMock({failBook:'weekly'})});
 assert.equal(r.ready,false);assert.equal(r.sections.time.state,'unconnected');assert.equal(r.sections.weekly.state,'failed');
 assert.equal(r.sections.finance.state,'ready');
});
test('untagged historical amounts are not an annual net and finance FX state is restored',()=>{
 const prior=structuredClone(fx);prior.rates['2026-12-31'].values.USD=9;installFxArchive(prior);
 const x=financeSummary({...ledger,records:[...ledger.records,record('old','2026-01-03',15,{kind:'历史净额'})]},fx,null,w);
 assert.equal(x.classifiedOnly,true);assert.equal(x.net,null);assert.equal(x.legacyNet,15);
 assert.equal(activeFxArchive(),prior);installFxArchive(null);
});
test('later valuation aggregate cannot be moved into year-end holdings',()=>{
 const later={schema:1,asOf:'2027-01-04',holdingsAsOf:'2027-01-04',state:'ok',positions:[{platform:'博时',product:'sp500',code:'000001',principal:999,value:888,navDate:'2027-01-04',status:'ok'}]};
 const f=financeSummary(ledger,fx,later,w);
 assert.equal(f.assetEnd.autoAsOf,null);assert.equal(f.assetEnd.amount,1019);
});
test('missing history and undated tasks do not extrapolate; local historical record counted separately',()=>{
 assert.equal(timeSummary({schema:1,days:{}},w).minutes,null);
 assert.equal(timeSummary(ftime,w).months[1],null);
 assert.equal(learnSummary([ftasks[0]],w).recordedCompletions,null);
 assert.equal(localStudySummary([{id:'a',date:'2026-01-02',minutes:30},{id:'a',date:'2026-01-02',minutes:30},{date:'2027-01-01',minutes:100}],w).minutes,30);
 assert.equal(weeklySummary({reports:[]},w).published,0);
});
test('read travel notes pinned and explicit arrival, dedup and cancel handling',async()=>{
 const r=await collectAnnual(2026,{today:date,tokens,request:apiMock()});
 const t=await readTravelNotes(r,{tokens,request:apiMock()});
 assert.equal(t.complete,true);assert.equal(t.notes.length,1);assert.equal(t.curated.length,0);
 const map=extractFootprint([...t.notes,{date:'2026-01-03',path:lifePath,text:'我抵达东京。计划去大阪。原定从东京飞往大阪的航班取消。'},
  {date:'2026-01-04',path:lifePath,text:'今天从东京抵达大阪。'},
  {date:'2026-01-05',path:lifePath,text:'我计划飞往波士顿。昨天抵达上海。'},
  {date:'2026-02-01',path:lifePath,text:'我抵达北京。'},
  {date:'2026-03-01',path:lifePath,text:'原定前往香港的行程取消。'},
 ],2026,{complete:true});
 assert.equal(map.cityCount,3);assert.equal(map.duplicates,1);assert.equal(map.canceled.length,1);
 assert.equal(map.stops[1].connectFromPrevious,true);assert.equal(map.stops[2].connectFromPrevious,false);
 assert.equal(map.unlocatedCanceled.length,1);assert.equal(map.stops.some(x=>x.id==='BO'||x.id==='SA'),false);
});
test('per-ledger shown and cross-ledger visited semantics, TTL and credential change',()=>{
 const s=store(),now=new Date('2027-01-01T01:00:00Z');
 patchState(2026,{fingerprint:'abc',ready:true,checkedAt:now.valueOf(),shown:{life:now.toISOString()}},s);
 const st=statusFor(2026,s);
 assert.equal(promptDecision(st,'abc','life',now.valueOf()),'skip');
 assert.equal(promptDecision(st,'abc','finance',now.valueOf()),'show');
 assert.equal(promptDecision(st,'different','finance',now.valueOf()),'check');
 assert.equal(promptDecision({...st,lease:{book:'life',expiresAt:now.valueOf()+1000}},'abc','finance',now.valueOf()),'wait');
 assert.equal(markViewed({year:2026,to:'2026-12-31',ready:false,provisional:false},s,now),false);
 assert.equal(markViewed({year:2026,to:'2026-12-31',ready:true,provisional:false,hasEvidence:false},s,now),false);
 assert.equal(markViewed({year:2026,to:'2026-12-31',ready:true,provisional:false},s,now),true);
 assert.equal(promptDecision(statusFor(2026,s),'abc','finance',now.valueOf()),'skip');
 assert.equal(s.getItem(STATE_KEY).includes('SYNTHETIC_'),false);
});
