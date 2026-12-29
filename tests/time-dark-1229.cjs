const fs=require('node:fs/promises'),path=require('node:path'),A=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const sp=process.env.SPARTICUZ_MODULE?require(process.env.SPARTICUZ_MODULE).default:null;
const root=path.resolve(__dirname,'..'),observe=process.argv.includes('--observe');
const widths=process.env.TIME_TEST_WIDTH?[Number(process.env.TIME_TEST_WIDTH)]:[320,390,1440];
const day='2026-12-28',prev='2026-12-27';
const row=(version,start='',end='',ex={})=>({type:'auto',start,end,overnight:false,breakMinutes:0,note:'',version,updatedAt:'2026-12-28T00:00:00Z',...ex});
const days={[day]:row('r1','09:00'),[prev]:row('r2','08:00','18:30',{note:'测试备注'}),'2026-12-25':row('r3','09:00','17:00',{breakMinutes:30})};
const seed={db:{schema:1,days},pending:{[day]:{base:'remote'}},base:{[day]:'remote',[prev]:'r2','2026-12-25':'r3'},localDrafts:{draft:{date:prev,row:row('draft','09:00','18:30',{note:'测试草稿'})}}};
const json=(name,result)=>console.log(JSON.stringify({name,...result}));
(async()=>{const browser=await chromium.launch({executablePath:sp?await sp.executablePath():process.env.CHROMIUM_PATH,args:sp?sp.args:['--no-sandbox']});try{
 for(const width of widths){
  const mobile=width<761,c=await browser.newContext({viewport:{width,height:width===320?760:900},colorScheme:'light',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
  const p=await c.newPage(),errors=[],outside=[],writes=[];let releaseRead,readGate;p.on('pageerror',e=>errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-28T08:30:00Z'));
  await p.addInitScript(seed=>localStorage.setItem('wl-state',JSON.stringify(seed)),seed);
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='timeledger.test'){
    const rel=u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname;const f=path.join(root,rel);let body;try{body=await fs.readFile(process.env.TIME_BASE_CSS&&rel==='/time/style.css'?process.env.TIME_BASE_CSS:f)}catch{return r.fulfill({status:404,body:''})}
    return r.fulfill({body,contentType:({'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[path.extname(f)]||'application/octet-stream'});
   }
   if(u.hostname==='api.github.com'){
    if(r.request().method()==='PUT')writes.push(r.request().url());
    if(u.pathname.includes('/contents/')&&readGate)await readGate;
    const data={schema:1,days:{...days,[day]:row('remote2','08:00','19:00')}};
    return r.fulfill({json:u.pathname.includes('/contents/')?{sha:'mock-sha',content:Buffer.from(JSON.stringify(data)).toString('base64')}:{private:true,default_branch:'main',id:1,full_name:'He1senbergg/TimeLedger-Data'},headers:{'access-control-allow-origin':'*'}});
   }
   outside.push(u.hostname);return r.abort();
  });
  await p.goto('https://timeledger.test/time/');await p.waitForSelector('#timePickerDialog',{state:'attached'});
  // Composite rendered CSS colors from inside the control outward. Apply each opacity to its group once.
  const collect=async (state,checks,assertDark=false)=>{
   const result=await p.evaluate(checks=>{
    const parse=str=>{const m=str.match(/[-+]?\d*\.?\d+/g);if(!m||m.length<3)throw Error('Not an RGB color: '+str);return [...m.slice(0,3).map(Number),m.length>3?Number(m[3]):1]};
    const over=(top,bottom)=>{const a=top[3]+bottom[3]*(1-top[3]);return a?[...top.slice(0,3).map((v,i)=>(v*top[3]+bottom[i]*bottom[3]*(1-top[3]))/a),a]:[0,0,0,0]};
    const applyOpacity=(color,opacity)=>[...color.slice(0,3),color[3]*Number(opacity)];
    const luminance=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const ratio=(a,b)=>{const l=[luminance(a),luminance(b)].sort((a,b)=>b-a);return (l[0]+.05)/(l[1]+.05)};
    const hex=c=>'#'+c.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase();
    const transparent=[0,0,0,0];
    const sample=(el,paint=transparent,includeOwnBg=true)=>{
     let layer=paint;
     for(let current=el;current;current=current.parentElement){
      const s=getComputedStyle(current);
      if(s.backgroundImage!=='none')throw Error('Unhandled gradient at '+current.className);
      if(includeOwnBg||current!==el)layer=over(layer,parse(s.backgroundColor));
      layer=applyOpacity(layer,s.opacity);
      if(current.matches('dialog:modal'))return over(layer,parse(getComputedStyle(document.documentElement).backgroundColor));
     }
     return over(layer,[255,255,255,1]);
    };
    return checks.flatMap(([label,selector,min,kind='text'])=>{
     const els=[...document.querySelectorAll(selector)].filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
     return els.map(el=>{
      const s=getComputedStyle(el),ps=kind==='placeholder'?getComputedStyle(el,'::placeholder'):kind==='dot'?getComputedStyle(el,'::after'):s;
      const paint=kind==='border'?s.borderTopColor:kind==='outline'?s.outlineColor:kind==='dot'?ps.backgroundColor:kind==='accent'?s.accentColor:ps.color;
      const pixel=kind==='placeholder'||kind==='dot'?applyOpacity(parse(paint),ps.opacity):parse(paint);
      const fg=sample(el,pixel),bg=sample(el),outside=sample(el.parentElement),contrast=ratio(fg,kind==='border'||kind==='outline'||kind==='accent'?outside:bg);
      return {label,selector,kind,min,id:el.id,outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth,disabled:el.matches(':disabled'),value:el.textContent?.trim().slice(0,32)||el.placeholder||el.value||'',raw:paint,opacity:s.opacity,fg:hex(fg),bg:hex(kind==='border'||kind==='outline'||kind==='accent'?outside:bg),ratio:+contrast.toFixed(2),pass:contrast>=min};
     });
    });
   },checks);
   // Every named probe must have at least one visible real control in the actual page.
   for(const [label] of checks)A(result.some(x=>x.label===label),`${width} ${state}: missing probe ${label}`);
   json(state,{width,scheme:await p.evaluate(()=>matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),measurements:result});
   if(assertDark&&!observe)A.deepEqual(result.filter(x=>!x.pass),[],`${width} ${state}: failed contrast`);
   return result;
  };
  const main=[['page-title','.time-brand strong',4.5],['subtitle','.time-brand small',4.5],['home-link','header a',4.5],['header','h2',4.5],['form-label','#record label',4.5],['field','#date,#type,#start,#end',4.5],['field-border','#date,#type,#start,#end',3,'border'],['normal-button','#clockIn,#clockOut,#otherOpen,#dataOpen,#syncOpen,#forecastOpen',4.5],['normal-button-border','#clockIn,#clockOut,#otherOpen,#dataOpen,#syncOpen,#forecastOpen',3,'border'],['primary','#record > button.primary',4.5],['forecast-preview','#todayCheckout',4.5],['success','#recordSaveState',4.5],['attention','#syncOpen',3,'dot'],['data-attention','#dataOpen',3,'dot'],['checkbox-accent','#overnight',3,'accent'],['footer','footer',4.5]];
  // Light is recorded for later equality; do not broaden existing light-theme issues.
  const before=await collect('initial-light',main);
  await p.emulateMedia({colorScheme:'dark'});await collect('main-dark',main,true);await p.locator('#overnight').check();await collect('checked-dark',[['checked-accent','#overnight:checked',3,'accent']],true);await p.locator('#overnight').uncheck();
  if(!mobile){await p.locator('#clockIn').hover();await collect('hover-dark',[['hover-button','#clockIn',4.5],['hover-button-border','#clockIn',3,'border']],true);await p.mouse.down();await collect('pressed-dark',[['pressed-button','#clockIn:active',4.5]],true);await p.mouse.move(2,2);await p.mouse.up();}
  await p.keyboard.press('Tab');const focus=await p.evaluate(()=>document.activeElement?.outerHTML.slice(0,70));
  // Explicit keyboard focus on a real visible button for a stable focus-ring reading.
  await p.locator('#clockOut').focus();await p.keyboard.press('Shift+Tab');
  const focused=await p.evaluate(()=>document.activeElement?.id);A(focused);const focusResult=await collect('keyboard-focus-dark',[['focus-ring',':focus-visible',3,'outline']],true);A(focusResult.every(x=>x.outlineStyle!=='none'&&parseFloat(x.outlineWidth)>0));
  // Date field's required Clear is disabled in normal production. Today is enabled unless outside min/max.
  await p.locator('#date').click();await p.waitForSelector('#timePickerDialog[open]');
  const picker='#timePickerDialog';const calendarChecks=[['calendar-title',picker+' h2',4.5],['calendar-subtitle',picker+' .fp-subtitle',4.5],['calendar-day',picker+' .fp-cell:not([aria-pressed="true"]):not(:disabled)',4.5],['calendar-selected',picker+' .fp-cell[aria-pressed="true"]',4.5],['calendar-weekday',picker+' .fp-weekdays span',4.5],['calendar-nav',picker+' .fp-nav-btn:not(:disabled)',3],['calendar-period',picker+' .fp-period',4.5],['calendar-footer',picker+' .fp-text:not(:disabled)',4.5],['calendar-disabled',picker+' .fp-text:disabled',4.5],['calendar-confirm',picker+' .fp-primary',4.5],['calendar-cancel',picker+' .fp-secondary',4.5],['calendar-close',picker+' .fp-close',3]];
  await collect('calendar-dark',calendarChecks,true);await p.locator(picker+' .fp-secondary').click();await p.waitForSelector(picker+'[open]',{state:'hidden'});
  // Real disabled Today branch using bounded synthetic input (normal app date fields are unbounded).
  await p.locator('#date').evaluate(el=>el.max='2026-12-27');await p.locator('#date').click();
  await collect('calendar-bounded-dark',[['disabled-today',picker+' .fp-text:disabled:nth-child(2)',4.5],['disabled-day',picker+' .fp-cell:disabled:not([aria-pressed="true"])',3],['disabled-nav',picker+' .fp-nav-btn:disabled',3],['disabled-selected',picker+' .fp-cell:disabled[aria-pressed="true"]',4.5],['disabled-confirm',picker+' .fp-primary:disabled',4.5]],true);
  await p.locator(picker+' .fp-secondary').click();await p.waitForSelector(picker+'[open]',{state:'hidden'});await p.locator('#date').evaluate(el=>el.removeAttribute('max'));
  await p.locator('#start').click();await collect('time-picker-dark',[['time-label',picker+' .fp-time-label',4.5],['time-list-border',picker+' .fp-time-list',3,'border'],['time-value',picker+' .fp-time-list .fp-cell:not([aria-pressed="true"])',4.5],['time-selected',picker+' .fp-time-list [aria-pressed="true"]',4.5],['time-footer',picker+' .fp-text',4.5]],true);await p.locator(picker+' .fp-secondary').click();await p.waitForSelector(picker+'[open]',{state:'hidden'});
  await p.locator('#type').click();await collect('option-picker-dark',[['option-label',picker+' .fp-option:not([aria-pressed="true"]) .fp-option-text',4.5],['option-selected',picker+' .fp-option[aria-pressed="true"] .fp-option-text',4.5],['option-check',picker+' .fp-option[aria-pressed="true"] .fp-option-check',3]],true);await p.locator(picker+' .fp-secondary').click();await p.waitForSelector(picker+'[open]',{state:'hidden'});
  await p.locator('#otherOpen').click();await p.waitForSelector('#otherDialog[open]');
  await collect('other-dark',[['note-placeholder','#note',4.5,'placeholder'],['note-border','#note',3,'border'],['duration','#breakMinutes',4.5],['duration-border','#breakMinutes',3,'border'],['other-label','#otherDialog label',4.5],['other-heading','#otherTitle',4.5],['other-done','#otherDone',4.5]],true);
  await p.locator('#note').fill('未保存测试备注');await p.locator('#breakMinutes').fill('42');await p.emulateMedia({colorScheme:'light'});A.equal(await p.locator('#note').inputValue(),'未保存测试备注');await p.emulateMedia({colorScheme:'dark'});A.equal(await p.locator('#breakMinutes').inputValue(),'42');await p.locator('#otherDone').click();await p.waitForSelector('#otherDialog[open]',{state:'hidden'});
  await collect('unsaved-dark',[['pending','#recordSaveState',4.5]],true);
  await p.locator('#date').click();await p.locator(picker+' [aria-label="2026-12-27"]').click();await p.locator(picker+' .fp-primary').click();await p.waitForSelector(picker+'[open]',{state:'hidden'});await p.locator('#clockIn').click();await p.waitForFunction(()=>!document.querySelector('#timeNotice').hidden);await collect('toast-dark',[['warning-toast','#timeNotice',4.5]],true);await p.locator('#date').click();await p.locator(picker+' [aria-label="2026-12-28"]').click();await p.locator(picker+' .fp-primary').click();await p.waitForSelector(picker+'[open]',{state:'hidden'});
  await p.locator('#forecastOpen').click();await collect('forecast-dark',[['forecast-heading','#forecastTitle',4.5],['forecast-form','#future,#arrival',4.5],['forecast-warning','#forecastEvidence',4.5],['forecast-box','#forecast',4.5],['forecast-explanation','#forecastDialog .hint:not(#forecastEvidence)',4.5]],true);await p.locator('#forecastClose').click();
  await p.locator('#dataOpen').click();await p.waitForSelector('#dataDialog[open]');
  await collect('data-dark',[['metric-label','#metrics small,#metrics span',4.5],['metric-amount','#metrics strong',3],['table-head','.month-details th',4.5],['table-data','.month-details td',4.5],['missing-summary','#missingDays',4.5],['missing-mark','.missing-mark',4.5],['draft-difference','.difference-label',4.5],['draft-values','.conflict-table td',4.5],['draft-actions','#localDrafts button',4.5],['data-field','#month',4.5],['data-field-border','#month',3,'border']],true);
  await p.locator('#batchOpen').click();await p.waitForSelector('#batchDialog[open]');
  await collect('batch-dark',[['batch-legend','#batchDialog legend',4.5],['batch-label','#batchDialog label',4.5],['batch-fields','#batchStart,#batchEnd,#batchMode',4.5],['batch-primary','#batchForm .primary',4.5],['batch-fieldset','#batchDialog fieldset',3,'border']],true);
  await p.locator('#batchForm .primary').click();await collect('batch-error-dark',[['batch-error','#batchStatus',4.5]],true);await p.locator('#batchCancel').click();await p.waitForSelector('#batchDialog[open]',{state:'hidden'});await p.locator('#dataClose').click();await p.waitForSelector('#dataDialog[open]',{state:'hidden'});
  await p.locator('#syncOpen').click();await p.waitForSelector('#syncDialog[open]');
  await collect('sync-dark',[['sync-header','#syncTitle',4.5],['sync-notice','#syncDialog p:not(:empty)',4.5],['sync-fields','#repo,#token',4.5],['sync-field-border','#repo,#token',3,'border'],['sync-primary','#settings .primary',4.5],['sync-disabled','#timeSyncNow:disabled,#timeSyncToggle:disabled',4.5]],true);
  if(!mobile){const disabled=p.locator('#timeSyncNow');const bg=await disabled.evaluate(el=>getComputedStyle(el).backgroundColor);await disabled.hover();const hoverBg=await disabled.evaluate(el=>getComputedStyle(el).backgroundColor);json('disabled-hover',{width,bg,hoverBg});if(!observe)A.equal(bg,hoverBg);}
  readGate=new Promise(resolve=>releaseRead=resolve);await p.locator('#token').fill('synthetic-only');await p.locator('#settings .primary').click();await p.waitForFunction(()=>!document.querySelector('#timeSyncStop').hidden);await collect('sync-loading-dark',[['sync-loading','#timeSyncState',4.5],['sync-stop','#timeSyncStop',4.5],['connect-disabled','#settings .primary:disabled',4.5]],true);releaseRead();readGate=null;await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.includes('冲突'));await collect('sync-conflict-dark',[['sync-conflict','#timeSyncState,#syncMessage',4.5]],true);await p.locator('#syncClose').click();await p.waitForSelector('#syncDialog[open]',{state:'hidden'});
  await p.locator('#dataOpen').click();await collect('conflict-dark',[['cloud-conflict-fields','#conflicts td,#conflicts th',4.5],['cloud-conflict-mark','#conflicts .difference-label',4.5]],true);await p.locator('#dataClose').click();await p.waitForSelector('#dataDialog[open]',{state:'hidden'});
  await p.emulateMedia({colorScheme:'light'});const after=await collect('final-light',main.filter(x=>x[0]!=='success'));
  for(const a of after){const b=before.find(x=>x.label===a.label&&x.selector===a.selector&&x.id===a.id);A.equal(a.raw,b.raw,`${width} ${a.label} light raw color changed`);A.equal(a.bg,b.bg,`${width} ${a.label} light background changed`);}
  await p.locator('#otherOpen').click();A.equal(await p.locator('#note').inputValue(),'未保存测试备注');A.equal(await p.locator('#breakMinutes').inputValue(),'42');await p.locator('#otherDone').click();
  A.deepEqual(errors,[]);A.deepEqual(outside,[]);A.deepEqual(writes,[]);A.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('wl-state')).db.days['2026-12-28'].note),'');A.equal(await p.evaluate(()=>document.body.scrollWidth),width);
  json('theme-roundtrip',{width,draftPreserved:true,ledgerWriteCount:writes.length,errors,outside,focus,focused});await c.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e.stack);process.exit(1)});
