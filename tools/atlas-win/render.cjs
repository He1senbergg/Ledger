'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {pathToFileURL,fileURLToPath} = require('node:url');
const {openGL} = require('./gl.cjs');
const root = path.resolve(__dirname,'../..');

function install(gl,kit) {
  function load(file) {
    vm.runInThisContext(fs.readFileSync(path.join(root,file),'utf8'),{filename:file});
  }
  class TerrainImage {
    set src(value) {
      if(!/^data:image\/(webp|png|jpeg);base64,/.test(value))throw Error('未知地形格式');
      const bytes=Buffer.from(value.slice(value.indexOf(',')+1),'base64');
      Object.assign(this,kit.decodeImage(bytes,value.startsWith('data:image/png')));
      this.naturalWidth=this.width;
      this.naturalHeight=this.height;
      this.complete=true;
      queueMicrotask(()=>this.onload());
    }
  }
  const empty=()=>{};
  const element=()=>({style:{},remove:empty,addEventListener:empty,insertBefore:empty,
    append(child){child.parentNode=this;}});
  function createElement(tag) {
    if(tag!=='canvas')return element();
    const canvas=kit.createCanvas(1,1);
    const get=canvas.getContext.bind(canvas);
    canvas.getContext=type=>type==='webgl'?gl.g:get(type);
    return canvas;
  }
  const preview=createElement('canvas');
  preview.getBoundingClientRect=()=>({width:0,height:0});
  const document={
    createElement,addEventListener:empty,querySelector:()=>null,querySelectorAll:()=>[],
    currentScript:{src:pathToFileURL(path.join(root,'annual/globe.js')).href},
    getElementById:id=>id==='globeCanvas'?preview:element(),
    head:{appendChild(script){
      const file=path.relative(root,fileURLToPath(script.src)).replaceAll('\\','/');
      if(!/^(annual\/terrain-hires|atlas\/terrain)\/[\w-]+\.js$/.test(file))throw Error('无效的地形分片');
      load(file);
      script.onload();
    }}
  };
  Object.assign(globalThis,{
    window:globalThis,document,Image:TerrainImage,Path2D:kit.Path2D,devicePixelRatio:1,
    ResizeObserver:class {observe(){} disconnect(){}},matchMedia:()=>({matches:false}),
    requestAnimationFrame:()=>1,cancelAnimationFrame:empty
  });
  for (const file of ['annual/real-bridge.js','annual/land.js','annual/terrain-hires/index.js','atlas/terrain/index.js','annual/globe.js']) load(file);
  // Only trusted, packaged scripts run here. The .atlas-job is parsed as data.
  const draw=globalThis.drawEarth, prepare=globalThis.prepareEarth;
  const gpu=globalThis.earthGPU;
  let failure;
  globalThis.earthGPU=()=>{
    try {return gpu();} catch(err){failure=err;throw err;}
  };
  globalThis.earthCPU=()=>{throw failure||Error('不能创建全分辨率 GPU 地形图层');};
  globalThis.prepareEarth=()=>{
    const active=gl.isTerrain();
    gl.terrain();
    try {return prepare();}finally{if(!active)gl.graphics();}
  };
  globalThis.drawEarth=(...args)=>{
    gl.terrain();
    try {return draw(...args);}finally{gl.graphics();}
  };
}

async function render(job,bin,sink,signal) {
  const {width,height}=job.options;
  const gl=openGL(width,height);
  let kit, completed=false;
  try {
    gl.graphics();
    kit=require('./canvas.cjs').createCanvasKit(path.join(bin,'libSkiaSharp.dll'));
    install(gl,kit);
    const {initJob}=await import('./job.mjs');
    await initJob(job);
    gl.terrain();
    if(await sink.open(gl)===false)return;
    gl.graphics();
    await globalThis.exportGlobeFrames({...job.options,signal,
      lane:sink.lane,segment:sink.segment,
      // Decoding is synchronous here. Let the queued onload callbacks run.
      waitForTerrain:()=>new Promise(resolve=>setImmediate(resolve)),
      compose(sky,layers,labels,surface) {
        if(!layers||!surface.g)throw Error('地形未能在 GPU 完成渲染');
        gl.compose(...kit.layers(sky,layers.backdrop,labels),surface.p);
      },
      async onFrame(_,index,total){
        const fresh=gl.isTerrain();
        gl.terrain();
        try {await sink.frame(gl,index,total);}finally{if(fresh)gl.finishFrame();else gl.graphics();}
      }
    });
    completed=true;
  } finally {
    try {
      gl.terrain();
      await sink.close(completed);
    } finally {
      gl.graphics();
      kit?.dispose();
      gl.close();
    }
  }
}
module.exports={render};
