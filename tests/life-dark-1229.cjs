const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
let chromium, launch;
try {
  if (!require('node:fs').existsSync('/opt/google/chrome/chrome')) throw Error('Use portable Chromium');
  ({chromium}=require('playwright'));launch=async()=>({channel:'chrome',headless:true});
} catch {
  const base=process.env.LEDGER_TEST_BROWSER_MODULES;
  const resolveModule=name=>base?path.join(base,name):name;
  ({chromium}=require(resolveModule('playwright-core')));
  const sp=require(base?path.join(base,'@sparticuz/chromium/build/index.js'):'@sparticuz/chromium').default;
  launch=async()=>({executablePath:await sp.executablePath(),args:sp.args});
}
const root = process.env.LEDGER_TEST_ROOT || path.resolve(__dirname, '..');
const probe = process.argv.includes('--probe');
const img = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z/LsAAAAASUVORK5CYII=', 'base64');
const review = '每日复盘/2026/12月/2026-12-28.md';
const visit = '体检/2026-12-25-测试.md', exam = '体检/2026-12-26-测试.md', health = '健康索引.json';
const files = {
  '人生决策记录.md':'# 人生决策记录\n\n## D-001 测试决策\n\n- [ ] 待回看\n\n### D-001-S01 子决策\n\n细分记录',
  '长期规划.md':'# 合成规划\n\n## 当前目标\n\n- 测试',
  '个人背景.md':'# 合成背景\n\n背景内容',
  '财务状况概览.md':'# 合成财务\n\n| 内容 | 金额 |\n| --- | --- |\n| 测试 | 10 |',
  [review]:'# 合成日记\n\n测试日记正文\n\n> 引用文本\n\n`代码`\n\n[链接](https://example.com/)\n\n| 表头 | 表头二 |\n| --- | --- |\n| 正文 | 10 |\n\n![合成图片](测试.png)',
  '每日复盘/2026/12月/测试.png':img,
  '每日复盘/2026/11月/2026-11-26.md':'# 上月日记\n\n旧月份内容',
  [visit]:'# 健康合成', [exam]:'# 体检合成',
  [health]:JSON.stringify([{path:visit,category:'就医'},{path:exam,category:'体检'}]),
  '饮食记录/2026/12月/2026-12-28.md':'# 合成饮食\n\n饮食文本',
  '精选文章/测试.md':'# 精选文档\n\n精选内容',
  '精选索引.json':JSON.stringify([{path:'精选文章/测试.md',title:'精选文档',label:'示例',date:'2026-12-28'}]),
  '卦记原文/测试.md':'# 卦记测试\n\n卦记内容',
  '卦记索引.json':JSON.stringify([{path:'卦记原文/测试.md',title:'卦记测试',date:'2026-12-28',hexagram:'测试卦'}]),
};
for(let i=0;i<95;i++)files['知乎文章/测试搜索-'+String(i).padStart(3,'0')+'.md']='# 搜索记录 '+String(i).padStart(3,'0')+'\n\n分页检索词';
const fixture = Object.entries(files).map(([p,v],i)=>({path:p,body:Buffer.isBuffer(v)?v:Buffer.from(v),sha:String(i+1),type:'blob',size:Buffer.byteLength(v)}));
function auditSurface() {
  const transparent=[0,0,0,0], white=[255,255,255,1], over=(a,b)=>{const alpha=a[3]+b[3]*(1-a[3]);return alpha?[(a[0]*a[3]+b[0]*b[3]*(1-a[3]))/alpha,(a[1]*a[3]+b[1]*b[3]*(1-a[3]))/alpha,(a[2]*a[3]+b[2]*b[3]*(1-a[3]))/alpha,alpha]:transparent;};
  const rgba=s=>{const parts=(s.match(/[\d.]+/g)||[]).map(Number);return parts.length>=3?[...parts.slice(0,3),parts[3]??1]:transparent;};
  const opacity=(c,a)=>[...c.slice(0,3),c[3]*a];
  const luminance=c=>{const linear=c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];};
  const contrast=(a,b)=>{const l=[luminance(a),luminance(b)].sort((a,b)=>a-b);return (l[1]+.05)/(l[0]+.05);};
  const hex=c=>'#'+c.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
  function paints(el,color=transparent) {
    let bg=transparent,fg=color;
    for(let n=el;n;n=n.parentElement){const s=getComputedStyle(n),layer=rgba(s.backgroundColor),a=Number(s.opacity);bg=opacity(over(bg,layer),a);fg=opacity(over(fg,layer),a);}
    return [over(fg,white),over(bg,white)];
  }
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&!e.closest('[hidden]');
  const name=e=>e.id?'#'+e.id:e.tagName.toLowerCase()+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\s+/).join('.'):'');
  const rows=[];
  function add(el,kind,fg,bg,target,criterion='required') {
    rows.push({element:name(el),kind,text:(el.getAttribute('aria-label')||el.textContent||el.value||el.placeholder||'').trim().slice(0,45),fg:hex(fg),bg:hex(bg),ratio:+contrast(fg,bg).toFixed(2),target,criterion});
  }
  const topModal=document.querySelector('dialog[open]');
  for(const el of document.querySelectorAll('body *')){
    if(!visible(el)||(topModal&&!topModal.contains(el)&&el!==topModal))continue;
    const s=getComputedStyle(el),isText=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());
    const disabled=!!el.closest(':disabled');
    // Native checkbox/search clear decoration is rendered by Chromium, not CSS border color.
    const isInput=el.matches('input:not([type=checkbox])');
    if(isText||(isInput&&el.value)){
      const [fg,bg]=paints(el,rgba(s.color));const large=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&parseInt(s.fontWeight)>=700);
      add(el,'text',fg,bg,disabled?4.5:large?3:4.5,disabled?'disabled':'required');
    }
    if(el.matches('input[placeholder]:placeholder-shown')){
      const p=getComputedStyle(el,'::placeholder');const [fg,bg]=paints(el,opacity(rgba(p.color),Number(p.opacity)));add(el,'placeholder',fg,bg,4.5);
    }
    if(el.matches('input:not([type=checkbox]),button,.review-switch a')&&parseFloat(s.borderTopWidth)>0&&s.borderTopStyle!=='none'&&rgba(s.borderTopColor)[3]>0){
      const [fg]=paints(el,rgba(s.borderTopColor));const [,outside]=paints(el.parentElement);
      // A boundary contrasts with the adjacent surface, not necessarily its own fill.
      add(el,'border',fg,outside,3,disabled?'disabled':'required');
    }
    if(el.matches(':focus-visible')&&parseFloat(s.outlineWidth)>0&&s.outlineStyle!=='none'){
      const [fg,bg]=paints(el,rgba(s.outlineColor));const [,outside]=paints(el.parentElement);add(el,'focus',fg,parseFloat(s.outlineOffset)<0?bg:outside,3);
    }
    if(el.matches('.lp-check')&&el.textContent.trim()){
      const [fg,bg]=paints(el,rgba(s.color));add(el,'selection-icon',fg,bg,3);
    }
  }
  return rows;
}
(async()=>{
const browser=await chromium.launch(await launch());
let failures=[];
try{for(const width of [320,390,1440]){
  const context=await browser.newContext({viewport:{width,height:800},colorScheme:'light',hasTouch:width<761,serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[],requests=[];let mode='ok',rev='a',delay=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),p=u.pathname;
    if(u.host==='life.test'){
      const f=p.split('/').at(-1)||'index.html';if(!['index.html','app.mjs','style.css','icon.svg'].includes(f))return r.abort();
      return r.fulfill({body:await fs.readFile(path.join(root,'life',f)),contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
    }
    if(u.host!=='api.github.com')return r.abort();requests.push(r.request().method());assert.equal(r.request().method(),'GET');
    if(p.endsWith('/branches/main')){if(delay)await new Promise(r=>setTimeout(r,500));if(mode==='401')return r.fulfill({status:401,json:{}});if(mode==='503')return r.fulfill({status:503,json:{}});return r.fulfill({json:{commit:{sha:rev.repeat(40),commit:{tree:{sha:'b'.repeat(40)}}}}});}
    if(p.includes('/git/trees/'))return r.fulfill({json:{tree:fixture.map(({body,...x})=>x)}});
    if(p.includes('/git/blobs/')){const f=fixture.find(x=>p.endsWith('/'+x.sha));if(!f)return r.fulfill({status:404,json:{}});if(mode==='health-fail'&&f.path===health)return r.fulfill({status:500,json:{}});return r.fulfill({json:{encoding:'base64',content:f.body.toString('base64')}});}
    return r.abort();
  });
  const content=page.locator('#content');
  const compare=async()=>await page.evaluate(auditSurface);
  const surface=async(state,options={})=>{
    let rows=await compare();
    // De-duplicate repeated cards and retain exact rendered colour pairs for audit.
    const unique=[...new Map(rows.map(r=>[JSON.stringify([r.element,r.kind,r.fg,r.bg,r.criterion]),r])).values()];
    const bad=unique.filter(r=>r.ratio<r.target);
    console.log(JSON.stringify({width,scheme:await page.evaluate(()=>matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),state,count:rows.length,bad,measurements:unique}));
    if(!options.ignore&&!probe)failures.push(...bad.map(r=>({width,state,...r})));
    return unique;
  };
  await page.goto('https://life.test/life/');await page.locator('#connect').waitFor({state:'visible'});
  const token=page.locator('#token');await token.fill('synthetic-fixture');await token.focus();const beforeLogin=await surface('login-light',{ignore:true});
  await page.emulateMedia({colorScheme:'dark'});assert.equal(await token.inputValue(),'synthetic-fixture');await surface('login-dark');
  await page.emulateMedia({colorScheme:'light'});assert.deepEqual(await compare().then(x=>[...new Map(x.map(r=>[JSON.stringify([r.element,r.kind,r.fg,r.bg,r.criterion]),r])).values()]),beforeLogin);
  await page.emulateMedia({colorScheme:'dark'});await page.locator('#remember').uncheck();delay=true;await page.locator('#open-archive').click();await page.locator('#open-archive:disabled').waitFor();await surface('login-loading');delay=false;
  await content.getByText('最近记录',{exact:true}).waitFor();
  const query=page.locator('#query');await surface('home');
  await query.fill('未提交搜索');await query.focus();await surface('search-focus');const beforeDark=await compare();
  await page.emulateMedia({colorScheme:'light'});assert.equal(await query.inputValue(),'未提交搜索');await surface('home-input-light',{ignore:true});
  await page.emulateMedia({colorScheme:'dark'});assert.equal(await query.inputValue(),'未提交搜索');assert.deepEqual(await compare(),beforeDark);await query.fill('');
  if(width===1440){await page.locator('#search button').hover();await surface('search-hover');await page.mouse.down();await surface('search-active');await page.mouse.move(width-2,2);await page.mouse.up();await page.locator('[data-view=decisions]').hover();await surface('nav-hover');}
  const nav=async(view,selector)=>{await page.locator('[data-view='+view+']').click();await content.locator(selector).first().waitFor();};
  await nav('reviews','.review-month-trigger');await surface('reviews');await content.locator('.review-month-trigger').click();const modal=page.locator('.life-picker[open]');await modal.waitFor();await surface('month-modal');await page.keyboard.press('Tab');await surface('month-keyboard-focus');
  const darkModal=await compare();await page.emulateMedia({colorScheme:'light'});assert.ok(await modal.isVisible());await page.emulateMedia({colorScheme:'dark'});assert.deepEqual(await compare(),darkModal);
  if(width===1440){await modal.locator('.lp-option[aria-pressed=false]').first().hover();await surface('month-hover');}
  await modal.getByRole('button',{name:'取消',exact:true}).click();await modal.waitFor({state:'hidden'});await page.waitForFunction(()=>!history.state?.lifeMonthPicker);
  await content.getByText('2026-12-28',{exact:true}).click();await content.locator('.image-preview-button').waitFor();await surface('review-detail');await content.locator('.image-preview-button').click();await page.locator('.life-image-viewer[open]').waitFor();await page.locator('.image-viewer-actions button[aria-label="缩小"]:disabled').waitFor();await surface('image-viewer');await page.keyboard.press('Escape');await page.locator('.life-image-viewer').waitFor({state:'detached'});
  await nav('decisions','.panel');await content.getByText('按决策查看',{exact:true}).waitFor();await surface('decisions');
  await nav('archive','.panel');await surface('archive');
  mode='health-fail';await nav('medical','.review-switch');await content.locator('.health-warning').waitFor();await surface('health-warning');mode='ok';await content.getByRole('button',{name:'重试分类'}).click();await content.getByText('2026-12-25-测试',{exact:true}).waitFor();await surface('health');await content.getByText('体检',{exact:true}).click();await content.getByText('2026-12-26-测试',{exact:true}).waitFor();await surface('health-exams');
  await nav('diet','.review-switch');await content.getByText('2026-12-28',{exact:true}).waitFor();await surface('diet');await content.getByRole('link',{name:'按日期'}).click();await content.getByText('2026年',{exact:true}).waitFor();await surface('diet-dates');
  await nav('zhihu','.panel');await content.getByText('测试搜索-094',{exact:true}).waitFor();await surface('zhihu');
  await nav('plan','.source');await content.getByText('合成规划',{exact:true}).first().waitFor();await surface('plan');
  await nav('background','.source');await content.getByText('合成背景',{exact:true}).first().waitFor();await surface('background');
  await nav('finance','.source');await content.getByText('合成财务',{exact:true}).first().waitFor();await surface('finance');
  await query.fill('分页检索词');await page.locator('#search button').click();await page.waitForFunction(()=>document.querySelector('#content .muted')?.textContent==='找到 95 条记录');await surface('search-results');
  await content.getByRole('button',{name:'下一页'}).click();await content.getByText('2 / 2 页',{exact:true}).waitFor();await surface('search-page-end');
  mode='503';delay=true;await page.locator('#sync-retry').click();await page.locator('#sync-retry:disabled').waitFor();await surface('sync-loading');await page.waitForFunction(()=>document.querySelector('#session-status').textContent.includes('检查失败'));delay=false;await surface('sync-error');
  mode='ok';await page.locator('#sync-retry').click();await page.waitForFunction(()=>document.querySelector('#session-status').textContent.includes('已是最新版本'));await surface('sync-success');
  mode='401';await page.locator('#sync-retry').click();await page.locator('#connect').waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('#auth-status').textContent.includes('令牌无效'));await surface('auth-error');
  assert.deepEqual(errors,[]);assert.ok(requests.length>0&&requests.every(x=>x==='GET'));
  console.log(JSON.stringify({width,verified:{themeSwitch:true,unsavedToken:true,unsavedQuery:true,modalSurvivesToggle:true,readOnly:true,errors:0}}));
  await context.close();
}}
finally{await browser.close();}
if(failures.length)throw Error('Dark mode audit: '+failures.length+' failing measurements\n'+JSON.stringify(failures.slice(0,15),null,2));
})().catch(e=>{console.error(e);process.exit(1);});
