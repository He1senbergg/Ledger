// Isolated real-browser regression. All GitHub requests intercepted with invented
// records; never reads real browser profile, private data, or network tokens.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const http=require('node:http');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'..');
const SHA='a'.repeat(40),tree='b'.repeat(40);
const repoKeys={'LifeLedger':'life','FinanceLedger-Data':'finance','TimeLedger-Data':'time','LearnLedger-Data':'learn','WeeklyLedger-data':'weekly'};
const rec=(id,date,amount,extra={})=>({id,version:id,date,amount,currency:'CNY',kind:'支出',category:'测试记录',description:'测试说明',account:'现金',updatedAt:date+'T12:00:00Z',...extra});
const ledger={schema:1,records:[rec('income','2026-01-02',-1000,{kind:'收入'}),rec('expense','2026-01-03',20)],meta:{},snapshots:[{month:'2025-12',position:'opening',balances:[{account:'现金',currency:'CNY',amount:500}]}]};
const review='每日复盘/2026/1月/2026-01-03.md';
const sources={
 time:{schema:1,days:{'2026-01-03':{type:'work',start:'09:00',end:'19:30',breakMinutes:30,note:'',version:'a'}}},
 learn:[{id:'one',title:'测试任务',quadrant:'now',completed:false}],
 weekly:{reports:[{id:'ai-infra/2026/W01',topic:'ai-infra',date:'2026-01-03',title:'测试周报'}]}
};
const types={'.html':'text/html;charset=UTF-8','.mjs':'text/javascript;charset=UTF-8','.js':'text/javascript;charset=UTF-8','.css':'text/css;charset=UTF-8','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
async function server(){
 const s=http.createServer((req,res)=>{
  let p;
  try{p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);if(p.endsWith('/'))p+='index.html';if(p.startsWith('/Ledger/'))p=p.slice(7);const target=path.resolve(root,'.'+p);if(!target.startsWith(root+path.sep))throw Error();res.writeHead(200,{'Content-Type':types[path.extname(target)]||'application/octet-stream'});res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}
 });
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
 return {s,url:'http://127.0.0.1:'+s.address().port+'/Ledger/'};
}
async function fixtureBrowser(browser,day,{state,fail=false,token=true}={}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark',serviceWorkers:'block'}),calls=[];
 await ctx.addInitScript(({fixed,token})=>{
  const D=Date;class Fake extends D{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};
  globalThis.Date=Fake;if(token)localStorage.setItem('annual.readonly.token.v1','SYNTHETIC_ABC');
 },{fixed:new Date(day).valueOf(),token});
 await ctx.route('https://api.github.com/**',async route=>{
  const q=route.request(),u=new URL(q.url()),parts=u.pathname.split('/'),repo=parts[3],p=parts.slice(4),cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,accept,content-type','access-control-allow-methods':'GET,PUT,POST,OPTIONS','content-type':'application/json;charset=utf-8'};
  if(q.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  assert.equal(q.headers().authorization,'Bearer SYNTHETIC_ABC');
  calls.push([repo,p.join('/'),q.method()]);const send=(x,status=200)=>route.fulfill({status,headers:cors,body:typeof x==='string'?x:JSON.stringify(x)});
  assert.equal(repo,'AnnualReview-Data','secondary ledgers must not read the five raw repositories');
  assert.ok(!p.includes('actions'),'no Actions access');
  if(fail)return send({},403);
  if(!p.length)return send({private:true,full_name:'He1senbergg/'+repo,default_branch:'main'});
  if(p.join('/')==='contents/README.md')return send('private annual repository');
  if(p.join('/').endsWith('/runs'))return send({workflow_runs:state.running?[{status:'in_progress'}]:[]});
  if(p.join('/').endsWith('/dispatches')){state.dispatches++;state.running=true;return send('',204);}
  if(p[0]==='contents'){
   const name=p.slice(1).join('/'),old=state.files.get(name);
   if(q.method()==='GET')return !old?send({},404):q.headers().accept==='application/vnd.github.raw+json'?send(old.value):send({type:'file',sha:old.sha,encoding:'base64',content:Buffer.from(JSON.stringify(old.value)).toString('base64')});
   assert.equal(q.method(),'PUT');const b=q.postDataJSON();if(b.sha!==old?.sha)return send({},409);
   state.files.set(name,{sha:String(++state.n).padStart(40,'0'),value:JSON.parse(Buffer.from(b.content,'base64'))});return send({},201);
  }
  return send({},404);
 });
 await ctx.route(/^https:\/\/(?!api\.github\.com\/)/,route=>route.abort());
 return {ctx,calls};
}
async function reportFixture(){
 const d=await import('../annual/data.mjs'),t=await import('../annual/travel.mjs'),w=d.annualWindow(2026,'2027-01-01');
 const vals={life:d.lifeSummary([{path:review,size:80}],w),finance:d.financeSummary(ledger,null,null,w),time:d.timeSummary(sources.time,w),learn:d.learnSummary(sources.learn,w),weekly:d.weeklySummary(sources.weekly,w)};
 return {schema:1,...w,ready:true,hasEvidence:true,generatedAt:'2026-12-31T15:30:00Z',generation:{phase:'closed'},sections:Object.fromEntries(Object.entries(vals).map(([k,value])=>[k,{state:'ready',source:{ref:SHA,commitDate:'2026-12-31T15:30:00Z'},value}])),footprint:t.extractFootprint([{date:'2026-01-03',text:'我抵达东京。',path:review}],2026,{complete:true}),footprintStatus:'测试足迹'};
}
const editorialFixture=()=>({schema:1,year:2026,status:'ready',asOf:'2026-12-28',author:'Test editor',title:'Synthetic narrative title',subtitle:'Synthetic draft',opening:['Fictional opening for browser validation.'],chapters:['life','finance','time','learn','weekly'].map(view=>({view,heading:'Synthetic '+view,paragraphs:['Fictional chapter paragraph.']})),closing:{heading:'Synthetic closing',paragraphs:['Fictional closing paragraph.']},slides:[{heading:'Synthetic start',title:'Synthetic slide one',text:'Fictional story caption.'},{heading:'Synthetic finish',title:'Synthetic slide two',text:'Fictional story caption.'}],notes:['Synthetic source note.']});
test('real annual browser: independent devices, canonical receipt, no source traffic, one daily reminder',{timeout:120000},async()=>{
 const {s,url}=await server();let browser;
 try{
  browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const day='2026-12-31T17:00:00Z',state={files:new Map([['reports/2026.json',{sha:SHA,value:await reportFixture()}],['narratives/2026.json',{sha:SHA,value:editorialFixture()}]]),n:0,dispatches:0};
  const {ctx,calls}=await fixtureBrowser(browser,day,{state});
  const first=await ctx.newPage();await first.goto(url+'life/');
  await first.locator('#ledgerAnnualNewYearPrompt[open]').waitFor({timeout:20000});
  await first.getByRole('button',{name:'稍后再看',exact:true}).click();
  await first.reload();await first.waitForTimeout(1000);assert.equal(await first.locator('#ledgerAnnualNewYearPrompt').count(),0);
  const same=await ctx.newPage();await same.goto(url+'finance/');await same.waitForTimeout(4500);assert.equal(await same.locator('#ledgerAnnualNewYearPrompt').count(),0);
  const next=await fixtureBrowser(browser,'2027-01-01T17:00:00Z',{state});
  const second=await next.ctx.newPage();await second.goto(url+'finance/');
  await second.locator('#ledgerAnnualNewYearPrompt[open]').waitFor({timeout:20000});
  const popupP=next.ctx.waitForEvent('page');await second.getByRole('link',{name:'打开年度回顾',exact:true}).click();const popup=await popupP;
  await popup.waitForURL(/\/annual\/\?year=2026/);
  const errors=[];popup.on('pageerror',e=>errors.push(String(e.message)));
  try{await popup.locator('#sourceStatus').getByText(/5\/5 数据源可读/).waitFor({timeout:20000});}catch(e){console.error('Annual page diagnostic',await popup.locator('#sourceStatus').innerText().catch(()=>''),errors);throw e;}
  await popup.locator('#globeCanvas').waitFor({timeout:10000});
  await popup.getByRole('heading',{name:'Synthetic narrative title',exact:true}).waitFor();
  assert.match(await popup.locator('.annual-editorial').first().innerText(),/Fictional opening/);
  assert.match(await popup.locator('main').innerText(),/东京/);
  const assertOfficialLayout=async()=>{
   assert.equal(await popup.locator('a[href="demo.html"]').count(),0,'no sample entry on official page');
   const gaps=await popup.locator('.grid > .card > .real-metric + button[data-report-view]').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().top-b.previousElementSibling.getBoundingClientRect().bottom));
   assert.equal(gaps.length,5,'five report cards');
   assert.ok(gaps.every(g=>g>=12),'all report buttons have 12px clearance: '+gaps);
  };
  await assertOfficialLayout();
  await popup.setViewportSize({width:1200,height:840});await popup.emulateMedia({colorScheme:'light'});await assertOfficialLayout();
  await popup.setViewportSize({width:390,height:844});await popup.emulateMedia({colorScheme:'dark'});

  assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
  await popup.getByRole('button',{name:'世界地图',exact:true}).click();
  await popup.getByRole('button',{name:'财务',exact:true}).first().click();assert.match(await popup.locator('#content').innerText(),/1,480/);assert.match(await popup.locator('#content').innerText(),/Synthetic finance/);
  assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
  await popup.setViewportSize({width:1000,height:840});assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
  await popup.getByRole('button',{name:'年度总览',exact:true}).click();await popup.getByRole('button',{name:/开始年度故事/}).click();assert.equal(await popup.locator('#story[open]').count(),1);assert.match(await popup.locator('#storyStage').innerText(),/Synthetic slide one/);await popup.locator('#storyNext').click();assert.match(await popup.locator('#storyStage').innerText(),/Synthetic slide two/);await popup.locator('#storyNext').click();assert.equal(await popup.locator('#story[open]').count(),0);
  await popup.waitForFunction(()=>JSON.parse(localStorage.getItem('annual.newyear.manual-state.v2')||'{}').years?.[2026]?.viewedAt,{timeout:15000});
  assert.ok(state.files.get('state/2026.manual-viewed.json')?.value.viewed);assert.equal(state.dispatches,0);
  assert.ok(!errors.length,errors.join('\n'));
  // Completely independent browser context, no shared storage, sees cloud receipt.
  const other=await fixtureBrowser(browser,day,{state});
  for(const book of ['time','learn','weekly']){const p=await other.ctx.newPage();await p.goto(url+book+'/');await p.waitForTimeout(4500);assert.equal(await p.locator('#ledgerAnnualNewYearPrompt').count(),0);}
  assert.ok(other.calls.some(x=>x[1]==='contents/state/2026.manual-viewed.json'));assert.ok(!other.calls.some(x=>x[1].includes('narratives/')),'secondary ledgers never fetch narrative');
  await other.ctx.close();await ctx.close();await next.ctx.close();
  // Five new browser contexts check empty cloud concurrently.
  const missing={files:new Map(),n:0,dispatches:0};
  const devices=await Promise.all(['life','finance','time','learn','weekly'].map(async book=>{const f=await fixtureBrowser(browser,day,{state:missing});const p=await f.ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(url+book+'/');return {f,p,errors};}));
  await Promise.all(devices.map(async({p})=>{await p.waitForTimeout(6500);}));
  assert.equal((await Promise.all(devices.map(({p})=>p.locator('#ledgerAnnualNewYearPrompt[open]').count()))).reduce((a,b)=>a+b),1);
  assert.equal(missing.dispatches,0);assert.equal(missing.files.size,1);for(const {f,errors} of devices){assert.deepEqual(errors,[]);await f.ctx.close();}
  // Read-only LearnLedger does not write or dispatch even when report missing.
  const ro={files:new Map(),n:0,dispatches:0},read=await fixtureBrowser(browser,day,{state:ro});const rp=await read.ctx.newPage();await rp.goto(url+'learn/?readonly=1');await rp.waitForTimeout(4500);
  assert.equal(ro.dispatches,0);assert.equal(read.calls.some(x=>x[2]!=='GET'),false);await read.ctx.close();
  // Normal date no annual requests.
  const normal=await fixtureBrowser(browser,'2026-12-28T08:00:00Z',{state});const p=await normal.ctx.newPage();await p.goto(url+'weekly/');await p.waitForTimeout(1000);assert.equal(normal.calls.length,0);await normal.ctx.close();
  // Permission failures and missing credentials cannot throw page errors,
  // change a receipt, or disable core controls of the five ledgers.
  const failed={files:new Map(),n:0,dispatches:0};
  for(const token of [true,false]){
   const f=await fixtureBrowser(browser,day,{state:failed,fail:true,token});
   const pages=await Promise.all(['life','finance','time','learn','weekly'].map(async book=>{
    const p=await f.ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url+book+'/');return {p,book,errors};
   }));
   await new Promise(r=>setTimeout(r,4500));
   for(const {p,book,errors} of pages){assert.deepEqual(errors,[],book);assert.equal(await p.locator('#ledgerAnnualNewYearPrompt').count(),0,book);assert.ok(await p.locator('main,header').count(),book);}
   assert.equal(f.calls.some(x=>x[2]!=='GET'),false);
   if(!token)assert.equal(f.calls.length,0);
   await f.ctx.close();
  }
  assert.equal(failed.files.size,0);
 }finally{await browser?.close();await new Promise(resolve=>s.close(resolve));}
});
