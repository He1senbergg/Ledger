const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'../annual');
const cities={a:['广州','中国',23.1291,113.2644],b:['深圳','中国',22.5431,114.0579],c:['香港','中国',22.3193,114.1694],d:['澳门','中国',22.1987,113.5439],e:['大阪','日本',34.6937,135.5023],f:['奈良','日本',34.6851,135.8048],g:['京都','日本',35.0116,135.7681],h:['东京','日本',35.6762,139.6503],i:['洛杉矶','美国',34.0522,-118.2437],j:['圣迭戈','美国',32.7157,-117.1611]};
function point(id){const [name,country,lat,lon]=cities[id];return{id,name,country,lat,lon,kind:'city'};}
const routes=[[['a',''],['b','highspeed'],['c','metro'],['d','ferry'],['c','ferry'],['a','highspeed']],[['e',''],['f','metro'],['g','train'],['e','metro'],['h','shinkansen'],['e','shinkansen']],[['e',''],['i','plane'],['j','train'],['i','train'],['e','plane']]];
const stops=routes.flatMap((route,j)=>route.map(([id,mode],i)=>({...point(id),date:'2026-0'+(j+1)+'-'+String(i+1).padStart(2,'0'),tripId:'fixture-'+j,tripTitle:'合成测试',source:'测试',evidence:i===0?'长证据测试。'.repeat(35):'短证据。',confirmed:true,connectFromPrevious:i>0,transportFromPrevious:mode})));
const modes=['highspeed','ferry','plane','metro','shinkansen','train'];
const fixture={year:2026,real:true,curated:true,source:'虚构合成测试',stops,cityCount:new Set(stops.map(p=>p.id)).size,countryCount:new Set(stops.map(p=>p.country)).size,canceled:[],unlocatedCanceled:[],duplicates:0,rejectedCount:0,rejected:[]};
async function setup(browser,width,colorScheme,motion='no-preference',dpr=1){
 const p=await browser.newPage({viewport:{width,height:900},colorScheme,reducedMotion:motion,deviceScaleFactor:dpr,serviceWorkers:'block'}),errors=[],requests=[];
 p.on('pageerror',e=>errors.push(String(e.message)));
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="journey.css"><main id="root"></main><script src="land.js"></script><script>window.el=id=>document.getElementById(id);window.modal=()=>{};window.year=2026;</script><script src="globe.js"></script><script src="flat.js"></script><script>window.AnnualRealFootprint='+JSON.stringify(fixture)+';document.getElementById("root").innerHTML=footprintMarkup(2026);initGlobe(2026);</script>';
 await p.route('**/*',async r=>{const u=new URL(r.request().url()),file=u.pathname.split('/').at(-1);if(u.host!=='annual.test'){requests.push(u.origin);return r.abort()}if(!file)return r.fulfill({body:html,contentType:'text/html'});return r.fulfill({body:await fs.readFile(path.join(root,file)),contentType:file.endsWith('.css')?'text/css':'text/javascript'});});
 await p.goto('https://annual.test/');await p.waitForFunction(()=>earthReady()&&footprintState?.f.stops.length===17);
 return {p,errors,requests};
}
const position=p=>p.evaluate(()=>{const a=document.querySelector('#globePlay').getBoundingClientRect(),b=document.querySelector('.footprint').getBoundingClientRect();return [a.left-b.left,a.top-b.top,a.width,a.height]});
function stable(a,b){assert(a.every((v,i)=>Math.abs(v-b[i])<2),JSON.stringify({a,b}));}
(async()=>{const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:'chrome'}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage',...(process.env.DISABLE_WEBGL?['--disable-webgl']:[])]});
try{for(const [width,scheme,motion,dpr] of [[390,'dark','reduce',2],[1600,'light','no-preference',1]]){
 const {p,errors,requests}=await setup(browser,width,scheme,motion,dpr);
 const initial=await position(p);
 await p.locator('[data-globe-index="8"]').evaluate(b=>b.click());await p.waitForFunction(()=>footprintState.index===8&&!footprintState.anim);stable(initial,await position(p));
 const glyphs=await p.evaluate(modes=>modes.map(mode=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');const hashes=[0,Math.PI/2,Math.PI,-Math.PI/2].map(angle=>{g.clearRect(0,0,64,64);drawTransportGlyph(g,mode,32,32,angle);return Array.from(g.getImageData(0,0,64,64).data)});let identical=hashes.slice(1).every(h=>h.every((pixel,i)=>pixel===hashes[0][i]));return {mode,identical,nonempty:hashes[0].some((v,i)=>i%4===3&&v>0)};}),modes);
 assert(glyphs.every(g=>g.identical&&g.nonempty),JSON.stringify(glyphs));
 await p.waitForTimeout(1000);
 // At one camera pose, merely beginning movement must not replace the visible terrain with a lower-resolution raster.
 const quality=await p.evaluate(()=>{const s=footprintState,old=s.ctx.drawImage;let source=null;const draw=()=>{source=null;s.ctx.drawImage=function(c,...args){if(c instanceof HTMLCanvasElement)source=[c.width,c.height];return old.call(this,c,...args)};drawGlobe(s);s.ctx.drawImage=old;return source};const still=draw();s.drag={moved:true};const moving=draw();s.drag=null;draw();return {still,moving};});
 assert(quality.still&&quality.moving);assert.deepEqual(quality.moving,quality.still,'motion must not reduce the terrain raster dimensions');
 await p.locator('[data-globe-index="0"]').evaluate(b=>b.click());await p.waitForFunction(()=>footprintState.index===0&&!footprintState.anim);
 await p.locator('#globePlay').evaluate(b=>b.click());await p.waitForFunction(()=>footprintState.play&&footprintState.index>=1,{},{timeout:20000});stable(initial,await position(p));
 const plan=await p.evaluate(()=>footprintState.player.phases.map(x=>({kind:x.kind,ms:x.ms,i:x.i})));assert.equal(plan.filter(x=>x.kind==='fly').length,14);assert.equal(plan.filter(x=>x.kind==='overviewHold').length,3);
 if(motion==='no-preference')assert(!plan.some(x=>x.kind==='hold'&&x.ms>=300&&x.i!==0),'no long within-trip holds');
 await p.locator('#globePlay').evaluate(b=>b.click());stable(initial,await position(p));assert.equal(await p.evaluate(()=>footprintState.play),false);
 await p.locator('#globePlay').evaluate(b=>b.click());await p.waitForFunction(()=>!footprintState.play&&footprintState.showAll&&footprintState.mode==='flat'&&footprintState.index===16,{},{timeout:120000});
 assert.equal(await p.locator('#globeDate').textContent(),'全年足迹');assert.equal(await p.evaluate(()=>footprintState.markers.length),fixture.cityCount);
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
 console.log('PASS',width,scheme,motion,'upright six icons, equal raster dimensions, stable controls, full playback');await p.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
