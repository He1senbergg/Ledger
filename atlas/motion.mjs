/* global globePoint, globeAngle, globeLatLon, globeCameraMix, globeFrame, v3, deg, clamp */

// A single camera for adjacent local stops. Never reframe in the middle of
// an out-and-back sequence. A longer leg joins two such shots.
export function plan(s,start){
 const a=s.f.stops,points=a.map(globePoint),shots=[],phases=[];
 const distance=(i,j)=>deg(globeAngle(points[i],points[j]));
 for(const group of s.chapters){
  for(let i=group.start;i<=group.end;){
   let j=i;
   while(j<group.end){
    let fits=true;
    for(let k=i;k<=j;k++)if(distance(k,j+1)>1.65){fits=false;break;}
    if(!fits)break;
    j++;
   }
   const frame=globeFrame(s,{start:i,end:j});
   if(i===j){
    const near=Math.min(i>group.start?distance(i,i-1):180,i<group.end?distance(i,i+1):180);
    frame.zoom=clamp(34/Math.max(near,1),4.5,23);
   }else frame.zoom=Math.min(120,frame.zoom*.89);
   // Limit automatic close-ups to the raster resolution at this location.
   const key=Math.floor((frame.lon+180)/2.5)+','+Math.floor((90-frame.lat)/2.5);
   const native=typeof TERRAIN_HIRES_INDEX!=='undefined'&&TERRAIN_HIRES_INDEX[key];
   const radius=Math.min(s.width*.414,s.height*.43);
   frame.zoom=Math.min(frame.zoom,native?Math.max(46,19500/radius):19);
   for(let k=i;k<=j;k++)shots[k]=frame;
   i=j+1;
  }
 }
 const first=shots[start];
 if(globeAngle(v3(s.lat,s.lon),v3(first.lat,first.lon))>.0005||Math.abs(s.zoom-first.zoom)>.01){
  phases.push({kind:'focus',i:start,ms:720,target:first});
 }
 for(let i=start+1;i<a.length;i++){
  const d=distance(i-1,i),target=shots[i];
  const linked=a[i].connectFromPrevious&&a[i-1].tripId===a[i].tripId;
  if(d<.015&&shots[i-1]===target)continue;
  if(!linked||d<.015){
   phases.push({kind:'relocate',i,ms:d<.015?480:1050,target});
   continue;
  }
  const long=d>26;
  const ms=long?clamp(2550+d*10,3200,4350):clamp(920+Math.sqrt(d)*173,980,2030);
  phases.push({kind:'fly',i,from:i-1,ms,long,drift:Math.min(.62,2/d),target:{...target,travelZoom:clamp(64/d,1.3,120)}});
 }
 const i=a.length-1;
 phases.push({kind:'hold',i,ms:380,target:shots[i]},{kind:'finalZoom',i,ms:1450},{kind:'world',i,ms:1});
 return phases;
}

export function travel(a,b,t){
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
