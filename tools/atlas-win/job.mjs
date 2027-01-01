import {open,readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {validateJob} from '../../atlas/render-job.mjs';
import {initAtlas} from '../../atlas/paint.mjs';
import {regionPoints} from '../../atlas/regions.mjs?v=16';
import {matchRegions} from '../../atlas/boundary-worker.mjs';

export async function readJob(path){
 if(typeof path!=='string'||!/[.]atlas-job$/i.test(path)||/^[\\/]{2}/.test(path)||
    path.replace(/^[a-z]:[\\/]/i,'').includes(':')||path.split(/[\\/]/).includes('..'))
  throw Error('请选择本机上的 .atlas-job 文件。');
 const file=await open(path,'r');
 let job;
 try{
  const stat=await file.stat();
  if(!stat.isFile()||stat.size>4*1024*1024)throw Error('任务文件无效或超过 4 MiB。');
  const buffer=Buffer.alloc(stat.size);
  const {bytesRead}=await file.read(buffer);
  if(bytesRead!==stat.size)throw Error('任务文件读取不完整。');
  try{job=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer));}
  catch{throw Error('无法解析任务文件，请从 Atlas 重新下载。');}
 }finally{await file.close();}
 return validateJob(job);
}

async function layer(name){
 const bytes=await readFile(new URL('../../atlas/'+name+'.bin',import.meta.url));
 return JSON.parse(gunzipSync(bytes));
}

export async function initJob(job){
 const [world,areas,usa]=await Promise.all([layer('countries'),layer('districts'),layer('places-us')]);
 areas.USA=usa;
 const resolved=matchRegions(regionPoints(job.stops,job.past),world,areas);
 return initAtlas(job,{resolved,update(){},regionCount(){}});
}
