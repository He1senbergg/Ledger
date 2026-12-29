import test from 'node:test';
import {overviewStops} from '../atlas/overview.mjs';
import assert from 'node:assert/strict';
import {loadAtlas,saveVisit,removeVisit,saveRoute} from '../atlas/data.mjs';
import {ANNUAL_TOKEN_KEY} from '../annual/credentials.mjs';
import {createCloudClient,CLOUD_REPO} from '../annual/cloud.mjs';

const point={name:'测试山',lat:12.3456,lon:34.5678,kind:'mountain',country:'测试地区'};
const route='atlas/visits.json';
function fixture({connected=true}={}){
 const stored=new Map(),files=new Map(),writes=[];
 const api={stored,files,writes,public:false,denied:false,conflict:null};
 const storage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)};
 if(connected)stored.set(ANNUAL_TOKEN_KEY,'synthetic');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
 globalThis.location={search:''};
 let rev=0;
 api.set=(key,value)=>files.set(key,{sha:String(++rev).padStart(40,'0'),value});
 globalThis.fetch=async(url,options)=>{
  const {origin,pathname}=new URL(url);
  assert.equal(origin,'https://api.github.com');
  assert.equal(options.headers.Authorization,'Bearer synthetic');
  const base='/repos/'+CLOUD_REPO;
  if(pathname===base)return Response.json({full_name:CLOUD_REPO,default_branch:'main',private:!api.public});
  assert.ok(pathname.startsWith(base+'/contents/'));
  const key=pathname.slice((base+'/contents/').length);
  if(key==='README.md')return new Response('private');
  if(['narratives','reports'].includes(key)){
   return Response.json([...files.keys()].filter(k=>k.startsWith(key+'/')).map(k=>({name:k.split('/')[1],type:'file'})));
  }
  if(options.method==='PUT'){
   writes.push(key);
   if(api.denied)return Response.json({}, {status:403});
   if(api.conflict){api.conflict();api.conflict=null;}
   const body=JSON.parse(options.body);
   if(body.sha!==files.get(key)?.sha)return Response.json({}, {status:409});
   api.set(key,JSON.parse(Buffer.from(body.content,'base64')));
   return Response.json({}, {status:201});
  }
  const file=files.get(key);
  if(!file)return Response.json({}, {status:404});
  return options.headers.Accept.endsWith('raw+json')?Response.json(file.value):
   Response.json({type:'file',encoding:'base64',sha:file.sha,content:Buffer.from(JSON.stringify(file.value)).toString('base64')});
 };
 return api;
}

function narrative(year){
 const stops=['02-01','09-02'].map(date=>({...point,id:'M',date:year+'-'+date,tripId:'daytrip'}));
 return {schema:1,year,title:'测试',author:'test',subtitle:'test',asOf:year+'-12-01',opening:['test'],
  chapters:['life','time','finance','learn','weekly'].map(view=>({view,heading:'test',paragraphs:['test']})),
  closing:{heading:'test',paragraphs:['test']},slides:Array(2).fill({title:'test',heading:'test',text:'test'}),notes:['test'],
  footprint:{year,stops,canceled:[{from:point,to:{...point,name:'取消'},date:year+'-05-01',
   tripId:'daytrip',transport:'plane',flight:'DEMO',note:'改签'}]}};
}

test('all years and repeated stops survive, while edits only affect manual visits',async()=>{
 const api=fixture();
 api.set('narratives/2026.json',narrative(2026));
 api.set('narratives/2012.json',narrative(2012));
 const {visits,storageMode,canceled}=await loadAtlas();
 assert.equal(storageMode,'cloud');
 assert.deepEqual(canceled.map(v=>[v.tripId,v.flight,v.note]).sort(),[
  ['2012:daytrip','DEMO','改签'],['2026:daytrip','DEMO','改签']
 ]);
 assert.deepEqual(visits.map(v=>v.date),['2012-02-01','2012-09-02','2026-02-01','2026-09-02']);
 assert.equal(new Set(visits.map(v=>v.uid)).size,4);
 await assert.rejects(removeVisit(visits[0].uid),/只能修改手动/);
 const uid=await saveVisit({...point,date:'2015-03'});
 const repeated=(await loadAtlas()).visits;
 assert.deepEqual(repeated.map(v=>v.id),['M','M','M','M','M']);
 assert.equal(repeated[2].uid,uid);
 await saveVisit({...repeated[2],date:'2015-03-26',evidence:'山顶的风'});
 assert.equal((await loadAtlas()).visits[2].evidence,'山顶的风');
 await removeVisit(uid);
 assert.deepEqual((await loadAtlas()).visits,visits);
 assert.deepEqual(api.writes,[route,route,route]);
});

