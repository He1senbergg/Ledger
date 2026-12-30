const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const record=(id,currency,kind,amount,account,tags,fxRate)=>({id,version:'test',date:'2026-12-20',kind,category:id,description:'合成测试',account,amount,currency,tags,tagSource:{method:'manual'},...(fxRate?{fxRate}:{}),updatedAt:'2026-12-20T08:00:00Z',orderAt:'2026-12-20T08:00:00Z'});
const ledger={schema:1,records:[
 record('both','CNY','支出',100,'现金',['饮食','交通']),
 record('usd','USD','支出',10,'中行',['交通'],7),
 record('jpy','JPY','支出',300,'中行',['饮食'],.05),
 record('travel','CNY','支出',20,'现金',['旅行']),
 record('income','CNY','收入',-40,'中行',['饮食']),
 record('other','USD','其它',-5,'现金',['交通'],7),
 record('wechat','CNY','支出',50,'微信',['交通']),
 record('missing','EUR','支出',9,'现金',['饮食']),
],snapshots:[],importReport:{months:[],issues:[]},meta:{}};
async function setup(browser,width,colorScheme){
 const p=await browser.newPage({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,colorScheme,serviceWorkers:'block'}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
  const file=path.join(root,u.pathname,u.pathname.endsWith('/')?'index.html':''),mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[path.extname(file)];
  try{return r.fulfill({body:await fs.readFile(file),contentType:mime||'application/octet-stream'});}catch{return r.fulfill({status:404,body:''});}
 });
 await p.goto(origin+'/finance/icon.svg');
 await p.evaluate(ledger=>new Promise((resolve,reject)=>{const req=indexedDB.open('FinanceLedger',1);req.onupgradeneeded=()=>req.result.createObjectStore('state');req.onerror=reject;req.onsuccess=()=>{const db=req.result,tx=db.transaction('state','readwrite');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject;tx.objectStore('state').put({ledger,pending:[],pendingMeta:{},lastSync:null},'main')};}),ledger);
 await p.goto(origin+'/finance/');await p.locator('#rows [data-id]').first().waitFor();
 return {p,errors};
}
async function run(browser,width,theme){
 const {p,errors}=await setup(browser,width,theme);
 const tap=async l=>width<500?l.tap():l.click();
 const picker=p.locator('dialog.finance-picker');
 const select=async(id,labels,commit=true)=>{
  await tap(p.locator('#'+id));await picker.waitFor({state:'visible'});
  for(const label of labels){
   const b=picker.getByText(label,{exact:true}).locator('..');
   assert.equal(await b.count(),1,label);
   await tap(b);assert.equal(await b.getAttribute('aria-pressed'),'true',label);
  }
  await tap(picker.getByRole('button',{name:commit?'确定':'取消',exact:true}));
  await picker.waitFor({state:'hidden'});
 };
 const rowIds=()=>p.locator('#rows [data-id]').evaluateAll(els=>els.map(e=>e.dataset.id).sort());
 const summary=id=>p.locator('#'+id).evaluate(e=>e.selectedOptions[0]?.textContent);
 assert.equal((await rowIds()).length,8);
 await select('currency',['人民币 CNY','美元 USD']);assert.equal(await summary('currency'),'已选 2 项');assert.equal((await rowIds()).length,6);
 await select('tagFilter',['饮食','交通']);assert.deepEqual(await rowIds(),['both','income','other','usd','wechat']);
 await select('kindFilter',['支出','收入']);assert.deepEqual(await rowIds(),['both','income','usd','wechat']);
 await select('accountFilter',['现金','中行']);assert.deepEqual(await rowIds(),['both','income','usd']);
 await tap(p.locator('#accountFilter'));await picker.waitFor({state:'visible'});
 assert.equal(await picker.locator('.fp-option[aria-pressed=true]').count(),2);
 await tap(picker.getByRole('button',{name:'取消',exact:true}));assert.deepEqual(await rowIds(),['both','income','usd']);
 await select('accountFilter',['全部账户']);assert.deepEqual(await rowIds(),['both','income','usd','wechat']);
 await tap(p.locator('.nav[data-view=overview]'));
 await p.locator('#statsFrom').fill('2026-12-01');await p.locator('#statsTo').fill('2026-12-28');
 await select('statsCurrency',['人民币 CNY','美元 USD']);assert.equal(await summary('statsCurrency'),'已选 2 项');
 await select('statsTag',['饮食','交通']);assert.equal(await summary('statsTag'),'已选 2 项');
 assert.match(await p.locator('.overview-combined .tag-stat-total strong').innerText(),/220\.00/);
 assert.match(await p.locator('.overview-combined .tag-stat-total').innerText(),/3 笔/);
 assert.deepEqual(await p.locator('[data-currency-card]').evaluateAll(els=>els.map(e=>e.dataset.currencyCard).sort()),['CNY','USD']);
 await select('statsCurrency',['所有币种']);assert.equal(await summary('statsTag'),'已选 2 项');
 await select('statsCurrency',['人民币 CNY']);assert.equal(await p.locator('[data-currency-card]').count(),0);
 assert.match(await p.locator('#tagStats .tag-stat-total strong').innerText(),/150\.00/);
 assert.equal(await summary('statsTag'),'已选 2 项');
 await select('statsTag',['全部标签']);assert.match(await p.locator('#tagStats .tag-stat-total strong').innerText(),/170\.00/);
 await tap(p.locator('#statsSide'));await picker.waitFor({state:'visible'});assert.equal(await picker.getByRole('button',{name:'确定',exact:true}).count(),0);await tap(picker.getByText('收入（含其它）',{exact:true}));await picker.waitFor({state:'hidden'});assert.match(await p.locator('#tagStats .tag-stat-total strong').innerText(),/40\.00/);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 console.log(width,theme,'multi-filter PASS');
 await p.close();
}
(async()=>{
 const options=process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'chrome',headless:true};
 const browser=await chromium.launch(options);
 try{for(const [w,t] of [[320,'dark'],[390,'light'],[1440,'dark'],[1440,'light']])await run(browser,w,t);}
 finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
