// Run only in the AnnualReview-Data private repository workflow. Unit tests
// inject fake sources/clients; no real data is logged or used in fixture runs.
import {BOOK_KEYS,collectAnnual,privateClient,shanghaiDay,readTravelNotes} from './data.mjs';
import {extractFootprint} from './travel.mjs';
import {createCloudClient,CLOUD_REPO,validCloudReport} from './cloud.mjs';
import {pathToFileURL} from 'node:url';
export function targetYear(input,now=new Date()){
 const today=shanghaiDay(now),current=+today.slice(0,4);
 if(input!==undefined&&input!==''&&input!==null){
  if(!/^(19|20)\d{2}$/.test(String(input))||+input>current)throw Error('invalid year');
  return +input;
 }
 return today.endsWith('-01-01')?current-1:current;
}
export function generationPhase(year,now=new Date()){
 const day=shanghaiDay(now),end=year+'-12-31';
 return day>end?'closed':day===end?'preclose':'provisional';
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function currentRefs(tokens,request,signal){
 return Object.fromEntries(await Promise.all(BOOK_KEYS.map(async key=>[key,(await privateClient(key,tokens[key][0],{request,signal}).pin()).ref])));
}
const sameRefs=(r,refs)=>r&&BOOK_KEYS.every(k=>r.sections[k].source.ref===refs[k]);
export async function generateAnnual({year,now=new Date(),tokens,cloud,request=fetch,signal,runId='local',collect=collectAnnual,travel=readTravelNotes,refs=currentRefs,wait=sleep}){
 const day=shanghaiDay(now),phase=generationPhase(year,now),previous=await cloud.getReport(year);
 const current=await refs(tokens,request,signal);
 // Idempotence is based on immutable source versions and same cutoff date,
 // not just dates or a job claiming success. Promote 23:30 snapshot after
 // midnight without rereading unchanged journal bodies.
 if(previous&&sameRefs(previous,current)&&previous.to===(day<year+'-12-31'?day:year+'-12-31')&&previous.footprint?.complete===true){
  if(previous.generation?.phase===phase)return {state:'unchanged',report:previous};
  if(phase==='closed'&&previous.generation?.phase==='preclose'){
   const promoted={...previous,provisional:false,generation:{...previous.generation,phase,confirmedAt:now.toISOString(),runId}};
   return await saveReport(cloud,year,promoted,wait);
  }
 }
 let report;
 for(let attempt=0;attempt<3;attempt++){
  try{report=await collect(year,{today:day,tokens,request,signal});if(report.ready)break;}catch{if(signal?.aborted)throw Error('generation timed out');}
  if(attempt<2)await wait(1000*(attempt+1));
 }
 if(!report?.ready||!validCloudReport(report,year))throw Error('not all source ledgers were read; previous report preserved');
 let footprint=null,footprintStatus='足迹暂未完全取得，可稍后更新';
 if(!report.sections.life.value.review?.length){
  footprint=extractFootprint([],year,{complete:true});footprintStatus='没有已记录的日期复盘';
 }else{
  try{const t=await travel(report,{tokens,request,signal});footprint=extractFootprint(t.notes,year,{complete:t.complete,curated:t.curated});footprintStatus=t.reason||('已读取 '+t.notes.length+' 个复盘日期'+(t.complete?'':'（部分未完成）'));}
  catch{if(signal?.aborted)throw Error('generation timed out');}
 }
 // No raw records or unrelated year path listing; keep annual review index
 // and deterministic evidence excerpts only in the private annual repository.
 delete report.sections.life.value.paths;
 report={...report,footprint,footprintStatus,generation:{phase,runId,sourceDataReadAt:report.generatedAt}};
 return await saveReport(cloud,year,report,wait);
}
async function saveReport(cloud,year,report,wait){
 for(let attempt=0;attempt<4;attempt++){
  const old=await cloud.read(year,'report');
  // Do not roll back a newer completed snapshot if unexpected writers race.
  if(old?.value?.generatedAt&&Date.parse(old.value.generatedAt)>Date.parse(report.generatedAt))return {state:'newer',report:old.value};
  if(await cloud.put(year,'report',report,old?.sha))return {state:'saved',report};
  await wait(300*(attempt+1));
 }
 throw Error('private report commit conflicted repeatedly; previous report preserved');
}
async function main(){
 if(process.env.GITHUB_REPOSITORY?.toLowerCase()!==CLOUD_REPO.toLowerCase())throw Error('wrong target repository');
 const source=process.env.ANNUAL_SOURCES_TOKEN,dest=process.env.GITHUB_TOKEN;
 if(!source||!dest)throw Error('required workflow token missing');
 const year=targetYear(process.env.ANNUAL_YEAR),signal=AbortSignal.timeout(7*60_000);
 const cloud=createCloudClient([dest],{signal});
 await cloud.verified();
 const tokens=Object.fromEntries(BOOK_KEYS.map(k=>[k,[source]]));
 const result=await generateAnnual({year,tokens,cloud,signal,runId:process.env.GITHUB_RUN_ID||'manual'});
 // Never print private report, source paths or credentials.
 console.log('Annual Review '+year+': '+result.state+'; validated 5 source repositories.');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error('Annual Review generation failed; check workflow credentials, source availability and private-repo permissions. Prior report was not replaced.');process.exitCode=1;});
