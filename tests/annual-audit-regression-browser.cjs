const assert=require('node:assert/strict');
const test=require('node:test');const fs=require('node:fs');const path=require('node:path');const http=require('node:http');const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'..'),SHA='a'.repeat(40),DAY='2027-01-01',FIXED=Date.parse('2026-12-31T17:00:00Z'),REMINDER='state/2026.reminded-'+DAY+'.json',READ='state/2026.manual-viewed.json';
const mime={'.html':'text/html;charset=UTF-8','.mjs':'text/javascript;charset=UTF-8','.js':'text/javascript;charset=UTF-8','.css':'text/css;charset=UTF-8','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
async function server(){const s=http.createServer((req,res)=>{try{let p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);if(p.endsWith('/'))p+='index.html';if(p.startsWith('/Ledger/'))p=p.slice(7);const target=path.resolve(root,'.'+p);if(!target.startsWith(root+path.sep))throw Error();res.writeHead(200,{'Content-Type':mime[path.extname(target)]||'application/octet-stream'});res.end(fs.readFileSync(target));}catch{res.writeHead(404);res.end();}});await new Promise(r=>s.listen(0,'127.0.0.1',r));return {s,url:'http://127.0.0.1:'+s.address().port+'/Ledger/'};}
async function fixture(){const d=await import('../annual/data.mjs'),w=d.annualWindow(2026,DAY),m=[1,2,3,4,5,6,7,8,9,10,11,12];const f=d.financeSummary({schema:1,records:[],meta:{},snapshots:[]},null,null,w);f.months=m.map(x=>({income:100*x,expense:50*x}));const l=d.lifeSummary([],w);l.reviewMonths=m;l.mealMonths=m;const t=d.timeSummary({schema:1,days:{}},w);t.months=m.map(x=>x*60);const learn=d.learnSummary([],w);learn.months=m;const weekly=d.weeklySummary({reports:[]},w);weekly.months=m;
 const report={schema:1,...w,ready:true,hasEvidence:true,generatedAt:'2026-12-31T15:30:00Z',sections:Object.fromEntries(Object.entries({life:l,finance:f,time:t,learn,weekly}).map(([k,value])=>[k,{state:'ready',source:{ref:SHA,commitDate:'2026-12-31T15:30:00Z'},value}]))};
 const narrative={schema:1,year:2026,status:'ready',asOf:'2026-12-28',author:'Test editor',title:'Synthetic narrative title',subtitle:'Synthetic draft',opening:['Fictional opening.'],chapters:['life','finance','time','learn','weekly'].map(view=>({view,heading:'Synthetic '+view,paragraphs:['Fictional chapter.']})),closing:{heading:'Synthetic closing',paragraphs:['Fictional closing.']},slides:[{heading:'Synthetic start',title:'Synthetic slide one',text:'Fictional caption.'},{heading:'Synthetic finish',title:'Synthetic slide two',text:'Fictional caption.'}],notes:['Synthetic source note.'],journey:{moments:[{date:'2026-01-01',title:'Synthetic scene',detail:'Fictional memory.'}],assetPoints:[{date:'2026-01-01',amount:100},{date:'2026-05-01',amount:230},{date:'2026-12-28',amount:200}]},footprint:{year:2026,complete:true,stops:[{id:'one',name:'上海',country:'中国',date:'2026-01-01',kind:'city',confirmed:true,lat:31.2,lon:121.5},{id:'two',name:'大阪',country:'日本',date:'2026-01-02',kind:'city',confirmed:true,lat:34.69,lon:135.5,connectFromPrevious:true,transportFromPrevious:'plane'}]}};
 return {files:new Map([['reports/2026.json',{sha:SHA,value:report}],['narratives/2026.json',{sha:SHA,value:narrative}]]),n:0,log:[],fail:new Map()};}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function device(browser,state,{hidden=false,onPut,viewport={width:390,height:844},dark=true}={}){const ctx=await browser.newContext({viewport,colorScheme:dark?'dark':'light',serviceWorkers:'block'});await ctx.addInitScript(({hidden,fixed})=>{globalThis.__fakeNow=fixed;globalThis.__hidden=hidden;const D=Date;class Fake extends D{constructor(...a){super(...(a.length?a:[globalThis.__fakeNow]));}static now(){return globalThis.__fakeNow;}}globalThis.Date=Fake;Object.defineProperty(document,'visibilityState',{get:()=>globalThis.__hidden?'hidden':'visible'});Object.defineProperty(document,'hidden',{get:()=>globalThis.__hidden});localStorage.setItem('annual.readonly.token.v1','SYNTHETIC_ABC');},{hidden,fixed:FIXED});
 await ctx.route('https://api.github.com/**',async route=>{const q=route.request(),u=new URL(q.url()),parts=u.pathname.split('/'),repo=parts[3],k=parts.slice(5).join('/');const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,accept,content-type','access-control-allow-methods':'GET,PUT,OPTIONS','content-type':'application/json;charset=utf-8'};const send=(x,status=200)=>route.fulfill({status,headers:cors,body:typeof x==='string'?x:JSON.stringify(x)});if(q.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});if(repo!=='AnnualReview-Data'){return send({},403);}assert.equal(q.headers().authorization,'Bearer SYNTHETIC_ABC');if(parts.length===4)return send({private:true,full_name:'He1senbergg/'+repo,default_branch:'main'});if(k==='README.md')return send('private annual repo');assert.equal(parts[4],'contents');state.log.push([q.method(),k]);const fail=state.fail.get(k);if(fail&&q.method()==='GET')return send({},fail);const old=state.files.get(k);if(q.method()==='GET')return !old?send({},404):q.headers().accept==='application/vnd.github.raw+json'?send(old.value):send({type:'file',sha:old.sha,encoding:'base64',content:Buffer.from(JSON.stringify(old.value)).toString('base64')});assert.equal(q.method(),'PUT');const b=q.postDataJSON();if(b.sha!==old?.sha)return send({},409);const value=JSON.parse(Buffer.from(b.content,'base64'));state.files.set(k,{sha:String(++state.n).padStart(40,'0'),value});const action=await onPut?.(k,value);if(action==='abort')return route.abort();try{await send({},201);}catch{}});
 await ctx.route(/^https:\/\/(?!api\.github\.com\/)/,route=>route.abort());return ctx;}
const popup=p=>p.locator('#ledgerAnnualNewYearPrompt[open]');async function paint(p){await p.locator('.annual-editorial').first().waitFor({timeout:20000});}
async function until(fn,ms=20000){const t=Date.now();while(!fn()){if(Date.now()-t>ms)throw Error('timed out waiting fixture condition');await wait(50);}}
async function browserRun(fn){const {s,url}=await server();let browser;try{browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});await fn(browser,url);}finally{await browser?.close();await new Promise(r=>s.close(r));}}

