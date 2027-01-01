'use strict';
// All fixture locations/dates are synthetic; coordinates are a fixed city dictionary.
const CITY_TABLE=Object.freeze({
 SA:{name:'上海',country:'中国',lat:31.2304,lon:121.4737},
 TK:{name:'东京',country:'日本',lat:35.6762,lon:139.6503},
 OS:{name:'大阪',country:'日本',lat:34.6937,lon:135.5023},
 SG:{name:'新加坡',country:'新加坡',lat:1.3521,lon:103.8198},
 KL:{name:'吉隆坡',country:'马来西亚',lat:3.1390,lon:101.6869},
 LD:{name:'伦敦',country:'英国',lat:51.5072,lon:-0.1276},
 DB:{name:'都柏林',country:'爱尔兰',lat:53.3498,lon:-6.2603},
 SF:{name:'旧金山',country:'美国',lat:37.7749,lon:-122.4194},
 NY:{name:'纽约',country:'美国',lat:40.7128,lon:-74.0060},
 BO:{name:'波士顿',country:'美国',lat:42.3601,lon:-71.0589},
 PA:{name:'巴黎',country:'法国',lat:48.8566,lon:2.3522},
 HK:{name:'香港',country:'中国',lat:22.3193,lon:114.1694},
 SY:{name:'悉尼',country:'澳大利亚',lat:-33.8688,lon:151.2093}
});
const travelFixtures={
2026:[['01-03','SA','生活档案','城市日记',false],['03-12','TK','旅行明细','已确认交通凭证（示例）',true],['03-16','OS','旅行复盘','地点记录',false],['03-19','SA','旅行明细','已确认返程凭证（示例）',true],['06-03','SG','旅行明细','已确认交通凭证（示例）',true],['06-07','KL','旅行档案','地点记录',false],['06-12','SA','旅行明细','已确认返程凭证（示例）',true],['09-01','LD','旅行明细','已确认交通凭证（示例）',true],['09-09','DB','照片地点','显式地名',false],['09-15','SA','旅行明细','已确认返程凭证（示例）',true],['11-05','SF','旅行明细','已确认交通凭证（示例）',true],['11-09','NY','旅行档案','地点记录',false],['11-09','NY','旅行档案','同日同城重复记录',false],['11-18','SA','旅行明细','已确认返程凭证（示例）',true]],
2025:[['01-05','SA','生活档案','城市日记',false],['04-07','HK','旅行明细','地点记录',false],['04-12','SA','旅行明细','已确认返程凭证（示例）',true],['07-18','PA','旅行明细','已确认交通凭证（示例）',true],['07-24','LD','照片地点','显式地名',false],['08-02','SA','旅行明细','已确认返程凭证（示例）',true],['11-15','SY','旅行明细','已确认交通凭证（示例）',true],['11-24','SA','旅行明细','已确认返程凭证（示例）',true]]
};
const globeEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function makeFootprint(y){
 if(window.AnnualRealFootprint!==undefined)return window.AnnualRealFootprint?.year===Number(y)?window.AnnualRealFootprint:{year:Number(y),real:true,stops:[],canceled:[],rejected:[],duplicates:0,cityCount:0,countryCount:0};
 const rejects=[{date:y+'-05-04',source:'FinanceLedger',reason:'美元线上消费；不能证明人在美国'},{date:y+'-08-03',source:'照片归档',reason:'无地名、无 GPS，无法确定地点'}];
 let seen=new Set(),stops=[],dupes=0;
 for(const [date,id,source,evidence,confirmed] of travelFixtures[y]??[]){
  let key=y+'-'+date+'|'+id;if(seen.has(key)){dupes++;continue}seen.add(key);
  if(!CITY_TABLE[id]){rejects.push({date:y+'-'+date,source,reason:'未匹配固定城市表'});continue;}
  stops.push({date:y+'-'+date,id,...CITY_TABLE[id],source,evidence,confirmed});
 }
 stops.sort((a,b)=>a.date.localeCompare(b.date));
 const canceled=y===2026?[{id:'sample-boston-canceled',date:'2026-11-07',fromId:'SF',toId:'BO',from:CITY_TABLE.SF,to:CITY_TABLE.BO,status:'canceled',reason:'模拟航班取消，原定波士顿行程未成行',source:'虚构的取消凭证/变更记录',precision:'计划日期，非实际到访日期'}]:[];
 return {year:y,source:'虚构样稿；固定城市表 + 日期顺序',stops,canceled,duplicates:dupes,rejected:rejects,cityCount:new Set(stops.map(x=>x.id)).size,countryCount:new Set(stops.map(x=>x.country)).size};
}
let footprintState=null;
let globeExporting=false;
let globeRenderFrame=0;
function disposeGlobe(){if(footprintState){cancelGlobeFrame();removeEarthLayers(footprintState);footprintState.resize?.disconnect();footprintState=null;pinnedTerrain.clear();releaseHires()}}
const rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI;
const v3=(lat,lon)=>[Math.cos(rad(lat))*Math.cos(rad(lon)),Math.sin(rad(lat)),Math.cos(rad(lat))*Math.sin(rad(lon))];
// Orthographic projection with the geographic Natural Earth mask. Shader lighting
// is illustrative, not satellite imagery. No network request or geolocation.
const terrainImage=new Image(),reliefTiles=new Map(),earthTiles=new Map(),hiresTiles=new Map();
let earthSurface,tileClock=0,terrainRevision=0,terrainWarning=false,terrainBaseFailed=false;const pinnedTerrain=new Map();
const TERRAIN_WAIT_MS=8000;
function terrainIssue(){terrainWarning=true;const note=document.querySelector('.globe-attrib');if(note&&!note.querySelector('[data-terrain-warning]')){const warning=document.createElement('span');warning.dataset.terrainWarning='';warning.style.cssText='display:block;color:#f0b1b1;margin-top:8px';warning.textContent='部分离线底图未能载入，已保留可用地形与完整路线。';note.appendChild(warning);}}

function terrainChanged(){terrainRevision++;if(earthSurface)earthSurface.last=null;if(footprintState){footprintState.forceFrame=true;requestGlobeFrame();}}
const baseWatchdog=setTimeout(()=>{if(!earthReady()){terrainBaseFailed=true;terrainIssue();terrainChanged();}},TERRAIN_WAIT_MS);
terrainImage.onload=()=>{clearTimeout(baseWatchdog);terrainChanged();};
terrainImage.onerror=()=>{clearTimeout(baseWatchdog);terrainBaseFailed=true;terrainIssue();terrainChanged();};terrainImage.src=TERRAIN_GLOBAL;
const reducedGlobe=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
const earthReady=()=>terrainImage.complete&&terrainImage.naturalWidth>0;
const TILE_COLUMNS=16,TILE_ROWS=8,RELIEF_SIZE=675,MASK_SIZE=2048;
// Decode only the tiles near the camera. GPU uploads Image objects directly;
// the CPU fallback reads pixels lazily from the same bounded cache.
function trimTiles(cache,keep){
 const pins=pinnedTerrain.get(cache);
 const limit=cache===earthTiles?8:cache===hiresTiles?Math.max(24,(pins?.size||0)+4):12;
 if(cache.size<=limit)return;
 const evict=[...cache].filter(([k,v])=>v.ready&&k!==keep&&!pins?.has(k)).sort((a,b)=>a[1].used-b[1].used);
 for(const [k] of evict){if(cache.size<=limit)break;cache.delete(k);}
}
function releaseHires(){
 pinnedTerrain.delete(hiresTiles);trimTiles(hiresTiles);
 const a=earthSurface;
 if(!a)return;
 a.hiresRegional=null;a.regionKey=null;
 if(a.spare){a.g.deleteTexture(a.spare.tex);a.spare=null;}
}
function mapTile(cache,sources,key){
 const source=sources[key];if(typeof source==='number')return source;if(!source)return null;
 let tile=cache.get(key);if(tile){tile.used=++tileClock;return tile.ready?tile:null;}
 const img=new Image();if(footprintState?.client)img.decoding='async';tile={image:img,used:++tileClock};cache.set(key,tile);
 const fail=()=>{tile.error=true;terrainIssue();terrainChanged();};const timeout=setTimeout(fail,TERRAIN_WAIT_MS);
 img.onload=async()=>{
  // Schedule compressed tile decoding ahead of the synchronous GPU upload.
  if(footprintState?.client&&img.decode){try{await img.decode()}catch{if(!img.naturalWidth){clearTimeout(timeout);fail();return;}}}
  clearTimeout(timeout);tile.error=false;tile.ready=true;
  trimTiles(cache,key);
  terrainChanged();
 };
 img.onerror=()=>{clearTimeout(timeout);fail();};img.src=source;return null;
}
const reliefTile=key=>mapTile(reliefTiles,TERRAIN_TILES,key);
const maskTile=key=>mapTile(earthTiles,EARTH_TILES,key);
const HI_COLS=144,HI_ROWS=72,HI_NATIVE=600,HI_PADDED=602;
const terrainAssetBase=new URL('.',document.currentScript?.src||location.href),hiChunks=new Map();
function hiresTile(key){
 if(typeof TERRAIN_HIRES_INDEX==='undefined')return null;
 const chunk=TERRAIN_HIRES_INDEX[key];if(!chunk)return null;
 if(!TERRAIN_HIRES[key]&&!hiChunks.has(chunk)){
  const script=document.createElement('script');hiChunks.set(chunk,'pending');
  script.src=new URL((chunk.startsWith('r')?'../atlas/terrain/':'terrain-hires/')+chunk+'.js?v=bmng200407-v1',terrainAssetBase);
  const broken=()=>{hiChunks.set(chunk,'error');script.remove();terrainIssue();terrainChanged();};
  const timer=setTimeout(broken,TERRAIN_WAIT_MS);
  script.onload=()=>{clearTimeout(timer);hiChunks.set(chunk,'ready');script.remove();terrainChanged();};
  script.onerror=()=>{clearTimeout(timer);broken();};
  document.head.appendChild(script);
 }
 return mapTile(hiresTiles,TERRAIN_HIRES,key);
}
// A projected tile can bow past its corners. Bound the interpolation error
// on each axis by (angular step)^2 / 8, plus one raster pixel.
let lastVis;
function visibleHires(s,R,W,H){
 if(lastVis&&lastVis.index===TERRAIN_HIRES_INDEX&&lastVis.lat===s.lat&&lastVis.lon===s.lon&&lastVis.R===R&&lastVis.W===W&&lastVis.H===H)return lastVis.cells;
 const L=rad(s.lon),B=rad(s.lat),sinB=Math.sin(B),cosB=Math.cos(B);
 const pad=rad(2.5)**2/4+1/R,xMax=W/(2*R)+pad,yMax=(H/2+3)/R+pad;
 const cells=[];
 const columns=Array.from({length:HI_COLS+1},(_,i)=>{
  const l=rad(i*2.5-180)-L;return [Math.sin(l),Math.cos(l)];
 });
 const half=deg(Math.asin(Math.min(1,Math.hypot(xMax,yMax))));
 const first=Math.max(0,Math.floor((90-s.lat-half)/2.5)),last=Math.min(HI_ROWS-1,Math.floor((90-s.lat+half)/2.5));
 for(let j=first;j<=last;j++){
  const top=rad(90-j*2.5),bottom=top-rad(2.5);
  const north=Math.sin(top),south=Math.sin(bottom),a=Math.cos(top),b=Math.cos(bottom);
  for(let i=0;i<HI_COLS;i++){
   const key=i+','+j;if(!TERRAIN_HIRES_INDEX[key])continue;
   const [sl,cl]=columns[i],[sr,cr]=columns[i+1];
   if(Math.min(a*sl,b*sl,a*sr,b*sr)>xMax||Math.max(a*sl,b*sl,a*sr,b*sr)<-xMax)continue;
   const nw=north*cosB-a*cl*sinB,ne=north*cosB-a*cr*sinB,sw=south*cosB-b*cl*sinB,se=south*cosB-b*cr*sinB;
   if(Math.min(nw,ne,sw,se)>yMax||Math.max(nw,ne,sw,se)<-yMax)continue;
   if(Math.max(north*sinB+a*cl*cosB,north*sinB+a*cr*cosB,south*sinB+b*cl*cosB,south*sinB+b*cr*cosB)<-pad)continue;
   cells.push(key);
  }
 }
 lastVis={index:TERRAIN_HIRES_INDEX,lat:s.lat,lon:s.lon,R,W,H,cells};
 return cells;
}
function hiresKeys(s,R,W,H,rect){
 if(rect||s.zoom<(footprintState?.client?14:20)||typeof TERRAIN_HIRES_INDEX==='undefined')return [];
 if(footprintState?.client)return visibleHires(s,R,W,H);
 const radius=deg(Math.asin(clamp(Math.hypot(W/2,H/2)/R,0,.99)))+.25;
 const lat=clamp(s.lat,-89.9,89.9),lon=((s.lon+540)%360+360)%360-180;
 const span=Math.min(180,radius/Math.max(.05,Math.cos(rad(Math.min(89.9,Math.abs(lat)+radius)))));
 const cells=[];for(let j=clamp(Math.floor((90-lat-radius)/2.5),0,71);j<=clamp(Math.floor((90-lat+radius)/2.5),0,71);j++)for(let n=Math.floor((lon+180-span)/2.5);n<=Math.floor((lon+180+span)/2.5);n++){
   const key=((n%144+144)%144)+','+j;if(TERRAIN_HIRES_INDEX[key])cells.push({key,d:Math.hypot((n+.5-(lon+180)/2.5)*Math.cos(rad(lat)),j+.5-(90-lat)/2.5)});
 }
 return [...new Set(cells.sort((a,b)=>a.d-b.d).map(c=>c.key))].slice(0,16);
}
function hiresAmount(s,R,W,H,rect){return rect?0:s.client?clamp((s.zoom-15)/9,0,1):clamp((s.zoom-24)/12,0,1)}

