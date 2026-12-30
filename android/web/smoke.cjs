// Extract the local APK's assets in memory for an offline mobile layout and sync test.
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const apk=process.env.LEDGER_TEST_APK||path.join(__dirname,'../local/Ledger-local.apk');
const dir=require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(),'ledger-test-'));
process.on('exit',()=>require('node:fs').rmSync(dir,{recursive:true,force:true}));
execFileSync('python',['-c',[
 'from pathlib import Path',
 'import sys,zipfile',
 'for n in zipfile.ZipFile(sys.argv[1]).namelist():',
 " if n.startswith('assets/') and '..' not in n:",
 '  p=Path(sys.argv[2])/n',
 '  p.parent.mkdir(parents=True,exist_ok=True)',
 "  p.write_bytes(zipfile.ZipFile(sys.argv[1]).read(n).replace(b'@@OWNER@@',b'example'))"
].join('\n'),apk,dir]);
execFileSync('python',['-B',path.join(__dirname,'../working/tests/map_fixture.py'),path.join(dir,'assets')]);
const {chromium}=require("playwright"), fs=require("fs"),assert=require("node:assert/strict");
async function checkLearnModes(p,base){
 const entry=base+'/learn/index.html',reader=entry+'?readonly=1';
 const tasks=Array.from({length:24},(_,i)=>({id:'demo-'+i,title:'Lesson '+i,quadrant:'now',completed:false}));
 const writes=[];
 await p.route('https://api.github.com/**',route=>{
  const req=route.request(),file=req.url().endsWith('/contents/tasks.json');
  if(req.method()!=='GET'){writes.push(req.method());return route.abort()}
  return route.fulfill({json:file?{sha:'demo',encoding:'base64',content:Buffer.from(JSON.stringify(tasks)).toString('base64')}:{private:true}});
 });
 const waitReady=()=>p.waitForSelector('#sync-state[data-tone=ready]',{timeout:5000});
 const open=()=>p.click('#open-sync');
 const change=()=>p.click('#switch-mode');
 await p.evaluate(()=>localStorage.setItem('learnledger-token','demo-editor'));
 await p.reload();
 await waitReady();
 await checkHeader(p,'learn');
 const board=await p.evaluate(()=>localStorage.getItem('learnledger.board.v1'));
 assert.ok(board);
 await open();
 await change();
 await p.waitForURL(reader,{timeout:3500});
 await p.fill('#connect [name=token]','demo-reader');
 await p.check('#connect [name=remember]');
 await p.click('#connect [type=submit]');
 await waitReady();
 await checkHeader(p,'learn');
 await p.reload();
 await waitReady();
 await checkHeader(p,'learn');
 assert.equal(await p.evaluate(()=>localStorage.getItem('learnledger.board.v1')),board);
 await open();
 await p.waitForFunction(()=>window.layout==='hide');
 let prompts=0;
 p.once('dialog',d=>{prompts++;return d.dismiss()});
 await change();
 assert.equal(p.url(),reader);
 p.once('dialog',d=>{prompts++;return d.accept()});
 await change();
 await p.waitForURL(entry,{timeout:3500});
 await waitReady();
 assert.equal(prompts,2);
 await checkHeader(p,'learn');
 assert.deepEqual(writes,[]);
 console.log('Learn: connected, read-only, reload, cancel, return and zero writes OK');
}
async function checkReadingHeader(p,name,width){
 const bar=p.locator('header.top#sidebar');
 if(!await bar.count())return; // Older cached pages still use the flat toolbar.
 const wide=width>760;
 const pos=await bar.evaluate(async (host,wide)=>{
  const slot=host.querySelector('.ledger-slot');
  const brand=host.querySelector('.brand').getBoundingClientRect();
  const bar=host.getBoundingClientRect(),r=slot.getBoundingClientRect();
  const right=bar.right-parseFloat(getComputedStyle(host).paddingRight);
  const x=wide?(bar.left+bar.right)/2:(brand.right+right)/2;
  const aligned=wide?r.top>=brand.bottom-1:Math.abs(r.top+r.height/2-(brand.top+brand.height/2))<1;
  const menu=host.querySelector('#sidebarMenu').getBoundingClientRect();
  window.scrollTo(0,200);
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const y=slot.getBoundingClientRect().top+scrollY,scrolled=scrollY;
  window.scrollTo(0,0);
  return {x:r.left+r.width/2,expected:x,aligned,menuBelow:menu.top>=r.bottom-1,
    top:r.top,after:y,scrolled};
 },wide);
 assert.ok(Math.abs(pos.x-pos.expected)<1&&pos.aligned&&pos.menuBelow,name+' '+width+' misplaced '+JSON.stringify(pos));
 assert.ok(pos.scrolled>=180&&Math.abs(pos.top-pos.after)<1,name+' arrow must scroll with the header');
 if(width===852){
  const toggle=bar.locator('#sidebarToggle');
  await toggle.click();
  await p.waitForFunction(()=>window.layout==='hide',null,{timeout:2000});
  await toggle.click();
  await p.waitForFunction(w=>window.layout?.startsWith(w+','),width,{timeout:2000});
 }
}
async function checkAppearance(p,name) {
 // Change only the media preference. The document and unsaved input must survive.
 const field=await p.evaluateHandle(()=>{
  const input=document.createElement('input');
  input.hidden=true;input.value='pending';document.body.append(input);return input;
 });
 for(const colorScheme of ['light','dark','light']){
  await p.emulateMedia({colorScheme});
  await p.waitForFunction(dark=>{
   const rgb=getComputedStyle(document.documentElement).backgroundColor.match(/[0-9]+/g);
   const fg=getComputedStyle(document.body).color.match(/[0-9]+/g);
   return (Number(rgb[1])<128)===dark&&(Number(fg[1])>=128)===dark;
  },colorScheme==='dark',{timeout:3000});
  if(name==='learn'){
   // Only the app supplies sticky backgrounds for older downloaded headers.
   const colors=await p.evaluate(()=>{
    const main=document.querySelector('main');
    const old=main.classList.contains('ledger-old-study');
    main.classList.add('ledger-old-study');
    try{
     return ['header','#study nav'].map(s=>getComputedStyle(main.querySelector(s)).backgroundColor);
    }finally{main.classList.toggle('ledger-old-study',old)}
   });
   const bg=colorScheme==='dark'?'rgb(21, 28, 39)':'rgb(246, 248, 251)';
   assert.deepEqual(colors,[bg,bg],'cached header '+colorScheme);
  }
  assert.equal(await field.evaluate(i=>i.isConnected&&i.value),'pending',name);
 }
 await field.evaluate(i=>i.remove());
 await field.dispose();
}
async function checkHeader(p,name) {
 await p.evaluate(()=>{
  const channel=new MessageChannel();
  channel.port1.onmessage=e=>window.layout=e.data;
  window.postMessage('ledger-header',location.origin,[channel.port2]);
  const spacer=document.createElement('div');
  spacer.id='scroll-test';spacer.style.height='2000px';
  (document.querySelector('#study')||document.querySelector('main')).append(spacer);
 });
 for(const width of [320,360,...(name==='learn'?[380,381]:[]),384,760,761,852,1280,393]){
  await p.setViewportSize({width,height:width>600?385:790});
  await p.waitForFunction(w=>window.layout?.startsWith(w+','),width,{timeout:2500});
  const metrics=await p.evaluate(()=>{
   const slots=[...document.querySelectorAll('.ledger-slot')];
   const r=slots[0].getBoundingClientRect();
   const siblings=[...slots[0].parentElement.children].filter(e=>!slots.includes(e));
   const overlaps=slots.some(node=>{
    const b=node.getBoundingClientRect();
    return siblings.some(el=>{
     const a=el.getBoundingClientRect();
     return a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1;
    });
   });
   return {count:slots.length, msg:window.layout, x:Math.round(r.left),y:Math.round(r.top),
     size:[r.width,r.height],overlaps,clipped:siblings.filter(n=>
       // The side toggle extends its tap target and the mobile menu scrolls horizontally.
       n.id!=='sidebarToggle'&&!(n.id==='sidebarMenu'&&getComputedStyle(n).overflowX==='auto')&&
       n.scrollWidth>n.clientWidth+1).map(n=>n.className)};
  });
  const [,x,y]=metrics.msg.split(',').map(Number);
  assert.deepEqual(metrics.clipped,[],name+' '+width+' header overflow');
  assert.equal(metrics.count,1);
  assert.deepEqual(metrics.size,[44,44]);
  assert.ok(!metrics.overlaps&&Math.abs(x-metrics.x)<=1&&Math.abs(y-metrics.y)<=1&&x+44<=width&&y<=120);
  if(name==='life'||name==='weekly')await checkReadingHeader(p,name,width);
  if(name==='learn'){
   const readOnly=new URL(p.url()).searchParams.get('readonly')==='1';
   const label=await p.locator('#sync-label').evaluate(n=>getComputedStyle(n).fontSize==='0px'
     ?JSON.parse(getComputedStyle(n,'::after').content):n.textContent);
   assert.equal(label,width<=380?(readOnly?'只读':'同步'):(readOnly?'只读模式':'GitHub 同步'));
   if(width===360||width===852){
    for(const id of ['catalog','history','quadrants','today']){
     await p.evaluate(()=>window.scrollTo(0,320));
     const tab=p.locator('#study nav [aria-controls="'+id+'"]');
     // A locator click may scroll the tab into view. Hit its actual sticky position.
     const {x,y,top,hit}=await tab.evaluate(n=>{
      const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return {x,y,top:r.top,hit:scrollY>=300&&document.elementFromPoint(x,y)===n};
     });
     assert.ok(hit,name+' '+width+' '+id+' obscured');
     await p.mouse.click(x,y);
     assert.equal(await tab.getAttribute('aria-current'),'page');
     assert.ok(await p.locator('#'+id).isVisible());
     assert.ok(Math.abs(await tab.evaluate(n=>n.getBoundingClientRect().top)-top)<1);
    }
    await p.evaluate(()=>window.scrollTo(0,0));
    assert.equal(await p.locator('#board .task').count(),24);
    assert.equal(await p.locator('#board .task .edit').count(),readOnly?0:24);
   }
  }
  if(name==='learn'||name==='finance'){
   const [start,end,navTop,navBottom,scrolled]=await p.evaluate(async name=>{
    const tab=document.querySelector(name==='learn'?'#study nav':'#sidebar nav');
    const before=tab.getBoundingClientRect();
    const slot=document.querySelector('.ledger-slot');
    const top=slot.getBoundingClientRect().top;
    window.scrollTo(0,320);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const after=tab.getBoundingClientRect(),scroll=scrollY,y=slot.getBoundingClientRect().top;
    window.scrollTo(0,0);
    return [top,y,before.top,after.top,scroll];
   },name);
   assert.ok(scrolled>=300&&Math.abs(end-start)<1&&Math.abs(navTop-navBottom)<1&&navTop>0,name+' sticky '+[start,end,navTop,navBottom,scrolled]);
  }
 }
 await p.evaluate(()=>{
  document.getElementById('scroll-test').remove();
  const dialog=document.createElement('dialog');dialog.id='modal-test';document.body.append(dialog);dialog.showModal();
 });
 await p.waitForFunction(()=>window.layout==='hide',null,{timeout:2000});
 await p.evaluate(()=>{const d=document.getElementById('modal-test');d.close();d.remove()});
 await p.waitForFunction(()=>window.layout?.startsWith('393,'),null,{timeout:2000});
 console.log(name,'header, rotation, scroll and modal checks OK');
}
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 await require('./atlas.test.cjs')(browser,dir);
 await require('./credentials.test.cjs')(browser,dir);
 const ledger={schema:1,records:[],snapshots:[],meta:{},importReport:{months:[],issues:[]}};
 for(const name of ['life','weekly','learn','time','finance']){
 const p=await browser.newPage({viewport:{width:393,height:790},isMobile:true,serviceWorkers:'block'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const base='https://'+name+'.u-example.appassets.androidplatform.net';
 let work={schema:1,days:{}},writes=0,allowTime=true;
 await p.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url());
 if(u.origin===base){
 if(!/^\/[a-z]+\/[a-zA-Z0-9.-]+$/.test(u.pathname))return route.abort();
 const file=dir+'/assets'+u.pathname;
 if(file.endsWith('/index.html'))return route.fulfill({contentType:'text/html',
  body:fs.readFileSync(file,'utf8').replace('</head>',"<link rel='stylesheet' href='/mobile/header.css'><script defer src='/mobile/header.js'></script></head>")});
 if(u.pathname==='/time/app.mjs')return route.fulfill({contentType:'text/javascript',
  body:fs.readFileSync(file,'utf8')+'\n'+fs.readFileSync(dir+'/assets/mobile/punch.js','utf8')});
 if(!fs.existsSync(file)){if(!u.pathname.includes('favicon'))errors.push(u.pathname);return route.abort()}
 return route.fulfill({path:file,contentType:/\.m?js$/.test(file)?'text/javascript':undefined});
 }
 if(u.hostname==='api.github.com'){
 if(name==='time'){
  if(u.pathname.endsWith('/TimeLedger-Data'))return route.fulfill({json:{private:allowTime,default_branch:'main'}});
  if(!u.pathname.endsWith('/contents/workhours.json'))return route.abort();
  if(req.method()==='PUT'){
   writes++;work=JSON.parse(Buffer.from(req.postDataJSON().content,'base64').toString());
   return route.fulfill({json:{}});
  }
  return route.fulfill({json:{sha:'sample',content:Buffer.from(JSON.stringify(work)).toString('base64')}});
 }
 if(u.pathname.endsWith('/FinanceLedger-Data'))return route.fulfill({json:{private:true,full_name:'example/FinanceLedger-Data'}});
 if(u.pathname.endsWith('/config/backup.json'))return route.fulfill({json:{schema:1,nasPath:'X:\\test-123456\\ledger'}});
 if(decodeURIComponent(u.pathname).endsWith('账本.json'))return route.fulfill({json:{sha:'a'.repeat(40),encoding:'base64',content:Buffer.from(JSON.stringify(ledger)).toString('base64')}});
 }
 return route.fulfill({status:404,json:{}});
 });
 await p.goto(base+'/'+name+'/index.html');await p.waitForTimeout(500);
 await checkAppearance(p,name);
 console.log(name,await p.title(),errors);
 assert.deepEqual(errors,[]);
 if(name==='learn'){
  await checkLearnModes(p,base);
  assert.deepEqual(errors,[]);
 }else await checkHeader(p,name);
 if(name==='time'){
  const day='2024-12-31',next='2025-01-01';
  const punch=async(field,d,t,expected='synced')=>{
   const at=Date.parse(d+'T'+t+':59+08:00');
   assert.deepEqual(await p.evaluate(([f,a])=>[
    window.ledgerPunch(f,a),window.ledgerPunch(f,a),window.ledgerPunchResult
   ],[field,at]),[true,false,null]);
   await p.waitForFunction(()=>window.ledgerPunchResult!==null,null,{timeout:5000});
   assert.deepEqual(await p.evaluate(()=>[window.ledgerPunchResult,window.ledgerSaving()]),[expected,false]);
   return p.locator('#timeNotice').textContent();
  };
  work.days[day]={type:'work',start:'09:15',end:'',breakMinutes:15,note:'fixture',version:'a'};
  await p.evaluate(()=>localStorage.setItem('wl-token','fake'));
  await p.addInitScript(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true}));
  await p.reload();
  assert.match(await punch('start',day,'09:30'),/保留09:15/);assert.equal(writes,0);
  await p.evaluate(()=>{delete document.hidden});
  assert.match(await punch('start',day,'08:51'),/已同步/);
  await punch('end',day,'18:00');await punch('end',day,'17:30');
  assert.equal(writes,2);assert.equal(work.days[day].end,'18:00');
  await punch('end',next,'00:00');await punch('end',next,'04:59');
  await punch('end',day,'23:59');await punch('end',next,'01:00');
  assert.equal(writes,4);
  const r=work.days[day];
  assert.deepEqual([r.start,r.end,r.overnight,r.note,r.breakMinutes,r.type],['08:51','04:59',true,'fixture',15,'work']);
  await punch('end',next,'05:00');
  assert.equal(work.days[next].end,'05:00');assert.equal(work.days[next].overnight,false);
  await punch('start',next,'03:20');assert.equal(work.days[next].start,'03:20');
  await p.context().setOffline(true);
  assert.match(await punch('start','2025-02-01','08:56','local'),/联网后重试/);
  assert.equal(writes,6);await p.context().setOffline(false);
  await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));
  assert.equal(work.days['2025-02-01'].start,'08:56');
  allowTime=false;
  assert.match(await punch('end','2025-02-01','18:03','attention'),/检查同步设置/);
  allowTime=true;
  work.days['2025-02-01'].version='remote-change';
  await p.evaluate(()=>document.querySelector('#timeSyncNow').click());
  await p.waitForSelector('[data-conflict]',{state:'attached',timeout:5000});
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('wl-state')));
  const before=await saved();
  assert.equal(before.db.days['2025-02-01'].end,'18:03');
  assert.match(await punch('end','2025-02-01','19:00','failed'),/当天有冲突或草稿/);
  assert.deepEqual(await saved(),before);
  await p.reload();
  assert.match(await punch('end','2025-02-01','19:05','failed'),/当天有冲突或草稿/);
  assert.deepEqual(await saved(),before);
  assert.match(await punch('start','2025-02-02','08:00','attention'),/有冲突待处理/);
  assert.equal((await saved()).db.days['2025-02-02'].start,'08:00');
  await p.evaluate(()=>document.querySelector('#disconnect').click());
  assert.match(await punch('end','2025-02-02','18:00','attention'),/仅存本机/);
  assert.equal((await saved()).db.days['2025-02-02'].end,'18:00');
  assert.equal(writes,7);assert.deepEqual(errors,[]);
  console.log('Clock shortcuts: hidden pull, completion, duplicate rejection, merge, 05:00, year rollover, offline retry, private-only sync and conflict protection OK');
 }
 if(name==='finance'){
  assert.equal(await p.evaluate(()=>window.ledgerSaving()),false);
  assert.equal(await p.evaluate(()=>{
   document.querySelector('#token').value='fixture';
   document.querySelector('#settingsForm').requestSubmit();
   return window.ledgerSaving();
  }),true);
  await p.waitForFunction(()=>!window.ledgerSaving(),null,{timeout:5000});
  await p.waitForFunction(()=>document.querySelector('#nasPath').value.includes('••••'),null,{timeout:5000});
  assert.equal(await p.locator('#nasPath').inputValue(),'X:\\test-••••\\ledger');
  await p.evaluate(()=>document.querySelector('#disconnect').click());
  assert.equal(await p.locator('#nasPath').inputValue(),'');
  console.log('Private backup masking and disconnect OK');
 }
 await p.close();
 }
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
