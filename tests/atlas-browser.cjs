const {chromium}=require('playwright-core');
const path=require('node:path');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');

async function run(browser,width,height){
 const touch=width<800;
 const ctx=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,serviceWorkers:'block'});
 const p=await ctx.newPage(),errors=[];
 p.setDefaultTimeout(10000);
 p.on('pageerror',err=>errors.push(err.message));
 const types={'.html':'text/html;charset=UTF-8','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml','.css':'text/css'};
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.host!=='atlas.test'||!/^\/(atlas|annual)\//.test(u.pathname))return r.abort();
  const file=path.join(__dirname,'..',u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);
  return r.fulfill({contentType:types[path.extname(file)],body:await fs.readFile(file)});
 });
 await p.goto('https://atlas.test/atlas/');
 const seed=async()=>{
 const v=[['A',30,120,'2025-01-01'],['B',35,131,'2025-01-02'],['C',39,-122,'2025-01-03'],['A',30,120,'2026-03-04'],['E',22,114,'2026-03-05']];
 await p.evaluate(visits=>localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits})),v.map(([name,lat,lon,date],i)=>({uid:'local:mock'+i,name:'Demo '+name,lat,lon,date,country:lon<0?'B':'A',tripTitle:'Trip '+date.slice(0,4),tripId:'manual:Trip '+date.slice(0,4),evidence:'Memo '+i,kind:'city',connectFromPrevious:i>0&&i!==3,transportFromPrevious:'plane'})));
 await p.reload();
 await p.waitForFunction(()=>footprintState?.markers.length&&footprintState.showAll);
 };

 const click=s=>p.locator(s).first().click(),fill=(s,v)=>p.locator(s).fill(v);
 await click('#add');await fill('[name="name"]','Test Addition');await click('#mapPick');
 await click('#zoomIn');await click('#accept');
 await fill('[name="date"]','1982');await fill('[name="evidence"]','One');
 await click('button[type=submit]');await p.locator('[data-again]').waitFor();await click('[data-again]');
 await fill('[name="evidence"]','Two');await click('button[type=submit]');await p.locator('[data-again]').waitFor();
 assert.equal(await p.locator('.entry').count(),2);
 await click('[data-edit]');await fill('[name="evidence"]','Three');await click('button[type=submit]');await p.locator('[data-again]').waitFor();
 assert.match(await p.locator('#detailBody').innerText(),/Three/);
 p.once('dialog',d=>d.accept());await click('[data-remove]'); await p.waitForFunction(()=>footprintState?.f.stops.length===1);
 assert.equal(await p.evaluate(()=>footprintState.f.stops.length),1);
 await seed();
 const hit=await p.evaluate(()=>footprintState.markers[0]);
 if(width<800)await p.touchscreen.tap(hit.x,hit.y);else await p.mouse.click(hit.x,hit.y);
 await p.locator('[data-again]').waitFor();assert.equal(await p.locator('.entry').count(),2);await click('#close');
 await p.selectOption('#yearFilter','2026');assert.equal(await p.evaluate(()=>footprintState.f.stops.length),2);
 await p.selectOption('#yearFilter','');await p.selectOption('#tripFilter',{label:'Trip 2025'});assert.equal(await p.evaluate(()=>footprintState.f.stops.length),3);
 await click('#globePlay');await p.waitForFunction(()=>footprintState.index===1,null,{timeout:30000});
 await click('#globePlay');assert.equal(await p.evaluate(()=>footprintState.play),false);
 await click('#world');assert.equal(await p.evaluate(()=>footprintState.showAll),true);
 await click('#library');await fill('#query','Demo B');await click('[data-visit]');await click('[data-locate]');assert.equal(await p.evaluate(()=>footprintState.index),1);
 await click('#world');
 if(width<800){
 const dev=await ctx.newCDPSession(p);
 const touch=(type,points)=>dev.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
 const x=Math.floor(width/2),y=Math.floor(height/2);
 await touch('touchStart',[[x,y]]);await touch('touchMove',[[x,y+40]]);await touch('touchEnd',[]);assert.ok(await p.evaluate(()=>footprintState.lat)>30);
 await touch('touchStart',[[x-30,y],[x+30,y]]);await touch('touchMove',[[x-80,y],[x+80,y]]);await touch('touchEnd',[]);assert.ok(await p.evaluate(()=>footprintState.zoom)>1.8);
 }
 await p.goto('https://atlas.test/atlas/?year=2026&readonly=1');
 await p.waitForFunction(()=>footprintState?.f.stops.length===2);
 assert.equal(await p.locator('#add').isDisabled(),true);
 await click('#library');
 await click('[data-visit]');
 assert.equal(await p.locator('[data-edit],[data-remove],[data-again]').count(),0);
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log(width,height,'Atlas browser PASS');
}

(async()=>{
 const options=process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:'chrome'};
 const browser=await chromium.launch({...options,headless:true});
 try{
  for(const [w,h] of [[390,844],[1280,800]])await run(browser,w,h);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