function tilePixels(tile,gray=false){
 if(!tile||typeof tile==='number')return tile;
 if(!tile.data){const c=document.createElement('canvas'),img=tile.image;c.width=tile.w=img.naturalWidth;c.height=tile.h=img.naturalHeight;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0);const rgba=g.getImageData(0,0,c.width,c.height).data;
  if(gray){tile.data=new Uint8Array(c.width*c.height);for(let n=0;n<tile.data.length;n++)tile.data[n]=rgba[4*n]}else tile.data=rgba;c.width=c.height=1;tile.image=null;
 }return tile;
}
function regionalKeys(s,R,W,H,rect){
 if(rect||s.zoom<2.8)return [];
 const radius=deg(Math.asin(clamp(Math.hypot(W/2,H/2)/R,0,.99)))+.8;
 const lat=clamp(s.lat,-89.9,89.9),lon=((s.lon+540)%360+360)%360-180;
 const lonSpan=Math.min(180,radius/Math.max(.05,Math.cos(rad(Math.min(89.9,Math.abs(lat)+radius)))));
 const left=Math.floor((lon+180-lonSpan)/22.5),right=Math.floor((lon+180+lonSpan)/22.5),top=clamp(Math.floor((90-lat-radius)/22.5),0,7),bottom=clamp(Math.floor((90-lat+radius)/22.5),0,7);
 const cells=[];for(let j=top;j<=bottom;j++)for(let n=left;n<=right;n++){const i=(n%16+16)%16;cells.push({key:i+','+j,d:Math.hypot((n+.5-(lon+180)/22.5)*Math.cos(rad(lat)),j+.5-(90-lat)/22.5)})}
 return [...new Set(cells.sort((a,b)=>a.d-b.d).map(c=>c.key))].slice(0,12);
}
function warmRegional(s,camera,pin=false){
 if(!camera||camera.zoom<3)return;const W=s.width||340,H=s.height||340,R=Math.min(W*.414,H*.43)*camera.zoom;
 const keys=regionalKeys(camera,R,W,H,null),maskKeys=camera.zoom>=7?keys.slice(0,earthSurface?.g?6:8):[],hi=hiresKeys(camera,R,W,H,null);
 if(pin){pinnedTerrain.set(reliefTiles,new Set(keys));pinnedTerrain.set(earthTiles,new Set(maskKeys));pinnedTerrain.set(hiresTiles,new Set(hi));}
 for(const key of keys)reliefTile(key);for(const key of maskKeys)maskTile(key);for(const key of hi)hiresTile(key);
 return {keys,maskKeys,hi};
}
function cameraTerrainReady(s,camera){
 if(!earthReady()){if(s.exporting&&terrainBaseFailed)throw Error('基础地形加载失败');return terrainBaseFailed;}
 // Atlas always has a global raster. Prefetch from the route and refine in
 // drawEarth as tiles arrive, without parking the camera on a cold chunk.
 if(s.client&&!s.exporting)return true;
 if(s.mode==='flat'||camera.zoom<3){pinnedTerrain.clear();return true;}
 const need=warmRegional(s,camera,true);if(!need)return true;
 const ok=(cache,k)=>{const tile=cache.get(k);if(s.exporting&&tile?.error)throw Error('高清地形加载失败：'+k);return tile?.ready||tile?.error;};
 if(s.exporting&&need.hi.some(k=>hiChunks.get(TERRAIN_HIRES_INDEX[k])==='error'||hiChunks.get(TERRAIN_HIRES_INDEX[k])==='ready'&&!TERRAIN_HIRES[k]))throw Error('高清地形资源缺失');
 return need.keys.every(k=>!TERRAIN_TILES[k]||ok(reliefTiles,k))&&need.maskKeys.every(k=>typeof EARTH_TILES[k]!=='string'||ok(earthTiles,k))&&need.hi.every(k=>ok(hiresTiles,k)||['error','ready'].includes(hiChunks.get(TERRAIN_HIRES_INDEX[k]))&&!TERRAIN_HIRES[k]&&(terrainIssue(),true));
}
function atlasTexture(g,unit,format,w,h,data=null){
 const tex=g.createTexture();g.activeTexture(g.TEXTURE0+unit);g.bindTexture(g.TEXTURE_2D,tex);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);g.texImage2D(g.TEXTURE_2D,0,format,w,h,0,format,g.UNSIGNED_BYTE,data);return tex;
}
function makeAtlas(g,unit,format,tileSize,limit){
 const max=g.getParameter(g.MAX_TEXTURE_SIZE),cols=Math.min(limit<=6?3:Math.max(4,Math.ceil(Math.sqrt(limit))),Math.floor(max/tileSize)),rows=Math.min(Math.floor(max/tileSize),Math.ceil(limit/Math.max(1,cols))),capacity=Math.min(limit,cols*rows);
 if(!capacity)return null;
 return {g,unit,format,tileSize,cols,rows,capacity,slots:Array(capacity).fill(null),tex:atlasTexture(g,unit,format,tileSize*cols,tileSize*rows)};
}
function atlasSync(a,keys,load,table,channel,columns=16,budget){
 if(!a)return;const {g,unit,format,tileSize,cols,slots,capacity,tex}=a,desired=[];
 for(const key of keys){const tile=load(key);if(typeof tile==='number'){const [i,j]=key.split(',').map(Number);table[(j*columns+i)*4+2]=tile?2:1;continue;}if(tile)desired.push({key,tile});if(desired.length===capacity)break;}
 const active=new Set(desired.map(x=>x.key));g.activeTexture(g.TEXTURE0+unit);g.bindTexture(g.TEXTURE_2D,tex);
 for(const {key,tile} of desired){
  if(slots.includes(key))continue;
  const i=slots.findIndex(x=>x===null||!active.has(x));if(i<0)continue;
  if(budget&&budget.left<=0){budget.pending=true;break;}
  g.texSubImage2D(g.TEXTURE_2D,0,(i%cols)*tileSize,Math.floor(i/cols)*tileSize,format,g.UNSIGNED_BYTE,tile.image);slots[i]=key;
  if(budget)budget.left-=tileSize===MASK_SIZE?2:1;
 }
 for(let s=0;s<slots.length;s++){if(slots[s]===null)continue;const [i,j]=slots[s].split(',').map(Number);if(active.has(slots[s]))table[(j*columns+i)*4+channel]=s+1;}
}
function earthGPU(){
 const c=document.createElement('canvas'),g=c.getContext('webgl',{alpha:true,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:false});
 if(!g)return null;
 const compile=(kind,src)=>{const a=g.createShader(kind);g.shaderSource(a,src);g.compileShader(a);if(!g.getShaderParameter(a,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(a));return a};
 const p=g.createProgram();g.attachShader(p,compile(g.VERTEX_SHADER,'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}'));
 g.attachShader(p,compile(g.FRAGMENT_SHADER,`
 precision highp float;uniform sampler2D globalTerrain,regionalTerrain,regionalMask,tileLookup,hiresTerrain,hiresLookup;
 uniform vec2 size,center,geo,reliefGrid,maskGrid,hiresGrid;uniform float radius,isFlat,isAtlas,detailMix,maskMix,hiresMix,extraPass;uniform vec4 rect;
 const float PI=3.141592653589793;const vec2 tiles=vec2(16.,8.);
 // Atlas lookup maps NED equirectangular tile coordinates to physical GPU slots.
 vec2 slotOrigin(float code,vec2 grid){float i=code-1.;return vec2(mod(i,grid.x),floor(i/grid.x));}
 vec4 tileCodes(vec2 cell){return floor(texture2D(tileLookup,(cell+.5)/tiles)*255.+.5);}
 vec3 reliefTexel(vec2 px){px.x=mod(px.x+10800.,10800.);px.y=clamp(px.y,.5,5399.5);vec2 cell=floor(px/675.);float code=tileCodes(cell).r;if(code<.5)return texture2D(globalTerrain,px/vec2(10800.,5400.)).rgb;return texture2D(regionalTerrain,(slotOrigin(code,reliefGrid)+(px-cell*675.)/675.)/reliefGrid).rgb;}
 vec3 terrainAt(vec2 uv){vec3 base=texture2D(globalTerrain,uv).rgb;if(detailMix<=0.)return base;vec2 px=uv*vec2(10800.,5400.),cell=floor(min(px,vec2(10799.999,5399.999))/675.),loc=px-cell*675.;float code=tileCodes(cell).r;vec3 high;
  if(any(lessThan(loc,vec2(.5)))||any(greaterThan(loc,vec2(674.5)))){vec2 p0=floor(px-.5)+.5,f=px-p0;high=mix(mix(reliefTexel(p0),reliefTexel(p0+vec2(1.,0.)),f.x),mix(reliefTexel(p0+vec2(0.,1.)),reliefTexel(p0+vec2(1.,1.)),f.x),f.y);}
  else if(code>.5)high=texture2D(regionalTerrain,(slotOrigin(code,reliefGrid)+loc/675.)/reliefGrid).rgb;
  else high=base;return mix(base,high,detailMix);
 }
 float hiCode(vec2 cell){if(cell.x<0.||cell.y<0.||cell.x>=144.||cell.y>=72.)return 0.;return floor(texture2D(hiresLookup,(cell+.5)/vec2(144.,72.)).r*255.+.5);}
 vec4 hiresAt(vec2 uv){if(hiresMix<=0.)return vec4(0.);vec2 t=uv*vec2(144.,72.),cell=floor(min(t,vec2(143.999999,71.999999))),loc=t-cell;float code=hiCode(cell);
  if(code<.5||code>254.5){if(extraPass>.5)discard;return vec4(0.);}
  vec2 p=loc*600.+1.;vec3 color=texture2D(hiresTerrain,(slotOrigin(code,hiresGrid)+p/602.)/hiresGrid).rgb;
  if(isAtlas>.5){
   vec2 dir=step(vec2(.5),loc)*2.-1.,dist=min(loc,1.-loc);
   float edge=.5;
   if(hiCode(cell+vec2(dir.x,0.))<.5)edge=dist.x;
   if(hiCode(cell+vec2(0.,dir.y))<.5)edge=min(edge,dist.y);
   if(hiCode(cell+dir)<.5)edge=min(edge,length(dist));
   return vec4(color,hiresMix*smoothstep(0.,.5,edge));
  }
  // Fade only at a missing regional neighbor, not at interior tile seams.
  float fade=1.;
  if(loc.x<.08&&hiCode(cell-vec2(1.,0.))<.5)fade*=smoothstep(0.,.08,loc.x);
  if(loc.x>.92&&hiCode(cell+vec2(1.,0.))<.5)fade*=1.-smoothstep(.92,1.,loc.x);
  if(loc.y<.08&&hiCode(cell-vec2(0.,1.))<.5)fade*=smoothstep(0.,.08,loc.y);
  if(loc.y>.92&&hiCode(cell+vec2(0.,1.))<.5)fade*=1.-smoothstep(.92,1.,loc.y);
  return vec4(color,fade*hiresMix);
 }
 float landAt(vec2 uv){vec2 t=uv*tiles,cell=floor(min(t,tiles-.000001)),loc=t-cell;vec4 code=tileCodes(cell);
  if(code.b>.5)return code.b>1.5?1.:0.;if(code.g<.5)return -1.;vec2 pixel=clamp(loc*2048.,vec2(.5),vec2(2047.5));return texture2D(regionalMask,(slotOrigin(code.g,maskGrid)+pixel/2048.)/maskGrid).r;
 }
 // Regrade the existing relief, preserving its shaded ridges and coast mask.
 vec3 atlasColor(vec3 rgb,vec2 q,float depth){
  vec3 c=255.*rgb;
  float land=smoothstep(-13.,5.,c.g-c.b);
  vec3 sea=vec3(13.,42.,109.)+vec3(1.05,2.4,2.8)*clamp(c.g-44.,-10.,26.);
  float ridge=clamp(c.g-92.,-36.,64.);
  vec3 rock=vec3(27.,93.,78.)+vec3(1.75,1.65,1.12)*ridge;
  float sand=smoothstep(60.,81.,c.r);
  rock+=sand*vec3(89.,15.,-15.);
  rock=mix(rock,vec3(231.,237.,228.),smoothstep(127.,157.,c.g));
  float light=.6+.44*max(0.,dot(vec3(q,depth),vec3(-.35,.45,.82)));
  vec3 color=mix(sea,rock,land)*light;
  float rim=1.-depth;rim*=rim;
  color=mix(color,vec3(73.,155.,248.),rim*.58);
  return mix(color,vec3(191.,237.,255.),rim*rim*rim*.83)/255.;
 }
 void main(){
  vec2 xy=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y),uv;float depth=1.;vec2 q=vec2(0.);
  if(isFlat>0.5){uv=(xy-rect.xy)/rect.zw;if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;uv.x=fract(uv.x+geo.x/(2.*PI)+1.);}
  else{q=vec2(xy.x-center.x,center.y-xy.y)/radius;float z=1.-dot(q,q);if(z<0.)discard;depth=sqrt(z);float L=geo.x,B=geo.y,sl=sin(L),cl=cos(L),sb=sin(B),cb=cos(B);vec3 w=vec3(-q.x*sl-q.y*cl*sb+depth*cl*cb,q.y*cb+depth*sb,q.x*cl-q.y*sl*sb+depth*sl*cb);uv=vec2((atan(w.z,w.x)+PI)/(2.*PI),.5-asin(clamp(w.y,-1.,1.))/PI);}
  vec4 hi=hiresAt(uv);
  vec3 color=hi.a>=.9999?hi.rgb:terrainAt(uv);
  if(hi.a<.9999&&maskMix>0.){float land=landAt(uv);bool coloredLand=color.g>color.b-.00196;
   if(land>=0.&&coloredLand)color=mix(color,vec3(10.,39.,56.)/255.,maskMix*(1.-smoothstep(.08,.92,land)));
   else if(land>.08&&!coloredLand){float d=.000055;vec4 shore=vec4(landAt(vec2(clamp(uv.x-d,0.,1.),uv.y)),landAt(vec2(clamp(uv.x+d,0.,1.),uv.y)),landAt(vec2(uv.x,clamp(uv.y-d,0.,1.))),landAt(vec2(uv.x,clamp(uv.y+d,0.,1.))));float coast=1.-step(.3,shore.x)*step(.3,shore.y)*step(.3,shore.z)*step(.3,shore.w);if(land<.92||coast>.5&&all(greaterThanEqual(shore,vec4(0.))))color=mix(color,vec3(37.,80.,70.)/255.,maskMix*smoothstep(.08,.92,land));}
  }
  if(isAtlas>.5){
   color=atlasColor(color,q,depth);
   if(hi.a>0.&&hi.a<.9999)color=mix(color,atlasColor(hi.rgb,q,depth),hi.a);
  }else{
   if(hi.a<.9999)color=mix(color,hi.rgb,hi.a);
   if(isFlat<.5){float light=.79+.21*max(0.,dot(vec3(q,depth),normalize(vec3(-.35,.45,.82))));color*=light;color+=vec3(.02,.07,.095)*pow(1.-depth,3.);}
  }
  gl_FragColor=vec4(color,1.);
 }`));
 g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));
 g.useProgram(p);const b=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);const a=g.getAttribLocation(p,'pos');g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);g.enableVertexAttribArray(a);
 const base=atlasTexture(g,0,g.RGBA,1,1);let img=terrainImage,max=Math.min(4096,g.getParameter(g.MAX_TEXTURE_SIZE));
 if(max<terrainImage.naturalWidth){img=document.createElement('canvas');img.width=max;img.height=Math.round(max/2);img.getContext('2d').drawImage(terrainImage,0,0,img.width,img.height)}
 g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,img);if(img!==terrainImage){img.width=1;img.height=1;}
 const relief=makeAtlas(g,1,g.RGBA,RELIEF_SIZE,12),mask=makeAtlas(g,2,g.LUMINANCE,MASK_SIZE,6),lookup=atlasTexture(g,3,g.RGBA,16,8);
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
 const hires=makeAtlas(g,4,g.RGBA,HI_PADDED,16),hiLookup=atlasTexture(g,5,g.RGBA,HI_COLS,HI_ROWS);
 
 if(!relief||!mask||!hires||g.getError()!==g.NO_ERROR){g.getExtension('WEBGL_lose_context')?.loseContext();throw Error('地理纹理未上传');}
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
 const uni=Object.fromEntries(['size','center','geo','radius','isFlat','isAtlas','rect','reliefGrid','maskGrid','detailMix','maskMix','globalTerrain','regionalTerrain','regionalMask','tileLookup','hiresGrid','hiresMix','hiresTerrain','hiresLookup'].map(k=>[k,g.getUniformLocation(p,k)]));
 g.uniform1i(uni.globalTerrain,0);g.uniform1i(uni.regionalTerrain,1);g.uniform1i(uni.regionalMask,2);g.uniform1i(uni.tileLookup,3);g.uniform2f(uni.reliefGrid,relief.cols,relief.rows);g.uniform2f(uni.maskGrid,mask.cols,mask.rows);g.uniform1i(uni.hiresTerrain,4);g.uniform1i(uni.hiresLookup,5);g.uniform2f(uni.hiresGrid,hires.cols,hires.rows);
 uni.extraPass=g.getUniformLocation(p,'extraPass');
 return {canvas:c,g,p,uni,base,relief,mask,lookup,hires,hiLookup,hiTable:new Uint8Array(HI_COLS*HI_ROWS*4),table:new Uint8Array(512),lookupBytes:new Uint8Array(512),hiLookupBytes:new Uint8Array(HI_COLS*HI_ROWS*4)};
}
function earthCPU(){
 const c=document.createElement('canvas'),source=document.createElement('canvas');source.width=terrainImage.naturalWidth;source.height=terrainImage.naturalHeight;const ctx=source.getContext('2d',{willReadFrequently:true});ctx.drawImage(terrainImage,0,0);const tw=source.width,th=source.height,rgb=ctx.getImageData(0,0,tw,th).data;source.width=source.height=1;return {canvas:c,rgb,tw,th};
}
// 255 denotes a covered neighbour on another page or outside the viewport.
// Only the geographic edge of the source should fade as the camera moves.
let hiresFootprint;
function coverageTable(){
 if(!hiresFootprint){
  hiresFootprint=new Uint8Array(HI_COLS*HI_ROWS*4);
  for(const key of Object.keys(TERRAIN_HIRES_INDEX)){
   const [x,y]=key.split(',').map(Number);
   hiresFootprint[4*(y*HI_COLS+x)]=255;
  }
 }
 return hiresFootprint;
}
function growHires(a,count){
 const {g,hires}=a;
 if(count<=hires.capacity||a.maxHires===hires.capacity)return;
 // Grow only for close-ups. On small GPUs draw additional pages instead.
 const side=Math.min(8,Math.floor(g.getParameter(g.MAX_TEXTURE_SIZE)/HI_PADDED));
 a.maxHires=side*side;
 if(hires.capacity>=a.maxHires)return;
 const size=Math.min(side,Math.max(6,Math.ceil(Math.sqrt(count))));
 const next=makeAtlas(g,4,g.RGBA,HI_PADDED,size*size);
 if(!next||g.getError()!==g.NO_ERROR){
  if(next)g.deleteTexture(next.tex);
  g.bindTexture(g.TEXTURE_2D,hires.tex);a.maxHires=hires.capacity;return;
 }
 g.deleteTexture(hires.tex);a.hires=next;
 g.uniform2f(a.uni.hiresGrid,next.cols,next.rows);
}
function uploadHiresPage(a,page,keys,coverage,budget){
 if(coverage&&keys.length){
  a.hiTable.set(coverage);
  for(const key of keys){
   const [x,y]=key.split(',').map(Number);
   a.hiTable[(y*HI_COLS+x)*4]=0;
  }
 }else a.hiTable.fill(0);
 if(keys.length)atlasSync(page,keys,hiresTile,a.hiTable,0,HI_COLS,budget);
 a.g.uniform2f(a.uni.hiresGrid,page.cols,page.rows);
 uploadLookup(a.g,5,a.hiLookup,HI_COLS,HI_ROWS,a.hiTable,a.hiLookupBytes);
}
function prepareHiresPages(a,hi){
 const {g,hires}=a;
 a.coverage=coverageTable();
 if(hi.length<=hires.capacity)return;
 // Neighbour availability must be identical across all draw passes.
 a.coverage=a.coverage.slice();
 for(const key of hi)if(!hiresTile(key)){
  const [x,y]=key.split(',').map(Number);
  a.coverage[4*(y*HI_COLS+x)]=0;
 }
 // Keep a second page resident on devices limited to small textures.
 // Bound total GPU storage to 64 tiles. Further pages reuse the last one.
 if(!a.spare&&!a.noSpare&&hires.capacity<64){
  const side=Math.floor(Math.sqrt(64-hires.capacity));
  const spare=makeAtlas(g,4,g.RGBA,HI_PADDED,side*side);
  if(spare&&g.getError()===g.NO_ERROR)a.spare=spare;
  else{if(spare)g.deleteTexture(spare.tex);a.noSpare=true;}
 }
}
function earthRegionalTiles(a,s,R,W,H,rect){
 const keys=regionalKeys(s,R,W,H,rect),hi=hiresKeys(s,R,W,H,rect),mask=s.zoom>=7,key=[terrainRevision,mask,keys.join(';'),hi.join(';')].join('|');
 if(s.client)pinnedTerrain.set(hiresTiles,new Set(hi));
 if(a.regionKey===key)return;a.regionKey=key;const slots=Array(128),relief=Array(128);
 for(const [k,key] of keys.entries()){const [i,j]=key.split(',').map(Number),n=j*16+i;relief[n]=tilePixels(reliefTile(key));if(mask&&k<8)slots[n]=tilePixels(maskTile(key),true);}
 a.regional=mask?slots:null;a.reliefRegional=keys.length?relief:null;
 a.hiresRegional=Array(HI_COLS*HI_ROWS);a.hiresEdges=new Uint16Array(HI_COLS*HI_ROWS);
 const covered=s.client&&hi.length?coverageTable().slice():null;
 for(const key of hi){
  const [x,y]=key.split(',').map(Number),n=y*HI_COLS+x;
  a.hiresRegional[n]=tilePixels(hiresTile(key));
  if(covered&&!a.hiresRegional[n]?.data)covered[4*n]=0;
 }
 for(const key of hi){const [x,y]=key.split(',').map(Number),n=y*HI_COLS+x;if(!a.hiresRegional[n]?.data)continue;
  if(s.client){
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    if(dx===0&&dy===0)continue;
    if(x+dx<0||x+dx>=HI_COLS||!covered[(n+dy*HI_COLS+dx)*4])a.hiresEdges[n]|=1<<((dy+1)*3+dx+1);
   }
   continue;
  }
  a.hiresEdges[n]=(x===0||!a.hiresRegional[n-1]?.data?1:0)|(x===HI_COLS-1||!a.hiresRegional[n+1]?.data?2:0)|(y===0||!a.hiresRegional[n-HI_COLS]?.data?4:0)|(y===HI_ROWS-1||!a.hiresRegional[n+HI_COLS]?.data?8:0);
 }

}
function earthSample(a,u,v){
 const px=clamp(u*32768,0,32767.999),py=clamp(v*16384,0,16383.999),i=Math.floor(px/2048),j=Math.floor(py/2048),t=a.regional?.[j*16+i];
 if(typeof t==='number')return t;if(!t?.data)return -1;
 const x=clamp(px-i*2048-.5,0,2047),y=clamp(py-j*2048-.5,0,2047),x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(2047,x0+1),y1=Math.min(2047,y0+1),fx=x-x0,fy=y-y0,d=t.data;return ((d[y0*2048+x0]*(1-fx)+d[y0*2048+x1]*fx)*(1-fy)+(d[y1*2048+x0]*(1-fx)+d[y1*2048+x1]*fx)*fy)/255;
}
function blendSample(data,w,h,x,y,out,k,light,mix=1){
 const x0=Math.floor(x),x1=Math.min(w-1,x0+1),y0=Math.floor(y),y1=Math.min(h-1,y0+1),fx=x-x0,fy=y-y0,a00=(y0*w+x0)*4,a10=(y0*w+x1)*4,a01=(y1*w+x0)*4,a11=(y1*w+x1)*4;
 for(let c=0;c<3;c++){const v=((data[a00+c]*(1-fx)+data[a10+c]*fx)*(1-fy)+(data[a01+c]*(1-fx)+data[a11+c]*fx)*fy)*light;out[k+c]=mix===1?v:out[k+c]*(1-mix)+v*mix;}
}
function reliefBoundary(a,px,py,out,k,light,detail){
 // The atlas uses adjacent source texels across a tile border; match that
 // interpolation in the CPU fallback, too. Crossing a tile is not a map cut.
 const x0=Math.floor(px-.5)+.5,y0=Math.floor(py-.5)+.5,fx=px-x0,fy=py-y0;
 let r=0,g=0,b=0;
 for(let j=0;j<2;j++)for(let i=0;i<2;i++){const x=((x0+i)%10800+10800)%10800,y=clamp(y0+j,.5,5399.5),tx=Math.floor(x/675),ty=Math.floor(y/675),tile=a.reliefRegional[ty*16+tx];let data,n;
  if(tile?.data){data=tile.data;n=(Math.floor(y-ty*675)*675+Math.floor(x-tx*675))*4;}else{data=a.rgb;n=(Math.round(y/5400*(a.th-1))*a.tw+Math.round(x/10800*(a.tw-1)))*4;}
  const w=(i?fx:1-fx)*(j?fy:1-fy);r+=data[n]*w;g+=data[n+1]*w;b+=data[n+2]*w;
 }out[k]=out[k]*(1-detail)+r*light*detail;out[k+1]=out[k+1]*(1-detail)+g*light*detail;out[k+2]=out[k+2]*(1-detail)+b*light*detail;
}
function reliefSample(a,u,v,out,k,light,detail,maskMix){
 let data=a.rgb,w=a.tw,h=a.th,x=u*(w-1),y=v*(h-1),mix=1,boundary=false;
 if(detail>0&&a.reliefRegional){const px=clamp(u*10800,0,10799.999),py=clamp(v*5400,0,5399.999),i=Math.floor(px/675),j=Math.floor(py/675),lx=px-i*675,ly=py-j*675,t=a.reliefRegional[j*16+i];
  if(lx<.5||lx>674.5||ly<.5||ly>674.5){if(detail<1)blendSample(data,w,h,x,y,out,k,light);reliefBoundary(a,px,py,out,k,light,detail);boundary=true;}
  else if(t?.data){if(detail<1)blendSample(data,w,h,x,y,out,k,light);data=t.data;w=t.w;h=t.h;x=lx-.5;y=ly-.5;mix=detail;}}
 if(!boundary)blendSample(data,w,h,x,y,out,k,light,mix);
 if(a.regional&&maskMix>0){const land=earthSample(a,u,v),coloredLand=out[k+1]>out[k+2]-.5;if(land<0)return;const f=clamp((land-.08)/.84,0,1),t=f*f*(3-2*f);let a1=0,r=0,g=0,b=0;
  if(coloredLand&&t<1){a1=(1-t)*maskMix;r=10;g=39;b=56;}
  else if(!coloredLand&&t>0){let edge=t<1;if(!edge){const d=.000055,left=earthSample(a,clamp(u-d,0,1),v),right=earthSample(a,clamp(u+d,0,1),v),top=earthSample(a,u,clamp(v-d,0,1)),bottom=earthSample(a,u,clamp(v+d,0,1));edge=Math.min(left,right,top,bottom)>=0&&Math.min(left,right,top,bottom)<.3;}if(edge){a1=t*maskMix;r=37;g=80;b=70;}}
  if(a1>0){out[k]=out[k]*(1-a1)+r*light*a1;out[k+1]=out[k+1]*(1-a1)+g*light*a1;out[k+2]=out[k+2]*(1-a1)+b*light*a1;}
 }
}