test('actual Annual Review: hidden receipt, readable charts, responsive dark, refresh retention, comparison',{timeout:150000},()=>browserRun(async(browser,url)=>{const state=await fixture();state.fail.set(READ,403);const ctx=await device(browser,state,{hidden:true}),p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(url+'annual/?year=2026');await paint(p);await p.waitForTimeout(500);assert.equal(state.log.filter(x=>x[1]===READ).length,0,'hidden document may not read or write receipt');await p.evaluate(()=>{__hidden=false;document.dispatchEvent(new Event('visibilitychange'));});await p.locator('#receiptWarning').waitFor({timeout:10000});assert.match(await p.locator('#receiptWarning').innerText(),/同步失败/);state.fail.delete(READ);await p.locator('#refresh').click();await until(()=>state.files.get(READ)?.value.viewed===true);assert.equal(state.log.filter(x=>x[0]==='PUT'&&x[1]===READ).length,1);
 for(const width of [320,390,1200,1440]){await p.setViewportSize({width,height:800});await p.emulateMedia({colorScheme:width===320||width===1200?'dark':'light'});const body=await p.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor);assert.equal(body,width===320||width===1200?'rgb(20, 31, 27)':'rgb(242, 243, 237)');
  for(const view of ['life','finance','time','learn','weekly']){await p.locator('#nav [data-report-view='+view+']').click();const charts=await p.locator('.real-months').all();assert.ok(charts.length,view);for(const chart of charts){const geometry=await chart.locator('.real-month').evaluateAll(bs=>bs.map(x=>{const r=x.getBoundingClientRect(),bars=x.querySelector('.bars').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,barWidth:bars.width};}));assert.equal(geometry.length,12);assert.ok(geometry.every(x=>x.width>=44&&x.barWidth>15),JSON.stringify({view,width,geometry}));for(let i=0;i<geometry.length;i++)for(let j=i+1;j<geometry.length;j++){let a=geometry[i],b=geometry[j];assert.ok(a.right<=b.left+.5||a.bottom<=b.top+.5||b.right<=a.left+.5||b.bottom<=a.top+.5,JSON.stringify({view,width,a,b}));}
   for(let i=0;i<12;i++){await chart.locator('[data-month-detail="'+i+'"]').click();assert.match(await p.locator('#detailTitle').innerText(),new RegExp(' · '+(i+1)+' 月$'));await p.locator('#close').click();}
  }assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));}
  await p.locator('#nav [data-report-view=overview]').click();await p.locator('.journey-axis-values').waitFor();for(const lab of await p.locator('.journey-axis-values span,.journey-axis-dates time').all()){let z=await lab.evaluate(e=>({font:parseFloat(getComputedStyle(e).fontSize),height:e.getBoundingClientRect().height}));assert.ok(z.font>=12&&z.height>=12,JSON.stringify(z));}
  console.log('viewport+chart pass',width);
 }
 await p.locator('#compare').click();await p.getByText('前一年度尚未制作。',{exact:true}).waitFor();assert.equal(await p.locator('#compare').getAttribute('aria-pressed'),'true');await p.locator('#compare').click();assert.equal(await p.locator('#compare').getAttribute('aria-pressed'),'false');assert.equal(await p.getByText('前一年度尚未制作。',{exact:true}).count(),0);
 state.fail.set('reports/2026.json',503);state.fail.set('narratives/2026.json',503);await p.locator('#refresh').click();await p.locator('#sourceStatus').getByText(/已保留本年度上次成功读取/).waitFor();assert.equal(await p.locator('.annual-editorial').count(),1);assert.equal(await p.locator('#export').isEnabled(),true);assert.deepEqual(errors,[]);await ctx.close();}));

