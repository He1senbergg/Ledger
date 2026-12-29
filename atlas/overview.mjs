// Presentation only. Every source visit keeps its coordinates, id, links,
// transport and timeline position, including transfers and return journeys.
export function overviewStops(stops,groups=new Map()){
 const nearby=(a,b)=>Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos(a.lat*Math.PI/180))<.8;
 const view=stops.map(v=>{
  const name=v.overviewName||v.name;
  const item={...v,name,original:v};
  if(v.kind==='pass')return item;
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
  // At city scale, inbound and outbound flights should meet at the same
  // dot. Only use an explicitly named hub with an earlier city anchor.
  // Lighting, the record drawer and the individual trip use the raw visit.
  const hub=v.overviewName&&v.kind==='transit'&&v.original.name.includes('机场');
  if(hub&&v.anchor.name===v.name&&['city','base'].includes(v.anchor.kind)&&
     a?.anchor!==v.anchor&&b?.anchor!==v.anchor){
   v.lat=v.anchor.lat;
   v.lon=v.anchor.lon;
  }
  // A suburban rail interchange is a waypoint within a connection.
  // Keep genuine flight transfers and through cities as visible stops.
  if(!v.overviewName&&v.kind==='transit'&&v.name.endsWith('站')&&
     linked(a,v)&&linked(v,b)&&nearby(a,v)&&nearby(v,b)&&
     ['train','metro'].includes(v.transportFromPrevious)&&['train','metro'].includes(b.transportFromPrevious)){
   v.interchange=true;
  }
 }
 for(const [i,v] of view.entries()){
  const a=view[i-1];
  if(!linked(a,v))continue;
  let left=i-1,right=i;
  while(view[left].interchange)left--;
  while(view[right].interchange)right++;
  const from=view[left],to=view[right];
  if(left!==i-1||right!==i)v.connection=[left,right];
  v.localHop=!!from.anchor&&from.anchor===to.anchor&&v.transportFromPrevious!=='plane';
  v.legLabel=v.localHop?to.name:from.name+' → '+to.name;
 }
 return view;
}
