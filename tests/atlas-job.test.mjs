import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInThisContext} from 'node:vm';
import {createJob,validateJob,windowsBitrate} from '../atlas/render-job.mjs';
import {initJob,readJob} from '../tools/atlas-win/job.mjs';
import {overviewStops} from '../atlas/overview.mjs';
import {fixture} from '../tools/atlas-win/benchmark-140.cjs';

const opts={width:3840,height:2160,logicalWidth:1280,fps:120,token:'secret'};
function scene(lit=true){
 const visit={id:'secret-a',tripId:'secret-trip',kind:'city',date:'2025-12-31',country:'中国',
  name:'上海',lat:31.2304,lon:121.4737,title:'secret-title',path:'../../secret',evidence:'secret-memo'};
 const groups=new Map();
 const past=overviewStops([visit,{...visit,id:'secret-other',name:'东京',lat:35.6762,lon:139.6503,country:'日本'}],groups);
 const stops=overviewStops([{...visit,carry:true},{...visit,date:'2026-01-01',id:'secret-b',name:'杭州东站',
  lat:30.2741,lon:120.1551,overviewName:'杭州',transportFromPrevious:'highspeed',connectFromPrevious:true,confirmed:true}],groups);
 return {f:{stops,canceled:[{name:'secret'}]},client:{lit,summary:true,past,token:'secret'}};
}

test('job keeps only route fields, shared anchors and visible history',()=>{
 const job=createJob(scene(),opts);
 assert.doesNotMatch(JSON.stringify(job),/secret|2025-|2026-|token|path|title|evidence|canceled/);
 assert.deepEqual(job.stops.map(v=>[v.id,v.tripId,v.date,v.carry]),[[1,1,'2025',true],[2,1,'2026',false]]);
 assert.deepEqual(job.past.map(v=>v.name),['上海','东京']);
 assert.deepEqual(createJob(scene(false),opts).past.map(v=>v.name),['上海']);
});

test('Windows jobs keep codec choice and default to AVC for earlier files',()=>{
 const legacy=createJob(scene(),opts);
 assert.equal(legacy.options.codec,'avc');
 delete legacy.options.codec;
 assert.equal(validateJob(legacy).options.codec,'avc');
 for(const codec of ['avc','avc-fast','hevc','av1','av1-fast']){
  const job=createJob(scene(),{...opts,codec});
  const decoded=validateJob(JSON.parse(JSON.stringify(job)));
  assert.equal(decoded.options.codec,codec);
  assert.equal(windowsBitrate(decoded.options),codec==='av1-fast'?400000000:['avc-fast','av1'].includes(codec)?238878720:159252480);
 }
 for(const codec of [null,'','auto','h264','../av1',['avc'],{},42]){
  assert.throws(()=>validateJob({...legacy,options:{...legacy.options,codec}}),/任务编码格式无效/);
 }
 assert.throws(()=>validateJob({...legacy,options:{...legacy.options,bitrate:1}}),/任务格式不正确/);
});

test('unexpected keys, paths, scripts and invalid parameters are rejected',async()=>{
 for(const change of [
  j=>j.schema=2,j=>j.options.output='../file.mp4',j=>j.options.logicalWidth=Infinity,j=>j.options.fps=99,
  j=>j.options.height=3840,j=>j.options.width=3839,j=>j.stops=[],j=>j.past[0].lat=-95,j=>j.stops[0].id='__proto__',
  j=>j.stops[0].url='https://invalid.test',j=>j.stops[0].country='../path',j=>j.stops[0].name='<script>',
  j=>j.stops[1].transportFromPrevious='javascript:',j=>j.past[1].overviewName='github_pat_mock'
 ]){
  const job=createJob(scene(),opts);
  change(job);
  assert.throws(()=>validateJob(job),/任务|视频规格/);
 }
 for(const path of ['test.json','../test.atlas-job','//remote/test.atlas-job','C:\\file:stream.atlas-job']){
  await assert.rejects(readJob(path),/请选择本机/);
 }
});

test('offline job uses the globe clock, grouped names and packaged city boundaries',async()=>{
 const canvas={addEventListener(){},getContext:()=>({}),getBoundingClientRect:()=>({width:0,height:0})};
 Object.assign(globalThis,{
  window:globalThis,document:{addEventListener(){},getElementById:()=>canvas,currentScript:{src:'file:///annual/globe.js'}},
  Image:class{set src(_){this.onload();}},ResizeObserver:class{observe(){}},requestAnimationFrame:()=>0
 });
 for(const file of ['annual/real-bridge.js','annual/land.js','annual/terrain-hires/index.js','atlas/terrain/index.js','annual/globe.js']){
  runInThisContext(await readFile(new URL('../'+file,import.meta.url),'utf8'),{filename:file});
 }
 const dir=await mkdtemp(join(tmpdir(),'atlas-job-')),path=join(dir,'route.atlas-job');
 try{
  const legacy=createJob(scene(),opts);
  delete legacy.options.codec;
  await writeFile(path,JSON.stringify(legacy),{flag:'wx'});
  const job=await readJob(path);
  assert.equal(job.options.codec,'avc');
  const state=await initJob(job);
  assert.equal(state.client.paint.regionsReady(),true);
  assert.equal(state.f.stops[0].anchor,state.client.past[0].anchor);
  assert.equal(state.f.stops[1].name,'杭州');
  assert.equal(state.f.stops[1].legLabel,'上海 → 杭州');
  assert.equal(globeExportLength(job.options)*120,674);
  let count;
  state.client.regionCount=x=>count=x;
  state.client.paint.refreshCount();
  assert.deepEqual(count,{cities:1,countries:1,unmatched:0,countryOnly:0});
  const sample=validateJob(fixture('av1-fast'));
  await initJob(sample);
  assert.equal(globeExportLength(sample.options)*120,16800);
  await writeFile(path,'{"secret":');
  await assert.rejects(readJob(path),{message:'无法解析任务文件，请从 Atlas 重新下载。'});
 }finally{
  await unlink(path);
  await rmdir(dir);
 }
});
