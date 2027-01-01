import test from 'node:test';
import assert from 'node:assert/strict';

// Drive the export form through an in-memory encoder and the real MP4 muxer.
const nodes=new Map();
function el(id){
 if(!nodes.has(id))nodes.set(id,{
  addEventListener(event,fn){this[event]=fn;},querySelectorAll(){return [];},
  setAttribute(){},replaceChildren(){},append(){},clientWidth:1280,clientHeight:720
 });
 return nodes.get(id);
}
const form=el('videoOptions');
Object.assign(form,{ratio:{value:'16:9'},resolution:{value:'3840'},fps:{value:'120'},saveFile:{checked:true}});
let calls,parts,probe,encode;
Object.assign(globalThis,{
 location:{hostname:'atlas.test'},window:{addEventListener(){}},screen:{width:1280,height:720},
 document:{getElementById:el,createTextNode:()=>({}),createElement:()=>el('timer')},
 globeExportLength:()=>1,
 async exportGlobeFrames({onFrame}){for(let i=0;i<3;i++)await onFrame({},i,3);},
 VideoFrame:class{constructor(_,init){Object.assign(this,init);}close(){}},
 EncodedVideoChunk:class{
  constructor(frame){Object.assign(this,frame,{type:frame.timestamp?'delta':'key',byteLength:5});}
  copyTo(dest){dest.set([0,0,0,1,1]);}
 },
 VideoEncoder:class{
  static async isConfigSupported(config){return {supported:probe(config),config};}
  constructor(callbacks){this.callbacks=callbacks;}
  configure(config){calls.push(config);this.config=config;}
  encode(frame){
   const description=encode(this.config,frame);
   this.callbacks.output(new EncodedVideoChunk(frame),frame.timestamp?{}:{decoderConfig:{description}});
  }
  async flush(){}
  close(){this.state='closed';}
 }
});
window.showSaveFilePicker=async()=>({createWritable:async()=>({
 async write(bytes){parts.push(bytes);},async close(){},async abort(){parts=[];}
})});
await import('../atlas/video-export.mjs');
// hvcC from a locally generated NVENC 3840x2160 120 fps test pattern.
const hvcc=Buffer.from('0121600000009000000000009cf000fcfdf8f800000f03a00001001840010c01ffff21600000030090000003000003009c99c090a10001003e42010121600000030090000003000003009ca001e02002207c4e599d29084646ffc30101000003000100000300786005de5100001c7a00000300071e8001a2000100084401c1915f033240','hex');
async function run({hardware=true,allowHevc=true,support=()=>true,frame=()=>hvcc}={}){
 calls=[];parts=[];probe=support;encode=frame;
 form.hardware={checked:hardware};form.allowHevc={checked:allowHevc};
 await form.submit({preventDefault(){}});
 return Buffer.concat(parts).toString('latin1');
}
const noAvcHardware=c=>!c.hardwareAcceleration||c.codec.startsWith('hvc1');

test('default and opt-out stay H.264, supported hardware AVC High wins',async()=>{
 for(const opts of [{hardware:false},{allowHevc:false,support:noAvcHardware},{}]){
  assert.match(await run(opts),/avcC/);
  assert.equal(calls.length,1);
  assert.equal(calls[0].codec,'avc1.64003c');
  assert.equal(calls[0].hardwareAcceleration,opts.hardware===false||opts.allowHevc===false?undefined:'prefer-hardware');
 }
});

test('HEVC hardware at 4K120 keeps full bitrate, dimensions, cadence and quality',async()=>{
 const bytes=await run({support:noAvcHardware});
 assert.match(bytes,/hvc1/);assert.match(bytes,/hvcC/);assert.doesNotMatch(bytes,/avcC/);
 assert.equal(calls.length,1);
 const [c]=calls;
 assert.equal(c.hardwareAcceleration,'prefer-hardware');assert.equal(c.hevc.format,'hevc');
 assert.deepEqual([c.width,c.height,c.framerate,c.bitrate,c.latencyMode],[3840,2160,120,59719680,'quality']);
 assert.match(el('videoStatus').textContent,/HEVC/);
});

test('failed hardware startup or missing HEVC metadata retries from frame zero before muxing',async()=>{
 const times=[];
 const bytes=await run({frame:(c,f)=>{
  times.push(f.timestamp);
  if(c.hevc)return undefined;
  if(c.hardwareAcceleration)throw Error('driver refused');
  return hvcc;
 }});
 assert.deepEqual(times,[0,0,0,8333,16667]);
 assert.match(bytes,/avcC/);assert.doesNotMatch(bytes,/hvcC/);
 const {hardwareAcceleration,...original}=calls[0];
 assert.deepEqual(calls.at(-1),original);
});

test('empty, truncated or incomplete HEVC configuration falls back to AVC',async()=>{
 const empty=Buffer.alloc(23);empty[0]=1;
 const incomplete=Buffer.from(hvcc);incomplete[22]=2;
 for(const description of [empty,hvcc.subarray(0,-1),incomplete]){
  assert.match(await run({support:noAvcHardware,frame:c=>c.hevc?description:hvcc}),/avcC/);
  assert.equal(calls.length,2);
 }
});

test('a later encoder error aborts the file without mixing codecs',async()=>{
 const bytes=await run({support:noAvcHardware,frame:(_,f)=>{
  if(f.timestamp)throw Error('lost encoder');
  return hvcc;
 }});
 assert.equal(bytes,'');assert.equal(calls.length,1);
 assert.match(el('videoStatus').textContent,/lost encoder/);
});
