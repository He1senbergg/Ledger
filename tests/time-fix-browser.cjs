const fs=require('node:fs/promises'),path=require('node:path'),A=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const sp=process.env.SPARTICUZ_MODULE?require(process.env.SPARTICUZ_MODULE).default:null;
const root=path.resolve(__dirname,'..');const day='2026-12-28', prev='2026-12-27', empty='2026-12-26';
const row=(version,start='',end='',ex={})=>({type:'auto',start,end,overnight:false,breakMinutes:0,note:'',version,updatedAt:'2026-12-28T00:00:00Z',...ex});
const db=days=>({schema:1,days});
const local=days=>({db:db(days),pending:{},base:Object.fromEntries(Object.entries(days).map(([k,v])=>[k,v.version]))});
const initial=local({[day]:row('r1','09:00'),[prev]:row('excluded','','',{type:'off',leave:'excluded'})});
const log=(test,result)=>console.log(JSON.stringify({test,...result}));
(async()=>{const browser=await chromium.launch({executablePath:sp?await sp.executablePath():process.env.CHROMIUM_PATH,args:sp?sp.args:['--no-sandbox']});try{
 async function setup({width=1280,height=900,scheme='light',mobile=false,seed=initial,token=false,remote=db(seed.db.days),second=db({}),offline=false}={}){
  const c=await browser.newContext({viewport:{width,height},colorScheme:scheme,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
  const p=await c.newPage(),requests=[],errors=[],outside=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-28T08:30:00Z'));
  await p.addInitScript(({seed,token,offline})=>{
   if(!localStorage.getItem('seeded')){localStorage.setItem('wl-state',JSON.stringify(seed));if(token)localStorage.setItem('wl-token','synthetic-only');localStorage.setItem('seeded','1');}
   window.testOnline=!offline;Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.testOnline});
  },{seed,token,offline});
  let hold=null;
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url()),method=r.request().method();
   if(u.hostname==='timeledger.test'){
    const rel=u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname;const f=path.join(root,rel);let body;try{body=await fs.readFile(f)}catch{return r.fulfill({status:404,body:''})}
    return r.fulfill({body,contentType:({'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[path.extname(f)]||'application/octet-stream'});
   }
   if(u.hostname==='api.github.com'){
    const alt=u.pathname.includes('/Wrong-Private');requests.push({method,alt,pathname:u.pathname});
    if(method==='OPTIONS')return r.fulfill({headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,PUT,OPTIONS','access-control-allow-headers':'*'},status:204});
    let target=alt?second:remote;
    if(method==='GET'&&u.pathname.includes('/contents/')&&hold){const release=hold;hold=null;release.started();await release.promise;}
    if(method==='PUT'){target=JSON.parse(Buffer.from(r.request().postDataJSON().content,'base64')); if(alt)second=target;else remote=target;}
    return r.fulfill({json:u.pathname.includes('/contents/')?{sha:'mock-'+(alt?'alt':'main'),content:Buffer.from(JSON.stringify(target)).toString('base64')}:{private:true,default_branch:'main',id:alt?2:1,full_name:alt?'Fixture/Wrong-Private':'He1senbergg/TimeLedger-Data'},headers:{'access-control-allow-origin':'*'}});
   }
   outside.push(u.hostname);return r.abort();
  });
  await p.goto('https://timeledger.test/time/');
  await p.waitForSelector('#timePickerDialog',{state:'attached'});
  return {c,p,requests,errors,outside,holdNextRead:()=>{let resume,started;const promise=new Promise(resolve=>resume=resolve),arrived=new Promise(resolve=>started=resolve);hold={promise,started};return {resume,arrived};},changeRemote:value=>remote=value,remote:()=>remote,second:()=>second,read:()=>p.evaluate(()=>JSON.parse(localStorage.getItem('wl-state')))};
 }
 const click=async (p,s,mobile)=>mobile?p.locator(s).tap():p.locator(s).click();
 for(const [width,height,scheme,mobile] of [[1280,900,'light',false],[1280,900,'dark',false],[390,844,'light',true],[320,760,'dark',true],[844,390,'dark',true]]){
  const s=await setup({width,height,scheme,mobile});const p=s.p;
  const dd='#timePickerDialog';
  await click(p,'#date',mobile);await p.waitForSelector(dd+'[open]');await click(p,dd+' [aria-label="2026-12-27"]',mobile);await click(p,dd+' .fp-primary',mobile);await p.waitForSelector(dd+'[open]',{state:'hidden'});A.equal(await p.locator('#date').inputValue(),prev);
  await click(p,'#type',mobile);await p.waitForSelector(dd+'[open]');await click(p,dd+' .fp-option:nth-child(2)',mobile);A.equal(await p.locator('#type').inputValue(),'work');
  await click(p,'#start',mobile);await p.waitForSelector(dd+'[open]');await click(p,dd+' [aria-label="08小时"]',mobile);await click(p,dd+' [aria-label="30分钟"]',mobile);await click(p,dd+' .fp-primary',mobile);A.equal(await p.locator('#start').inputValue(),'08:30');
  await p.locator('#dataOpen').click();await p.waitForSelector('#dataDialog[open]');await p.waitForFunction(()=>history.state?.timeDialogDepth===1);
  const expanded=await p.locator('#timeDetailsToggle').getAttribute('aria-expanded');A.equal(expanded,'true');
  await click(p,'#month',mobile);await p.waitForFunction(()=>history.state?.timeDialogDepth===2);
  await p.goBack();await p.waitForFunction(()=>document.querySelector('#dataDialog').open&&!document.querySelector('#timePickerDialog').open&&history.state?.timeDialogDepth===1);
  const geometry=await p.evaluate(()=>{const d=document.querySelector('#dataDialog'),r=d.getBoundingClientRect(),c=document.querySelector('#timeDetailsPanel'),opt=document.querySelector('.time-record-options');return{body:document.body.scrollWidth,viewport:innerWidth,dialogFits:r.width<=innerWidth&&r.height<=innerHeight,tableScrollable:c.scrollWidth>c.clientWidth,recordOptionsFit:opt.scrollWidth<=opt.clientWidth,dialogColor:getComputedStyle(d).color,dialogBg:getComputedStyle(d).backgroundColor}});
  await p.locator('#month').click();await p.waitForFunction(()=>history.state?.timeDialogDepth===2);
  await p.locator(dd+' [aria-label="2026年11月"]').click();await p.locator(dd+' .fp-primary').click();await p.waitForFunction(()=>history.state?.timeDialogDepth===1);A.equal(await p.locator('#month').inputValue(),'2026-11');
  await p.locator('#batchOpen').click();await p.waitForFunction(()=>history.state?.timeDialogDepth===2);await p.locator('#batchMode').click();await p.waitForFunction(()=>history.state?.timeDialogDepth===3);await p.goBack();await p.waitForFunction(()=>document.querySelector('#batchDialog').open&&!document.querySelector('#timePickerDialog').open&&history.state?.timeDialogDepth===2);await p.goBack();await p.waitForFunction(()=>document.querySelector('#dataDialog').open&&!document.querySelector('#batchDialog').open&&history.state?.timeDialogDepth===1);await p.goBack();await p.waitForFunction(()=>!document.querySelector('dialog:modal'));
  A.equal(s.errors.length,0);A.equal(s.outside.length,0);A.equal(geometry.body,geometry.viewport);A.equal(geometry.dialogFits,true);A.equal(geometry.recordOptionsFit,true);
  log('ui',{width,height,scheme,mobile,geometry,errors:s.errors});
  await s.c.close();
 }
 // Unsaved date and batch navigation, plus preserved excluded marker.
 {const s=await setup();const p=s.p;await p.locator('#end').fill('20:00');A.match(await p.locator('#recordSaveState').innerText(),/尚未保存/);
 await p.locator('#date').click();await p.locator('#timePickerDialog [aria-label="2026-12-27"]').click();await p.locator('#timePickerDialog .fp-primary').click();await p.waitForFunction(()=>history.state?.timeDialogDepth!==1);
 await p.locator('#date').click();await p.locator('#timePickerDialog [aria-label="2026-12-28"]').click();await p.locator('#timePickerDialog .fp-primary').click();await p.waitForFunction(()=>history.state?.timeDialogDepth!==1);
 A.equal(await p.locator('#end').inputValue(),'20:00');A.match(await p.locator('#recordSaveState').innerText(),/尚未保存/);A.equal((await s.read()).db.days[day].end,'');
 log('dirty-date',{end:await p.locator('#end').inputValue(),status:await p.locator('#recordSaveState').innerText(),persisted:(await s.read()).db.days[day].end});
 await p.locator('#end').fill('20:30');await p.locator('#dataOpen').click();await p.locator('#batchOpen').click();await p.locator('#batchDays input[value="'+empty+'"]').check();await p.locator('#batchForm button.primary').click();await p.waitForSelector('#batchDialog[open]',{state:'hidden'});await p.waitForFunction(()=>history.state?.timeDialogDepth===1);
 A.equal(await p.locator('#end').inputValue(),'20:30');A.match(await p.locator('#recordSaveState').innerText(),/尚未保存/);A.equal((await s.read()).db.days[day].end,'');
 log('dirty-unrelated-batch',{end:await p.locator('#end').inputValue(),status:await p.locator('#recordSaveState').innerText(),persisted:(await s.read()).db.days[day].end});
 await p.locator('#batchOpen').click();await p.locator('#batchDays input[value="'+day+'"]').check();await p.locator('#batchForm button.primary').click();await p.waitForFunction(()=>document.querySelector('#batchStatus').textContent.includes('未保存'));A.equal((await s.read()).db.days[day].end,'');await p.locator('#batchCancel').click();await p.waitForFunction(()=>history.state?.timeDialogDepth===1);
 await p.goBack();await p.waitForFunction(()=>!document.querySelector('dialog:modal'));
 await p.reload();A.equal(await p.locator('#end').inputValue(),'20:30');A.match(await p.locator('#recordSaveState').innerText(),/尚未保存/);
 await p.locator('#date').click();await p.locator('#timePickerDialog [aria-label="2026-12-27"]').click();await p.locator('#timePickerDialog .fp-primary').click();await p.waitForFunction(()=>history.state?.timeDialogDepth!==1);
 A.equal(await p.locator('#type').inputValue(),'excluded');A.match(await p.locator('#attendanceHelp').innerText(),/均为 0/);
 await p.locator('#start').fill('10:00');await p.locator('#end').fill('12:00');await p.locator('#record > button.primary').click();await p.waitForFunction(()=>document.querySelector('#recordSaveState').textContent.includes('已保存'));
 await p.locator('#dataOpen').click();const line=await p.locator('#rows tr[data-date="'+prev+'"]').innerText();const saved=(await s.read()).db.days[prev];
 A.equal(saved.leave,'excluded');A.match(line,/不计入/);
 log('excluded-edit',{leave:saved.leave,start:saved.start,end:saved.end,line});
 await p.goBack();await p.waitForFunction(()=>!document.querySelector('dialog:modal'));
 await p.locator('#type').click();await p.locator('#timePickerDialog .fp-option:nth-child(3)').click();A.equal(await p.locator('#type').inputValue(),'off');await p.locator('#record > button.primary').click();await p.waitForFunction(()=>document.querySelector('#recordSaveState').textContent.includes('已保存'));A.equal((await s.read()).db.days[prev].leave,undefined);await p.locator('#dataOpen').click();A.equal(await p.locator('#rows tr[data-date="'+prev+'"] td').nth(5).innerText(),'2 h');
 await s.c.close();}
 // Keep edits made while an explicit save waits for the local-data lock.
 {const s=await setup();const p=s.p;
  await p.evaluate(()=>{window.localHeld=false;void navigator.locks.request('timeledger-state-v1',()=>new Promise(resolve=>{window.releaseLocal=resolve;window.localHeld=true;}));});await p.waitForFunction(()=>window.localHeld);
  await p.locator('#end').fill('19:00');await p.locator('#record > button.primary').click();await p.locator('#end').fill('');await p.evaluate(()=>window.releaseLocal());await p.waitForFunction(()=>JSON.parse(localStorage.getItem('wl-state')).db.days['2026-12-28'].end==='19:00');await p.waitForFunction(()=>document.querySelector('#discardDraft').hidden===false);
  A.equal(await p.locator('#end').inputValue(),'');A.match(await p.locator('#recordSaveState').innerText(),/尚未保存/);log('edit-during-save',{saved:(await s.read()).db.days[day].end,unsaved:await p.locator('#end').inputValue()});await s.c.close();}
 // Settings unsaved repo field changes auto-sync destination. All network synthetic.
 {const s=await setup({token:true});const p=s.p;await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));
 await p.locator('#syncOpen').click();await p.locator('#repo').fill('Fixture/Wrong-Private');await p.locator('#timeSyncNow').click();await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));A.equal(s.requests.filter(r=>r.alt).length,0);A.equal(Object.keys((await s.read()).db.days).length,2);const syncRequests=s.requests.length;await p.locator('#settings button.primary').click();A.match(await p.locator('#syncMessage').innerText(),/已绑定/);A.equal(s.requests.length,syncRequests);await p.locator('#syncClose').click();await p.waitForFunction(()=>!document.querySelector('dialog:modal'));
 // Trigger a real online event, simulating background auto-sync, without pressing Connect.
 await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));
 A.equal(s.requests.filter(r=>r.alt).length,0);A.equal(Object.keys((await s.read()).db.days).length,2);
 log('unsaved-repo-read',{altRequests:s.requests.filter(r=>r.alt).length,bound:await p.evaluate(()=>localStorage.getItem('wl-bound-repo-v1')),records:Object.keys((await s.read()).db.days).length});
 // Once the settings draft is rejected, ordinary saves still target the bound repository.
 await p.locator('#start').fill('08:00');await p.locator('#end').fill('18:00');await p.locator('#record > button.primary').click();await p.waitForFunction(()=>document.querySelector('#recordSaveState').textContent.includes('云端已确认'));
 A.equal(s.requests.filter(r=>r.alt).length,0);A.equal(s.remote().days[day].start,'08:00');A.equal(s.second().days[day],undefined);
 log('unsaved-repo-write',{altPuts:s.requests.filter(r=>r.alt&&r.method==='PUT').length,original:s.remote().days[day].start,other:s.second().days[day]?.start});
 await s.c.close();}
 // Cross-tab change and a delayed response must not apply data or send a PUT.
 {const s=await setup({token:true});const p=s.p;await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));
 const second=await s.c.newPage();await second.goto('https://timeledger.test/time/');await second.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));
 const {resume,arrived}=s.holdNextRead(),before=s.requests.length;s.changeRemote(db({}));await p.evaluate(()=>dispatchEvent(new Event('online')));await arrived;await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('正在读取云端'));
 await second.evaluate(()=>localStorage.setItem('wl-repo','Fixture/Wrong-Private'));await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.includes('已暂停'));resume();await p.waitForTimeout(100);
 A.equal(Object.keys((await s.read()).db.days).length,2);A.equal(s.requests.filter(r=>r.alt).length,0);A.equal(s.requests.slice(before).filter(r=>r.method==='PUT').length,0);
 await p.reload();await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.includes('已暂停'));A.equal(Object.keys((await s.read()).db.days).length,2);A.equal(s.requests.filter(r=>r.alt).length,0);
 log('bound-repo-late-response',{records:Object.keys((await s.read()).db.days).length,wrongReads:s.requests.filter(r=>r.alt).length,puts:s.requests.filter(r=>r.method==='PUT').length});await s.c.close();}
 // Dark touch taps stay unchanged. Desktop mouse hover remains.
 for(const mobile of [true,false]){const s=await setup({width:mobile?390:1280,height:844,scheme:'dark',mobile});const p=s.p,button=p.locator('#clockIn');const before=await button.evaluate(el=>getComputedStyle(el).backgroundColor);if(mobile)await button.tap();else await button.hover();await p.waitForTimeout(100);const after=await button.evaluate(el=>getComputedStyle(el).backgroundColor);if(mobile)A.equal(before,after);else A.notEqual(before,after);log('hover',{mobile,before,after});await s.c.close();}
 // Offline save and retry, overnight, regular day leave & break.
 {const s=await setup({token:true,offline:true});const p=s.p;A.equal(s.requests.length,0);
 await p.locator('#start').fill('20:00');await p.locator('#end').fill('06:30');await p.locator('#overnight').check();await p.locator('#otherOpen').click();await p.locator('#breakMinutes').fill('30');await p.locator('#otherDone').click();await p.waitForFunction(()=>!document.querySelector('dialog:modal'));
 await p.locator('#record > button.primary').click();await p.waitForFunction(()=>document.querySelector('#recordSaveState').textContent.includes('联网后同步'));const noRequests=s.requests.length;
 await p.evaluate(()=>{window.testOnline=true;dispatchEvent(new Event('online'));});await p.waitForFunction(()=>document.querySelector('#recordSaveState').textContent.includes('云端已确认'));
 await p.locator('#dataOpen').click();const cols=await p.locator('#rows tr[data-date="'+day+'"] td').allTextContents();
 log('offline-overnight',{localRequests:noRequests,puts:s.requests.filter(r=>r.method==='PUT').length,hours:cols[5],balance:cols[6],nextDay:cols[4],errors:s.errors});
 A.equal(cols[5],'10 h');A.equal(cols[6],'0 min');A.equal(noRequests,0);await s.c.close();}
}finally{await browser.close()}})().catch(e=>{console.error(e.stack);process.exit(1);})
