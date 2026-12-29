// Resolve coordinates locally. Fetch the same three layers for every itinerary.
async function read(name){
 const response=await fetch('./'+name+'.bin?v='+(name==='countries'?6:4),{cache:'force-cache'});
 if(!response.ok)throw Error(name);
 return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}
const world={},areas={};
let request,loaded=0,failed=false;
for(const name of ['countries','districts','places-us']){
 read(name).then(rows=>{
  if(name==='countries')Object.assign(world,rows);
  else if(name==='districts')Object.assign(areas,rows);
  else areas.USA=rows;
 },()=>{failed=true;}).then(()=>{loaded++;resolvePoints();});
}
const aliases={'中国':'CHN','中国香港':'HKG','香港':'HKG','中国澳门':'MAC','澳门':'MAC','美国':'USA','英国':'GBR','爱尔兰':'IRL','日本':'JPN','韩国':'KOR','越南':'VNM','马来西亚':'MYS','新加坡':'SGP'};
const group=key=>['MAC','HKG'].includes(key)?'CHN':key;

// Even-odd ring containment with a small shoreline tolerance for coarse maps.
function distance([left,bottom,right,top,rings],x,y,limit){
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
function locate(v,world,areas){
 const x=v.lon*1e4,y=v.lat*1e4;
 let iso=aliases[v.country],best=450;
 if(!iso||world[iso]&&distance(world[iso],x,y,1200)>1200){
  iso=null;
  for(const [key,g] of Object.entries(world)){
   const d=distance(g,x,y,best);
   if(d<best){best=d;iso=key;if(!d)break;}
  }
 }
 if(!iso)return {};
 let city=null,name=null,code=null;
 best=300;
 for(const [i,row] of (areas[iso]||[]).entries()){
  if(x<row[1]-best||x>row[3]+best||y<row[2]-best||y>row[4]+best)continue;
  const g=row.slice(1),d=distance(g,x,y,best);
  if(d<best){
   city=g;name=row[0];code=iso+i;best=d;
   if(!d)break;
  }
 }
 return {iso:group(iso),city,name,code};
}
function resolvePoints(){
 if(!request||!loaded)return;
 const {seq,points}=request,shapes={},matches={};
 for(const v of points){
  const {iso,city,name,code}=locate(v,world,areas);
  if(world[iso])shapes[iso]=world[iso];
  if(city)shapes[code]=city;
  matches[v.id]={iso:world[iso]?iso:null,code,name};
 }
 self.postMessage({seq,matches,shapes,ready:loaded===3,failed});
}
self.onmessage=({data})=>{request=data;resolvePoints();};