const terrainSmooth=q=>{q=clamp(q,0,1);return q*q*(3-2*q)};
function hiresSample(a,u,v,out,k,light,amount,detail,maskMix,atlas,q,tY,d){
 if(amount<=0||!a.hiresRegional){reliefSample(a,u,v,out,k,light,detail,maskMix);return;}const tx=clamp(u*HI_COLS,0,HI_COLS-.000001),ty=clamp(v*HI_ROWS,0,HI_ROWS-.000001),i=Math.floor(tx),j=Math.floor(ty),x=tx-i,y=ty-j,t=a.hiresRegional[j*HI_COLS+i];
 if(!t?.data){reliefSample(a,u,v,out,k,light,detail,maskMix);return;}
 const edges=a.hiresEdges[j*HI_COLS+i];
 if(atlas){
  if(edges){
   const dx=x<.5?-1:1,dy=y<.5?-3:3,sx=Math.min(x,1-x),sy=Math.min(y,1-y);
   let edge=.5;
   if(edges&(1<<(4+dx)))edge=sx;
   if(edges&(1<<(4+dy)))edge=Math.min(edge,sy);
   if(edges&(1<<(4+dx+dy)))edge=Math.min(edge,Math.hypot(sx,sy));
   amount*=terrainSmooth(2*edge);
  }
  if(amount<.9999){
   reliefSample(a,u,v,out,k,light,detail,maskMix);tintAtlas(out,k,q,tY,d);
   const r=out[k],g=out[k+1],b=out[k+2];
   blendSample(t.data,HI_PADDED,HI_PADDED,x*HI_NATIVE+.5,y*HI_NATIVE+.5,out,k,light);
   tintAtlas(out,k,q,tY,d);
   out[k]=r+(out[k]-r)*amount;out[k+1]=g+(out[k+1]-g)*amount;out[k+2]=b+(out[k+2]-b)*amount;
   return true;
  }
  blendSample(t.data,HI_PADDED,HI_PADDED,x*HI_NATIVE+.5,y*HI_NATIVE+.5,out,k,light);return;
 }
 if(x<.08&&(edges&1))amount*=terrainSmooth(x/.08);if(x>.92&&(edges&2))amount*=terrainSmooth((1-x)/.08);
 if(y<.08&&(edges&4))amount*=terrainSmooth(y/.08);if(y>.92&&(edges&8))amount*=terrainSmooth((1-y)/.08);
 if(amount<.9999)reliefSample(a,u,v,out,k,light,detail,maskMix);
 blendSample(t.data,HI_PADDED,HI_PADDED,x*HI_NATIVE+.5,y*HI_NATIVE+.5,out,k,light,amount>=.9999?1:amount);
}
// Same relief palette as atlasColor in the shader. Keep the software path
// allocation-free per pixel on devices where WebGL isn't available.
function tintAtlas(out,k,q,t,d){
 const g=out[k+1],land=terrainSmooth((g-out[k+2]+13)/18),sea=clamp(g-44,-10,26),ridge=clamp(g-92,-36,64),sand=terrainSmooth((out[k]-60)/21),snow=terrainSmooth((g-127)/30);
 const light=.6+.44*Math.max(0,-q*.35+t*.45+d*.82),rim=(1-d)*(1-d),edge=rim*rim*rim*.83,haze=rim*.58*(1-edge);
 const base=light*(1-haze-edge),ocean=base*(1-land),rock=base*land*(1-snow),ice=base*land*snow;
 out[k]=(13+1.05*sea)*ocean+(27+1.75*ridge+89*sand)*rock+231*ice+73*haze+191*edge;
 out[k+1]=(42+2.4*sea)*ocean+(93+1.65*ridge+15*sand)*rock+237*ice+155*haze+237*edge;
 out[k+2]=(109+2.8*sea)*ocean+(78+1.12*ridge-15*sand)*rock+228*ice+248*haze+255*edge;
}
function uploadLookup(g,unit,texture,w,h,bytes,last){let i=0;while(i<bytes.length&&bytes[i]===last[i])i++;if(i===bytes.length)return;g.activeTexture(g.TEXTURE0+unit);g.bindTexture(g.TEXTURE_2D,texture);g.texSubImage2D(g.TEXTURE_2D,0,0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,bytes);last.set(bytes)}
function prepareEarth(){
 if(!earthReady())return null;
 if(!earthSurface){try{earthSurface=earthGPU()||earthCPU()}catch{earthSurface=earthCPU()}}
 if(earthSurface.g?.isContextLost())earthSurface=earthCPU();
 return earthSurface;
}
function removeEarthLayers(s){
 if(!s.earthLayers)return;s.earthLayers.backdrop.remove();s.earthLayers.surface.remove();s.earthLayers=null;s.canvas.style.position='';s.canvas.style.zIndex='';
}
function earthBackdrop(s){
 const a=prepareEarth();if(!a?.g){removeEarthLayers(s);return s.ctx}
 if(s.earthLayers?.surface!==a.canvas){removeEarthLayers(s);const back=document.createElement('canvas'),stage=s.canvas.parentNode;
  for(const canvas of [back,a.canvas]){canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';canvas.setAttribute('aria-hidden','true');canvas.setAttribute('role','presentation');stage.insertBefore(canvas,s.canvas)}
  back.style.zIndex='0';a.canvas.style.zIndex='1';s.canvas.style.position='relative';s.canvas.style.zIndex='2';s.earthLayers={backdrop:back,surface:a.canvas,ctx:back.getContext('2d')};
 }
 const {backdrop:back,ctx}=s.earthLayers;if(back.width!==s.canvas.width||back.height!==s.canvas.height){back.width=s.canvas.width;back.height=s.canvas.height;const d=s.renderScale||Math.min(2,window.devicePixelRatio||1);ctx.setTransform(d,0,0,d,0,0)}
 return ctx;
}
function drawEarth(s,R,cx,cy,rect=null,direct=false,prepareOnly=false){
 if(!prepareEarth())return false;
 const a=earthSurface,{canvas:c}=a,W=s.width,H=s.height,dpr=s.renderScale||Math.min(2,window.devicePixelRatio||1);
 // Bound the moving terrain raster independently of the full-resolution
 // route layer. Keep a single size for a whole playback to avoid GPU churn.
 const atlas=!!s.client,moving=atlas&&(s.play||s.anim),limit=a.g?(atlas?2048:1800):(moving?460:680);
 const hiMix=hiresAmount(s,R,W,H,rect),sourceScale=rect?1:clamp(1.8*5215*(hiMix>0?8:1)/R/Math.max(.5,Math.cos(rad(s.lat))),.65,1);
 if(atlas&&!hiMix&&a.usingHires)releaseHires();
 a.usingHires=atlas&&hiMix>0;
 const scale=s.exporting?dpr:Math.min(a.g?dpr:sourceScale,limit/Math.max(W,H)),w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale));
 if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
 const sx=w/W,sy=h/H,L=rad(rect?(s.flatCenter||0):s.lon),B=rad(s.lat),detail=rect?0:clamp((s.zoom-3)/2,0,1),maskMix=rect?0:clamp((s.zoom-7)/2,0,1);
 const key=[atlas,w,h,R,cx,cy,L,B,rect,detail,maskMix,hiMix].join(',');
 if(a.last!==key){a.last=key;
  if(a.g){const g=a.g,u=a.uni,keys=regionalKeys(s,R,W,H,rect),hi=hiMix>0?hiresKeys(s,R,W,H,rect):[],atlasKey=[terrainRevision,!!s.exporting,maskMix>0,keys.join(';'),hi.join(';')].join('|');
   if(atlas)pinnedTerrain.set(hiresTiles,new Set(hi));
   if(a.atlasKey!==atlasKey){
    const budget=atlas&&!s.exporting?{left:2}:null;
    a.atlasKey=atlasKey;a.table.fill(0);atlasSync(a.relief,keys.slice(0,a.relief.capacity),reliefTile,a.table,0,TILE_COLUMNS,budget);
    if(maskMix>0)atlasSync(a.mask,keys.slice(0,a.mask.capacity),maskTile,a.table,1,TILE_COLUMNS,budget);
    uploadLookup(g,3,a.lookup,16,8,a.table,a.lookupBytes);
    if(hi.length||a.hadHires){
     if(atlas&&hi.length){growHires(a,hi.length);prepareHiresPages(a,hi);}
     uploadHiresPage(a,a.hires,hi.slice(0,a.hires.capacity),atlas&&a.coverage,hi.length>a.hires.capacity?null:budget);
     a.hadHires=hi.length>0;
    }
    if(budget?.pending){a.atlasKey=a.last=null;s.forceFrame=true;requestGlobeFrame();}
   }
   // The other lane owns this frame. Multi-page uploads still need every pass.
   if(prepareOnly&&hi.length<=a.hires.capacity){a.last=null;return true;}
   g.uniform1f(u.isAtlas,atlas?1:0);
   g.viewport(0,0,w,h);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.useProgram(a.p);g.uniform2f(u.size,w,h);g.uniform2f(u.center,cx*sx,cy*sy);g.uniform2f(u.geo,L,B);g.uniform1f(u.radius,R*sx);g.uniform1f(u.isFlat,rect?1:0);g.uniform1f(u.detailMix,detail);g.uniform1f(u.maskMix,maskMix);g.uniform1f(u.hiresMix,hiMix);g.uniform4f(u.rect,rect?rect[0]*sx:0,rect?rect[1]*sy:0,rect?rect[2]*sx:1,rect?rect[3]*sy:1);g.drawArrays(g.TRIANGLE_STRIP,0,4);
   if(hi.length>a.hires.capacity){
    g.uniform1f(u.extraPass,1);
    const page=a.spare||a.hires;
    for(let i=a.hires.capacity;i<hi.length;i+=page.capacity){
     uploadHiresPage(a,page,hi.slice(i,i+page.capacity),a.coverage,null);
     g.drawArrays(g.TRIANGLE_STRIP,0,4);
    }
    g.uniform1f(u.extraPass,0);a.atlasKey=null;
   }
  }else{earthRegionalTiles(a,s,R,W,H,rect);const ctx=c.getContext('2d'),image=a.image?.width===w&&a.image?.height===h?a.image:(a.image=ctx.createImageData(w,h)),out=image.data,sl=Math.sin(L),cl=Math.cos(L),sb=Math.sin(B),cb=Math.cos(B);
   out.fill(0);const qx=Float64Array.from({length:w},(_,i)=>((i+.5)/sx-cx)/R);
   for(let j=0;j<h;j++){const y=(j+.5)/sy,t=(cy-y)/R;for(let i=0;i<w;i++){
    const x=(i+.5)/sx;let u,v,light=1,d=1;
    if(rect){u=(x-rect[0])/rect[2];v=(y-rect[1])/rect[3];if(u<0||u>1||v<0||v>1)continue;u=(u+L/(2*Math.PI)+1)%1;}
    else{const q=qx[i],z=1-q*q-t*t;if(z<=0)continue;d=Math.sqrt(z);const X=-q*sl-t*cl*sb+d*cl*cb,Y=t*cb+d*sb,Z=q*cl-t*sl*sb+d*sl*cb;u=(Math.atan2(Z,X)+Math.PI)/(2*Math.PI);v=.5-Math.asin(clamp(Y,-1,1))/Math.PI;if(!atlas)light=.79+.21*Math.max(0,-q*.35+t*.45+d*.82);}
    const k=(j*w+i)*4,q=rect?0:qx[i],ty=rect?0:t;
    const tinted=hiresSample(a,u,v,out,k,light,hiMix,detail,maskMix,atlas,q,ty,d);
    if(atlas&&!tinted)tintAtlas(out,k,q,ty,d);out[k+3]=255;
   }}ctx.putImageData(image,0,0);
  }
 }
 if(!direct||!a.g)s.ctx.drawImage(c,0,0,W,H);return true;
}

