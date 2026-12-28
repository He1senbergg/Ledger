import test from 'node:test';
import assert from 'node:assert/strict';
import {validNarrative,narrativeMarkdown} from '../annual/narrative.mjs';
import {createCloudClient,CLOUD_REPO} from '../annual/cloud.mjs';
const sample=()=>({schema:1,year:2026,asOf:'2026-12-28',author:'Test',title:'Synthetic title',subtitle:'Synthetic subtitle',opening:['Fictional opening'],chapters:['life','finance','time','learn','weekly'].map(view=>({view,heading:'Fictional '+view,paragraphs:['Fictional text']})),closing:{heading:'Fictional closing',paragraphs:['Fictional close']},slides:[{heading:'Start',title:'One',text:'Synthetic'},{heading:'End',title:'Two',text:'Synthetic'}],notes:['Fictional sources']});
test('valid private editorial schema, malformed years or duplicate chapter rejected',()=>{
 const s=sample();assert.equal(validNarrative(s,2026),true);assert.equal(validNarrative(s,2025),false);
 assert.equal(validNarrative({...s,asOf:'2026-02-31'},2026),false);
 assert.equal(validNarrative({...s,chapters:[...s.chapters.slice(0,4),s.chapters[0]]},2026),false);
 assert.match(narrativeMarkdown(s),/Fictional opening/);assert.match(narrativeMarkdown(s),/事实依据与统计口径/);
});
test('narrative client loads only private year file, missing optional file is null, browser cannot write',async()=>{
 const log=[];let missing=false;
 const request=async(url,opt)=>{
 const u=new URL(url);log.push([u.pathname,opt.method]);assert.equal(opt.method,'GET');assert.ok(url.startsWith('https://api.github.com/repos/'+CLOUD_REPO));
 if(u.pathname.endsWith(CLOUD_REPO))return Response.json({private:true,full_name:CLOUD_REPO,default_branch:'main'});
 if(u.pathname.endsWith('README.md'))return new Response('private');
 assert.ok(u.pathname.endsWith('narratives/2026.json'));return missing?new Response('{}',{status:404}):Response.json(sample());
 };
 const c=createCloudClient(['synthetic'],{request});assert.equal((await c.getNarrative(2026)).title,'Synthetic title');
 missing=true;assert.equal(await c.getNarrative(2026),null);
 await assert.rejects(c.put(2026,'narrative',sample()),/独立归档/);
 assert.equal(log.some(x=>x[1]!=='GET'),false);
});
