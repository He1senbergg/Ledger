import {cloudTokens, createCloudClient} from '../annual/cloud.mjs?v=atlas-1';
import {curatedFootprint} from '../annual/narrative.mjs?v=atlas-2';
import {FIRST_REVIEW_YEAR, localDay} from '../annual/prompt-state.mjs';

const LOCAL_KEY='atlasledger.visits.v1';
const modes=['highspeed','emu','ferry','plane','metro','shinkansen','train','car','bus','walk','unknown'];
const kinds=['city','mountain','transit','pass','base','place'];
const readOnly=()=>new URLSearchParams(globalThis.location?.search).get('readonly')==='1';
const cloud=()=>createCloudClient(cloudTokens(),{signal:AbortSignal.timeout(25000)});
const pointKey=v=>'p:'+v.lat.toFixed(4)+','+v.lon.toFixed(4);
const empty=()=>({schema:1,visits:[]});
let storageMode='unavailable', original=new Map(), overrides=new Map();

function dateValid(value){
 if(value==='')return true;
 if(!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)||Number(value.slice(0,4))<1)return false;
 const day=value.length===4?value+'-01-01':value.length===7?value+'-01':value;
 const d=new Date(day+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day;
}

function manualVisit(v,uid){
 const text=(s,max=100)=>{
  if(s==null)return '';
  if(typeof s!=='string'||s.trim().length>max)throw Error('文字格式有误或超过 '+max+' 字。');
  return s.trim();
 };
 const {lat,lon}=v,name=text(v.name),date=text(v.date),kind=v.kind||'place',tripId=text(v.tripId,90);
 if(!name||!kinds.includes(kind))throw Error('请填写地名并选择地点类型。');
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('纬度范围为 ±90°，经度范围为 ±180°。');
 if(!dateValid(date))throw Error('请检查到访日期，可只填年份、年月或留空。');
 return {uid,name,lat,lon,date,kind,overviewName:text(v.overviewName,32),country:text(v.country),title:text(v.title),evidence:text(v.evidence,1000),
  tripId,tripTitle:text(v.tripTitle),connectFromPrevious:!!tripId&&v.connectFromPrevious===true,
  transportFromPrevious:modes.includes(v.transportFromPrevious)?v.transportFromPrevious:''};
}

function checkedFile(data,source){
 if(data?.schema!==1||!Array.isArray(data.visits))throw Error('足迹文件格式有误。');
 const seen=new Set();
 for(const v of data.visits){
  if(typeof v?.uid!=='string'||!v.uid.startsWith(source+':')||seen.has(v.uid))throw Error('到访编号无效。');
  manualVisit(v,v.uid);
  seen.add(v.uid);
 }
 if(data.routes!==undefined){
  if(source!=='cloud'||!Array.isArray(data.routes))throw Error('行程格式有误。');
  const ids=new Set();
  for(const r of data.routes){
   if(!/^\d{4}:/.test(r.id)||ids.has(r.id)||!Array.isArray(r.stops)||!r.stops.length)throw Error('行程格式有误。');
   ids.add(r.id);
   for(const v of r.stops)manualVisit(v,v.uid);
  }
 }
 return data;
}

function localFile(){
 const raw=localStorage.getItem(LOCAL_KEY);
 return raw===null?empty():checkedFile(JSON.parse(raw),'local');
}

async function annualVisits(client,warnings){
 let years;
 try{years=await client.listAnnualYears();}
 catch{warnings.push('历年目录读取失败，仅尝试读取近年记录。');}
 if(!years?.length){
  const last=Math.max(FIRST_REVIEW_YEAR,Number(localDay().slice(0,4)));
  years=Array.from({length:last-FIRST_REVIEW_YEAR+1},(_,i)=>FIRST_REVIEW_YEAR+i);
 }
 const result=[],canceled=[];
 for(const year of years){
  try{
   const narrative=await client.getNarrative(year);
   const input=narrative?.footprint??(await client.getReport(year))?.footprint;
   if(!input)continue;
   const stops=input.stops.filter(s=>s?.status!=='canceled'&&s?.status!=='cancelled');
   const footprint=curatedFootprint({...input,stops},year);
   for(const plan of footprint?.canceled||[]){
    canceled.push({...plan,tripId:plan.tripId?year+':'+plan.tripId:''});
   }
   const complete=footprint&&footprint.stops.length===stops.length;
   if(!complete)warnings.push(year+' 年有地点未能载入。');
   for(const [i,stop] of (footprint?.stops||[]).entries()){
    const uid='annual:'+year+':'+i;
    result.push({...stop,manual:false,uid,tripId:year+':'+(stop.tripId||'__ungrouped'),tripTitle:stop.tripTitle||stop.tripId||year+' 年未分组',
     connectFromPrevious:complete&&stops.length===input.stops.length&&i>0&&stop.connectFromPrevious,
     previousUid:'annual:'+year+':'+(i-1)});
   }
  }catch{warnings.push(year+' 年足迹未能读取。');}
 }
 return {annual:result,canceled};
}

