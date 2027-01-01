import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {nvenc} from './main.mjs';
import {renderVideo} from './parallel.mjs';
import {videoPipe} from './pipe.mjs';

// Each job uses its own JS global scope, just like Atlas.exe.
const [runtime,mode,file]=process.argv.slice(2);
if(!runtime)throw Error('Usage: node tools/atlas-win/test-parallel.mjs <runtime directory>');
if(!mode){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-order-'));
  const output=path.join(dir,'test.mp4');
  try{
    for(const test of ['open','cancel','fallback','even','odd']){
      const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),runtime,test,output],
        {timeout:45000,windowsHide:true,encoding:'utf8'});
      if(result.error)throw result.error;
      assert.equal(result.status,0,result.stdout+result.stderr);
      console.log(test,result.stdout.trim().split('\n').at(-1));
      fs.rmSync(output,{force:true});
    }
  }finally{
    fs.rmSync(output,{force:true});
    fs.rmdirSync(dir);
  }
}else{
  const options={width:3840,height:2160,logicalWidth:1280,fps:120,codec:'av1'};
  const stops=[{id:1,name:'上海',lat:31.2304,lon:121.4737},{id:2,name:'杭州',lat:30.2741,lon:120.1551}];
  if(mode==='odd')stops.push({id:3,name:'大阪',lat:34.6937,lon:135.5023});
  const job={schema:1,options,summary:true,lit:true,past:[],stops:stops.map((p,i)=>({
    ...p,tripId:1,overviewName:'',kind:'city',date:'2026',country:i===2?'日本':'中国',carry:false,
    confirmed:!!i,connectFromPrevious:!!i,transportFromPrevious:i?'highspeed':''
  }))};
  const controller=new AbortController();
  const pipe=await videoPipe(file,options);
  let frames=0,last=0;
  try{
    const sink=nvenc(path.resolve(runtime),pipe.writer,options,(n,total)=>{
      assert.equal(n,last?last+(mode==='fallback'?1:2):1);
      last=n;
      frames=total;
      if(mode==='cancel'&&n>=13)controller.abort();
    });
    if(mode==='open')sink.open=()=>{throw Error('setup failed');};
    if(mode==='fallback')sink.share=()=>0;
    const run=renderVideo(job,path.resolve(runtime),sink,controller.signal);
    if(mode==='open')await assert.rejects(run,/setup failed/);
    else if(mode==='cancel')await assert.rejects(run,{name:'AbortError'});
    else{
      await run;
      await pipe.finish(frames);
      if(mode==='fallback')assert.equal(last,frames);
      else assert.equal(frames%2,mode==='odd'?1:0);
    }
    console.log('PASS',last,frames);
  }finally{await pipe.finish();}
}
