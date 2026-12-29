const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {gunzipSync}=require('node:zlib');

const read=file=>fs.readFileSync(path.join(__dirname,'..',file));
const world=JSON.parse(gunzipSync(read('atlas/countries.bin')));
const areas=JSON.parse(gunzipSync(read('atlas/districts.bin')));
const land=read('annual/land.js').toString().split('\n');
function layer(key){
 const prefix='const TERRAIN_'+key+'_LINES=';
 return JSON.parse(land.find(l=>l.startsWith(prefix)).slice(prefix.length,-1));
}
// Exercise the exact worker lookup without starting network requests.
const worker={fetch:()=>new Promise(()=>{}),self:{}};
vm.runInNewContext(read('atlas/boundary-worker.mjs').toString(),worker);
const find=(lon,lat,country)=>worker.locate({lon,lat,country},world,areas);

// Ministry of Civil Affairs, announcement 566, coordinates in decimal degrees.
// https://www.mfa.gov.cn/wjb_673085/zzjg_673183/bjhysws_674671/bhflfg/dtdmxgfl/202505/P020250506529913936358.pdf
const points=[
 [91.711111,27.777222],[91.774167,27.5425],[92.149167,27.054722],[92.206944,27.688333],
 [92.22,27.378889],[92.864722,28.142222],[93.350278,27.713056],[93.37,27.415556],
 [93.6175,27.144167],[93.821111,27.592778],[94.072778,27.851944],[94.359167,27.683333],
 [94.393333,28.257222],[94.753333,28.886111],[94.791667,28.809167],[94.974444,29.136667],
 [95.271944,28.1425],[95.339444,28.261389],[95.975,29.097222],[96.066944,29.1875],
 [96.126389,28.314722],[96.315833,28.801667],[96.528333,28.773889],[96.610556,28.320278],
 [96.8725,27.955556],[93.205,28.4325]
];
test('all 26 reference points are inside both China and a local district',()=>{
 assert.equal(points.length,26);
 for(const [x,y] of points){
  for(const label of [undefined,'中国']){
   const {iso,city}=find(x,y,label);
   assert.equal(iso,'CHN');
   assert.ok(city);
   assert.equal(worker.distance(city,x*1e4,y*1e4,0),0);
  }
  assert.equal(worker.distance(world.CHN,x*1e4,y*1e4,0),0);
  assert.notEqual(worker.distance(world.IND,x*1e4,y*1e4,0),0);
 }
});

test('same country fill, separate local highlights and accurate offshore land',()=>{
 for(const [x,y,hint,city] of [[121.56,25.04,'台湾','台北市'],[114.17,22.32,'中国香港','香港'],
  [113.5439,22.1987,'澳门','澳门'],[134.85,48.38,'中国','佳木斯市']]){
  const m=find(x,y,hint);
  assert.equal(m.iso,'CHN');assert.equal(m.name,city);
 }
 for(const [x,y] of [[123.52,25.77],[124.567,25.896],[117.753,15.153],[113.3416,8.2645],[116.725,20.7],[79.5,35.2]]){
  assert.equal(worker.distance(world.CHN,x*1e4,y*1e4,0),0);
  assert.equal(find(x,y).iso,'CHN');
 }
 assert.equal(find(112.28,3.98,'中国').iso,undefined);
 assert.equal(areas.CHN.filter(([name])=>name==='澳门').length,1);
});

test('land borders match shared fill edges with all adjacent countries and both Kashmir sectors',()=>{
 const segment=(a,b)=>a<b?a+'|'+b:b+'|'+a;
 function edges(area){
  const set=new Set();
  for(const ring of area[4]){
   let a=ring.slice(-2).join();
   for(let i=0;i<ring.length;i+=2){
    const b=ring[i]+','+ring[i+1];
    set.add(segment(a,b));a=b;
   }
  }
  return set;
 }
 const rendered=new Set();
 for(const [,line] of layer('COUNTRY')){
  const p=line.map(xy=>xy.map(n=>Math.round(n*1e4)).join());
  for(let i=1;i<p.length;i++)rendered.add(segment(p[i-1],p[i]));
 }
 const mainland=edges(world.CHN);
 for(const code of 'PRK RUS MNG KAZ KGZ TJK AFG KAP KAI IND NPL BTN MMR LAO VNM'.split(' ')){
  const shared=[...edges(world[code])].filter(s=>mainland.has(s));
  assert.ok(shared.length>10,code);
  assert.ok(shared.every(s=>rendered.has(s)),code);
 }
 assert.equal(find(74.8,34.1,'印度').iso,undefined);
 assert.equal(find(75.6,35.3,'巴基斯坦').iso,undefined);
 assert.equal(find(77.2,28.6,'中国').iso,'IND');
 assert.equal(find(73,33.7).iso,'PAK');
 assert.ok(layer('REGION').length&&layer('CEASE').length);
});

test('the unlit base contains ten maritime segments, islands and unfilled banks',()=>{
 const sea=layer('SEA');
 assert.equal(sea.length,10);
 assert.ok(sea.some(([[x,y]])=>x>122&&y>23));
 assert.ok(sea.some(([[,y]])=>y<3.5));
 const covers=(key,x,y)=>layer(key).some(([[w,s,e,n]])=>x>=w&&x<=e&&y>=s&&y<=n);
 assert.ok(covers('REEF',112.28,3.97));
 assert.ok(covers('REEF',116.82,20.7));
 assert.ok(covers('REEF',113.23,6.31));
 assert.ok(covers('ISLAND',124.567,25.896));
});
