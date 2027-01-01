import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {readJob} from './job.mjs';
import {windowsBitrate,windowsPreset} from '../../atlas/render-job.mjs';
import {videoPipe} from './pipe.mjs';
import {render} from './render.cjs';
import {segmented,capacity} from './segment.mjs';
import {renderVideo} from './parallel.mjs';
const koffi=createRequire(import.meta.url)('koffi');

export function nvenc(bin,file,{width,height,fps,codec='avc'},progress) {
  const dll=koffi.load(path.join(bin,'encoder.dll'));
  const open=typeof file==='string'?dll.func('int atlas_open(str16,uint,int,int,int,int)'):
    dll.func('int atlas_open_pipe(uintptr_t,uint,int,int,int,int,int,int)');
  const frame=dll.func('int atlas_frame()'), close=dll.func('int atlas_close()');
  const error=dll.func('str atlas_error()');
  const bitrate=windowsBitrate({width,height,fps,codec});
  const format=['avc','hevc','av1'].indexOf(codec==='avc-fast'?'avc':codec==='av1-fast'?'av1':codec),preset=windowsPreset(codec);
  let active=false;
  const check=result=>{if(result)throw Error('NVENC '+error());};
  return {
    share:dll.func('int atlas_share()'),
    open(gl) {
      console.error(gl.renderer+' | NVENC '+['H.264','HEVC','AV1'][format]+' P'+preset+' HQ | '+width+'×'+height+' '+fps+' fps | '+(bitrate/1e6).toFixed(1)+' Mbps');
      check(open(file,gl.texture,width,height,fps,bitrate,...(typeof file==='string'?[]:[format,preset])));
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
  const temp=path.join(dir,'video.mp4');
  const controller=new AbortController();
  const cancel=()=>controller.abort(Error('已取消'));
  process.once('SIGINT',cancel);
  let pipe,frames=0,reported=0,last=0;
  try {
    const progress=(n,total)=>{
      frames=total;
      const now=performance.now(),seconds=(now-start)/1000;
      if(n===total||now-last>=1000||n===1){
        last=now;reported=n;
        console.log(n+'/'+total+' 帧 · 已耗时 '+seconds.toFixed(1)+' 秒 · 预计剩余 '+(n>15?Math.ceil(seconds*(total-n)/n)+' 秒':'计算中'));
      }
    };
    const fast=job.options.codec==='av1-fast';
    const count=fast?capacity(job):1;
    if(count>1){
      console.log(count+' 个进程并行绘制 · NVENC AV1 P1 HQ · 按关键帧分段');
      await segmented(job,temp,count,progress,controller.signal);
    }else{
      const codec=fast?'av1':job.options.codec==='avc-fast'?'avc':job.options.codec;
      pipe=await videoPipe(temp,{...job.options,codec});
      const sink=nvenc(bin,pipe.writer,job.options,progress);
      if(fast)console.log('单进程导出 · 保持 AV1 极速编码参数');
      await (fast?render:renderVideo)(job,bin,sink,controller.signal);
      if(frames>reported)progress(frames,frames);
      console.log('正在封装 MP4…');
      await pipe.finish(frames);
    }
    controller.signal.throwIfAborted();
    try {fs.linkSync(temp,output);}
    catch(e){
      if(!['ENOSYS','ENOTSUP','EPERM','EINVAL'].includes(e.code))throw e;
      fs.copyFileSync(temp,output,fs.constants.COPYFILE_EXCL);
    }
    const seconds=(performance.now()-start)/1000;
    console.log('完成 '+frames+' 帧 · '+seconds.toFixed(2)+' 秒 · '+(frames/seconds).toFixed(1)+' 帧/秒');
    console.log(output);
  } finally {
    await pipe?.finish();
    fs.rmSync(temp,{force:true});
    fs.rmdirSync(dir);
  }
}
if(import.meta.main)main().catch(e=>{console.error(e.message);process.exitCode=1;});
