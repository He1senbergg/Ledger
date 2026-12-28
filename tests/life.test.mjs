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

test('diet latest means 10 distinct recorded days, not a calendar window; directory levels include only actual records',async()=>{
 const {dietDays,dietLevel}=await import('../life/app.mjs');
 const dates=['2026-12-27','2026-12-02','2026-10-12','2026-08-03','2026-02-14','2026-01-05','2025-12-30','2025-05-01','2025-02-02','2024-12-01','2024-10-04'];
 const paths=dates.map(date=>'饮食记录/'+date.slice(0,4)+'/'+Number(date.slice(5,7))+'月/'+date+'.md');
 const days=dietDays([...paths.reverse(),'饮食记录/2026/02月/2026-02-14.md','饮食记录/2026/2月/2026-02-30.md','饮食记录/食堂点餐方案.md','饮食记录/2026/12月/图片/2026-12-28.md']);
 assert.deepEqual(days.map(x=>x.date),dates);
 assert.equal(days.find(x=>x.date==='2026-02-14').path,'饮食记录/2026/2月/2026-02-14.md');
 assert.deepEqual(dietLevel(days).rows.map(x=>x.date),dates.slice(0,10));
 assert.deepEqual(dietLevel(days,'dates').rows.map(x=>x.label),['2026年','2025年','2024年']);
 assert.deepEqual(dietLevel(days,'dates:2026').rows.map(x=>x.label),['12月','10月','8月','2月','1月']);
 assert.equal(dietLevel(days,'dates:2026-12').parent,'dates:2026');
 assert.deepEqual(dietLevel(days,'dates:2026-12').rows.map(x=>x.date),dates.slice(0,2));
 assert.deepEqual(dietLevel([]).rows,[]);
 assert.throws(()=>dietLevel(days,'dates:2026-13'));
});

test('monthly meal review follows last day of its month and precedes next month; invalid folders and file dates are excluded',async()=>{
 const {dietDays,dietLevel,mealEntry,orderDietSearchRows}=await import('../life/app.mjs');
 const path=date=>'饮食记录/'+date.slice(0,4)+'/'+Number(date.slice(5,7))+'月/'+date+'.md';
 const wanted=['2027-01-01','2026-12','2026-12-31','2026-12-29','2026-12-28','2026-11','2026-11-30'];
 const paths=[...wanted.map(path).reverse(),'饮食记录/2025/12月/2026-12.md','饮食记录/2026/11月/2026-12.md','饮食记录/2026/12月/2026-11-30.md',path('2026-13'),path('2026-02-29')];
 const rows=dietDays(paths);
 assert.deepEqual(rows.map(x=>x.date),wanted);
 assert.equal(rows[1].type,'monthly');assert.equal(rows[1].label,'2026-12 · 月度复盘');
 assert.equal(rows[2].type,'daily');
 assert.deepEqual(dietLevel(rows,'dates:2026-12').rows.map(x=>x.date),wanted.slice(1,5));
 assert.equal(mealEntry(path('2026-13')),null);
 assert.equal(searchPathHit(path('2026-12'),searchTerms('2026-12'))[0][0],'2026-12 · 月度复盘');
 assert.equal(search(path('2026-12'),'# 合成标题\n测试内容','测试内容')[0][0],'2026-12 · 月度复盘');
 const hits=[...wanted].reverse().map(date=>searchPathHit(path(date),searchTerms('饮食记录'))[0]);
 const other=['其它','#reviews/example','', ''];hits.splice(2,0,other);
 const ordered=orderDietSearchRows(hits);
 assert.equal(ordered[2],other);
 assert.deepEqual(ordered.filter(x=>x!==other).map(x=>decodeURIComponent(x[1].slice(6))),wanted.map(path));
});
