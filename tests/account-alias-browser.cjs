const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const base=process.env.LEDGER_TEST_BROWSER_MODULES;
const {chromium}=require(base?path.join(base,'playwright-core'):'playwright-core');
const sp=process.env.CHROMIUM_PATH?null:require(base?path.join(base,'@sparticuz/chromium/build/index.js'):'@sparticuz/chromium').default;
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const rec=(id, account, currency, amount)=>({id,version:id,date:'2026-12-19',kind:'支出',category:'合成测试',description:'测试'+id,account,currency,amount,updatedAt:'2026-12-19T10:00:00Z'});
const ledger={schema:1,records:[rec('u','莫奈卡','USD',10),rec('g','莫奈卡英','GBP',4)],snapshots:[{month:'2026-12',position:'opening',balances:[{account:'莫奈卡($)',currency:'USD',amount:100},{account:'现金',currency:'CNY',amount:123},{account:'莫奈卡英',currency:'GBP',amount:20},{account:'ICOCA',currency:'JPY',amount:0},{account:'莫奈卡',currency:'JPY',amount:12345}]}],importReport:{months:[],issues:[]},meta:{}};
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||await sp.executablePath(),headless:true,args:sp?.args||['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const [width,scheme] of [[320,'dark'],[390,'light'],[1440,'dark'],[1440,'light']]){
  const p=await b.newPage({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,colorScheme:scheme,serviceWorkers:'block'}),errors=[],writes=[];
  p.on('pageerror',e=>errors.push(e.message));await p.clock.setFixedTime(new Date('2026-12-29T04:30:00Z'));
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin){if(r.request().method()!=='GET')writes.push(r.request().method());return r.abort()}const file=path.join(root,u.pathname,u.pathname.endsWith('/')?'index.html':''),mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[path.extname(file)];try{return r.fulfill({body:await fs.readFile(file),contentType:mime||'application/octet-stream'})}catch{return r.fulfill({status:404,body:''})}});
  await p.goto(origin+'/finance/icon.svg');await p.evaluate(f=>new Promise((resolve,reject)=>{localStorage.setItem('financeledger-last-account','莫奈卡英');let r=indexedDB.open('FinanceLedger',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onerror=reject;r.onsuccess=()=>{let db=r.result,tx=db.transaction('state','readwrite');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject;tx.objectStore('state').put({ledger:f,pending:[],pendingMeta:{},lastSync:null},'main')}}),ledger);
  await p.goto(origin+'/finance/');await p.locator('#accountFilter option[value="莫奈卡"]').waitFor({state:'attached'});await p.locator('#month').fill('2026-12');await p.locator('#monthEnd').fill('2026-12');
  const account=p.locator('#accountOptions'),currency=p.locator('#recordForm [name=currency]');await p.locator('#add').click();await p.locator('#editor').waitFor();
  assert.equal(await account.inputValue(),'莫奈卡');
  for(const curr of ['GBP','USD']){
   await account.click();const picker=p.locator('.finance-picker[open]');await picker.waitFor();assert.equal(await picker.locator('.fp-option-text').getByText('莫奈卡',{exact:true}).count(),1);assert.equal(await picker.getByText('莫奈卡英',{exact:true}).count(),0);
   await picker.getByRole('button',{name:'莫奈卡',exact:false}).first().click();await currency.click();await picker.waitFor();await picker.locator('.fp-option').filter({hasText:new RegExp('^'+curr+'$')}).first().click().catch(async()=>await picker.getByText(curr,{exact:true}).click());assert.equal(await currency.inputValue(),curr);assert.equal(await account.inputValue(),'莫奈卡');
   await p.locator('#recordForm [name=amount]').fill('2');await p.locator('#recordForm [name=category]').fill('合成新账'+curr);await p.locator('#recordForm button[type=submit]').click();await p.locator('#editor').waitFor({state:'hidden'});if(curr==='GBP'){await p.locator('#add').click();await p.locator('#editor').waitFor();}
  }
  await p.locator('#accountFilter').selectOption('莫奈卡');await p.waitForTimeout(100);assert.equal(await p.locator('#rows .row-account').count(),4);assert.deepEqual(await p.locator('#rows .row-account').allTextContents(),['莫奈卡','莫奈卡','莫奈卡','莫奈卡']);
  const state=await p.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('FinanceLedger',1);r.onerror=reject;r.onsuccess=()=>{const req=r.result.transaction('state').objectStore('state').get('main');req.onsuccess=()=>{resolve(req.result);r.result.close()};req.onerror=reject}}));
  assert.deepEqual(state.pending.map(x=>[x.record.account,x.record.currency,x.record.amount]),[['莫奈卡','GBP',2],['莫奈卡','USD',2]]);
  await p.locator('.nav[data-view=accounts]').first().click();await p.waitForTimeout(150);
  const rows=await p.locator('#balances .account-line').evaluateAll(rows=>rows.map(r=>[r.querySelector('.account-name').textContent,r.querySelector('.account-source').textContent,r.querySelector('.account-amount').textContent]));
  assert.deepEqual(rows.slice(0,5),[['莫奈卡','USD','$88.00'],['莫奈卡','GBP','£14.00'],['莫奈卡','JPY','¥1,2345.00'],['现金','CNY','¥123.00'],['ICOCA','JPY','¥0.00']]);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log(width,scheme,'PASS account picker / both currency saves / old history / account filter / separate balances');
  await p.close();
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
