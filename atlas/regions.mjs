/* global v3, drawOffshore, requestGlobeFrame, footprintState */
// Load public boundaries while the ledger connection is being established.
const worker=typeof Worker!=='undefined'&&new Worker(new URL('./boundary-worker.mjs?v=13',import.meta.url),{type:'module'});
let seq=0;
const vectors=new Map();

function geometry(key,area){
 if(!vectors.has(key)){
  const [w,s,e,n,rings]=area;
  const paths=rings.map(ring=>{
   const path=[];
   for(let i=0;i<ring.length;i+=2)path.push(v3(ring[i+1]/1e4,ring[i]/1e4));
   // A zoomed view usually contains only a few of the detailed frontier
   // segments. Bound consecutive vertices in 3D, including at the date line.
   const spans=[];
   for(let i=0;i<path.length;i+=64){
    const end=Math.min(i+63,path.length-1),center=path[(i+end)>>1];
    let r2=0;
    for(let j=i;j<=end;j++){
     const [x,y,z]=path[j];
     r2=Math.max(r2,(x-center[0])**2+(y-center[1])**2+(z-center[2])**2);
    }
    spans.push({center,radius:Math.sqrt(r2),start:i,end});
   }
   return {path,spans};
  });
  vectors.set(key,{paths,center:v3((s+n)/2e4,(w+e)/2e4),radius:Math.min(2,Math.hypot(n-s,e-w)*Math.PI/36e5)});
 }
 return vectors.get(key);
}

function outline(s,project,R,shape,city){
 const {paths,center,radius}=shape;
 const [cx,cy,z]=project(center),ox=s.width/2,oy=s.height/2-3;
 if(z< -radius||cx< -radius*R||cy< -radius*R||cx>s.width+radius*R||cy>s.height+radius*R)return;
 const path=new Path2D(),tmp=[];
 for(const {path:ring,spans} of paths){
  if(spans.length>1&&!spans.some(part=>project(part.center,tmp)[2]>=-part.radius))continue;
  let first=true,px,py;
  function vertex(i){
   const p=project(ring[i],tmp);let x=p[0],y=p[1],d=p[2];
   // Collapse the hidden part of a crossing ring onto the globe limb.
   if(d<0){
    const scale=R/(Math.hypot(x-ox,y-oy)||1);
    x=ox+(x-ox)*scale;y=oy+(y-oy)*scale;
   }
   // A subpixel shortcut can cut a station out of a narrow city at low zoom.
   if(!city&&!first&&Math.abs(x-px)+Math.abs(y-py)<.65)return;
   if(first)path.moveTo(x,y);else path.lineTo(x,y);
   first=false;px=x;py=y;
  }
  for(const {center,radius,start,end} of spans){
   const p=project(center,tmp),x=p[0],y=p[1],d=p[2],margin=radius*R+2;
   if(spans.length===1&&d< -radius)break;
   // Outside one viewport edge, the chord preserves the winding of the
   // polygon. Retain both endpoints and never shortcut a limb crossing.
   if(d>radius&&(x< -margin||x>s.width+margin||y< -margin||y>s.height+margin)){
    if(spans.length===1)break;
    vertex(start);vertex(end);
   }else{
    for(let i=start;i<=end;i++)vertex(i);
   }
  }
  if(!first)path.closePath();
 }
 return path;
}

export function regionPoints(stops,past){
 const visits=new Map([...past,...stops].filter(v=>v.kind!=='pass').map(v=>[v.id,v]));
 return [...visits.values()].map(v=>{
  const {id,lat,lon,country}=v.original||v;
  return {id,lat,lon,country};
 });
}

export function regions(stops,past,resolved){
 const token=++seq;
 let {matches,shapes}=resolved||{matches:{},shapes:{}};
 let ready=!!resolved,failed=false;
 function refreshCount(){
  if(!ready||!footprintState?.client||footprintState.f.stops!==stops)return;
  const selected=new Set(stops.filter(v=>!v.carry&&v.kind!=='pass').map(v=>v.id));
  const cities=new Set(),countries=new Set();
  let unmatched=0,countryOnly=0;
  for(const id of selected){
   const match=matches[id];
   if(!match?.iso){unmatched++;continue;}
   countries.add(match.iso);
   if(match.code)cities.add(match.code);
   else countryOnly++;
  }
  footprintState.client.regionCount({cities:cities.size,countries:countries.size,unmatched,countryOnly});
 }
 function receive({data}){
  if(data.seq!==token)return;
  failed=data.failed;
  if(data.failed)document.getElementById('lights').title='部分边界无法读取，请刷新重试';
  matches=data.matches;
  shapes=data.shapes;
  ready=data.ready;
  refreshCount();
  if(footprintState?.client?.lit&&footprintState.f.stops===stops){
   footprintState.forceFrame=true;
   requestGlobeFrame();
  }
 }
 if(!resolved){
  worker.onmessage=receive;
  worker.postMessage({seq:token,points:regionPoints(stops,past)});
 }
 // A fixed camera can reuse the projected coastlines between arrivals.
 const outlines=new Map();
 let frame;
 function draw(s,c,project,R,arrived){
  const view=[s.width,s.height,s.lat,s.lon,R].join(',');
  if(view!==frame){frame=view;outlines.clear();}
  const countries=new Map(),bands=new Map(),cities=new Map();
  function add(v,active){
   const match=matches[v.id];
   if(!match||v.kind==='pass'||v.carry)return;
   if(match.iso){
    countries.set(match.iso,active);
    const band=match.iso+'_band';
    if(shapes[band])bands.set(band,active);
   }
   const code=match.code;
   if(code)cities.set(code,active);
  }
  for(const v of past)add(v,false);
  // Keep the entire trip bright through its last leg, even in all-years
  // playback. Historical trips still follow the year of the last arrival.
  const currentYear=s.client.summary?stops[Math.max(0,arrived)]?.date?.slice(0,4):null;
  const trip=!s.showAll&&stops[s.index]?.tripId;
  const activeIds=new Set();
  for(let i=0;i<=arrived;i++){
   const v=stops[i];
   const active=!currentYear||v.date.slice(0,4)===currentYear||!!trip&&v.tripId===trip;
   if(active&&!v.carry&&v.kind!=='pass')activeIds.add(v.id);
   add(v,active);
  }
  s.lighting={ready,countries,cities,matches,currentYear,activeIds};
  c.save();
  c.fillStyle='#06132d48';c.fillRect(0,0,s.width,s.height);
  function paint(entries,city){
   for(const [key,active] of entries){
    if(!outlines.has(key))outlines.set(key,outline(s,project,R,geometry(key,shapes[key]),city));
    const path=outlines.get(key);
    if(!path)continue;
    if(city){
     c.fillStyle=active?'#09cae4b8':'#609cc174';
     c.strokeStyle=active?'#78f8ffed':'#8fc5e790';
     c.lineWidth=active?1.1:.7;
    }else{
     c.fillStyle=active?'#15a39649':'#588ca833';
    }
    // The base layer owns all international lines, including ceasefire symbols.
    c.fill(path,'evenodd');
    if(city)c.stroke(path);
   }
  }
  paint(countries,false);
  paint(bands,false);
  // Keep the same cartographic symbols at overview scale, including banks
  // that have no land polygon and must never be treated as visited cities.
  if(countries.has('CHN'))drawOffshore(s,c,project,R,countries.get('CHN'));
  paint(cities,true);
  c.restore();
 }
 draw.refreshCount=refreshCount;
 draw.ready=()=>{if(failed)throw Error("点亮边界加载失败");return ready;};
 return draw;
}
