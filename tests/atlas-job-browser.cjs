const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright-core');
const types={'.html':'text/html;charset=UTF-8','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml','.css':'text/css','.bin':'application/octet-stream'};
const route=[
 {name:'东京',lat:35.6762,lon:139.6503,date:'2025-01-03'},
 {name:'上海',lat:31.2304,lon:121.4737,date:'2026-01-01'},
 {name:'杭州',lat:30.2741,lon:120.1551,date:'2026-01-02',connectFromPrevious:true,transportFromPrevious:'highspeed'}
].map((v,i)=>({...v,uid:'local:secret-'+i,tripId:'secret-trip',tripTitle:'secret-title',evidence:'secret-notes',kind:'city'}));

async function check(browser,{width,height,userAgent,android=false,windows=false}){
 const mobile=width<800;
 const context=await browser.newContext({viewport:{width,height},userAgent,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
 const page=await context.newPage(),errors=[];
 const host=android?'atlas.test.appassets.androidplatform.net':'atlas.test';
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.host!==host||!/^\/(atlas|annual)\//.test(u.pathname)){
   errors.push('Unexpected request');return r.abort();
  }
  const file=path.join(__dirname,'..',u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);
  return r.fulfill({contentType:types[path.extname(file)],body:await fs.readFile(file)});
 });
 await page.addInitScript(visits=>localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits})),route);
 await page.goto('https://'+host+'/atlas/?year=2026');
 await page.waitForFunction(()=>footprintState?.lighting?.ready&&footprintState.f.stops.length===2);
 await page.click('#exportVideo');
 const dialog=page.locator('#videoExport'),button=page.locator('#videoJob');
 assert.equal(await button.isVisible(),windows);
 const choice=page.locator('#videoWindowsCodec');
 assert.equal(await choice.isVisible(),windows);
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
 assert.ok(await page.locator('#videoStart').isEnabled());
 if(windows){
  await page.selectOption('[name=ratio]','16:9');
  await page.selectOption('[name=fps]','120');
  const help=await page.locator('#videoJobHelp').innerText();
  assert.match(help,/Atlas\.exe/);assert.match(help,/坐标/);
  assert.match(await page.locator('#videoJobHelp a').getAttribute('href'),/releases\/tag\/atlas-windows-v0\.4\.0$/);
  assert.equal(await choice.inputValue(),'avc');
  const webEstimate=await page.locator('#videoEstimate').innerText();
  await context.setOffline(true);
  const {validateJob}=await import('../atlas/render-job.mjs');
  for(const codec of ['avc','avc-fast','hevc','av1','av1-fast']){
   await choice.selectOption(codec);
   assert.equal(await page.locator('#videoEstimate').innerText(),webEstimate);
   assert.match(await page.locator('#videoWindowsSize').innerText(),codec==='av1-fast'?/400\.0 Mbps · 预计 281 MB/:['avc-fast','av1'].includes(codec)?/238\.9 Mbps · 预计 168 MB/:/159\.3 Mbps · 预计 112 MB/);
   const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
   assert.match(file.suggestedFilename(),/^AtlasLedger-.*\.atlas-job$/);
   const payload=await fs.readFile(await file.path(),'utf8');
   assert.doesNotMatch(payload,/secret|2026-01|https:|token|storage/i);
   const job=validateJob(JSON.parse(payload));
   assert.deepEqual(job.stops.map(v=>v.name),['上海','杭州']);
   assert.deepEqual(job.past.map(v=>v.name),['东京']);
   const {width:w,height:h,fps}=job.options;
   assert.deepEqual([w,h,fps,job.options.codec,job.summary,job.lit],[3840,2160,120,codec,true,true]);
   assert.equal(await page.evaluate(opts=>globeExportLength(opts)*opts.fps,job.options),674);
   assert.match(await page.locator('#videoStatus').innerText(),/已请求下载/);
   assert.equal(await page.evaluate(()=>globeExporting),false);
   await file.delete();
  }
 }
 await page.click('#videoCancel');
 assert.ok(!await dialog.isVisible());
 assert.deepEqual(errors,[]);
 await context.close();
 console.log(width,height,host,windows?'Windows job':'web or mobile', 'PASS');
}

(async()=>{
 const executablePath=process.env.CHROMIUM;
 assert.ok(process.platform==='linux'&&executablePath,'Use native Linux CHROMIUM in Linux or WSL');
 const file=await fs.open(executablePath);
 try{
  const header=Buffer.alloc(4);
  await file.read(header);
  assert.equal(header.toString('hex'),'7f454c46');
 }finally{await file.close();}
 const browser=await chromium.launch({executablePath,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  await check(browser,{width:1280,height:800,userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',windows:true});
  await check(browser,{width:390,height:844,userAgent:'Mozilla/5.0 (Linux; Android 15) Mobile',android:true});
  await check(browser,{width:360,height:740,userAgent:'Mozilla/5.0 (Linux; Android 15) Mobile'});
  await check(browser,{width:1280,height:720,userAgent:'Mozilla/5.0 (X11; Linux x86_64)'});
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