export async function loadAtlas(){
 const warnings=[];
 let local=[],remote=[],annual=[],canceled=[],routes=[],mode='unavailable';
 try{local=localFile().visits;mode='local';}
 catch{warnings.push('本机足迹无法读取，请检查浏览器存储。');}
 try{
  if(cloudTokens().length){
   mode='unavailable';
   const client=cloud();
   await client.verified();
   const [file,history]=await Promise.allSettled([client.getAtlas(),annualVisits(client,warnings)]);
   if(history.status==='fulfilled')({annual,canceled}=history.value);
   else warnings.push('历年足迹未能读取。');
   if(file.status==='rejected')throw file.reason;
   const remoteFile=file.value?checkedFile(file.value.value,'cloud'):empty();
   remote=remoteFile.visits;
   routes=remoteFile.routes||[];
   mode='cloud';
   if(local.length)warnings.push(local.length+' 条本机记录仅保存在此浏览器。');
  }else if(mode==='local')warnings.push('未连接年度私仓，补录只保存在此浏览器。');
 }catch{
  mode='unavailable';
  warnings.push('私仓足迹读取失败，请检查连接后刷新。');
 }
 storageMode=readOnly()?'readonly':mode;
 if(readOnly())warnings.push('当前为只读模式。');
 const manual=[...local,...remote];
 original=new Map(manual.map(v=>[v.uid,JSON.stringify(v)]));
 overrides=new Map(routes.map(r=>[r.id,JSON.stringify(r)]));
 const places=new Map(annual.map(v=>[pointKey(v),v.id]));
 const groups=routes.map(r=>r.stops.map((v,i)=>({
  ...manualVisit(v,'edited:'+r.id+':'+i),tripId:r.id,manual:false,edited:true,
  dateLabel:v.dateLabel||v.date,confirmed:v.confirmed!==false
 })));
 const ordered=new Map();
 const singles=annual.filter(v=>!overrides.has(v.tripId));
 for(const v of manual){
  const item={...manualVisit(v,v.uid),manual:true,dateLabel:v.date||'日期不详',confirmed:true};
  if(Number.isInteger(v.order)&&v.tripId){
   if(!ordered.has(v.tripId))ordered.set(v.tripId,[]);
   ordered.get(v.tripId).push({...item,order:v.order});
  }else singles.push(item);
 }
 for(const values of ordered.values())groups.push(values.sort((a,b)=>a.order-b.order));
 const visits=[...singles.map(v=>[v]),...groups].sort((a,b)=>a[0].date.localeCompare(b[0].date)).flat();
 for(const [i,v] of visits.entries()){
  v.id=places.get(pointKey(v))||pointKey(v);
  const previous=visits[i-1];
  v.routeLink=v.connectFromPrevious;
  const linked=v.edited||v.manual?previous?.tripId===v.tripId:previous?.uid===v.previousUid;
  if(!linked)v.connectFromPrevious=false;
  delete v.previousUid;
 }
 return {visits,canceled,warning:warnings.join(' '),storageMode};
}

