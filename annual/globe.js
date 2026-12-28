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
const LAND_VECTORS=LAND_POINTS.map(p=>v3(p[0],p[1]));
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
function vectorMix(a,b,t){let dot=clamp(a.reduce((s,x,i)=>s+x*b[i],0),-1,1),ang=Math.acos(dot);if(ang<1e-5)return a;let u=Math.sin((1-t)*ang)/Math.sin(ang),v=Math.sin(t*ang)/Math.sin(ang);return a.map((x,i)=>x*u+b[i]*v)}
function footprintMarkup(y){
 const f=makeFootprint(y);
 if(!f.stops.length)return '';
 return '<div class="section-title"><h2>年度足迹</h2><span>可旋转地球仪 · '+(f.real?'已明确记录的到访':'虚构示例')+'</span></div><section class="footprint" aria-label="年度足迹地球仪"><div class="globe-head"><div><span class="globe-kicker">WORLD IN MOTION · '+y+'</span><h3>这一年，走过的世界</h3></div><button data-footprint-rules>提取规则</button></div><div class="globe-layout"><div class="globe-map-panel"><div class="globe-toolbar"><div class="globe-mode"><button data-globe-mode="sphere" aria-pressed="true">地球仪</button><button data-globe-mode="flat" aria-pressed="false">世界地图</button></div><div class="globe-zoom"><button data-globe-zoom="-1" aria-label="缩小地球">−</button><button data-globe-zoom="1" aria-label="放大地球">＋</button></div></div><div class="globe-stage"><canvas id="globeCanvas" aria-label="拖动旋转地球，显示旅行示意线路"></canvas></div><div class="globe-hint" id="globeHint">拖动旋转 · 点击城市 · 播放年度足迹</div></div><div class="globe-information"><div class="globe-stats"><div><strong>'+f.cityCount+'</strong><span>记录地点</span></div><div><strong>'+f.countryCount+'</strong><span>国家/地区</span></div><div><strong>'+f.stops.length+'</strong><span>行程节点</span></div></div><div class="globe-current" id="globeCurrent"></div><div class="globe-legend"><span><i></i>有交通记录的连接</span><span><i class="dashed"></i>'+(f.real?'只连接明确起终点':'仅知道前后地点')+'</span><span><i class="canceled-line"></i>计划取消 · 未到访</span></div>'+(f.canceled.length?cancelledMarkup(f):'')+'<div class="globe-source-note">均为地理示意连线，并非实际飞行或出行轨迹。停留时长未核实，不自动推算。</div></div></div><div class="globe-controls"><button id="globePlay" class="globe-play" aria-label="播放足迹">▶ 播放</button><label for="globeRange" class="sr">足迹时间轴</label><input id="globeRange" type="range" min="0" max="'+(f.stops.length-1)+'" step="1" value="0"><button data-globe-all>全览</button></div><div class="globe-dates"><span>'+f.stops[0].date+'</span><span id="globeDate"></span><span>'+f.stops.at(-1).date+'</span></div><div id="globeStops" class="globe-stops">'+f.stops.map((s,i)=>'<button data-globe-index="'+i+'"><small>'+globeEsc(s.dateLabel||s.date.slice(5))+'</small><b>'+(s.kind==='mountain'?'△ ':'')+globeEsc(s.name)+'</b></button>').join('')+'</div><div class="globe-foot"><span>确定性流程：'+f.stops.length+' 个到访 · 去重 '+f.duplicates+' 条 · 排除 '+(f.rejectedCount??f.rejected.length)+' 条</span><div class="globe-foot-actions"><button data-footprint-review>查看排除记录</button><button data-footprint-export>导出足迹 JSON</button></div></div><p class="globe-attrib">地图底图：Natural Earth 1:110m 陆地数据（公共领域） · 点阵可视化</p></section>';
}
function cancelledMarkup(f){return '<div class="cancelled-card"><div class="cancelled-head"><b>未实现的旅行计划 · '+f.canceled.length+' 项</b><button data-cancel-toggle aria-pressed="true">隐藏取消计划</button></div>'+f.canceled.map((p,i)=>'<div class="cancelled-row"><div><span class="cancel-cross">×</span> <b>'+globeEsc(p.from.name)+' → '+globeEsc(p.to.name)+'</b><small>'+globeEsc(p.reason)+' · 未计入到访</small></div><div><button data-cancel-focus="'+i+'">地图定位</button><button data-cancel-evidence="'+i+'">取消原因</button></div></div>').join('')+'</div>'}
function visibleCancel(s){if(s.cancelVisible===false)return [];let date=s.f.stops[s.index]?.date||'';return (s.f.canceled||[]).filter(p=>s.showAll||p.date<=date)}
function drawCancelLines(s,ctx,project,flat=false){let plans=visibleCancel(s);ctx.strokeStyle='#e49a9c';ctx.lineWidth=1.9;ctx.setLineDash([2,5]);ctx.lineCap='round';for(let p of plans){let av=v3(p.from.lat,p.from.lon),bv=v3(p.to.lat,p.to.lon),prior=null;ctx.beginPath();for(let j=0;j<=80;j++){let q=project(vectorMix(av,bv,j/80));let near=project(vectorMix(av,bv,Math.min(1,(j+1)/80)));let dx=near[0]-q[0],dy=near[1]-q[1],norm=Math.hypot(dx,dy),off=4*Math.sin(Math.PI*j/80);if(norm>.01&&(!flat||Math.abs(dx)<s.width*.45)){q[0]+=-dy/norm*off;q[1]+=dx/norm*off}if(q[2]<0){prior=null;continue}if(prior&&(!flat||Math.abs(q[0]-prior[0])<s.width*.45))ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);prior=q}ctx.stroke()}ctx.setLineDash([]);ctx.lineCap='butt'}
function drawCancelMarks(s,ctx,project,boxes){s.cancelMarkers=[];for(let plan of visibleCancel(s)){let p=project(v3(plan.to.lat,plan.to.lon));if(p[2]<.02)continue;let x=p[0],y=p[1],near=s.markers.find(m=>Math.hypot(m.x-x,m.y-y)<14);if(near){let dx=x-near.x,dy=y-near.y,n=Math.hypot(dx,dy);if(n<1){dx=1;dy=-1;n=Math.sqrt(2)}let ax=x,ay=y;x=clamp(x+dx/n*12,10,s.width-10);y=clamp(y+dy/n*12,10,s.height-10);ctx.strokeStyle='#e49a9c88';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(x,y);ctx.stroke()}ctx.fillStyle='#192e35';ctx.strokeStyle='#e69b9c';ctx.lineWidth=1.8;ctx.beginPath();ctx.arc(x,y,7.5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(x-3.1,y-3.1);ctx.lineTo(x+3.1,y+3.1);ctx.moveTo(x-3.1,y+3.1);ctx.lineTo(x+3.1,y-3.1);ctx.stroke();s.cancelMarkers.push({x,y,plan});let txt=plan.to.name+' · 取消';ctx.font='600 12px system-ui,sans-serif';let tw=ctx.measureText(txt).width;for(let q of [[x+11,y-11],[x-tw-11,y-11],[x+11,y+17],[x-tw-11,y+17]]){let a=clamp(q[0],3,s.width-tw-4),b=clamp(q[1],14,s.height-4),box={x:a-3,y:b-14,r:a+tw+3,b:b+3};if(boxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;boxes.push(box);ctx.lineWidth=4;ctx.strokeStyle='#10232e';ctx.strokeText(txt,a,b);ctx.fillStyle='#f0b1b1';ctx.fillText(txt,a,b);break}}}
function showCancelEvidence(p){modal('未成行 · '+p.to.name,'<div class="detail-box"><small>'+(footprintState?.f.real?'实际取消记录':'虚构样稿')+' · '+globeEsc(p.status)+' · '+p.date+'（记录日期）</small><strong>'+globeEsc(p.from.name)+' → '+globeEsc(p.to.name)+'</strong><p>'+globeEsc(p.reason)+'</p><p>依据：'+globeEsc(p.source)+'</p></div><p>保留本次计划与取消原因，不计入实际到访城市、国家或旅行节点，也不将取消后的地点作为下一段实际路线的出发地。</p>')}
function initGlobe(y){
 let canvas=el('globeCanvas');if(!canvas)return;
 let f=makeFootprint(y),first=f.stops[0],s={cancelVisible:true,cancelMarkers:[],canvas,ctx:canvas.getContext('2d'),f,index:0,showAll:false,lat:first.lat*.7,lon:first.lon,zoom:1,mode:'sphere',drag:null,play:false,at:0,anim:null,markers:[],width:0,height:0};
 footprintState=s;
 function fit(){let r=canvas.getBoundingClientRect(),d=Math.min(2,window.devicePixelRatio||1);if(r.width<1||r.height<1)return;s.width=r.width;s.height=r.height;canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);s.ctx.setTransform(d,0,0,d,0,0);drawGlobe(s)}
 s.resize=new ResizeObserver(fit);s.resize.observe(canvas);fit();
 const pointer=e=>({x:e.clientX,y:e.clientY});
 canvas.addEventListener('pointerdown',e=>{stopPlayback();let p=pointer(e);s.anim=null;s.drag={...p,lat:s.lat,lon:s.lon,moved:false,touch:e.pointerType==='touch'};canvas.setPointerCapture(e.pointerId)});
 canvas.addEventListener('pointermove',e=>{if(!s.drag)return;let p=pointer(e),dx=p.x-s.drag.x,dy=p.y-s.drag.y;if(Math.abs(dx)+Math.abs(dy)>5)s.drag.moved=true;if(s.drag.moved&&s.mode!=='flat'&&(!s.drag.touch||Math.abs(dx)>=Math.abs(dy))){s.lon=s.drag.lon-dx*.37/s.zoom;s.lat=clamp(s.drag.lat+dy*.37/s.zoom,-78,78);drawGlobe(s)}});
 canvas.addEventListener('pointerup',e=>{if(!s.drag)return;let moved=s.drag.moved;s.drag=null;if(moved)return;let rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,hit=s.markers.find(m=>Math.hypot(m.x-x,m.y-y)<17);let cancelled=s.cancelMarkers?.find(m=>Math.hypot(m.x-x,m.y-y)<13);if(cancelled&&(!hit||Math.hypot(cancelled.x-x,cancelled.y-y)<Math.hypot(hit.x-x,hit.y-y))){showCancelEvidence(cancelled.plan);return}if(hit)setGlobeIndex(hit.index,true,s.showAll)});
 canvas.addEventListener('pointercancel',()=>s.drag=null);
 canvas.addEventListener('wheel',e=>{if(!e.ctrlKey||s.mode==='flat')return;e.preventDefault();s.zoom=clamp(s.zoom+(e.deltaY<0?.12:-.12),.76,1.34);drawGlobe(s)},{passive:false});
 el('globeRange').addEventListener('input',e=>{stopPlayback();setGlobeIndex(Number(e.target.value),true)});
 el('globePlay').addEventListener('click',()=>{if(s.play)stopPlayback();else startPlayback()});
 updateGlobeUI(s);requestGlobeFrame();
}
function requestGlobeFrame(){cancelAnimationFrame(globeRenderFrame);globeRenderFrame=requestAnimationFrame(globeAnimate)}
function globeAnimate(t){let s=footprintState;if(!s)return;let moving=false;if(s.revealAt){s.routeProgress=clamp((t-s.revealAt)/920,0,1);if(s.routeProgress>=1)s.revealAt=0;else moving=true;}if(s.anim){let a=s.anim,p=clamp((t-a.t)/a.ms,0,1),q=p*p*(3-2*p);s.lon=a.lon0+(a.lon1-a.lon0)*q;s.lat=a.lat0+(a.lat1-a.lat0)*q;if(p>=1)s.anim=null;else moving=true}
 if(s.play&&t>=s.at){if(s.index>=s.f.stops.length-1)stopPlayback();else{setGlobeIndex(s.index+1,true);s.at=t+1800;moving=true}}
 drawGlobe(s);if(s.play||moving||s.anim)requestGlobeFrame();
}
function stopPlayback(){let s=footprintState;if(!s)return;s.play=false;s.revealAt=0;s.routeProgress=1;let b=el('globePlay');if(b){b.textContent='▶ 播放';b.setAttribute('aria-label','播放足迹')}}
function startPlayback(){let s=footprintState;if(!s)return;if(s.showAll||s.index>=s.f.stops.length-1)setGlobeIndex(0,true);s.play=true;s.at=performance.now()+900;el('globePlay').textContent='Ⅱ 暂停';el('globePlay').setAttribute('aria-label','暂停足迹');requestGlobeFrame()}
function setGlobeIndex(i,recenter,preserveAll=false){let s=footprintState;if(!s)return;s.index=clamp(i,0,s.f.stops.length-1);s.revealAt=s.play&&!matchMedia('(prefers-reduced-motion: reduce)').matches?performance.now():0;s.routeProgress=s.revealAt?0:1;s.showAll=Boolean(preserveAll);let p=s.f.stops[s.index];if(recenter&&s.mode!=='flat'){let lon=s.lon+((((p.lon-s.lon)+180)%360+360)%360-180);if(matchMedia('(prefers-reduced-motion: reduce)').matches){s.lon=lon;s.lat=p.lat*.74;s.anim=null}else s.anim={t:performance.now(),ms:680,lon0:s.lon,lon1:lon,lat0:s.lat,lat1:p.lat*.74}}
 updateGlobeUI(s);requestGlobeFrame()
}
function updateGlobeUI(s){let p=s.f.stops[s.index];el('globeRange').value=s.index;el('globeDate').textContent=s.showAll?'全年足迹':p.dateLabel||p.date;el('globeCurrent').innerHTML='<small>'+(s.showAll?'全年模式 · 当前焦点':globeEsc(p.dateLabel||p.date))+' · 节点 '+(s.index+1)+' / '+s.f.stops.length+'</small><h3>'+(p.kind==='mountain'?'△ ':p.kind==='transit'?'◇ ':'')+globeEsc(p.title||p.name)+'</h3><span>'+globeEsc(p.country)+' · '+globeEsc(p.source)+'</span><p>'+globeEsc(p.evidence)+(p.kind==='mountain'?'。仅展示明确记录的山峰位置。':p.kind==='transit'?'。仅为换乘，不计入到访。':'。仅展示已知城市级位置。')+'</p><button data-globe-source>查看记录依据</button>';for(let b of el('globeStops').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.globeIndex)===s.index));let current=el('globeStops').querySelector('[aria-pressed=true]');if(current){let rail=el('globeStops'),a=current.getBoundingClientRect(),r=rail.getBoundingClientRect();if(a.left<r.left)rail.scrollLeft+=a.left-r.left;else if(a.right>r.right)rail.scrollLeft+=a.right-r.right;}}
function drawPlaceMarker(ctx,p,selected,kind){
 const [x,y]=p,r=selected?7:4.7;
 if(kind==='mountain'){ctx.moveTo(x,y-r);ctx.lineTo(x+r*.86,y+r*.73);ctx.lineTo(x-r*.86,y+r*.73);ctx.closePath();}
 else if(kind==='transit'){ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();}
 else ctx.arc(x,y,selected?5.7:3.8,0,Math.PI*2);
}
function drawGlobe(s){
 if(s.mode==='flat'){drawFlatGlobe(s);return;}
 const {ctx,w=0}=s,W=s.width,H=s.height;if(!W||!H||!ctx)return;
 let R=Math.min(W*.414,H*.43)*s.zoom,cx=W/2,cy=H/2-3,L=rad(s.lon),B=rad(s.lat),sinL=Math.sin(L),cosL=Math.cos(L),sinB=Math.sin(B),cosB=Math.cos(B);
 function project(v){let [x,y,z]=v,h=-x*sinL+z*cosL,d=x*cosL*cosB+y*sinB+z*sinL*cosB,vert=-x*cosL*sinB+y*cosB-z*sinL*sinB;return [cx+R*h,cy-R*vert,d]}
 ctx.clearRect(0,0,W,H);
 // Tiny deterministic stars outside the sphere; never infer or fetch map imagery.
 for(let k=1;k<80;k++){const x=((k*193.37)%1000)/1000*W,y=((k*k*73.9)%1000)/1000*H;if(Math.hypot(x-cx,y-cy)<R*1.04)continue;ctx.fillStyle=k%11===0?'#d8e6bf99':'#92cad041';ctx.fillRect(x,y,k%11===0?1.5:1,k%11===0?1.5:1);}
 const glow=ctx.createRadialGradient(cx,cy,R*.82,cx,cy,R*1.15);glow.addColorStop(0,'rgba(75,178,180,.21)');glow.addColorStop(.64,'rgba(45,133,145,.06)');glow.addColorStop(1,'rgba(25,84,93,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H);
 ctx.beginPath();ctx.arc(cx,cy,R,0,Math.PI*2);let g=ctx.createRadialGradient(cx-R*.37,cy-R*.4,R*.05,cx,cy,R);g.addColorStop(0,'#1a4750');g.addColorStop(.7,'#102d38');g.addColorStop(1,'#0b202e');ctx.fillStyle=g;ctx.fill();ctx.strokeStyle='#4b9ba0';ctx.lineWidth=1.3;ctx.stroke();
 ctx.save();ctx.clip();
 function gridPath(points){ctx.beginPath();let last=false;for(let v of points){let q=project(v);if(q[2]<0){last=false;continue}if(last)ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);last=true}ctx.stroke()}
 ctx.strokeStyle='#7ed9cf25';ctx.lineWidth=.6;
 for(let a=-60;a<=60;a+=30)gridPath(Array.from({length:121},(_,i)=>v3(a,-180+i*3)));
 for(let l=-180;l<180;l+=30)gridPath(Array.from({length:61},(_,i)=>v3(-90+i*3,l)));
 ctx.fillStyle='#82c7a8';
 for(let v of LAND_VECTORS){let p=project(v);if(p[2]<=0)continue;let r=clamp(R/150,.8,2.1)*(.48+.52*p[2]);ctx.globalAlpha=.23+.64*p[2];ctx.beginPath();ctx.arc(p[0],p[1],r,0,Math.PI*2);ctx.fill()}
 ctx.globalAlpha=1;
 let end=s.showAll?s.f.stops.length-1:s.index;
 for(let i=1;i<=end;i++){
  let a=s.f.stops[i-1],b=s.f.stops[i];if(a.id===b.id||s.f.real&&!b.connectFromPrevious)continue;let av=v3(a.lat,a.lon),bv=v3(b.lat,b.lon),prior=false;ctx.beginPath();for(let j=0;j<=60*(i===s.index&&!s.showAll?(s.routeProgress??1):1);j++){let v=vectorMix(av,bv,j/60),p=project(v);if(p[2]<0){prior=false;continue}if(prior)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prior=true}ctx.strokeStyle=b.confirmed?'#b8e3bdeb':'#e5bf7d9e';ctx.lineWidth=i===s.index&&!s.showAll?2.5:1.4;ctx.setLineDash(b.confirmed?[]:[4,4]);if(i===s.index&&!s.showAll){ctx.shadowColor='#9fded0';ctx.shadowBlur=10}ctx.stroke();ctx.shadowBlur=0;
 }
 ctx.setLineDash([]);
 drawCancelLines(s,ctx,v=>project(v),false);
 ctx.restore();
 let stops=s.f.stops,done=new Map();for(let i=0;i<=end;i++)done.set(stops[i].id,i);done.set(stops[s.index].id,s.index);s.markers=[];
 let labelBoxes=[];let ordered=[...done.values()].sort((a,b)=>(stops[b].id===stops[s.index].id?1:0)-(stops[a].id===stops[s.index].id?1:0));for(let i of ordered){let p=project(v3(stops[i].lat,stops[i].lon));if(p[2]<.02)continue;let selected=stops[i].id===stops[s.index].id;ctx.fillStyle=selected?'#f0e2a8':'#b9e8c3';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=selected?15:6;ctx.beginPath();drawPlaceMarker(ctx,p,selected,stops[i].kind);ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle=selected?'#e7d99488':'#97d8c257';ctx.lineWidth=1;ctx.beginPath();ctx.arc(p[0],p[1],selected?12:7,0,Math.PI*2);ctx.stroke();s.markers.push({x:p[0],y:p[1],index:i});ctx.font=(selected?'600 14px':'500 12px')+' system-ui,sans-serif';let txt=stops[i].name,tw=ctx.measureText(txt).width;let candidates=[[p[0]+10,p[1]-10],[p[0]-tw-10,p[1]-10],[p[0]+10,p[1]+13],[p[0]-tw-10,p[1]+13]];for(let [x,y] of candidates){let xx=clamp(x,4,W-tw-7),yy=clamp(y,15,H-5),box={x:xx-3,y:yy-15,r:xx+tw+3,b:yy+3};if(labelBoxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;labelBoxes.push(box);ctx.strokeStyle='#0c2431';ctx.lineWidth=4;ctx.strokeText(txt,xx,yy);ctx.fillStyle=selected?'#fff1c8':'#d7f0da';ctx.fillText(txt,xx,yy);break}}
 drawCancelMarks(s,ctx,v=>project(v),labelBoxes);
}
document.addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;let s=footprintState;
 if(b.hasAttribute('data-globe-index')&&s){stopPlayback();setGlobeIndex(Number(b.dataset.globeIndex),true)}
 else if(b.hasAttribute('data-cancel-toggle')&&s){s.cancelVisible=!s.cancelVisible;b.setAttribute('aria-pressed',String(s.cancelVisible));b.textContent=s.cancelVisible?'隐藏取消计划':'显示取消计划';drawGlobe(s)}
 else if(b.hasAttribute('data-cancel-focus')&&s){stopPlayback();let p=s.f.canceled[Number(b.dataset.cancelFocus)];if(p){s.showAll=true;s.cancelVisible=true;s.anim=null;if(s.mode!=='flat'){s.lon=p.to.lon;s.lat=p.to.lat*.74}updateGlobeUI(s);drawGlobe(s);let t=document.querySelector('[data-cancel-toggle]');if(t){t.setAttribute('aria-pressed','true');t.textContent='隐藏取消计划'}s.canvas.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}}
 else if(b.hasAttribute('data-cancel-evidence')&&s){let p=s.f.canceled[Number(b.dataset.cancelEvidence)];if(p)showCancelEvidence(p)}
 else if(b.hasAttribute('data-globe-mode')&&s){s.mode=b.dataset.globeMode;s.anim=null;if(s.mode==='flat'){stopPlayback();s.showAll=true;updateGlobeUI(s)}s.canvas.closest('.globe-stage').classList.toggle('flat-mode',s.mode==='flat');s.canvas.closest('.globe-map-panel').classList.toggle('flat-mode',s.mode==='flat');for(let v of document.querySelectorAll('[data-globe-mode]'))v.setAttribute('aria-pressed',String(v.dataset.globeMode===s.mode));el('globeHint').textContent=s.mode==='flat'?'全球一次展示 · 点击城市查看记录':'拖动旋转 · 点击城市 · 播放年度足迹';drawGlobe(s)}
 else if(b.hasAttribute('data-globe-zoom')&&s){s.zoom=clamp(s.zoom+Number(b.dataset.globeZoom)*.12,.76,1.34);drawGlobe(s)}
 else if(b.hasAttribute('data-globe-all')&&s){stopPlayback();s.showAll=true;updateGlobeUI(s);drawGlobe(s)}
 else if(b.hasAttribute('data-globe-source')&&s){let p=s.f.stops[s.index];modal('地点依据 · '+p.name,'<div class="detail-box"><small>'+(s.f.real?'真实记录 · ':'虚构来源 · ')+p.date+'</small><strong>'+globeEsc(p.name)+' · '+globeEsc(p.country)+'</strong><p>'+globeEsc(p.source)+'｜'+globeEsc(p.evidence)+'</p><p>固定城市坐标：'+p.lat.toFixed(3)+', '+p.lon.toFixed(3)+'</p></div><p>'+(s.f.real?'据原始复盘明确到达陈述，路径：'+globeEsc(p.path||''):'正式版链接至原始行程、照片或明确地点记录。此处没有访问真实数据。')+'</p>')}
 else if(b.hasAttribute('data-footprint-export')){let f=makeFootprint(year),url=URL.createObjectURL(new Blob([JSON.stringify(f,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='Ledger-'+year+'-年度足迹-'+(f.real?'私有真实数据':'样稿')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
 else if(b.hasAttribute('data-footprint-review')){let f=makeFootprint(year);modal('未绘制的地点记录','<p>未匹配或没有可靠地点证据的记录，不会点亮城市。</p>'+f.rejected.map(r=>'<div class="detail-box"><small>'+r.date+' · '+globeEsc(r.source)+'</small><p>'+globeEsc(r.reason)+'</p></div>').join('')+'<p class="use-note">对同日同城市的 '+f.duplicates+' 条重复记录去重。</p>')}
 else if(b.hasAttribute('data-footprint-rules'))modal('确定性年度足迹流程','<ol><li>读取明确有日期与城市的旅行档案、行程凭证以及带地点证据的照片。</li><li>固定地名映射表转换为城市坐标，无法匹配的记录进入待确认清单。</li><li>日期排序、同日同城去重，已确认连接、仅知实际起终点的连接、已取消计划分别标识，取消计划不进入实际统计。</li><li>导出足迹 JSON，网页按日期播放。</li></ol><p>不通过 AI 进行地点猜测；不将币种、线上交易、IP 或缺失信息推断为旅行事实。真实模式只读取实际到达陈述或已人工核对的私有结构化记录；不连接无确切路线的不同旅行。</p>');
});

document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPlayback();});
