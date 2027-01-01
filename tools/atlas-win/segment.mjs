import {fork} from 'node:child_process';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import path from 'node:path';
import {packets,muxPackets} from './mux.mjs';
import {availableParallelism,freemem} from 'node:os';

const MiB=1024**2;

// Keep the driver library open only in the coordinator. Unknown or ambiguous
// GPU capacity uses one session, including on machines with multiple GPUs.
function monitor(){
  try{
    const dll=createRequire(import.meta.url)('koffi').load(path.join(process.env.SystemRoot,'System32','nvml.dll'));
    const init=dll.func('int nvmlInit_v2()');
    const shutdown=dll.func('int nvmlShutdown()');
    const count=dll.func('int nvmlDeviceGetCount_v2(uint*)');
    const handle=dll.func('int nvmlDeviceGetHandleByIndex_v2(uint,uintptr_t*)');
    const info=dll.func('int nvmlDeviceGetMemoryInfo(uintptr_t,uint64_t*)');
    const n=new Uint32Array(1),gpu=new BigUint64Array(1),bytes=new BigUint64Array(3);
    if(init())return;
    if(count(n)||n[0]!==1||handle(0,gpu)){shutdown();return;}
    process.once('exit',()=>shutdown());
    return ()=>info(gpu[0],bytes)?0:Number(bytes[1])/MiB;
  }catch{return;}
}
let freeVideo;
export function capacity(job){
  if(job.stops.length<4||job.options.fps!==120||job.options.width*job.options.height<6000000)return 1;
  freeVideo??=monitor();
  return laneCount(availableParallelism(),freemem()/MiB,freeVideo?.()??0);
}

export function laneCount(cores,ram,vram){
  return Math.max(1,Math.min(4,Math.floor(cores/3),Math.floor((ram-5120)/1600),Math.floor((vram-950)/1100)));
}

const block=120;

async function produce({job,id,count}) {
  const {render}=await import('./render.cjs');
  const {nvenc}=await import('./main.mjs');
  const kernel=createRequire(import.meta.url)('koffi').load('kernel32.dll');
  const handle=kernel.func('uintptr_t GetStdHandle(int)')(-11);
  if(handle===0n||handle===0xffffffffffffffffn)throw Error('无法连接封装进程');
  const sink=nvenc(path.dirname(process.execPath),handle,job.options,()=>{});
  sink.segment={id,count,block,begin:total=>process.send(total)};
  await render(job,path.dirname(process.execPath),sink,new AbortController().signal);
}

if(process.send&&import.meta.main){
  const disconnected=()=>process.exit(1);
  process.once('disconnect',disconnected);
  process.once('message',config=>produce(config).catch(e=>{
    console.error(e.message);
    process.exitCode=1;
  }).finally(()=>{
    process.off('disconnect',disconnected);
    if(process.connected)process.disconnect();
  }));
}

export async function* ordered(sources,total,progress) {
  for(let i=0;i<total;i++){
    const source=sources[Math.floor(i/block)%sources.length];
    const {value,done}=await source.next();
    if(done||value.key!==(i%block===0))throw Error('分段编码缺帧或关键帧位置异常');
    yield value;
    progress(i+1,total);
  }
  for(const source of sources)if(!(await source.next()).done)throw Error('分段编码帧数过多');
}

export async function segmented(job,file,count,progress,signal){
  const lanes=[];
  let error;
  function cancel(e) {
    if(error)return;
    error=e;
    for(const {child,buffer} of lanes){
      if(child.exitCode===null)child.kill();
      buffer.destroy();
    }
  }
  const abort=()=>cancel(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort',abort,{once:true});
  let updated=Date.now();
  const guard=setInterval(()=>{
    if(Date.now()-updated>90000)cancel(Error('等待分段渲染超时'));
    if(freemem()<3*1024*MiB||(freeVideo&&freeVideo()<450))
      cancel(Error('可用内存或显存不足，已停止导出。请关闭其他应用后重试。'));
  },1000);
  try {
    for(let id=0;id<count;id++){
      const child=fork(fileURLToPath(import.meta.url),[],{
        stdio:['ignore','pipe','inherit','ipc'],windowsHide:true
      });
      const buffer=new PassThrough({highWaterMark:32*1024*1024});
      const fail=()=>cancel(Error('渲染进程异常退出，请检查可用的 NVENC 会话和显存。'));
      child.on('error',fail);
      child.stdout.on('error',fail);
      child.stdout.pipe(buffer);
      const ready=new Promise(resolve=>{
        child.once('message',resolve);
        child.once('close',()=>resolve(0));
      });
      const done=new Promise(resolve=>child.once('close',code=>{
        if(code!==0)fail();
        resolve();
      }));
      lanes.push({child,buffer,ready,done});
      child.send({job,id,count});
    }
    const totals=await Promise.all(lanes.map(l=>l.ready));
    const total=totals[0];
    if(!total||totals.some(t=>t!==total))throw Error('分段时间轴不一致');
    const source=ordered(lanes.map(l=>packets(l.buffer)),total,(n,total)=>{
      updated=Date.now();
      progress(n,total);
    });
    await muxPackets(source,file,{...job.options,codec:'av1'},total,signal);
  }catch(e){cancel(e);}
  finally{
    clearInterval(guard);
    await Promise.all(lanes.map(l=>l.done));
    signal.removeEventListener('abort',abort);
  }
  if(error)throw error;
}
