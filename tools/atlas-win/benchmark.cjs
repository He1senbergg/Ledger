// From the repo root: node tools/atlas-win/benchmark.cjs <extracted Atlas directory> <ffmpeg.exe>
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn,execFileSync} = require('node:child_process');
const {once} = require('node:events');

const options = {width:3840,height:2160,logicalWidth:1280,fps:120};
const stops = [
  {id:1,name:'上海',lat:31.2304,lon:121.4737},
  {id:2,name:'杭州',lat:30.2741,lon:120.1551}
].map((p,i)=>({...p,tripId:1,overviewName:'',country:'中国',date:'2026',kind:'city',
  transportFromPrevious:i?'highspeed':'',connectFromPrevious:!!i,confirmed:!!i,carry:false}));
const sample={schema:1,options,summary:true,lit:true,stops,past:[]};

async function software(folder,ffmpeg,out) {
  const {render}=require(path.join(folder,'tools/atlas-win/render.cjs'));
  const {windowsBitrate}=require(path.join(folder,'atlas/render-job.mjs'));
  const {width,height,fps}=options;
  const buffer=Buffer.alloc(width*height*4);
  const encoder=spawn(ffmpeg,['-v','error','-f','rawvideo','-pix_fmt','rgba','-s',width+'x'+height,
    '-r',String(fps),'-i','pipe:0','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-colorspace','bt709','-color_trc','iec61966-2-1','-color_primaries','bt709',
    '-c:v','libx264','-preset','veryfast','-g',String(fps),'-b:v',String(windowsBitrate(options)),
    '-movflags','+faststart',out],{stdio:['pipe','ignore','inherit'],windowsHide:true});
  const done=once(encoder,'close');
  let error;
  encoder.stdin.on('error',e=>{error=e;});
  try {
    await render(sample,path.join(folder,'runtime'),{
      open(){},
      frame(gl,index,total){
        if(error)throw error;
        assert.equal(total,674);
        gl.readPixels(buffer);
        return new Promise((ok,fail)=>encoder.stdin.write(buffer,e=>e?fail(e):ok()));
      },
      close(){encoder.stdin.end();}
    },new AbortController().signal);
  } finally {
    encoder.stdin.end();
    assert.equal((await done)[0],0);
  }
}

function benchmark(folder,ffmpeg) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-comparison-'));
  const elapsed={nvenc:[],software:[]};
  const run=(mode,program,args)=>{
    const start=performance.now();
    execFileSync(program,args,{windowsHide:true,stdio:['ignore','pipe','inherit']});
    const seconds=(performance.now()-start)/1000;
    elapsed[mode].push(seconds);
    console.log(mode,seconds.toFixed(3),'s');
  };
  try {
    for(let i=0;i<3;i++){
      const prefix=path.join(tmp,'video'+i);
      fs.writeFileSync(prefix+'.atlas-job',JSON.stringify(sample));
      run('nvenc',path.join(folder,'Atlas.exe'),[prefix+'.atlas-job']);
      run('software',path.join(folder,'runtime/node.exe'),[__filename,folder,ffmpeg,prefix+'-cpu.mp4']);
      for(const suffix of ['.mp4','-cpu.mp4'])assert.ok(fs.statSync(prefix+suffix).size>0);
    }
    const median=a=>a.sort((a,b)=>a-b)[1];
    console.log('Software readback + x264 / NVENC', (median(elapsed.software)/median(elapsed.nvenc)).toFixed(2));
  } finally {
    for(let i=0;i<3;i++)for(const suffix of ['.atlas-job','.mp4','-cpu.mp4'])
      fs.rmSync(path.join(tmp,'video'+i+suffix),{force:true});
    fs.rmdirSync(tmp);
  }
}

const [folder,ffmpeg,out]=process.argv.slice(2);
if(!folder||!ffmpeg)throw Error('Provide the extracted Atlas directory and ffmpeg.exe path.');
if(out)software(folder,ffmpeg,out).catch(e=>{console.error(e.message);process.exitCode=1;});
else benchmark(path.resolve(folder),path.resolve(ffmpeg));
