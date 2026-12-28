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
let globeRenderFrame=0;
function disposeGlobe(){if(footprintState){cancelAnimationFrame(globeRenderFrame);footprintState.resize?.disconnect();footprintState=null}}
const rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI;
const v3=(lat,lon)=>[Math.cos(rad(lat))*Math.cos(rad(lon)),Math.sin(rad(lat)),Math.cos(rad(lat))*Math.sin(rad(lon))];
// Orthographic projection with the geographic Natural Earth mask. Shader lighting
// is illustrative, not satellite imagery. No network request or geolocation.
const earthImage=new Image(),terrainImage=new Image();
const reliefTiles=new Map();let reliefClock=0;
terrainImage.onload=()=>{earthSurface=null;earthHighSurface=null;if(footprintState)requestGlobeFrame()};
terrainImage.src=TERRAIN_GLOBAL;
let earthSurface,earthHighSurface,earthFailed=false;
const earthTiles=new Map();let earthTileClock=0;
earthImage.onload=()=>{if(footprintState)drawGlobe(footprintState)};
earthImage.onerror=()=>{earthFailed=true;if(footprintState)drawGlobe(footprintState)};
earthImage.src=EARTH_LAND_MASK;
const reducedGlobe=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
const mapMoving=s=>Boolean(s.anim||s.drag||s.play&&(!["hold","overviewHold"].includes(s.cameraPhase)||reducedGlobe()));
const earthReady=()=>earthImage.complete&&earthImage.naturalWidth>0&&terrainImage.complete&&terrainImage.naturalWidth>0;
function earthGPU(){
 const c=document.createElement('canvas'),g=c.getContext('webgl',{alpha:true,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:false});
 if(!g)return null;
 const compile=(kind,src)=>{const a=g.createShader(kind);g.shaderSource(a,src);g.compileShader(a);if(!g.getShaderParameter(a,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(a));return a};
 const p=g.createProgram();
 g.attachShader(p,compile(g.VERTEX_SHADER,'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}'));
 g.attachShader(p,compile(g.FRAGMENT_SHADER,`
 precision highp float;uniform sampler2D mask;uniform vec2 size,center,geo;
 uniform float radius,flat;uniform vec4 rect;
 const float PI=3.141592653589793;
 void main(){
  vec2 xy=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
  vec2 uv;float depth=1.;vec2 q=vec2(0.);
  if(flat>0.5){uv=(xy-rect.xy)/rect.zw;if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;uv.x=fract(uv.x+geo.x/(2.*PI)+1.);}
  else{
   q=vec2(xy.x-center.x,center.y-xy.y)/radius;
   float z=1.-dot(q,q);if(z<0.)discard;depth=sqrt(z);
   float L=geo.x,B=geo.y,sl=sin(L),cl=cos(L),sb=sin(B),cb=cos(B);
   vec3 w=vec3(-q.x*sl-q.y*cl*sb+depth*cl*cb,q.y*cb+depth*sb,q.x*cl-q.y*sl*sb+depth*sl*cb);
   uv=vec2((atan(w.z,w.x)+PI)/(2.*PI),.5-asin(clamp(w.y,-1.,1.))/PI);
  }
  vec3 color=texture2D(mask,uv).rgb;
  if(flat<.5){float light=.79+.21*max(0.,dot(vec3(q,depth),normalize(vec3(-.35,.45,.82))));color*=light;color+=vec3(.02,.07,.095)*pow(1.-depth,3.);}
  gl_FragColor=vec4(color,1.);
 }`));
 g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));
 g.useProgram(p);const b=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);const a=g.getAttribLocation(p,'pos');g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);g.enableVertexAttribArray(a);
 const tex=g.createTexture();g.bindTexture(g.TEXTURE_2D,tex);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
 let img=terrainImage,max=Math.min(4096,g.getParameter(g.MAX_TEXTURE_SIZE));
 if(max<terrainImage.naturalWidth){img=document.createElement('canvas');img.width=max;img.height=Math.round(max/2);img.getContext('2d').drawImage(terrainImage,0,0,img.width,img.height)}
 g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,img);if(g.getError()!==g.NO_ERROR)throw Error('地理纹理未上传');if(img!==terrainImage){img.width=1;img.height=1;}
 const uni=Object.fromEntries(['size','center','geo','radius','flat','rect'].map(k=>[k,g.getUniformLocation(p,k)]));
 return {canvas:c,g,p,uni};
}
function earthCPU(){
 const c=document.createElement('canvas'),source=document.createElement('canvas');
 source.width=4096;source.height=2048;
 const ctx=source.getContext('2d',{willReadFrequently:true});ctx.drawImage(earthImage,0,0,source.width,source.height);
 const data=ctx.getImageData(0,0,source.width,source.height).data;
 source.width=source.height=1;
 source.width=terrainImage.naturalWidth;source.height=terrainImage.naturalHeight;const rgbCtx=source.getContext('2d',{willReadFrequently:true});rgbCtx.drawImage(terrainImage,0,0);
 const tw=source.width,th=source.height,rgb=rgbCtx.getImageData(0,0,tw,th).data;source.width=source.height=1;
 return {canvas:c,mask:data,mw:4096,mh:2048,rgb,tw,th};
}
function earthLoadTile(i,j){
 const key=i+','+j,source=EARTH_TILES[key];
 if(typeof source==='number')return source;
 let tile=earthTiles.get(key);
 if(tile){tile.used=++earthTileClock;return tile.data?tile:null;}
 tile={used:++earthTileClock};earthTiles.set(key,tile);
 const img=new Image();
 img.onload=()=>{
  const c=document.createElement('canvas');c.width=c.height=2048;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
  const rgba=ctx.getImageData(0,0,2048,2048).data,data=new Uint8Array(2048*2048);for(let n=0;n<data.length;n++)data[n]=rgba[n*4];tile.data=data;c.width=c.height=1;
  while(earthTiles.size>8){const oldest=[...earthTiles].filter(([k,v])=>v.data&&k!==key).sort((a,b)=>a[1].used-b[1].used)[0];if(!oldest)break;earthTiles.delete(oldest[0]);}
  if(earthHighSurface)earthHighSurface.last=null;if(earthSurface)earthSurface.last=null;
  if(footprintState){footprintState.forceFrame=true;requestGlobeFrame();}
 };
 img.onerror=()=>{tile.error=true};img.src=source;return null;
}
function reliefLoadTile(i,j){
 const key=i+','+j,source=TERRAIN_TILES[key];
 let tile=reliefTiles.get(key);if(tile){tile.used=++reliefClock;return tile.data?tile:null;}
 tile={used:++reliefClock};reliefTiles.set(key,tile);const img=new Image();
 img.onload=()=>{
  const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
  tile.w=c.width;tile.h=c.height;tile.data=ctx.getImageData(0,0,c.width,c.height).data;c.width=c.height=1;
  while(reliefTiles.size>8){const oldest=[...reliefTiles].filter(([k,v])=>v.data&&k!==key).sort((a,b)=>a[1].used-b[1].used)[0];if(!oldest)break;reliefTiles.delete(oldest[0]);}
  if(earthHighSurface)earthHighSurface.last=null;if(earthSurface)earthSurface.last=null;
  if(footprintState){footprintState.forceFrame=true;requestGlobeFrame();}
 };img.onerror=()=>{tile.error=true};img.src=source;return null;
}
function reliefSample(a,u,v,out,k,light){
 let data=a.rgb,w=a.tw,h=a.th,x=u*(w-1),y=v*(h-1);
 if(a.reliefRegional){
  const px=clamp(u*10800,0,10799.999),py=clamp(v*5400,0,5399.999),i=Math.floor(px/675),j=Math.floor(py/675),t=a.reliefRegional[j*16+i];
  if(t?.data){data=t.data;w=t.w;h=t.h;x=px-i*675;y=py-j*675;}
 }
 const x0=clamp(Math.floor(x),0,w-1),x1=Math.min(w-1,x0+1),y0=clamp(Math.floor(y),0,h-1),y1=Math.min(h-1,y0+1),fx=x-x0,fy=y-y0;
 for(let c=0;c<3;c++){const read=(X,Y)=>data[(Y*w+X)*4+c];out[k+c]=((read(x0,y0)*(1-fx)+read(x1,y0)*fx)*(1-fy)+(read(x0,y1)*(1-fx)+read(x1,y1)*fx)*fy)*light;}
 // Source relief has 1:50m coastlines; the 1:10m regional mask preserves
 // small islands/coasts without inventing elevation. Leave actual inland lakes.
 if(a.regional){
  const land=earthSample(a,u,v),coloredLand=out[k+1]>out[k+2]-.5;
  if(land<.12&&coloredLand){out[k]=10*light;out[k+1]=39*light;out[k+2]=56*light;}
  else if(land>.88&&!coloredLand){
   const d=.000055,edge=earthSample(a,clamp(u-d,0,1),v)<.3||earthSample(a,clamp(u+d,0,1),v)<.3||earthSample(a,u,clamp(v-d,0,1))<.3||earthSample(a,u,clamp(v+d,0,1))<.3;
   if(edge){out[k]=37*light;out[k+1]=80*light;out[k+2]=70*light;}
  }
 }
}
function earthRegionalTiles(a,s,R,W,H,rect){
 a.regional=null;a.reliefRegional=null;if(rect||s.zoom<4||mapMoving(s))return;
 const radius=deg(Math.asin(clamp(Math.hypot(W/2,H/2)/R,0,.99)))+.2;
 const lat=clamp(s.lat,-89.9,89.9),lon=((s.lon+540)%360+360)%360-180;
 const lonSpan=Math.min(180,radius/Math.max(.05,Math.cos(rad(Math.min(89.9,Math.abs(lat)+radius)))));
 const left=Math.floor((lon+180-lonSpan)/22.5),right=Math.floor((lon+180+lonSpan)/22.5),top=clamp(Math.floor((90-lat-radius)/22.5),0,7),bottom=clamp(Math.floor((90-lat+radius)/22.5),0,7);
 if((right-left+1)*(bottom-top+1)>8)return;
 const slots=Array(128),relief=Array(128);for(let j=top;j<=bottom;j++)for(let n=left;n<=right;n++){const i=(n%16+16)%16;relief[j*16+i]=reliefLoadTile(i,j);if(s.zoom>=8)slots[j*16+i]=earthLoadTile(i,j)}
 a.regional=s.zoom>=8?slots:null;a.reliefRegional=relief;
}
function earthSample(a,u,v){
 if(a.regional){
  const px=clamp(u*32768,0,32767.999),py=clamp(v*16384,0,16383.999),i=Math.floor(px/2048),j=Math.floor(py/2048),t=a.regional[j*16+i];
  if(typeof t==='number')return t;
  if(t?.data){const x=px-i*2048,y=py-j*2048,x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(2047,x0+1),y1=Math.min(2047,y0+1),fx=x-x0,fy=y-y0,d=t.data;return ((d[y0*2048+x0]*(1-fx)+d[y0*2048+x1]*fx)*(1-fy)+(d[y1*2048+x0]*(1-fx)+d[y1*2048+x1]*fx)*fy)/255;}
 }
 let data=a.mask,w=a.mw,h=a.mh,x=u*(w-1),y=v*(h-1);
 const t=a.tile,xx=u*(earthImage.naturalWidth-1),yy=v*(earthImage.naturalHeight-1);
 if(t&&xx>=t.x&&xx<t.x+t.w-1&&yy>=t.y&&yy<t.y+t.h-1){data=t.data;w=t.w;h=t.h;x=xx-t.x;y=yy-t.y}
 const x0=clamp(Math.floor(x),0,w-1),x1=Math.min(w-1,x0+1),y0=clamp(Math.floor(y),0,h-1),y1=Math.min(h-1,y0+1),fx=x-x0,fy=y-y0;
 const read=(x,y)=>data[(y*w+x)*4];
 return ((read(x0,y0)*(1-fx)+read(x1,y0)*fx)*(1-fy)+(read(x0,y1)*(1-fx)+read(x1,y1)*fx)*fy)/255;
}
function earthDetail(a,s,R,W,H,rect){
 if(rect||s.zoom<8||mapMoving(s)){a.tile=null;return;}
 const lat=clamp(s.lat,-89.9,89.9),lon=((s.lon+540)%360+360)%360-180;
 const radius=deg(Math.asin(clamp(Math.hypot(W/2,H/2)/R,0,.99)))+1.5;
 const lonSpan=Math.min(180,radius/Math.max(.05,Math.cos(rad(Math.min(89.9,Math.abs(lat)+radius)))));
 const fw=earthImage.naturalWidth,fh=earthImage.naturalHeight;
 const x=Math.floor((lon+180-lonSpan)/360*fw),y=Math.floor((90-lat-radius)/180*fh),w=Math.ceil(2*lonSpan/360*fw)+3,h=Math.ceil(2*radius/180*fh)+3;
 if(x<0||x+w>fw||y<0||y+h>fh||w*h>1_000_000){a.tile=null;return;}
 if(a.tile&&x>=a.tile.x&&y>=a.tile.y&&x+w<=a.tile.x+a.tile.w&&y+h<=a.tile.y+a.tile.h)return;
 const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(earthImage,x,y,w,h,0,0,w,h);
 a.tile={x,y,w,h,data:ctx.getImageData(0,0,w,h).data};c.width=c.height=1;
}
function drawEarth(s,R,cx,cy,rect=null){
 if(!earthReady())return false;
 if(!earthSurface){try{earthSurface=earthGPU()||earthCPU()}catch{earthSurface=earthCPU()}}
 if(earthSurface.g?.isContextLost())earthSurface=earthCPU();
 const moving=mapMoving(s),a=earthSurface.g&&s.zoom>=4&&!rect&&!moving?(earthHighSurface??=earthCPU()):earthSurface,{canvas:c}=a,W=s.width,H=s.height;
 const scale=Math.min(a.g?(moving?.83:1.6):(moving?.4:1.3),a.g?1200/Math.max(W,H):680/Math.max(W,H));
 const w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale));
 if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
 const sx=w/W,sy=h/H,L=rad(rect?(s.flatCenter||0):s.lon),B=rad(s.lat);
 if(a.g){
  const g=a.g,u=a.uni;g.viewport(0,0,w,h);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.useProgram(a.p);
  g.uniform2f(u.size,w,h);g.uniform2f(u.center,cx*sx,cy*sy);g.uniform2f(u.geo,L,B);g.uniform1f(u.radius,R*sx);g.uniform1f(u.flat,rect?1:0);g.uniform4f(u.rect,rect?rect[0]*sx:0,rect?rect[1]*sy:0,rect?rect[2]*sx:1,rect?rect[3]*sy:1);g.drawArrays(g.TRIANGLE_STRIP,0,4);
 }else{
  const key=[w,h,...[R,cx,cy,L,B].map(x=>Number(x.toFixed(7))),rect,moving].join(',');
  if(a.last!==key){
   a.last=key;earthRegionalTiles(a,s,R,W,H,rect);earthDetail(a,s,R,W,H,rect);const ctx=c.getContext('2d'),image=ctx.createImageData(w,h),out=image.data,{mask,mw,mh}=a,sl=Math.sin(L),cl=Math.cos(L),sb=Math.sin(B),cb=Math.cos(B);
   for(let j=0;j<h;j++){const y=(j+.5)/sy;for(let i=0;i<w;i++){
    const x=(i+.5)/sx;let u,v,light=1;
    if(rect){u=(x-rect[0])/rect[2];v=(y-rect[1])/rect[3];if(u<0||u>1||v<0||v>1)continue;u=(u+L/(2*Math.PI)+1)%1;}
    else{const q=(x-cx)/R,t=(cy-y)/R,z=1-q*q-t*t;if(z<=0)continue;const d=Math.sqrt(z),X=-q*sl-t*cl*sb+d*cl*cb,Y=t*cb+d*sb,Z=q*cl-t*sl*sb+d*sl*cb;u=(Math.atan2(Z,X)+Math.PI)/(2*Math.PI);v=.5-Math.asin(clamp(Y,-1,1))/Math.PI;light=.79+.21*Math.max(0,-q*.35+t*.45+d*.82);}
    const k=(j*w+i)*4;reliefSample(a,u,v,out,k,light);
    out[k+3]=255;
   }}ctx.putImageData(image,0,0);
  }
 }
 s.ctx.drawImage(c,0,0,W,H);return true;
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
 const push=(kind,i,ms,detail={})=>phases.push({kind,i,ms:reduced?(kind==='hold'||kind==='overviewHold'?220:1):ms,...detail});
 push('focus',start,650);push('hold',start,650);
 for(let i=start+1;i<a.length;i++){
  const old=globeChapter(s,i-1),g=globeChapter(s,i),newChapter=old.start!==g.start;
  const connected=!newChapter&&(!s.f.real||a[i].connectFromPrevious===true);
  const distance=deg(globeAngle(globePoint(a[i-1]),globePoint(a[i])));
  if(newChapter){push('overview',i-1,650,{g:old});push('overviewHold',i-1,1000,{g:old});}
  if(connected&&distance>.015){
   const long=distance>26;
   if(long)push('takeoff',i-1,650,{to:i});
   push('fly',i,long?clamp(1700+distance*8,2100,3000):clamp(580+distance*18,650,1100),{from:i-1,long});
   push('focus',i,long?800:480);
  }else if(!connected){push('relocate',i,900);push('focus',i,450)}
  else push('focus',i,500);
  push('hold',i,650);
 }
 const last=a.length-1;push('overview',last,650,{g:globeChapter(s,last)});push('overviewHold',last,1200,{g:globeChapter(s,last)});push('finalZoom',last,900);push('world',last,1);
 return phases;
}
function globeSetMode(s,mode){
 s.mode=mode;s.canvas.closest('.globe-stage').classList.toggle('flat-mode',mode==='flat');s.canvas.closest('.globe-map-panel').classList.toggle('flat-mode',mode==='flat');
 for(let v of document.querySelectorAll('[data-globe-mode]'))v.setAttribute('aria-pressed',String(v.dataset.globeMode===mode));
 el('globeHint').textContent=mode==='flat'?'全球一次展示 · 点击城市查看记录':'拖动旋转 · 点击城市 · 播放年度足迹';
}
const TRANSPORT_LABELS=Object.freeze({highspeed:'高铁',ferry:'轮船',plane:'飞机',metro:'地铁',shinkansen:'新干线',train:'火车'});
function transportName(mode){return Object.hasOwn(TRANSPORT_LABELS,mode)?TRANSPORT_LABELS[mode]:'';}
function currentLeg(s){const p=s.player?.phases[s.player.step];return p?.kind==='fly'?{from:s.f.stops[p.from],to:s.f.stops[p.i],mode:s.f.stops[p.i].transportFromPrevious}:null;}
function globeStatus(s,phase){
 const label={focus:'抵达 · 放大观察',hold:'地点停留',overview:'拉远 · 本段全景',overviewHold:'本段旅行全景',takeoff:'拉远 · 准备跨区域移动',fly:phase.long?'沿地球前进 · 跨区域旅行':'沿地球前进',relocate:'切换下一段行程 · 不绘制未确认连接',finalZoom:'拉远 · 回顾这一年',world:'全年足迹 · 世界地图'}[phase.kind];
 const leg=phase.kind==='fly'?currentLeg(s):phase.kind==='takeoff'?{from:s.f.stops[phase.i],to:s.f.stops[phase.to],mode:s.f.stops[phase.to]?.transportFromPrevious}:null;
 if(leg){const mode=transportName(leg.mode)||'交通方式未记录';el('globeHint').textContent=mode+' · '+leg.from.name+' → '+leg.to.name;}
 else if(label)el('globeHint').textContent=label;
}
function globeTarget(s,p){
 if(p.kind==='overview'||p.kind==='overviewHold')return globeFrame(s,p.g);
 if(p.kind==='focus'||p.kind==='hold'||p.kind==='relocate')return globeClose(s,p.i);
 if(p.kind==='takeoff')return {...globeLatLon(globePoint(s.f.stops[p.i])),zoom:1.45};
 if(p.kind==='finalZoom')return {...globeLatLon(globePoint(s.f.stops[p.i])),zoom:1};
 if(p.kind==='fly'){const near=globeClose(s,p.i);return {lat:near.lat,lon:near.lon,zoom:p.long?1.5:Math.min(near.zoom,globeClose(s,p.from).zoom)}}
 return {lat:s.lat,lon:s.lon,zoom:s.zoom};
}
function enterGlobePhase(s,t){
 const player=s.player,p=player.phases[player.step];if(!p){stopPlayback();return false;}
 player.started=t;player.from={lat:s.lat,lon:s.lon,zoom:s.zoom};player.to=globeTarget(s,p);s.cameraPhase=p.kind;s.cameraChapter=globeChapter(s,p.i);s.showAll=false;
 if(p.kind==='fly'){s.index=p.i;s.routeProgress=0;s.flightPoint=globePoint(s.f.stops[p.from]);}
 else {s.index=p.i;s.routeProgress=1;s.flightPoint=null;}
 if(p.kind==='overviewHold'&&globeFrame(s,p.g).global)globeSetMode(s,'flat');else if(p.kind!=='world')globeSetMode(s,'sphere');updateGlobeUI(s);globeStatus(s,p);
 if(p.kind==='world'){s.showAll=true;s.cameraChapter=null;globeSetMode(s,'flat');updateGlobeUI(s);stopPlayback();el('globeHint').textContent='全年足迹 · 世界地图';return false}
 return true;
}
function stepGlobePlayer(s,t){
 const player=s.player;if(!player)return false;
 const p=player.phases[player.step];if(!p)return false;
 const q=clamp((t-player.started)/p.ms,0,1),ease=q*q*(3-2*q);const a=player.from,b=player.to;
 let loc;
 if(p.kind==='fly'){
  const av=globePoint(s.f.stops[p.from]),bv=globePoint(s.f.stops[p.i]);s.flightPoint=globeCameraMix(av,bv,q);s.routeProgress=q;
  loc=globeLatLon(s.flightPoint);
  // Blend toward the moving point at takeoff and destination framing at arrival.
  if(q<.18)loc=globeLatLon(globeCameraMix(v3(a.lat,a.lon),s.flightPoint,q/.18));
  else if(q>.82)loc=globeLatLon(globeCameraMix(s.flightPoint,v3(b.lat,b.lon),(q-.82)/.18));
 }else loc=p.kind==='hold'||p.kind==='overviewHold'?{lat:b.lat,lon:b.lon}:globeLatLon(globeCameraMix(v3(a.lat,a.lon),v3(b.lat,b.lon),ease));
 s.lat=loc.lat;s.lon=loc.lon;s.zoom=p.kind==='hold'||p.kind==='overviewHold'?b.zoom:Math.exp(Math.log(Math.max(.76,a.zoom))+(Math.log(Math.max(.76,b.zoom))-Math.log(Math.max(.76,a.zoom)))*ease);
 if(q>=1){player.step++;return enterGlobePhase(s,t)}return true;
}
function footprintMarkup(y){
 const f=makeFootprint(y);
 if(!f.stops.length)return '';
 return '<div class="section-title"><h2>年度足迹</h2><span>可旋转地球仪 · '+(f.real?'已明确记录的到访':'虚构示例')+'</span></div><section class="footprint" aria-label="年度足迹地球仪"><div class="globe-head"><div><span class="globe-kicker">WORLD IN MOTION · '+y+'</span><h3>这一年，走过的世界</h3></div><button data-footprint-rules>提取规则</button></div><div class="globe-layout"><div class="globe-map-panel"><div class="globe-toolbar"><div class="globe-mode"><button data-globe-mode="sphere" aria-pressed="true">地球仪</button><button data-globe-mode="flat" aria-pressed="false">世界地图</button></div><div class="globe-zoom"><button data-globe-zoom="-1" aria-label="缩小地球">−</button><button data-globe-zoom="1" aria-label="放大地球">＋</button></div></div><div class="globe-stage"><canvas id="globeCanvas" aria-label="拖动旋转地球，显示旅行示意线路"></canvas></div><div class="globe-hint" id="globeHint">拖动旋转 · 点击城市 · 播放年度足迹</div></div><div class="globe-information"><div class="globe-stats"><div><strong>'+f.cityCount+'</strong><span>记录地点</span></div><div><strong>'+f.countryCount+'</strong><span>国家/地区</span></div><div><strong>'+f.stops.length+'</strong><span>行程节点</span></div></div><div class="globe-current" id="globeCurrent"></div><div class="globe-legend"><span><i></i>有交通记录的连接</span><span><i class="dashed"></i>'+(f.real?'只连接明确起终点':'仅知道前后地点')+'</span><span><i class="canceled-line"></i>计划取消 · 未到访</span><span class="globe-claim-legend"><i></i>中国主张的南海九段线（存在争议）</span></div>'+(f.canceled.length?cancelledMarkup(f):'')+'<div class="globe-source-note">连线及箭头仅示意记录中的出发与到达方向，并非实际飞行或 GPS 轨迹；既往已完成路线始终保留。停留时长未核实，不自动推算。</div></div></div><div class="globe-controls"><button id="globePlay" class="globe-play" aria-label="播放足迹">▶ 播放</button><label for="globeRange" class="sr">足迹时间轴</label><input id="globeRange" type="range" min="0" max="'+(f.stops.length-1)+'" step="1" value="0"><button data-globe-all>全览</button></div><div class="globe-dates"><span>'+globeEsc(f.stops[0].dateLabel||f.stops[0].date)+'</span><span id="globeDate"></span><span>'+globeEsc(f.stops.at(-1).dateLabel||f.stops.at(-1).date)+'</span></div><div id="globeStops" class="globe-stops">'+f.stops.map((s,i)=>'<button data-globe-index="'+i+'"><small>'+globeEsc(s.dateLabel||s.date.slice(5))+'</small><b>'+(s.kind==='mountain'?'△ ':'')+globeEsc(s.name)+'</b></button>').join('')+'</div><div class="globe-foot"><span>确定性流程：'+f.stops.length+' 个到访 · 去重 '+f.duplicates+' 条 · 排除 '+(f.rejectedCount??f.rejected.length)+' 条</span><div class="globe-foot-actions"><button data-footprint-review>查看排除记录</button><button data-footprint-export>导出足迹 JSON</button></div></div><p class="globe-attrib">地图：Natural Earth NE1_50M_SR_W 地形阴影、水深与土地覆盖；1:10m 海岸、国界、省级界线及河流（公共领域）。深色配色为改绘。九段线：<a href="https://www.arcgis.com/home/item.html?id=faaa1908c3ab43f0823c6fde9f18389c" target="_blank" rel="noopener noreferrer">mapmakersami</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · 原地图数字化示意，非官方精确坐标或主权界线。</p></section>';
}
function cancelledMarkup(f){return '<div class="cancelled-card"><div class="cancelled-head"><b>未实现的旅行计划 · '+f.canceled.length+' 项</b><button data-cancel-toggle aria-pressed="true">隐藏取消计划</button></div>'+f.canceled.map((p,i)=>'<div class="cancelled-row"><div><span class="cancel-cross">×</span> <b>'+globeEsc(p.from.name)+' → '+globeEsc(p.to.name)+'</b><small>'+globeEsc((transportName(p.transport||p.transportFromPrevious)?transportName(p.transport||p.transportFromPrevious)+' · ':'')+p.reason)+' · 未计入到访</small></div><div><button data-cancel-focus="'+i+'">地图定位</button><button data-cancel-evidence="'+i+'">取消原因</button></div></div>').join('')+'</div>'}
function visibleCancel(s){if(s.cancelVisible===false)return [];let date=s.f.stops[s.index]?.date||'';return (s.f.canceled||[]).filter(p=>s.showAll||p.date<=date)}
function drawCancelLines(s,ctx,project,flat=false){let plans=visibleCancel(s);ctx.strokeStyle='#e49a9c';ctx.lineWidth=1.9;ctx.setLineDash([2,5]);ctx.lineCap='round';for(let p of plans){let av=v3(p.from.lat,p.from.lon),bv=v3(p.to.lat,p.to.lon),prior=null;ctx.beginPath();for(let j=0;j<=80;j++){let q=project(vectorMix(av,bv,j/80));let near=project(vectorMix(av,bv,Math.min(1,(j+1)/80)));let dx=near[0]-q[0],dy=near[1]-q[1],norm=Math.hypot(dx,dy),off=4*Math.sin(Math.PI*j/80);if(norm>.01&&(!flat||Math.abs(dx)<s.width*.45)){q[0]+=-dy/norm*off;q[1]+=dx/norm*off}if(q[2]<0){prior=null;continue}if(prior&&(!flat||Math.abs(q[0]-prior[0])<s.width*.45))ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);prior=q}ctx.stroke()}ctx.setLineDash([]);ctx.lineCap='butt'}
function drawCancelMarks(s,ctx,project,boxes){s.cancelMarkers=[];for(let plan of visibleCancel(s)){let p=project(v3(plan.to.lat,plan.to.lon));if(p[2]<.02||p[0]<5||p[0]>s.width-5||p[1]<5||p[1]>s.height-5)continue;let x=p[0],y=p[1],near=s.markers.find(m=>Math.hypot(m.x-x,m.y-y)<14);if(near){let dx=x-near.x,dy=y-near.y,n=Math.hypot(dx,dy);if(n<1){dx=1;dy=-1;n=Math.sqrt(2)}let ax=x,ay=y;x=clamp(x+dx/n*12,10,s.width-10);y=clamp(y+dy/n*12,10,s.height-10);ctx.strokeStyle='#e49a9c88';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(x,y);ctx.stroke()}ctx.fillStyle='#192e35';ctx.strokeStyle='#e69b9c';ctx.lineWidth=1.8;ctx.beginPath();ctx.arc(x,y,7.5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(x-3.1,y-3.1);ctx.lineTo(x+3.1,y+3.1);ctx.moveTo(x-3.1,y+3.1);ctx.lineTo(x+3.1,y-3.1);ctx.stroke();s.cancelMarkers.push({x,y,plan});let txt=plan.to.name+' · 取消';ctx.font='600 12px system-ui,sans-serif';let tw=ctx.measureText(txt).width;for(let q of [[x+11,y-11],[x-tw-11,y-11],[x+11,y+17],[x-tw-11,y+17]]){let a=clamp(q[0],3,s.width-tw-4),b=clamp(q[1],14,s.height-4),box={x:a-3,y:b-14,r:a+tw+3,b:b+3};if(boxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;boxes.push(box);ctx.lineWidth=4;ctx.strokeStyle='#10232e';ctx.strokeText(txt,a,b);ctx.fillStyle='#f0b1b1';ctx.fillText(txt,a,b);break}}}
function showCancelEvidence(p){modal('未成行 · '+p.to.name,'<div class="detail-box"><small>'+(footprintState?.f.real?'实际取消记录':'虚构样稿')+' · '+(p.status==='canceled'?'已取消':globeEsc(p.status))+' · '+globeEsc(p.dateLabel||p.date)+'（记录日期）'+(transportName(p.transport||p.transportFromPrevious)?' · '+transportName(p.transport||p.transportFromPrevious):'')+'</small><strong>'+globeEsc(p.from.name)+' → '+globeEsc(p.to.name)+'</strong><p>'+globeEsc(p.reason)+'</p><p>依据：'+globeEsc(p.source)+'</p></div><p>保留本次计划与取消原因，不计入实际到访城市、国家或旅行节点，也不将取消后的地点作为下一段实际路线的出发地。</p>')}
function initGlobe(y){
 let canvas=el('globeCanvas');if(!canvas)return;
 let f=makeFootprint(y),first=f.stops[0],s={cancelVisible:true,cancelMarkers:[],canvas,ctx:canvas.getContext('2d'),f,index:0,showAll:false,lat:first.lat,lon:first.lon,zoom:1,chapters:globeChapters(f),cameraChapter:null,cameraPhase:null,player:null,flightPoint:null,mode:'sphere',drag:null,play:false,at:0,anim:null,markers:[],width:0,height:0};
 footprintState=s;
 function fit(){let r=canvas.getBoundingClientRect(),d=Math.min(2,window.devicePixelRatio||1);if(r.width<1||r.height<1)return;s.width=r.width;s.height=r.height;canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);s.ctx.setTransform(d,0,0,d,0,0);drawGlobe(s)}
 s.resize=new ResizeObserver(fit);s.resize.observe(canvas);fit();const initial=globeClose(s,0);Object.assign(s,initial);drawGlobe(s);
 const pointer=e=>({x:e.clientX,y:e.clientY});
 canvas.addEventListener('pointerdown',e=>{stopPlayback();let p=pointer(e);s.anim=null;s.drag={...p,lat:s.lat,lon:s.lon,moved:false,touch:e.pointerType==='touch'};canvas.setPointerCapture(e.pointerId)});
 canvas.addEventListener('pointermove',e=>{if(!s.drag)return;let p=pointer(e),dx=p.x-s.drag.x,dy=p.y-s.drag.y;if(Math.abs(dx)+Math.abs(dy)>5)s.drag.moved=true;if(s.drag.moved&&s.mode!=='flat'&&(!s.drag.touch||Math.abs(dx)>=Math.abs(dy))){s.lon=s.drag.lon-dx*.37/s.zoom;s.lat=clamp(s.drag.lat+dy*.37/s.zoom,-78,78);drawGlobe(s)}});
 canvas.addEventListener('pointerup',e=>{if(!s.drag)return;let moved=s.drag.moved;s.drag=null;if(moved){drawGlobe(s);return;}let rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,hit=s.markers.find(m=>Math.hypot(m.x-x,m.y-y)<17);let cancelled=s.cancelMarkers?.find(m=>Math.hypot(m.x-x,m.y-y)<13);if(cancelled&&(!hit||Math.hypot(cancelled.x-x,cancelled.y-y)<Math.hypot(hit.x-x,hit.y-y))){showCancelEvidence(cancelled.plan);return}if(hit)setGlobeIndex(hit.index,true,s.showAll)});
 canvas.addEventListener('pointercancel',()=>{s.drag=null;drawGlobe(s);});
 canvas.addEventListener('wheel',e=>{if(!e.ctrlKey||s.mode==='flat')return;e.preventDefault();stopPlayback();s.anim=null;s.zoom=clamp(s.zoom*(e.deltaY<0?1.15:1/1.15),.76,GLOBE_MAX_ZOOM);drawGlobe(s)},{passive:false});
 el('globeRange').addEventListener('input',e=>{stopPlayback();setGlobeIndex(Number(e.target.value),true)});
 el('globePlay').addEventListener('click',()=>{if(s.play)pausePlayback();else startPlayback()});
 updateGlobeUI(s);requestGlobeFrame();
}
function requestGlobeFrame(){cancelAnimationFrame(globeRenderFrame);globeRenderFrame=requestAnimationFrame(globeAnimate)}
function globeAnimate(t){
 let s=footprintState;if(!s)return;let moving=false;
 if(s.play){
  moving=stepGlobePlayer(s,t);
  // Reduced-motion playback jumps through zero-motion phases in one visual tick.
  // Never skip the hold phase showing each recorded location.
  let cap=12,p=s.player?.phases[s.player.step];
  while(s.play&&reducedGlobe()&&p&&p.ms<=1&&cap-->0){moving=stepGlobePlayer(s,s.player.started+p.ms);p=s.player?.phases[s.player.step];}
 }
 else if(s.anim){let a=s.anim,p=clamp((t-a.t)/a.ms,0,1),q=p*p*(3-2*p),loc=globeLatLon(globeCameraMix(v3(a.lat0,a.lon0),v3(a.lat1,a.lon1),q));s.lon=loc.lon;s.lat=loc.lat;s.zoom=Math.exp(Math.log(a.zoom0)+(Math.log(a.zoom1)-Math.log(a.zoom0))*q);if(p>=1)s.anim=null;else moving=true;}
 const hold=s.play&&['hold','overviewHold'].includes(s.cameraPhase),step=s.player?.step;
 const force=s.forceFrame||!s.play&&!moving&&!s.anim||s.lastDrawStep!==step;
 if(force||!hold&&(!s.lastDraw||t-s.lastDraw>45)){
  s.forceFrame=false;drawGlobe(s);s.lastDraw=t;s.lastDrawStep=step;
 }
 if(s.play||moving||s.anim)requestGlobeFrame();
}
function globePlayLabel(s){let b=el('globePlay');if(b){b.textContent=s.play?'Ⅱ 暂停':'▶ 播放';b.setAttribute('aria-label',s.play?'暂停足迹':'播放足迹')}}
function pausePlayback(){let s=footprintState;if(!s?.play)return;s.play=false;if(s.player)s.player.pausedAt=performance.now();globePlayLabel(s);const leg=currentLeg(s);el('globeHint').textContent=leg?'已暂停 · '+(transportName(leg.mode)||'交通方式未记录')+' · '+leg.from.name+' → '+leg.to.name:'已暂停 · 继续播放将从此处开始';requestGlobeFrame()}
function stopPlayback(){let s=footprintState;if(!s)return;s.play=false;s.player=null;s.cameraChapter=null;s.cameraPhase=null;s.flightPoint=null;s.revealAt=0;s.routeProgress=1;s.anim=null;globePlayLabel(s);const hint=el('globeHint');if(hint)hint.textContent=s.mode==='flat'?'全球一次展示 · 点击城市查看记录':'拖动旋转 · 点击城市 · 播放年度足迹'}
function startPlayback(){
 let s=footprintState;if(!s)return;const now=performance.now();s.anim=null;
 if(s.player?.pausedAt){s.player.started+=now-s.player.pausedAt;s.player.pausedAt=null;s.play=true;globePlayLabel(s);globeStatus(s,s.player.phases[s.player.step]);requestGlobeFrame();return}
 if(s.showAll||s.index>=s.f.stops.length-1)s.index=0;
 globeSetMode(s,'sphere');s.showAll=false;s.play=true;s.player={phases:globePlaybackPlan(s,s.index),step:0,started:now};globePlayLabel(s);enterGlobePhase(s,now);requestGlobeFrame()
}
function setGlobeIndex(i,recenter,preserveAll=false){
 let s=footprintState;if(!s)return;s.index=clamp(i,0,s.f.stops.length-1);s.routeProgress=1;s.showAll=Boolean(preserveAll);
 if(recenter&&s.mode!=='flat'){const p=globeClose(s,s.index);if(s.showAll)p.zoom=1;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){Object.assign(s,p);s.anim=null;}
  else s.anim={t:performance.now(),ms:680,lat0:s.lat,lon0:s.lon,zoom0:s.zoom,lat1:p.lat,lon1:p.lon,zoom1:p.zoom};
 }
 updateGlobeUI(s);requestGlobeFrame()
}
function updateGlobeUI(s){let p=s.f.stops[s.index];el('globeRange').value=s.index;el('globeDate').textContent=s.showAll?'全年足迹':p.dateLabel||p.date;el('globeCurrent').innerHTML='<small>'+(s.showAll?'全年模式 · 当前焦点':globeEsc(p.dateLabel||p.date))+(p.tripTitle?' · '+globeEsc(p.tripTitle):'')+(currentLeg(s)?' · 途中 · '+(transportName(currentLeg(s).mode)||'交通方式未记录'):p.connectFromPrevious&&transportName(p.transportFromPrevious)?' · '+transportName(p.transportFromPrevious)+'到达':'')+' · 节点 '+(s.index+1)+' / '+s.f.stops.length+'</small><h3>'+(p.kind==='mountain'?'△ ':p.kind==='transit'?'◇ ':'')+globeEsc(p.title||p.name)+'</h3><span>'+globeEsc(p.country)+' · '+globeEsc(p.source)+'</span><p>'+globeEsc(p.evidence)+(p.kind==='mountain'?'。仅展示明确记录的山峰位置。':p.kind==='transit'?'。仅为换乘，不计入到访。':'。仅展示已知城市级位置。')+'</p><button data-globe-source>查看记录依据</button>';for(let b of el('globeStops').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.globeIndex)===s.index));let current=el('globeStops').querySelector('[aria-pressed=true]');if(current){let rail=el('globeStops'),a=current.getBoundingClientRect(),r=rail.getBoundingClientRect();if(a.left<r.left)rail.scrollLeft+=a.left-r.left;else if(a.right>r.right)rail.scrollLeft+=a.right-r.right;}}
function drawPlaceMarker(ctx,p,selected,kind){
 const [x,y]=p,r=selected?7:4.7;
 if(kind==='mountain'){ctx.moveTo(x,y-r);ctx.lineTo(x+r*.86,y+r*.73);ctx.lineTo(x-r*.86,y+r*.73);ctx.closePath();}
 else if(kind==='transit'){ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();}
 else ctx.arc(x,y,selected?5.7:3.8,0,Math.PI*2);
}
function routePoint(project,av,bv,t,offset=3.5){
 const q=project(globeCameraMix(av,bv,t)),prev=project(globeCameraMix(av,bv,Math.max(0,t-.003))),next=project(globeCameraMix(av,bv,Math.min(1,t+.003)));
 const dx=next[0]-prev[0],dy=next[1]-prev[1],n=Math.hypot(dx,dy),off=offset*Math.sin(Math.PI*t);
 if(n>.01&&n<1000){q[0]-=dy/n*off;q[1]+=dx/n*off;}return q;
}
function routeArrow(ctx,project,av,bv,extent,W,H,color){
 if(extent<.55)return;
 const q=routePoint(project,av,bv,.5),r=routePoint(project,av,bv,.515);
 const dx=r[0]-q[0],dy=r[1]-q[1],n=Math.hypot(dx,dy);if(q[2]<0||q[0]<10||q[0]>W-10||q[1]<10||q[1]>H-10||n<.01||n>W*.4)return;
 ctx.save();ctx.translate(q[0],q[1]);ctx.rotate(Math.atan2(dy,dx));ctx.beginPath();ctx.moveTo(5,0);ctx.lineTo(-4,-3.6);ctx.lineTo(-2,0);ctx.lineTo(-4,3.6);ctx.closePath();ctx.fillStyle=color;ctx.fill();ctx.restore();
}
function drawGeography(s,ctx,project,R,flat=false){
 const W=s.width,H=s.height,zoom=flat?1:s.zoom;
 const reach=flat||zoom<2?180:deg(Math.asin(clamp(Math.hypot(W/2,H/2)/R,0,1)))+5;
 const near=([x0,y0,x1,y1])=>{
  if(y1<s.lat-reach||y0>s.lat+reach)return false;
  if(reach>=90)return true;
  const mid=(x0+x1)/2,d=Math.abs(((mid-s.lon+540)%360+360)%360-180),margin=reach/Math.max(.09,Math.cos(rad(Math.min(89.9,Math.abs(s.lat)+reach))));
  return d<margin+(x1-x0)/2;
 };
 const draw=(rows,color,width,minExtent)=>{
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash([]);ctx.beginPath();
  for(const [box,points] of rows){
   if(Math.max(box[2]-box[0],box[3]-box[1])<minExtent||!near(box))continue;
   let prior=null;for(const [lon,lat] of points){
    const p=project(v3(lat,lon));if(p[2]<0){prior=null;continue}
    if(prior&&(!flat||Math.abs(p[0]-prior[0])<W*.48))ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prior=p;
   }
  }ctx.stroke();
 };
 // Keep regional linework light and geographically grounded.
 const moving=mapMoving(s);
 if(!flat&&!moving&&zoom>=3)draw(TERRAIN_RIVER_LINES,'#5da7b49c',.85,zoom>=12?0:.05);
 draw(TERRAIN_COUNTRY_LINES,'#dfd9bb88',flat?.5:.8,moving?.55:zoom<2?.25:zoom<4?.06:0);
 if(!flat&&!moving&&zoom>=3)draw(TERRAIN_PROVINCE_LINES,'#cccfba65',.65,zoom<8?.06:0);
 // Published nine separate claim dashes, not a sovereign boundary or journey.
 ctx.strokeStyle='#d68b82c9';ctx.lineWidth=flat?1.15:1.55;ctx.setLineDash([]);ctx.beginPath();
 for(const path of TERRAIN_CLAIM_LINES){let prior=null;for(const [lon,lat] of path){const p=project(v3(lat,lon));if(p[2]<0){prior=null;continue}if(prior&&(!flat||Math.abs(p[0]-prior[0])<W*.48))ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prior=p;}}
 ctx.stroke();
}
function drawTransportGlyph(ctx,mode,x,y,angle){
 ctx.save();ctx.translate(x,y);
 ctx.shadowColor='#cce8b3';ctx.shadowBlur=8;ctx.fillStyle='#153947';ctx.strokeStyle='#e7ebba';ctx.lineWidth=1.15;
 ctx.beginPath();ctx.arc(0,0,17,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.rotate(angle);
 ctx.lineWidth=1;ctx.lineJoin='round';ctx.lineCap='round';ctx.fillStyle='#f9edc3';ctx.strokeStyle='#f9edc3';
 function polygon(points){ctx.beginPath();points.forEach(([a,b],i)=>i?ctx.lineTo(a,b):ctx.moveTo(a,b));ctx.closePath();ctx.fill();}
 function windowBar(a,b,w,h){ctx.fillStyle='#265562';ctx.fillRect(a,b,w,h);ctx.fillStyle='#f9edc3';}
 if(mode==='plane'){
  polygon([[14,0],[7,-2],[2,-3],[-4,-13],[-7,-13],[-4,-3],[-10,-2],[-13,-6],[-15,-6],[-13,0],[-15,6],[-13,6],[-10,2],[-4,3],[-7,13],[-4,13],[2,3],[7,2]]);
 }else if(mode==='ferry'){
  // Hull, upper deck and wave are leg-direction oriented.
  polygon([[-13,-2],[13,-2],[10,5],[-10,5]]);
  ctx.fillRect(-8,-8,14,6);ctx.fillRect(-2,-11,5,3);windowBar(-6,-7,4,3);windowBar(0,-7,4,3);
  ctx.strokeStyle='#9cd6cb';for(let j of [-7,3]){ctx.beginPath();ctx.moveTo(j,8);ctx.quadraticCurveTo(j+3,10,j+6,8);ctx.stroke();}
 }else if(mode==='highspeed'||mode==='shinkansen'){
  const long=mode==='shinkansen';ctx.beginPath();ctx.moveTo(-14,-6);ctx.lineTo(long?1:6,-6);ctx.quadraticCurveTo(long?5:12,-5,14,3);ctx.lineTo(13,6);ctx.lineTo(-14,6);ctx.closePath();ctx.fill();
  windowBar(-11,-4,4,3);windowBar(-5,-4,4,3);windowBar(1,-4,long?3:5,3);ctx.fillStyle=long?'#62b6d2':'#c8877b';ctx.fillRect(-13,1,long?23:20,2);
 }else if(mode==='metro'||mode==='train'){
  ctx.beginPath();if(ctx.roundRect)ctx.roundRect(-13,-7,26,13,mode==='metro'?3:1.5);else ctx.rect(-13,-7,26,13);ctx.fill();
  windowBar(-10,-5,5,4);windowBar(-3,-5,5,4);windowBar(4,-5,5,4);
  ctx.fillStyle=mode==='metro'?'#65c5ad':'#c8877b';ctx.fillRect(-12,1,24,2);
  ctx.fillStyle='#f9edc3';ctx.beginPath();ctx.arc(-8,8,2,0,Math.PI*2);ctx.arc(8,8,2,0,Math.PI*2);ctx.fill();
  if(mode==='train'){ctx.fillRect(-7,-10,5,3);}
 }else {ctx.beginPath();ctx.arc(0,0,4.2,0,Math.PI*2);ctx.fill();}
 ctx.restore();
}
function drawMovingTransport(s,ctx,project){
 const leg=currentLeg(s);if(!leg||!s.flightPoint)return;
 const q=clamp(s.routeProgress??0,0,1),av=globePoint(leg.from),bv=globePoint(leg.to);
 const p=routePoint(project,av,bv,q),prior=routePoint(project,av,bv,Math.max(0,q-.008)),next=routePoint(project,av,bv,Math.min(1,q+.008)),dx=next[0]-prior[0],dy=next[1]-prior[1];
 if(p[2]>.01&&p[0]>=0&&p[0]<=s.width&&p[1]>=0&&p[1]<=s.height)drawTransportGlyph(ctx,leg.mode,p[0],p[1],Math.atan2(dy,dx));
}
function drawGlobe(s){
 if(s.mode==='flat'){drawFlatGlobe(s);return;}
 const {ctx,w=0}=s,W=s.width,H=s.height;if(!W||!H||!ctx)return;
 let R=Math.min(W*.414,H*.43)*s.zoom,cx=W/2,cy=H/2-3,L=rad(s.lon),B=rad(s.lat),sinL=Math.sin(L),cosL=Math.cos(L),sinB=Math.sin(B),cosB=Math.cos(B);
 function project(v){let [x,y,z]=v,h=-x*sinL+z*cosL,d=x*cosL*cosB+y*sinB+z*sinL*cosB,vert=-x*cosL*sinB+y*cosB-z*sinL*sinB;return [cx+R*h,cy-R*vert,d]}
 ctx.clearRect(0,0,W,H);
 const glow=ctx.createRadialGradient(cx,cy,R*.82,cx,cy,R*1.15);glow.addColorStop(0,'rgba(75,178,180,.21)');glow.addColorStop(.64,'rgba(45,133,145,.06)');glow.addColorStop(1,'rgba(25,84,93,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H);
 ctx.beginPath();ctx.arc(cx,cy,R,0,Math.PI*2);let g=ctx.createRadialGradient(cx-R*.37,cy-R*.4,R*.05,cx,cy,R);g.addColorStop(0,'#1a4750');g.addColorStop(.7,'#102d38');g.addColorStop(1,'#0b202e');ctx.fillStyle=g;ctx.fill();ctx.strokeStyle='#4b9ba0';ctx.lineWidth=1.3;ctx.stroke();
 ctx.save();ctx.clip();drawEarth(s,R,cx,cy);
 function gridPath(points){ctx.beginPath();let last=false;for(let v of points){let q=project(v);if(q[2]<0){last=false;continue}if(last)ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);last=true}ctx.stroke()}
 ctx.strokeStyle='#7ed9cf25';ctx.lineWidth=.6;
 for(let a=-60;a<=60;a+=30)gridPath(Array.from({length:121},(_,i)=>v3(a,-180+i*3)));
 for(let l=-180;l<180;l+=30)gridPath(Array.from({length:61},(_,i)=>v3(-90+i*3,l)));
 ctx.globalAlpha=1;drawGeography(s,ctx,project,R);
 let end=s.showAll?s.f.stops.length-1:s.index;
 let start=0;
 for(let i=start+1;i<=end;i++){
  let a=s.f.stops[i-1],b=s.f.stops[i];if(a.id===b.id||s.f.real&&!b.connectFromPrevious||(a.tripId&&b.tripId&&a.tripId!==b.tripId))continue;let av=v3(a.lat,a.lon),bv=v3(b.lat,b.lon),prior=false;ctx.beginPath();for(let j=0;j<=60*(i===s.index&&!s.showAll?(s.routeProgress??1):1);j++){let p=routePoint(project,av,bv,j/60);if(p[2]<0){prior=false;continue}if(prior)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prior=true}ctx.strokeStyle=b.confirmed?'#c9efc6eb':'#e5bf7d9e';ctx.lineWidth=i===s.index&&!s.showAll?2.5:1.4;ctx.setLineDash(b.confirmed?[]:[4,4]);if(i===s.index&&!s.showAll){ctx.shadowColor='#9fded0';ctx.shadowBlur=10}ctx.stroke();ctx.shadowBlur=0;routeArrow(ctx,project,av,bv,i===s.index&&!s.showAll?(s.routeProgress??1):1,W,H,'#d7efc9');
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
