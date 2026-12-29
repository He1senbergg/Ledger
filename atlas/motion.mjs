/* global globePoint, globeAngle, globeLatLon, globeCameraMix, globeFrame, v3, deg, clamp */

// A single camera for adjacent local stops. Never reframe in the middle of
// an out-and-back sequence. A longer leg joins two such shots.
export function plan(s,start){
 const a=s.f.stops,points=a.map(globePoint),shots=[],phases=[];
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
   for(let k=i;k<=j;k++)shots[k]=frame;
 }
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
  const ms=a[i].localHop&&shots[i-1]===target?370:long?clamp(2550+d*10,3200,4350):clamp(920+Math.sqrt(d)*173,980,2030);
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
