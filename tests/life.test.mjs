import test from 'node:test';
import assert from 'node:assert/strict';
import {searchTerms,searchPathHit,searchDocumentHits,searchFiles,relatedDecisionIds,validateReviewState} from '../life/app.mjs';

const daily='每日复盘/2026/12月/2026-12-27.md';
const search=(path,text,query)=>searchDocumentHits(path,text,searchTerms(query));
const conventional='# 2026-12-27 日复盘\n\n## 当日记录\n\n唯一检索词XYZ。\n\n## 待回看\n\n稍后检查。';
test('daily review search covers normal headings, date and cross-section terms',()=>{
 for(const query of ['唯一检索词xyz','2026-12-27','唯一检索词 稍后检查']){
  const hits=search(daily,conventional,query);assert.equal(hits.length,1);assert.equal(hits[0][1],'#reviews/'+encodeURIComponent(daily));
 }
 assert.equal(search(daily,conventional,'不存在的内容').length,0);
});
test('legacy dated sections remain searchable and duplicate targets collapse',()=>{
 const raw='## 2026-12-27 早间\n\n学习了注意力。\n## 2026-12-27 晚间\n\n注意力复盘。';
 const hits=search(daily,raw,'注意力');assert.equal(hits.length,1);assert.match(hits[0][0],/早间/);
});
test('filename results use correct routes without body fetch',()=>{
 const pathHits=searchPathHit(daily,searchTerms('2026-12-27'));assert.equal(pathHits[0][1],'#reviews/'+encodeURIComponent(daily));
 assert.equal(searchPathHit('人生决策记录.md',searchTerms('人生决策'))[0][1],'#decisions');
 const annual='年度复盘/2026-12-22-写给自己.md';assert.equal(searchPathHit(annual,searchTerms('写给自己'))[0][1],'#reviews/'+encodeURIComponent(annual));
});
test('decision ids preserve explicit multi-segment and subdecision identifiers',()=>{
 assert.deepEqual(relatedDecisionIds('D-2026-001、D-101-S2、D-101-S2，D-101；XD-5、D-5-X、D-4S'),['D-2026-001','D-101-S2','D-101']);
 const md='## D-2026-001 示例决策\n\n关键词\n## D-2026-001-S2 细分决策\n\n另一个关键词';
 assert.deepEqual(search('人生决策记录.md',md,'关键词').map(row=>row[1]),['#decisions/D-2026-001','#decisions/D-2026-001-S2']);
});
test('search results arrive progressively, continue after individual failure, cap concurrency',async()=>{
 const delays={a:5,b:35,c:2,d:10};let active=0,peak=0;const outputs=[];
 await searchFiles(Object.keys(delays),async path=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,delays[path]));active--;if(path==='b')throw Error('offline');return path.toUpperCase();},(path,value,error)=>outputs.push([path,value,error?.message]),()=>true,2);
 assert.equal(peak,2);assert.equal(outputs.length,4);assert.equal(outputs[0][0],'a');assert.ok(outputs.some(([path,,error])=>path==='b'&&error==='offline'));assert.ok(outputs.some(([path,value])=>path==='d'&&value==='D'));
});
test('stale search stops starting work and cannot publish late results',async()=>{
 let current=true;const started=[],published=[];
 await searchFiles(['a','b','c','d'],async path=>{started.push(path);await new Promise(r=>setTimeout(r,path==='a'?1:15));return path;},path=>{published.push(path);current=false;},()=>current,2);
 assert.deepEqual(started,['a','b']);assert.deepEqual(published,['a']);
});
test('review view persistence validates tab/month/scroll independently',()=>{
 assert.deepEqual(validateReviewState({tab:'featured',month:'2026-11',scroll:{'':380,featured:-5,hexagrams:70}}),{tab:'featured',month:'2026-11',scroll:{'':380,featured:0,hexagrams:70}});
 assert.deepEqual(validateReviewState({tab:'invalid',month:'2026-13',scroll:{'':Infinity,featured:'3'}}),{tab:'',month:'',scroll:{'':0,featured:0,hexagrams:0}});
});
