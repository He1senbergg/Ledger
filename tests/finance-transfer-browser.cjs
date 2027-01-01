const {chromium}=require('playwright');
const fs=require('node:fs/promises'),path=require('node:path');
const assert=require('node:assert/strict');
const base='https://ledger.test',folder=path.join(__dirname,'../finance');
const record={id:'expense',version:'v1',date:'2026-03-03',account:'微信',amount:66,kind:'支出',
 currency:'CNY',category:'支付',description:'测试备注',importSourceKey:'demo',source:{row:88},tags:['通勤']};
const accounts=['微信','支付宝','中行','现金'];
const ledger={schema:1,meta:{},records:[record],snapshots:[{month:'2026-03',position:'opening',
 balances:accounts.map(account=>({account,amount:1000,currency:'CNY'}))}],importReport:{months:[],issues:[]}};

async function state(initial){
 const db=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('FinanceLedger',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('state');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>resolve(request.result);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('state',initial?'readwrite':'readonly'),store=tx.objectStore('state');
   if(initial)store.put({ledger:initial,pending:[],pendingMeta:{},lastSync:null},'main');
   const result=store.get('main');
   tx.oncomplete=()=>resolve(result.result);
   tx.onerror=()=>reject(tx.error);
  });
 }finally{db.close();}
}
async function run(browser,width){
 const mobile=width<500,errors=[];
 const context=await browser.newContext({viewport:{width,height:mobile?720:900},isMobile:mobile,hasTouch:mobile,
  colorScheme:mobile?'dark':'light',serviceWorkers:'block'});
 const p=await context.newPage();
 p.on('pageerror',err=>errors.push(err.message));
 p.setDefaultTimeout(5000);
 await context.route('**/*',async r=>{
  const url=new URL(r.request().url());
  if(url.origin!==base||!url.pathname.startsWith('/finance/'))return r.abort();
  const file=path.join(folder,url.pathname.slice(9)||'index.html');
  const mime={'.html':'text/html;charset=UTF-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
  try{return await r.fulfill({body:await fs.readFile(file),contentType:mime[path.extname(file)]});}
  catch{return r.fulfill({status:404,body:''});}
 });
 await p.goto(base+'/finance/icon.svg');
 await p.evaluate(state,ledger);
 await p.goto(base+'/finance/');
 const click=selector=>mobile?p.locator(selector).tap():p.locator(selector).click();
 const row=id=>'#rows [data-id="'+id+'"]';
 const field=name=>p.locator('#labTransferEdit [name='+name+']');
 const key=name=>JSON.stringify([name,'CNY']);
 const save=async()=>{
  await click('#labTransferSave');
  await p.locator('#labTransferDialog').waitFor({state:'hidden'});
  return (await p.evaluate(state)).pending.map(op=>op.record);
 };
 await click(row('expense'));
 await click('#recordTransfer');
 assert.equal(await field('from').inputValue(),key('微信'));
 assert.equal(await field('to').inputValue(),'');
 assert.equal(await field('amount').inputValue(),'66');
 assert.equal(await field('description').inputValue(),'测试备注');
 assert.ok(await p.locator('#labTransferDelete').isHidden());
 await click('#labTransferClose');
 assert.ok(await p.locator('#editor').isVisible());
 assert.equal((await p.evaluate(state)).pending.length,0);
 await click('#recordTransfer');
 await field('to').selectOption(key('微信'));
 await click('#labTransferSave');
 assert.match(await p.locator('#labTransferEdit [data-msg]').innerText(),/必须不同/);
 await field('to').selectOption(key('中行'));
 const pair=await save();
 assert.equal(pair.length,2);
 const out=pair.find(x=>x.id==='expense'),incoming=pair.find(x=>x.amount===-66);
 assert.equal(out.importSourceKey,'demo');
 assert.equal(out.kind,'-');
 assert.equal(incoming.transferGroup,out.transferGroup);
 assert.equal(incoming.account,'中行');
 assert.ok(await p.locator('#editor').isHidden());
 await click(row(incoming.id));
 const layout=await p.locator('#labTransferDialog').evaluate(d=>{
  const rect=d.getBoundingClientRect();
  return {fits:d.scrollWidth<=d.clientWidth&&rect.left>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight+1,
   count:d.querySelectorAll('input,select').length};
 });
 assert.deepEqual(layout,{fits:true,count:6});
 await field('from').selectOption(key('支付宝'));
 await field('to').selectOption(key('现金'));
 await field('date').fill('2026-03-02');
 await field('amount').fill('23.45');
 await field('fee').fill('1.25');
 await field('description').fill('修正后的备注');
 const edited=await save();
 assert.equal(edited.length,3);
 assert.ok(edited.every(r=>r.date==='2026-03-02'&&r.transferGroup===out.transferGroup));
 const fee=edited.find(r=>r.kind==='支出');
 assert.equal(fee.account,'支付宝');
 assert.equal(fee.amount,1.25);
 assert.equal(edited.find(r=>r.id===incoming.id).account,'现金');
 assert.equal(edited.find(r=>r.id===incoming.id).amount,-23.45);
 await p.reload();
 await click(row(fee.id));
 assert.equal(await field('fee').inputValue(),'1.25');
 assert.equal(await field('description').inputValue(),'修正后的备注');
 await field('fee').fill('');
 const removed=await save();
 assert.equal(removed.find(r=>r.id===fee.id).deleted,true);
 await click(row('expense'));
 await field('fee').fill('2');
 const restored=await save();
 assert.equal(restored.find(r=>r.id===fee.id).amount,2);
 await click(row('expense'));
 p.once('dialog',d=>d.accept());
 await click('#labTransferDelete');
 await p.locator('#labTransferDialog').waitFor({state:'hidden'});
 assert.ok((await p.evaluate(state)).pending.every(op=>op.record.deleted));
 await click('[data-lab-tool="transfer"]');
 const create=p.locator('#lab-transfer form');
 await create.locator('[name=from]').selectOption(key('中行'));
 await create.locator('[name=to]').selectOption(key('微信'));
 await create.locator('[name=amount]').fill('8.8');
 await create.locator('[name=date]').fill('2026-03-01');
 await click('#lab-transfer button[type=submit]');
 await create.locator('[data-msg]').filter({hasText:'已保存'}).waitFor();
 await click('#labWorkClose');
 const added=(await p.evaluate(state)).pending.filter(op=>!op.record.deleted);
 assert.deepEqual(added.map(op=>op.record.amount),[8.8,-8.8]);
 const id=added[0].record.id;
 await click(row(id));
 const other=await context.newPage();
 other.setDefaultTimeout(5000);
 await other.goto(base+'/finance/');
 await other.locator(row(id)).click();
 await other.locator('#labTransferEdit [name=amount]').fill('10');
 await other.locator('#labTransferSave').click();
 await other.locator('#labTransferDialog').waitFor({state:'hidden'});
 await other.close();
 await field('amount').fill('9');
 await click('#labTransferSave');
 await p.locator('#labTransferEdit [data-msg]').filter({hasText:'其他窗口'}).waitFor();
 assert.deepEqual((await p.evaluate(state)).pending.filter(op=>!op.record.deleted).map(op=>op.record.amount),[10,-10]);
 assert.deepEqual(errors,[]);
 await context.close();
 console.log(width,'transfer conversion, edit, fee, reopen, delete, creation and two-window conflict PASS');
}
(async()=>{
 const executablePath=process.env.CHROMIUM;
 assert.ok(process.platform==='linux'&&executablePath,'Use a native Linux Chromium binary');
 const binary=await fs.open(executablePath);
 try{const head=Buffer.alloc(4);await binary.read(head);assert.equal(head.toString('hex'),'7f454c46');}
 finally{await binary.close();}
 const browser=await chromium.launch({executablePath,headless:true});
 try{for(const width of [1280,360])await run(browser,width);}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
