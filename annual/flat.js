'use strict';
function drawFlatGlobe(s){
 const ctx=s.ctx,W=s.width,H=s.height;if(!W||!H||!ctx)return;let ww=Math.min(W-20,(H-36)*2),hh=ww/2,x0=(W-ww)/2,y0=(H-hh)/2;
 // Prefer the standard world map unless a Pacific-centered map keeps more of
 // the connected paths on screen. Both geographic layers share this seam.
 const wrap=v=>((v+180)%360+360)%360-180;
 const seamCount=center=>s.f.stops.slice(1).reduce((n,b,i)=>{const a=s.f.stops[i];return n+((!s.f.real||b.connectFromPrevious)&&Math.abs(wrap(a.lon-center)-wrap(b.lon-center))>180?1:0)},0);
 s.flatCenter=seamCount(180)<seamCount(0)?180:0;
 const proj=(lat,lon)=>[x0+(wrap(lon-s.flatCenter)+180)/360*ww,y0+(90-lat)/180*hh];
 ctx.clearRect(0,0,W,H);ctx.fillStyle='#153740';ctx.fillRect(x0,y0,ww,hh);ctx.strokeStyle='#4b9ba06d';ctx.lineWidth=1;ctx.strokeRect(x0,y0,ww,hh);
 ctx.save();ctx.beginPath();ctx.rect(x0,y0,ww,hh);ctx.clip();ctx.strokeStyle='#7ed9cf25';ctx.lineWidth=.6;
 for(let a=-60;a<=60;a+=30){let y=proj(a,0)[1];ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x0+ww,y);ctx.stroke()}
 for(let l=-180;l<=180;l+=30){let x=proj(0,l)[0];ctx.beginPath();ctx.moveTo(x,y0);ctx.lineTo(x,y0+hh);ctx.stroke()}
 drawEarth(s,1,0,0,[x0,y0,ww,hh]);
 ctx.globalAlpha=1;drawGeography(s,ctx,v=>[...proj(deg(Math.asin(clamp(v[1],-1,1))),deg(Math.atan2(v[2],v[0]))),1],1,true);
 const end=s.showAll?s.f.stops.length-1:s.index;
 for(let i=1;i<=end;i++){
  let a=s.f.stops[i-1],b=s.f.stops[i];if(a.id===b.id||s.f.real&&!b.connectFromPrevious||(a.tripId&&b.tripId&&a.tripId!==b.tripId))continue;let av=v3(a.lat,a.lon),bv=v3(b.lat,b.lon),prev=null;ctx.beginPath();
  for(let j=0;j<=90*(i===s.index&&!s.showAll?(s.routeProgress??1):1);j++){let p=routePoint(v=>[...proj(deg(Math.asin(clamp(v[1],-1,1))),deg(Math.atan2(v[2],v[0]))),1],av,bv,j/90);if(prev&&Math.abs(p[0]-prev[0])<ww*.5)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prev=p}
  ctx.strokeStyle=b.confirmed?'#cce8b3cf':'#e5bf7dba';ctx.lineWidth=i===s.index&&!s.showAll?2:1.15;ctx.setLineDash(b.confirmed?[]:[4,3]);ctx.stroke();routeArrow(ctx,v=>[...proj(deg(Math.asin(clamp(v[1],-1,1))),deg(Math.atan2(v[2],v[0]))),1],av,bv,i===s.index&&!s.showAll?(s.routeProgress??1):1,W,H,'#d7efc9')
 }
 ctx.setLineDash([]);let cancelProject=v=>[...proj(deg(Math.asin(clamp(v[1],-1,1))),deg(Math.atan2(v[2],v[0]))),1];drawCancelLines(s,ctx,cancelProject,true);ctx.restore();
 let stops=s.f.stops,done=new Map();for(let i=0;i<=end;i++)done.set(stops[i].id,i);done.set(stops[s.index].id,s.index);s.markers=[];let boxes=[];
 let ordered=[...done.values()].sort((a,b)=>(stops[b].id===stops[s.index].id?1:0)-(stops[a].id===stops[s.index].id?1:0));
 for(let i of ordered){let city=stops[i],p=proj(city.lat,city.lon),selected=city.id===stops[s.index].id;ctx.fillStyle=selected?'#fff0ad':'#b9e8c3';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=selected?13:5;ctx.beginPath();drawPlaceMarker(ctx,p,selected,city.kind);ctx.fill();ctx.shadowBlur=0;s.markers.push({x:p[0],y:p[1],index:i});
  ctx.font=(selected?'600 13px':'500 11px')+' system-ui,sans-serif';let txt=city.name,tw=ctx.measureText(txt).width;
  for(let q of [[p[0]+7,p[1]-7],[p[0]-tw-7,p[1]-7],[p[0]+7,p[1]+13],[p[0]-tw-7,p[1]+13]]){let x=clamp(q[0],3,W-tw-4),y=clamp(q[1],13,H-5),box={x:x-2,y:y-14,r:x+tw+2,b:y+3};if(boxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;boxes.push(box);ctx.lineWidth=4;ctx.strokeStyle='#0d2430';ctx.strokeText(txt,x,y);ctx.fillStyle=selected?'#fff1c8':'#d7f0da';ctx.fillText(txt,x,y);break}
 }
 drawCancelMarks(s,ctx,cancelProject,boxes);
}