const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
function vectorMix(a,b,t){let dot=clamp(a.reduce((s,x,i)=>s+x*b[i],0),-1,1),ang=Math.acos(dot);if(ang<1e-5)return a;let u=Math.sin((1-t)*ang)/Math.sin(ang),v=Math.sin(t*ang)/Math.sin(ang);return a.map((x,i)=>x*u+b[i]*v)}
// Logical trips break only at explicit trip IDs or disconnected stops. Camera shots may change scale independently.
const GLOBE_MAX_ZOOM=120;
const globeNorm=v=>{const m=Math.hypot(...v);return m>1e-8?v.map(x=>x/m):[1,0,0]};
const globeAngle=(a,b)=>Math.acos(clamp(a.reduce((n,x,i)=>n+x*b[i],0),-1,1));
const globeLatLon=v=>{v=globeNorm(v);return {lat:deg(Math.asin(clamp(v[1],-1,1))),lon:deg(Math.atan2(v[2],v[0]))}};
const globePoint=p=>v3(p.lat,p.lon);
function globeCameraMix(a,b,t){
 const dot=clamp(a.reduce((n,x,i)=>n+x*b[i],0),-1,1);
 if(dot<-.9999){const axis=Math.abs(a[1])<.9?[0,1,0]:[1,0,0],u=globeNorm(axis.map((x,i)=>x-a[i]*axis.reduce((n,y,j)=>n+y*a[j],0)));return a.map((x,i)=>x*Math.cos(Math.PI*t)+u[i]*Math.sin(Math.PI*t))}
 return globeNorm(vectorMix(a,b,t));
}
function globeChapters(f){
 const groups=[];const a=f.stops;
 for(let i=0;i<a.length;i++){
  const prev=i&&a[i-1],explicit=prev&&prev.tripId&&a[i].tripId&&prev.tripId!==a[i].tripId;
  if(!i||a[i].connectFromPrevious===false||explicit)groups.push({start:i,end:i});
  else groups.at(-1).end=i;
 }
 return groups;
}
const globeChapter=(s,i)=>s.chapters.find(g=>i>=g.start&&i<=g.end)||{start:i,end:i};
function globeFrame(s,g){
 const ps=s.f.stops.slice(g.start,g.end+1).map(globePoint),sum=ps.reduce((a,p)=>a.map((x,i)=>x+p[i]),[0,0,0]),v=globeNorm(sum);
 const {lat,lon}=globeLatLon(v),L=rad(lon),B=rad(lat),base=Math.min((s.width||340)*.414,(s.height||340)*.43);
 let mx=0,my=0,back=false;
 for(const [x,y,z] of ps){mx=Math.max(mx,Math.abs(-x*Math.sin(L)+z*Math.cos(L)));my=Math.max(my,Math.abs(-x*Math.cos(L)*Math.sin(B)+y*Math.cos(B)-z*Math.sin(L)*Math.sin(B)));if(x*v[0]+y*v[1]+z*v[2]<0)back=true}
 // Keep a margin for city labels, not just for point centers.
 const fit=Math.min(((s.width||340)*.36)/Math.max(base*mx,1),((s.height||340)*.36)/Math.max(base*my,1));
 return {lat,lon,zoom:back?1:clamp(fit,1,GLOBE_MAX_ZOOM),global:back||ps.some(a=>ps.some(b=>globeAngle(a,b)>rad(115)))};
}
function globeClose(s,i){
 const p=s.f.stops[i],g=globeChapter(s,i),distance=j=>deg(globeAngle(globePoint(p),globePoint(s.f.stops[j])));
 const candidates=[i-1,i+1].filter(j=>j>=g.start&&j<=g.end&&s.f.stops[j].id!==p.id);
 const nearby=candidates.filter(j=>distance(j)<1.9);
 const included=nearby.length?[i,...nearby]:[i,...candidates.filter(j=>distance(j)<15)];
 const ps=included.map(j=>globePoint(s.f.stops[j])),center=globeNorm(ps.reduce((a,b)=>a.map((v,k)=>v+b[k]),[0,0,0]));
 const {lat,lon}=globeLatLon(center),B=rad(lat),L=rad(lon),W=s.width||340,H=s.height||340,R=Math.min(W*.414,H*.43);
 let mx=0,my=0;for(const [x,y,z] of ps){mx=Math.max(mx,Math.abs(-x*Math.sin(L)+z*Math.cos(L)));my=Math.max(my,Math.abs(-x*Math.cos(L)*Math.sin(B)+y*Math.cos(B)-z*Math.sin(L)*Math.sin(B)));}
 const fit=Math.min(W*.29/Math.max(.25,R*mx),H*.29/Math.max(.25,R*my));
 return {lat,lon,zoom:included.length>1?clamp(fit,2,GLOBE_MAX_ZOOM):Math.min(16,GLOBE_MAX_ZOOM)};
}
function globePlaybackPlan(s,start){
 const a=s.f.stops,phases=[],reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(s.client?.plan&&!reduced)return s.client.plan(s,start);
 const push=(kind,i,ms,detail={})=>phases.push({kind,i,ms:reduced?(kind==='hold'||kind==='overviewHold'?220:1):ms,...detail});
 const first=globeClose(s,start),alreadyFramed=globeAngle(v3(s.lat,s.lon),v3(first.lat,first.lon))<rad(.01)&&Math.abs(Math.log(s.zoom/first.zoom))<.005;
 if(!alreadyFramed)push('focus',start,500);push('hold',start,200);
 for(let i=start+1;i<a.length;i++){
  const old=globeChapter(s,i-1),g=globeChapter(s,i),newChapter=old.start!==g.start;
  const connected=!newChapter&&(!s.f.real||a[i].connectFromPrevious===true);
  const distance=deg(globeAngle(globePoint(a[i-1]),globePoint(a[i])));
  if(newChapter&&!s.client){push('overview',i-1,650,{g:old});push('overviewHold',i-1,1000,{g:old});}
  if(connected&&distance>.015){
   const long=distance>26;
   push('fly',i,long?clamp(2600+distance*10,3200,4100):clamp(1020+distance*22,1120,1820),{from:i-1,long});
  }else if(!connected)push('relocate',i,s.client&&distance<.015?350:900);
  else push('focus',i,220);
  push('hold',i,s.client&&newChapter&&distance<.015?1:200);
 }
 const last=a.length-1;push('overview',last,650,{g:globeChapter(s,last)});push('overviewHold',last,1200,{g:globeChapter(s,last)});push('finalZoom',last,900);push('world',last,1);
 return phases;
}
function globeSetMode(s,mode){
 if(s.client&&mode==='flat')mode='sphere';
 s.mode=mode;if(s.exporting)return;s.canvas.closest('.globe-stage').classList.toggle('flat-mode',mode==='flat');s.canvas.closest('.globe-map-panel').classList.toggle('flat-mode',mode==='flat');
 for(let v of document.querySelectorAll('[data-globe-mode]'))v.setAttribute('aria-pressed',String(v.dataset.globeMode===mode));
 el('globeHint').textContent=mode==='flat'?'全球一次展示 · 点击城市查看记录':'拖动旋转 · 点击城市 · 播放年度足迹';
}
const TRANSPORT_LABELS=Object.freeze({highspeed:'高铁',emu:'动车',bus:'巴士',unknown:'交通待确认',ferry:'轮船',plane:'飞机',metro:'地铁',shinkansen:'新干线',train:'火车',car:'汽车',walk:'步行'});
function transportName(mode){return Object.hasOwn(TRANSPORT_LABELS,mode)?TRANSPORT_LABELS[mode]:'';}
function currentLeg(s){const p=s.player?.phases[s.player.step];return p?.kind==='fly'?{from:s.f.stops[p.from],to:s.f.stops[p.i],mode:s.f.stops[p.i].transportFromPrevious}:null;}
function globeStatus(s,phase){
 if(s.exporting)return;
 const label={focus:'抵达 · 放大观察',hold:'抵达',overview:'拉远 · 本段全景',overviewHold:'本段旅行全景',fly:phase.long?'沿地球前进 · 跨区域旅行':'沿地球前进',relocate:'切换下一段行程 · 不绘制未确认连接',finalZoom:'拉远 · 回顾这一年',world:'全年足迹 · 世界地图'}[phase.kind];
 const leg=phase.kind==='fly'?currentLeg(s):null;
 if(leg){const mode=transportName(leg.mode)||'交通方式未记录';el('globeHint').textContent=mode+' · '+leg.from.name+' → '+leg.to.name;}
 else if(label)el('globeHint').textContent=label;
}
function globeTarget(s,p){
 if(p.target)return p.target;
 if(p.kind==='overview'||p.kind==='overviewHold')return globeFrame(s,p.g);
 if(p.kind==='focus'||p.kind==='hold'||p.kind==='relocate')return globeClose(s,p.i);
 if(p.kind==='finalZoom')return {...globeLatLon(globePoint(s.f.stops[p.i])),zoom:1};
 if(p.kind==='fly'){const near=globeClose(s,p.i);return {...near,travelZoom:p.long?1.45:Math.min(near.zoom,globeClose(s,p.from).zoom)}}
 return {lat:s.lat,lon:s.lon,zoom:s.zoom};
}
function enterGlobePhase(s,t){
 const player=s.player,p=player.phases[player.step];if(!p){if(s.exporting)s.play=false;else stopPlayback();return false;}
 player.started=t;player.from={lat:s.lat,lon:s.lon,zoom:s.zoom};player.to=globeTarget(s,p);if(!s.exporting){warmRegional(s,player.to);const next=player.phases[player.step+1];if(next)warmRegional(s,globeTarget(s,next));}s.cameraPhase=p.kind;s.cameraChapter=globeChapter(s,p.i);s.showAll=false;
 if(p.kind==='fly'){s.index=p.i;s.routeProgress=0;s.transportFacing=0;s.flightPoint=globePoint(s.f.stops[p.from]);}
 else {s.index=p.i;s.routeProgress=1;s.flightPoint=null;}
 if(p.kind==='overviewHold'&&globeFrame(s,p.g).global)globeSetMode(s,'flat');else if(p.kind!=='world')globeSetMode(s,'sphere');updateGlobeUI(s);globeStatus(s,p);
 if(p.kind==='world'){s.showAll=true;s.cameraChapter=null;globeSetMode(s,'flat');updateGlobeUI(s);if(s.exporting){s.play=false;s.player=null;return false;}stopPlayback();el('globeHint').textContent='全年足迹 · 世界地图';return false}
 return true;
}
function stepGlobePlayer(s,t){
 const player=s.player;if(!player)return false;
 const p=player.phases[player.step];if(!p)return false;
 const smooth=q=>q*q*(3-2*q),zoomMix=(a,b,q)=>Math.exp(Math.log(Math.max(.76,a))+(Math.log(Math.max(.76,b))-Math.log(Math.max(.76,a)))*q);
 const q=t>=player.started+p.ms?1:clamp((t-player.started)/p.ms,0,1),ease=smooth(q);const a=player.from,b=player.to;
 let loc,zoom;const prevFlight=s.flightPoint,prevProgress=s.routeProgress;
 if(p.kind==='fly'){
  const av=globePoint(s.f.stops[p.from]),bv=globePoint(s.f.stops[p.i]),progress=p.drift!=null?ease+(q-ease)*p.drift:p.long?ease:q,edge=p.long?.28:.20;
  s.flightPoint=globeCameraMix(av,bv,progress);s.routeProgress=progress;loc=globeLatLon(s.flightPoint);zoom=b.travelZoom;
  // Frame the flight within one continuous leg, arriving exactly at the next close camera.
  if(p.target&&s.client?.travel){
   ({loc,zoom}=s.client.travel(a,b,q));
  }else if(q<edge){const k=smooth(q/edge);loc=globeLatLon(globeCameraMix(v3(a.lat,a.lon),s.flightPoint,k));zoom=zoomMix(a.zoom,b.travelZoom,k);}
  else if(q>1-edge){const k=smooth((q-1+edge)/edge);loc=globeLatLon(globeCameraMix(s.flightPoint,v3(b.lat,b.lon),k));zoom=zoomMix(b.travelZoom,b.zoom,k);}
 }else{const hold=p.kind==='hold'||p.kind==='overviewHold';loc=hold?{lat:b.lat,lon:b.lon}:globeLatLon(globeCameraMix(v3(a.lat,a.lon),v3(b.lat,b.lon),ease));zoom=hold?b.zoom:zoomMix(a.zoom,b.zoom,ease);}
 if(!cameraTerrainReady(s,{...loc,zoom})){
   // Back up animation clock on genuinely missing local data. Keep the last complete frame.
   s.flightPoint=prevFlight;s.routeProgress=prevProgress;s.terrainWaiting=true;return true;
 }
 s.terrainWaiting=false;
 s.lat=loc.lat;s.lon=loc.lon;s.zoom=zoom;
 if(!s.exporting&&p.kind==='fly'&&q<.95&&(!player.prefetchedAt||t-player.prefetchedAt>180)){player.prefetchedAt=t;const ahead=globeLatLon(globeCameraMix(globePoint(s.f.stops[p.from]),globePoint(s.f.stops[p.i]),Math.min(1,q+.24)));warmRegional(s,{...ahead,zoom:Math.min(b.zoom,b.travelZoom)});}
 if(q>=1){
  player.step++;
  const next=player.phases[player.step];
  if(s.client&&p.kind==='fly'&&next?.kind==='fly'&&p.ms>1){
   const boundary=player.started+p.ms;
   if(!enterGlobePhase(s,boundary))return false;
   return stepGlobePlayer(s,t);
  }
  return enterGlobePhase(s,t);
 }
 return true;
}
function footprintMarkup(y){
 const f=makeFootprint(y);
 if(!f.stops.length)return '';
 return '<div class="section-title"><h2>年度足迹</h2><span>可旋转地球仪 · '+(f.real?'已明确记录的到访':'虚构示例')+'</span></div><section class="footprint" aria-label="年度足迹地球仪"><div class="globe-head"><div><span class="globe-kicker">WORLD IN MOTION · '+y+'</span><h3>这一年，走过的世界</h3></div><button data-footprint-rules>提取规则</button></div><div class="globe-layout"><div class="globe-main"><div class="globe-map-panel"><div class="globe-toolbar"><div class="globe-mode"><button data-globe-mode="sphere" aria-pressed="true">地球仪</button><button data-globe-mode="flat" aria-pressed="false">世界地图</button></div><div class="globe-zoom"><button data-globe-zoom="-1" aria-label="缩小地球">−</button><button data-globe-zoom="1" aria-label="放大地球">＋</button></div></div><div class="globe-stage"><canvas id="globeCanvas" tabindex="0" aria-label="拖动或用方向键旋转地球，使用加减键缩放，显示旅行示意线路"></canvas></div><div class="globe-hint" id="globeHint">拖动旋转 · 点击城市 · 播放年度足迹</div></div><div class="globe-controls"><button id="globePlay" class="globe-play" aria-label="播放足迹">▶ 播放</button><label for="globeRange" class="sr">足迹时间轴</label><input id="globeRange" type="range" min="0" max="'+(f.stops.length-1)+'" step="1" value="0"><button data-globe-all>全览</button></div><div class="globe-dates"><span>'+globeEsc(f.stops[0].dateLabel||f.stops[0].date)+'</span><span id="globeDate"></span><span>'+globeEsc(f.stops.at(-1).dateLabel||f.stops.at(-1).date)+'</span></div><div id="globeStops" class="globe-stops">'+f.stops.map((s,i)=>'<button data-globe-index="'+i+'"><small>'+globeEsc(s.dateLabel||s.date.slice(5))+'</small><b>'+(s.kind==='mountain'?'△ ':'')+globeEsc(s.name)+'</b></button>').join('')+'</div></div><div class="globe-information"><div class="globe-stats"><div><strong>'+f.cityCount+'</strong><span>确认到访地点</span></div><div><strong>'+f.countryCount+'</strong><span>国家/地区</span></div><div><strong>'+f.stops.length+'</strong><span>行程节点</span></div></div><div class="globe-current" id="globeCurrent"></div><div class="globe-legend"><span><i></i>有交通记录的连接</span><span><i class="dashed"></i>'+(f.real?'只连接明确起终点':'仅知道前后地点')+'</span><span><i class="canceled-line"></i>计划取消 · 未到访</span><span class="globe-claim-legend"><i></i>印巴停火线</span></div>'+(f.canceled.length?cancelledMarkup(f):'')+'<div class="globe-source-note">连线及箭头仅示意记录中的出发与到达方向，并非实际飞行或 GPS 轨迹；既往已完成路线始终保留。停留时长未核实，不自动推算。</div></div></div><div class="globe-foot"><span>确定性流程：'+f.stops.length+' 个行程节点 · 去重 '+f.duplicates+' 条 · 排除 '+(f.rejectedCount??f.rejected.length)+' 条</span><div class="globe-foot-actions"><button data-footprint-review>查看排除记录</button><button data-footprint-export>导出足迹 JSON</button></div></div><p class="globe-attrib">地图：Natural Earth NE1_50M_SR_W；东亚及北美高倍缩放使用 NASA Blue Marble Next Generation（500 米，2004 年 7 月）地形及水深；Natural Earth 海岸及河流（公共领域）。中国界线与岛礁采用 <a href="https://docs.gmt-china.org/latest/dataset/CN-border/" target="_blank" rel="noopener noreferrer">GMT 中文社区 CN-border</a>。引自全国地理信息资源目录服务系统 www.webmap.cn。其他图层采用 Natural Earth、国土测绘中心 2025 年县市界和 China-GeoData（© 2025 圈集，MIT）。图形经简化，仅供行程回顾。</p></section>';
}
function cancelledMarkup(f){return '<div class="cancelled-card"><div class="cancelled-head"><b>未实现的旅行计划 · '+f.canceled.length+' 项</b><button data-cancel-toggle aria-pressed="true">隐藏取消计划</button></div>'+f.canceled.map((p,i)=>'<div class="cancelled-row"><div><span class="cancel-cross">×</span> <b>'+globeEsc(p.from.name)+' → '+globeEsc(p.to.name)+'</b><small>'+globeEsc((transportName(p.transport||p.transportFromPrevious)?transportName(p.transport||p.transportFromPrevious)+' · ':'')+p.reason)+' · 未计入到访</small></div><div><button data-cancel-focus="'+i+'">地图定位</button><button data-cancel-evidence="'+i+'">取消原因</button></div></div>').join('')+'</div>'}
function visibleCancel(s){if(s.cancelVisible===false)return [];let date=s.f.stops[s.index]?.date||'';return (s.f.canceled||[]).filter(p=>s.showAll||p.date<=date)}
function drawCancelLines(s,ctx,project,flat=false){let plans=visibleCancel(s);ctx.strokeStyle='#e49a9c';ctx.lineWidth=1.9;ctx.setLineDash([2,5]);ctx.lineCap='round';for(let p of plans){let av=v3(p.from.lat,p.from.lon),bv=v3(p.to.lat,p.to.lon),prior=null;ctx.beginPath();for(let j=0;j<=80;j++){let q=project(vectorMix(av,bv,j/80));let near=project(vectorMix(av,bv,Math.min(1,(j+1)/80)));let dx=near[0]-q[0],dy=near[1]-q[1],norm=Math.hypot(dx,dy),off=4*Math.sin(Math.PI*j/80);if(norm>.01&&(!flat||Math.abs(dx)<s.width*.45)){q[0]+=-dy/norm*off;q[1]+=dx/norm*off}if(q[2]<0){prior=null;continue}if(prior&&(!flat||Math.abs(q[0]-prior[0])<s.width*.45))ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);prior=q}ctx.stroke()}ctx.setLineDash([]);ctx.lineCap='butt'}
function drawCancelMarks(s,ctx,project,boxes){s.cancelMarkers=[];for(let plan of visibleCancel(s)){let p=project(v3(plan.to.lat,plan.to.lon));if(p[2]<.02||p[0]<5||p[0]>s.width-5||p[1]<5||p[1]>s.height-5)continue;let x=p[0],y=p[1],near=s.markers.find(m=>Math.hypot(m.x-x,m.y-y)<14);if(near){let dx=x-near.x,dy=y-near.y,n=Math.hypot(dx,dy);if(n<1){dx=1;dy=-1;n=Math.sqrt(2)}let ax=x,ay=y;x=clamp(x+dx/n*12,10,s.width-10);y=clamp(y+dy/n*12,10,s.height-10);ctx.strokeStyle='#e49a9c88';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(x,y);ctx.stroke()}ctx.fillStyle='#192e35';ctx.strokeStyle='#e69b9c';ctx.lineWidth=1.8;ctx.beginPath();ctx.arc(x,y,7.5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(x-3.1,y-3.1);ctx.lineTo(x+3.1,y+3.1);ctx.moveTo(x-3.1,y+3.1);ctx.lineTo(x+3.1,y-3.1);ctx.stroke();s.cancelMarkers.push({x,y,plan});let txt=plan.to.name+' · 取消';ctx.font='600 12px system-ui,sans-serif';let tw=ctx.measureText(txt).width;for(let q of [[x+11,y-11],[x-tw-11,y-11],[x+11,y+17],[x-tw-11,y+17]]){let a=clamp(q[0],3,s.width-tw-4),b=clamp(q[1],14,s.height-4),box={x:a-3,y:b-14,r:a+tw+3,b:b+3};if(boxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;boxes.push(box);ctx.lineWidth=4;ctx.strokeStyle='#10232e';ctx.strokeText(txt,a,b);ctx.fillStyle='#f0b1b1';ctx.fillText(txt,a,b);break}}}
function showCancelEvidence(p){modal('未成行 · '+p.to.name,'<div class="detail-box"><small>'+(footprintState?.f.real?'实际取消记录':'虚构样稿')+' · '+(p.status==='canceled'?'已取消':globeEsc(p.status))+' · '+globeEsc(p.dateLabel||p.date)+'（记录日期）'+(transportName(p.transport||p.transportFromPrevious)?' · '+transportName(p.transport||p.transportFromPrevious):'')+'</small><strong>'+globeEsc(p.from.name)+' → '+globeEsc(p.to.name)+'</strong><p>'+globeEsc(p.reason)+'</p><p>依据：'+globeEsc(p.source)+'</p></div><p>保留本次计划与取消原因，不计入实际到访城市、国家或旅行节点，也不将取消后的地点作为下一段实际路线的出发地。</p>')}
function initGlobe(y,client=null){
 let canvas=el('globeCanvas');if(!canvas)return;
 let f=makeFootprint(y),first=client?.initial||f.stops[0],s={client,cancelVisible:true,cancelMarkers:[],canvas,ctx:canvas.getContext('2d'),f,index:0,showAll:false,lat:first.lat,lon:first.lon,zoom:1,chapters:globeChapters(f),cameraChapter:null,cameraPhase:null,player:null,flightPoint:null,mode:'sphere',drag:null,play:false,at:0,anim:null,markers:[],width:0,height:0};
 footprintState=s;if(terrainWarning||typeof TERRAIN_HIRES_INDEX==='undefined')terrainIssue();
 function fit(){if(globeExporting)return;let r=canvas.getBoundingClientRect(),d=Math.min(2,window.devicePixelRatio||1);if(r.width<1||r.height<1)return;s.width=r.width;s.height=r.height;canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);s.ctx.setTransform(d,0,0,d,0,0);drawGlobe(s)}
 s.fit=fit;s.resize=new ResizeObserver(fit);s.resize.observe(canvas);
 if(client){Object.assign(s,client.initial);fit();updateGlobeUI(s);requestGlobeFrame();return s;}
 fit();const initial=globeClose(s,0);Object.assign(s,initial);drawGlobe(s);
 const pointer=e=>({x:e.clientX,y:e.clientY});
 canvas.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0)return;s.drag={...pointer(e),id:e.pointerId,touch:e.pointerType==='touch',intent:'pending'};});
 canvas.addEventListener('pointermove',e=>{const drag=s.drag;if(!drag||drag.id!==e.pointerId)return;const p=pointer(e),dx=p.x-drag.x,dy=p.y-drag.y;
  if(drag.intent==='pending'&&Math.abs(dx)+Math.abs(dy)>5){
   if(s.mode==='flat'||drag.touch&&Math.abs(dx)<Math.abs(dy)){drag.intent='scroll';return;}
   drag.intent='pan';drag.lon=s.lon;drag.lat=s.lat;stopPlayback();canvas.setPointerCapture(e.pointerId);
  }
  if(drag.intent==='pan'){s.lon=drag.lon-dx*.37/s.zoom;s.lat=clamp(drag.lat+dy*.37/s.zoom,-78,78);requestGlobeFrame()}
 });
 canvas.addEventListener('pointerup',e=>{const drag=s.drag;if(!drag||drag.id!==e.pointerId)return;s.drag=null;if(drag.intent!=='pending'||Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)>5)return;let rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;const nearest=(markers,radius)=>{let hit=null;for(const m of markers||[]){const distance=Math.hypot(m.x-x,m.y-y);if(distance<radius){hit=m;radius=distance}}return hit};let hit=nearest(s.markers,17),cancelled=nearest(s.cancelMarkers,13);if(cancelled&&(!hit||Math.hypot(cancelled.x-x,cancelled.y-y)<Math.hypot(hit.x-x,hit.y-y))){stopPlayback();showCancelEvidence(cancelled.plan);return}if(hit){stopPlayback();setGlobeIndex(hit.index,true,s.showAll)}});
 const clearDrag=e=>{if(s.drag?.id===e.pointerId)s.drag=null;};
 canvas.addEventListener('pointercancel',clearDrag);
 canvas.addEventListener('lostpointercapture',clearDrag);
 canvas.addEventListener('pointerleave',e=>{if(s.drag?.intent!=='pan')clearDrag(e)});
 canvas.addEventListener('keydown',e=>{
  if(s.mode==='flat'||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-'].includes(e.key))return;
  e.preventDefault();stopPlayback();s.anim=null;const step=12/s.zoom;
  if(e.key==='ArrowLeft')s.lon-=step;else if(e.key==='ArrowRight')s.lon+=step;
  else if(e.key==='ArrowUp')s.lat=clamp(s.lat+step,-78,78);else if(e.key==='ArrowDown')s.lat=clamp(s.lat-step,-78,78);
  else s.zoom=clamp(s.zoom*(e.key==='-'?1/1.15:1.15),.76,GLOBE_MAX_ZOOM);
  drawGlobe(s);
 });
 canvas.addEventListener('wheel',e=>{if(!e.ctrlKey||s.mode==='flat')return;e.preventDefault();stopPlayback();s.anim=null;s.zoom=clamp(s.zoom*(e.deltaY<0?1.15:1/1.15),.76,GLOBE_MAX_ZOOM);drawGlobe(s)},{passive:false});
 el('globeRange').addEventListener('input',e=>{stopPlayback();setGlobeIndex(Number(e.target.value),true)});
 const playButton=el('globePlay');let pointerPaused=false;
 // Pause on press, rather than waiting for the touch-generated click on release.
 // A keyboard/assistive click still toggles normally.
 playButton.addEventListener('pointerdown',e=>{pointerPaused=false;if(e.isPrimary&&e.button===0&&s.play){pointerPaused=true;pausePlayback()}});
 playButton.addEventListener('pointercancel',()=>{pointerPaused=false});
 playButton.addEventListener('click',e=>{if(pointerPaused&&e.detail!==0){pointerPaused=false;return}pointerPaused=false;if(s.play)pausePlayback();else startPlayback()});
 updateGlobeUI(s);requestGlobeFrame();
}
function cancelGlobeFrame(){cancelAnimationFrame(globeRenderFrame);globeRenderFrame=0}
function requestGlobeFrame(){if(!globeExporting&&!globeRenderFrame)globeRenderFrame=requestAnimationFrame(globeAnimate)}
function globeAnimate(t){
 globeRenderFrame=0;
 let s=footprintState;if(!s)return;let moving=false;
 if(s.play){
  const player=s.player,first=player.renderAt==null,elapsed=first?0:Math.max(0,t-player.renderAt);
  // Use the display's refresh cadence. Bound a slow frame to a fraction of
  // the current moving phase, so every leg remains visibly traversed.
  const phase=player.phases[player.step],limit=phase?.kind==='hold'||phase?.kind==='overviewHold'?Infinity:Math.max(90,Math.min(250,(phase?.ms||1)/4));
  player.renderAt=t;const advance=Math.min(elapsed,limit);player.clock+=advance;
  moving=stepGlobePlayer(s,player.clock);
  if(s.terrainWaiting){player.clock-=advance;requestGlobeFrame();return;}
  // Reduced-motion playback jumps through zero-motion phases in one visual tick.
  // Never skip the hold phase showing each recorded location.
  let cap=12,p=s.player?.phases[s.player.step];
  while(s.play&&reducedGlobe()&&p&&p.ms<=1&&cap-->0){player.clock=player.started+p.ms;moving=stepGlobePlayer(s,player.clock);if(s.terrainWaiting){requestGlobeFrame();return}p=s.player?.phases[s.player.step];}
  const hold=s.play&&['hold','overviewHold'].includes(s.cameraPhase),step=s.player?.step;
  if(first||s.forceFrame||!hold||s.lastDrawStep!==step){
   s.forceFrame=false;drawGlobe(s);s.lastDraw=t;s.lastDrawStep=step;
  }
 }else{
  if(s.anim){
   let a=s.anim,p=clamp((t-a.t)/a.ms,0,1),q=p*p*(3-2*p),loc=globeLatLon(globeCameraMix(v3(a.lat0,a.lon0),v3(a.lat1,a.lon1),q)),zoom=Math.exp(Math.log(a.zoom0)+(Math.log(a.zoom1)-Math.log(a.zoom0))*q);
   const elapsed=Math.max(0,t-(a.renderAt??a.t));a.renderAt=t;
   if(!cameraTerrainReady(s,{...loc,zoom})){a.t+=elapsed;requestGlobeFrame();return;}
   s.lon=loc.lon;s.lat=loc.lat;s.zoom=zoom;if(p>=1)s.anim=null;else moving=true;
  }
  if(s.forceFrame||!moving&&!s.anim||!s.lastDraw||moving){s.forceFrame=false;drawGlobe(s);s.lastDraw=t;s.lastDrawStep=s.player?.step;}
 }
 if(s.play||moving||s.anim)requestGlobeFrame();
}
function globePlayLabel(s){
 if(s.client)return s.client.update(s);
 let b=el('globePlay');if(b){b.textContent=s.play?'Ⅱ 暂停':'▶ 播放';b.setAttribute('aria-label',s.play?'暂停足迹':'播放足迹')}}
