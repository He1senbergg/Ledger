// Run from the repository root with Node.js, Playwright and Chrome. All requests are intercepted.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true});
 try {
 const p=await b.newPage({viewport:{width:384,height:800},serviceWorkers:'block'});
 const site='https://ledger.test/weekly/';
 const id='agent/2026/W01', hash='#report/'+id;
 let calls=[], delay=250, latest='a', mode='ok',errors=[];
 p.on('pageerror',err=>errors.push(err.message));
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url()), path=u.pathname;
  if(u.href.startsWith(site)){
   const f='weekly/'+(path.split('/').pop()||'index.html');
   if(!fs.existsSync(f))return r.abort();
   return r.fulfill({path:f,contentType:f.endsWith('.mjs')?'text/javascript':undefined});
  }
  if(u.hostname!=='api.github.com')return r.abort();
  calls.push(path.split('/').pop());
  assert.equal(r.request().method(),'GET');
  const rev=(u.searchParams.get('ref')||latest)[0],state=mode;
  await new Promise(done=>setTimeout(done,delay));
  if(state==='offline')return r.abort();
  if(state==='denied')return r.fulfill({status:401,body:'{}'});
  if(state==='partial'&&path.endsWith('data.json'))return r.fulfill({status:503,body:'{}'});
  if(path.endsWith('WeeklyLedger-data'))return r.fulfill({json:{private:true,full_name:'He1senbergg/WeeklyLedger-data',default_branch:'main'}});
  if(path.endsWith('/main'))return r.fulfill({json:{sha:latest.repeat(40)}});
  if(path.endsWith('index.json'))return r.fulfill({json:{reports:[{id,topic:'agent',date:'2026-01-03',title:'Report '+rev,contentRevision:rev}]}});
  if(path.endsWith('report.md'))return r.fulfill({body:'# Report '+rev+'\n\n## Topic\n\nBody '+rev+'\n\n'+('Long paragraph. '.repeat(30)+'\n\n').repeat(45)});
  if(path.endsWith('data.json'))return r.fulfill({json:{flow:['Chart '+rev]}});
  if(path.endsWith('biren.json'))return r.fulfill({json:{events:[{label:'Tracker '+rev,date:'2026-01-01',summary:'Event'}]}});
  return r.abort();
 });
 await p.goto(site+hash);
 await p.evaluate(()=>localStorage.setItem('weeklyledger-token','fixture'));
 async function read(rev='a'){
  await p.waitForFunction(rev=>document.querySelector('#report').textContent.includes('Body '+rev),rev,{timeout:5500});
  assert.equal(await p.locator('#connect').isVisible(),false);
  assert.equal(await p.locator('#sidebar-disconnect').isVisible(),true);
 }
 for (const phase of ['cold','reopen']){
  calls=[];const start=Date.now();await p.reload();await read();
  if(phase==='cold')assert.equal(calls.length,5);
  else assert.ok(!calls.some(path=>path.includes('.')), 'warm render should not download documents');
  console.log(phase,Date.now()-start,'ms, requests',calls.join(','));
 }
 assert.deepEqual(errors,[]);
 const settled=()=>p.waitForFunction(()=>!document.querySelector('#check-updates').disabled,null,{timeout:5000});
 await settled();
 assert.deepEqual(calls,['WeeklyLedger-data','main']);
 const snapshot=()=>p.evaluate(()=>localStorage.getItem('weeklyledger.cache.v1'));
 assert.ok(!(await snapshot()).includes('fixture'));
 async function visit(dest,label){
  await p.evaluate(dest=>{location.hash=dest},dest);
  await p.waitForFunction(t=>document.querySelector('#report').textContent.includes(t),label,{timeout:3000});
 }
 // The duplicate title keeps its old link target without appearing in the TOC.
 assert.equal(await p.locator('#report h1#section-1').textContent(),'Report a');
 assert.equal(await p.locator('#toc a[href$="/section-1"]').count(),0);
 await p.click('#mobile-toc');
 await p.click('#toc a[href$="/section-2"]');
 await p.waitForFunction(()=>document.querySelector('#toc a[href$="/section-2"]')?.getAttribute("aria-current")==="location");
 await p.evaluate(()=>{window.scrollBy(0,420);history.replaceState(null,'',location.pathname+location.hash.replace(/\/section-2$/,''));});
 await p.waitForTimeout(150);
 await p.reload();await read();
 await p.waitForFunction(()=>window.scrollY>350);
 assert.ok(await p.locator('#mobile-toc').isVisible());
 await p.locator('.reading-footer button').click();
 await p.evaluate(()=>{location.hash='#topic/unread'});
 await p.waitForFunction(()=>document.querySelector('#archive').textContent.includes('没有匹配'));
 assert.ok((await p.locator('[data-topic=agent]').textContent()).includes('0 未读'));
 console.log('Resume, anchor preservation, mobile TOC and unread filter OK');
 // The Android card opens the archive directly, without a report hash.
 await p.goto(site);
 await p.waitForSelector('#archive a');
 await settled();
 calls=[];
 const start=Date.now();
 await p.reload();
 await p.waitForSelector('#archive a');
 console.log('Reopened archive',Date.now()-start,'ms');
 await settled();
 assert.deepEqual(calls,['WeeklyLedger-data','main']);
 await p.click('#archive a');
 await read();
 assert.deepEqual(calls,['WeeklyLedger-data','main']);
 delay=10;
 calls=[];
 await visit('#biren','Tracker a');
 await visit(hash,'Body a');
 await visit('#biren','Tracker a');
 assert.deepEqual(calls,['biren.json']);
 mode='offline';
 await p.reload();
 await p.waitForFunction(()=>document.querySelector('#report').textContent.includes('Tracker a'));
 await visit(hash,'Body a');
 await settled();
 assert.ok((await p.locator('#report').textContent()).includes('Chart a'));
 console.log('Offline report, chart and tracker OK');
 const refresh=async()=>{await p.click('#check-updates');await settled()};
 mode='partial';latest='b';
 await refresh();
 await read('a');
 assert.equal(JSON.parse(await snapshot()).ref,'a'.repeat(40));
 mode='ok';await refresh();await read('b');
 assert.equal(JSON.parse(await snapshot()).ref,'b'.repeat(40));
 assert.ok(!(await snapshot()).includes('Tracker a'));
 console.log('Partial update retained old version, full update replaced snapshot');
 mode='denied';await refresh();
 assert.equal(await snapshot(),null);
 assert.equal(await p.locator('#library').isVisible(),false);
 assert.equal(await p.locator('#connect').isVisible(),true);
 assert.equal(await p.locator('#sidebar-disconnect').isVisible(),false);
 assert.equal(await p.locator('#report').textContent(),'');
 mode='ok';await p.reload();await read('b');
 await p.evaluate(()=>localStorage.setItem('weeklyledger.cache.v1','{invalid'));
 calls=[];await p.reload();await read('b');assert.equal(calls.length,5);
 mode='offline';
 await p.evaluate(()=>localStorage.setItem('weeklyledger-token','other-fixture'));
 await p.reload();
 await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('fetch'),null,{timeout:2500});
 assert.equal(await p.locator('#report').textContent(),'');
 console.log('Access loss, corrupt storage and token isolation OK');
 mode='ok';
 await p.click('#connect');
 await p.fill('input[name=token]','session-test');
 await p.uncheck('input[name=remember]');
 await p.click('#credentials button[type=submit]');
 await read('b');
 assert.equal(await snapshot(),null);
 assert.ok(await p.evaluate(()=>sessionStorage.getItem('weeklyledger.cache.v1')?.includes('Body b')));
 delay=150;
 await p.reload();await read('b');
 await p.click('#sidebar-disconnect');
 await p.waitForTimeout(360);
 assert.ok(await p.evaluate(()=>!sessionStorage.getItem('weeklyledger.cache.v1')&&!sessionStorage.getItem('weeklyledger-token')));
 assert.equal(await p.locator('#report').textContent(),'');
 assert.equal(await p.locator('#connect').isVisible(),true);
 assert.equal(await p.locator('#sidebar-disconnect').isVisible(),false);
 console.log('Session storage and disconnect during revalidation OK');
 // A failed cache write never prevents the requested report from opening.
 await p.evaluate(()=>{
  const write=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(key==='weeklyledger.cache.v1')throw new DOMException('Full','QuotaExceededError');
   write.call(this,key,value);
  };
 });
 await p.click('#connect');
 await p.fill('input[name=token]','no-space');
 await p.click('#credentials button[type=submit]');
 await read('b');
 assert.equal(await snapshot(),null);
 assert.ok(await p.evaluate(()=>!sessionStorage.getItem('weeklyledger.cache.v1')));
 console.log('Storage quota fallback OK');
 assert.deepEqual(errors,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
