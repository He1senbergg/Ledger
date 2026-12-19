import {blank,today,dates,duration,isWork,stats,plan,validate,baseline,validDate,isPendingToday,checkoutToday} from './core.mjs?v=20261204-2';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function hours(minutes) {
  const rounded = Math.round(Math.abs(minutes));
  const sign = minutes < 0 && rounded ? '−' : '';
  const wholeHours = Math.floor(rounded / 60);
  const remainingMinutes = rounded % 60;
  if (!wholeHours) return sign + remainingMinutes + ' min';
  if (!remainingMinutes) return sign + wholeHours + ' h';
  return sign + wholeHours + ' h ' + String(remainingMinutes).padStart(2, '0') + ' min';
}
let state;try{state=JSON.parse(localStorage.getItem('wl-state'))||{db:blank(),pending:{},base:{}};validate(state.db);}catch{throw Error('本地数据异常，请先保留浏览器数据并联系维护者。');}
let conflictRemote={}; let token=sessionStorage.getItem('wl-token')||localStorage.getItem('wl-token')||'',busy=false;
const previousRepo = localStorage.getItem('wl-repo');
if (previousRepo?.toLowerCase() === 'he1senbergg/workledger-data') {
  localStorage.setItem('wl-repo', 'He1senbergg/TimeLedger-Data');
}
const persist=()=>localStorage.setItem('wl-state',JSON.stringify(state));
const message=s=>$('status').textContent=s;
$('month').value=today().slice(0,7);$('date').value=today();$('repo').value=localStorage.getItem('wl-repo')||'He1senbergg/TimeLedger-Data';$('token').value=token;$('remember').checked=!!localStorage.getItem('wl-token');
function showTodayCheckout(){
  const date = $('date').value;
  const output = $('todayCheckout');
  output.textContent = '';
  if (date !== today() || !$('start').value) return;
  const type = $('type').value;
  const saved = state.db.days[date];
  try {
    const result = checkoutToday(state.db, date, {
      type, leave: saved?.type === type ? saved?.leave : undefined,
      start: $('start').value, breakMinutes: $('breakMinutes').value,
    });
    if (result) output.textContent = '预计可下班 ' + (result.overnight ? '次日 ' : '') + result.time;
  } catch (error) {
    output.textContent = error.message;
  }
}
for (const id of ['start', 'type', 'breakMinutes']) $(id).addEventListener('input', showTodayCheckout);
function forecast(){try{const s=stats(state.db,$('month').value),p=plan(s.balance,+$('future').value,$('arrival').value);$('forecast').textContent=`每天需 ${hours(p.required)}，${p.next?'第 '+(p.next+1)+' 天 ':''}${p.end} 可下班。`;}catch(e){$('forecast').textContent=e.message;}}
function render(){const month=$('month').value,s=stats(state.db,month);$('metrics').innerHTML=[['累计工时',hours(s.total),`截至 ${today()}`],['应出勤日日均',hours(s.average),`${s.count} 天 · ${s.missing} 天记录不完整`],['较 10h 基准',`${s.balance>=0?'+':'−'}${hours(Math.abs(s.balance))}`,s.balance>=0?'可用于以后早下班':'仍需补足的工时'],['全月目标',hours(s.monthTarget),`未来 ${s.remaining} 个应出勤日`]].map(([a,b,c])=>`<div class="metric"><small>${a}</small><strong>${b}</strong><span>${c}</span></div>`).join('');$('rows').innerHTML=dates(month).map(d=>{const r=state.db.days[d],w=isWork(d,r),n=duration(r);return `<tr data-date="${d}"><td>${d.slice(5)}${d===today()?' · 今天':''}</td><td>${['周日','周一','周二','周三','周四','周五','周六'][new Date(d+'T00:00:00Z').getUTCDay()]}</td><td>${({'excluded':'不计入','full':'全天请假','half-am':'上午半天','half-pm':'下午半天'})[r?.leave]||(w?'应出勤':'休息')}</td><td>${esc(r?.start)||'—'}</td><td>${esc(r?.end)||'—'}${r?.overnight?' 次日':''}</td><td>${r?.start&&r?.end?hours(n):'待登记'}</td><td>${d>today()||isPendingToday(d,r)?'—':hours(n-baseline(d,r))}</td><td>${esc(r?.note)}</td></tr>`;}).join('');forecast();showTodayCheckout();$('syncTime').textContent=`${Object.keys(state.pending).length} 天待同步。${state.lastSync?'上次同步：'+new Date(state.lastSync).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'尚未同步云端'}`;}
function load(){const r=state.db.days[$('date').value]||{type:'auto',start:'',end:'',overnight:false,breakMinutes:0,note:''};for(const k of ['type','start','end','breakMinutes','note'])$(k).value=r[k];$('overnight').checked=r.overnight;showTodayCheckout();}
function save(){const d=$('date').value,r={leave:state.db.days[d]?.type===$('type').value?state.db.days[d]?.leave:undefined,type:$('type').value,start:$('start').value,end:$('end').value,overnight:$('overnight').checked,breakMinutes:+$('breakMinutes').value,note:$('note').value,version:crypto.randomUUID(),updatedAt:new Date().toISOString()};validate({schema:1,days:{[d]:r}});if(!Object.hasOwn(state.pending,d))state.pending[d]={base:state.base[d]||null};state.db.days[d]=r;persist();render();message('已保存在此设备，等待同步');paintSync();void sync();}
const pauseKey='wl-sync-pause';
let pause=localStorage.getItem(pauseKey)||'', active=null, queued=false, unresolved=new Set();
let phase='等待同步', hasError=false, lastDuration=null;
function setPaused(value){pause=value;if(value)localStorage.setItem(pauseKey,value);else localStorage.removeItem(pauseKey);}
function paintSync(){
 const count=Object.keys(state.pending).length;
 const status=!token?'未连接，仅保存在本机':!navigator.onLine?'离线，修改保留在本机':active?phase:
  unresolved.size||pause==='conflict'?'有同日冲突待处理':pause==='user'?'自动同步已暂停':hasError||pause==='error'?'同步未完成，自动同步已暂停':count?'已存本机，等待同步':phase;
 const seconds=active?Math.floor((Date.now()-active.started)/1000):lastDuration;
 const text=status+' · '+count+' 天待同步'+(seconds===null?'':active?' · 已等待 '+seconds+' 秒':' · 上次耗时 '+seconds+' 秒');
 if($('timeSyncState').textContent!==text)$('timeSyncState').textContent=text;
 $('timeSyncNow').disabled=!token||busy||!navigator.onLine||unresolved.size>0;
 $('timeSyncToggle').disabled=!token||unresolved.size>0;
 $('timeSyncToggle').textContent=pause?'恢复自动同步':'暂停自动同步';
 $('timeSyncStop').hidden=!active;
}
function wake(){if(!document.hidden)void sync();else paintSync();}
function stopWaiting({disconnect=false}={}){
 const run=active;active=null;queued=false;run?.ctrl.abort();
 if(!disconnect){setPaused('user');message('已停止等待，本机记录仍保留。已经提交的改动无法撤回，下次同步会重新核对。');}
 paintSync();
}
async function api(run,path,options={}){
 const res=await fetch('https://api.github.com/'+path,{...options,signal:run.ctrl.signal,cache:'no-store',redirect:'error',
  headers:{Authorization:'Bearer '+run.token,Accept:'application/vnd.github+json','Content-Type':'application/json',...options.headers}});
 if(!res.ok){const error=Error(`GitHub ${res.status}：${res.status===409?'云端版本已更新':res.status===401||res.status===403?'请检查令牌权限':res.status===404?'仓库或工时文件不存在':'同步失败'}`);error.status=res.status;throw error;}
 return res.json();
}
function printConflicts(remote,dates){
 conflictRemote=structuredClone(remote.days);unresolved=new Set(dates);setPaused('conflict');
 $('conflicts').innerHTML=dates.map(d=>`<article><h2>${d} 双端修改冲突</h2><p>本机 ${esc(state.db.days[d]?.start)}–${esc(state.db.days[d]?.end)} / 云端 ${esc(remote.days[d]?.start)}–${esc(remote.days[d]?.end)}。请选择要保留的记录。</p><button data-conflict="${d}" data-choice="local">保留本机这一天</button> <button data-conflict="${d}" data-choice="remote">采用云端这一天</button></article>`).join('');
 message('同一天在两端都改过。本机记录仍保留，尚未覆盖云端。');
}
async function sync({manual=false}={}){
 if(!token||!navigator.onLine||unresolved.size||(!manual&&pause)){paintSync();return;}
 if(busy){queued=true;return;}
 if(manual&&pause!=='user')setPaused('');
 const run={token,ctrl:new AbortController(),started:Date.now()};
 const timer=setTimeout(()=>run.ctrl.abort('timeout'),30000);active=run;busy=true;hasError=false;
 const connectButton=$('settings').querySelector('button');connectButton.disabled=true;
 const step=(label)=>{phase=label;paintSync();};
 const guard=()=>{if(active!==run||run.ctrl.signal.aborted)throw Error('已停止等待');};
 try{
  const repo=$('repo').value.trim();if(!/^[\w.-]+\/[\w.-]+$/.test(repo))throw Error('仓库格式应为 owner/repo');
  step('正在检查私有仓库');
  const meta=await api(run,'repos/'+repo);guard();
  if(!meta.private)throw Error('数据仓必须为私有，已停止同步');
  const path='repos/'+repo+'/contents/workhours.json';
  for(let attempt=0;attempt<3;attempt++){
   step('正在读取云端');
   const file=await api(run,path+'?ref='+encodeURIComponent(meta.default_branch));guard();
   const remote=validate(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0)))));
   const pending=structuredClone(state.pending),snapshot=structuredClone(state.db),conflicts=[];
   let changed=false;
   for(const [d,p] of Object.entries(pending)){
    const rv=remote.days[d]?.version||null;
    if(rv===snapshot.days[d].version)continue;
    if(rv!==p.base){conflicts.push(d);continue;}
    remote.days[d]=snapshot.days[d];changed=true;
   }
   if(conflicts.length){printConflicts(remote,conflicts);return;}
   if(changed){
    step('正在提交本机修改');
    const bytes=new TextEncoder().encode(JSON.stringify(remote,null,2));let binary='';for(const n of bytes)binary+=String.fromCharCode(n);
    try{await api(run,path,{method:'PUT',body:JSON.stringify({message:'工时：同步登记',branch:meta.default_branch,sha:file.sha,content:btoa(binary)})});}
    catch(e){if(e.status===409&&attempt<2){guard();continue;}throw e;}
   }
   guard();step('正在确认结果');
   for(const[d,r]of Object.entries(remote.days)){
    state.base[d]=r.version;
    if(!state.pending[d]||state.db.days[d]?.version===snapshot.days[d]?.version){state.db.days[d]=r;delete state.pending[d];}
    else if(Object.hasOwn(pending,d))state.pending[d].base=r.version;
   }
   // A remote deletion, if not locally edited, must not be restored by a later save.
   for(const d of Object.keys(state.db.days))if(!Object.hasOwn(remote.days,d)&&!state.pending[d]){delete state.db.days[d];delete state.base[d];}
   state.lastSync=new Date().toISOString();persist();render();
   phase='已同步';message('已同步到私有仓。');return;
  }
 }catch(e){
  if(active===run){if(pause!=='user')setPaused('error');hasError=true;message((run.ctrl.signal.reason==='timeout'?'同步超时，可手动重试':e.message)+'；本机记录仍保留。');}
 }finally{
  clearTimeout(timer);lastDuration=Math.floor((Date.now()-run.started)/1000);
  if(active===run)active=null;
  busy=false;connectButton.disabled=false;paintSync();
  if(queued){queued=false;if(!pause&&token)void sync();}
 }
}
$('record').onsubmit=e=>{e.preventDefault();try{save();}catch(e){message(e.message);}};
$('settings').onsubmit=e=>{e.preventDefault();const repo=$('repo').value.trim(),old=localStorage.getItem('wl-repo')||'He1senbergg/TimeLedger-Data';if(repo!==old){message('当前设备的数据已绑定 '+old+'，请使用另一浏览器配置其他仓库，避免交叉合并');return;}token=$('token').value.trim();if(!token){message('请填写 GitHub 令牌');return;}localStorage.setItem('wl-repo',repo);localStorage.removeItem('wl-token');sessionStorage.removeItem('wl-token');($('remember').checked?localStorage:sessionStorage).setItem('wl-token',token);void sync({manual:true});};
$('disconnect').onclick=()=>{token='';stopWaiting({disconnect:true});unresolved.clear();$('conflicts').replaceChildren();setPaused('');phase='等待同步';localStorage.removeItem('wl-token');sessionStorage.removeItem('wl-token');$('token').value='';message('已断开连接，本地数据仍保留');paintSync();};
$('conflicts').onclick=e=>{const b=e.target.closest('button[data-conflict]');if(!b)return;const d=b.dataset.conflict;if(!unresolved.has(d))return;const r=conflictRemote[d];state.conflictBackups??=[];state.conflictBackups.push({date:d,local:structuredClone(state.db.days[d]),remote:r,at:new Date().toISOString()});if(b.dataset.choice==='local')state.pending[d]={base:r?.version||null};else{if(r)state.db.days[d]=r;else delete state.db.days[d];delete state.pending[d];}state.base[d]=r?.version||null;persist();render();load();unresolved.delete(d);b.closest('article').remove();if(unresolved.size){message('还有 '+unresolved.size+' 天需要选择。');paintSync();return;}void sync({manual:true});};
$('export').onclick=()=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(state.db,null,2)],{type:'application/json'}));a.href=url;a.download='workhours-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
for(const id of ['clockIn','clockOut'])$(id).onclick=()=>{if($('date').value!==today()){message('快捷打卡仅用于今天，请先将日期改为今天');return;}$(id==='clockIn'?'start':'end').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());try{save();}catch(e){message(e.message);}};
$('rows').onclick=e=>{const tr=e.target.closest('tr[data-date]');if(tr){$('date').value=tr.dataset.date;load();$('record').scrollIntoView({behavior:'smooth',block:'center'});}};
$('date').onchange=load;$('month').onchange=render;$('future').oninput=forecast;$('arrival').oninput=forecast;
$('batchOpen').onclick=()=>{
  $('batchDays').innerHTML=dates($('month').value).map(d=>`<label class="check"><input type="checkbox" value="${d}">${d.slice(8)} 日</label>`).join('');
  $('batchStart').value=$('batchEnd').value=$('batchStatus').textContent='';
  $('batchDialog').showModal();
};
$('batchCancel').onclick=()=>$('batchDialog').close();
$('batchForm').onsubmit=e=>{
  e.preventDefault();
  try {
    const first=$('batchStart').value,last=$('batchEnd').value;
    const selected=new Set([...$('batchDays').querySelectorAll(':checked')].map(x=>x.value));
    if(first||last){
      if(!validDate(first)||!validDate(last)||first>last)throw Error('请填写有效的起止日期');
      for(let time=Date.parse(first);time<=Date.parse(last);time+=86400000){
        if(selected.size>=366)throw Error('每次最多修改 366 天');
        selected.add(new Date(time).toISOString().slice(0,10));
      }
    }
    if(!selected.size)throw Error('请选择要修改的日期');
    const mode=$('batchMode').value,updatedAt=new Date().toISOString();
    const changes={};
    for(const d of selected){
      const previous=state.db.days[d];
      const timing={'half-am':['09:00','12:00'],'half-pm':['13:30','17:30']}[mode];
      const [start,end]=timing||['',''];
      changes[d]={note:previous?.note||'',type:timing?'work':mode==='auto'?'auto':'off',start,end,
        overnight:false,breakMinutes:0,leave:mode==='auto'?undefined:mode,version:crypto.randomUUID(),updatedAt};
      if(mode==='auto'&&previous&&!previous.leave){
        Object.assign(changes[d],{start:previous.start,end:previous.end,overnight:previous.overnight,breakMinutes:previous.breakMinutes});
      }
    }
    validate({schema:1,days:changes});
    for(const [d,r] of Object.entries(changes)){
      state.pending[d]??={base:state.base[d]||null};
      state.db.days[d]=r;
    }
    persist();load();render();$('batchDialog').close();message(`已保存 ${selected.size} 天的修改`);sync();
  }catch(err){$('batchStatus').textContent=err.message;}
};
$('timeSyncNow').onclick=()=>void sync({manual:true});
$('timeSyncToggle').onclick=()=>{if(pause){setPaused('');void sync({manual:true});}else{setPaused('user');paintSync();}};
$('timeSyncStop').onclick=()=>stopWaiting();
window.addEventListener('online',wake);window.addEventListener('offline',paintSync);
document.addEventListener('visibilitychange',wake);
setInterval(wake,60000);setInterval(()=>{if(active)paintSync();},1000);
load();render();paintSync();message('记录保存在此设备；连接 GitHub 后可跨设备同步');wake();
