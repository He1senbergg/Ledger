/* global v3, requestGlobeFrame, footprintState */
let worker,seq=0;
const vectors=new Map();

function geometry(key,area){
 if(!vectors.has(key)){
  const [w,s,e,n,rings]=area;
  const paths=rings.map(ring=>{
   const path=[];
   for(let i=0;i<ring.length;i+=2)path.push(v3(ring[i+1]/1e4,ring[i]/1e4));
   return path;
  });
  vectors.set(key,{paths,center:v3((s+n)/2e4,(w+e)/2e4),radius:Math.min(2,Math.hypot(n-s,e-w)*Math.PI/36e5)});
 }
 return vectors.get(key);
}

function outline(s,project,R,shape){
 const {paths,center,radius}=shape;
 const [cx,cy,z]=project(center),ox=s.width/2,oy=s.height/2-3;
 if(z< -radius||cx< -radius*R||cy< -radius*R||cx>s.width+radius*R||cy>s.height+radius*R)return;
 const path=new Path2D();
 for(const ring of paths){
  if(!ring.some(v=>project(v)[2]>0))continue;
  let first=true,px,py;
  for(const vector of ring){
   let [x,y,d]=project(vector);
   // Collapse the hidden part of a crossing ring onto the globe limb.
   if(d<0){
    const scale=R/(Math.hypot(x-ox,y-oy)||1);
    x=ox+(x-ox)*scale;y=oy+(y-oy)*scale;
   }
   if(!first&&Math.abs(x-px)+Math.abs(y-py)<.65)continue;
   if(first)path.moveTo(x,y);else path.lineTo(x,y);
   first=false;px=x;py=y;
  }
  path.closePath();
 }
 return path;
}

function cityFor(v,match,shapes){
 if(!match?.code)return null;
 const [west,south,east,north]=shapes[match.code];
 // A single landmark does not represent a large rural council area.
 if(v.kind==='place'&&match.iso==='GBR'&&Math.max(east-west,north-south)>5000)return null;
 return match.code;
}

export function regions(stops,past){
 const points=[...new Map([...past,...stops].filter(v=>v.kind!=='pass').map(v=>[v.id,v])).values()];
 const token=++seq;
 let matches={},shapes={},ready=false;
 worker??=new Worker(new URL('./boundary-worker.mjs?v=4',import.meta.url),{type:'module'});
 worker.onmessage=({data})=>{
  if(data.seq!==token)return;
  if(data.failed){document.getElementById('lights').title='部分边界无法读取，请刷新重试';return;}
  matches=data.matches;
  shapes=data.shapes;
  ready=data.ready;
  if(ready&&footprintState?.client?.lit&&footprintState.f.stops===stops){
   const selected=stops.filter(v=>!v.carry&&v.kind!=='pass');
   const count=new Set(selected.map(v=>cityFor(v,matches[v.id],shapes)).filter(Boolean)).size;
   if(count)footprintState.client.cityCount(count);
  }
  if(footprintState){footprintState.forceFrame=true;requestGlobeFrame();}
 };
 worker.postMessage({seq:token,points:points.map(({id,lat,lon,country})=>({id,lat,lon,country}))});
 return (s,c,project,R,arrived)=>{
  const countries=new Map(),cities=new Map();
  function add(v,active){
   const match=matches[v.id];
   if(!match||v.kind==='pass'||v.carry)return;
   if(match.iso)countries.set(match.iso,active);
   const code=cityFor(v,match,shapes);
   if(code)cities.set(code,active);
  }
  for(const v of past)add(v,false);
  const currentYear=stops[Math.max(0,arrived)]?.date?.slice(0,4);
  for(let i=0;i<=arrived;i++)add(stops[i],!currentYear||stops[i].date.slice(0,4)===currentYear);
  s.lighting={ready,countries,cities,matches,currentYear};
  c.save();
  c.fillStyle='#06132d48';c.fillRect(0,0,s.width,s.height);
  function paint(entries,city){
   for(const [key,active] of entries){
    const path=outline(s,project,R,geometry(key,shapes[key]));
    if(!path)continue;
    if(city){
     c.fillStyle=active?'#09cae4b8':'#609cc174';
     c.strokeStyle=active?'#78f8ffed':'#8fc5e790';
     c.lineWidth=active?1.1:.7;
    }else{
     c.fillStyle=active?'#15a39649':'#588ca833';
     c.strokeStyle=active?'#68e0db91':'#83bacc63';
     c.lineWidth=1;
    }
    c.fill(path,'evenodd');c.stroke(path);
   }
  }
  paint(countries,false);
  paint(cities,true);
  c.restore();
 };
}