test('unknown dates and partial dates stay local across a later connection',async()=>{
 const api=fixture({connected:false});
 const local=await loadAtlas();
 assert.equal(local.storageMode,'local');
 assert.match(local.warning,/此浏览器/);
 for(const date of ['','1980','2000-02','2000-02-29'])await saveVisit({...point,date});
 for(const date of ['1980-13','2001-02-29','2000-00-01','2000-01-00','today'])await assert.rejects(saveVisit({...point,date}),/日期/);
 await assert.rejects(saveVisit({...point,lon:181}),/经度/);
 api.stored.set(ANNUAL_TOKEN_KEY,'synthetic');
 const {visits,warning}=await loadAtlas();
 assert.match(warning,/4 条本机/);
 assert.deepEqual(visits.map(v=>v.date),['','1980','2000-02','2000-02-29']);
 await removeVisit(visits[0].uid);
 await saveVisit({...point,date:'1990'});
 assert.deepEqual(api.files.get(route).value.visits.map(v=>v.date),['1990']);
 assert.deepEqual((await loadAtlas()).visits.map(v=>v.date),['1980','1990','2000-02','2000-02-29']);
});

test('report-only years skip cancellations and do not invent travel across an intervening point',async()=>{
 const api=fixture();
 const section={state:'ready',source:{ref:'a'.repeat(40)},value:{}};
 const stops=narrative(2026).footprint.stops;
 stops[1].connectFromPrevious=true;
 api.set('reports/2026.json',{schema:1,year:2026,from:'2026-01-01',to:'2026-12-31',ready:true,
  generatedAt:'2026-12-31T12:00:00Z',hasEvidence:true,footprint:{year:2026,stops},
  sections:{life:section,finance:section,time:section,learn:section,weekly:section}});
 assert.deepEqual((await loadAtlas()).visits.map(v=>v.connectFromPrevious),[false,true]);
 await saveVisit({...point,name:'独立行程',date:'2026-03-01'});
 assert.deepEqual((await loadAtlas()).visits.map(v=>v.connectFromPrevious),[false,false,false]);
 stops.splice(1,0,{...point,date:'2026-04-04',id:'C',status:'canceled'});
 assert.deepEqual((await loadAtlas()).visits.map(v=>v.name),['测试山','独立行程','测试山']);
});

test('retry an independent append, reject a stale edit to the same visit',async()=>{
 const api=fixture();
 await loadAtlas();
 api.conflict=()=>api.set(route,{schema:1,visits:[{...point,uid:'cloud:another',date:'1991'}]});
 await saveVisit({...point,date:'1999'});
 const {visits}=await loadAtlas();
 assert.deepEqual(visits.map(v=>v.date),['1991','1999']);
 const newer=structuredClone(api.files.get(route).value);
 newer.visits[1].date='1998';
 api.set(route,newer);
 await assert.rejects(saveVisit({...visits[1],date:'1997'}),/别处修改/);
 await assert.rejects(removeVisit(visits[1].uid),/别处修改/);
 assert.deepEqual((await loadAtlas()).visits.map(v=>v.date),['1991','1998']);
});

test('readonly, damaged and public destinations cannot silently accept edits',async()=>{
 const api=fixture();
 api.public=true;
 assert.equal((await loadAtlas()).storageMode,'unavailable');
 await assert.rejects(saveVisit(point),/连接/);
 api.public=false;
 api.set(route,{schema:2,visits:[]});
 assert.equal((await loadAtlas()).storageMode,'unavailable');
 await assert.rejects(saveVisit(point),/连接/);
 api.files.clear();
 location.search='?readonly=1';
 assert.equal((await loadAtlas()).storageMode,'readonly');
 await assert.rejects(saveVisit(point),/只读/);
 assert.deepEqual(api.writes,[]);
 location.search='';
 api.denied=true;
 await loadAtlas();
 await assert.rejects(saveVisit(point),/写入权限/);
 assert.equal(api.files.has(route),false);
});