function pausePlayback(){let s=footprintState;if(!s?.play)return;s.play=false;if(s.player){s.player.pausedAt=performance.now();s.player.renderAt=null;}cancelGlobeFrame();if(s.client)requestGlobeFrame();globePlayLabel(s);const leg=currentLeg(s);el('globeHint').textContent=leg?'已暂停 · '+(transportName(leg.mode)||'交通方式未记录')+' · '+leg.from.name+' → '+leg.to.name :'已暂停 · 继续播放将从此处开始'}
function stopPlayback(){let s=footprintState;if(!s)return;const wasFlying=Boolean(currentLeg(s));s.play=false;s.terrainWaiting=false;pinnedTerrain.clear();s.player=null;s.cameraChapter=null;s.cameraPhase=null;s.flightPoint=null;s.revealAt=0;s.routeProgress=1;s.anim=null;globePlayLabel(s);const hint=el('globeHint');if(hint)hint.textContent=s.mode==='flat'?'全球一次展示 · 点击城市查看记录':'拖动旋转 · 点击城市 · 播放年度足迹';if(wasFlying&&el('globeCurrent'))updateGlobeUI(s)}
function startPlayback(){
 let s=footprintState;if(!s)return;const now=performance.now();s.anim=null;
 if(s.player?.pausedAt){s.player.pausedAt=null;s.player.renderAt=null;s.play=true;globePlayLabel(s);globeStatus(s,s.player.phases[s.player.step]);requestGlobeFrame();return}
 if(s.showAll||s.index>=s.f.stops.length-1)s.index=0;
 globeSetMode(s,'sphere');s.showAll=false;s.play=true;s.player={phases:globePlaybackPlan(s,s.index),step:0,started:now,clock:now,renderAt:null};globePlayLabel(s);enterGlobePhase(s,now);requestGlobeFrame()
}
function setGlobeIndex(i,recenter,preserveAll=false){
 let s=footprintState;if(!s)return;s.index=clamp(i,0,s.f.stops.length-1);s.routeProgress=1;s.showAll=Boolean(preserveAll);
 if(recenter&&s.mode!=='flat'){const p=globeClose(s,s.index);if(s.showAll)p.zoom=1;warmRegional(s,p);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){Object.assign(s,p);s.anim=null;}
  else s.anim={t:performance.now(),ms:680,lat0:s.lat,lon0:s.lon,zoom0:s.zoom,lat1:p.lat,lon1:p.lon,zoom1:p.zoom};
 }
 updateGlobeUI(s);requestGlobeFrame()
}
function updateGlobeUI(s){
 if(s.exporting)return;
 if(s.client)return s.client.update(s);
 let p=s.f.stops[s.index];el('globeRange').value=s.index;el('globeDate').textContent=s.showAll?'全年足迹':p.dateLabel||p.date;el('globeCurrent').innerHTML='<small>'+(s.showAll?'全年模式 · 当前焦点':globeEsc(p.dateLabel||p.date))+(p.tripTitle?' · '+globeEsc(p.tripTitle):'')+(currentLeg(s)?' · 途中 · '+(transportName(currentLeg(s).mode)||'交通方式未记录'):p.connectFromPrevious&&transportName(p.transportFromPrevious)?' · '+transportName(p.transportFromPrevious)+'到达':'')+' · 节点 '+(s.index+1)+' / '+s.f.stops.length+'</small><h3>'+(p.kind==='mountain'?'△ ':p.kind==='transit'?'◇ ':'')+globeEsc(p.title||p.name)+'</h3><span>'+globeEsc(p.country)+' · '+globeEsc(p.source)+'</span><p>'+globeEsc(p.evidence)+(p.kind==='mountain'?'。仅展示明确记录的山峰位置。':p.kind==='transit'?'。仅为换乘，不计入到访。':'。仅展示已知城市级位置。')+'</p><button data-globe-source>查看记录依据</button>';for(let b of el('globeStops').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.globeIndex)===s.index));let current=el('globeStops').querySelector('[aria-pressed=true]');if(current){let rail=el('globeStops'),a=current.getBoundingClientRect(),r=rail.getBoundingClientRect();if(a.left<r.left)rail.scrollLeft+=a.left-r.left;else if(a.right>r.right)rail.scrollLeft+=a.right-r.right;}}
