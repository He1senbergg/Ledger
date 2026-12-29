// Presentation only. Every source visit keeps its coordinates, id, links,
// transport and timeline position, including transfers and return journeys.
export function overviewStops(stops,groups=new Map(),summary=true){
 const nearby=(a,b)=>Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos(a.lat*Math.PI/180))<.8;
 const view=stops.map(v=>{
  if(!summary)return {...v};
  const name=v.overviewName||v.name;
  const item={...v,name,original:v};
  if(v.kind==='pass')return item;
  // Anchors group labels only. The route still goes to the actual airport.
  const key=JSON.stringify([v.country,name]);
  if(!groups.has(key))groups.set(key,[]);
  const anchors=groups.get(key);
  item.anchor=anchors.find(p=>nearby(v,p));
  if(!item.anchor){item.anchor=v;anchors.push(v);}
  return item;
 });
 const linked=(a,b)=>a&&b&&a.tripId===b.tripId&&b.connectFromPrevious;
 for(const [i,v] of view.entries()){
  const a=view[i-1],b=view[i+1];
  // A suburban rail interchange is a waypoint within a connection.
  // Keep genuine flight transfers and through cities as visible stops.
  if(summary&&!v.overviewName&&v.kind==='transit'&&v.name.endsWith('站')&&
     linked(a,v)&&linked(v,b)&&nearby(a,v)&&nearby(v,b)&&
     ['train','metro'].includes(v.transportFromPrevious)&&['train','metro'].includes(b.transportFromPrevious)){
   v.interchange=true;
  }
 }
 const waypoint=v=>v.interchange||v.kind==='pass';
 for(const [i,v] of view.entries()){
  const a=view[i-1];
  if(!linked(a,v))continue;
  let left=i-1,right=i;
  while(waypoint(view[left])&&linked(view[left-1],view[left]))left--;
  while(waypoint(view[right])&&linked(view[right],view[right+1]))right++;
  const from=view[left],to=view[right];
  if(to.kind==='pass'||from.kind==='pass'){
   v.legLabel=to.kind==='pass'?'途经 '+v.name:to.name;
   continue;
  }
  if(left!==i-1||right!==i){
   v.connection=[left,right];
   v.via=view.slice(left+1,right).filter(p=>p.kind==='pass').map(p=>p.name).join('、');
  }
  v.localHop=!!from.anchor&&from.anchor===to.anchor&&v.transportFromPrevious!=='plane';
  v.legLabel=v.localHop?to.name:from.name+' → '+to.name;
 }
 return view;
}