test('private editions are optional, read-only and bounded',async()=>{
 const api=fixture(),client=createCloudClient(['synthetic']);
 assert.equal(await client.getEdition(2026),null);
 api.set('editions/2026.json',{title:'私有版本'});
 assert.deepEqual(await client.getEdition(2026),{title:'私有版本'});
 api.set('editions/2026.json',{title:'a'.repeat(100000)});
 await assert.rejects(client.getEdition(2026),/过大/);
 await assert.rejects(client.getEdition('../'),/无效年度/);
 assert.deepEqual(api.writes,[]);
});

test('manual routes preserve order, dates and transport, even offline',async()=>{
 const api=fixture({connected:false});
 await loadAtlas();
 const draft={title:'Test trip',stops:[{...point,name:'Start',date:'2020'},{...point,name:'Middle',overviewName:'Area',date:'',transportFromPrevious:'walk'},{...point,name:'End',date:'2020-05',transportFromPrevious:'emu'}]};
 const id=await saveRoute(draft);
 const {visits}=await loadAtlas();
 assert.deepEqual(visits.map(v=>v.name),['Start','Middle','End']);
 assert.equal(visits[1].overviewName,'Area');
 assert.deepEqual(visits.map(v=>v.transportFromPrevious),['','walk','emu']);
 await saveRoute({...draft,id},true);
 assert.equal((await loadAtlas()).visits.length,0);
 assert.deepEqual(api.writes,[]);
});

test('a concurrent itinerary edit is preserved and an explicit restore only removes the override',async()=>{
 const api=fixture();
 api.set('narratives/2026.json',narrative(2026));
 const {visits}=await loadAtlas();
 const draft={id:visits[0].tripId,title:'Trip A',stops:[visits[1],visits[0]]};
 await saveRoute(draft);
 const newer=structuredClone(api.files.get(route).value);
 newer.routes[0].stops[0].name='Different';
 api.set(route,newer);
 await assert.rejects(saveRoute(draft),/别处修改/);
 assert.equal((await loadAtlas()).visits[0].name,'Different');
 await saveRoute(draft,true);
 assert.deepEqual((await loadAtlas()).visits,visits);
 assert.ok(api.writes.every(k=>k===route));
});

test('overview groups local hops and airport labels while retaining true visits',()=>{
 const source=[
  ['City','city',0,'',''],['Hill','city',.31,'Area','train'],
  ['Museum','place',.33,'Area','walk'],['Junction站','transit',.19,'','train'],
  ['City机场','transit',.15,'City','metro'],['Next','transit',5,'','plane']
 ].map(([name,kind,lon,overviewName,transportFromPrevious],i)=>Object.freeze({
  name,kind,lon,overviewName,transportFromPrevious,lat:32,tripId:'one',id:i,connectFromPrevious:i>0
 }));
 const groups=new Map();
 overviewStops([{...source[0],name:'Previous'}],groups);
 const view=overviewStops(source,groups);
 assert.equal(view.length,source.length);
 assert.equal(view[2].localHop,true);
 assert.equal(view[2].legLabel,'Area');
 assert.deepEqual(view[3].connection,[2,4]);
 assert.deepEqual(view[4].connection,[2,4]);
 assert.equal(view[3].legLabel,'Area → City');
 assert.equal(view[4].legLabel,'Area → City');
 assert.equal(view[4].lon,.15);
 assert.equal(view[4].anchor,source[0]);
 assert.equal(view[4].original.lon,.15);
 assert.equal(view[5].legLabel,'City → Next');
 assert.deepEqual(view.map(v=>v.original),source);
 assert.equal(overviewStops([{...source[1],lon:10}],groups)[0].anchor.lon,10);
 assert.equal(overviewStops([source[1],{...source[2],tripId:'two'}])[1].localHop,undefined);
});

test('pass-through points shape the route without becoming destinations in either view',()=>{
 const route=['city','pass','pass','city'].map((kind,i)=>Object.freeze({
  id:i,name:'ABCD'[i],lat:30,lon:120+i,tripId:'demo',kind,connectFromPrevious:i>0
 }));
 for(const summary of [true,false]){
  const view=overviewStops(route,new Map(),summary);
  for(const v of view.slice(1)){
   assert.deepEqual(v.connection,[0,3]);
   assert.equal(v.legLabel,'A → D');
   assert.equal(v.via,'B、C');
  }
  const broken=overviewStops([...route.slice(0,2),{...route[3],tripId:'other'}],new Map(),summary);
  assert.equal(broken[1].legLabel,'途经 B');
  assert.equal(broken[2].legLabel,undefined);
 }
});