test('actual two-device claims: abandoned before paint recovered after lease, healthy winner suppresses concurrent prompt, remote read closes visible reminder',{timeout:95000},()=>browserRun(async(browser,url)=>{const state=await fixture();let wrote=false,release;const blocked=new Promise(r=>release=r);const A=await device(browser,state,{onPut:async(k,v)=>{if(k===REMINDER&&v.phase==='claimed'){wrote=true;await blocked;return 'abort';}}});const a=await A.newPage();await a.goto(url+'time/');await until(()=>wrote);assert.equal(state.files.get(REMINDER).value.phase,'claimed');await a.close();release();await A.close();const B=await device(browser,state),b=await B.newPage();await b.goto(url+'life/');await b.waitForTimeout(2500);assert.equal(await popup(b).count(),0);assert.equal(state.files.get(REMINDER).value.phase,'claimed');await b.evaluate(()=>{__fakeNow+=61000;window.dispatchEvent(new Event('online'));});await popup(b).waitFor({timeout:20000});await until(()=>state.files.get(REMINDER).value.phase==='shown');const C=await device(browser,state),c=await C.newPage();await c.goto(url+'weekly/');await c.waitForTimeout(3000);assert.equal(await popup(c).count(),0);assert.equal(await popup(b).count(),1);await c.goto(url+'annual/?year=2026');await paint(c);await until(()=>state.files.get(READ)?.value.viewed===true);await b.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await popup(b).waitFor({state:'hidden',timeout:20000});await C.close();await B.close();}));

test('actual two-device prompt released if another modal blocks display',{timeout:65000},()=>browserRun(async(browser,url)=>{const state=await fixture();let wrote=false,release;const block=new Promise(r=>release=r);const A=await device(browser,state,{onPut:async(k,v)=>{if(k===REMINDER&&v.phase==='claimed'&&!wrote){wrote=true;await block;}}}),a=await A.newPage();await a.goto(url+'time/');await until(()=>wrote);await a.evaluate(()=>{const modal=document.createElement('dialog');modal.id='test-conflict';document.body.append(modal);modal.showModal();});release();await until(()=>state.files.get(REMINDER).value.leaseUntil===0);assert.equal(await popup(a).count(),0);const B=await device(browser,state),b=await B.newPage();await b.goto(url+'life/');await popup(b).waitFor({timeout:20000});await until(()=>state.files.get(REMINDER).value.phase==='shown');assert.equal(await popup(a).count(),0);await A.close();await B.close();}));

