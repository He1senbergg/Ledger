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
async function setup({pause='',localRow,remoteRow,initialPending,online=true,hidden=false,token=true,status=200,networkError=false,repo,meta}={}){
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
 if(repo)local.setItem('wl-repo',repo);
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
  return {ok:true,json:async()=>url.includes('/contents/')?{sha:'mock',content:Buffer.from(JSON.stringify(state.remote)).toString('base64')}:(meta||{private:true,default_branch:'main'})};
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
test('登记处显示本机保存、待同步和已确认的状态',async()=>{
 const s=await setup({online:false});
 assert.equal(s.el('recordSaveState').textContent,'该日期尚未登记');
 s.el('start').value='09:00';s.el('end').value='19:00';
 await s.el('record').onsubmit({preventDefault(){}});
 assert.equal(s.el('recordSaveState').textContent,'已保存本机 · 联网后同步');
 s.nav.onLine=true;s.events.get('online')();await eventually(s.synced);
 assert.equal(s.el('recordSaveState').textContent,'本机已保存 · 上次云端已确认');
 assert.equal(s.el('recordSaveState').dataset.tone,'synced');
 const offline=await setup({token:false});
 offline.el('start').value='09:00';offline.el('end').value='19:00';
 await offline.el('record').onsubmit({preventDefault(){}});
 assert.equal(offline.el('recordSaveState').textContent,'已保存本机 · 未连接云端');
});
test('冲突完整展示到离岗、类型、跨日、休息、备注，并区分删除',async()=>{
 const localRow={...row('local','20:00','06:00'),type:'work',overnight:true,breakMinutes:45,note:'本机 <标签>'};
 const remoteRow={...row('cloud','09:00','12:00'),type:'work',leave:'half-am',note:'云端'};
 const s=await setup({localRow,remoteRow,initialPending:{base:'base'}});
 await eventually(()=>s.local.getItem('wl-sync-pause')==='conflict');
 const view=s.el('conflicts').innerHTML;
 for(const content of ['记录状态','出勤类型 / 请假','上午半天','到岗','离岗','次日离岗','扣除休息','45 分钟','备注','本机 &lt;标签&gt;','云端','conflict-changed','不同'])assert.ok(view.includes(content),content);
 assert.ok(s.el('recordSaveState').textContent.includes('冲突待处理'));
 const deleted=await setup({localRow,initialPending:{base:'base'}});
 await eventually(()=>deleted.local.getItem('wl-sync-pause')==='conflict');
 assert.match(deleted.el('conflicts').innerHTML,/没有记录/);
});
test('历史漏登、今天待登记与未来日期分开；旧月筛选不改变本月预测',async()=>{
 const s=await setup({token:false});
 const month=date.slice(0,7),evidence=s.el('forecastEvidence').textContent,forecast=s.el('forecast').textContent;
 const pastMonth=new Date(Date.UTC(+month.slice(0,4),+month.slice(5)-3,1)).toISOString().slice(0,7);
 s.el('month').value=pastMonth;s.el('month').onchange();
 assert.ok(s.el('rows').innerHTML.includes('missing-day'));
 assert.match(s.el('missingDays').textContent,/历史应出勤日漏登/);
 assert.equal(s.el('forecastEvidence').textContent,evidence);
 assert.equal(s.el('forecast').textContent,forecast);
 assert.ok(evidence.includes(Number(month.slice(5))+' 月结余'));
 const futureMonth=new Date(Date.UTC(+month.slice(0,4),+month.slice(5)+1,1)).toISOString().slice(0,7);
 s.el('month').value=futureMonth;s.el('month').onchange();
 assert.equal(s.el('missingDays').hidden,true);
 assert.match(s.el('rows').innerHTML,/未到日期/);
 assert.doesNotMatch(s.el('rows').innerHTML,/missing-day/);
});
test('未保存仓库草稿不会改变同步读写，旧仓库迁移保留',async()=>{
 const s=await setup({hidden:true,repo:'He1senbergg/WorkLedger-Data',localRow:row('r'),remoteRow:row('r')});
 s.el('repo').value='Fixture/Wrong-Private';s.doc.hidden=false;s.events.get('visibilitychange')();await eventually(s.synced);
 assert.equal(s.local.getItem('wl-repo'),'He1senbergg/TimeLedger-Data');assert.equal(s.state.persisted.db.days[date].version,'r');
 s.el('end').value='19:00';await s.el('record').onsubmit({preventDefault(){}});await eventually(s.synced);
 assert.equal(s.state.remote.days[date].end,'19:00');assert.ok(s.state.requests.every(r=>r.url.includes('/repos/He1senbergg/TimeLedger-Data')));
});
test('云端实际仓库身份不一致时不读取数据，不上传，不覆盖本机',async()=>{
 const s=await setup({localRow:row('local'),remoteRow:row('cloud'),meta:{private:true,default_branch:'main',full_name:'Fixture/Wrong-Private',id:7}});
 await eventually(()=>s.local.getItem('wl-sync-pause')==='blocked');assert.equal(s.state.persisted.db.days[date].version,'local');assert.equal(s.state.requests.length,1);onlyGets(s);
});
test.after(()=>{globalThis.setTimeout=realTimeout;globalThis.clearTimeout=realClearTimeout;});
