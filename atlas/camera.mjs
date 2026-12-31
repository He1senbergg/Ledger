/* global initGlobe,disposeGlobe,requestGlobeFrame,stopPlayback,
          setGlobeIndex,globeFrame,clamp,deg,rad,GLOBE_MAX_ZOOM */
import {createPainter} from './paint.mjs?v=14';
import {overviewStops} from './overview.mjs?v=12';
import {plan,travel,controls,reframe} from './motion.mjs?v=13';
const canvas=document.getElementById('globeCanvas');
const pointers=new Map();
let state, onPlace, onPosition, onTap, origin, pendingTap;
const norm=lon=>((lon+180)%360+360)%360-180;

// A turn of the phone or a fullscreen change can move the controls during
// a trip. Refresh the shots without restarting playback or changing its clock.
const layout=new ResizeObserver(entries=>{
 if(!state)return;
 state.controls=controls(canvas);
 if(state.preview)fitPreview();
 else if(entries.some(e=>e.target===canvas||e.target.id==='screenPlay'))reframe(state);
 requestGlobeFrame();
});
for(const el of document.querySelectorAll('#globeCanvas,.summary,#camera,#player,#screenPlay'))layout.observe(el);

function fitPreview(){
 const {from,to}=state.preview;
 const {lat,lon,zoom}=globeFrame({width:canvas.clientWidth,height:canvas.clientHeight,f:{stops:[from,to]}},{start:0,end:1});
 Object.assign(state,{lat,lon,zoom:Math.min(65,zoom*.88)});
}

// Keep the paused player, including the exact in-flight position, intact.
export function previewCanceled(plan){
 canvas.closest('main').classList.toggle('preview',!!plan);
 if(plan){
  const {lat,lon,zoom,anim}=state;
  state.preview={...plan,restore:{lat,lon,zoom,anim}};
  state.anim=null;
  fitPreview();
 }else if(state.preview){
  Object.assign(state,state.preview.restore);
  state.preview=null;
 }
 requestGlobeFrame();
}

export function showWorld(stops,update,select,position,past,tap,regionCount,lighting,summary){
 disposeGlobe();
 pointers.clear();
 onPlace=select;
 onPosition=position;
 onTap=tap;
 const groups=new Map();
 if(summary)past=overviewStops(past,groups);
 stops=overviewStops(stops,groups,summary);
 window.setAnnualRealFootprint(0,{year:0,real:true,stops,canceled:[]});
 const first=stops.find(p=>p.kind!=='pass')||stops[0];
 const initial={lat:first?.lat??26,lon:first?.lon??108,zoom:1.04,showAll:true};
 state=initGlobe(0,{initial,update,shade,plan,travel,regionCount,past,summary,lit:lighting,paint:createPainter(stops,past)});
 state.controls=controls(canvas);
}

export function setLighting(enabled){
 if(!state)return;
 const client=state.client;
 client.lit=enabled;
 client.paint.refreshCount();
 state.lighting=null;
 state.forceFrame=true;
 requestGlobeFrame();
}

function shade(ctx,x,y,r,s){
 if(r>Math.hypot(s?.exporting?s.width:canvas.width,s?.exporting?s.height:canvas.height)*.69)return;
 const shadow=ctx.createRadialGradient(x-.45*r,y-.5*r,.28*r,x-.2*r,y-.22*r,1.27*r);
 shadow.addColorStop(0,'#abbfff12');
 shadow.addColorStop(.55,'#0525390d');
 shadow.addColorStop(1,'#0006139a');
 ctx.fillStyle=shadow;
 ctx.fillRect(x-r,y-r,r*2,r*2);
 const rim=ctx.createRadialGradient(x,y,r*.84,x,y,r);
 rim.addColorStop(0,'transparent');
 rim.addColorStop(.83,'#558cff2c');
 rim.addColorStop(1,'#b4fcffac');
 ctx.fillStyle=rim;
 ctx.fillRect(x-r,y-r,r*2,r*2);
}

