/* global globePoint, globeAngle, globeLatLon, globeCameraMix, globeFrame, v3, rad, deg, clamp */

// Measure in canvas coordinates once per plan. The controls move between
// edges in compact, landscape and immersive layouts.
export function controls(canvas){
 const rect=canvas.getBoundingClientRect(),boxes=[];
 for(const el of document.querySelectorAll('main>header,.summary,#camera,#player,#screenPlay,main>footer')){
  const r=el.getBoundingClientRect();
  if(!r.width||!r.height)continue;
  boxes.push({l:r.left-rect.left,r:r.right-rect.left,t:r.top-rect.top,d:r.bottom-rect.top});
 }
 return boxes;
}
function clearances(s){
 const x=s.width/2,y=s.height/2-3;
 const room=[x,x,y,s.height-y];
 for(const r of s.exporting?[]:controls(s.canvas)){
  const gaps=[x-r.r,r.l-x,y-r.d,r.t-y];
  const gap=Math.max(...gaps),side=gaps.indexOf(gap);
  if(gap>0)room[side]=Math.min(room[side],gap);
 }
 return room.map(d=>Math.max(24,d-44));
}

export function beforeLongFlight(stops,i){
 const v=stops[i],next=stops[i+1];
 return v.kind==='city'&&next?.connectFromPrevious&&next.tripId===v.tripId&&
  next.transportFromPrevious==='plane'&&deg(globeAngle(globePoint(v),globePoint(next)))>26;
}

// Use one zoom for the entire local shot, including its most distant
// station. Never move the camera in response to a passing vehicle.
function fitShot(frame,points,radius,[left,right,top,bottom]){
 const L=rad(frame.lon),B=rad(frame.lat);
 for(const [x,y,z] of points){
  const dx=radius*(z*Math.cos(L)-x*Math.sin(L));
  const dy=radius*((x*Math.cos(L)+z*Math.sin(L))*Math.sin(B)-y*Math.cos(B));
  frame.zoom=Math.min(frame.zoom,(dx<0?left:right)/Math.abs(dx),(dy<0?top:bottom)/Math.abs(dy));
 }
}

// A single camera for adjacent local stops. Never reframe in the middle of
// an out-and-back sequence. A longer leg joins two such shots.
function frameRoute(s){
 const a=s.f.stops,points=a.map(globePoint),shots=[];
 const room=clearances(s);
 const distance=(i,j)=>deg(globeAngle(points[i],points[j]));
 // Adjacent trips often restart at the exact same station. Share a frame
 // across that seam when the entire cluster fits, without linking the trips.
 const clusters=[];
 const fits=(start,end,span)=>{
  for(let i=start;i<end;i++)for(let j=i+1;j<=end;j++)if(distance(i,j)>span)return false;
  return true;
 };
 for(const {start:first,end:last} of s.chapters){
  for(let i=first;i<=last;){
   let j=i;
   while(j<last&&fits(i,j+1,4)){
    // Keep a compact sightseeing loop centred until the intercity leg
    // starts. Including the distant station shrinks all earlier hops.
    if(j-i>=2&&distance(j,j+1)>2&&fits(i,j,1)&&
       new Set(a.slice(i,j+1).map(v=>v.id)).size>=3)break;
    j++;
   }
   // Keep a regional return journey in view for both directions.
   if(i===first&&last-i<=2&&fits(i,last,8))j=last;
   const prev=clusters.at(-1);
   if(prev&&distance(prev.end,i)<.015&&fits(prev.start,j,4))prev.end=j;
   else clusters.push({start:i,end:j,first,last});
   i=j+1;
  }
 }
 for(const {start:i,end:j,first,last} of clusters){
   // A recurring home base must not pull the camera off centre.
   const unique=[...new Map(a.slice(i,j+1).map(v=>[v.id,v])).values()];
   const frame=globeFrame({...s,f:{stops:unique}},{start:0,end:unique.length-1});
   if(unique.length===1){
    const near=Math.min(i>first?distance(i,i-1):180,j<last?distance(j,j+1):180);
    frame.zoom=clamp(34/Math.max(near,1),4.5,23);
   }else frame.zoom=Math.min(120,frame.zoom*.89);
   // Limit automatic close-ups to the raster resolution at this location.
   const key=Math.floor((frame.lon+180)/2.5)+','+Math.floor((90-frame.lat)/2.5);
   const native=typeof TERRAIN_HIRES_INDEX!=='undefined'&&TERRAIN_HIRES_INDEX[key];
   const radius=Math.min(s.width*.414,s.height*.43);
   frame.zoom=Math.min(frame.zoom,native?Math.max(46,19500/radius):19);
   fitShot(frame,points.slice(i,j+1),radius,room);
   for(let k=i;k<=j;k++)shots[k]=frame;
 }
 return {shots,distance};
}

