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
const {chromium}=require("playwright"), fs=require("fs"),assert=require("node:assert/strict");
async function checkHeader(p,name) {
 await p.evaluate(()=>{
  const channel=new MessageChannel();
  channel.port1.onmessage=e=>window.layout=e.data;
  window.postMessage('ledger-header',location.origin,[channel.port2]);
  const spacer=document.createElement('div');
  spacer.id='scroll-test';spacer.style.height='2000px';
  (document.querySelector('#study')||document.querySelector('main')).append(spacer);
 });
 for(const width of [320,360,384,760,761,852,1280,393]){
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
     size:[r.width,r.height],overlaps,clipped:siblings.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className)};
  });
  const [,x,y]=metrics.msg.split(',').map(Number);
  assert.deepEqual(metrics.clipped,[],name+' '+width+' header overflow');
  assert.equal(metrics.count,1);
  assert.deepEqual(metrics.size,[44,44]);
  assert.ok(!metrics.overlaps&&Math.abs(x-metrics.x)<=1&&Math.abs(y-metrics.y)<=1&&x+44<=width&&y<=120);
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
 console.log(name,await p.title(),errors);
 assert.deepEqual(errors,[]);
 await checkHeader(p,name);
 if(name==='time'){
  const day='2024-12-31',next='2025-01-01';
  const punch=async(field,d,t)=>{
   const at=Date.parse(d+'T'+t+':59+08:00');
   assert.equal(await p.evaluate(([f,a])=>window.ledgerPunch(f,a),[field,at]),true);
   await p.waitForFunction(()=>!window.ledgerSaving(),null,{timeout:5000});
   return p.locator('#timeNotice').textContent();
  };
  work.days[day]={type:'work',start:'09:15',end:'',breakMinutes:15,note:'fixture',version:'a'};
  await p.evaluate(()=>localStorage.setItem('wl-token','fake'));
  await p.reload();
  assert.match(await punch('start',day,'09:30'),/保留09:15/);assert.equal(writes,0);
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
  assert.match(await punch('start','2025-02-01','08:56'),/联网后重试/);
  assert.equal(writes,6);await p.context().setOffline(false);
  await p.waitForFunction(()=>document.querySelector('#timeSyncState').textContent.startsWith('已同步'));
  assert.equal(work.days['2025-02-01'].start,'08:56');
  allowTime=false;
  assert.match(await punch('end','2025-02-01','18:03'),/检查同步设置/);
  assert.equal(writes,7);assert.deepEqual(errors,[]);
  console.log('Clock shortcuts: earliest start, latest end, 05:00, year rollover, offline retry and private-only sync OK');
 }
 if(name==='finance'){
  await p.evaluate(()=>{document.querySelector('#token').value='fixture';document.querySelector('#settingsForm').requestSubmit()});
  await p.waitForTimeout(800);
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