export function overview(){
 stopPlayback();
 Object.assign(state,state.client.initial);
 state.index=0;
 state.client.update(state);
 requestGlobeFrame();
}
export function seek(i){
 stopPlayback();
 setGlobeIndex(i,true);
}
export function position(){
 return {lat:Number(state.lat.toFixed(5)),lon:Number(norm(state.lon).toFixed(5))};
}
export function center(lat,lon){
 stopPlayback();
 Object.assign(state,{lat,lon:norm(lon),zoom:Math.max(state.zoom,5)});
 onPosition();
 requestGlobeFrame();
}
function move(dx,dy,zoom){
 state.lat=clamp(state.lat+dy,-90,90);
 state.lon=norm(state.lon+dx);
 state.zoom=clamp(zoom,.76,GLOBE_MAX_ZOOM);
 onPosition();
 requestGlobeFrame();
}
export function zoomBy(factor){
 if(!state)return;
 stopPlayback();
 move(0,0,state.zoom*factor);
}
canvas.addEventListener('keydown',e=>{
 if(!state)return;
 const step=12/state.zoom;
 const changes={ArrowUp:[0,step],ArrowDown:[0,-step],ArrowLeft:[-step,0],ArrowRight:[step,0]};
 if(Object.hasOwn(changes,e.key)){
  e.preventDefault();
  stopPlayback();
  move(...changes[e.key],state.zoom);
 }else if(['+','=','-'].includes(e.key)){
  e.preventDefault();
  zoomBy(e.key==='-'?.77:1.3);
 }
});
canvas.addEventListener('wheel',e=>{
 e.preventDefault();
 zoomBy(Math.exp(clamp(-e.deltaY*.0025,-.5,.5)));
},{passive:false});

function distance(){
 const [a,b]=pointers.values();
 return b?Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)):1;
}
const point=e=>({x:e.clientX,y:e.clientY});
canvas.addEventListener('pointerdown',e=>{
 if(e.button!==0||!state)return;
 pendingTap=null;
 canvas.setPointerCapture(e.pointerId);
 pointers.set(e.pointerId,point(e));
 origin=pointers.size===1?point(e):null;
});
canvas.addEventListener('pointermove',e=>{
 const prior=pointers.get(e.pointerId);
 if(!prior)return;
 const p=point(e);
 if(origin&&Math.hypot(p.x-origin.x,p.y-origin.y)<5)return;
 origin=null;
 const old=distance();
 pointers.set(e.pointerId,p);
 if(state.play||state.player||state.anim)stopPlayback();
 if(pointers.size>=2)move(0,0,state.zoom*distance()/old);
 else{
  const k=deg(1/(Math.min(state.width*.414,state.height*.43)*state.zoom));
  move((prior.x-p.x)*k/Math.max(.18,Math.cos(rad(state.lat))),(p.y-prior.y)*k,state.zoom);
 }
});
canvas.addEventListener('pointerup',e=>{
 if(!pointers.delete(e.pointerId)||!origin)return;
 origin=null;
 pendingTap=point(e);
});
// Consume a tap before revealing links or dialogs under the finger.
canvas.addEventListener('click',()=>{
 if(!pendingTap)return;
 const tap=pendingTap;pendingTap=null;
 if(onTap())return;
 const r=canvas.getBoundingClientRect();
 const x=tap.x-r.left,y=tap.y-r.top;
 let best=19,hit=null;
 for(const p of state.markers){
  const d=Math.hypot(p.x-x,p.y-y);
  if(d<best){best=d;hit=state.f.stops[p.index];}
 }
 for(const p of state.pastMarkers||[]){
  const d=Math.hypot(p.x-x,p.y-y);
  if(d<best){best=d;hit=p.visit;}
 }
 if(hit)onPlace(hit.original||hit);
});
for(const event of ['pointercancel','lostpointercapture']){
 canvas.addEventListener(event,e=>{if(pointers.delete(e.pointerId))origin=null;});
}
