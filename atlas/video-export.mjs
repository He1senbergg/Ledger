import {createJob,windowsBitrate} from './render-job.mjs?v=2';

const $=id=>document.getElementById(id);
const dialog=$('videoExport'),form=$('videoOptions'),start=$('videoStart'),cancel=$('videoCancel');
const status=$('videoStatus'),progress=$('videoProgress');
const appHost=/\.appassets\.androidplatform\.net$/.test(location.hostname);
let port,sequence=0,controller;
const pending=new Map();
window.addEventListener('message',e=>{
 if(!appHost||e.data!=='ledger-atlas-video' || !e.ports[0] || port)return;
 port=e.ports[0];
 port.onmessage=({data})=>{
  try{const reply=JSON.parse(data);pending.get(reply.id)?.(reply);}catch{}
 };
});
function nativeRequest(action,fields={}){
 return new Promise((resolve,reject)=>{
  const id=++sequence,finish=(reply)=>{
   clearTimeout(timer);pending.delete(id);
   if(reply.ok)resolve(reply);else reject(Error(reply.error||'手机保存失败'));
  };
  const timer=setTimeout(()=>finish({error:'手机保存响应超时'}),30000);
  pending.set(id,finish);
  try{port.postMessage(JSON.stringify({id,action,...fields}));}
  catch(e){finish({error:e.message});}
 });
}
const even=n=>Math.max(2,Math.round(n/2)*2);
export function dimensions(ratio,preset,{screenWidth,screenHeight,devicePixelRatio,viewWidth,viewHeight}){
 const portrait=viewHeight>viewWidth,short=Math.min(screenWidth,screenHeight),long=Math.max(screenWidth,screenHeight);
 const [x,y]=ratio==='native'?(portrait?[short,long]:[long,short]):ratio.split(':').map(Number);
 const edge=preset==='native'?even(long*devicePixelRatio):Number(preset);
 const scale=edge/Math.max(x,y);
 const width=even(x*scale),height=even(y*scale);
 return {width,height,logicalWidth:width/height*(width<height?Math.max(600,Math.min(960,viewHeight)):Math.max(480,Math.min(960,viewHeight)))};
}
function options(){
 const canvas=$('globeCanvas'),{width:screenWidth,height:screenHeight}=screen;
 return {...dimensions(form.ratio.value,form.resolution.value,{screenWidth,screenHeight,devicePixelRatio:window.devicePixelRatio||1,viewWidth:canvas.clientWidth,viewHeight:canvas.clientHeight}),fps:Number(form.fps.value)};
}
function rate({width,height,fps}){return Math.round(Math.max(4e6,Math.min(65e6,width*height*fps*.06)));}
function preview(){
 const opts=options(),{width,height,fps}=opts,seconds=globeExportLength(opts),mb=Math.round(rate(opts)*seconds/8e6);
 const hevcMode=$('videoHevcMode');
 const size=$('videoWindowsSize');
 if(size&&form.windowsCodec){
  const bitrate=windowsBitrate({...opts,codec:form.windowsCodec.value});
  size.textContent='目标码率 '+(bitrate/1e6).toFixed(1)+' Mbps · 预计 '+Math.ceil(bitrate*seconds/8e6)+' MB';
 }
 if(hevcMode)hevcMode.hidden=appHost||!form.hardware.checked;
 $('videoSaveMode').hidden=appHost||typeof window.showSaveFilePicker!=='function';
 $('videoEstimate').textContent=width+' × '+height+' · '+fps+' fps · 约 '+Math.ceil(seconds)+' 秒 / '+mb+' MB（码率估算）'+(!appHost&&!form.saveFile.checked&&mb>640?'；长视频建议指定文件或使用 App。':'');
}
form.addEventListener('change',preview);
window.addEventListener('resize',()=>{if(dialog.open&&!controller)preview();});
function download(blob,name){
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function attachVideoExport(){
 const windows=/Windows NT/i.test(navigator.userAgent)&&!navigator.userAgentData?.mobile&&
  !/Mobile|Android|Windows Phone/i.test(navigator.userAgent);
 if(!appHost&&windows){
  $('videoWindows').hidden=false;
  $('videoJob').onclick=()=>{
   if(controller||!footprintState?.f.stops.length)return;
   try{
    const job=createJob(footprintState,{...options(),codec:form.windowsCodec.value});
    const name='AtlasLedger-'+new Date().toISOString().replace(/[:.]/g,'-')+'.atlas-job';
    download(new Blob([JSON.stringify(job)],{type:'application/json'}),name);
    status.textContent='已请求下载任务文件。把它拖到 Windows 渲染器即可开始，渲染时可关闭网页。';
   }catch(e){status.textContent='任务下载失败：'+e.message;}
  };
 }
 $('exportVideo').onclick=()=>{
  if(!footprintState?.f.stops.length||controller)return;
  pausePlayback();preview();status.textContent='按当前年份、行程和点亮状态导出，仅保留地图画面。'+
   (windows&&!appHost?'在网页中生成 MP4 时，请保持本页打开并置于前台。':'切屏后可能减速或暂停，请勿关闭或刷新页面。');
  progress.hidden=true;dialog.showModal();
 };
}
function setBusy(busy){
 for(const el of form.querySelectorAll('select,input'))el.disabled=busy;
 $('videoJob').disabled=busy;
 start.disabled=busy;cancel.textContent=busy?'取消导出':'关闭';
}
cancel.onclick=()=>controller?controller.abort():dialog.close();
dialog.addEventListener('cancel',e=>{if(controller){e.preventDefault();controller.abort();}});
async function codecCandidates(options){
 if(!globalThis.VideoEncoder||!globalThis.VideoFrame)throw Error('当前浏览器不支持逐帧视频编码，请使用新版 Chrome 或支持 WebCodecs 的浏览器。');
 const {width,height,fps}=options;
 const units=Math.ceil(width/16)*Math.ceil(height/16),speed=units*fps;
 const levels=[[8192,245760,'28'],[8704,522240,'2a'],[22080,589824,'32'],[36864,983040,'33'],[36864,2073600,'34'],[139264,4177920,'3c'],[139264,8355840,'3d']];
 const level=levels.find(([size,rate])=>units<=size&&speed<=rate)?.[2];
 if(!level)throw Error('此分辨率和帧率超过当前 H.264 导出规格，请降低一档。');
 const common={width,height,framerate:fps,bitrate:rate(options),latencyMode:'quality'};
 const avc=prefix=>({...common,codec:prefix+level,avc:{format:'avc'}});
 const candidates=[];
 async function supported(config){
  try{
   const result=await VideoEncoder.isConfigSupported(config);
   // Unsupported dictionary members are silently removed by WebCodecs.
   return result.supported&&(!config.hardwareAcceleration||!result.config||
    result.config.hardwareAcceleration===config.hardwareAcceleration);
  }catch{return false;}
 }
 if(options.hardware){
  const high={...avc('avc1.6400'),hardwareAcceleration:'prefer-hardware'};
  if(await supported(high))candidates.push(high);
  // Windows MF caps hardware AVC at 4K64. HEVC Main high tier level 5.2
  // can carry 4K120 at the same target bitrate without retiming frames.
  if(options.allowHevc&&width*height<=8912896&&width*height*fps<=1069547520){
   const hevc={...common,codec:'hvc1.1.6.H156.B0',hevc:{format:'hevc'},hardwareAcceleration:'prefer-hardware'};
   if(await supported(hevc))candidates.push(hevc);
  }
 }
 for(const prefix of ['avc1.6400','avc1.4d00','avc1.4200']){
  const config=avc(prefix);
  if(await supported(config)){candidates.push(config);break;}
 }
 if(!candidates.length)throw Error('当前设备不支持此 H.264 分辨率或帧率，请降低一档，或在电脑浏览器导出。');
 return candidates;
}
// hvc1 carries its decoder parameter sets in hvcC, outside the video samples.
function hasHevcParameters(description){
 const data=new Uint8Array(description);
 if(data.length<23||data[0]!==1)return false;
 const word=i=>data[i]*256+data[i+1];
 const required=new Set([32,33,34]); // VPS, SPS, PPS
 let pos=23;
 for(let i=0;i<data[22];i++){
  if(pos+3>data.length)return false;
  const type=data[pos]&63,count=word(pos+1);pos+=3;
  for(let n=0;n<count;n++){
   if(pos+2>data.length)return false;
   const size=word(pos);pos+=2;
   if(size<3||pos+size>data.length||((data[pos]>>1)&63)!==type)return false;
   required.delete(type);pos+=size;
  }
 }
 return !required.size;
}
function bytes64(bytes){
 let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text);
}
function durationLabel(seconds){
 const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;
 return (hours?[hours,minutes,seconds%60]:[minutes,seconds%60]).map(n=>String(n).padStart(2,'0')).join(':');
}
function trackExport(){
 const started=performance.now(),message=document.createTextNode('正在准备地图及编码器…');
 const timing=document.createElement('span');
 timing.setAttribute('role','timer');
 timing.setAttribute('aria-live','off');
 status.replaceChildren(message,'\n',timing);
 let firstFrame,completed=0,total=0;
 const elapsed=()=> '已耗时 '+durationLabel(Math.floor((performance.now()-started)/1000));
 function update(){
  const now=performance.now();
  let remaining='正在估算剩余时间…';
  if(completed){
   const pct=Math.floor(completed*100/total);
   const label='正在生成 '+completed+' / '+total+' 帧 · '+pct+'%';
   if(message.data!==label)message.data=label;
   // Exclude one-time map setup and the codec probe from the measured frame rate.
   if(completed===total)remaining='正在保存…';
   else if(completed>1&&now-firstFrame>=1000){
    const seconds=(now-firstFrame)/1000*(total-completed)/(completed-1);
    remaining='预计剩余 '+durationLabel(Math.ceil(seconds));
   }
  }
  timing.textContent=elapsed()+' · '+remaining;
 }
 update();
 const timer=setInterval(update,1000);
 return {
  frame(done,count){
   completed=done;total=count;
   if(done===1)firstFrame=performance.now();
   if(done===1||done===count)update();
  },
  stop(){clearInterval(timer);return elapsed();}
 };
}
async function encodeVideo(opts,signal,name,fileHandle,tracker){
 const candidates=await codecCandidates(opts);signal.throwIfAborted();
 const {Muxer,StreamTarget}=await import('./mp4-muxer.mjs?v=5.2.2-1');signal.throwIfAborted();
 let encoder,error,needsAbort=false,offset=0,buffered=0,file;
 const queue=[],parts=[];
 const native=!!port;
 if(appHost&&!native)throw Error('此版本 App 尚未提供视频保存接口，请更新 App 或使用手机浏览器。');
 // Wait for capacity, not for the entire codec pipeline to empty.
 let wake;
 async function waitForCapacity(){
  if(!('ondequeue' in encoder))return encoder.flush();
  while(encoder.encodeQueueSize>=6&&!error){
   signal.throwIfAborted();
   await new Promise(resolve=>{
    wake=()=>{
     signal.removeEventListener('abort',wake);
     encoder.removeEventListener('dequeue',wake);
     wake=null;
     resolve();
    };
    signal.addEventListener('abort',wake);
    encoder.addEventListener('dequeue',wake);
   });
   signal.throwIfAborted();
  }
 }
 async function drain(){
  while(queue.length){
   signal.throwIfAborted();
   const bytes=queue.shift();
   if(native){
    for(let i=0;i<bytes.length;i+=256*1024){signal.throwIfAborted();await nativeRequest('chunk',{data:bytes64(bytes.subarray(i,i+256*1024))});}
   }else if(file){await file.write(bytes);}
   else{
    buffered+=bytes.length;
    if(buffered>640*1024*1024)throw Error('浏览器暂存的视频超过640MB，请缩小导出范围或降低画质。');
    parts.push(bytes);
   }
  }
 }
 try{
  if(native){needsAbort=true;await nativeRequest('begin',{name});signal.throwIfAborted();}
  else if(fileHandle)file=await fileHandle.createWritable();
  const target=new StreamTarget({chunked:true,chunkSize:512*1024,onData(data,position){
   if(position!==offset){error=Error('视频封装顺序异常');return;}
   offset+=data.length;queue.push(data.slice());
  }});
  let muxer,format;
  // Hold frame zero outside the MP4 stream until the selected encoder
  // has produced a usable keyframe. Never switch codecs after that point.
  async function startEncoder(frame){
   for(const config of candidates){
    let first;
    const attempt=new VideoEncoder({output:(chunk,meta)=>{
     if(encoder!==attempt)return;
     if(!muxer){first={chunk,meta};return;}
     try{muxer.addVideoChunk(chunk,meta);}catch(e){error=e;}
     if(error)wake?.();
    },error:e=>{if(encoder===attempt){error=e;wake?.();}}});
    encoder=attempt;
    try{
     encoder.configure(config);
     encoder.encode(frame,{keyFrame:true});await encoder.flush();
     signal.throwIfAborted();
     if(error)throw error;
     if(first?.chunk.type!=='key')throw Error('编码器没有生成首个关键帧');
     if(config.hevc&&!hasHevcParameters(first.meta?.decoderConfig?.description))throw Error('缺少 HEVC 封装信息');
    }catch(e){
     if(encoder.state!=='closed')encoder.close();
     encoder=null;error=null;
     signal.throwIfAborted();
     if(config===candidates.at(-1))throw e;
     continue;
    }
    format=config.hevc?'HEVC':'H.264';
    if(opts.hardware){
     const mode=config.hardwareAcceleration?'已请求硬件编码':'硬编不可用，已改为自动选择';
     $('videoEstimate').textContent+=' · '+format+' · '+mode;
    }
    muxer=new Muxer({target,video:{codec:config.hevc?'hevc':'avc',width:opts.width,height:opts.height,frameRate:opts.fps},fastStart:'fragmented',minFragmentDuration:1});
    muxer.addVideoChunk(first.chunk,first.meta);
    return;
   }
  }
  // Probe the selected codec with the actual first frame, then keep the queue bounded.
  await exportGlobeFrames({...opts,signal,onFrame:async(canvas,i,total)=>{
   signal.throwIfAborted();if(error)throw error;
   const timestamp=Math.round(i*1e6/opts.fps),duration=Math.round((i+1)*1e6/opts.fps)-timestamp;
   const frame=new VideoFrame(canvas,{timestamp,duration});
   try{
    if(i===0)await startEncoder(frame);
    else encoder.encode(frame,{keyFrame:i%opts.fps===0});
   }finally{frame.close();}
   if(encoder.encodeQueueSize>=6)await waitForCapacity();
   if(error)throw error;
   if(queue.length)await drain();
   progress.max=total;progress.value=i+1;
   tracker.frame(i+1,total);
  }});
  await encoder.flush();if(error)throw error;signal.throwIfAborted();muxer.finalize();if(error)throw error;await drain();
  if(!offset)throw Error('没有生成视频数据');
  signal.throwIfAborted();
  if(native){await nativeRequest('finish',{size:offset});needsAbort=false;}
  else if(file){await file.close();file=null;}
  else download(new Blob(parts,{type:'video/mp4'}),name);
  return {native,localFile:!!fileHandle,bytes:offset,format};
 }finally{
  if(encoder&&encoder.state!=='closed')encoder.close();
  if(needsAbort)await nativeRequest('abort').catch(()=>{});
  if(file)await file.abort().catch(()=>{});
  queue.length=0;parts.length=0;
 }
}
form.addEventListener('submit',async e=>{
 e.preventDefault();if(controller)return;
 controller=new AbortController();setBusy(true);progress.value=0;progress.hidden=false;
 status.textContent='正在准备地图及编码器…';
 let tracker;
 try{
  const opts={...options(),hardware:form.hardware.checked,allowHevc:!appHost&&!!form.allowHevc?.checked};
  const name='AtlasLedger-'+new Date().toISOString().replace(/[:.]/g,'-')+'.mp4';
  const fileHandle=!appHost&&form.saveFile.checked&&typeof window.showSaveFilePicker==='function'?
   await window.showSaveFilePicker({suggestedName:name,types:[{description:'MP4 视频',accept:{'video/mp4':['.mp4']}}]}):null;
  controller.signal.throwIfAborted();
  tracker=trackExport();
  const result=await encodeVideo(opts,controller.signal,name,fileHandle,tracker);
  status.textContent=(result.native?'已保存到手机相册':result.localFile?'已保存到指定文件':'已生成视频，交由浏览器下载')+' · '+result.format+' · '+(result.bytes/1048576).toFixed(1)+' MiB';
 }catch(e){status.textContent=controller.signal.aborted||e.name==='AbortError'?'已取消导出。':'导出未完成：'+e.message;}
 finally{
  if(tracker)status.append('\n'+tracker.stop());
  controller=null;setBusy(false);progress.hidden=true;preview();
 }
});
