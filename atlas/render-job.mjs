const kinds=['city','mountain','transit','pass','base','place'];
const transport=['','highspeed','emu','ferry','plane','metro','shinkansen','train','car','bus','walk','unknown'];
const fields=['id','tripId','name','overviewName','country','date','lat','lon','kind','transportFromPrevious',
 'connectFromPrevious','confirmed','carry'];
const maxVisits=4096;
const videoFields=['width','height','logicalWidth','fps'];
const codecs=['avc','avc-fast','hevc','av1','av1-fast'];
export const windowsPreset=codec=>codec==='av1-fast'?1:codec==='avc-fast'||codec==='av1'?4:5;
export const windowsBitrate=({width,height,fps,codec})=>
 Math.max(8000000,Math.round(width*height*fps*(codec==='av1-fast'?400e6/(3840*2160*120):windowsPreset(codec)===4 ? .24 : .16)));
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const label=text=>typeof text==='string'&&text.length<=100&&
 !/[<>\\/:\u0000-\u001f\u007f]|\.\.|github_pat_|gh[pousr]_/i.test(text);
const within=(n,max)=>Number.isFinite(n)&&Math.abs(n)<=max;
const id=n=>Number.isInteger(n)&&n>=0&&n<=maxVisits;

export function validateJob(job){
 const legacy=exact(job?.options,videoFields);
 if(!exact(job,['schema','options','summary','lit','stops','past'])||job.schema!==1||
    typeof job.summary!=='boolean'||typeof job.lit!=='boolean'||
    !Array.isArray(job.stops)||!job.stops.length||!Array.isArray(job.past)||
    job.stops.length+job.past.length>maxVisits||
    (!legacy&&!exact(job.options,[...videoFields,'codec'])))throw Error('任务格式不正确，或足迹超过 '+maxVisits+' 条。');
 if(!legacy&&!codecs.includes(job.options.codec))throw Error('任务编码格式无效，请选择 H.264、HEVC 或 AV1。');
 const {width,height,logicalWidth,fps}=job.options;
 const logicalHeight=logicalWidth*height/width;
 if(![width,height].every(n=>Number.isInteger(n)&&n%2===0&&n>=128&&n<=3840)||
    width*height>8912896||![30,60,120].includes(fps)||
    !Number.isFinite(logicalWidth)||logicalHeight<479.99||logicalHeight>960.01)
  throw Error('不支持此视频规格，请选择 4K 或更低分辨率和常规画面比例。');
 for(const v of [...job.stops,...job.past]){
  if(!exact(v,fields)||!id(v.id)||!v.id||!id(v.tripId)||!label(v.name)||!v.name.trim()||
     !label(v.overviewName)||!label(v.country)||!within(v.lat,90)||!within(v.lon,180)||
     typeof v.date!=='string'||(v.date!==''&&!/^\d{4}$/.test(v.date))||
     !kinds.includes(v.kind)||!transport.includes(v.transportFromPrevious)||
     typeof v.connectFromPrevious!=='boolean'||typeof v.confirmed!=='boolean'||typeof v.carry!=='boolean')
   throw Error('任务中的地点、年份或路线信息无效，请检查地名和特殊字符。');
 }
 return legacy?{...job,options:{...job.options,codec:'avc'}}:job;
}

export function createJob({f,client},{width,height,logicalWidth,fps,codec='avc'}){
 const places=new Map(),trips=new Map();
 function number(map,key){
  if(!map.has(key))map.set(key,map.size+1);
  return map.get(key);
 }
 // Only equality matters for grouping. Keep private source identifiers out of the file.
 function visit(view){
  const v=view.original||view;
  return {id:number(places,v.id),tripId:v.tripId?number(trips,v.tripId):0,
   name:v.name,overviewName:v.overviewName||'',country:v.country||'',date:v.date.slice(0,4),
   lat:v.lat,lon:v.lon,kind:v.kind,transportFromPrevious:v.transportFromPrevious||'',
   connectFromPrevious:!!v.connectFromPrevious,confirmed:!!v.confirmed,carry:!!v.carry};
 }
 const {summary,lit}=client;
 const anchors=new Set(f.stops.map(v=>v.anchor));
 const past=lit?client.past:client.past.filter(v=>anchors.has(v.original||v));
 return validateJob({schema:1,options:{width,height,logicalWidth,fps,codec},summary,lit,
  stops:f.stops.map(visit),past:past.map(visit)});
}