async function change(uid,input){
 const editing=!!uid,expected=original.get(uid);
 if(editing&&!expected)throw Error('只能修改手动补录的足迹，请刷新后重试。');
 const source=editing?uid.split(':')[0]:storageMode;
 uid=uid||source+':'+crypto.randomUUID();
 const next=input?manualVisit(input,uid):null;
 const conflict='这条足迹已在别处修改，请刷新后核对。';
 function update(file){
  const i=file.visits.findIndex(v=>v.uid===uid),actual=file.visits[i];
  if(JSON.stringify(actual)!==expected)throw Error(conflict);
  if(!next)file.visits.splice(i,1);
  else if(i<0)file.visits.push(next);
  else file.visits[i]={...actual,...next};
  return file;
 }
 return writeFile(source,uid,update);
}

async function writeFile(source,uid,update){
 if(readOnly()||storageMode==='readonly')throw Error('当前为只读模式。');
 if(storageMode==='unavailable'||(source==='cloud'&&storageMode!=='cloud'))throw Error('请先连接年度私仓或刷新重试。');
 if(source==='local'){
  const save=()=>{
   let current;
   try{current=localFile();}catch{throw Error('无法核对本机足迹，未保存。');}
   const file=update(current);
   try{localStorage.setItem(LOCAL_KEY,JSON.stringify(file));}
   catch{throw Error('浏览器存储不足或不可用，未保存。');}
  };
  if(globalThis.navigator?.locks)await navigator.locks.request(LOCAL_KEY,save);
  else save();
  return uid;
 }
 const client=cloud();
 for(let attempt=0;attempt<3;attempt++){
  const snapshot=await client.getAtlas().catch(()=>{throw Error('无法核对私仓足迹，未保存。');});
  const file=update(snapshot?checkedFile(snapshot.value,'cloud'):empty());
  if(new TextEncoder().encode(JSON.stringify(file)).length>=1000000)throw Error('足迹文件已达到容量限制，未保存。');
  try{
   if(await client.putAtlas(file,snapshot?.sha))return uid;
  }catch(error){
   if([401,403].includes(error.status))throw Error('年度私仓缺少写入权限，未保存。');
   throw Error('未能确认保存结果，请刷新核对后再试。');
  }
 }
 throw Error(conflict);
}
export const saveVisit=visit=>change(visit.uid,visit);
export async function removeVisit(uid){
 if(!uid)throw Error('未选择足迹。');
 await change(uid,null);
}

// Keep edited routes in playback order. Only unedited observations use date order.
export async function saveRoute({id,title,stops},reset=false){
 const imported=/^\d{4}:/.test(id);
 if(reset&&imported&&!overrides.has(id))throw Error('没有可还原的行程。');
 const old=[...original.values()].map(s=>JSON.parse(s)).filter(v=>id&&v.tripId===id);
 if(reset&&!imported&&!old.length)throw Error('找不到这趟行程。');
 const source=imported?'cloud':old[0]?.uid.split(':')[0]||storageMode;
 if(old.some(v=>!v.uid.startsWith(source+':')))throw Error('同名行程分属本机和私仓，请先分别改名。');
 if(!reset&&(!title.trim()||!stops.length))throw Error('请填写行程名称并至少保留一站。');
 const key=id||'trip:'+crypto.randomUUID();
 const expected=overrides.get(key);
 const rows=reset?[]:stops.map((v,i)=>{
  const uid=source+':'+crypto.randomUUID();
  const link=i>0&&!!v.transportFromPrevious;
  const entry=manualVisit({...v,tripTitle:title,tripId:key,connectFromPrevious:link},uid);
  if(!link)entry.transportFromPrevious='';
  if(imported)return {...entry,confirmed:v.confirmed!==false,dateLabel:v.dateLabel||v.date};
  return {...entry,order:i};
 });
 return writeFile(source,key,file=>{
  const conflict='这趟行程已在别处修改，请刷新后核对。';
  if(imported){
   file.routes??=[];
   const existing=file.routes.find(r=>r.id===key);
   if(JSON.stringify(existing)!==expected)throw Error(conflict);
   file.routes=file.routes.filter(r=>r.id!==key);
   if(!reset)file.routes.push({id:key,stops:rows});
  }else{
   if(JSON.stringify(file.visits.filter(v=>v.tripId===key))!==JSON.stringify(old))throw Error(conflict);
   file.visits=[...file.visits.filter(v=>v.tripId!==key),...rows];
  }
  return file;
 });
}