export function reframe(s){
 const player=s.player;
 if(!player?.phases.some(p=>p.kind==='fly'&&p.target))return;
 // The globe's resize observer may not have updated the canvas size yet.
 const {shots}=frameRoute({...s,width:s.canvas.clientWidth,height:s.canvas.clientHeight});
 for(const p of player.phases){
  if(!p.target)continue;
  p.target.zoom=shots[p.i].zoom;
  if(p.kind==='fly'&&shots[p.from]===shots[p.i])p.target.travelZoom=p.target.zoom;
 }
 const current=player.phases[player.step];
 if(current?.kind==='fly'){
  player.from={...shots[current.from]};
  // A paused player won't redraw its new zoom until resume.
  const q=clamp((player.clock-player.started)/current.ms,0,1);
  s.zoom=travel(player.from,current.target,q).zoom;
 }
}

export function plan(s,start){
 const a=s.f.stops,phases=[];
 const {shots,distance}=frameRoute(s);
 const transition=(a,b,base)=>Math.max(base,Math.min(1650,Math.abs(Math.log(b.zoom/a.zoom))*570));
 const first=shots[start];
 if(globeAngle(v3(s.lat,s.lon),v3(first.lat,first.lon))>.0005||Math.abs(s.zoom-first.zoom)>.01){
  phases.push({kind:'focus',i:start,ms:transition(s,first,720),target:first});
 }
 for(let i=start+1;i<a.length;i++){
  const d=distance(i-1,i),target=shots[i];
  const linked=a[i].connectFromPrevious&&a[i-1].tripId===a[i].tripId;
  if(d<.015&&shots[i-1]===target&&(!linked||a[i-1].id===a[i].id))continue;
  if(!linked||a[i-1].id===a[i].id){
   phases.push({kind:'relocate',i,ms:transition(shots[i-1],target,d<.015?480:1050),target});
   continue;
  }
  const long=d>26;
  let ms=a[i].localHop&&shots[i-1]===target?370:long?clamp(2550+d*10,3200,4350):clamp(920+Math.sqrt(d)*173,980,2030);
  // Let the city register on approach, without adding a stop between legs.
  if(!a[i].localHop&&beforeLongFlight(a,i))ms=Math.max(ms,1900);
  phases.push({kind:'fly',i,from:i-1,ms,long,drift:Math.min(.62,2/d),target:{...target,travelZoom:shots[i-1]===target?target.zoom:clamp(64/d,1.3,120)}});
 }
 const i=a.length-1;
 phases.push({kind:'hold',i,ms:380,target:shots[i]},{kind:'finalZoom',i,ms:1450},{kind:'world',i,ms:1});
 return phases;
}

export function travel(a,b,t){
 if(a.zoom===b.zoom&&a.lat===b.lat&&a.lon===b.lon)return {loc:a,zoom:a.zoom};
 const smooth=q=>q*q*(3-2*q);
 const ease=smooth(t);
 const zoom=(x,y,k)=>Math.exp(Math.log(x)+(Math.log(y)-Math.log(x))*k);
 // Pan once from the previous shot to the next. The transport follows
 // its own great-circle route, independent of the framing.
 const loc=globeLatLon(globeCameraMix(v3(a.lat,a.lon),v3(b.lat,b.lon),ease));
 const mid=Math.min(a.zoom,b.zoom,b.travelZoom);
 const out=Math.log(a.zoom/mid),back=Math.log(b.zoom/mid);
 const split=out/(out+back||1);
 const scale=out+back<.001?a.zoom:t<split?zoom(a.zoom,mid,smooth(t/split)):
  split===1?mid:zoom(mid,b.zoom,smooth((t-split)/(1-split)));
 return {loc,zoom:scale};
}
