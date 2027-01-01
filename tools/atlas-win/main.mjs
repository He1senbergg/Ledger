import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {readJob} from './job.mjs';
import {windowsBitrate} from '../../atlas/render-job.mjs';
import {mux} from './mux.mjs';
import {render} from './render.cjs';
const koffi=createRequire(import.meta.url)('koffi');

export function nvenc(bin,file,{width,height,fps},progress) {
  const dll=koffi.load(path.join(bin,'encoder.dll'));
  const open=dll.func('int atlas_open(str16,uint,int,int,int,int)');
  const frame=dll.func('int atlas_frame()'), close=dll.func('int atlas_close()');
  const error=dll.func('str atlas_error()');
  const bitrate=windowsBitrate({width,height,fps});
  let active=false;
  const check=result=>{if(result)throw Error('NVENC '+error());};
  return {
    open(gl) {
      console.log(gl.renderer+' | NVENC H.264 P5 HQ | '+width+'×'+height+' '+fps+' fps | '+(bitrate/1e6).toFixed(1)+' Mbps');
      check(open(file,gl.texture,width,height,fps,bitrate));
      active=true;
    },
    frame(gl,i,total) {
      check(frame());
      progress(i+1,total);
    },
    close(){if(active){active=false;check(close());}}
  };
}

async function main() {
  const start=performance.now(),input=process.argv[2];
  const job=await readJob(input);
  const bin=path.dirname(process.execPath);
  const output=path.resolve(input.slice(0,-10)+'.mp4');
  if(fs.existsSync(output))throw Error('同名 MP4 已存在，请更改任务文件名后重试。');
  const dir=fs.mkdtempSync(path.join(path.dirname(output),'.atlas-'));
  const stream=path.join(dir,'video.h264'), temp=path.join(dir,'video.mp4');
  const controller=new AbortController();
  const cancel=()=>controller.abort(Error('已取消'));
  process.once('SIGINT',cancel);
  let frames=0,last=0;
  try {
    const sink=nvenc(bin,stream,job.options,(n,total)=>{
      frames=total;
      const now=performance.now(),seconds=(now-start)/1000;
      if(n===total||now-last>=1000||n===1){
        last=now;
        console.log(n+'/'+total+' 帧 · 已耗时 '+seconds.toFixed(1)+' 秒 · 预计剩余 '+(n>15?Math.ceil(seconds*(total-n)/n)+' 秒':'计算中'));
      }
    });
    await render(job,bin,sink,controller.signal);
    console.log('正在封装 MP4…');
    await mux(stream,temp,job.options,frames,controller.signal);
    controller.signal.throwIfAborted();
    fs.unlinkSync(stream);
    try {fs.linkSync(temp,output);}
    catch(e){
      if(!['ENOSYS','ENOTSUP','EPERM','EINVAL'].includes(e.code))throw e;
      fs.copyFileSync(temp,output,fs.constants.COPYFILE_EXCL);
    }
    const seconds=(performance.now()-start)/1000;
    console.log('完成 '+frames+' 帧 · '+seconds.toFixed(2)+' 秒 · '+(frames/seconds).toFixed(1)+' 帧/秒');
    console.log(output);
  } finally {
    for(const file of [stream,temp])fs.rmSync(file,{force:true});
    fs.rmdirSync(dir);
  }
}
if(import.meta.main)main().catch(e=>{console.error(e.message);process.exitCode=1;});
