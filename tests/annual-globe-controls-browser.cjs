// Run from the checkout root: CHROMIUM=/path/to/chrome node tests/annual-globe-controls-browser.cjs
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
(async()=>{const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:'chrome'}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1200,height:900},reducedMotion:'no-preference',serviceWorkers:'block'}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="journey.css"><main id="root"></main><script src="land.js"></script><script>window.el=id=>document.getElementById(id);window.modal=()=>{};window.year=2026;</script><script src="globe.js"></script><script src="flat.js"></script><script>const city=(id,name,lon,connectFromPrevious=false)=>({id,name,lon,lat:30,country:"合成地区",date:"2026-01-02",kind:"city",source:"合成测试",evidence:"合成测试",connectFromPrevious,confirmed:true,transportFromPrevious:connectFromPrevious?"highspeed":"",tripId:"synthetic"});window.AnnualRealFootprint={year:2026,real:true,stops:[city("a","合成甲",100),city("b","合成乙",107,true),city("a","合成甲",100,true)],canceled:[],rejected:[],duplicates:0,cityCount:2,countryCount:1};document.getElementById("root").innerHTML=footprintMarkup(2026);initGlobe(2026);</script>';
 const base=process.env.ANNUAL_ROOT||'annual';await p.route('**/*',async r=>{const u=new URL(r.request().url()),f=u.pathname.split('/').at(-1);if(u.host!=='annual.test')return r.abort();if(!f)return r.fulfill({body:html,contentType:'text/html'});return r.fulfill({body:await fs.readFile(path.join(base,f)),contentType:f.endsWith('.css')?'text/css':'text/javascript'});});
 await p.goto('https://annual.test/');await p.waitForFunction(()=>earthReady()&&footprintState?.f.stops.length===3);
 await p.locator('[data-globe-mode=flat]').click();await p.waitForFunction(()=>footprintState.markers.length===2);
 const marker=await p.evaluate(()=>{const a=footprintState.markers.find(m=>m.index===0),b=footprintState.markers.find(m=>m.index===1);return {x:b.x,y:b.y,dist:Math.hypot(a.x-b.x,a.y-b.y)}});assert(marker.dist>2&&marker.dist<17);
 await p.locator('#globeCanvas').scrollIntoViewIfNeeded();const box=await p.locator('#globeCanvas').boundingBox();await p.mouse.click(box.x+marker.x,box.y+marker.y);
 assert.equal(await p.locator('[data-globe-index="1"]').getAttribute('aria-pressed'),'true','a valid nearby marker must not steal an exact click');
 await p.locator('[data-globe-mode=sphere]').click();await p.locator('[data-globe-index="0"]').click();await p.waitForFunction(()=>!footprintState.anim);
 await p.locator('#globePlay').click();
 const paused=await p.evaluate(async()=>{
  const snap=()=>{const s=footprintState;return {step:s.player?.step,index:s.index,phase:s.cameraPhase,q:s.routeProgress,lat:s.lat,lon:s.lon,zoom:s.zoom,point:s.flightPoint?.slice()}};
  const sleep=ms=>new Promise(r=>setTimeout(r,ms)),button=el('globePlay');
  for(let n=0;n<1500;n++){if(footprintState.play&&footprintState.cameraPhase==='fly'&&footprintState.routeProgress>.1&&footprintState.routeProgress<.8)break;await sleep(20);}
  const before=snap();button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,buttons:1,isPrimary:true,pointerType:'touch',pointerId:1}));
  const stopped=!footprintState.play;const stall=performance.now();while(performance.now()-stall<400){}await sleep(950);
  button.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,buttons:0,isPrimary:true,pointerType:'touch',pointerId:1}));
  button.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,detail:1}));await sleep(400);
  const frozen=snap(),stayedPaused=!footprintState.play;
  button.click();const resumed=snap(),resumedPlaying=footprintState.play;
  const firstFrame=await new Promise(resolve=>{const draw=window.drawGlobe;window.drawGlobe=function(s){const result=draw.call(this,s);window.drawGlobe=draw;resolve(snap());return result}});
  button.click();return{before,stopped,frozen,stayedPaused,resumed,resumedPlaying,firstFrame};
 });
 assert.equal(paused.before.phase,'fly');assert.ok(paused.before.q>.1&&paused.before.q<.8);
 assert.equal(paused.stopped,true,'pause on press');assert.equal(paused.stayedPaused,true,'release must not resume');
 assert.equal(paused.resumedPlaying,true);for(const field of ['frozen','resumed','firstFrame'])assert.deepEqual(paused[field],paused.before,field+' must keep the same rendered position');
 assert.match(await p.locator('#globeCurrent small').textContent(),/途中/);
 await p.locator('[data-globe-zoom="1"]').click();assert.equal(await p.locator('#globePlay').getAttribute('aria-label'),'播放足迹');assert.doesNotMatch(await p.locator('#globeCurrent small').textContent(),/途中/,'explicit stop must refresh the travel status');
 assert.deepEqual(errors,[]);console.log('PASS nearest marker, slow-frame immediate pause/resume and stopped travel status');await p.close();
}finally{await browser.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
