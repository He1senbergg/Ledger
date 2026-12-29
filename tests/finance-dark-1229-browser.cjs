const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const base=process.env.LEDGER_TEST_BROWSER_MODULES;
const resolveModule=name=>base?path.join(base,name):name;
const {chromium}=require(resolveModule('playwright-core'));
const sp=process.env.CHROMIUM_PATH?null:require(base?path.join(base,'@sparticuz/chromium/build/index.js'):'@sparticuz/chromium').default;
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const baseline=process.env.FINANCE_DARK_BASELINE,sourceCache=new Map;
async function asset(file){
 if(!baseline)return fs.readFile(file);
 if(!sourceCache.has(file))sourceCache.set(file,execFileSync('git',['show',baseline+':'+path.relative(root,file)],{cwd:root,maxBuffer:4*1024*1024}));
 return sourceCache.get(file);
}
const tags=[...Array.from({length:20},(_,i)=>'合成分类'+String.fromCharCode(65+i)),'住房水电','电子设备','餐饮','交通','食品饮料','娱乐学习','日用服饰','医疗健康','人情往来','通信订阅','旅行','工资奖金','公积金','利息','退款赔付','报销回款','红包补贴','劳务收入','快递','待分类'];
const record=(currency,tag,index,date='2026-12-20',kind='支出')=>({id:currency+'-'+index+'-'+date,version:'test',date,kind,category:tag,description:'合成测试'+tag,account:'现金',amount:kind==='支出'?100+index:-100-index,currency,tags:[tag],updatedAt:date+'T08:00:00Z',orderAt:date+'T08:00:00Z'});
const ledger={schema:1,records:[...tags.map((tag,i)=>record('CNY',tag,i)),record('JPY','旅行',0),record('USD','旅行',0),record('USD','餐饮',1),record('CNY','工资奖金',0,'2026-12-21','收入'),record('JPY','利息',0,'2026-12-21','收入'),record('USD','利息',0,'2026-12-21','收入'),...[10,12,16,20,28].flatMap((day,i)=>[{...record('CNY','投资',i,'2026-12-'+day,'投资余额'),id:'v'+i,amount:2000+i*50,account:'微众',investment:{asset:'fund',action:'valuation',breakdown:[{market:'us',platform:'微众',value:2000+i*50}]}},{...record('CNY','投资支出',i,'2026-12-'+day,'投资支出'),id:'b'+i,amount:100,account:'微众',investment:{asset:'fund',action:'buy',market:'us',platform:'微众'}}])],snapshots:[{month:'2026-12',position:'opening',balances:[{account:'微众',currency:'CNY',amount:1000},{account:'现金',currency:'CNY',amount:20000},{account:'现金',currency:'USD',amount:500},{account:'现金',currency:'JPY',amount:10000}]}],importReport:{months:[],issues:[]},meta:{'project:test':{id:'test',name:'合成项目',start:'2026-12-01',end:'2026-12-28',status:'draft',version:'p1',updatedAt:'2026-12-28T08:00:00Z',rates:{CNY:1,USD:7,JPY:.05},items:[{recordId:'CNY-0-2026-12-20',role:'expense',group:'合成分类'},{recordId:'JPY-0-2026-12-20',role:'review',reason:'待核对测试'}]}}};
async function setup(b,width){
 const p=await b.newPage({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,colorScheme:'dark',serviceWorkers:'block'}),errors=[],requests=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.clock.setFixedTime(new Date('2026-12-29T04:30:00Z'));
 await p.route('**/*',async r=>{let u=new URL(r.request().url());if(u.origin!==origin){requests.push({host:u.hostname,method:r.request().method()});return r.abort()}let file=path.join(root,u.pathname,u.pathname.endsWith('/')?'index.html':''),mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[path.extname(file)];try{return r.fulfill({body:await asset(file),contentType:mime||'application/octet-stream'})}catch{return r.fulfill({status:404,body:''})}});
 await p.goto(origin+'/finance/icon.svg');await p.evaluate(f=>new Promise((resolve,reject)=>{let r=indexedDB.open('FinanceLedger',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onerror=reject;r.onsuccess=()=>{let db=r.result,tx=db.transaction('state','readwrite');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject;tx.objectStore('state').put({ledger:f,pending:[],pendingMeta:{},lastSync:null},'main')} }),ledger);
 await p.goto(origin+'/finance/');await p.locator('.nav[data-view=ledger]').waitFor();await p.waitForTimeout(150);if(!(await p.locator('#labMetrics').evaluate(e=>e.open)))await p.locator('#labMetrics>summary').click();
 return {p,errors,requests};
}
async function scan(p,scope='body') {
 return p.evaluate(scope=>{
  const root=document.querySelector(scope), out=[];
  const rgb=s=>{let m=s.match(/^rgba?\((.*?)\)$/);if(!m)return null;let c=m[1].split(',').map(Number);return c.length===3?[...c,1]:c};
  const mix=(f,b)=>[0,1,2].map(i=>f[i]*f[3]+b[i]*(1-f[3])).concat(1);
  function luminance(c){let [r,g,b]=c.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b}
  function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
  const hex=c=>'#'+c.slice(0,3).map(n=>Math.round(n).toString(16).padStart(2,'0')).join('').toUpperCase();
  // Compose transparent layers from root to leaf, then account for opacity groups
  // on the text and background against the parent's painted surface.
  function paints(el,color,extraOpacity=1){
   const chain=[];for(let x=el;x;x=x.parentElement)chain.unshift(x);
   let painted=[255,255,255,1],surfaces=[];
   for(const node of chain){const s=getComputedStyle(node);const outside=painted;const b=rgb(s.backgroundColor);painted=b?mix(b,outside):outside;surfaces.push({outside,opacity:Number(s.opacity),surface:painted});}
   let back=painted,fore=mix([...color.slice(0,3),color[3]*extraOpacity],back);
   for(let i=surfaces.length-1;i>=0;i--){const {outside,opacity}=surfaces[i];if(opacity===1)continue;back=mix([...back.slice(0,3),opacity],outside);fore=mix([...fore.slice(0,3),opacity],outside)}
   return {fore,back};
  }
  function visible(el){return el.getClientRects().length&&el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})};
  function add(el,style,label,kind){
   const color=rgb(el instanceof SVGElement?style.fill:style.color);if(!color)return;
   const {fore,back}=paints(el,color,kind==='placeholder'?Number(style.opacity):1);
   const disabled=!!el.closest(':disabled,[aria-disabled=true]');const large=parseFloat(style.fontSize)>=24||(parseFloat(style.fontSize)>=18.66&&Number(style.fontWeight)>=700);
   const target=disabled?3:large?3:4.5;
   const name=el.id?'#'+el.id:el.tagName.toLowerCase()+'.'+[...el.classList].slice(0,2).join('.');
   const parent=el.parentElement;const context=parent?.id?'#'+parent.id:parent?.tagName.toLowerCase()+'.'+[...parent?.classList??[]].slice(0,2).join('.');
   out.push({name,context,text:label.slice(0,60),kind,color:hex(fore),bg:hex(back),ratio:+contrast(fore,back).toFixed(2),target,disabled});
  }
  for(const el of root.querySelectorAll('*')){if(!visible(el))continue;const s=getComputedStyle(el);if(el.matches('input:not([type=hidden],[type=checkbox],[type=radio],[type=file]), textarea, select')){if(el.value)add(el,s,'[value]','text');if(el.getAttribute('placeholder')&&!el.value)add(el,getComputedStyle(el,'::placeholder'),'[placeholder]','placeholder');continue;}
   if(el.tagName==='OPTION'||el.tagName==='OPTGROUP'||el instanceof SVGElement&&el.tagName!=='text'&&el.tagName!=='tspan')continue;
   let t=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();if(t)add(el,s,t,'text');
  }
  return out;
 },scope);
}
function report(width,view,rows){const low=rows.filter(x=>x.ratio<x.target),groups=new Map;for(const x of low){const key=[x.name,x.context,x.kind,x.color,x.bg].join('|');if(!groups.has(key))groups.set(key,x)};console.log(JSON.stringify({width,view,total:rows.length,low:[...groups.values()],key:rows.filter(x=>x.name.includes('category-icon')||x.context.includes('converted-card')||x.context==='#investmentOverall'||x.context==='#fxHistoryFilters'||x.context==='div.fx-history-point-row'||x.context==='article.'||x.name.includes('lab-help-caption')||x.name==='#refreshFx'||x.context==='#fxRates'||x.name.includes('investment-event-asset')||['━','┄'].includes(x.text)||x.name==='#search'||x.name==='#fxStatus')}));return low;}
async function boundary(p,selector,property='borderTopColor'){
 return p.locator(selector).first().evaluate((el,property)=>{
  const rgb=s=>s.match(/[\d.]+/g).map(Number);
  const background=node=>{for(let x=node;x;x=x.parentElement){let c=rgb(getComputedStyle(x).backgroundColor);if(c.length===3||c[3]===1)return c.slice(0,3)}return [255,255,255]};
  const lum=c=>c.slice(0,3).reduce((sum,v,i)=>{v/=255;return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)},0);
  const style=getComputedStyle(el),b=background(el.parentElement),c=rgb(style[property]),a=c.length===3?1:c[3],fg=c.slice(0,3).map((v,i)=>v*a+b[i]*(1-a));
  return {selector:el.id?'#'+el.id:el.className,color:style[property],background:b,ratio:+((Math.max(lum(fg),lum(b))+.05)/(Math.min(lum(fg),lum(b))+.05)).toFixed(2)};
 },property);
}
const click=async(p,x)=>{await p.locator(x).first().click();};
const nav=async(p,v)=>{await click(p,'.nav[data-view='+v+']');await p.waitForTimeout(100);};
(async()=>{let b;const widths=(process.env.WIDTHS||'320,390,1440').split(',').map(Number);const result=[];
 for(const width of widths){b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||await sp.executablePath(),headless:true,args:sp?.args||['--no-sandbox','--disable-dev-shm-usage']});try{
 const {p,errors,requests}=await setup(b,width);const boundaries=[];
 const sample=async(view,scope='body')=>{let rows=await scan(p,scope);result.push(...report(width,view,rows));return rows};
 await p.waitForTimeout(200);await sample('ledger');boundaries.push(await boundary(p,'#search'));await p.locator('#search').focus();boundaries.push(await boundary(p,'#search','outlineColor'));await p.locator('#search').blur();
 await click(p,'#add');await p.locator('#editor').waitFor();await sample('editor','#editor');
 const desc=p.locator('#recordForm [name=description]');await desc.fill('未保存测试');
 await p.emulateMedia({colorScheme:'light'});const light1=await desc.evaluate(e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor]);
 await p.emulateMedia({colorScheme:'dark'});assert.equal(await desc.inputValue(),'未保存测试');
 await p.emulateMedia({colorScheme:'light'});assert.deepEqual(await desc.evaluate(e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor]),light1);assert.equal(await desc.inputValue(),'未保存测试');
 await p.emulateMedia({colorScheme:'dark'});await click(p,'#closeEditor');await click(p,'#month');await p.locator('.finance-picker[open]').waitFor();await sample('date-picker','.finance-picker[open]');boundaries.push(await boundary(p,'.finance-picker .fp-cell:not([aria-pressed=true]):not(:disabled):not(.fp-today)'));await click(p,'.finance-picker .fp-close');
 await nav(p,'overview');await p.locator('#statsFrom').fill('2026-12-01');await p.locator('#statsTo').fill('2026-12-28');await p.waitForTimeout(150);
 const stats=await sample('overview');assert.equal(new Set(stats.filter(x=>x.name.includes('category-icon')).map(x=>x.bg)).size,20);
 if(width>760){await p.locator('button.category-stat').first().hover();await sample('category-hover');await p.mouse.move(0,0);}
 const fxArchive={schema:1,base:'CNY',source:'Frankfurter / CFETS',start:'2026-12-01',asOf:'2026-12-29',currencies:['EUR','GBP','HKD','JPY','USD'],rates:Object.fromEntries(Array.from({length:29},(_,i)=>{const date='2026-12-'+String(i+1).padStart(2,'0');return [date,{sourceDate:date,values:{EUR:7.5+i*.01,GBP:8.4+i*.01,HKD:.9+i*.001,JPY:.05+i*.0001,USD:7-i*.005}}]}))};
 // Install only synthetic rates into the actual in-memory data module.
 await p.evaluate(async archive=>{const fx=await import('/finance/overview-fx.mjs');fx.installFxArchive(archive)},fxArchive);
 await click(p,'[data-open-fx-history]');await p.locator('#fxHistoryDialog[open]').waitFor();
 if(!(await p.locator('#fxHistoryFilters').evaluate(e=>e.open)))await click(p,'#fxHistoryFilters>summary');
 await p.locator('#fxHistoryMode').selectOption('multi');await p.locator('#fxHistoryUnit').selectOption('day');await p.locator('#fxHistoryChart svg').waitFor();
 await sample('fx-filters-expanded','#fxHistoryDialog');
 await p.locator('#fxHistoryChart [data-fx-point]').last().click();await sample('fx-history-point','#fxHistoryDialog');
 await p.locator('#closeFxHistory').click();
 await click(p,'#manageTags');await p.locator('#tagManager[open]').waitFor();await sample('tag-manager','#tagManager');await click(p,'#closeTags');
 await click(p,'[data-open-fx-history]');await p.locator('#fxHistoryDialog[open]').waitFor();await sample('fx-history','#fxHistoryDialog');await p.locator('#closeFxHistory').click();
 await nav(p,'accounts');await sample('accounts');boundaries.push(await boundary(p,'#balanceDate'));
 await nav(p,'investments');await click(p,'#investmentCardsToggle');await click(p,'#investmentPlatformToggle');await click(p,'#investmentEventsToggle');await sample('investments');
 await click(p,'#splitEquities');await p.locator('#splitEditor[open]').waitFor();await sample('split-editor','#splitEditor');await click(p,'#closeSplit');
 await nav(p,'projects');await sample('projects');boundaries.push(await boundary(p,'.project-card.selected'));await nav(p,'planning');await sample('planning');await nav(p,'import');await sample('import');await nav(p,'settings');await sample('settings');
 console.log(JSON.stringify({width,boundaries,errors,requests:requests.filter(r=>r.method!=='GET'),themeTogglePreservesDraft:true}));if(!baseline)assert.ok(boundaries.every(x=>x.ratio>=3),JSON.stringify(boundaries));assert.deepEqual(errors,[]);assert.ok(requests.every(r=>r.method==='GET'));await p.close();
 }finally{await b.close()}}
 if(!baseline)assert.deepEqual(result,[]);
})().catch(e=>{console.error(e);process.exitCode=1});
