import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mux,units} from '../tools/atlas-win/mux.mjs';

const stream=Buffer.from('0000000109100000016764003c010000000168020000016501000003010000000109300000014104','hex');

test('Annex B accepts mixed start codes across every possible read boundary',async()=>{
 for(let size=1;size<=stream.length;size++){
  const chunks=[];
  for(let offset=0;offset<stream.length;offset+=size)chunks.push(stream.subarray(offset,offset+size));
  const result=[];
  for await(const nal of units(chunks))result.push(nal.toString('hex'));
  assert.deepEqual(result,['0910','6764003c01','6802','650100000301','0930','4104']);
 }
});

test('native mux preserves samples and refuses missing frames, cancellation and overwrite',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-mux-'));
 try{
  const input=join(root,'input.h264'),out=join(root,'video.mp4');
  const opts={width:3840,height:2160,fps:120};
  await writeFile(input,stream);
  await mux(input,out,opts,2);
  const bytes=await readFile(out);
  for(const type of ['ftyp','moov','avcC','moof','mdat'])assert.ok(bytes.includes(type));
  assert.ok(bytes.includes(Buffer.from('00000006650100000301000000024104','hex')));
  await assert.rejects(mux(input,out,opts,2),{code:'EEXIST'});
  assert.deepEqual(await readFile(out),bytes);
  await assert.rejects(mux(input,join(root,'missing'),opts,3),/帧数/);
  await assert.rejects(mux(input,join(root,'abort'),opts,2,AbortSignal.abort()),{name:'AbortError'});
 }finally{await rm(root,{recursive:true,force:true});}
});
