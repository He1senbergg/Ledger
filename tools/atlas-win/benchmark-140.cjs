// Reproduce the 140 s benchmark with a synthetic route and the packaged launcher.
'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');

const places=[
  ['上海',31.2304,121.4737,'中国'],
  ['杭州',30.2741,120.1551,'中国'],
  ['北京',39.9042,116.4074,'中国'],
  ['东京',35.6762,139.6503,'日本'],
  ['大阪',34.6937,135.5023,'日本'],
  ['曼谷',13.7563,100.5018,'泰国'],
  ['新加坡',1.3521,103.8198,'新加坡'],
  ['吉隆坡',3.139,101.6869,'马来西亚'],
  ['伦敦',51.5074,-.1278,'英国'],
  ['爱丁堡',55.9533,-3.1883,'英国'],
  ['尼斯湖',57.3229,-4.4244,'英国'],
  ['巴黎',48.8566,2.3522,'法国'],
  ['里昂',45.764,4.8357,'法国'],
  ['苏黎世',47.3769,8.5417,'瑞士'],
  ['柏林',52.52,13.405,'德国'],
  ['慕尼黑',48.1351,11.582,'德国'],
  ['南京',32.0603,118.7969,'中国'],
  ['苏州',31.2989,120.5853,'中国']
];

const modes=['highspeed','emu','plane','metro','shinkansen','train','car','bus','walk','ferry','unknown'];
function fixture(codec){
  const stops=Array.from({length:78},(_,i)=>{
    const place=i%places.length;
    const [name,lat,lon,country]=places[place];
    const flight=[0,2,3,5,6,8,11,14,16].includes(place);
    return {id:i+1,tripId:1,overviewName:'',kind:'city',country,date:String(2024+Math.floor(i/18)),
      name,lat,lon,carry:false,confirmed:i>0,connectFromPrevious:i>0,
      transportFromPrevious:i===0?'':flight?'plane':modes[i%modes.length]};
  });
  // This order yields exactly 16,800 frames with the Atlas camera clock.
  stops.splice(7,0,stops.splice(1,1)[0]);
  [stops[15],stops[77]]=[stops[77],stops[15]];
  return {schema:1,options:{width:3840,height:2160,logicalWidth:1280,fps:120,codec},
    summary:true,lit:true,past:[],stops};
}

if(require.main===module){
  const [folder,codec='av1-fast']=process.argv.slice(2);
  assert.ok(folder&&['av1','av1-fast'].includes(codec),'Usage: node benchmark-140.cjs <Atlas folder> [av1-fast|av1]');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-140-'));
  const file=path.join(dir,'sample.atlas-job');
  try{
    fs.writeFileSync(file,JSON.stringify(fixture(codec)));
    const start=performance.now();
    const log=execFileSync(path.resolve(folder,'Atlas.exe'),[file],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','inherit']});
    const seconds=(performance.now()-start)/1000;
    assert.ok(log.includes('16800/16800'),log);
    console.log(log.trim().split('\n').slice(0,2).join('\n'));
    console.log({codec,seconds,fps:16800/seconds,bytes:fs.statSync(path.join(dir,'sample.mp4')).size});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={fixture};
