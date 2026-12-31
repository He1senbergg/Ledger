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
 const types={'.bin':'application/octet-stream','.html':'text/html;charset=UTF-8','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml','.css':'text/css'};
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.host!=='atlas.test'||!/^\/(atlas|annual)\//.test(u.pathname))return r.abort();
  const file=path.join(__dirname,'..',u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);
  return r.fulfill({contentType:types[path.extname(file)],body:await fs.readFile(file)});
 });
 await p.goto('https://atlas.test/atlas/');
 const seed=async()=>{
 const v=[['A',30,120,'2025-01-01'],['B',35.01,135.77,'2025-01-02'],['C',39,-122,'2025-01-03'],['A',30,120,'2026-03-04'],['E',22.54,114.06,'2026-03-05']];
 await p.evaluate(visits=>localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits})),v.map(([name,lat,lon,date],i)=>({uid:'local:mock'+i,name:'Demo '+name,lat,lon,date,country:lon<0?'B':'A',tripTitle:'Trip '+date.slice(0,4),tripId:'manual:Trip '+date.slice(0,4),evidence:'Memo '+i,kind:i===4?'transit':i===2?'pass':'city',connectFromPrevious:i>0&&i!==3,transportFromPrevious:'plane'})));
 await p.reload();
 await p.waitForFunction(()=>footprintState?.markers.length&&footprintState.showAll);
 };

 const click=s=>p.locator(s).first().click(),fill=(s,v)=>p.locator(s).fill(v);
 await click('#add');await fill('[name="name"]','Test Addition');await click('#mapPick');
 await click('#zoomIn');await click('#accept');
 await fill('[name="date"]','1982');await fill('[name="evidence"]','One');
 await click('#visit button[type=submit]');await p.locator('[data-again]').waitFor();await click('[data-again]');
 await fill('[name="evidence"]','Two');await click('#visit button[type=submit]');await p.locator('[data-again]').waitFor();
 assert.equal(await p.locator('.entry').count(),2);
 await click('[data-edit]');await fill('[name="evidence"]','Three');await click('#visit button[type=submit]');await p.locator('[data-again]').waitFor();
 assert.match(await p.locator('#detailBody').innerText(),/Three/);
 p.once('dialog',d=>d.accept());await click('[data-remove]'); await p.waitForFunction(()=>footprintState?.f.stops.length===1);
 assert.equal(await p.evaluate(()=>footprintState.f.stops.length),1);
 await seed();
 await click('#library');await click('[data-routes]');await click('[data-route="manual:Trip 2026"]');
 await click('[data-stop="1"]');
 await fill('[name="overviewName"]','District');
 await click('#visit button[type=submit]');await click('[data-save-route]');
 await p.waitForFunction(()=>document.querySelector('#tripFilter').value==='manual:Trip 2026');
 assert.equal(await p.evaluate(()=>footprintState.f.stops.at(-1).name),'Demo E');
 await p.selectOption('#tripFilter','');
 await p.waitForFunction(()=>footprintState.f.stops.at(-1)?.name==='District');
 await click('#library');await fill('#query','District');await click('[data-visit]');
 assert.equal(await p.locator('#detailTitle').textContent(),'Demo E');
 await click('[data-locate]');
 await p.waitForFunction(()=>footprintState.f.stops[footprintState.index].name==='Demo E');
 await p.selectOption('#tripFilter','');
 await p.waitForFunction(()=>footprintState?.markers.length&&footprintState.showAll);
 const hit=await p.evaluate(()=>footprintState.markers[0]);
 if(width<800)await p.touchscreen.tap(hit.x,hit.y);else await p.mouse.click(hit.x,hit.y);
 await p.locator('[data-again]').waitFor();assert.equal(await p.locator('.entry').count(),2);await click('#close');
 assert.equal(await p.locator('#lights').getAttribute('aria-pressed'),'true');
 await p.waitForFunction(()=>footprintState.lighting?.ready);
 assert.equal(await p.evaluate(()=>footprintState.play),false);
 // Check the actual projected fill, then exercise the base layer on its own.
 const geography=await p.evaluate(()=>{
  const s=footprintState,layer=document.createElement('canvas');
  layer.width=390;layer.height=844;
  const c=layer.getContext('2d',{willReadFrequently:true});
  function sample(lon,lat,lit){
   const R=3600,B=rad(lat),L=rad(lon);
   const project=([x,y,z])=>{
    const h=x*Math.cos(L)+z*Math.sin(L);
    return [195+R*(z*Math.cos(L)-x*Math.sin(L)),419-R*(y*Math.cos(B)-h*Math.sin(B)),h*Math.cos(B)+y*Math.sin(B)];
   };
   c.clearRect(0,0,390,844);
   const view={...s,width:390,height:844,lat,lon,zoom:22,showAll:true};
   if(lit)view.client.paint(view,c,project,R);
   else drawGeography(view,c,project,R);
   return c.getImageData(194,418,3,3).data;
  }
  const color=(x,y)=>sample(x,y,true)[17];
  const [[x,y]]=TERRAIN_SEA_LINES.at(-1)[1];
  const sea=sample(x,y,false).some((n,i)=>i%4===3&&n>0);
  sample(75,34,false);
  drawGeography(s,c,([x,y,z])=>[180+deg(Math.atan2(z,x)),90-deg(Math.asin(y)),1],1,true);
  return [color(93.82,27.59),color(121,23.8),color(77.2,28.6),color(74.8,34.1),sea];
 });
 assert.ok(geography[0]>50&&geography[0]===geography[1]);
 assert.ok(geography[2]<25&&geography[3]<25&&geography[4]);
 // Check actual path strokes at rest and in flight, with lighting enabled.
 const painted=await p.evaluate(()=>{
  const s=footprintState,c=document.createElement('canvas').getContext('2d');
  const results=[];
  for(const overview of [true,false]){
   let lines=0;
   c.stroke=()=>{if(Math.abs(c.lineWidth-1.55)<.001)lines++};
   s.client.paint({...s,showAll:overview,index:2,routeProgress:.5,
    flightPoint:overview?null:globePoint(s.f.stops[1])},c,()=>[25,25,1],90);
   results.push(lines);
  }
  return results;
 });
 assert.deepEqual(painted,[3,1]);
 // A city before a long flight must be readable on approach, before it lights up.
 const approach=await p.evaluate(()=>{
  const s=footprintState,c=document.createElement('canvas').getContext('2d'),labels=[];
  const a=s.f.stops;
  c.fillText=name=>labels.push(name);
  const project=([x])=>[Math.abs(x-globePoint(a[1])[0])<1e-6?290:95,355,1];
  const view={...s,showAll:false,index:1,routeProgress:.4,flightPoint:globePoint(a[0])};
  s.client.paint(view,c,project,100);
  return [labels.includes(a[1].name),view.lighting.countries.has('JPN')];
 });
 assert.deepEqual(approach,[true,false]);
 assert.equal(await p.locator('#yearFilter').inputValue(),'');
 assert.equal(await p.evaluate(()=>footprintState.f.stops.length),5);
 await p.selectOption('#yearFilter','2026');
 assert.equal(await p.locator('#lights').getAttribute('aria-pressed'),'true');
 await p.waitForFunction(()=>footprintState.lighting?.ready);
 const lights=await p.evaluate(()=>{
  const s=footprintState;
  const {countries,cities}=s.lighting;
  const layer=document.createElement('canvas'),sample={...s,index:1,flightPoint:globePoint(s.f.stops[0]),showAll:false,routeProgress:0};
  s.client.paint(sample,layer.getContext('2d'),()=>[10,10,1],800);
  return [countries.get('CHN'),countries.get('JPN'),countries.has('USA'),[...cities.values()].sort(),[...sample.lighting.cities.values()].sort()];
 });
 assert.deepEqual(lights,[true,false,false,[false,true,true],[false,true]]);
 await click('#fullscreen');
 await p.waitForFunction(()=>document.querySelector('main').classList.contains('immersive'));
 for(const selector of ['#camera','#dock','main>header','footer','.summary'])assert.equal(await p.locator(selector).isVisible(),false);
 const screen=await p.locator('#globeCanvas').boundingBox();
 assert.equal(screen.height,height);
 assert.equal(screen.width,width);
 if(touch)assert.equal(await p.evaluate(()=>!!document.fullscreenElement),false);
 else await p.waitForFunction(()=>!!document.fullscreenElement);
 await click('#screenPlay');
 assert.equal(await p.evaluate(()=>footprintState.play),true);
 await click('#screenPlay');
 assert.equal(await p.evaluate(()=>footprintState.play),false);

 if(touch)await p.touchscreen.tap(22,28);else await p.mouse.click(22,28);
 assert.equal(await p.locator('#camera').isVisible(),false,'tap leaves playback immersive');
 await p.goBack();
 await p.locator('#camera').waitFor();
 assert.equal(new URL(p.url()).pathname,'/atlas/');
 if(touch){
  await p.evaluate(()=>document.documentElement.requestFullscreen=undefined);
  await click('#fullscreen');
  await p.touchscreen.tap(155,350);
  assert.equal(await p.locator('#camera').isVisible(),false);
  await p.setViewportSize({width:height,height:width});
  await p.waitForFunction(()=>footprintState.width>footprintState.height);
  assert.equal(await p.locator('#camera').isVisible(),false);
  await p.goBack();
  await p.locator('#camera').waitFor();
  await p.setViewportSize({width,height});
 }
 await click('#lights');
 await p.selectOption('#yearFilter','2026');assert.equal(await p.evaluate(()=>footprintState.f.stops.length),2);
 await p.selectOption('#yearFilter','');await p.selectOption('#tripFilter',{label:'Trip 2025'});assert.equal(await p.evaluate(()=>footprintState.f.stops.length),3);
 const sequence=await p.evaluate(()=>{
  const s=footprintState;
  const points=[0,1,0,1,0].map((id,i)=>({...s.f.stops[0],lat:30+id*.3,lon:120+id*.4,id,connectFromPrevious:i>0}));
  const route={...s,f:{stops:points},chapters:[{start:0,end:4}]};
  const shots=globePlaybackPlan(route,0);
  return [shots.slice(1,5).map(x=>x.kind),new Set(shots.filter(x=>x.kind==='fly').map(x=>x.target.lon)).size];
 });
 assert.deepEqual(sequence,[['fly','fly','fly','fly'],1]);
 const drift=await p.evaluate(()=>{
  const s=footprintState;
  const points=[0,1,0,0,1.1,2.9,0].map((id,i)=>({...s.f.stops[0],lat:30+id*.6,lon:120+id*1.35,id,tripId:i<3?'a':'b',connectFromPrevious:i!==3&&i!==0}));
  const route={...s,f:{stops:points},chapters:[{start:0,end:2},{start:3,end:6}]};
  const shots=globePlaybackPlan(route,0);
  const frames=shots.filter(x=>x.kind==='fly').flatMap(x=>[0,.25,.5,.75,1].map(t=>{
   const {loc,zoom}=s.client.travel(shots[0].target,x.target,t);
   return [loc.lat,loc.lon,zoom].map(x=>x.toFixed(7)).join(',');
  }));
  return [frames.length,new Set(frames).size,shots.some(x=>x.kind==='relocate')];
 });
 assert.deepEqual(drift,[25,1,false]);
 // A compact loop followed by a distant stop must frame the loop alone.
 const focus=await p.evaluate(()=>{
  const s=footprintState;
  const points=[0,.3,0,-.3,0,.4,0,.4,0,3.2].map((id,i)=>({
   ...s.f.stops[0],lat:30+Math.abs(id)*.3,lon:120+id,id,name:'Test '+id,connectFromPrevious:i>0
  }));
  const route={...s,f:{stops:points},chapters:[{start:0,end:points.length-1}]};
  const shots=globePlaybackPlan(route,0).filter(x=>x.kind==='fly');
  const loop=shots.slice(0,-1).map(x=>x.target);
  return [loop.length,new Set(loop.map(t=>[t.lat,t.lon,t.zoom].join(','))).size,
   Math.abs(loop[0].lon-120)<.2,loop[0].zoom>40,shots.at(-1).target.lon>123];
 });
 assert.deepEqual(focus,[8,1,true,true,true]);
 // A tall cluster should stay below the filters, even at its northern tip.
 if(touch)assert.ok(await p.evaluate(()=>{
  const s=footprintState;
  const points=[30,30.2,33.7].map((lat,id)=>({...s.f.stops[0],lat,lon:120,id,connectFromPrevious:id>0}));
  const route={...s,f:{stops:points},chapters:[{start:0,end:2}]};
  const target=s.client.plan(route,0).filter(p=>p.kind==='fly').at(-1).target;
  const y=s.height/2-3-Math.min(s.width*.414,s.height*.43)*target.zoom*Math.sin(rad(33.7-target.lat));
  return y>document.querySelector('#filters').getBoundingClientRect().bottom+18;
 }),'automatic framing clears filters');
 await click('#globePlay');await p.waitForFunction(()=>footprintState.index===1,null,{timeout:30000});
 await click('#lights');assert.equal(await p.evaluate(()=>footprintState.play),true);
 await click('#globePlay');assert.equal(await p.evaluate(()=>footprintState.play),false);
 const camera=()=>p.evaluate(()=>{const {lat,lon,index,zoom,play,routeProgress}=footprintState;return [lat,lon,index,zoom,play,routeProgress]});
 const paused=await camera();
 await click('#lights');assert.deepEqual(await camera(),paused);
 await click('#lights');assert.deepEqual(await camera(),paused);
 if(touch){
  await p.setViewportSize({width:height,height:width});
  await p.waitForFunction(w=>footprintState.width===w,height);
  const afterTurn=await p.evaluate(()=>{
   const s=footprintState,t=s.player,phase=t.phases[t.step];
   const q=(t.clock-t.started)/phase.ms;
   return [s.index,s.play,s.routeProgress,s.zoom===s.client.travel(t.from,t.to,q).zoom];
  });
  assert.deepEqual(afterTurn,[paused[2],false,paused[5],true]);
  await p.setViewportSize({width,height});
  await p.waitForFunction(w=>footprintState.width===w,width);
 }
 await click('#lights');
 await click('#world');assert.equal(await p.evaluate(()=>footprintState.showAll),true);
 await click('#library');await fill('#query','Demo B');await click('[data-visit]');
 await click('#panelBack');await p.locator('#query').waitFor();
 assert.equal(await p.locator('#query').inputValue(),'Demo B');
 await click('[data-visit]');await p.goBack();await p.locator('#query').waitFor();
 await click('[data-routes]');await click('[data-route]:not([data-route=""])');await click('[data-stop]');
 await click('#mapPick');await p.goBack();await p.locator('#editor').waitFor();
 await p.goBack();await p.locator('[data-save-route]').waitFor();
 await p.goBack();await p.locator('[data-route]').first().waitFor();
 await p.goBack();await p.locator('#query').waitFor();
 await p.goBack();await p.locator('#detail').waitFor({state:'hidden'});
 assert.equal(new URL(p.url()).pathname,'/atlas/');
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
 // A slow layer on a cold launch must not gate unrelated regions.
 let resume;
 const delayed=new Promise(resolve=>{resume=resolve;});
 await ctx.route('**/places-us.bin*',async r=>{await delayed;await r.fallback()});
 await p.evaluate(()=>localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits:[
  {uid:'local:landmark',name:'A',kind:'place',country:'英国',lat:51.38,lon:-1.99,date:'2026'},
  {uid:'local:passing',name:'B',kind:'pass',country:'英国',lat:52.1,lon:-1.35,date:'2026'}
 ]})));
 try{
  await p.reload();
  await p.waitForFunction(()=>footprintState?.lighting?.cities.size===1);
  assert.deepEqual(await p.evaluate(()=>[footprintState.lighting.ready,footprintState.play,footprintState.showAll]),[false,false,true]);
  await click('#lights');await click('#lights');
  await p.waitForFunction(()=>footprintState.lighting?.cities.size===1);
 }finally{resume()}
 await p.waitForFunction(()=>footprintState.lighting?.ready);
 async function visitOnly(points){
  await p.evaluate(coords=>{
   const visits=coords.map(([lon,lat],i)=>({uid:'local:sample'+i,name:'Sample '+i,kind:'city',
    country:'中国',date:'2025-01-0'+(i+1),lon,lat}));
   localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits}));
  },points);
  await p.reload();
  await p.waitForFunction(()=>footprintState?.lighting?.ready&&footprintState.showAll);
  return p.evaluate(()=>footprintState.lighting.cities.size);
 }
 assert.equal(await visitOnly([[121.4737,31.23],[121.5654,25.033],[119.566,23.565],[119.949,26.16]]),4);
 assert.equal(await visitOnly([[121.805,31.1434],[-51.732659,64.198282],[173.017571,1.338188],[0,0],[121.805,31.1434]]),1);
 assert.match(await p.innerText('#summary'),/1 座城市.*3 个国家和地区/);
 assert.match(await p.innerText('#coverage'),/2 个地点仅点亮国家或地区.*1 个地点未匹配边界/);
 await click('#lights');
 assert.match(await p.innerText('#summary'),/4 个地点.*3 个国家和地区/);
 assert.equal(await p.locator('#coverage').isVisible(),false);
 await click('#lights');
 assert.equal(await p.locator('#coverage').isVisible(),true);
 await p.evaluate(()=>{
  const visits=[[121.47,31.23,'2025-12-31'],[116.4,39.9,'2026-01-01'],[113.26,23.13,'2026-01-02']].map(([lon,lat,date],i)=>({
   uid:'local:cross'+i,tripId:'manual:Winter',tripTitle:'Winter',kind:'city',name:'City '+i,
   country:'中国',date,lon,lat,connectFromPrevious:i>0
  }));
  localStorage.setItem('atlasledger.visits.v1',JSON.stringify({schema:1,visits}));
 });
 await p.goto('https://atlas.test/atlas/');
 await p.waitForFunction(()=>footprintState?.lighting?.ready&&footprintState.showAll);
 const active=()=>p.evaluate(()=>[...footprintState.lighting.cities.values()].filter(Boolean).length);
 assert.equal(await p.inputValue('#yearFilter'),'');
 assert.equal(await p.inputValue('#tripFilter'),'');
 assert.equal(await active(),2);
 // During playback the two arrivals belong to the same trip. The third is still in flight.
 const winter=await p.evaluate(()=>{
  const s=footprintState,stops=s.f.stops,c=document.createElement('canvas').getContext('2d');
  const view={...s,index:2,showAll:false,routeProgress:.5,
   flightPoint:globeCameraMix(globePoint(stops[1]),globePoint(stops[2]),.5)};
  s.client.paint(view,c,([x,y,z])=>[180+100*z,300+100*y,1],100);
  const {cities,matches}=view.lighting;
  return [stops.map(v=>cities.get(matches[v.id].code)??null),view.pastMarkers.length];
 });
 assert.deepEqual(winter,[[true,true,null],0]);
 await p.selectOption('#tripFilter','manual:Winter');
 await p.waitForFunction(()=>footprintState?.lighting?.ready&&footprintState.showAll);
 assert.equal(await active(),3);
 assert.equal(await visitOnly([[113.53056,22.09985]]),1);
 const detail=await p.evaluate(()=>{
  const s=footprintState,layer=document.createElement('canvas');
  layer.width=390;layer.height=844;
  const c=layer.getContext('2d',{willReadFrequently:true});
  const project=(lon,lat,R)=>v=>{
   const L=rad(lon),B=rad(lat),[x,y,z]=v,h=x*Math.cos(L)+z*Math.sin(L);
   return [195+R*(z*Math.cos(L)-x*Math.sin(L)),419-R*(y*Math.cos(B)-h*Math.sin(B)),h*Math.cos(B)+y*Math.sin(B)];
  };
  const view={...s,width:390,height:844,lat:22.17,lon:113.55,zoom:125};
  const R=390*.414*view.zoom,proj=project(view.lon,view.lat,R);
  // The place label covers the Hengqin probe at this zoom.
  c.fillText=c.strokeText=()=>{};
  s.client.paint(view,c,proj,R);
  function green(lon,lat){
   const [x,y]=proj(v3(lat,lon));
   return c.getImageData(x,y,1,1).data[1];
  }
  const colors=[green(113.53,22.135),green(113.5439,22.1987)];
  const levels=[];
  for(const [w,h] of [[320,700],[390,844],[1280,800],[1920,1080]]){
   for(const zoom of [1,3,5,8,20]){
    const radius=Math.min(w*.414,h*.43)*zoom,labels=[];
    c.fillText=text=>labels.push(text);
    const localProject=v=>{
     const [x,y,z]=project(75,34,radius)(v);
     return [x-195+w/2,y-419+h/2-3,z];
    };
    drawGeography({...view,width:w,height:h,lat:34,lon:75,zoom},c,localProject,radius);
    levels.push({w,h,zoom,labels});
   }
  }
  return {colors,levels};
 });
 assert.ok(detail.colors[0]>150&&detail.colors[1]<120);
 const expected=['克什米尔','印巴停火线','（巴基斯坦实际控制区）','（印度实际控制区）'];
 for(const {w,h,zoom,labels} of detail.levels){
  assert.deepEqual(labels,zoom===20?expected:[],w+'x'+h+' zoom '+zoom);
 }
 // Preview a cancellation while the only visit is on another continent.
 await p.route('**/atlas/data.mjs?*',r=>r.fulfill({contentType:'text/javascript',body:`
  export * from './data.mjs';
  import {loadAtlas as load} from './data.mjs';
  export async function loadAtlas(){
   return {...await load(),canceled:[{flight:'DEMO',transport:'plane',date:'2025-01-03',
    from:{name:'A',lat:49,lon:2},to:{name:'B',lat:40,lon:-3},note:'Test only',reason:''}]};
  }`}));
 await p.reload();
 await p.waitForFunction(()=>footprintState?.lighting?.ready&&footprintState.showAll);
 const position=()=>p.evaluate(()=>{
  const s=footprintState;
  return [s.lat,s.lon,s.zoom,s.index,s.f.stops.length,s.lighting.cities.size];
 });
 const original=await position();
 await click('#library');await fill('#query','DEMO');
 assert.equal(await p.locator('[data-visit]').count(),0);
 await click('[data-plan]');
 await p.waitForFunction(()=>footprintState.preview?.flight==='DEMO');
 assert.match(await p.innerText('#detailBody'),/航班取消/);
 assert.deepEqual((await position()).slice(3),original.slice(3));
 await p.goBack();await p.locator('#query').waitFor();
 assert.equal(await p.inputValue('#query'),'DEMO');
 assert.deepEqual(await position(),original);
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
