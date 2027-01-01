const {chromium}=require('playwright-core');
const path=require('node:path');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');

async function run(browser,software,smallTexture=false){
 const ctx=await browser.newContext({viewport:{width:960,height:540},serviceWorkers:'block'});
 const p=await ctx.newPage();
 if(software)await p.addInitScript(()=>{
  const get=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl'?null:get.call(this,type,...args);};
 });
 const types={'.html':'text/html;charset=UTF-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.bin':'application/octet-stream'};
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.host!=='atlas.test'||!/^\/(atlas|annual)\//.test(u.pathname))return r.abort();
  const file=path.join(__dirname,'..',u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);
  return r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await fs.readFile(file)});
 });
 await p.goto('https://atlas.test/atlas/');
 await p.waitForFunction(()=>earthReady()&&typeof footprintState!=='undefined');
 const results=await p.evaluate(async smallTexture=>{
  disposeGlobe();
  const state={client:{},mode:'sphere',exporting:true,lat:55.05,lon:-4.05,zoom:19.68,renderScale:1};
  footprintState=state;
  globeExporting=true;
  const a=prepareEarth(),out=[];
  if(smallTexture)a.maxHires=a.hires.capacity;
  for(const [width,height,zoom,lat,lon] of [[640,360,19.68,55.05,-4.05],[288,640,19.68,55.05,-4.05],[800,360,16,44,-95],[480,300,30,34.8,135.7]]){
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   const s={...state,width,height,zoom,lat,lon,ctx},cx=width/2,cy=height/2-3,R=Math.min(width*.414,height*.43)*zoom;
   const deadline=performance.now()+20000;
   while(!cameraTerrainReady(s,s)){
    if(performance.now()>deadline)throw Error('terrain not ready');
    await new Promise(r=>setTimeout(r,25));
   }
   drawEarth(s,R,cx,cy);
   const img=ctx.getImageData(0,0,width,height).data;
   const pixel=(x,y)=>Array.from(img.slice((y*width+x)*4,(y*width+x)*4+3));
   const visible=new Set(),keys=new Set(hiresKeys(s,R,width,height,null));
   for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
    const u=(x-cx)/R,v=(cy-y)/R,z=Math.sqrt(1-u*u-v*v),b=rad(s.lat);
    const lat=deg(Math.asin(v*Math.cos(b)+z*Math.sin(b))),lon=s.lon+deg(Math.atan2(u,z*Math.cos(b)-v*Math.sin(b)));
    const k=Math.floor((180+lon)/2.5)+','+Math.floor((90-lat)/2.5);
    if(TERRAIN_HIRES_INDEX[k])visible.add(k);
   }
   let pixels='';
   function record(data){
    for(let i=0;i<data.length;i+=8192)pixels+=String.fromCharCode(...data.subarray(i,i+8192));
   }
   record(img);
   if(width===640){
    // Simulate one pending tile where two texture pages meet. Preview
    // must use the same feathered edge regardless of the GPU page size.
    const tile=hiresTiles.get([...keys][16]);
    tile.ready=false;terrainChanged();s.exporting=false;
    drawEarth(s,R,cx,cy);
    record(ctx.getImageData(0,0,width,height).data);
    tile.ready=true;terrainChanged();
   }
   out.push({width,webgl:!!a.g,needed:visible.size,missing:[...visible].filter(k=>!keys.has(k)||!hiresTiles.get(k)?.ready).length,pixels:btoa(pixels),
    gaps:img.filter((v,i)=>i%4===3&&v!==255).length,colors:width===640?[pixel(140,112),pixel(160,112),pixel(503,112),pixel(527,112)]:[]});
  }
  disposeGlobe();
  if(hiresTiles.size>24)throw Error('close-up tiles retained after disposal');
  return out;
 },smallTexture);
 console.log(software?'CPU':smallTexture?'GPU paged':'GPU',results.map(({needed,missing})=>[needed,missing]),results[0].colors);
 for(const item of results){
  assert.equal(item.webgl,!software);
  assert.equal(item.missing,0);
  assert.equal(item.gaps,0);
 }
 const [west1,west2,east1,east2]=results[0].colors;
 assert.ok(Math.abs(west1[2]-west2[2])<9&&Math.abs(east1[2]-east2[2])<3,'old sea rectangles must be gone');
 await ctx.close();
 return results.map(r=>Buffer.from(r.pixels,'base64'));
}
(async()=>{
 if(!process.env.CHROMIUM)throw Error('Set CHROMIUM to the authorized test executable');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const normal=await run(browser,false);
  const paged=await run(browser,false,true);
  for(const [i,image] of normal.entries()){
   let max=0,total=0;
   for(let j=0;j<image.length;j++){
    const delta=Math.abs(image[j]-paged[i][j]);max=Math.max(max,delta);total+=delta;
   }
   console.log('paged max/mean',max,total/image.length);
   // Different atlas strides change normalized texture coordinates by a
   // fraction of a texel. Allow one 8-bit rounding step, never a lost tile.
   assert.ok(max<=1&&total/image.length<.001,'paged terrain differs from full atlas');
  }
  await run(browser,true);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
