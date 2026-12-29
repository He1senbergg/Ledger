const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const site = 'https://weekly.test/weekly/';
const root = path.resolve(process.env.WEEKLY_ROOT || 'weekly');
const A = 'agent/2026/W52', B = 'ai-infra/2026/W52';
const cacheKey = 'weeklyledger.cache.v1';
const records = rev => [
  { id: A, topic: 'agent', date:'2026-12-27', title:'周报甲 '+rev, contentRevision:rev, tags:['甲'] },
  { id: B, topic: 'ai-infra', date:'2026-12-26', title:'周报乙 '+rev, contentRevision:rev, tags:['乙'] },
];
const body = (id, rev) => `# 周报${id === A ? '甲' : '乙'} ${rev}\n\n## 第一节\n\n正文 ${rev}\n\n${('长段落 '.repeat(60)+'\n\n').repeat(24)}## 第二节\n\n${('下一段 '.repeat(60)+'\n\n').repeat(24)}`;
const cases=[];
async function check(name, run){try{await run();cases.push([name,'PASS']);}catch(e){cases.push([name,'FAIL',String(e)]);}}
(async()=>{
 const executablePath=process.env.CHROMIUM_PATH;
 const args=executablePath ? ['--no-sandbox','--disable-dev-shm-usage'] : undefined;
 const browser=await chromium.launch(executablePath?{executablePath,args}:{channel:'chrome',headless:true});
 try {
  for(const cfg of [{viewport:{width:390,height:800},colorScheme:'dark',hasTouch:true},{viewport:{width:1440,height:800},colorScheme:'light',hasTouch:false}]){
   const context=await browser.newContext({...cfg,serviceWorkers:'block'});
   let latest='a', mode='ok', errors=[], slowRef, releaseSlow, slowStarted;
   await context.addInitScript(()=>{if(!localStorage.getItem('weeklyledger-token'))localStorage.setItem('weeklyledger-token','fixture');});
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url()), p=u.pathname;
    if(u.hostname==='weekly.test'){
     const f=p.split('/').pop()||'index.html';
     if(!['index.html','app.mjs','style.css','markdown.mjs','icon.svg'].includes(f))return r.abort();
     return r.fulfill({body:await fs.readFile(path.join(root,f)),contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
    }
    if(u.hostname!=='api.github.com')return r.abort();
    assert.equal(r.request().method(),'GET');
    const rev=(u.searchParams.get('ref')||latest)[0];
    if(mode==='offline')return r.abort();
    if(p.endsWith('/WeeklyLedger-data'))return r.fulfill({json:{private:true,full_name:'He1senbergg/WeeklyLedger-data',default_branch:'main'}});
    if(p.endsWith('/commits/main'))return r.fulfill({json:{sha:latest.repeat(40)}});
    if(p.endsWith('index.json'))return r.fulfill({json:{reports:records(rev)}});
    if(p.endsWith('report.md'))return r.fulfill({body:body(p.includes('/agent/')?A:B,rev)});
    if(p.endsWith('data.json')){
     if(rev===slowRef){await new Promise(resolve=>{releaseSlow=resolve;slowStarted=true;});}
     return r.fulfill({json:mode==='invalid'?{charts:[{title:'坏图'}]}:{flow:['输入','输出'],charts:[{title:'图',unit:'元',points:[{label:'项目',value:1}]}]}});
    }
    if(p.endsWith('biren.json'))return r.fulfill({json:{events:[{label:'合成追踪',date:'2026-12-28',summary:'测试'}]}});
    return r.abort();
   });
   const page=async id=>{const p=await context.newPage();p.setDefaultTimeout(4000);p.on('pageerror',e=>errors.push(e.message));await p.goto(site+'#report/'+id);await p.locator('#report h1').waitFor();await p.waitForFunction(()=>!document.querySelector('#check-updates').disabled);return p;};
   const a=await page(A), b=await page(B), a2=await page(A);
   const checkAt=()=>a.evaluate(k=>JSON.parse(localStorage.getItem(k)).checkedAt,cacheKey);
   const disk=()=>a.evaluate(k=>JSON.parse(localStorage.getItem(k)),cacheKey);
   const refresh=async p=>{await p.locator('#check-updates').click();await p.waitForFunction(()=>!document.querySelector('#check-updates').disabled);};
   const toggle=(p,n)=>p.locator('#report .actions button').nth(n);
   const width=cfg.viewport.width;
   const coordinate=p=>p.evaluate(()=>{const report=document.querySelector('#report');const heading=[...report.querySelectorAll('h2[id],h3[id],h4[id]')].filter(e=>e.getBoundingClientRect().top<=81).at(-1);return {heading:heading?.id??null,offset:heading?Math.round(80-heading.getBoundingClientRect().top):Math.round(-report.getBoundingClientRect().top)};});
   await check(`${width}: same report toggles and progress survive stale-tab scrolling`,async()=>{
    await toggle(a,1).click();await a.waitForFunction(()=>document.querySelector('#report .actions button:nth-child(2)').getAttribute('aria-pressed')==='true');
    await toggle(b,0).click();await b.waitForTimeout(100);
    await a.reload();await a.locator('#report h1').waitFor();assert.equal(await toggle(a,1).getAttribute('aria-pressed'),'true');
    await a2.waitForFunction(()=>document.querySelector('#report .actions button:nth-child(2)').getAttribute('aria-pressed')==='true');
    await toggle(a,1).click();await a2.evaluate(()=>scrollTo(0,2000));await a2.waitForTimeout(200);
    await a.reload();await a.locator('#report h1').waitFor();assert.equal(await toggle(a,1).getAttribute('aria-pressed'),'false');
    await b.reload();await b.locator('#report h1').waitFor();assert.equal(await toggle(b,0).getAttribute('aria-pressed'),'true');await toggle(b,0).click();await b.reload();await b.locator('#report h1').waitFor();assert.equal(await toggle(b,0).getAttribute('aria-pressed'),'false');
   });
   await check(`${width}: Back restores pre-TOC coordinate`,async()=>{
    await a.evaluate(()=>scrollTo(0,600));await a.waitForTimeout(150);const initial=await a.evaluate(()=>scrollY);
    if(width<760)await a.locator('#mobile-toc').click();await a.locator('#toc a').filter({hasText:'第二节'}).click();await a.waitForTimeout(150);
    assert.ok(await a.evaluate(()=>scrollY)>initial+100);await a.goBack();await a.waitForTimeout(150);assert.ok(Math.abs((await a.evaluate(()=>scrollY))-initial)<=3);
   });
   await check(`${width}: progress high-water is independent of latest resume and explicit unread`,async()=>{
    await a2.bringToFront();await a2.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await a2.waitForTimeout(180);
    const high=Number(await a2.locator('#progress').getAttribute('value'));
    await a.bringToFront();await a.evaluate(()=>scrollTo(0,500));await a.waitForTimeout(180);
    assert.ok(high>=90);assert.equal(Number(await a.locator('#progress').getAttribute('value')),high);
    const before=await coordinate(a);await a.reload();await a.locator('#report h1').waitFor();await a.waitForTimeout(120);const after=await coordinate(a);assert.equal(after.heading,before.heading);assert.ok(Math.abs(after.offset-before.offset)<5,JSON.stringify({before,after}));
   });
   await check(`${width}: same ref cache check time persisted`,async()=>{const old=await checkAt();await a.waitForTimeout(100);await refresh(a);assert.ok((await checkAt())>old);});
   await check(`${width}: malformed candidate preserves visible old report`,async()=>{
    latest='b';mode='invalid';await refresh(a);assert.match(await a.locator('#sync-detail').textContent(),/检查失败/);assert.match(await a.locator('#report h1').textContent(),/ a$/);assert.equal((await disk()).ref,'a'.repeat(40));assert.equal(await a.locator('#reading').getAttribute('hidden'),null);
   });
   await check(`${width}: candidate render exception does not replace old DOM`,async()=>{
    mode='ok';await a.evaluate(()=>{const original=document.createElement;document.createElement=function(tag,...rest){if(tag==='figure'){document.createElement=original;throw Error('fixture render fault');}return original.call(this,tag,...rest);};});
    await refresh(a);assert.match(await a.locator('#sync-detail').textContent(),/检查失败/);assert.match(await a.locator('#report h1').textContent(),/ a$/);assert.equal((await disk()).ref,'a'.repeat(40));
   });
   await check(`${width}: same-revision cached pages from different tabs merge`,async()=>{
    const snapshot=await disk();assert.ok(snapshot.pages.some(x=>x.id===A));assert.ok(snapshot.pages.some(x=>x.id===B));
   });
   await check(`${width}: updated cache never rolls back from stale tab`,async()=>{
    mode='ok';await refresh(a);assert.equal((await disk()).ref,'b'.repeat(40));await b.locator('#tracker-link').click();await b.locator('#report h2').filter({hasText:'合成追踪'}).waitFor();await b.waitForTimeout(150);assert.equal((await disk()).ref,'b'.repeat(40));
   });
   await check(`${width}: old revision scrolling cannot replace new revision position/progress`,async()=>{
    await a.bringToFront();await a.evaluate(()=>scrollTo(0,1700));await a.waitForTimeout(150);
    const newProgress=Number(await a.locator('#progress').getAttribute('value')),newPosition=await coordinate(a);
    await a2.bringToFront();await a2.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await a2.waitForTimeout(150);
    assert.equal(Number(await a.locator('#progress').getAttribute('value')),newProgress);
    const fresh=await page(A);await fresh.waitForTimeout(100);
    assert.match(await fresh.locator('#report h1').textContent(),/ b$/);const restored=await coordinate(fresh);assert.equal(restored.heading,newPosition.heading);assert.ok(Math.abs(restored.offset-newPosition.offset)<5,JSON.stringify({restored,newPosition}));
    await fresh.close();
   });
   await check(`${width}: delayed older candidate cannot overwrite a newer completed update`,async()=>{
    latest='c';slowRef='c';slowStarted=false;await a.locator('#check-updates').click();
    const deadline=Date.now()+4000;while(!slowStarted&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));assert.ok(slowStarted);
    try{latest='d';await refresh(b);assert.equal((await disk()).ref,'d'.repeat(40));}
    finally{slowRef=undefined;releaseSlow?.();}
    await a.waitForFunction(()=>!document.querySelector('#check-updates').disabled);assert.equal((await disk()).ref,'d'.repeat(40));assert.match(await a.locator('#report h1').textContent(),/ b$/);
   });
   if(width<760) await check(`${width}: no narrow tap-highlight`,async()=>{await a.evaluate(()=>location.hash='#topic/all');await a.locator('#archive a').first().waitFor();assert.equal(await a.locator('#archive a').first().evaluate(e=>getComputedStyle(e).webkitTapHighlightColor),'rgba(0, 0, 0, 0)');});
   await check(`${width}: no browser exceptions`,()=>assert.deepEqual(errors,[]));
   await context.close();
  }
 } finally {await browser.close();}
 for(const row of cases)console.log(row.join(' | '));
 if(cases.some(r=>r[1]==='FAIL'))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
