const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {gunzipSync}=require('node:zlib');

const read=file=>fs.readFileSync(path.join(__dirname,'..',file));
const world=JSON.parse(gunzipSync(read('atlas/countries.bin')));
const areas=JSON.parse(gunzipSync(read('atlas/districts.bin')));
areas.USA=JSON.parse(gunzipSync(read('atlas/places-us.bin')));
const land=read('annual/land.js').toString().split('\n');
function layer(key){
 const prefix='const TERRAIN_'+key+'_LINES=';
 return JSON.parse(land.find(l=>l.startsWith(prefix)).slice(prefix.length,-1));
}
// Exercise the exact worker lookup without starting network requests.
const worker={fetch:()=>new Promise(()=>{}),self:{}};
vm.runInNewContext(read('atlas/boundary-worker.mjs').toString(),worker);
const find=(lon,lat,country)=>worker.locate({lon,lat,country},world,areas);

test('US Census places require containment, including airport sites outside a city',()=>{
 const airport=find(-122.379,37.6213);
 assert.equal(airport.iso,'USA');
 assert.equal(airport.code,null);
 assert.equal(find(-122.4194,37.7749).name,'San Francisco');
});

test('Fujiyoshida has a usable district name',()=>{
 assert.equal(find(138.803,35.492).name,'Fujiyoshida');
});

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
 assert.ok(covers('REEF',113.232,6.321));
 assert.ok(covers('ISLAND',113.23,6.328));
 assert.ok(covers('ISLAND',124.567,25.896));
});

test('Hengqin and Gongbei stay in Zhuhai without snapping across the SAR boundary',()=>{
 for(const [x,y,name] of [
  [113.5396,22.14058194,'珠海市'],[113.53056,22.09985,'珠海市'],
  [113.545,22.21833,'珠海市'],[113.54889,22.21861,'珠海市'],
  [113.5439,22.1987,'澳门'],[113.5594,22.154,'澳门'],[114.1694,22.3193,'香港']
 ]){
  const m=find(x,y,'中国');
  assert.equal(m.name,name);
  assert.equal(worker.distance(m.city,x*1e4,y*1e4,0),0);
 }
});

test('Taiwan county seats and outlying islands have distinct, current districts',()=>{
 const seats=[
  [121.5654,25.033,'台北市'],[121.4628,25.012,'新北市'],[121.301,24.994,'桃园市'],
  [119.566,23.565,'澎湖县'],[119.949,26.16,'连江县'],[118.318,24.432,'金门县'],
  [120.488,22.67,'屏东县'],[121.146,22.755,'台东县'],[121.605,23.987,'花莲县'],
  [121.74,25.13,'基隆市'],[121.75,24.755,'宜兰县'],[120.97,24.805,'新竹市'],
  [121.014,24.83,'新竹县'],[120.82,24.56,'苗栗县'],[120.68,24.14,'台中市'],
  [120.54,24.08,'彰化县'],[120.69,23.91,'南投县'],[120.54,23.71,'云林县'],
  [120.45,23.48,'嘉义市'],[120.29,23.46,'嘉义县'],[120.2,22.99,'台南市'],[120.3,22.63,'高雄市']
 ];
 const codes=new Set();
 for(const [x,y,name] of seats){
  const m=find(x,y);
  assert.equal(m.iso,'CHN');
  assert.equal(m.name,name);
  assert.equal(worker.distance(m.city,x*1e4,y*1e4,0),0);
  codes.add(m.code);
 }
 assert.equal(codes.size,22);
});

test('one visit does not merge unrelated foreign highlights',()=>{
 for(const [x,y,code] of [[21.16,42.66,'KOS'],[20.46,44.81,'SRB'],[44.06,9.56,'SOL'],[45.34,2.04,'SOM'],[33.32,35.33,'CYN'],[33.05,34.69,'CYP']]){
  assert.equal(find(x,y).iso,code);
 }
});

test('a single island cannot light with both Japan and Russia',()=>{
 for(const [x,y] of [[147.95549,45.256389],[145.684977,43.961066]]){
  const hits=['JPN','RUS'].filter(k=>worker.distance(world[k],x*1e4,y*1e4,0)===0);
  assert.equal(hits.length,1);
  assert.equal(find(x,y).iso,hits[0]);
 }
});

test('border towns, islands and airports retain their own country fill',()=>{
 for(const [x,y,code] of [
  [-51.732659,64.198282,'GRL'],[-51.72157,64.18347,'GRL'],[173.017571,1.338188,'KIR'],[172.97696,1.3278,'KIR'],
  [7.406913,43.739646,'MCO'],[-2.95626,35.2798,'ESP'],[75.30149,42.84194,'KGZ'],
  [5.86944,50.99833,'NLD'],[5.93611,51.77667,'NLD'],[14.63971,51.73544,'DEU'],
  [-55.885107,-27.357832,'ARG'],[-70.761635,7.090664,'COL'],[-86.471497,30.400101,'USA'],
  [148.951996,-20.3581,'AUS'],[29.576401,36.141701,'GRC'],[-81.546,21.6165,'CUB'],
  [155.565002,-7.41694,'SLB'],[-88.044985,17.683792,'BLZ'],[-140.945999,-18.0748,'PYF'],
  [33.366635,35.166677,'CYP'],[63.241349,45.691357,'KAZ'],
  [24.14662,65.84811,'FIN'],[-1.79622,43.36859,'ESP'],[14.55328,12.77515,'CMR'],
  [-52.9394,65.412498,'GRL'],[156.396111,-6.711944,'SLB'],[170.231995,-19.516399,'VUT']
 ])assert.equal(find(x,y).iso,code,x+','+y);
});

test('a short offshore tolerance does not bridge an estuary or the open sea',()=>{
 assert.equal(find(110.320026,20.050002).name,'海口市');
 assert.equal(find(0,0).iso,undefined);
 assert.equal(find(113.66,22.18).name,undefined);
});

test('territories retain separate fills while sharing census data',()=>{
 for(const [lon,lat,iso,name] of [
  [-67.135,18.44415,'PRI','Cabán'],[144.90193,13.54635,'GUM','North Gayinero'],
  [-170.82445,-14.32515,'ASM','Failolo'],[-64.70582,17.74365,'VIR','Christiansted'],
  [145.72059,15.1638,'MNP','Chalan Kiya'],[105.61708,-10.4887,'IOA','Christmas Island'],
  [-68.15464,47.30635,'USA','Grand Isle'],[-99.11213,26.51795,'USA','Salineño'],
  [-106.10863,31.43115,'USA','Tornillo'],[-122.26923,48.99295,'USA','Sumas']
 ]){
  const m=find(lon,lat);
  assert.equal(m.iso,iso,name);
  assert.equal(m.name,name);
 }
});

test('Chinese coastal arrivals land inside the painted district',()=>{
 for(const [x,y,name] of [
  [121.805,31.1434,'上海市'],[120.853465,27.910572,'温州市'],[121.277114,40.936032,'锦州市'],
  [124.391639,40.145554,'丹东市'],[118.078071,24.451938,'厦门市'],
  [121.398075,37.532354,'烟台市'],[116.66808,23.371952,'汕头市']
 ]){
  const result=find(x,y);
  assert.equal(result.name,name);
  assert.equal(worker.distance(result.city,x*1e4,y*1e4,0),0);
 }
});