test('actual reminder: hidden winner releases claim before paint; offline winner leaves expiring lease',{timeout:90000},()=>browserRun(async(browser,url)=>{for(const scenario of ['hidden','offline']){const state=await fixture();let wrote=false,release;const block=new Promise(r=>release=r);const A=await device(browser,state,{onPut:async(k,v)=>{if(k===REMINDER&&v.phase==='claimed'&&!wrote){wrote=true;await block;if(scenario==='offline')return 'abort';}}}),a=await A.newPage();await a.goto(url+'time/');await until(()=>wrote);if(scenario==='hidden')await a.evaluate(()=>{__hidden=true;document.dispatchEvent(new Event('visibilitychange'));});release();if(scenario==='hidden')await until(()=>state.files.get(REMINDER).value.leaseUntil===0);else await a.waitForTimeout(500);assert.equal(await popup(a).count(),0);const B=await device(browser,state),b=await B.newPage();await b.goto(url+'life/');if(scenario==='offline'){await b.waitForTimeout(2000);assert.equal(await popup(b).count(),0);await b.evaluate(()=>{__fakeNow+=61000;window.dispatchEvent(new Event('online'));});}await popup(b).waitFor({timeout:20000});await until(()=>state.files.get(REMINDER).value.phase==='shown');assert.equal(await popup(a).count(),0);await A.close();await B.close();console.log('recovered scenario',scenario);}}));

test('native dark plus Chromium auto-dark, keyboard rotation, confirmed removal',{timeout:60000},()=>browserRun(async(browser,url)=>{const state=await fixture(),ctx=await device(browser,state,{viewport:{width:390,height:844},dark:true}),p=await ctx.newPage();await p.goto(url+'annual/?year=2026&readonly=1');await paint(p);const cdp=await ctx.newCDPSession(p);await cdp.send('Emulation.setAutoDarkModeOverride',{enabled:true});const {PNG}=require('pngjs');const png=PNG.sync.read(await p.locator('.annual-editorial').first().screenshot({animations:'disabled'}));const counts=new Map();for(let i=0;i<png.data.length;i+=4){const rgb=png.data.slice(i,i+3).join(',');counts.set(rgb,(counts.get(rgb)||0)+1);}const luminance=rgb=>rgb.split(',').map(Number).map(x=>x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);const dominant=[...counts].sort((a,b)=>b[1]-a[1]);const background=luminance(dominant[0][0]);assert.ok(background<.15,'auto-dark card stays dark '+dominant[0][0]);assert.ok(dominant.some(([rgb,n])=>n>20&&(luminance(rgb)+.05)/(background+.05)>4.5),'auto-dark readable foreground pixels');
 const globe=p.locator('#globeCanvas');await globe.scrollIntoViewIfNeeded();await globe.focus();const before=await globe.evaluate(e=>e.toDataURL()),scrollBefore=await p.evaluate(()=>scrollY);await globe.press('ArrowRight');const after=await globe.evaluate(e=>e.toDataURL());assert.notEqual(before,after);assert.equal(await p.evaluate(()=>scrollY),scrollBefore);await cdp.send('Emulation.setAutoDarkModeOverride',{enabled:false});
 state.files.delete('reports/2026.json');state.files.delete('narratives/2026.json');await p.locator('#refresh').click();await p.locator('#sourceStatus').getByText(/尚未读取/).waitFor();assert.equal(await p.locator('.annual-editorial').count(),0);assert.equal(await p.locator('#export').isEnabled(),false);assert.equal(state.log.some(x=>x[0]==='PUT'),false);await ctx.close();}));
