import test from 'node:test';
import assert from 'node:assert/strict';
import {today} from './core.mjs';

const date=today();
const row=(version,start='09:00',end='')=>({type:'auto',start,end,overnight:false,breakMinutes:0,note:'',version,updatedAt:'2026-12-24T00:00:00Z'});
const database=r=>({schema:1,days:r?{[date]:r}:{}});
const storage=()=>{const entries=new Map();return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,String(v)),removeItem:k=>entries.delete(k)};};
let sequence=0;
const realTimeout=globalThis.setTimeout;
const realClearTimeout=globalThis.clearTimeout;
async function eventually(predicate){
 for(let i=0;i<120&&!predicate();i++)await new Promise(r=>realTimeout(r,2));
 assert.ok(predicate(),'expected sync state did not arrive');
}
async function setup({pause='',localRow,remoteRow,initialPending,online=true,hidden=false,token=true,status=200,networkError=false}={}){
 const elements=new Map(),events=new Map(),tick=new Map(),timeouts=new Map();
 let timeoutId=0;
 const el=id=>{
  if(!elements.has(id)){
   let value=id==='future'?'5':id==='arrival'?'08:30':'';
   elements.set(id,{get value(){return value;},set value(v){value=String(v??'');},textContent:'',innerHTML:'',dataset:{},checked:false,addEventListener(){},querySelector(){return this;},replaceChildren(){this.innerHTML='';}});
  }
  return elements.get(id);
 };
 const local=storage(),session=storage();
 if(token)local.setItem('wl-token','dummy-test-token');
 if(pause)local.setItem('wl-sync-pause',pause);
 if(localRow)local.setItem('wl-state',JSON.stringify({db:database(localRow),pending:initialPending?{[date]:initialPending}:{},base:{[date]:initialPending?.base??localRow.version}}));
 const state={remote:database(remoteRow),status,networkError,putError:0,hold:false,requests:[],get persisted(){return JSON.parse(local.getItem('wl-state'));}};
 const nav={onLine:online,locks:{async request(name,cb){return cb();}}};
 const doc={hidden,getElementById:el,addEventListener:(name,cb)=>events.set(name,cb)};
 Object.defineProperty(globalThis,'navigator',{value:nav,configurable:true});
 Object.assign(globalThis,{localStorage:local,sessionStorage:session,document:doc,window:{addEventListener:(name,cb)=>events.set(name,cb)},addEventListener:(name,cb)=>events.set(name,cb),setInterval:(cb,ms)=>tick.set(ms,cb),setTimeout:(cb,ms)=>{const id=++timeoutId;timeouts.set(id,{cb,ms});return id;},clearTimeout:id=>timeouts.delete(id),fetch:async(url,options)=>{
  const method=options.method||'GET';state.requests.push({url,method});
  if(state.hold)await new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
  if(state.networkError)throw new TypeError('Failed to fetch');
  if(method==='PUT'&&state.putError){const status=state.putError;state.putError=0;return {ok:false,status,headers:new Headers()};}
  if(state.status!==200)return {ok:false,status:state.status,headers:new Headers()};
  if(method==='PUT'){state.remote=JSON.parse(Buffer.from(JSON.parse(options.body).content,'base64').toString('utf8'));return {ok:true,json:async()=>({})};}
  return {ok:true,json:async()=>url.includes('/contents/')?{sha:'mock',content:Buffer.from(JSON.stringify(state.remote)).toString('base64')}:{private:true,default_branch:'main'}};
 }});
 await import('./app.mjs?test='+(++sequence));
 return {state,local,el,events,tick,timeouts,nav,doc,synced:()=>el('timeSyncState').textContent.startsWith('已同步'),statusText:()=>el('timeSyncState').textContent};
}
const onlyGets=s=>assert.ok(s.state.requests.every(r=>r.method==='GET'));
test('打开时自动拉取，刷新未编辑的登记表；迁移旧 error 暂停',async()=>{
 const s=await setup({pause:'error',remoteRow:row('remote')});
 await eventually(s.synced);assert.equal(s.local.getItem('wl-sync-pause'),null);assert.equal(s.el('start').value,'09:00');assert.equal(s.state.requests.length,2);onlyGets(s);
});
test('临时 HTTP 错误及网络异常不持久暂停，定时与恢复联网自动重试',async()=>{
 const s=await setup({status:503,remoteRow:row('remote')});
 await eventually(()=>s.statusText().includes('将自动重试'));assert.equal(s.local.getItem('wl-sync-pause'),null);
 s.state.status=200;s.state.networkError=true;s.tick.get(60000)();
 await eventually(()=>s.statusText().includes('将自动重试'));assert.equal(s.local.getItem('wl-sync-pause'),null);
 s.state.networkError=false;s.events.get('online')();await eventually(s.synced);assert.equal(s.el('start').value,'09:00');onlyGets(s);
});
test('可见性恢复及页面返回触发同步，未连接和离线不发请求',async()=>{
 const s=await setup({hidden:true,remoteRow:row('r1')});assert.equal(s.state.requests.length,0);
 s.doc.hidden=false;s.events.get('visibilitychange')();await eventually(s.synced);
 s.state.remote=database(row('r2','10:00'));s.events.get('pageshow')({persisted:true});await eventually(()=>s.el('start').value==='10:00');
 const offline=await setup({online:false});assert.equal(offline.state.requests.length,0);
 const missing=await setup({token:false});assert.equal(missing.state.requests.length,0);
});
test('401/403及损坏数据暂停；用户主动暂停不被升级或定时解除',async()=>{
 for(const status of [401,403,404]){
  const s=await setup({status});await eventually(()=>s.local.getItem('wl-sync-pause')==='blocked');
  s.tick.get(60000)();assert.equal(s.state.requests.length,1);onlyGets(s);
 }
 const invalid=await setup({hidden:true});invalid.state.remote={schema:99,days:{}};invalid.doc.hidden=false;invalid.events.get('visibilitychange')();await eventually(()=>invalid.local.getItem('wl-sync-pause')==='blocked');onlyGets(invalid);
 const s=await setup({pause:'user',remoteRow:row('r')});s.tick.get(60000)();assert.equal(s.state.requests.length,0);assert.equal(s.local.getItem('wl-sync-pause'),'user');
 s.el('timeSyncToggle').onclick();await eventually(s.synced);assert.equal(s.local.getItem('wl-sync-pause'),null);
});
test('未保存的输入保留且不更新旧版本，保存时生成草稿而非覆盖',async()=>{
 const original=row('v1','08:30'),updated=row('v2','09:00');
 const s=await setup({hidden:true,localRow:original,remoteRow:updated});s.el('end').value='19:30';s.doc.hidden=false;s.events.get('visibilitychange')();await eventually(s.synced);
 assert.equal(s.el('start').value,'08:30');assert.equal(s.el('end').value,'19:30');assert.equal(s.state.persisted.db.days[date].version,'v2');
 await s.el('record').onsubmit({preventDefault(){}});const drafts=Object.values(s.state.persisted.localDrafts);assert.equal(drafts.length,1);assert.equal(drafts[0].row.end,'19:30');assert.equal(s.state.persisted.db.days[date].version,'v2');onlyGets(s);
});
test('无本地编辑时不上传；同日双端修改依旧停在冲突待解决',async()=>{
 const s=await setup({localRow:row('local','09:00','19:00'),remoteRow:row('cloud','08:45','18:45'),initialPending:{base:'base'}});
 await eventually(()=>s.local.getItem('wl-sync-pause')==='conflict');assert.equal(s.state.persisted.db.days[date].version,'local');assert.equal(s.state.remote.days[date].version,'cloud');
 s.tick.get(60000)();assert.equal(s.state.requests.length,2);onlyGets(s);
});
test('本机保存仍自动提交，并安全重读处理临时上传失败',async()=>{
 const s=await setup({remoteRow:row('r')});await eventually(s.synced);
 s.state.putError=503;s.el('end').value='19:00';await s.el('record').onsubmit({preventDefault(){}});
 await eventually(()=>s.statusText().includes('将自动重试'));assert.ok(s.state.persisted.pending[date]);assert.equal(s.state.remote.days[date].end,'');
 s.tick.get(60000)();await eventually(s.synced);
 assert.equal(s.state.remote.days[date].end,'19:00');assert.equal(s.state.requests.filter(r=>r.method==='PUT').length,2);assert.deepEqual(s.state.persisted.pending,{});
});
test('30秒请求超时后仍会自动恢复；停止等待不会被定时解除',async()=>{
 const s=await setup({hidden:true,remoteRow:row('r')});
 s.state.hold=true;s.doc.hidden=false;s.events.get('visibilitychange')();
 const timer=[...s.timeouts.values()].find(t=>t.ms===30000);assert.ok(timer);timer.cb();
 await eventually(()=>s.statusText().includes('将自动重试'));assert.equal(s.local.getItem('wl-sync-pause'),null);
 s.state.hold=false;s.tick.get(60000)();await eventually(s.synced);
 s.state.hold=true;s.el('timeSyncNow').onclick();s.el('timeSyncStop').onclick();await eventually(()=>s.statusText().includes('自动同步已暂停'));
 const n=s.state.requests.length;s.tick.get(60000)();assert.equal(s.state.requests.length,n);assert.equal(s.local.getItem('wl-sync-pause'),'user');
});
test('其他标签页更新时只刷新干净的表单',async()=>{
 const s=await setup({hidden:true,localRow:row('r1','08:30')});
 let saved=s.state.persisted;saved.db.days[date]=row('r2','08:45');s.local.setItem('wl-state',JSON.stringify(saved));
 s.events.get('storage')({key:'wl-state',newValue:JSON.stringify(saved)});assert.equal(s.el('start').value,'08:45');
 s.el('end').value='20:00';saved.db.days[date]=row('r3','09:30');s.local.setItem('wl-state',JSON.stringify(saved));
 s.events.get('storage')({key:'wl-state',newValue:JSON.stringify(saved)});assert.equal(s.el('start').value,'08:45');assert.equal(s.el('end').value,'20:00');
});
test.after(()=>{globalThis.setTimeout=realTimeout;globalThis.clearTimeout=realClearTimeout;});
