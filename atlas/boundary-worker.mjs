// Resolve coordinates locally. Fetch the same three layers for every itinerary.
async function read(name){
 const response=await fetch('./'+name+'.bin?v='+(name==='places-us'?4:name==='districts'?10:9),{cache:'force-cache'});
 if(!response.ok)throw Error(name);
 return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}
const aliases={'中国':'CHN','中国香港':'CHN','香港':'CHN','中国澳门':'CHN','澳门':'CHN','台湾':'CHN','中国台湾':'CHN','美国':'USA','英国':'GBR','爱尔兰':'IRL','日本':'JPN','韩国':'KOR','越南':'VNM','马来西亚':'MYS','新加坡':'SGP'};

// Census files group territories with the reporting country. Keep their map codes separate.
const districtSource={PRI:'USA',GUM:'USA',ASM:'USA',VIR:'USA',MNP:'USA',IOA:'AUS'};

// Even-odd ring containment with a small shoreline tolerance for coarse maps.
export function distance([left,bottom,right,top,rings],x,y,limit){
 if(x<left-limit||x>right+limit||y<bottom-limit||y>top+limit)return Infinity;
 let inside=false,best=Infinity;
 for(const ring of rings){
  let a=ring.at(-2),b=ring.at(-1);
  for(let i=0;i<ring.length;i+=2){
   const u=ring[i],v=ring[i+1],dx=u-a,dy=v-b;
   if((v>y)!==(b>y)&&x<a+dx*(y-b)/dy)inside=!inside;
   const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
   best=Math.min(best,(x-a-t*dx)**2+(y-b-t*dy)**2);
   a=u;b=v;
  }
 }
 return inside?0:Math.sqrt(best);
}
export function locate(v,world,areas){
 const x=v.lon*1e4,y=v.lat*1e4;
 // An exact hit always wins over a nearby coast or a manually entered label.
 const hint=aliases[v.country];
 let iso=null,best=450;
 for(const [key,g] of Object.entries(world)){
  if(key.endsWith('_band'))continue;
  const d=distance(g,x,y,best);
  if(d<best||d===best&&key===hint){best=d;iso=key;}
  if(!best)break;
 }
 if(!iso||iso==='KAI'||iso==='KAP')return {};
 let city=null,name=null,code=null;
 // A missing district on land must not light the opposite shore of the estuary.
 const offshore=best>0&&best<=20;
 // Census places are not a continuous partition. Gaps can be real.
 const source=districtSource[iso]||iso;
 best=source==='USA'?0:iso==='CHN'?(offshore?best+1:0):300;
 for(const [i,row] of (areas[source]||[]).entries()){
  if(x<row[1]-best||x>row[3]+best||y<row[2]-best||y>row[4]+best)continue;
  const g=row.slice(1),d=distance(g,x,y,best);
  if(d===0||d<best){
   city=g;name=row[0];code=iso+i;best=d;
   if(!d)break;
  }
 }
 return {iso,city,name,code};
}
export function matchRegions(points,world,areas){
 const shapes={},matches=Object.create(null);
 for(const v of points){
  const {iso,city,name,code}=locate(v,world,areas);
  if(world[iso])shapes[iso]=world[iso];
  if(world[iso+'_band'])shapes[iso+'_band']=world[iso+'_band'];
  if(city)shapes[code]=city;
  matches[v.id]={iso:world[iso]?iso:null,code,name};
 }
 return {matches,shapes};
}
if(typeof WorkerGlobalScope!=='undefined'){
 const world={},areas={};
 let request,loaded=0,failed=false;
 function resolvePoints(){
  if(!request||!loaded)return;
  self.postMessage({seq:request.seq,...matchRegions(request.points,world,areas),ready:loaded===3,failed});
 }
 for(const name of ['countries','districts','places-us']){
  read(name).then(rows=>{
   if(name==='countries')Object.assign(world,rows);
   else if(name==='districts')Object.assign(areas,rows);
   else areas.USA=rows;
  },()=>{failed=true;}).then(()=>{loaded++;resolvePoints();});
 }
 self.onmessage=({data})=>{request=data;resolvePoints();};
}
