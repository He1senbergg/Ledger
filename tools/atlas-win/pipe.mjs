import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {mux} from './mux.mjs';

const kernel=createRequire(import.meta.url)('koffi').load('kernel32.dll');
const close=kernel.func('int CloseHandle(uintptr_t)');

// The anonymous pipe bounds compressed data in flight. Its writer is owned by
// the main thread until the encoder has drained and closed its duplicate.
async function receive({file,options}) {
  const create=kernel.func('int CreatePipe(void*,void*,void*,uint)');
  const read=kernel.func('int ReadFile(uintptr_t,void*,uint,void*,void*)');
  const error=kernel.func('uint GetLastError()');
  const reader=new BigUint64Array(1),writer=new BigUint64Array(1);
  if(!create(reader,writer,null,2*1024*1024))throw Error('无法建立本地视频管道');
  function* chunks(){
    const buffer=Buffer.allocUnsafe(1024*1024),size=new Uint32Array(1);
    while(read(reader[0],buffer,buffer.length,size,null)) {
      if(size[0])yield buffer.subarray(0,size[0]);
    }
    if(error()!==109)throw Error('读取编码数据失败');
  }
  try{
    parentPort.postMessage({writer:writer[0]});
    const frames=await mux(chunks(),file,options);
    parentPort.postMessage({frames});
  }finally{close(reader[0]);}
}

if(!isMainThread)await receive(workerData);

export async function videoPipe(file,options) {
  const worker=new Worker(new URL(import.meta.url),{workerData:{file,options}});
  let error,frames,writer;
  const done=new Promise(resolve=>{
    worker.on('error',e=>{error=e;});
    worker.on('message',m=>{if(m.frames)frames=m.frames;});
    worker.once('exit',resolve);
  });
  const ready=new Promise(resolve=>worker.once('message',m=>{writer=m.writer;resolve();}));
  await Promise.race([ready,done]);
  if(!writer)throw error||Error('MP4 封装线程无法启动');
  return {
    writer,
    async finish(expected) {
      if(writer){close(writer);writer=null;}
      await done;
      if(expected){
        if(error)throw error;
        if(frames!==expected)throw Error('输出帧数不符 '+frames+' / '+expected);
      }
    }
  };
}
