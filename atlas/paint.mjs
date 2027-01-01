/* global initGlobe, globePoint, globeCameraMix, globeAngle, clamp */
import {drawVehicle} from './vehicles.mjs?v=6';
import {beforeLongFlight,plan,travel} from './motion.mjs?v=13';
import {overviewStops} from './overview.mjs?v=12';
import {regions} from './regions.mjs?v=15';

export function initAtlas({stops,past,summary,lit},{update,regionCount,resolved}){
 const groups=new Map();
 if(summary)past=overviewStops(past,groups);
 stops=overviewStops(stops,groups,summary);
 window.setAnnualRealFootprint(0,{year:0,real:true,stops,canceled:[]});
 const first=stops.find(p=>p.kind!=='pass')||stops[0];
 const initial={lat:first?.lat??26,lon:first?.lon??108,zoom:1.04,showAll:true};
 return initGlobe(0,{initial,update,shade,plan,travel,regionCount,past,summary,lit,paint:createPainter(stops,past,resolved)});
}

function shade(ctx,x,y,r,s){
 if(r>Math.hypot(s.exporting?s.width:s.canvas.width,s.exporting?s.height:s.canvas.height)*.69)return;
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

function track(a,b){
 const count=Math.max(6,Math.ceil(globeAngle(a,b)*40));
 return Array.from({length:count+1},(_,i)=>globeCameraMix(a,b,i/count));
}
function path(ctx,project,points,head){
 const end=head?Math.floor(head.progress*(points.length-1)):points.length-1;
 ctx.beginPath();
 let visible=false;
 for(let j=0;j<=end;j++){
  const [x,y,z]=project(points[j]);
  if(z<0){visible=false;continue;}
  if(visible)ctx.lineTo(x,y);else ctx.moveTo(x,y);
  visible=true;
 }
 if(visible&&head&&head.p[2]>0)ctx.lineTo(head.p[0],head.p[1]);
}
function canceledRoute(c,project,plan,s){
 const a=globePoint(plan.from),b=globePoint(plan.to);
 const [x,y]=project(a),[u,v]=project(b);
 const orange='#e7ae76';
 c.save();
 c.fillStyle='#06132259';c.fillRect(0,0,s.width,s.height);
 c.lineWidth=2.3;c.strokeStyle=orange;
 c.save();
 c.beginPath();c.rect(0,0,s.width,s.height);c.moveTo(u+6,v);c.arc(u,v,6,0,Math.PI*2);c.clip('evenodd');
 c.setLineDash([6,6]);
 path(c,project,track(a,b));
 c.stroke();c.restore();
 c.beginPath();c.arc(x,y,4,0,Math.PI*2);c.fillStyle='#fff4db';c.fill();
 c.beginPath();c.arc(u,v,6,0,Math.PI*2);c.stroke();
 c.textAlign='center';c.font='600 15px system-ui,sans-serif';
 for(const [text,px,py] of [[plan.from.name,x,y+26],[plan.to.name,u,v+26],[plan.transport==='plane'?'航班取消':'未成行',u,v-17]]){
  const w=Math.min(c.measureText(text).width,s.width-12);
  const tx=clamp(px,w/2+6,s.width-w/2-6),ty=clamp(py,18,s.height-6);
  c.strokeStyle='#071727';c.lineWidth=4;c.strokeText(text,tx,ty,w);
  c.fillStyle=orange;c.fillText(text,tx,ty,w);
 }
 c.restore();
}
function marker(c,x,y,kind,focus){
 const r=focus?5:3.3;
 c.beginPath();
 if(kind==='mountain'){
  c.moveTo(x,y-r-2);c.lineTo(x+r+1,y+r);c.lineTo(x-r-1,y+r);c.closePath();
 }else if(kind==='transit'){
  c.moveTo(x-r-1,y);c.lineTo(x,y-r-1);c.lineTo(x+r+1,y);c.lineTo(x,y+r+1);c.closePath();
 }else c.arc(x,y,r,0,2*Math.PI);
 c.strokeStyle='#03213a';c.lineWidth=2.7;c.stroke();
 c.fillStyle=focus?'#ffde91':'#d7ffff';c.fill();
}
function label(ctx,name,x,y,focus,boxes,s){
 ctx.font=(focus?'bold 16':'600 12')+'px system-ui,sans-serif';
 const w=ctx.measureText(name).width,h=focus?19:16;
 for(const [a,b] of [[x-w/2,y-14],[x+10,y+5],[x-w-10,y+5],[x-w/2,y+h+8]]){
  const l=a-4,t=b-h,r=a+w+4,d=b+5;
  if(l<1||r>=s.width||t<0||d>=s.height||boxes.some(q=>q.l<r&&q.r>l&&q.t<d&&q.d>t))continue;
  boxes.push({l,t,r,d});
  ctx.lineWidth=3.5;ctx.strokeStyle='#08182ae6';ctx.strokeText(name,a,b);
  ctx.fillStyle=focus?'#fff3d4':'#e3f6ff';ctx.fillText(name,a,b);
  break;
 }
}
function createPainter(stops,past,resolved){
 const vectors=stops.map(globePoint),paths=[];
 // Show the departure city while arriving there, before a long flight
 // pulls the camera away. Only the label is anticipatory, never the fill.
 const departures=stops.map((_,i)=>beforeLongFlight(stops,i));
 const routeKeys=stops.map((v,i)=>i&&JSON.stringify([v.id,stops[i-1].id].sort()));
 const history=new Map(past?.map(v=>[v.id,{point:globePoint(v),visit:v}]));
 const layer=stops.length?regions(stops,past,resolved):null;
 function paint(s,c,project,R){
  const lighting=s.client.lit&&layer;
  const end=s.showAll?stops.length-1:s.index;
  const arrived=end-(s.flightPoint||s.player&&['focus','relocate'].includes(s.cameraPhase)?1:0);
  const seen=new Set(),obstacles=s.controls||[],boxes=obstacles.slice(),marks=[],labels=new Set();
  const summary=s.client.summary;
  const activeTrip=!s.showAll&&stops[end]?.tripId;
  if(lighting)lighting(s,c,project,R,arrived);
  if(s.preview)return canceledRoute(c,project,s.preview,s);
  s.markers=[];
  s.pastMarkers=[];
  c.lineJoin=c.lineCap='round';
  for(let i=arrived;i>=0;i--){
   const v=stops[i];
   if(v.kind==='pass'||lighting&&v.carry||seen.has(v.id))continue;
   seen.add(v.id);
   const p=project(vectors[i]),[x,y,z]=p;
   if(z<=0||x<0||x>s.width||y<0||y>s.height)continue;
   if(lighting&&!s.lighting.activeIds.has(v.id)){
    c.beginPath();c.arc(x,y,2.1,0,Math.PI*2);
    c.fillStyle='#b9daefb0';c.fill();
    s.pastMarkers.push({x,y,visit:v});
   }else marks.push({x,y,index:i});
  }
  if(lighting)for(const [id,{point,visit}] of history){
   if(seen.has(id))continue;
   const p=project(point),[x,y,z]=p;
   if(z<=0||x<0||x>s.width||y<0||y>s.height)continue;
   c.beginPath();c.arc(x,y,2.1,0,Math.PI*2);
   c.fillStyle='#b9daefb0';c.fill();
   s.pastMarkers.push({x,y,visit});
  }

  let vehicle,local;
  const routes=new Set();
  for(let i=1;i<=end;i++){
   const b=stops[i],a=stops[i-1];
   if(a.id===b.id||!b.connectFromPrevious||a.tripId!==b.tripId)continue;
   const live=i===end&&!s.showAll;
   if(live&&i>arrived&&!s.flightPoint)continue;
   const quiet=summary&&(b.localHop||(!s.showAll&&b.tripId!==activeTrip));
   if(quiet&&!live){
    const key=routeKeys[i];
    if(routes.has(key))continue;
    routes.add(key);
   }
   const points=paths[i]??=track(vectors[i-1],vectors[i]);
   const head=live&&s.flightPoint?{progress:s.routeProgress,p:project(s.flightPoint)}:null;
   path(c,project,points,head);
   c.setLineDash(b.confirmed&&b.transportFromPrevious!=='unknown'?[]:[4,5]);
   if(live&&!b.localHop){
    c.strokeStyle='#00ddff40';c.lineWidth=10;c.stroke();
    c.strokeStyle='#00e8ff99';c.lineWidth=5;c.stroke();
   }
   if(!live&&lighting&&!quiet){
    c.strokeStyle='#03234191';c.lineWidth=3;c.stroke();
   }
   c.strokeStyle=quiet?(live?'#d3fffe':'#8beeff72'):live?'#ecffff':lighting?'#8beeffd9':s.showAll?'#5cf5ffe0':'#58ebff91';
   c.lineWidth=live?2.3:quiet?1.1:1.55;c.stroke();
   if(head&&head.p[2]>0){
    const [x,y]=head.p;
    if(b.localHop){
     c.beginPath();c.arc(x,y,3.5,0,Math.PI*2);c.fillStyle='#ffdf93';c.fill();
     continue;
    }
    const at=t=>project(globeCameraMix(vectors[i-1],vectors[i],t));
    const u=at(Math.max(0,head.progress-.002)),v=at(Math.min(1,head.progress+.002));
    const from=project(vectors[i-1]),to=project(vectors[i]);
    const length=Math.hypot(to[0]-from[0],to[1]-from[1]);
    const scale=b.transportFromPrevious==='unknown'?1:Math.min(1,Math.max(.49,length/70));
    vehicle=[b.transportFromPrevious,x,y,Math.atan2(v[1]-u[1],v[0]-u[0]),scale];
    const pad=24*scale;
    boxes.push({l:x-pad,r:x+pad,t:y-pad,d:y+pad});
    // A short hop still needs its destination label when zoomed in.
    const inFrame=([x,y,z])=>z>0&&x>=0&&x<=s.width&&y>=45&&y<=s.height-45;
    const nearby=globeAngle(vectors[i-1],vectors[i])<Math.PI/180;
    if(b.connection){
     const [l,r]=b.connection,u=project(vectors[l]),v=project(vectors[r]);
     if([u,v].every(inFrame))
      local={from:u,to:v,a:stops[l],b:stops[r]};
    }else if(a.kind!=='pass'&&b.kind!=='pass'&&[from,to].every(inFrame)&&(length<115||nearby||departures[i])){
     local={from,to,a,b};
    }else if(departures[i-1]&&i>1&&inFrame(from)&&a.connectFromPrevious&&stops[i-2].kind!=='pass'){
     // Keep the same callout through the hand-off from rail to air.
     local={from:project(vectors[i-2]),to:from,a:stops[i-2],b:a,departing:true};
    }
   }
  }
  c.setLineDash([]);
  if(s.showAll)marks.sort((a,b)=>Number(stops[b.index].id===stops[0].id)-Number(stops[a.index].id===stops[0].id));
  for(const m of marks){
   if(s.markers.some(q=>Math.abs(q.x-m.x)<9&&Math.abs(q.y-m.y)<9))continue;
   s.markers.push(m);
   const {x,y,index}=m,focus=index===arrived&&!s.showAll;
   const point=stops[index],anchor=point.anchor;
   if(point.interchange||anchor&&(anchor.lat!==point.lat||anchor.lon!==point.lon)){
    c.beginPath();c.arc(x,y,1.9,0,Math.PI*2);c.fillStyle='#c7f8ffd9';c.fill();
    continue;
   }
   if(lighting){
    c.beginPath();c.arc(x,y,focus?4:2.6,0,Math.PI*2);
    c.fillStyle='#f3ffff';c.fill();
   }else marker(c,x,y,stops[index].kind,focus);
   boxes.push({l:x-5,t:y-5,r:x+5,d:y+5});
  }
  // Keep the names on opposite sides of a short hop. Reserve both
  // endpoints throughout the leg so labels never chase the vehicle.
  function labelOnce(v,x,y,focus){
   if(v.interchange||labels.has(v.anchor||v))return;
   const anchor=v.anchor;
   if(anchor&&anchor.id!==v.id){
    const [ax,ay,z]=project(globePoint(anchor));
    if(z>0&&ax>0&&ax<s.width&&ay>0&&ay<s.height){x=ax;y=ay;}
   }
   labels.add(anchor||v);
   label(c,v.name,x,y,focus,boxes,s);
  }
  if(local){
   const {from,to,a,b}=local;
   const side=from[1]<=to[1]?-1:1;
   for(const [[x,y],v,sign] of [[from,a,side],[to,b,-side]]){
    if(local.departing&&v!==b)continue;
    c.font='600 13px system-ui,sans-serif';
    const w=c.measureText(v.name).width;
    const px=Math.max(5,Math.min(s.width-w-5,x-w/2)),py=y+sign*33+5;
    if(obstacles.some(q=>q.l<px+w+4&&q.r>px-4&&q.t<py+5&&q.d>py-18))continue;
    labels.add(v.anchor||v);
    c.lineWidth=1;c.strokeStyle='#c9f8ff99';c.beginPath();c.moveTo(x,y+sign*6);c.lineTo(x,y+sign*22);c.stroke();
    c.lineWidth=3.5;c.strokeStyle='#071832e6';c.strokeText(v.name,px,py);
    c.fillStyle='#f3ffff';c.fillText(v.name,px,py);
    boxes.push({l:px-5,t:py-18,r:px+w+5,d:py+5});
   }
  }
  for(const {x,y,index} of s.markers){
   labelOnce(stops[index],x,y,index===arrived&&!s.showAll);
  }
  if(lighting&&s.zoom>3)for(const {x,y,visit} of s.pastMarkers){
   c.globalAlpha=.73;
   labelOnce(visit,x,y,false);
   c.globalAlpha=1;
  }
  if(vehicle)drawVehicle(c,...vehicle);
 }
 paint.refreshCount=()=>layer?.refreshCount();
 paint.regionsReady=()=>layer?.ready();
 return paint;
}
