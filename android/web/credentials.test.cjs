// Exercise each real bundled entry without network access, native keystore material or account data.
module.exports = async function checkCredentials(browser,dir){
 const assert=require('node:assert/strict'),fs=require('node:fs');
 const template=fs.readFileSync(dir+'/assets/mobile/credentials.js','utf8');
 for(const [name,key] of Object.entries({finance:'financeledger-token',life:'lifeledger-token',time:'wl-token',learn:'learnledger-token',weekly:'weeklyledger-token'})){
  const p=await browser.newPage({viewport:{width:393,height:790},isMobile:true,serviceWorkers:'block'});
  const base='https://'+name+'.example.appassets.androidplatform.net';
  const errors=[],direct=[];
  p.on('pageerror',e=>errors.push(e.message));
  let automatic=true,revision='fixture-id',fixture=false;
  await p.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==base){
    if(u.hostname==='api.github.com')direct.push(req.headers().authorization);
    return route.fulfill({status:403,json:{}});
   }
   const path=dir+'/assets'+u.pathname;
   if(!fs.existsSync(path))return route.abort();
   if(u.pathname.endsWith('/index.html')){
    const code=template.replace('@@SITE@@',JSON.stringify(name)).replace('@@REVISION@@',JSON.stringify(revision)).replace('@@AUTO@@',String(automatic));
    const page=fixture?'<!doctype html><html><head></head><body></body></html>':fs.readFileSync(path,'utf8');
    assert.equal(page.split('<head>').length,2);
    return route.fulfill({contentType:'text/html; charset=UTF-8',body:page.replace('<head>',()=>'<head><script>'+code+'</script>')});
   }
   return route.fulfill({path,contentType:/\.m?js$/.test(path)?'text/javascript':undefined});
  });
  const entry=base+'/'+name+'/index.html';
  async function connect(){
   await p.evaluate(id=>{
    const channel=new MessageChannel();
    window.requests=[];
    channel.port1.onmessage=({data})=>{
     const call=JSON.parse(data);
     requests.push(call);
     if(!call.cancel && !call.url.endsWith('/wait')){
      const ok=call.url.endsWith('/test');
      channel.port1.postMessage(JSON.stringify({id:call.id,status:ok?200:503,text:ok?'{"ok":true}':'{}',remaining:'0'}));
     }
    };
    window.dispatchEvent(new MessageEvent('message',{data:'ledger-github:'+id,ports:[channel.port2]}));
   },revision);
  }
  await p.goto(entry);await connect();
  await p.evaluate(key=>{
   if(localStorage.getItem(key)!=='ledger-app-fixture-id')throw Error('missing handle');
   localStorage.setItem('test-data','keep');
  },key);
  if(name==='time')await p.evaluate(()=>document.querySelector('#settings').requestSubmit());
  await p.waitForFunction(()=>requests.length,null,{timeout:5000}).catch(()=>{throw Error(name+' did not request GitHub: '+JSON.stringify({errors,direct}))});
  assert.equal(direct.length,0);
  assert.ok(await p.evaluate(()=>requests.every(r=>!r.cancel && r.url.startsWith('https://api.github.com/repos/example/') && !JSON.stringify(r).includes('ledger-app-'))));
  assert.deepEqual(errors,[]);
  fixture=true;
  await p.reload();await connect();
  const result=await p.evaluate(async key=>{
   const token=localStorage.getItem(key);
   const options={headers:{Authorization:'Bearer '+token}};
   const response=await fetch('https://api.github.com/test',{...options,method:'PUT',body:'{"changed":1}'});
   const ctrl=new AbortController();
   const wait=fetch('https://api.github.com/wait',{...options,signal:ctrl.signal}).catch(e=>e.name);
   ctrl.abort();
   localStorage.setItem(key,token);
   sessionStorage.removeItem(key);
   await Promise.resolve();
   return [response.status,response.headers.get('x-ratelimit-remaining'),await response.json(),await wait,
    localStorage.getItem(key),localStorage[key]||null,requests[0].body];
  },key);
  assert.deepEqual(result,[200,'0',{ok:true},'AbortError','ledger-app-fixture-id',null,'{"changed":1}']);
  await p.evaluate(k=>localStorage.removeItem(k),key);
  await p.reload();
  const value=()=>p.evaluate(k=>[localStorage.getItem(k),localStorage[k]||null,localStorage.getItem('test-data')],key);
  assert.deepEqual(await value(),[null,null,'keep']);
  await p.evaluate(k=>localStorage.setItem(k,'legacy'),key);
  revision='new-revision';
  await p.reload();
  assert.deepEqual(await value(),['legacy','legacy','keep']);
  automatic=false;
  await p.reload();
  assert.deepEqual(await value(),['ledger-app-new-revision','legacy','keep']);
  await p.evaluate(k=>{localStorage.removeItem(k);sessionStorage.removeItem(k);},key);
  await p.reload();
  assert.deepEqual(await value(),[null,'legacy','keep']);
  automatic=true;revision='restore';
  await p.reload();
  assert.deepEqual(await value(),['legacy','legacy','keep']);
  if(name==='learn'){
   automatic=false;
   await p.goto(entry+'?readonly=1');
   assert.deepEqual(await value(),['legacy','legacy','keep']);
  }
  await p.close();
  console.log(name,'native channel, legacy precedence, switch, abort and disconnect OK');
 }
};
