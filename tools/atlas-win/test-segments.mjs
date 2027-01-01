import assert from 'node:assert/strict';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fixture} from './benchmark-140.cjs';
import {segmented} from './segment.mjs';

const job=fixture('av1-fast');
job.stops.length=11;
const dir=await mkdtemp(path.join(os.tmpdir(),'atlas-groups-'));
try{
  const file=path.join(dir,'sample.mp4');
  const controller=new AbortController();
  const run=(progress)=>segmented(job,file,2,progress,controller.signal);
  let progress=0;
  await assert.rejects(run(n=>{
    progress=n;
    if(n===127)controller.abort();
  }),{name:'AbortError'});
  assert.equal(progress,127);
  const bytes=(await stat(file)).size;
  await assert.rejects(segmented(job,file,2,()=>{},new AbortController().signal),{code:'EEXIST'});
  assert.equal((await stat(file)).size,bytes);
  console.log('Segment cancellation and existing file protection passed');
}finally{await rm(dir,{recursive:true,force:true});}
