/* global globePoint, globeCameraMix, globeAngle */
import {drawVehicle} from './vehicles.mjs';

// The illuminated area is a local cluster of cells, independent of political boundaries.
function lightStamp(old){
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=256;
 const c=canvas.getContext('2d');
 c.translate(128,128);
 const g=c.createRadialGradient(0,0,6,0,0,128);
 g.addColorStop(0,old?'#accbffbb':'#eaffff');
 g.addColorStop(.52,old?'#76a6ff55':'#22ffdb99');
 g.addColorStop(1,old?'#68a0ff00':'#00e7ff00');
 c.fillStyle=g;c.fillRect(-128,-128,256,256);
 for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
  const d=Math.max(Math.abs(i),Math.abs(j),Math.abs(i+j));
  if(d>2)continue;
  const x=27*i,y=31.18*(j+i/2);
  c.beginPath();
  for(let k=0;k<6;k++){
   const a=k*Math.PI/3;
   c.lineTo(x+17.6*Math.cos(a),y+17.6*Math.sin(a));
  }
  c.closePath();
  c.fillStyle=old?'#b4d7ff70':['#ffffffee','#b2ffebcc','#36ffdb8c'][d];
  c.fill();
  c.strokeStyle=old?'#c2e2ff88':'#cefff5be';c.lineWidth=1.2;c.stroke();
 }
 return canvas;
}
const stamps=[];
function illuminate(ctx,p,r,old){
 const i=+old;
 stamps[i]??=lightStamp(old);
 ctx.globalAlpha=old ? .64 : 1;
 ctx.drawImage(stamps[i],p[0]-r,p[1]-r,2*r,2*r);
 ctx.globalAlpha=1;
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
export function createPainter(stops,past){
 const vectors=stops.map(globePoint),paths=[];
 const history=new Map(past?.map(v=>[v.id,{point:globePoint(v),visit:v}]));
 const lighting=!!past;
 return function paint(s,c,project,R){
  const end=s.showAll?stops.length-1:s.index;
  const arrived=end-(s.flightPoint||s.player&&['focus','relocate'].includes(s.cameraPhase)?1:0);
  const seen=new Set(),boxes=[],marks=[];
  const radius=Math.min(105,14+R*.005);
  s.markers=[];
  s.pastMarkers=[];
  c.lineJoin=c.lineCap='round';
  for(let i=arrived;i>=0;i--){
   const v=stops[i];
   if(v.kind==='pass'||lighting&&v.carry||seen.has(v.id))continue;
   seen.add(v.id);
   const p=project(vectors[i]),[x,y,z]=p;
   if(z<=0||x< -radius||x>s.width+radius||y< -radius||y>s.height+radius)continue;
   if(x<0||x>s.width||y<0||y>s.height)continue;
   marks.push({x,y,index:i});
  }
  for(const [id,{point,visit}] of history){
   if(seen.has(id))continue;
   const p=project(point),[x,y,z]=p;
   if(z<=0||x< -radius||x>s.width+radius||y< -radius||y>s.height+radius)continue;
   illuminate(c,p,radius,true);
   s.pastMarkers.push({x,y,visit});
  }
  if(lighting)for(const m of marks)illuminate(c,[m.x,m.y],radius,false);
  let vehicle;
  for(let i=1;i<=end;i++){
   const b=stops[i],a=stops[i-1];
   if(a.id===b.id||!b.connectFromPrevious||a.tripId!==b.tripId)continue;
   const live=i===end&&!s.showAll;
   if(lighting&&!live)continue;
   const points=paths[i]??=track(vectors[i-1],vectors[i]);
   const head=live&&s.flightPoint?{progress:s.routeProgress,p:project(s.flightPoint)}:null;
   path(c,project,points,head);
   c.setLineDash(b.confirmed&&b.transportFromPrevious!=='unknown'?[]:[4,5]);
   if(live){
    c.strokeStyle='#00ddff40';c.lineWidth=10;c.stroke();
    c.strokeStyle='#00e8ff99';c.lineWidth=5;c.stroke();
   }
   c.strokeStyle=live?'#ecffff':s.showAll?'#5cf5ffe0':'#58ebff91';
   c.lineWidth=live?2.3:1.55;c.stroke();
   if(head&&head.p[2]>0){
    const [x,y]=head.p;
    const at=t=>project(globeCameraMix(vectors[i-1],vectors[i],t));
    const u=at(Math.max(0,head.progress-.002)),v=at(Math.min(1,head.progress+.002));
    vehicle=[b.transportFromPrevious,x,y,Math.atan2(v[1]-u[1],v[0]-u[0])];
    boxes.push({l:x-24,r:x+24,t:y-24,d:y+24});
   }
  }
  c.setLineDash([]);
  if(s.showAll)marks.sort((a,b)=>Number(stops[b.index].id===stops[0].id)-Number(stops[a.index].id===stops[0].id));
  for(const m of marks){
   if(s.markers.some(q=>Math.abs(q.x-m.x)<9&&Math.abs(q.y-m.y)<9))continue;
   s.markers.push(m);
   const {x,y,index}=m,focus=index===arrived&&!s.showAll;
   marker(c,x,y,stops[index].kind,focus);
   boxes.push({l:x-5,t:y-5,r:x+5,d:y+5});
  }
  for(const {x,y,index} of s.markers)label(c,stops[index].name,x,y,index===arrived&&!s.showAll,boxes,s);
  if(vehicle)drawVehicle(c,...vehicle);
 };
}
