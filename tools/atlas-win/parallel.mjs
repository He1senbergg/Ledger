import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {createRequire} from 'node:module';
import path from 'node:path';
import {render} from './render.cjs';

const koffi=createRequire(import.meta.url)('koffi');

// The two WGL contexts own different textures. Only the producer holding the
// next frame number can copy into the shared CUDA ring and publish to NVENC.
function order(state) {
  const stop=()=>{
    Atomics.store(state,0,-1);
    Atomics.notify(state,0);
  };
  async function submit(index,enqueue){
    for(;;){
      const next=Atomics.load(state,0);
      if(next<0)throw Error('并行渲染已停止');
      if(next===index)break;
      if(next>index)throw Error('视频帧顺序错误');
      const wait=Atomics.waitAsync(state,0,next,60000);
      if(wait.async&&await wait.value==='timed-out')throw Error('等待渲染线程超时');
    }
    enqueue();
    if(Atomics.compareExchange(state,0,index,index+1)===index)Atomics.notify(state,0);
  }
  return {stop,submit};
}

async function peer({job,bin,state}){
  const dll=koffi.load(path.join(bin,'encoder.dll'));
  const attach=dll.func('int atlas_attach(uint)'),frame=dll.func('int atlas_frame()');
  const detach=dll.func('int atlas_detach()'),error=dll.func('str atlas_error()');
  const check=result=>{if(result)throw Error('NVENC '+error());};
  const {stop,submit}=order(state);
  const start=new Promise(resolve=>parentPort.once('message',resolve));
  let active=false;
  try {
    await render(job,bin,{
      lane:1,
      async open(gl){
        if(!await start)return false;
        parentPort.ref();
        check(attach(gl.texture));
        active=true;
      },
      frame(gl,index){return submit(index,()=>check(frame()));},
      close(){if(active)check(detach());}
    },new AbortController().signal);
  }catch(e){
    stop();throw e;
  }finally{parentPort.close();}
}

if(!isMainThread)await peer(workerData);

export async function renderVideo(job,bin,sink,signal){
  const {width,height,fps,codec}=job.options;
  if(fps!==120||width*height<6000000||codec==='avc'||availableParallelism()<4)
    return render(job,bin,sink,signal);
  const state=new Int32Array(new SharedArrayBuffer(4));
  const {stop,submit}=order(state);
  const worker=new Worker(new URL(import.meta.url),{workerData:{job,bin,state}});
  let error,started=false;
  const done=new Promise(resolve=>{
    worker.once('error',e=>{error=e;stop();});
    worker.once('exit',code=>{
      if(code){error??=Error('渲染线程意外退出');stop();}
      resolve();
    });
  });
  function cancelStart(){
    if(!started){worker.postMessage(false);started=true;}
  }
  const primary={
    open(gl){
      sink.open(gl);
      const parallel=Boolean(sink.share());
      if(parallel)primary.lane=0;
      worker.postMessage(parallel);
      started=true;
      console.log(parallel?'双线程绘制 · 按帧顺序编码':'显存余量有限，使用单线程绘制');
    },
    frame(gl,index,total){
      const enqueue=()=>sink.frame(gl,index,total);
      if(primary.lane===0)return submit(index,enqueue);
      enqueue();
    },
    async close(complete){
      if(!complete)stop();
      cancelStart();
      await done;
      sink.close();
      signal.throwIfAborted();
      if(error&&complete)throw error;
    }
  };
  signal.addEventListener('abort',stop,{once:true});
  try {await render(job,bin,primary,signal);}
  catch(e){
    signal.throwIfAborted();
    throw error||e;
  }finally{
    signal.removeEventListener('abort',stop);
    cancelStart();
    await done;
  }
}
