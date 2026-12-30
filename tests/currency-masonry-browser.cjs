const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const tags=['饮食','个人护理','电子设备','住房水电','交通','医疗健康','通信订阅','日用服饰','娱乐学习','快递','人情往来','旅行','测试额外类别1','测试额外类别2','测试额外类别3','测试额外类别4'];
const record=(currency,tag,index,date='2026-12-20',kind='支出')=>({id:currency+'-'+index+'-'+date,version:'test',date,kind,category:tag,description:'合成测试',account:'现金',amount:kind==='支出'?100+index:-100-index,currency,tags:[tag],updatedAt:date+'T08:00:00Z',orderAt:date+'T08:00:00Z'});
const ledger={schema:1,records:[...tags.map((tag,i)=>record('CNY',tag,i)),record('JPY','旅行',0),record('USD','旅行',0),record('USD','饮食',1),record('CNY','工资奖金',0,'2026-12-21','收入'),record('JPY','利息',0,'2026-12-21','收入'),record('USD','利息',0,'2026-12-21','收入')],snapshots:[],importReport:{months:[],issues:[]},meta:{}};
const dims=p=>p.locator('[data-currency-card]').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>{const r=n.getBoundingClientRect();return [n.dataset.currencyCard,{x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom}]})));
const near=(x,y,n=1)=>Math.abs(x-y)<=n;
async function setup(browser,width,colorScheme,fixture=ledger){
 const p=await browser.newPage({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,colorScheme,serviceWorkers:'block'}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
  let end=u.pathname.endsWith('/')?'index.html':'';
  const file=path.join(root,u.pathname,end),mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[path.extname(file)];
  try{return r.fulfill({body:await fs.readFile(file),contentType:mime||'application/octet-stream'});}catch{return r.fulfill({status:404,body:''});}
 });
 await p.goto(origin+'/finance/icon.svg');
 await p.evaluate(ledger=>new Promise((resolve,reject)=>{const req=indexedDB.open('FinanceLedger',1);req.onupgradeneeded=()=>req.result.createObjectStore('state');req.onerror=reject;req.onsuccess=()=>{const db=req.result,tx=db.transaction('state','readwrite');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject;tx.objectStore('state').put({ledger,pending:[],pendingMeta:{},lastSync:null},'main')};}),fixture);
 await p.goto(origin+'/finance/');await p.locator('.nav[data-view=overview]').click();
 await p.locator('#statsFrom').fill('2026-01-01');await p.locator('#statsTo').fill('2026-12-28');
 await p.locator('#statsCurrency').selectOption('ALL');await p.locator('#statsSide').selectOption('expense');
 await p.locator('#statsCurrencyBreakdown>summary').click();await p.locator('[data-currency-card=USD]').waitFor();
 return {p,errors};
}
async function packed(p){
 await p.waitForFunction(()=>{const a=[...document.querySelectorAll('[data-currency-card]')].map(e=>e.getBoundingClientRect());return a.length===3&&a[0].x<a[1].x&&Math.abs(a[2].x-a[1].x)<1&&Math.abs(a[2].top-a[1].bottom-16)<2;},{},{timeout:2500});
 const d=await dims(p);assert(near(d.CNY.y,d.JPY.y));assert(d.CNY.h>d.JPY.h);assert(d.USD.y<d.CNY.b);
 return d;
}
async function swipe(p,locator,direction,vertical=false){
 await locator.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const r=await locator.boundingBox(),v=p.viewportSize();
 const left=Math.max(2,r.x),right=Math.min(v.width-2,r.x+r.width);
 const x=vertical?(left+right)/2:direction<0?right-12:left+12;
 const y=Math.max(130,Math.min(v.height-120,r.y+r.height/2));
 const distance=vertical?Math.min(190,y-100):Math.min(150,right-left-24);
 assert(await locator.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),{x,y}), 'touch begins inside the intended element');
 const session=await p.context().newCDPSession(p);
 try{
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=8;i++){
   await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(vertical?0:direction*distance*i/8),y:y+(vertical?-distance*i/8:0)}]});
   await p.waitForTimeout(20);
  }
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }finally{await session.detach();}
 await p.waitForTimeout(230);
}
async function expectCurrency(p,code,label){
 const actual=await p.locator('[data-currency-card]:not([aria-hidden=true])').getAttribute('data-currency-card');
 assert.equal(actual,code,label);
 assert.equal(await p.locator('#expenseDetailDialog').isVisible(),false,label+' did not open category details');
 console.log('PASS',label,actual);
}
function stacked(d){assert(near(d.CNY.x,d.JPY.x)&&near(d.JPY.x,d.USD.x));assert(near(d.JPY.y-d.CNY.b,16)&&near(d.USD.y-d.JPY.b,16));}
(async()=>{
 const options=process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true};
 const browser=await chromium.launch(options);
 try{
 for(const scheme of ['light','dark']){
  const {p,errors}=await setup(browser,1920,scheme);
  const initial=await dims(p);console.log('actual layout',scheme,JSON.stringify(initial));
  if(process.env.BASELINE){assert(initial.USD.y>=initial.CNY.b);await p.close();continue;}
  const compact=await packed(p);
  assert(near(compact.CNY.w,compact.JPY.w)&&near(compact.JPY.w,compact.USD.w));
  await p.locator('[data-currency-card=USD] button.category-stat').first().click();await p.locator('#expenseDetailDialog').waitFor({state:'visible'});await p.locator('#closeExpenseDetail').click();
  await p.locator('#statsSide').selectOption('income');
  await p.waitForFunction(()=>document.querySelector('[data-currency-card=CNY] .tag-stat-total')?.textContent.includes('1 笔'));
  const changed=await dims(p);assert(near(changed.CNY.y,changed.JPY.y));assert(changed.USD.y>=Math.min(changed.CNY.b,changed.JPY.b));
  await p.locator('#statsSide').selectOption('expense');await packed(p);
  await p.locator('#statsCurrencyBreakdown>summary').click();assert(!(await p.locator('[data-currency-cards]').isVisible()));await p.locator('#statsCurrencyBreakdown>summary').click();await packed(p);
  await p.setViewportSize({width:1050,height:900});await p.waitForFunction(()=>{const a=[...document.querySelectorAll('[data-currency-card]')].map(e=>e.getBoundingClientRect());return a.length===3&&Math.abs(a[0].x-a[1].x)<1&&a[1].top>a[0].bottom});stacked(await dims(p));
  await p.setViewportSize({width:1920,height:900});await packed(p);
  await p.locator('#statsCurrency').selectOption('JPY');assert.equal(await p.locator('[data-currency-card]').count(),0);
  await p.locator('#statsCurrency').selectOption('ALL');if(!await p.locator('[data-currency-cards]').isVisible())await p.locator('#statsCurrencyBreakdown>summary').click();await packed(p);
  await p.locator('#statsFrom').fill('2026-12-21');await p.waitForFunction(()=>document.querySelector('[data-currency-card=CNY] .tag-stat-total')?.textContent.includes('0 笔'));
  const empty=await dims(p);assert(near(empty.CNY.y,empty.JPY.y));
  await p.locator('#statsFrom').fill('2026-01-01');await packed(p);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);await p.close();
  const mobile=await setup(browser,390,scheme),m=mobile.p;stacked(await dims(m));
  const chart=m.locator('[data-currency-card=CNY] [data-currency-gesture]');await chart.press('Enter');
  await m.locator('[data-currency-cards].currency-carousel').waitFor();
  await swipe(m,m.locator('[data-currency-card=CNY] h3'),-1);await expectCurrency(m,'JPY','header swipe');
  await swipe(m,m.locator('[data-currency-card=JPY] button.category-stat').first(),1);await expectCurrency(m,'CNY','category-button swipe');
  await swipe(m,m.locator('[data-currency-card=CNY] p').last(),-1);await expectCurrency(m,'JPY','footer swipe');
  await swipe(m,m.locator('[data-currency-card=JPY] button.category-stat').first(),-1);await expectCurrency(m,'USD','category swipe forward');
  await swipe(m,m.locator('[data-currency-card=USD] button.category-stat').first(),-1);await expectCurrency(m,'USD','last card bound');
  await m.locator('[data-currency-card=USD] button.category-stat').first().tap();await m.locator('#expenseDetailDialog').waitFor({state:'visible'});await m.locator('#closeExpenseDetail').tap();
  await swipe(m,m.locator('[data-currency-card=USD] button.category-stat').first(),1);await expectCurrency(m,'JPY','reverse swipe');
  await swipe(m,m.locator('[data-currency-card=JPY] p').last(),1);await expectCurrency(m,'CNY','reverse footer swipe');
  await m.locator('[data-currency-card=CNY] button.category-stat').nth(3).scrollIntoViewIfNeeded();
  const beforeScroll=await m.evaluate(()=>scrollY);
  await swipe(m,m.locator('[data-currency-card=CNY] button.category-stat').nth(3),-1,true);
  await expectCurrency(m,'CNY','vertical scroll stays on card');
  assert(await m.evaluate(()=>scrollY)>beforeScroll+20,'vertical gesture scrolls page');
  await chart.press('ArrowRight');
  await m.waitForFunction(()=>document.querySelector('[data-currency-card=JPY]').getAttribute('aria-hidden')===null&&document.querySelector('[data-currency-card=CNY]').getAttribute('aria-hidden')==='true');
  await m.locator('[data-currency-card=JPY] [data-currency-gesture]').press('Enter');
  await m.waitForFunction(()=>!document.querySelector('[data-currency-cards]').classList.contains('currency-carousel'));stacked(await dims(m));
  assert.deepEqual(mobile.errors,[]);await m.close();console.log('PASS',scheme,'desktop, resize, filtering, details, mobile');
  const narrow=await setup(browser,320,scheme),n=narrow.p;
  await n.locator('[data-currency-card=CNY] [data-currency-gesture]').press('Enter');
  await n.locator('[data-currency-cards].currency-carousel').waitFor();
  await swipe(n,n.locator('[data-currency-card=CNY] button.category-stat').nth(3),-1);await expectCurrency(n,'JPY','320px category swipe');
  await swipe(n,n.locator('[data-currency-card=JPY]'),1);await expectCurrency(n,'CNY','320px card edge swipe');
  await n.locator('[data-currency-card=CNY] button.category-stat').nth(3).tap();await n.locator('#expenseDetailDialog').waitFor({state:'visible'});await n.locator('#closeExpenseDetail').tap();
  assert.deepEqual(narrow.errors,[]);await n.close();
  const more={...ledger,records:[...ledger.records,record('EUR','旅行',0),record('GBP','旅行',0),record('HKD','旅行',0),record('HKD','交通',1)]};
  const extended=await setup(browser,1920,scheme,more);
  const all=await dims(extended.p),bottoms=[0,0],firstTop=all.CNY.y,cols=[all.CNY.x,all.EUR.x];
  for(const [code,rect] of Object.entries(all)){
   const col=bottoms.indexOf(Math.min(...bottoms));
   assert(near(rect.x,cols[col]),code+' shortest column');
   assert(near(rect.y,firstTop+bottoms[col]),code+' gap');
   bottoms[col]+=rect.h+16;
  }
  assert.equal(Object.keys(all).length,6);
  assert.deepEqual(extended.errors,[]);await extended.p.close();console.log('PASS',scheme,'six currencies');
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
