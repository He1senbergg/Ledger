import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mux,packets} from '../tools/atlas-win/mux.mjs';

const frames=['0000000109100000016742003ce9000000016802000001650100000301','0000000109300000014104'];
const stream=Buffer.concat(frames.map((hex,i)=>{
 const header=Buffer.alloc(8);
 header.writeUInt32LE(hex.length/2);
 header.writeUInt32LE(1-i,4);
 return Buffer.concat([header,Buffer.from(hex,'hex')]);
}));

test('packet headers and payloads survive split reads and reused pipe storage',async()=>{
 for(let size=1;size<=stream.length;size++){
  function* chunks(){
   const buffer=Buffer.alloc(size);
   for(let offset=0;offset<stream.length;offset+=size){
    const n=stream.copy(buffer,0,offset,offset+size);
    yield buffer.subarray(0,n);
   }
  }
  const result=[];
  for await(const {bytes,key} of packets(chunks()))result.push([key,bytes.toString('hex')]);
  assert.deepEqual(result,[[true,frames[0]],[false,frames[1]]]);
 }
 for(const invalid of [Buffer.alloc(8),Buffer.alloc(8,255),stream.subarray(0,7),stream.subarray(0,-1)]){
  await assert.rejects(async()=>{for await(const _ of packets([invalid])){}},/视频包/);
 }
});

test('native mux preserves samples and refuses missing frames, cancellation and overwrite',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-mux-'));
 try{
  const input=[stream],out=join(root,'video.mp4');
  const opts={width:3840,height:2160,fps:120};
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