function drawPlaceMarker(ctx,p,selected,kind){
 const [x,y]=p,r=selected?7:4.7;
 if(kind==='mountain'){ctx.moveTo(x,y-r);ctx.lineTo(x+r*.86,y+r*.73);ctx.lineTo(x-r*.86,y+r*.73);ctx.closePath();}
 else if(kind==='transit'){ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();}
 else ctx.arc(x,y,selected?5.7:3.8,0,Math.PI*2);
}
function routeVectors(av,bv,t){return [globeCameraMix(av,bv,t),globeCameraMix(av,bv,Math.max(0,t-.003)),globeCameraMix(av,bv,Math.min(1,t+.003))]}
function routePoint(project,av,bv,t,offset=3.5,vectors=routeVectors(av,bv,t)){
 const q=project(vectors[0]),prev=project(vectors[1]),next=project(vectors[2]);
 const dx=next[0]-prev[0],dy=next[1]-prev[1],n=Math.hypot(dx,dy),off=offset*Math.sin(Math.PI*t);
 if(n>.01&&n<1000){q[0]-=dy/n*off;q[1]+=dx/n*off;}return q;
}
const routeGeometry=new WeakMap();
function routeSamples(a,b,count){
 let byFrom=routeGeometry.get(b);if(!byFrom)routeGeometry.set(b,byFrom=new WeakMap());let byCount=byFrom.get(a);if(!byCount)byFrom.set(a,byCount=new Map());
 if(!byCount.has(count)){const av=globePoint(a),bv=globePoint(b);byCount.set(count,{av,bv,points:Array.from({length:count+1},(_,j)=>routeVectors(av,bv,j/count)),arrow:[routeVectors(av,bv,.5),routeVectors(av,bv,.515)]});}
 return byCount.get(count);
}
function routeArrow(ctx,project,av,bv,extent,W,H,color,arrow){
 if(extent<.55)return;
 const q=routePoint(project,av,bv,.5,3.5,arrow?.[0]),r=routePoint(project,av,bv,.515,3.5,arrow?.[1]);
 const dx=r[0]-q[0],dy=r[1]-q[1],n=Math.hypot(dx,dy);if(q[2]<0||q[0]<10||q[0]>W-10||q[1]<10||q[1]>H-10||n<.01||n>W*.4)return;
 ctx.save();ctx.translate(q[0],q[1]);ctx.rotate(Math.atan2(dy,dx));ctx.beginPath();ctx.moveTo(5,0);ctx.lineTo(-4,-3.6);ctx.lineTo(-2,0);ctx.lineTo(-4,3.6);ctx.closePath();ctx.fillStyle=color;ctx.fill();ctx.restore();
}
const geographyIndex=new WeakMap(),geographyVectors=new WeakMap();
const geoBand=lat=>clamp(Math.floor((lat+90)/10),0,17);
function geographicRows(rows,lat,reach){
 if(reach>=180)return rows;
 const first=geoBand(lat-reach),last=geoBand(lat+reach);
 if(last-first>=15)return rows;
 const prior=geographyIndex.get(rows);
 if(prior&&prior.first===first&&prior.last===last)return prior.selected;
 // Camera motion often stays in the same latitude bands. Keep one ordered selection per layer.
 const selected=rows.filter(([box])=>geoBand(box[1])<=last&&geoBand(box[3])>=first);
 geographyIndex.set(rows,{first,last,selected});
 return selected;
}
function geographicVectors(points,R){
 let levels=geographyVectors.get(points);
 if(!levels){
  levels={full:points.map(([lon,lat])=>v3(lat,lon))};
  geographyVectors.set(points,levels);
 }
 // Orthographic projection cannot expand a 3D chord by more than R.
 // Keep every segment endpoint and limit skipped detail to a quarter pixel.
 if(!R||R>2000||points.length<16)return levels.full;
 const radius=R<=500?500:2000;
 if(!levels[radius]){
  let last=levels.full[0];
  const limit=(.25/radius)**2;
  levels[radius]=levels.full.filter((v,i)=>{
   if(i&&i<points.length-1&&(v[0]-last[0])**2+(v[1]-last[1])**2+(v[2]-last[2])**2<limit)return false;
   last=v;
   return true;
  });
 }
 return levels[radius];
}
let globeGrid;
function globeGridVectors(){return globeGrid??=Array.from({length:5},(_,i)=>Array.from({length:121},(_,j)=>v3(-60+i*30,-180+j*3))).concat(Array.from({length:12},(_,i)=>Array.from({length:61},(_,j)=>v3(-90+j*3,-180+i*30))))}
function geographyPen(s,ctx,project,R,flat){
 const W=s.width,H=s.height,zoom=flat?1:s.zoom;
 const reach=flat||zoom<2?180:deg(Math.asin(clamp(Math.hypot(W/2,H/2)/R,0,1)))+5;
 const margin=reach/Math.max(.09,Math.cos(rad(Math.min(89.9,Math.abs(s.lat)+reach))));
 const near=([x0,y0,x1,y1])=>{
  if(y1<s.lat-reach||y0>s.lat+reach)return false;
  if(reach>=90)return true;
  const mid=(x0+x1)/2,d=Math.abs(((mid-s.lon+540)%360+360)%360-180);
  return d<margin+(x1-x0)/2;
 };
 return (rows,color,width,minExtent=0,dash=[])=>{
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();
  for(const [box,points] of geographicRows(rows,s.lat,reach)){
   if(Math.max(box[2]-box[0],box[3]-box[1])<minExtent||!near(box))continue;
   const vectors=geographicVectors(points,!flat&&rows===TERRAIN_COUNTRY_LINES?R:0);
   if(!flat&&project.trace){project.trace(vectors);continue}
   let prior=null;for(const vector of vectors){
    const p=project(vector);if(p[2]<0){prior=null;continue}
    if(prior&&(!flat||Math.abs(p[0]-prior[0])<W*.48))ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prior=p;
   }
  }ctx.stroke();
 };
}
function drawOffshore(s,ctx,project,R,active){
 const draw=geographyPen(s,ctx,project,R,false);
 ctx.save();
 ctx.lineCap='round';
 draw(TERRAIN_ISLAND_LINES,active?'#6fdccb':'#86acc6',1.45);
 draw(TERRAIN_REEF_LINES,active?'#68cabb9c':'#739db57a',.9,0,[1,2]);
 ctx.restore();
}
function drawGeography(s,ctx,project,R,flat=false){
 const zoom=flat?1:s.zoom,draw=geographyPen(s,ctx,project,R,flat);
 // Keep regional linework light and geographically grounded.
 if(!flat&&zoom>=3)draw(TERRAIN_RIVER_LINES,'#5da7b49c',.85,zoom>=12?0:.05);
 if(!flat&&zoom>=3)draw(TERRAIN_PROVINCE_LINES,'#cccfba65',.65,zoom<8?.06:0);
 ctx.save();
 ctx.lineCap='round';
 const border='#e8dfbda8',width=flat?.65:1;
 draw(TERRAIN_COUNTRY_LINES,border,width);
 draw(TERRAIN_SEA_LINES,border,width);
 // Keep islands visible below pixel scale. Reefs and banks have no land fill.
 draw(TERRAIN_ISLAND_LINES,'#c1debbdb',flat?.8:1.25);
 draw(TERRAIN_REEF_LINES,'#9cc9d89c',flat?.6:.9,0,[1,2]);
 draw(TERRAIN_REGION_LINES,border,width,0,[3,2]);
 draw(TERRAIN_CEASE_LINES,'#f4dfb8d9',width,0,[5,2,1,2]);
 // Reserve dispute labels for regional inspection (about 12 degrees or less across the short edge).
 const north=project(v3(35,75)),south=project(v3(34,75));
 const pixels=Math.hypot(north[0]-south[0],north[1]-south[1]);
 if(!flat&&north[2]>.5&&pixels>=Math.max(35,Math.min(s.width,s.height)/12)){
  ctx.setLineDash([]);ctx.lineWidth=3;ctx.strokeStyle='#04142fb8';ctx.fillStyle='#efe5cc';
  ctx.font='11px system-ui,sans-serif';ctx.textAlign='center';
  const captions=[];
  function caption(lon,lat,text,offset=0){
   const [x,y,z]=project(v3(lat,lon));
   const half=ctx.measureText(text).width/2+2,base=y+offset;
   if(z<.5||x<half||x>s.width-half||base<12||base>s.height-3)return;
   if(captions.some(p=>Math.abs(p.y-base)<14&&Math.abs(p.x-x)<p.half+half))return;
   captions.push({x,y:base,half});
   ctx.strokeText(text,x,base);ctx.fillText(text,x,base);
  }
  caption(74.4,33.85,'克什米尔',4);
  caption(75.21,34.645,'印巴停火线');
  caption(74.7,35.65,'（巴基斯坦实际控制区）');
  caption(76.8,33.15,'（印度实际控制区）',6);
 }
 ctx.restore();
}
function drawTransportGlyph(ctx,mode,x,y,facing=1){
 ctx.save();ctx.translate(x,y);
 ctx.shadowColor='#cce8b3';ctx.shadowBlur=8;ctx.fillStyle='#153947';ctx.strokeStyle='#e7ebba';ctx.lineWidth=1.15;
 ctx.beginPath();ctx.arc(0,0,17,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;
 // Flip only horizontally; the roof, deck, wheels and wings stay readable.
 ctx.scale(facing<0?-1:1,1);
 ctx.lineWidth=1;ctx.lineJoin='round';ctx.lineCap='round';ctx.fillStyle='#f9edc3';ctx.strokeStyle='#f9edc3';
 function polygon(points){ctx.beginPath();points.forEach(([a,b],i)=>i?ctx.lineTo(a,b):ctx.moveTo(a,b));ctx.closePath();ctx.fill();}
 function windowBar(a,b,w,h){ctx.fillStyle='#265562';ctx.fillRect(a,b,w,h);ctx.fillStyle='#f9edc3';}
 if(mode==='plane'){
  // Side silhouette: forward cockpit, elevated tail, swept wing below.
  polygon([[-14,-9],[-10,-9],[-5,-3],[7,-3],[14,0],[12,3],[-1,4],[-7,10],[-11,10],[-6,4],[-12,3],[-15,0],[-10,-2]]);
  polygon([[-1,-3],[-6,-8],[-3,-8],[4,-3]]);windowBar(7,-1,3,2);
 }else if(mode==='ferry'){
  polygon([[-13,-2],[14,-4],[9,5],[-10,5],[-13,2]]);
  ctx.fillRect(-9,-8,14,6);ctx.fillRect(-5,-11,5,3);windowBar(-7,-7,4,3);windowBar(0,-7,4,3);
  ctx.strokeStyle='#9cd6cb';for(let j of [-7,3]){ctx.beginPath();ctx.moveTo(j,8);ctx.quadraticCurveTo(j+3,10,j+6,8);ctx.stroke();}
 }else if(mode==='car'){
  polygon([[-13,-3],[-9,-4],[-5,-9],[4,-9],[9,-4],[14,-2],[14,5],[-13,5]]);
  windowBar(-5,-7,4,4);windowBar(1,-7,4,4);
  for(const x of [-8,8]){ctx.beginPath();ctx.arc(x,6,3,0,Math.PI*2);ctx.fillStyle='#153947';ctx.fill();ctx.stroke();}
 }else if(mode==='walk'){
  ctx.beginPath();ctx.arc(2,-9,3,0,Math.PI*2);ctx.fill();
  ctx.lineWidth=2.6;ctx.beginPath();ctx.moveTo(-7,1);ctx.lineTo(-2,-5);ctx.lineTo(1,-4);ctx.lineTo(7,0);
  ctx.moveTo(0,-4);ctx.lineTo(-2,3);ctx.lineTo(-8,10);ctx.moveTo(-2,3);ctx.lineTo(4,5);ctx.lineTo(6,11);ctx.stroke();
 }else if(mode==='highspeed'||mode==='shinkansen'){
  const long=mode==='shinkansen';ctx.beginPath();ctx.moveTo(-14,-6);ctx.lineTo(long?1:6,-6);ctx.quadraticCurveTo(long?5:12,-5,14,3);ctx.lineTo(13,6);ctx.lineTo(-14,6);ctx.closePath();ctx.fill();
  windowBar(-11,-4,4,3);windowBar(-5,-4,4,3);windowBar(1,-4,long?3:5,3);ctx.fillStyle=long?'#62b6d2':'#c8877b';ctx.fillRect(-13,1,long?23:20,2);
 }else if(mode==='metro'||mode==='train'){
  ctx.beginPath();ctx.moveTo(-12,-7);ctx.lineTo(8,-7);ctx.quadraticCurveTo(13,-6,14,-1);ctx.lineTo(13,6);ctx.lineTo(-12,6);ctx.quadraticCurveTo(-14,6,-14,4);ctx.lineTo(-14,-5);ctx.quadraticCurveTo(-14,-7,-12,-7);ctx.fill();
  windowBar(-10,-5,5,4);windowBar(-3,-5,5,4);windowBar(7,-5,4,5);windowBar(11,2,2,2);
  // Delineate the forward cab rather than mirror a symmetric box.
  ctx.strokeStyle='#265562';ctx.beginPath();ctx.moveTo(5,-6);ctx.lineTo(5,5);ctx.stroke();
  ctx.fillStyle=mode==='metro'?'#65c5ad':'#c8877b';ctx.fillRect(-12,1,24,2);
  ctx.fillStyle='#f9edc3';ctx.beginPath();ctx.arc(-8,8,2,0,Math.PI*2);ctx.arc(8,8,2,0,Math.PI*2);ctx.fill();
  if(mode==='train'){ctx.fillRect(6,-10,4,3);}
 }else {ctx.beginPath();ctx.arc(0,0,4.2,0,Math.PI*2);ctx.fill();}
 ctx.restore();
}
function drawMovingTransport(s,ctx,project){
 const leg=currentLeg(s);if(!leg||!s.flightPoint)return;
 const q=clamp(s.routeProgress??0,0,1),av=globePoint(leg.from),bv=globePoint(leg.to);
 const p=routePoint(project,av,bv,q);
 // Compare the local projected route tangent, not camera movement. Hysteresis
 // prevents numerical noise from flipping the icon on nearly vertical legs.
 const before=project(globeCameraMix(av,bv,Math.max(0,q-.008))),after=project(globeCameraMix(av,bv,Math.min(1,q+.008)));
 const dx=after[0]-before[0],dy=after[1]-before[1],length=Math.hypot(dx,dy);
 if(Math.abs(dx)>Math.max(.05,length*.12))s.transportFacing=dx<0?-1:1;
 else if(!s.transportFacing)s.transportFacing=dx<0?-1:1;
 if(p[2]>.01&&p[0]>=0&&p[0]<=s.width&&p[1]>=0&&p[1]<=s.height)drawTransportGlyph(ctx,leg.mode,p[0],p[1],s.transportFacing);
}
function globeExportPlan(s,fps){
 const phases=s.client.plan(s,0),duration=phases.reduce((n,p)=>n+p.ms,0)+1000;
 return {phases,total:Math.ceil(duration*fps/1000)};
}
function globeExportLength({width,height,logicalWidth,fps}){
 const s=footprintState;if(!s?.client||!s.f.stops.length)return 0;
 return globeExportPlan({...s,...s.client.initial,exporting:true,width:logicalWidth,height:height*logicalWidth/width},fps).total/fps;
}
// Export uses a separate camera and clock, but the same terrain and painter.
async function exportGlobeFrames({width,height,logicalWidth,fps,signal,onFrame,compose,waitForTerrain,lane,segment}){
 const live=footprintState;if(!live?.client||!live.f.stops.length||globeExporting)throw Error('当前没有可导出的足迹');
 if(typeof TERRAIN_HIRES_INDEX==='undefined'||!Object.values(TERRAIN_HIRES_INDEX).some(name=>name.startsWith('r')))throw Error('高清地形索引加载失败，请刷新重试');
 const take=()=>signal.throwIfAborted();
 const wait=async(test,message)=>{
  const until=performance.now()+TERRAIN_WAIT_MS+2000;
  while(!test()){
   take();if(performance.now()>until)throw Error(message);
   if(waitForTerrain)await waitForTerrain();
   else await new Promise(r=>setTimeout(r,25));
  }
  take();
 };
 const stage=document.createElement('div'),canvas=document.createElement('canvas'),out=document.createElement('canvas'),background=document.createElement('canvas');
 stage.append(canvas);canvas.width=out.width=background.width=width;canvas.height=out.height=background.height=height;
 const renderScale=width/logicalWidth,W=logicalWidth,H=height/renderScale,ctx=canvas.getContext('2d'),output=out.getContext('2d',{alpha:false});
 if(!ctx||!output){canvas.width=canvas.height=out.width=out.height=background.width=background.height=1;throw Error('设备无法分配所选尺寸的画布');}
 ctx.setTransform(renderScale,0,0,renderScale,0,0);
 const s={...live,...live.client.initial,canvas,ctx,width:W,height:H,renderScale,exporting:true,controls:[],earthLayers:null,
  index:0,showAll:false,mode:'sphere',play:true,player:null,preview:null,anim:null,flightPoint:null,
  cameraPhase:null,cameraChapter:null,terrainWaiting:false,markers:[],pastMarkers:[],lighting:null,routeProgress:1};
 let frozen,yieldChannel;
 // Yield to input without relying on timers throttled in hidden tabs.
 function yieldToBrowser(){
  if(globalThis.scheduler?.yield)return globalThis.scheduler.yield();
  yieldChannel??=new MessageChannel();
  return new Promise(resolve=>{
   yieldChannel.port1.onmessage=resolve;
   yieldChannel.port2.postMessage(null);
  });
 }
 pausePlayback();cancelGlobeFrame();globeExporting=true;
 try{
  take();
  if(live.earthLayers){
   frozen=document.createElement('canvas');frozen.width=live.canvas.width;frozen.height=live.canvas.height;
   frozen.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
   frozen.setAttribute('aria-hidden','true');
   const f=frozen.getContext('2d');f.drawImage(live.earthLayers.backdrop,0,0,frozen.width,frozen.height);
   f.drawImage(live.earthLayers.surface,0,0,frozen.width,frozen.height);
   live.canvas.parentNode.insertBefore(frozen,live.canvas);
  }
  removeEarthLayers(live);
  await wait(()=>earthReady()||terrainBaseFailed,'基础地形加载超时');
  if(terrainBaseFailed&&!earthReady())throw Error('基础地形加载失败');
  if(s.client.lit)await wait(()=>s.client.paint.regionsReady?.(),'点亮边界加载超时');
  // The actual WebGL viewport must support the requested raster, not an upscaled preview.
  const surface=prepareEarth();
  if(surface){surface.last=null;surface.atlasKey=null;}
  if(surface?.g){const [maxW,maxH]=surface.g.getParameter(surface.g.MAX_VIEWPORT_DIMS);
   if(width>maxW||height>maxH)throw Error('当前 GPU 不支持此导出尺寸');}
  const {phases,total}=globeExportPlan(s,fps);
  s.player={phases,step:0,started:0,clock:0,renderAt:null};
  enterGlobePhase(s,0);
  // The full-screen CSS background is invariant across frames.
  const bg=background.getContext('2d',{alpha:false});
  bg.setTransform(renderScale,0,0,renderScale,0,0);
  const sky=bg.createLinearGradient(0,0,W,H);sky.addColorStop(0,'#0b2031');sky.addColorStop(.62,'#030913');sky.addColorStop(1,'#091727');
  bg.fillStyle=sky;bg.fillRect(0,0,W,H);
  const glow=bg.createRadialGradient(W*.38,H*.38,0,W*.38,H*.38,Math.hypot(W,H)*.58);
  glow.addColorStop(0,'#133e5488');glow.addColorStop(1,'#133e5400');bg.fillStyle=glow;bg.fillRect(0,0,W,H);
  for(const [dx,dy,x,y,r,color] of [[103,87,.18,.32,1,'#b5ebef99'],[173,197,.65,.73,1.3,'#f7d89399'],[71,115,.26,.84,1,'#cee4ff99'],[43,39,.58,.1,.9,'#a7c7ff55']]){
   bg.fillStyle=color;
   for(let px=dx*x;px<W;px+=dx)for(let py=dy*y;py<H;py+=dy){bg.beginPath();bg.arc(px,py,r,0,Math.PI*2);bg.fill();}
  }
  let rendered;
  segment?.begin(total);
  for(let i=0;i<total;i++){
   // Each offline process visits its own GOPs. The loop below still advances
   // through every camera phase boundary when jumping to the next GOP.
   if(segment&&Math.floor(i/segment.block)%segment.count!==segment.id)continue;
   take();const t=i*1000/fps;
   // Visit every phase boundary, even when it falls between video frames.
   while(s.play&&s.player){
    const player=s.player,p=player.phases[player.step],boundary=player.started+p.ms,at=Math.min(t,boundary);
    await wait(()=>{stepGlobePlayer(s,at);return !s.terrainWaiting;},'高清地形加载超时');
    if(at>=t)break;
   }
   await wait(()=>cameraTerrainReady(s,s),'高清地形加载超时');
   const scene=[s.lat,s.lon,s.zoom,s.index,s.showAll,s.cameraPhase,s.routeProgress,!!s.flightPoint,terrainRevision].join(',');
   // Each offline renderer advances the same terrain atlas in the same order.
   // Only the owner of the frame paints overlays and submits it for encoding.
   if(lane!==undefined&&i%2!==lane){
    if(scene!==rendered)drawEarth(s,Math.min(W*.414,H*.43)*s.zoom,W/2,H/2-3,null,true,true);
    if(i%4===0)await yieldToBrowser();
    continue;
   }
   if(scene!==rendered){
    drawGlobe(s);
    if(surface?.g&&(surface.g.isContextLost()||surface.g.drawingBufferWidth!==width||surface.g.drawingBufferHeight!==height))throw Error('GPU 未完成原始尺寸渲染，请降低分辨率后重试');
    rendered=scene;
    if(compose)compose(background,s.earthLayers,canvas,surface);
    else{
     output.setTransform(renderScale,0,0,renderScale,0,0);
     output.drawImage(background,0,0,W,H);
     if(s.earthLayers){output.drawImage(s.earthLayers.backdrop,0,0,W,H);output.drawImage(s.earthLayers.surface,0,0,W,H);}
     output.drawImage(canvas,0,0,W,H);
    }
   }
   await onFrame(out,i,total);take();
   // Let cancel, progress and input events run even when the encoder is fast.
   if(i%4===0)await yieldToBrowser();
  }
 }finally{
  yieldChannel?.port1.close();yieldChannel?.port2.close();
  removeEarthLayers(s);canvas.width=canvas.height=out.width=out.height=background.width=background.height=1;
  if(frozen){frozen.remove();frozen.width=frozen.height=1;}
  pinnedTerrain.clear();releaseHires();if(earthSurface){earthSurface.last=null;earthSurface.atlasKey=null;}
  globeExporting=false;if(footprintState===live){live.fit();live.forceFrame=true;requestGlobeFrame();}
 }
}

function drawGlobe(s){
 if(s.mode==='flat'){drawFlatGlobe(s);return;}
 const {ctx,w=0}=s,W=s.width,H=s.height;if(!W||!H||!ctx)return;
 // Direct drag/zoom and programmatic seeking retain the previous complete
 // bitmap until the requested local terrain is ready; new pointer positions
 // are still accepted, and image completion repaints the latest camera.
 if(!s.play&&!cameraTerrainReady(s,s))return;
 let R=Math.min(W*.414,H*.43)*s.zoom,cx=W/2,cy=H/2-3,L=rad(s.lon),B=rad(s.lat),sinL=Math.sin(L),cosL=Math.cos(L),sinB=Math.sin(B),cosB=Math.cos(B);
 function project(v,out=[]){let x=v[0],y=v[1],z=v[2],h=-x*sinL+z*cosL,d=x*cosL*cosB+y*sinB+z*sinL*cosB,vert=-x*cosL*sinB+y*cosB-z*sinL*sinB;out[0]=cx+R*h;out[1]=cy-R*vert;out[2]=d;return out}
 if(ctx.traceGlobeLine)project.trace=vectors=>ctx.traceGlobeLine(vectors,cx,cy,R,sinL,cosL,sinB,cosB);
 ctx.clearRect(0,0,W,H);const back=earthBackdrop(s);if(back!==ctx)back.clearRect(0,0,W,H);
 if(!s.client||R<Math.hypot(cx,H-cy)){
 const glow=back.createRadialGradient(cx,cy,R*.82,cx,cy,R*1.15);glow.addColorStop(0,'rgba(75,178,180,.21)');glow.addColorStop(.64,'rgba(45,133,145,.06)');glow.addColorStop(1,'rgba(25,84,93,0)');back.fillStyle=glow;back.fillRect(0,0,W,H);
 back.beginPath();back.arc(cx,cy,R,0,Math.PI*2);let g=back.createRadialGradient(cx-R*.37,cy-R*.4,R*.05,cx,cy,R);g.addColorStop(0,'#1a4750');g.addColorStop(.7,'#102d38');g.addColorStop(1,'#0b202e');back.fillStyle=g;back.fill();back.strokeStyle='#4b9ba0';back.lineWidth=1.3;back.stroke();
 }
 ctx.save();
 if(!s.client||R<Math.hypot(cx,H-cy)){ctx.beginPath();ctx.arc(cx,cy,R,0,Math.PI*2);ctx.clip()}
 drawEarth(s,R,cx,cy,null,Boolean(s.earthLayers));
 function gridPath(points){ctx.beginPath();let last=false;for(let v of points){let q=project(v);if(q[2]<0){last=false;continue}if(last)ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);last=true}ctx.stroke()}
 ctx.strokeStyle='#7ed9cf25';ctx.lineWidth=.6;
 if(!s.client)for(const path of globeGridVectors())gridPath(path);
 ctx.globalAlpha=1;drawGeography(s,ctx,project,R);
 s.client?.shade(ctx,cx,cy,R,s);
 if(s.client?.paint){s.client.paint(s,ctx,project,R);ctx.restore();return}
 if(!s.f.stops.length){ctx.restore();return;}
 let end=s.showAll?s.f.stops.length-1:s.index;
 let start=0;
 for(let i=start+1;i<=end;i++){
  let a=s.f.stops[i-1],b=s.f.stops[i];if(a.id===b.id||s.f.real&&!b.connectFromPrevious||(a.tripId&&b.tripId&&a.tripId!==b.tripId))continue;const {av,bv,points,arrow}=routeSamples(a,b,60);let prior=false;ctx.beginPath();for(let j=0;j<=60*(i===s.index&&!s.showAll?(s.routeProgress??1):1);j++){let p=routePoint(project,av,bv,j/60,3.5,points[j]);if(p[2]<0){prior=false;continue}if(prior)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prior=true}ctx.strokeStyle=b.confirmed?'#c9efc6eb':'#e5bf7d9e';ctx.lineWidth=i===s.index&&!s.showAll?2.5:1.4;ctx.setLineDash(b.confirmed?[]:[4,4]);if(i===s.index&&!s.showAll){ctx.shadowColor='#9fded0';ctx.shadowBlur=10}ctx.stroke();ctx.shadowBlur=0;routeArrow(ctx,project,av,bv,i===s.index&&!s.showAll?(s.routeProgress??1):1,W,H,'#d7efc9',arrow);
 }
 ctx.setLineDash([]);
 drawCancelLines(s,ctx,v=>project(v),false);
 ctx.restore();
 let stops=s.f.stops,done=new Map();let arrived=!s.flightPoint||s.routeProgress>=.98;for(let i=start;i<=end;i++){if(i===s.index&&!arrived)continue;done.set(stops[i].id,i);}if(arrived)done.set(stops[s.index].id,s.index);s.markers=[];
 let labelBoxes=[];let ordered=[...done.values()].sort((a,b)=>(stops[b].id===stops[s.index].id?1:0)-(stops[a].id===stops[s.index].id?1:0));for(let i of ordered){let p=project(v3(stops[i].lat,stops[i].lon));if(p[2]<.02||p[0]<6||p[0]>W-6||p[1]<6||p[1]>H-6)continue;let selected=stops[i].id===stops[s.index].id;ctx.fillStyle=selected?'#f0e2a8':'#b9e8c3';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=selected?15:6;ctx.beginPath();drawPlaceMarker(ctx,p,selected,stops[i].kind);ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle=selected?'#e7d99488':'#97d8c257';ctx.lineWidth=1;ctx.beginPath();ctx.arc(p[0],p[1],selected?12:7,0,Math.PI*2);ctx.stroke();s.markers.push({x:p[0],y:p[1],index:i});ctx.font=(selected?'600 14px':'500 12px')+' system-ui,sans-serif';let txt=stops[i].name,tw=ctx.measureText(txt).width;let candidates=[[p[0]+10,p[1]-10],[p[0]-tw-10,p[1]-10],[p[0]+10,p[1]+13],[p[0]-tw-10,p[1]+13]];for(let [x,y] of candidates){let xx=clamp(x,4,W-tw-7),yy=clamp(y,15,H-5),box={x:xx-3,y:yy-15,r:xx+tw+3,b:yy+3};if(labelBoxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;labelBoxes.push(box);ctx.strokeStyle='#0c2431';ctx.lineWidth=4;ctx.strokeText(txt,xx,yy);ctx.fillStyle=selected?'#fff1c8':'#d7f0da';ctx.fillText(txt,xx,yy);break}}
 drawCancelMarks(s,ctx,v=>project(v),labelBoxes);
 drawMovingTransport(s,ctx,project);
}
document.addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;let s=footprintState;
 if(b.hasAttribute('data-globe-index')&&s){stopPlayback();setGlobeIndex(Number(b.dataset.globeIndex),true)}
 else if(b.hasAttribute('data-cancel-toggle')&&s){s.cancelVisible=!s.cancelVisible;b.setAttribute('aria-pressed',String(s.cancelVisible));b.textContent=s.cancelVisible?'隐藏取消计划':'显示取消计划';drawGlobe(s)}
 else if(b.hasAttribute('data-cancel-focus')&&s){stopPlayback();let p=s.f.canceled[Number(b.dataset.cancelFocus)];if(p){s.showAll=true;s.cancelVisible=true;s.anim=null;if(s.mode!=='flat'){s.lon=p.to.lon;s.lat=p.to.lat;s.zoom=1}updateGlobeUI(s);drawGlobe(s);let t=document.querySelector('[data-cancel-toggle]');if(t){t.setAttribute('aria-pressed','true');t.textContent='隐藏取消计划'}s.canvas.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}}
 else if(b.hasAttribute('data-cancel-evidence')&&s){let p=s.f.canceled[Number(b.dataset.cancelEvidence)];if(p)showCancelEvidence(p)}
 else if(b.hasAttribute('data-globe-mode')&&s){stopPlayback();globeSetMode(s,b.dataset.globeMode);if(s.mode==='flat'){s.showAll=true;updateGlobeUI(s)}else{if(s.showAll)s.zoom=1;else Object.assign(s,globeClose(s,s.index));}drawGlobe(s)}
 else if(b.hasAttribute('data-globe-zoom')&&s){if(s.mode==='flat')return;stopPlayback();s.zoom=clamp(s.zoom*Math.pow(1.2,Number(b.dataset.globeZoom)),.76,GLOBE_MAX_ZOOM);drawGlobe(s)}
 else if(b.hasAttribute('data-globe-all')&&s){stopPlayback();s.showAll=true;s.zoom=1;updateGlobeUI(s);drawGlobe(s)}
 else if(b.hasAttribute('data-globe-source')&&s){let p=s.f.stops[s.index];modal('地点依据 · '+p.name,'<div class="detail-box"><small>'+(s.f.real?'真实记录 · ':'虚构来源 · ')+globeEsc(p.dateLabel||p.date)+'</small><strong>'+globeEsc(p.name)+' · '+globeEsc(p.country)+'</strong><p>'+globeEsc(p.source)+'｜'+globeEsc(p.evidence)+'</p><p>固定城市坐标：'+p.lat.toFixed(3)+', '+p.lon.toFixed(3)+'</p></div><p>'+(s.f.real?'据原始复盘明确到达陈述，路径：'+globeEsc(p.path||''):'正式版链接至原始行程、照片或明确地点记录。此处没有访问真实数据。')+'</p>')}
 else if(b.hasAttribute('data-footprint-export')){let f=makeFootprint(year),url=URL.createObjectURL(new Blob([JSON.stringify(f,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='Ledger-'+year+'-年度足迹-'+(f.real?'私有真实数据':'样稿')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
 else if(b.hasAttribute('data-footprint-review')){let f=makeFootprint(year);modal('未绘制的地点记录','<p>未匹配或没有可靠地点证据的记录，不会点亮城市。</p>'+f.rejected.map(r=>'<div class="detail-box"><small>'+r.date+' · '+globeEsc(r.source)+'</small><p>'+globeEsc(r.reason)+'</p></div>').join('')+'<p class="use-note">对同日同城市的 '+f.duplicates+' 条重复记录去重。</p>')}
 else if(b.hasAttribute('data-footprint-rules'))modal('确定性年度足迹流程','<ol><li>读取明确有日期与城市的旅行档案、行程凭证以及带地点证据的照片。</li><li>固定地名映射表转换为城市坐标，无法匹配的记录进入待确认清单。</li><li>日期排序、同日同城去重，已确认连接、仅知实际起终点的连接、已取消计划分别标识，取消计划不进入实际统计。</li><li>导出足迹 JSON，网页按日期播放。</li></ol><p>不通过 AI 进行地点猜测；不将币种、线上交易、IP 或缺失信息推断为旅行事实。真实模式只读取实际到达陈述或已人工核对的私有结构化记录；不连接无确切路线的不同旅行。</p>');
});

document.addEventListener('visibilitychange',()=>{if(document.hidden)pausePlayback();});
