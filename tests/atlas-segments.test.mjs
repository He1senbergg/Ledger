import test from 'node:test';
import assert from 'node:assert/strict';
import {laneCount,ordered} from '../tools/atlas-win/segment.mjs';

function split(total,count){
  const lanes=Array.from({length:count},()=>[]);
  for(let n=0;n<total;n++)lanes[Math.floor(n/120)%count].push({n,key:n%120===0});
  return lanes;
}

async function collect(lanes,total){
  const frames=[],progress=[];
  const sources=lanes.map(l=>l.values());
  for await(const frame of ordered(sources,total,n=>progress.push(n)))frames.push(frame.n);
  assert.deepEqual(progress,frames.map(n=>n+1));
  assert.deepEqual(frames,Array.from({length:total},(_,n)=>n));
}

test('interleave independent keyframe groups, including the final partial group',async()=>{
  for(const n of [1,119,120,121,479,480,481,674,16800]){
    for(const count of [2,3,4])await collect(split(n,count),n);
  }
});

test('reject truncated, misaligned and extra segments',async()=>{
  for(const change of [
    lanes=>lanes[1].pop(),
    lanes=>lanes[2][0].key=false,
    lanes=>lanes[0][119].key=true,
    lanes=>lanes[0].push({key:true})
  ]){
    const lanes=split(674,4);
    change(lanes);
    await assert.rejects(collect(lanes,674),/分段/);
  }
});

test('parallelism is bounded by the most constrained resource',()=>{
  assert.equal(laneCount(20,16000,6000),4);
  assert.equal(laneCount(9,16000,6000),3);
  assert.equal(laneCount(20,16000,3200),2);
  assert.equal(laneCount(20,6500,6000),1);
  assert.equal(laneCount(20,16000,0),1);
});
