import test from 'node:test';
import assert from 'node:assert/strict';
import {BOOK_KEYS} from '../annual/credentials.mjs';
import {createCloudClient,CLOUD_REPO,readyForPrompt,LEASE_MS} from '../annual/cloud.mjs';
import {generateAnnual,targetYear,generationPhase} from '../annual/generate-cloud.mjs';
const year=2026,ref='a'.repeat(40);
const report=(phase='preclose')=>({schema:1,year,from:'2026-01-01',to:'2026-12-31',provisional:phase==='preclose',ready:true,hasEvidence:true,generatedAt:'2026-12-31T15:30:00Z',generation:{phase},sections:Object.fromEntries(BOOK_KEYS.map(k=>[k,{state:'ready',source:{ref},value:k==='life'?{review:[],paths:['unrelated.md']}:{} }])),footprint:{complete:true}});
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64');
const statePath=(kind)=>kind==='report'?'reports/2026.json':'state/2026.'+kind+'.json';
function api({existing,viewed=false,publicRepo=false,failDispatch=false,readonly=false,running=false}={}){
 let tick=Date.parse('2027-01-01T00:00:00Z'),n=0,dispatches=0,runs=running?[{status:'in_progress'}]:[],map=new Map(),log=[];
 const save=(path,value)=>{const sha=(++n).toString(16).padStart(40,'0');map.set(path,{value,sha});};
 if(existing)save(statePath('report'),existing);if(viewed)save(statePath('viewed'),{schema:1,year,viewed:true});
 const request=async(url,opt)=>{
  const u=new URL(url),p=u.pathname.replace('/repos/'+CLOUD_REPO,'');
  assert.equal(u.origin,'https://api.github.com');assert.ok(url.startsWith('https://api.github.com/repos/'+CLOUD_REPO));assert.equal(opt.credentials,'omit');assert.equal(opt.cache,'no-store');
  log.push([p,opt.method]);const json=(x,status=200)=>Response.json(x,{status});
  if(p==='')return json({private:!publicRepo,full_name:CLOUD_REPO,default_branch:'main'});
  if(p==='/contents/README.md')return new Response('private');
  if(p.includes('/runs'))return json({workflow_runs:runs});
  if(p.endsWith('/dispatches')){dispatches++;assert.equal(JSON.parse(opt.body).inputs.year,'2026');return new Response(null,{status:failDispatch?503:204});}
  assert.ok(p.startsWith('/contents/'));const k=p.slice('/contents/'.length),old=map.get(k);
  if(opt.method==='GET'){
   if(!old)return json({},404);
   return opt.headers.Accept==='application/vnd.github.raw+json'?json(old.value):json({type:'file',sha:old.sha,encoding:'base64',content:b64(old.value)});
  }
  assert.equal(opt.method,'PUT');if(readonly)return json({},403);
  const body=JSON.parse(opt.body);
  if((old?.sha||undefined)!==(body.sha||undefined))return json({},409);
  save(k,JSON.parse(Buffer.from(body.content,'base64')));
  return json({},201);
 };
 let id=0;return {request,client:()=>createCloudClient(['synthetic'],{request,now:()=>tick,uuid:()=>String(++id)}),advance:ms=>tick+=ms,dispatches:()=>dispatches,save,map,log,runs:x=>{runs=x;}};
}
test('UTC 15:30 December 31 is annual target Shanghai 23:30; delayed Jan 1 still previous year',()=>{
 assert.equal(targetYear('',new Date('2026-12-31T15:30:00Z')),2026);assert.equal(generationPhase(2026,new Date('2026-12-31T15:30:00Z')),'preclose');
 assert.equal(targetYear('',new Date('2026-12-31T16:30:00Z')),2026);assert.equal(generationPhase(2026,new Date('2026-12-31T16:30:00Z')),'closed');
 assert.throws(()=>targetYear('2028',new Date('2027-01-01')));
 assert.equal(readyForPrompt(report(),2026),true);
});
test('five simultaneous independent clients dispatch once despite eventual run visibility',async()=>{
 const m=api();const res=await Promise.all(Array.from({length:5},()=>m.client().requestGeneration(year)));
 assert.equal(m.dispatches(),1);assert.equal(res.filter(x=>x.state==='dispatched').length,1);assert.equal(res.filter(x=>x.state==='queued').length,4);
 assert.equal((await m.client().requestGeneration(year)).state,'queued');
});
test('queued/running job never cancelled or dispatched again',async()=>{
 const m=api({running:true});assert.equal((await m.client().requestGeneration(year)).state,'running');assert.equal(m.dispatches(),0);
});
test('uncertain dispatch retains lease, permits safe retry after expiry; completed report never dispatches',async()=>{
 const m=api({failDispatch:true});await assert.rejects(m.client().requestGeneration(year),/503/);
 assert.equal((await m.client().requestGeneration(year)).state,'queued');assert.equal(m.dispatches(),1);m.advance(LEASE_MS+1);
 await assert.rejects(m.client().requestGeneration(year),/503/);assert.equal(m.dispatches(),2);m.save(statePath('report'),report());
 assert.equal((await m.client().requestGeneration(year)).state,'ready');assert.equal(m.dispatches(),2);
});
test('cloud receipt is independent of report and works across devices; race create-only',async()=>{
 const m=api({existing:report()});assert.equal(await m.client().getViewed(year),false);
 assert.deepEqual(await Promise.all([m.client().markViewed(year),m.client().markViewed(year)]),[true,true]);
 assert.equal(await m.client().getViewed(year),true);
 m.save(statePath('report'),report('closed'));assert.equal(await m.client().getViewed(year),true);
 assert.equal(m.map.get(statePath('viewed')).value.viewed,true);
});
test('public destination rejected and readonly permission cannot falsely set receipt',async()=>{
 const pub=api({publicRepo:true});await assert.rejects(pub.client().getViewed(year),/私有性/);
 assert.equal(pub.log.length,1);const ro=api({readonly:true});assert.equal(await ro.client().markViewed(year),false);assert.equal(await ro.client().getViewed(year),false);
});
test('preclose report generates once, concurrent new-year lookup refreshes once, closed skips',async()=>{
 const m=api({existing:report()});
 const res=await Promise.all(Array.from({length:5},()=>m.client().requestGeneration(year,{refresh:true,autoClose:true})));
 assert.equal(m.dispatches(),1);assert.equal(res.filter(x=>x.state==='dispatched').length,1);
 m.save(statePath('report'),report('closed'));
 assert.equal((await m.client().requestGeneration(year,{refresh:true,autoClose:true})).state,'ready');
});
const refs=async()=>Object.fromEntries(BOOK_KEYS.map(k=>[k,ref]));
test('generator validates source versions, promotes unchanged 23:30 report without recalculation',async()=>{
 const m=api({existing:report()});let computes=0;
 const r=await generateAnnual({year,now:new Date('2026-12-31T16:01:00Z'),tokens:{},cloud:m.client(),refs,collect:async()=>{computes++;throw Error('should skip');},wait:async()=>{}});
 assert.equal(r.state,'saved');assert.equal(r.report.generation.phase,'closed');assert.equal(r.report.provisional,false);assert.equal(computes,0);
 const second=await generateAnnual({year,now:new Date('2026-12-31T16:02:00Z'),tokens:{},cloud:m.client(),refs,collect:async()=>{throw Error('should skip');},wait:async()=>{}});
 assert.equal(second.state,'unchanged');
});
test('generator failure never replaces existing report, retry succeeds and limits private data',async()=>{
 const m=api({existing:report()});const original=m.map.get(statePath('report')).sha;let attempts=0;
 const changed=async()=>({...await refs(),finance:'b'.repeat(40)});
 await assert.rejects(generateAnnual({year,tokens:{},cloud:m.client(),refs:changed,collect:async()=>({ready:false}),wait:async()=>{}}),/preserved/);
 assert.equal(m.map.get(statePath('report')).sha,original);
 const r=await generateAnnual({year,tokens:{},now:new Date('2026-12-31T16:02:00Z'),cloud:m.client(),refs:changed,collect:async()=>{if(++attempts<2)return {ready:false};const r=report('closed');r.sections.finance.source.ref='b'.repeat(40);return r;},wait:async()=>{}});
 assert.equal(r.state,'saved');assert.equal(attempts,2);assert.equal('paths' in r.report.sections.life.value,false);assert.equal(r.report.generation.phase,'closed');
});
