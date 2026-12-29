const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const base = process.env.WEEKLY_BASE_REF;
const site = 'https://weekly.test/weekly/';
const A = 'agent/2026/W52', B = 'ai-infra/2026/W52';
const records = [
  { id: A, topic: 'agent', date: '2026-12-27', title: '模拟周报甲', contentRevision: 'one', tags: ['架构'] },
  { id: B, topic: 'ai-infra', date: '2026-12-26', title: '模拟周报乙', contentRevision: 'one', tags: ['性能'] },
];
const body = `## 模拟正文\n\n正文、**强调**与 [来源链接](https://example.com/fixture)，以及 \`code\`。\n\n> 引用正文。\n\n| 字段 | 值 |\n| ---- | ---- |\n| 性能 | 1 |\n\n\`\`\`js\nconst fixture = true;\n\`\`\`\n\n## 第二节\n\n${('模拟长段落 '.repeat(60)+'\n\n').repeat(8)}`;
const data = {flow:['输入','输出'],charts:[{title:'模拟图表',unit:'元',points:[{label:'项目甲',value:1,group:'正值'},{label:'项目乙',value:2,group:'正值'},{label:'项目丙',value:-1,group:'负值'}],note:'说明文字'}],simulator:'gpu-sharing',sources:[{title:'测试来源',url:'https://example.com/fixture',date:'2026-12-28'}]};
// Compute WCAG contrast on rendered CSS colors, alpha-composited from the actual
// element and all ancestor backgrounds; opacity applies to the whole control group.
async function sample(page, selector, pseudo='') {
  const loc=page.locator(selector).first();
  await loc.waitFor({state:'visible'});
  return loc.evaluate((el,pseudo)=>{
    const css=(e,p)=>getComputedStyle(e,p||null);
    function rgba(s){const values=s.match(/[\d.]+/g)?.map(Number);if(!values||values.length<3)throw Error('Unsupported color '+s);return [values[0],values[1],values[2],values[3]??1];}
    function over(a,b){const alpha=a[3]+b[3]*(1-a[3]);return alpha ? [0,1,2].map(i=>(a[i]*a[3]+b[i]*b[3]*(1-a[3]))/alpha).concat(alpha) : [0,0,0,0];}
    function fade(a,k){return [...a.slice(0,3),a[3]*k];}
    const luminance=a=>a.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const ratio=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
    const hex=a=>'#'+a.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
    const chain=[];for(let e=el;e;e=e.parentElement)chain.push(e);
    const style=css(el), text=css(el,pseudo);const fg=rgba(text.color);const pseudoBg=pseudo?rgba(text.backgroundColor):[0,0,0,0];
    function composited(pixel, start=0){for(let i=start;i<chain.length;i++){const c=css(chain[i]);pixel=fade(over(pixel,rgba(c.backgroundColor)),Number(c.opacity));}return over(pixel,[255,255,255,1]);}
    const bg=composited(pseudoBg), ink=composited(over(fade(fg,pseudo?Number(text.opacity):1),pseudoBg));
    const outer=composited([0,0,0,0],1);
    const border=composited(rgba(style.borderTopColor));
    const outline=composited(rgba(style.outlineColor),1);
    const shadowColor=style.boxShadow.match(/^rgba?\([^)]+\)/)?.[0];const shadow=shadowColor?composited(rgba(shadowColor)):bg;
    return {foreground:hex(ink),background:hex(bg),contrast:ratio(ink,bg),outer:hex(outer),border:hex(border),borderContrast:ratio(border,outer),borderStyle:style.borderTopStyle,outline:hex(outline),outlineStyle:style.outlineStyle,outlineContrast:ratio(outline,outer),selectionContrast:Math.max(ratio(bg,outer),Math.min(ratio(shadow,outer),ratio(shadow,bg))),opacity:style.opacity,boxShadow:style.boxShadow,fontSize:text.fontSize,weight:text.fontWeight};
  },pseudo);
}
const rows=[];
const failures=[];
async function pixelScan(page,selector,config){
 const el=page.locator(selector).first();await el.waitFor({state:'visible'});const png=await el.screenshot();
 const colors=await page.evaluate(async data=>{const blob=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'});const img=await createImageBitmap(blob);const canvas=new OffscreenCanvas(img.width,img.height);const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);const line=ctx.getImageData(0,Math.floor(img.height/2),img.width,1).data,map=new Map();for(let i=0;i<line.length;i+=4){const c='#'+[line[i],line[i+1],line[i+2]].map(n=>n.toString(16).padStart(2,'0')).join('');map.set(c,(map.get(c)||0)+1);}return [...map.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8);},png.toString('base64'));
 const luminance=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
 assert.ok(colors.length>1,selector+' did not render two native states');
 const levels=colors.slice(0,2).map(([hex])=>luminance(hex)),contrast=(Math.max(...levels)+.05)/(Math.min(...levels)+.05);
 console.log(JSON.stringify({viewport:config.width,theme:config.theme,state:'native pixels',selector,colors,contrast}));
 if(config.theme==='dark'&&contrast<3)failures.push(`${config.width} ${selector} native pigments: ${contrast.toFixed(2)} < 3`);
}
async function measure(page, name, selector, config, threshold=4.5, pseudo='', kind='text') {
  const v=await sample(page,selector,pseudo);
  const value=kind==='border'?v.borderContrast:kind==='outline'?v.outlineContrast:kind==='selection'?v.selectionContrast:v.contrast;
  const row={viewport:config.width,theme:config.theme,state:name,selector,pseudo,kind,threshold,...v,result:value};rows.push(row);console.log(JSON.stringify(row));
  if(config.theme==='dark'&&(threshold>value+.001||(kind==='outline'&&v.outlineStyle==='none')))failures.push(`${config.width} ${name} ${kind}: ${value.toFixed(2)} < ${threshold}`);
}
// All application traffic is isolated. The fixtures intentionally include chart,
// range, table, long paragraph, code and link, plus a two-report directory.
(async()=>{
 let launch;
 if(process.env.CHROMIUM_PATH)launch={executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']};
 else { let portable;try{portable=require('@sparticuz/chromium').default;}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}launch=portable?{executablePath:await portable.executablePath(),args:portable.args}:{channel:'chrome',headless:true}; }
 const browser=await chromium.launch(launch);
 try{
 for(const width of [320,390,1440]){
  const context=await browser.newContext({viewport:{width,height:800},colorScheme:'light',hasTouch:width<761,serviceWorkers:'block'});
  const requests=[],errors=[];let mode='ok',resumeRequest;
  const files=Object.fromEntries(await Promise.all(['index.html','app.mjs','style.css','markdown.mjs','icon.svg'].map(async name=>[name,base?execFileSync('git',['show',`${base}:weekly/${name}`],{cwd:root}):await fs.readFile(path.join(root,'weekly',name))])));
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.hostname==='weekly.test'){
    const f=p.split('/').pop()||'index.html';if(!files[f])return r.abort();
    return r.fulfill({body:files[f],contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
   }
   if(u.hostname!=='api.github.com')return r.abort();
   requests.push(r.request().method());assert.equal(r.request().method(),'GET');
   if(mode==='blocked')return r.fulfill({status:503,body:'模拟故障'});
   if(mode==='hold'&&p.endsWith('/WeeklyLedger-data'))await new Promise(resolve=>{resumeRequest=resolve;});
   if(p.endsWith('/WeeklyLedger-data'))return r.fulfill({json:{private:true,full_name:'He1senbergg/WeeklyLedger-data',default_branch:'main'}});
   if(p.endsWith('/commits/main'))return r.fulfill({json:{sha:'a'.repeat(40)}});
   if(p.endsWith('/index.json'))return r.fulfill({json:{reports:records}});
   if(p.endsWith('/report.md'))return r.fulfill({body});
   if(p.endsWith('/data.json'))return r.fulfill({json:data});
   if(p.endsWith('/biren.json'))return r.fulfill({json:{events:[{label:'模拟追踪',date:'2026-12-28',summary:'测试'}],...data}});
   return r.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(site);await page.locator('#connect').click();
  await page.locator('[name=token]').fill('fixture-token');
  let cfg={width,theme:'light'};
  await measure(page,'连接弹窗正文','#connection p',cfg);await measure(page,'令牌输入文本','[name=token]',cfg);await measure(page,'令牌输入边界','[name=token]',cfg,3,'','border');
  await page.emulateMedia({colorScheme:'dark'});cfg={width,theme:'dark'};
  assert.equal(await page.locator('[name=token]').inputValue(),'fixture-token');
  await measure(page,'连接弹窗正文','#connection p',cfg);await measure(page,'令牌输入文本','[name=token]',cfg);await measure(page,'令牌输入边界','[name=token]',cfg,3,'','border');await measure(page,'连接弹窗边界','#connection',cfg,3,'','border');await pixelScan(page,'[name=remember]',cfg);await page.locator('[name=remember]').check();await pixelScan(page,'[name=remember]',cfg);await page.locator('[name=remember]').uncheck();
  await page.emulateMedia({colorScheme:'light'});assert.equal(await page.locator('[name=token]').inputValue(),'fixture-token');
  // Connect using the synthetic read-only fixture. The app itself owns DOM creation.
  await page.locator('#credentials button[type=submit]').click();await page.locator('#archive a').first().waitFor();
  await page.waitForFunction(()=>!document.querySelector('#check-updates').disabled);
  const lightBefore=await sample(page,'#search','::placeholder');
  await page.locator('#search').fill('模拟');assert.equal(await page.locator('#archive a').count(),2);
  await page.emulateMedia({colorScheme:'dark'});cfg={width,theme:'dark'};assert.equal(await page.locator('#search').inputValue(),'模拟');
  await page.locator('#search').clear();
  await measure(page,'搜索占位文字','#search',cfg,4.5,'::placeholder');
  await measure(page,'搜索框边界','#search',cfg,3,'','border');
  await page.locator('#search').press('Tab');await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('#search').evaluate(e=>e.matches(':focus-visible')),true);await measure(page,'搜索焦点轮廓','#search',cfg,3,'','outline');
  await measure(page,'搜索按钮','#search-form .primary',cfg);
  await measure(page,'侧栏导航未选','.filters button[data-topic=agent]',cfg);
  await measure(page,'侧栏导航选中','.filters button[data-topic=all]',cfg);
  await measure(page,'侧栏选中边界','.filters button[data-topic=all]',cfg,3,'','border');
  await measure(page,'归档报告链接','#archive a',cfg);
  await measure(page,'归档日期和主题','#archive a small',cfg);
  await measure(page,'归档小节','#archive h3',cfg);
  await measure(page,'同步状态','#sync-detail',cfg);
  await measure(page,'连接按钮','#sidebar-disconnect',cfg);
  await measure(page,'连接按钮边界','#sidebar-disconnect',cfg,3,'','border');
  if(width===1440){await page.locator('.filters button[data-topic=agent]').hover();await measure(page,'侧栏 hover','.filters button[data-topic=agent]',cfg);await page.locator('#archive a').first().hover();await measure(page,'归档 hover','#archive a',cfg);await page.locator('#sidebarToggle').hover();await measure(page,'侧栏收起按钮 hover 图标','#sidebarToggle',cfg,3);}
  await page.locator('#search').fill('无匹配');await page.locator('#archive').getByText('没有匹配的报告。').waitFor();await measure(page,'无结果状态','#archive p',cfg);await page.locator('#search').fill('模拟');
  await page.emulateMedia({colorScheme:'light'});assert.equal(await page.locator('#search').inputValue(),'模拟');await page.locator('#search').clear();
  assert.equal((await sample(page,'#search','::placeholder')).contrast,lightBefore.contrast);
  await page.locator('#archive a').first().click();await page.locator('#report h1').waitFor();
  await page.emulateMedia({colorScheme:'dark'});cfg={width,theme:'dark'};
  await page.evaluate(()=>scrollTo(0,120));await page.waitForFunction(()=>Number(document.querySelector('#progress').value)>0&&Number(document.querySelector('#progress').value)<100);
  if(width<761)await page.locator('#mobile-toc').click();await pixelScan(page,'#progress',cfg);if(width<761)await page.locator('#mobile-toc').click();
  await pixelScan(page,'#report .chart meter',cfg);await pixelScan(page,'#report input[type=range]',cfg);
  await measure(page,'周报元数据','#report .meta',cfg);await measure(page,'周报标题','#report h1',cfg,3);
  await measure(page,'周报正文','#report h3 + p',cfg);await measure(page,'正文链接','#report p a',cfg);await measure(page,'引用','#report blockquote',cfg);
  await measure(page,'表头','#report th',cfg);await measure(page,'表格正文','#report td',cfg);await measure(page,'代码块','#report pre code',cfg);
  await measure(page,'流程图文字','#report .flow li',cfg);await measure(page,'图表标题','#report .chart figcaption',cfg);await measure(page,'图表标签','#report .chart label',cfg);await measure(page,'图表筛选','#report .chart select',cfg);await measure(page,'图表筛选边界','#report .chart select',cfg,3,'','border');
  await measure(page,'图表说明','#report .chart p',cfg);await measure(page,'模拟器输出','#report output',cfg);await measure(page,'引用链接','#report ol a',cfg);
  await measure(page,'收藏按钮','#report .actions button',cfg);await measure(page,'收藏按钮边界','#report .actions button',cfg,3,'','border');
  await page.locator('#report .actions button').first().click();await measure(page,'已收藏','#report .actions button',cfg);
  await page.locator('#report .actions button').nth(1).click();await measure(page,'已读按钮','#report .actions button[aria-pressed=true]:nth-child(2)',cfg);await measure(page,'禁用已读按钮','#report .reading-footer button',cfg,3);
  // The actual mobile TOC toggle and a near-top heading drive selected state.
  await page.evaluate(()=>scrollTo(0,Math.max(0,document.querySelector('#report h3').getBoundingClientRect().top+scrollY-80)));
  if(width<761){await page.locator('#mobile-toc').click();await measure(page,'移动目录按钮','#mobile-toc',cfg);}
  await page.waitForFunction(()=>!!document.querySelector('#toc [aria-current="location"]'));
  await measure(page,'目录选中','#toc [aria-current="location"]',cfg);await measure(page,'目录选择标识','#toc [aria-current="location"]',cfg,3,'','selection');if(width<761)await measure(page,'移动目录弹层边界','#reading',cfg,3,'','border');await measure(page,'目录链接','#toc a:not([aria-current])',cfg);await measure(page,'阅读进度文字','#progress-label',cfg);
  // Loading and failed states in the real refresh button and status output.
  if(width<761)await page.locator('#mobile-toc').click();
  mode='hold';await page.locator('#check-updates').click();await page.waitForFunction(()=>document.querySelector('#check-updates').disabled);await measure(page,'加载状态','#sync-detail',cfg);await measure(page,'加载禁用按钮','#check-updates',cfg,3);
  mode='ok';resumeRequest?.();await page.waitForFunction(()=>!document.querySelector('#check-updates').disabled);await measure(page,'成功状态','#sync-detail',cfg);
  mode='blocked';await page.locator('#check-updates').click();await page.waitForFunction(()=>document.querySelector('#sync-detail').textContent.includes('检查失败'));await measure(page,'错误状态','#sync-detail',cfg);assert.ok(await page.locator('#report h1').isVisible());mode='ok';
  await page.locator('#tracker-link').click();await page.locator('#report h2').filter({hasText:'模拟追踪'}).waitFor();await measure(page,'追踪正文','#report p',cfg);
  await page.emulateMedia({colorScheme:'light'});assert.equal((await sample(page,'#search','::placeholder')).contrast,lightBefore.contrast);
  assert.ok(requests.length>0&&requests.every(x=>x==='GET'));assert.deepEqual(errors,[]);
  await context.close();
 }
 }finally{await browser.close();}
 console.log(JSON.stringify({summary:'dark contrast checks',count:rows.filter(r=>r.theme==='dark').length,failures,mode:base?'baseline':'candidate'}));
 if(!base&&failures.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
