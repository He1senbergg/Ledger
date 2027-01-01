const {chromium}=require('playwright-core');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');

const types={'.bin':'application/octet-stream','.html':'text/html;charset=UTF-8','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml','.css':'text/css'};
const visits=[
 {uid:'local:export-a',name:'Export A',lat:31.23,lon:121.47,date:'2026-01-01',country:'中国',kind:'city',tripId:'manual:export',tripTitle:'Export demo',connectFromPrevious:false},
 {uid:'local:export-b',name:'Export B',lat:30.27,lon:120.16,date:'2026-01-02',country:'中国',kind:'city',tripId:'manual:export',tripTitle:'Export demo',connectFromPrevious:true,transportFromPrevious:'highspeed'},
 {uid:'local:other',name:'Other year',lat:35.0,lon:135,date:'2025-01-01',country:'日本',kind:'city',connectFromPrevious:false}
];
async function run(browser,dir,{width,height,ratio,resolution,fps,native=false,single=false,failure=false,allowHevc=false}){
 const touch=width<800,ctx=await browser.newContext({viewport:{width,height},screen:{width,height},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,acceptDownloads:true,serviceWorkers:'block'});
 const p=await ctx.newPage(),errors=[];
 const host=native?'atlas.test.appassets.androidplatform.net':'atlas.test';
 const file=path.join(dir,ratio.replace(':','-')+'-'+fps+(native?'-native':'')+'.mp4');
 let saved,bytes=0;
 const nativeResult=new Promise(resolve=>{saved=resolve;});
 if(native){
  await p.exposeBinding('testVideoSave',async(_,request)=>{
   switch(request.action){
    case 'begin':await fs.writeFile(file+'.pending','');bytes=0;break;
    case 'chunk':{const chunk=Buffer.from(request.data,'base64');assert.ok(chunk.length>0&&chunk.length<=256*1024);await fs.appendFile(file+'.pending',chunk);bytes+=chunk.length;break;}
    case 'finish':assert.equal(request.size,bytes);await fs.rename(file+'.pending',file);saved('native');break;
    case 'abort':await fs.rm(file+'.pending',{force:true});bytes=0;break;
    default:throw Error('unknown action');
   }
  });
  await p.addInitScript(()=>{
   addEventListener('DOMContentLoaded',()=>{
    const pair=new MessageChannel();
    let dropBegin=true;
    pair.port1.onmessage=async({data})=>{const request=JSON.parse(data);try{await window.testVideoSave(request);
     if(dropBegin&&request.action==='begin'){dropBegin=false;return;}
     pair.port1.postMessage(JSON.stringify({id:request.id,ok:true}));}catch(e){pair.port1.postMessage(JSON.stringify({id:request.id,error:e.message}));}};
    window.postMessage('ledger-atlas-video',location.origin,[pair.port2]);
   });
  });
 }
 p.setDefaultTimeout(20000);
 p.on('pageerror',err=>errors.push(err.message));
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.host!==host||!/^\/(atlas|annual)\//.test(u.pathname))return r.abort();
  const file=path.join(__dirname,'..',u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);
  return r.fulfill({contentType:types[path.extname(file)],body:await fs.readFile(file)});
 });
 await p.goto('https://'+host+'/atlas/');
 // The fractional duration of this leg rounds down when subtracting its start time.
 const route=native?[visits[0],{...visits[1],lon:120.18},visits[2]]:visits;
 await p.evaluate(visits=>localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits})),single?[visits[0],visits[2]]:route);
 await p.reload();
 await p.waitForFunction(()=>footprintState?.lighting?.ready&&footprintState.showAll);
 await p.selectOption('#yearFilter','2026');
 await p.waitForFunction(count=>footprintState.f.stops.length===count&&footprintState.lighting?.ready,single?1:2);
 const old=await p.evaluate(()=>[footprintState.index,footprintState.lat,footprintState.lon,footprintState.zoom,footprintState.showAll,localStorage.getItem('atlasledger.visits.v1')]);
 await p.locator('#exportVideo').click();
 await p.selectOption('[name=ratio]',ratio);
 await p.selectOption('[name=resolution]',resolution);
 await p.selectOption('[name=fps]',String(fps));
 const hardware=p.locator('[name=hardware]'),hevc=p.locator('[name=allowHevc]');
 assert.equal(await hevc.isVisible(),false);
 await hardware.check();
 assert.equal(await hevc.isVisible(),!native);
 assert.ok(await p.locator('#videoExport').evaluate(d=>d.scrollWidth<=d.clientWidth));
 if(allowHevc)await hevc.check();
 else await hardware.uncheck();
 const size=await p.locator('#videoEstimate').innerText();
 const [w,h]=size.match(/(\d+) × (\d+)/).slice(1).map(Number);
 if(native){
  await p.locator('#videoStart').click();
  await p.locator('#videoStatus').filter({hasText:'手机保存响应超时'}).waitFor({timeout:40000});
  await assert.rejects(fs.access(file+'.pending'),{code:'ENOENT'});
 }
 if(failure){
  await p.selectOption('[name=ratio]','native');
  await p.setViewportSize({width:height,height:width});
  await p.locator('#videoEstimate').filter({hasText:height+' × '+width}).waitFor();
  await p.setViewportSize({width,height});
  await p.locator('#videoEstimate').filter({hasText:width+' × '+height}).waitFor();
  await p.selectOption('[name=ratio]',ratio);
  let downloads=0;p.on('download',()=>downloads++);
  await p.evaluate(()=>{window.realSupport=VideoEncoder.isConfigSupported;VideoEncoder.isConfigSupported=async()=>({supported:false});});
  await p.locator('#videoStart').click();
  await p.locator('#videoStatus').filter({hasText:'不支持此 H.264'}).waitFor();
  assert.match(await p.locator('#videoStatus').innerText(),/已耗时 \d+:\d+/);
  assert.equal(await p.locator('#videoStatus [role=timer]').count(),0);
  await p.evaluate(()=>{VideoEncoder.isConfigSupported=window.realSupport;delete window.realSupport;});
  await p.evaluate(({w,h})=>{
   window.realContext=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(type,...args){if(type==='2d'&&!this.isConnected&&this.width===w&&this.height===h)return null;return window.realContext.call(this,type,...args);};
  },{w,h});
  await p.locator('#videoStart').click();
  await p.locator('#videoStatus').filter({hasText:'设备无法分配所选尺寸的画布'}).waitFor();
  await p.evaluate(()=>{HTMLCanvasElement.prototype.getContext=window.realContext;delete window.realContext;});
  assert.equal(downloads,0);assert.equal(await p.evaluate(()=>globeExporting),false);
  await p.locator('#videoCancel').click();await p.locator('#globePlay').click();await p.waitForFunction(()=>footprintState.play);await p.locator('#globePlay').click();
  assert.deepEqual(errors,[]);
  for(const index of ['/atlas/terrain/index.js','/annual/terrain-hires/index.js']){
   await p.route('**'+index+'?*',r=>r.abort());
   await p.reload();
   await p.locator('#exportVideo:enabled').click();
   await p.selectOption('[name=resolution]','native');
   await p.selectOption('[name=fps]','30');
   await p.locator('#videoStart').click();
   await p.locator('#videoStatus').filter({hasText:'高清地形索引加载失败'}).waitFor();
   await p.unroute('**'+index+'?*');
   assert.equal(downloads,0);
  }
  assert.deepEqual(errors,[]);
  console.log('Rotation and codec, allocation and terrain index failures PASS');await ctx.close();return;
 }
 // Simulate a driver accepting the configuration but rejecting allocation.
 // The real software encoder must still export from frame zero.
 if(native){
  await p.locator('[name=hardware]').check();
  await p.evaluate(()=>{
   const supported=VideoEncoder.isConfigSupported.bind(VideoEncoder),configure=VideoEncoder.prototype.configure;
   VideoEncoder.isConfigSupported=opts=>opts.hardwareAcceleration==='prefer-hardware'?Promise.resolve({supported:true}):supported(opts);
   VideoEncoder.prototype.configure=function(opts){
    if(opts.hardwareAcceleration==='prefer-hardware'){
     const {hardwareAcceleration,...base}=opts;
     window.expectedConfig=JSON.stringify(base);
     throw Error('test allocation failure');
    }
    window.sameConfig=JSON.stringify(opts)===window.expectedConfig;
    return configure.call(this,opts);
   };
  });
 }
 // Headless shells may keep all tabs visible. Exercise the exact hidden/visible
 // events during a real encode, and verify that the pipeline stays bounded.
 await p.evaluate(()=>{
  const {encode,flush}=VideoEncoder.prototype;
  const attempts=new WeakMap();
  VideoEncoder.prototype.encode=function(...args){
   if(!attempts.has(this))attempts.set(this,{frames:0,flushes:0,peak:0,hiddenFrames:0});
   const stats=window.exportStats=attempts.get(this);
   encode.apply(this,args);
   stats.peak=Math.max(stats.peak,this.encodeQueueSize);
   if(++stats.frames===2||stats.frames===14){
    if(stats.frames===2)Object.defineProperty(document,'hidden',{value:true,configurable:true});
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
   }
   if(document.hidden)stats.hiddenFrames++;
  };
  VideoEncoder.prototype.flush=function(){attempts.get(this).flushes++;return flush.call(this);};
 });
 const result=native?nativeResult:p.waitForEvent('download',{timeout:900000}).then(async d=>{await d.saveAs(file);return 'download';});
 await p.locator('#videoStart').click();
 const timer=setInterval(async()=>{try{console.log('progress',width, height,await p.locator('#videoStatus').innerText());}catch{}},15000);
 const issue=p.locator('#videoStatus').filter({hasText:/导出未完成|已取消导出/}).waitFor({timeout:900000}).then(async()=>{throw Error(await p.locator('#videoStatus').innerText());});
 try{await Promise.race([result,issue]);}finally{clearInterval(timer);}
 await p.waitForFunction(()=>!document.querySelector('#videoStart').disabled);
 assert.match(await p.locator('#videoStatus').innerText(),/已耗时 \d+:\d+/);
 assert.equal(await p.locator('#videoStatus [role=timer]').count(),0);
 const audit=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,avg_frame_rate,duration,nb_read_frames:frame=best_effort_timestamp_time','-show_frames','-count_frames','-of','json',file],{encoding:'utf8',maxBuffer:4*1024*1024}));
 const info=audit.streams[0];
 assert.ok(info.codec_name==='h264'||(allowHevc&&info.codec_name==='hevc'));
 assert.ok((await p.locator('#videoStatus').innerText()).includes(info.codec_name==='hevc'?'HEVC':'H.264'));
 assert.equal(info.width,w);assert.equal(info.height,h);
 const [n,d]=info.avg_frame_rate.split('/').map(Number);assert.ok(Math.abs(n/d-fps)<.05,JSON.stringify(info));
 assert.ok(Number(info.duration)>3);
 assert.equal(Number(info.nb_read_frames),Number(await p.locator('#videoProgress').getAttribute('max')));
 const stats=await p.evaluate(()=>window.exportStats);
 if(native)assert.equal(await p.evaluate(()=>window.sameConfig),true);
 assert.equal(stats.frames,Number(info.nb_read_frames));
 assert.ok(stats.hiddenFrames>=12);
 assert.ok(stats.peak<=6);
 assert.equal(stats.flushes,2);
 assert.ok(Math.abs(Number(info.duration)-Number(info.nb_read_frames)/fps)<.05);
 const pts=audit.frames.map(frame=>Number(frame.best_effort_timestamp_time));
 assert.equal(pts.length,Number(info.nb_read_frames));
 assert.ok(pts.every((time,i)=>Math.abs(time-pts[0]-i/fps)<.002),'presentation timestamps must follow the requested cadence');
 // Exercise actual consecutive moving frames, not a held final image.
 const movingTime=await p.evaluate(async ({ratio,resolution,fps,single})=>{
  const moduleURL=performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/atlas/video-export.mjs').name;
  const {dimensions}=await import(moduleURL);
  const canvas=document.getElementById('globeCanvas'),opts=dimensions(ratio,resolution,{screenWidth:screen.width,screenHeight:screen.height,devicePixelRatio:window.devicePixelRatio,viewWidth:canvas.clientWidth,viewHeight:canvas.clientHeight});
  const live=footprintState,{phases}=globeExportPlan({...live,...live.client.initial,exporting:true,width:opts.logicalWidth,height:opts.height*opts.logicalWidth/opts.width},fps);
  let t=0;for(const phase of phases){if(single?phase.kind==='focus':phase.kind==='fly')return (t+phase.ms*.4)/1000;t+=phase.ms;}
  throw Error('Fixture lacks a moving phase');
 },{ratio,resolution,fps,single});
 const movingFrames=execFileSync('ffmpeg',['-v','error','-threads','2','-ss',String(movingTime),'-i',file,'-frames:v','8','-vf','scale=320:180','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:2*1024*1024});
 const stride=320*180*3;assert.equal(movingFrames.length,8*stride);
 let changed=0;for(let i=1;i<8;i++)if(!movingFrames.subarray((i-1)*stride,i*stride).equals(movingFrames.subarray(i*stride,(i+1)*stride)))changed++;
 assert.ok(changed>=3,'moving phase must contain changing frames');
 console.log('PTS and consecutive motion PASS',pts.length,changed);
 // Decode real early, middle, and final frames. Verify the map changes and is opaque/nonblank.
 const frames=[];
 for(const q of [.1,.5,.95]){
  const frame=execFileSync('ffmpeg',['-v','error','-threads','2','-ss',String(Number(info.duration)*q),'-i',file,'-frames:v','1','-vf','scale=160:90','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1024*1024});
  assert.equal(frame.length,160*90*3);assert.ok(frame.some(v=>v>100));frames.push(frame);
 }
 assert.notDeepEqual(frames[0],frames[1]);assert.notDeepEqual(frames[1],frames[2]);
 assert.deepEqual(await p.evaluate(()=>[footprintState.index,footprintState.lat,footprintState.lon,footprintState.zoom,footprintState.showAll,localStorage.getItem('atlasledger.visits.v1')]),old);
 // Cancellation leaves the map usable and does not start another download.
 let downloads=0;p.on('download',()=>downloads++);
 await p.locator('#videoStart').click();
 await p.waitForFunction(()=>Number(document.querySelector('#videoProgress').value)>0,null,{timeout:60000});
 assert.match(await p.locator('#videoStatus [role=timer]').innerText(),/已耗时 .*剩余/);
 await p.locator('#videoCancel').click();
 await p.waitForFunction(()=>!document.querySelector('#videoStart').disabled);
 assert.match(await p.locator('#videoStatus').innerText(),/已取消/);assert.equal(downloads,0);if(native)await assert.rejects(fs.access(file+'.pending'));
 assert.equal(await p.locator('#videoStatus [role=timer]').count(),0);
 await p.locator('#videoCancel').click();
 await p.locator('#globePlay').click();await p.waitForFunction(()=>footprintState.play);await p.locator('#globePlay').click();
 assert.deepEqual(errors,[]);
 console.log(width,height,ratio,size,info,'PASS');
 await ctx.close();
}
(async()=>{
 const options=process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:'chrome'};
 const browser=await chromium.launch({...options,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'atlas-video-test-'));
 try{
  const variants=[
   {width:1280,height:800,ratio:'16:9',resolution:'1920',fps:30},
   {width:390,height:844,ratio:'9:20',resolution:'native',fps:60},
   {width:1280,height:800,ratio:'16:9',resolution:'3840',fps:60},
   {width:320,height:640,ratio:'9:20',resolution:'native',fps:30,native:true},
   {width:320,height:640,ratio:'9:20',resolution:'native',fps:120,single:true},
   {width:1280,height:800,ratio:'16:9',resolution:'3840',fps:60,single:true},
   {width:320,height:640,ratio:'9:20',resolution:'native',fps:30,single:true,failure:true},
   {width:1280,height:800,ratio:'16:9',resolution:'3840',fps:120,allowHevc:true}
  ];
  for(const [i,v] of variants.entries())if(process.env.ATLAS_VIDEO_CASE==null||Number(process.env.ATLAS_VIDEO_CASE)===i)await run(browser,dir,v);
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
