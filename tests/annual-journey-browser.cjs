const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs/promises');
(async()=>{const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:'chrome'}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 for(const [width,colorScheme,reducedMotion] of [[320,'dark','reduce'],[390,'dark','no-preference'],[900,'light','reduce'],[1200,'light','no-preference']]){
  const p=await browser.newPage({viewport:{width,height:900},colorScheme,reducedMotion,serviceWorkers:'block'}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="journey.css"><main id="root"></main><script src="land.js"></script><script>window.el=id=>document.getElementById(id);window.modal=()=>{};window.year=2026;</script><script src="globe.js"></script><script src="flat.js"></script><script type="module">import {journeyMarkup,initJourney} from "./journey.mjs";const f={year:2026,real:true,cityCount:3,countryCount:2,duplicates:0,rejected:[],stops:[{id:"s",date:"2026-01-02",name:"合成起点",lat:30,lon:118,country:"地区A",source:"测试",evidence:"真实模式合成",confirmed:false},{id:"m",date:"2026-06-02",name:"合成山峰",kind:"mountain",lat:35,lon:137,country:"地区A",source:"测试",evidence:"登山合成",connectFromPrevious:true,confirmed:true},{id:"d",date:"2026-12-30",dateLabel:"十二月底",name:"合成终点",lat:37,lon:-120,country:"地区B",source:"测试",evidence:"旅行合成",connectFromPrevious:true,confirmed:true}],canceled:[{date:"2026-11-03",from:{name:"合成起点",lat:30,lon:118},to:{name:"取消节点",lat:40,lon:-70},status:"canceled",reason:"合成取消",source:"测试"}]};window.AnnualRealFootprint=f;const j={moments:[{date:"2026-01-01",title:"第一段合成回忆",detail:"设计示例"},{date:"2026-02",title:"第二段合成回忆",detail:"月度示例"},{date:"2027-01-01",title:"不应显示"}],mountains:[{date:"2026-06-02",name:"合成山峰",detail:"不代表真实经历"}],trips:[{date:"2026-12-30",title:"合成旅行",detail:"年末"}],assetPoints:[{date:"2026-01-01",amount:1234},{date:"2026-07-01",amount:2100,label:"中间观察"},{date:"2026-12-31",amount:3000}]};const root=document.getElementById("root");root.innerHTML=footprintMarkup(2026)+journeyMarkup(j,2026);initGlobe(2026);initJourney(root);</script>';
  await p.route('**/*',async r=>{const u=new URL(r.request().url()),f=u.pathname.split('/').at(-1);if(u.host!=='annual.test')return r.abort();if(!f)return r.fulfill({body:html,contentType:'text/html'});return r.fulfill({body:await fs.readFile('annual/'+f),contentType:f.endsWith('.css')?'text/css':'text/javascript'});});
  await p.goto('https://annual.test/');
  await p.locator('.journey-scene').first().waitFor();
  assert.equal(await p.locator('.journey-scene').count(),4);
  assert.equal(await p.locator('.journey-point').count(),3);
  assert.equal(await p.getByText('不应显示',{exact:true}).count(),0);
  assert.equal(await p.locator('.cancelled-row').count(),1);
  await p.locator('[data-globe-all]').click();
  assert.equal(await p.locator('#globeDate').textContent(),'全年足迹');
  await p.locator('[data-globe-index="1"]').click();
  assert.match(await p.locator('#globeCurrent').textContent(),/△ 合成山峰/);
  await p.locator('[data-globe-mode=flat]').click();
  assert.ok(await p.locator('.globe-stage.flat-mode').count());
  await p.locator('[data-globe-mode=sphere]').click();
  await p.locator('#globePlay').click();
  await p.waitForFunction(()=>document.querySelector('#globeRange').value==='2',{},{timeout:15000}).catch(async e=>{console.error('play state',await p.evaluate(()=>({hidden:document.hidden,value:document.querySelector('#globeRange').value,play:footprintState.play,index:footprintState.index,at:footprintState.at,now:performance.now()})),errors);throw e;});
  // Every snapped card fills the track, on both mobile and desktop.
  const visibleState=()=>p.evaluate(()=>{const t=document.querySelector('.journey-track'),r=t.getBoundingClientRect();return [...t.children].map(c=>{const b=c.getBoundingClientRect();return {width:b.width,track:r.width,visible:Math.max(0,Math.min(r.right,b.right)-Math.max(r.left,b.left)),delta:Math.abs(b.left-r.left)}})});
  const checkCard=async i=>{await p.waitForFunction(i=>{const t=document.querySelector('.journey-track');return Math.abs(t.children[i].getBoundingClientRect().left-t.getBoundingClientRect().left)<1.5},i,{timeout:5000});let data=await visibleState();assert.ok(Math.abs(data[i].width-data[i].track)<1.5,JSON.stringify(data));assert.ok(data.every((d,j)=>j===i?d.visible>=d.track-1.5:d.visible<1.5),JSON.stringify(data));await p.waitForFunction(i=>document.querySelector('[data-journey-position]').textContent.startsWith(String(i+1).padStart(2,'0')),i)};
  await checkCard(0);
  assert.equal(await p.locator('[data-journey-prev]').isDisabled(),true);
  for(let i=1;i<4;i++){await p.locator('[data-journey-next]').click();await checkCard(i);}
  assert.equal(await p.locator('[data-journey-next]').isDisabled(),true);
  await p.locator('[data-journey-prev]').click();await checkCard(2);
  await p.locator('.journey-track').focus();await p.keyboard.press('ArrowLeft');await checkCard(1);
  // Changing viewport width should maintain the same snapped card.
  await p.setViewportSize({width:width>760?390:1100,height:900});await checkCard(1);
  await p.locator('[data-journey-prev]').click();await checkCard(0);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+4));
  assert.deepEqual(errors,[]);
  console.log(width,colorScheme,reducedMotion,'annual synthetic globe and journey PASS');
  await p.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
