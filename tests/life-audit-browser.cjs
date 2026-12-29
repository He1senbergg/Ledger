const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
let chromium,launch;
try{if(!require('node:fs').existsSync('/opt/google/chrome/chrome'))throw Error('Use portable Chromium');({chromium}=require('playwright'));launch={channel:'chrome',headless:true};}
catch{
 const base=process.env.LEDGER_TEST_BROWSER_MODULES;
 const resolveModule=name=>base?path.join(base,name):name;
 ({chromium}=require(resolveModule('playwright-core')));const sp=require(base?path.join(base,'@sparticuz/chromium/build/index.js'):'@sparticuz/chromium').default;
 launch=async()=>({executablePath:await sp.executablePath(),args:sp.args});
}
const root=process.env.LEDGER_TEST_ROOT||path.resolve(__dirname,'..');
const img=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z/LsAAAAASUVORK5CYII=','base64');
const visit='体检/2026-12-25-测试.md',exam='体检/2026-12-26-测试.md',review='每日复盘/2026/12月/2026-12-28.md',health='健康索引.json';
const files={
 '人生决策记录.md':'# 人生决策记录\n\n## D-001 测试决策\n\n决策检索词',
 '长期规划.md':'# 合成规划\n\n## 当前目标\n\n- 测试',
 [review]:'# 合成日记\n\n测试日记正文\n\n![合成图片](测试.png)',
 '每日复盘/2026/12月/测试.png':img,
 '每日复盘/2026/11月/2026-11-26.md':'# 上月日记\n\n旧月份内容',
 [visit]:'# 健康合成',[exam]:'# 体检合成',
 [health]:JSON.stringify([{path:visit,category:'就医'},{path:exam,category:'体检'}])
};
for(let i=0;i<95;i++)files['知乎文章/测试搜索-'+String(i).padStart(3,'0')+'.md']='# 搜索记录 '+String(i).padStart(3,'0')+'\n\n分页检索词';
function fixtures(mode){
 return Object.entries(files).filter(([p])=>mode!=='missing'||p!==health).map(([p,value],i)=>({path:p,body:Buffer.isBuffer(value)?value:Buffer.from(p===health&&mode==='malformed'?'{':value),sha:(p===health?(mode==='malformed'?2000:['outage','recovered'].includes(mode)?1000:0):0)+i+1,type:'blob',size:Buffer.byteLength(value)}));
}
(async()=>{
 const browser=await chromium.launch(typeof launch==='function'?await launch():launch);
 try{for(const cfg of [{width:390,colorScheme:'dark',hasTouch:true},{width:1440,colorScheme:'light',hasTouch:false}]){
 const page=await browser.newPage({viewport:{width:cfg.width,height:800},colorScheme:cfg.colorScheme,hasTouch:cfg.hasTouch,serviceWorkers:'block'});page.setDefaultTimeout(10000);
 let mode='valid',rev='a',errors=[],gets=0,blobGets=0;
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>sessionStorage.setItem('lifeledger-token','synthetic-fixture'));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname;
  if(u.host==='life.test'){
   const f=p.split('/').at(-1)||'index.html';
   if(!['index.html','app.mjs','style.css','icon.svg'].includes(f))return r.abort();
   return r.fulfill({body:await fs.readFile(path.join(root,'life',f)),contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
  }
  if(u.host!=='api.github.com')return r.abort();
  assert.equal(r.request().method(),'GET');gets++;
  if(p.endsWith('/branches/main'))return r.fulfill({json:{commit:{sha:rev.repeat(40),commit:{tree:{sha:'b'.repeat(40)}}}}});
  if(p.includes('/git/trees/'))return r.fulfill({json:{tree:fixtures(mode).map(({body,sha,...x})=>({...x,sha:String(sha)}))}});
  if(p.includes('/git/blobs/')){
   blobGets++;const f=fixtures(mode).find(x=>p.endsWith('/'+x.sha));
   if(!f)return r.fulfill({status:404,json:{}});
   if(['outage','same-outage'].includes(mode)&&f.path===health)return r.fulfill({status:500,json:{}});
   return r.fulfill({json:{encoding:'base64',content:f.body.toString('base64')}});
  }
  return r.abort();
 });
 const content=page.locator('#content'),nav=view=>page.locator('[data-view='+view+']').click();
 await page.goto('https://life.test/life/');
 await content.getByText('最近记录',{exact:true}).waitFor();
 await nav('reviews');await content.locator('.review-month-trigger').waitFor();
 const open=()=>content.locator('.review-month-trigger').click(),modal=page.locator('.life-picker');
 await open();await modal.waitFor({state:'visible'});await page.goBack();await modal.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>location.hash),'#reviews');
 await page.goForward();await modal.waitFor({state:'visible'});await modal.getByRole('button',{name:'取消',exact:true}).click();await modal.waitFor({state:'hidden'});
 await page.waitForFunction(()=>!history.state?.lifeMonthPicker);
 await open();await modal.waitFor({state:'visible'});await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});await page.waitForFunction(()=>!history.state?.lifeMonthPicker);
 await open();await modal.getByRole('button',{name:'2026-11'}).click();await content.getByText('2026-11-26',{exact:true}).waitFor();await page.waitForFunction(()=>!history.state?.lifeMonthPicker);
 await page.goBack();await content.getByText('最近记录',{exact:true}).waitFor();
 // Actual daily attachment viewer
 await nav('reviews');await open();await modal.getByRole('button',{name:'2026-12'}).click();await content.getByText('2026-12-28',{exact:true}).waitFor();await page.waitForFunction(()=>!history.state?.lifeMonthPicker);
 await content.getByText('2026-12-28',{exact:true}).click();await content.locator('.image-preview-button').waitFor();await content.locator('.image-preview-button').click();await page.locator('.life-image-viewer[open]').waitFor();await page.goBack();await page.locator('.life-image-viewer').waitFor({state:'detached'});assert.equal(decodeURIComponent(await page.evaluate(()=>location.hash)),'#reviews/'+review);
 // Correct category, then immutable verified index retains the result even during transport outage.
 await nav('medical');await content.getByText('2026-12-25-测试',{exact:true}).waitFor();
 await content.getByText('体检',{exact:true}).click();await content.getByText('2026-12-26-测试',{exact:true}).waitFor();
 assert.equal(await content.getByText('2026-12-25-测试',{exact:true}).count(),0);
 mode='same-outage';rev='b';await page.locator('#sync-retry').click();await page.waitForFunction(()=>document.querySelector('#session-status').textContent.includes('bbbbbbb'));
 assert.equal(await content.getByText('2026-12-26-测试',{exact:true}).count(),1);
 assert.equal(await content.getByText('2026-12-25-测试',{exact:true}).count(),0);
 // New index revision outage must not guess. Explicit retry must recover without leaving category.
 mode='outage';rev='c';await page.locator('#sync-retry').click();await content.getByText('重试分类',{exact:true}).waitFor();
 assert.equal(await content.getByText('暂无记录。',{exact:true}).count(),0);assert.equal(await content.getByText('分类未确认',{exact:true}).count(),3);
 mode='recovered';await content.getByText('重试分类',{exact:true}).click();await content.getByText('2026-12-26-测试',{exact:true}).waitFor();await content.getByText('重试分类',{exact:true}).waitFor({state:'detached'});
 assert.equal(await content.getByText('2026-12-25-测试',{exact:true}).count(),0);
 for(const [newMode,newRev] of [['malformed','d'],['missing','e']]){
  mode=newMode;rev=newRev;await page.locator('#sync-retry').click();await page.waitForFunction(r=>document.querySelector('#session-status').textContent.includes(r.repeat(7)),newRev);
  await content.getByText('重试分类',{exact:true}).waitFor();assert.equal(await content.getByText('暂无记录。',{exact:true}).count(),0);
  assert.equal(await content.getByText('分类未确认',{exact:true}).count(),3);
 }
 mode='valid';rev='f';await page.locator('#sync-retry').click();await page.waitForFunction(()=>document.querySelector('#session-status').textContent.includes('fffffff'));
 // Search route, second page and scroll restore across detail navigation and refresh.
 await page.locator('#query').fill('分页检索词');await page.locator('#search button').click();
 await page.waitForFunction(()=>document.querySelector('#content .muted')?.textContent==='找到 95 条记录');
 assert.equal(await page.evaluate(()=>decodeURIComponent(location.hash)),'#search/分页检索词');
 await content.getByRole('button',{name:'下一页'}).click();await content.getByText('2 / 2 页',{exact:true}).waitFor();
 const target=content.locator('.search-result-list a').nth(8);const title=await target.innerText();
 await target.scrollIntoViewIfNeeded();await page.waitForTimeout(100);
 const prior=await page.evaluate(()=>scrollY);assert.ok(prior>100,prior);
 const before=blobGets;await target.click();await content.locator('.search-result-list').waitFor({state:'detached'});await content.getByText('分页检索词',{exact:true}).waitFor();await page.goBack();await content.getByText('2 / 2 页',{exact:true}).waitFor();await page.waitForTimeout(150);
 assert.equal(await target.innerText(),title);assert.ok(Math.abs((await page.evaluate(()=>scrollY))-prior)<=5);
 assert.equal(blobGets,before);
 await page.reload();await content.getByText('2 / 2 页',{exact:true}).waitFor();await page.waitForFunction(y=>Math.abs(scrollY-y)<=5,prior);
 await page.locator('#query').fill('人生决策记录');await page.locator('#search button').click();await page.waitForFunction(()=>document.querySelector('#content .muted')?.textContent==='找到 1 条记录');
 assert.equal(await content.locator('.search-result-list a').getAttribute('href'),'#decisions');
 const tap=await content.locator('.search-result-list a').evaluate(el=>getComputedStyle(el).webkitTapHighlightColor);
 if(cfg.hasTouch)assert.equal(tap,'rgba(0, 0, 0, 0)');
 else {await content.locator('.search-result-list a').hover();assert.equal(await content.locator('.search-result-list a').evaluate(el=>getComputedStyle(el).textDecorationLine),'underline');}
 assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),cfg.width);
 console.log(JSON.stringify({cfg,monthBackAndForward:true,healthOutageMalformedMissing:true,dailyAttachment:true,searchPageScrollReload:true,noRepeatReads:true,decisionRoute:true,tap,gets,errors}));await page.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