test('edit and restore a private itinerary without changing report sources', {timeout:65000},()=>browserRun(async(browser,url)=>{
 for(const [width,height] of [[320,568],[390,844],[1280,800]]){
  const state=await fixture(),n=state.files.get('narratives/2026.json').value;
  n.footprint.stops.forEach(s=>{s.tripId='fixture';s.tripTitle='Synthetic route';});
  const initial=JSON.stringify(n),ctx=await device(browser,state,{viewport:{width,height}});
  const p=await ctx.newPage(),errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',err=>errors.push(err.message));
  const click=s=>p.locator(s).first().click();
  const open=async()=>{await click('#library');await click('[data-routes]');await click('[data-route="2026:fixture"]');};
  await p.goto(url+'atlas/');
  await open();
  assert.ok(await p.locator('#detail').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await p.fill('#routeTitle','Corrected route');
  await click('[data-new-stop]');
  await p.fill('[name="name"]','Test Addition');
  await click('#mapPick');await click('#accept');
  await p.fill('[name="date"]','2026-03');
  await p.selectOption('[name="transportFromPrevious"]','train');
  await click('button[type="submit"]');
  await click('[data-up="2"]');
  await click('[data-stop="1"]');
  await p.fill('[name="name"]','Middle station');
  await click('button[type="submit"]');
  await click('[data-save-route]');
  await p.waitForFunction(()=>document.querySelector('#tripFilter').value==='2026:fixture'&&footprintState.f.stops.length===3);
  await p.reload();
  await p.waitForFunction(()=>footprintState.f.stops.length===3);
  assert.deepEqual(await p.evaluate(()=>footprintState.f.stops.map(x=>x.name)),['上海','Middle station','大阪']);
  assert.equal(await p.evaluate(()=>footprintState.f.stops[1].transportFromPrevious),'train');
  await open();await click('[data-drop="2"]');await click('[data-save-route]');
  await p.waitForFunction(()=>footprintState.f.stops.length===2);
  await open();p.once('dialog',d=>d.accept());await click('[data-restore]');
  await p.waitForFunction(()=>footprintState.f.stops[1]?.name==='大阪');
  assert.equal(JSON.stringify(n),initial);
  assert.deepEqual(state.log.filter(x=>x[0]==='PUT').map(x=>x[1]),Array(3).fill('atlas/visits.json'));
  assert.deepEqual(errors,[]);
  await ctx.close();
 }
}));
test('private film, controls, linked days, read-only itinerary and original fallback', {timeout:60000},()=>browserRun(async(browser,url)=>{
 const state=await fixture(),original=state.files.get('narratives/2026.json').value;
 original.footprint.stops.forEach(s=>s.tripId='fixture');
 const life=state.files.get('reports/2026.json').value.sections.life.value;
 life.reviewDates=['2026-02-13'];
 life.review=[{date:life.reviewDates[0],path:'test/fixture.md'}];
 const kinds=['harbor','sky','rail','summit','night','assets','record','candles','print','calendar','ticket','credits'];
 const edition={...original,title:'Private cut',chapters:[],slides:kinds.map(kind=>({kind,title:'Scene <i>',heading:'Synthetic',text:'Fictional story.',lines:['<img>'],tripId:'fixture'}))};
 state.files.set('editions/2026.json',{sha:SHA,value:edition});
 const ctx=await device(browser,state,{viewport:{width:390,height:844}});
 const p=await ctx.newPage(),errors=[];
 p.setDefaultTimeout(7500);
 p.on('pageerror',err=>errors.push(err.message));
 await p.goto(url+'annual/?year=2026&readonly=1');
 await paint(p);
 assert.equal(await p.locator('#coverTitle').innerText(),edition.title);
 await p.click('#coverStart');
 await p.click('#filmPlay');
 assert.equal(await p.getAttribute('#filmPlay','aria-pressed'),'true');
 await p.click('#filmPlay');
 await p.keyboard.press('ArrowRight');
 assert.equal(await p.locator('.shot-sky').count(),1);
 await p.click('#storyPrev');
 const swipe=async(type,y)=>p.locator('#storyStage').dispatchEvent(type,{[type==='touchstart'?'touches':'changedTouches']:[{identifier:1,clientX:110,clientY:y}]});
 await swipe('touchstart',450);await swipe('touchend',200);
 assert.equal(await p.locator('.shot-sky').count(),1);
 for(const [width,height] of [[320,568],[844,390],[1440,900]]){
  await p.setViewportSize({width,height});
  for(const [i,kind] of kinds.entries()){
   await p.click('[data-page="'+i+'"]');
   assert.equal(await p.locator('.shot-'+kind+' h2').textContent(),'Scene <i>');
   assert.equal(await p.locator('#storyStage img,.film-copy i').count(),0);
   assert.ok(await p.locator('#storyStage').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
 }
 await p.click('[data-page="9"]');
 assert.equal(await p.getAttribute('.film-dates a','href'),'../life/#reviews/test%2Ffixture.md');
 await p.click('#storyClose');
 state.files.get('editions/2026.json').value={...edition,asOf:'2026-01-01'};
 await p.click('#refresh');
 await p.waitForFunction(title=>document.querySelector('#coverTitle').textContent===title,original.title);
 state.files.get('editions/2026.json').value=edition;
 await p.goto(url+'annual/?year=2026&readonly=1');
 await paint(p);await p.click('#coverStart');await p.click('[data-page="10"]');
 await p.click('.film-ticket');
 await p.waitForFunction(()=>document.querySelector('#tripFilter')?.value==='2026:fixture');
 assert.ok(await p.isDisabled('#add'));
 assert.equal(state.log.filter(x=>x[0]==='PUT').length,0);
 assert.deepEqual(errors,[]);
 await ctx.close();
}));
