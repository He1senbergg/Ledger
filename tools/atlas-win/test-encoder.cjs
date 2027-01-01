'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {openGL} = require('./gl.cjs');

const [dll, ffmpeg='ffmpeg'] = process.argv.slice(2);
if (!dll) throw Error('Usage: node test-encoder.cjs encoder.dll [ffmpeg.exe]');
const lib = require('koffi').load(path.resolve(dll));
const open = lib.func('int atlas_open(str16, uint, int, int, int, int)');
const frame = lib.func('int atlas_frame()');
const close = lib.func('int atlas_close()');
const error = lib.func('str atlas_error()');
const width=3840, height=2160, fps=120, count=125;
const colors = [
  [0,0,0], [255,0,0], [0,255,0], [255,255,0],
  [0,0,255], [255,0,255], [0,255,255], [255,255,255]
];

function draw(g,texture,submit) {
  g.bindTexture(g.TEXTURE_2D,texture);
  g.texSubImage2D(g.TEXTURE_2D,0,0,0,width,height,g.RGBA,g.UNSIGNED_BYTE,Buffer.alloc(width*height*4));
  const tiles=colors.map(rgb=>Buffer.alloc(360*270*4,Buffer.from([...rgb,255])));
  function tile(x,y,color) {
    g.texSubImage2D(g.TEXTURE_2D,0,(x-1)*120,y*135,360,270,g.RGBA,g.UNSIGNED_BYTE,tiles[color]);
  }
  colors.forEach((_,i)=>tile(4+(i%4)*8,i<4?4:12,i));
  for (let i=0;i<count;i++) {
    for (let bit=0;bit<8;bit++) tile(4*bit+2,0,(i>>bit)&1?7:0);
    assert.equal(g.getError(),g.NO_ERROR);
    submit(i);
  }
}

function encode(file) {
  const gl=openGL(width,height);
  const {g,texture}=gl;
  try {
    const start=()=>open(file,texture,width,height,fps,96000000);
    fs.writeFileSync(file,'existing data');
    assert.equal(start(),-1);
    assert.match(error(),/Create H\.264 file/);
    assert.equal(fs.readFileSync(file,'utf8'),'existing data');
    fs.unlinkSync(file);
    assert.equal(start(),0,error());
    try {
      draw(g,texture,()=>assert.equal(frame(),0,error()));
    } finally {
      assert.equal(close(),0,error());
    }
    console.log(gl.renderer);
  } finally {
    gl.close();
  }
}

function verify(file) {
  const data=fs.readFileSync(file);
  const start=Buffer.from([0,0,1]);
  const nal=[];
  for (let pos=data.indexOf(start);pos>=0;pos=data.indexOf(start,pos+3)) {
    nal.push(data[pos+3]&31);
  }
  assert.equal(nal.filter(type=>type===9).length,count);
  assert.equal(nal.filter(type=>type===7).length,2);
  assert.equal(nal.filter(type=>type===8).length,2);
  const frames=nal.filter(type=>type===1||type===5);
  assert.deepEqual(frames,Array.from({length:count},(_,i)=>i%120===0?5:1));
  const trace=spawnSync(ffmpeg,[
    '-hide_banner','-i',file,'-c','copy','-frames:v','1','-bsf:v','trace_headers','-f','null','-'
  ],{encoding:'utf8'});
  if(trace.error) throw trace.error;
  assert.equal(trace.status,0,trace.stderr);
  const ticks=Number(trace.stderr.match(/num_units_in_tick.*= (\d+)/)?.[1]);
  const scale=Number(trace.stderr.match(/time_scale.*= (\d+)/)?.[1]);
  assert.equal(scale/(2*ticks),fps);
  verifyDecoded(file,'h264');
}

function verifyDecoded(file,codec) {
  const result=spawnSync(ffmpeg,[
    '-hide_banner','-xerror',...(file.endsWith('.h264')?['-r','120']:[]),'-i',file,'-vf','scale=32:16:flags=neighbor',
    '-pix_fmt','rgb24','-fps_mode','passthrough','-f','rawvideo','pipe:1'
  ]);
  if(result.error) throw result.error;
  const log=result.stderr.toString();
  assert.equal(result.status,0,log);
  assert.ok(log.includes('Video: '+codec));
  assert.match(log,/bt709\/bt709\/iec61966-2-1.*3840x2160/);
  assert.equal(result.stdout.length,count*32*16*3);
  for (let i=0;i<count;i++) {
    const index=(x,y)=>((16*i+y)*32+x)*3;
    let number=0;
    for(let bit=0;bit<8;bit++) if(result.stdout[index(4*bit+2,0)]>127) number|=1<<bit;
    assert.equal(number,i);
    colors.forEach((rgb,j)=>{
      const offset=index(4+(j%4)*8,j<4?4:12);
      rgb.forEach((value,k)=>assert.ok(Math.abs(value-result.stdout[offset+k])<=5,
        'frame '+i+', color '+j+', channel '+k+' got '+result.stdout[offset+k]));
    });
  }
  console.log('125 frames passed at 3840x2160p120');
}

async function testPipe(temp,codec) {
  const {videoPipe}=await import('./pipe.mjs');
  const {nvenc}=await import('./main.mjs');
  const file=path.join(temp,codec+'.mp4');
  const format=codec==='avc-fast'?'avc':codec==='av1-fast'?'av1':codec;
  const gl=openGL(width,height);
  let pipe;
  try {
    pipe=await videoPipe(file,{width,height,fps,codec:format});
    const sink=nvenc(path.dirname(path.resolve(dll)),pipe.writer,{width,height,fps,codec},()=>{});
    sink.open(gl);
    try { draw(gl.g,gl.texture,i=>sink.frame(gl,i,count)); }
    finally { sink.close(); }
    await pipe.finish(count);
    verifyDecoded(file,format==='avc'?'h264':format);
  } finally {
    await pipe?.finish();
    gl.close();
    fs.rmSync(file,{force:true});
  }
}

async function test() {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-nvenc-test-'));
  const file=path.join(temp,'色彩.h264');
  try {
    encode(file);
    verify(file);
    for(const codec of ['avc','avc-fast','hevc','av1','av1-fast'])await testPipe(temp,codec);
  } finally {
    fs.rmSync(file,{force:true});
    fs.rmdirSync(temp);
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
