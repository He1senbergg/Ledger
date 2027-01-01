const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');
const origin='https://ledger.test',root=path.join(__dirname,'..','finance');
const current='2026-03-16',prior='2026-03-15';
const row=(id,changes={})=>({id,version:id,date:current,kind:'支出',category:id,description:'合成测试',account:'现金',currency:'CNY',amount:10,updatedAt:'2026-03-15T00:00:00Z',...changes});
const ledger={schema:1,meta:{},records:[
 row('first',{source:{row:5},description:'fee anchor'}),row('second',{source:{row:3}}),row('third'),
 row('out',{kind:'-',transferGroup:'t'}),row('in',{kind:'-',account:'微信',amount:-10,transferGroup:'t'}),
 row('fee',{transferGroup:'t',amount:.1}),row('yesterday',{date:prior}),row('older',{date:prior}),
 ...Array.from({length:12},(_,i)=>row('extra'+i,{date:'2026-03-14'}))
]};
async function run(browser,width){
 const touch=width<500;
 const page=await browser.newPage({viewport:{width,height:900},hasTouch:touch,isMobile:touch,serviceWorkers:'block',colorScheme:width===320?'dark':'light'});
 page.setDefaultTimeout(6000);
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||!u.pathname.startsWith('/finance/'))return r.abort();
  const file=path.join(root,u.pathname.slice(9)||'index.html');
  const contentType={'.html':'text/html;charset=utf-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)];
  try{await r.fulfill({contentType,body:await fs.readFile(file)});}catch{await r.abort();}
 });
 await page.goto(origin+'/finance/icon.svg');
 await page.evaluate(ledger=>new Promise((resolve,reject)=>{
  const req=indexedDB.open('FinanceLedger',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('state');
  req.onerror=reject;
  req.onsuccess=()=>{
   const db=req.result,tx=db.transaction('state','readwrite');
   tx.oncomplete=()=>{db.close();resolve();};
   tx.onerror=reject;
   tx.objectStore('state').put({ledger,pending:[],pendingMeta:{}},'main');
  };
 }),ledger);
 await page.goto(origin+'/finance/');
 const grip=id=>page.locator('[data-move="'+id+'"]');
 const ids=day=>page.locator('.ledger-row[data-day="'+day+'"] [data-id]').evaluateAll(rows=>rows.map(r=>r.dataset.id));
 const cdp=touch?await page.context().newCDPSession(page):null;
 async function point(type,x,y){
  if(touch)return cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:type==='End'||type==='Cancel'?[]:[{x,y}]});
  if(type==='End')return page.mouse.up();
  if(type==='Cancel'){await page.keyboard.press('Escape');return page.mouse.up();}
  await page.mouse.move(x,y);
  if(type==='Start')await page.mouse.down();
 }
 async function drag(id,target,side='before',cancel=false){
  await grip(id).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const box=await grip(id).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await point('Start',x,y);
  await page.locator('.ledger-drag-tip').waitFor();
  const drop=await target.boundingBox();
  const end=drop.y+drop.height*(side==='after'?.8:.2);
  assert(end>0&&end<900,'drop inside viewport');
  await point('Move',x,end);
  await page.locator('#rows [data-insert]').waitFor();
  await point(cancel?'Cancel':'End');
  await page.locator('.ledger-drag-tip').waitFor({state:'detached'});
 }
 await grip('first').waitFor();
 assert.equal(await page.locator('#rows .row-grip').count(),20);
 assert.equal(await grip('first').evaluate(el=>{
  const grip=el.getBoundingClientRect(),icon=el.nextElementSibling.querySelector('.row-icon').getBoundingClientRect();
  return grip.width>=32&&grip.height>=44&&grip.right<=icon.left&&document.documentElement.scrollWidth<=innerWidth;
 }),true);
 const initial=['first','second','third','out','in','fee'];
 assert.deepEqual(await ids(current),initial);
 if(touch)await grip('first').tap();else await grip('first').click();
 assert.equal(await page.locator('dialog[open]').count(),0);
 await drag('third',grip('first'),'before',true);
 assert.deepEqual(await ids(current),initial);
 await drag('third',grip('first'));
 await page.locator('#toast').filter({hasText:'顺序已调整'}).waitFor();
 assert.deepEqual(await ids(current),['third','first','second','out','in','fee']);
 await drag('second',grip('yesterday'),'after');
 await page.locator('#toast').filter({hasText:'流水已移至 '+prior}).waitFor();
 assert.deepEqual(await ids(prior),['yesterday','second','older']);
 await drag('fee',page.locator('.day-heading[data-day="'+prior+'"]'));
 await page.locator('#toast').filter({hasText:'整组转账已移至 '+prior}).waitFor();
 const moved=['out','in','fee','yesterday','second','older'];
 assert.deepEqual(await ids(prior),moved);
 assert.equal(await page.locator('dialog[open]').count(),0);
 await page.reload();await grip('first').waitFor();
 assert.deepEqual(await ids(current),['third','first']);
 assert.deepEqual(await ids(prior),moved);
 await grip('first').press('ArrowUp');
 await page.locator('#toast').filter({hasText:'顺序已调整'}).waitFor();
 assert.deepEqual(await ids(current),['first','third']);
 await grip('third').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const box=await grip('third').boundingBox(),x=box.x+box.width/2;
 await point('Start',x,box.y+box.height/2);
 await page.locator('.ledger-drag-tip').waitFor();
 const top=await page.evaluate(()=>scrollY);
 await point('Move',x,883);
 await page.waitForFunction(top=>scrollY>top+80,top);
 await point('Cancel');
 await page.locator('.ledger-drag-tip').waitFor({state:'detached'});
 assert.deepEqual(await ids(current),['first','third']);
 await page.locator('#search').fill('fee');
 assert.deepEqual(await ids(prior),['fee']);
 await drag('fee',grip('first'));
 await page.locator('#toast').filter({hasText:'整组转账已移至 '+current}).waitFor();
 assert.deepEqual(await ids(current),['fee','first']);
 await page.locator('#search').fill('');
 assert.deepEqual(await ids(current),['out','in','fee','first','third']);
 assert.deepEqual(await ids(prior),['yesterday','second','older']);
 await page.locator('#batchTags').click();
 assert.equal(await page.locator('#rows .row-grip').count(),0);
 await page.locator('[data-id=first]').click();
 assert.equal(await page.locator('[data-id=first]').getAttribute('aria-pressed'),'true');
 await page.locator('#batchTags').click();
 await page.locator('[data-id=first]').click();
 await page.locator('#editor[open]').waitFor();
 assert.deepEqual(errors,[]);
 await page.close();
 console.log(width,touch?'touch':'mouse','reorder PASS');
}
(async()=>{
 if(process.platform!=='linux'||!process.env.CHROMIUM)throw Error('Set CHROMIUM to a native Linux Chromium executable');
 const file=await fs.open(process.env.CHROMIUM,'r');
 try{assert.deepEqual((await file.read(Buffer.alloc(4),0,4,0)).buffer,Buffer.from([127,69,76,70]));}
 finally{await file.close();}
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true});
 try{for(const width of [1440,390,320])await run(browser,width);}
 finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
