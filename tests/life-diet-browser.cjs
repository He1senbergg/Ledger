// Run from checkout root using Playwright with installed Chrome.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 for(const [width,colorScheme] of [[384,'light'],[1200,'dark']]){
  const p=await browser.newPage({viewport:{width,height:800},colorScheme,serviceWorkers:'block'}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const dates=['2026-12-27','2026-12-02','2026-10-12','2026-08-03','2026-02-14','2026-01-05','2025-12-30','2025-05-01','2025-02-02','2024-12-01','2024-10-04'];
  const paths=dates.map(d=>'饮食记录/'+d.slice(0,4)+'/'+Number(d.slice(5,7))+'月/'+d+'.md');
  await p.addInitScript(()=>sessionStorage.setItem('lifeledger-token','synthetic-demo'));
  await p.route('**/*',async r=>{
    const u=new URL(r.request().url()),path=u.pathname;
    if(u.host==='ledger.test'){
      const f=path.split('/').at(-1)||'index.html';
      if(!['index.html','app.mjs','style.css','icon.svg'].includes(f))return r.abort();
      return r.fulfill({body:await fs.readFile('life/'+f),contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
    }
    if(u.host!=='api.github.com')return r.abort();
    assert.equal(r.request().method(),'GET');
    if(path.endsWith('/branches/main'))return r.fulfill({json:{commit:{sha:'a'.repeat(40),commit:{tree:{sha:'b'.repeat(40)}}}}});
    if(path.includes('/git/trees/'))return r.fulfill({json:{tree:paths.map((path,i)=>({path,sha:String(i),type:'blob',size:64}))}});
    if(path.includes('/git/blobs/'))return r.fulfill({json:{encoding:'base64',content:Buffer.from('# 合成饮食记录\n\n合成测试内容').toString('base64')}});
    return r.abort();
  });
  await p.goto('https://ledger.test/life/#diet');
  const content=p.locator('#content');
  await content.locator('.review-switch a[aria-current]').waitFor();
  assert.equal(await content.locator('.review-switch a[aria-current]').textContent(),'最新');
  const daily=content.locator('a[href^="#file/"]');assert.equal(await daily.count(),10);
  assert.deepEqual(await daily.allTextContents(),dates.slice(0,10));
  await content.getByText('按日期',{exact:true}).click();
  await content.getByText('2026年',{exact:true}).click();
  await content.getByText('12月',{exact:true}).click();
  await content.getByText('2026-12-27',{exact:true}).click();
  await content.getByText('合成测试内容',{exact:true}).waitFor();
  await content.getByText('返回饮食记录',{exact:true}).click();
  await content.getByText('2026-12-27',{exact:true}).waitFor();
  await content.getByText('返回上一级',{exact:true}).click();
  await content.getByText('12月',{exact:true}).waitFor();
  await content.getByText('返回上一级',{exact:true}).click();
  await content.getByText('2025年',{exact:true}).waitFor();
  await content.getByText('最新',{exact:true}).click();
  await daily.first().waitFor();
  assert.equal(await daily.count(),10);
  assert.ok(await p.locator('#query').isVisible());
  assert.deepEqual(errors,[]);
  console.log(width,colorScheme,'diet browsing PASS');await p.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
