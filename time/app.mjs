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
const stateKey='wl-state';
function readState(){
 const fresh=JSON.parse(localStorage.getItem(stateKey))||{db:blank(),pending:{},base:{}};
 validate(fresh.db);return fresh;
}
let state;try{state=readState();}catch{throw Error('本地数据异常，请先保留浏览器数据并联系维护者。');}
async function local(fn,write=false){
 if(!navigator.locks)throw Error('当前浏览器不支持安全的多标签页保存，请使用新版浏览器。');
 return navigator.locks.request('timeledger-state-v1',()=>{
  const fresh=readState(),result=fn(fresh);
  if(write)localStorage.setItem(stateKey,JSON.stringify(fresh));
  state=fresh;return result;
 });
}
const version=(db,d)=>db.days[d]?.version||null;
let formDate='',formVersion=null,formSnapshot='',batchBase=null;
const editKey='wl-form-drafts-v1',editDateKey='wl-form-date-v1';
let edits={};try{edits=JSON.parse(sessionStorage.getItem(editKey))||{};}catch{}
const formControls=['type','start','end','breakMinutes','note'];
const leaveModes={'excluded':'off','full':'off','half-am':'work','half-pm':'work'};
function attendance(){const choice=$('type').value;return {type:leaveModes[choice]||choice,leave:leaveModes[choice]?choice:undefined};}
function showAttendance(){
 const info={'excluded':'不计入统计：基准、当日工时均为 0，即使录入时间。','full':'全天请假：基准 0 小时；如有实际在岗时间，仍计入工时。','half-am':'上午半天：基准 5 小时，实际工时按到岗与离岗计算。','half-pm':'下午半天：基准 5 小时，实际工时按到岗与离岗计算。','off':'普通休息：基准 0 小时，实际加班计入总工时。'}[$('type').value]||'';
 $('attendanceHelp').textContent=info;$('attendanceHelp').hidden=!info;
}
function persistEdits(){sessionStorage.setItem(editKey,JSON.stringify(edits));}
function rememberForm(){
 if(!formDate)return;
 const fields=formFields();
 if(fields===formSnapshot)delete edits[formDate];else edits[formDate]={fields,snapshot:formSnapshot,version:formVersion};
 persistEdits();
}
function setFields(fields){const values=JSON.parse(fields);formControls.forEach((k,i)=>$(k).value=values[i]);$('overnight').checked=values[formControls.length];}

const localReviewVersions=new Map();
let conflictRemote={},conflictVersions={};
const storedToken=()=>sessionStorage.getItem('wl-token')||localStorage.getItem('wl-token')||'';
let token=storedToken(),busy=false;
const previousRepo = localStorage.getItem('wl-repo');
if (previousRepo?.toLowerCase() === 'he1senbergg/workledger-data') {
  localStorage.setItem('wl-repo', 'He1senbergg/TimeLedger-Data');
}
const defaultRepo='He1senbergg/TimeLedger-Data',bindingKey='wl-bound-repo-v1',repoIdKey='wl-bound-repo-id-v1';
const savedRepo=()=>localStorage.getItem('wl-repo')||defaultRepo;
const sameRepo=(a,b)=>a.toLowerCase()===b.toLowerCase();
const normalizeRepo=name=>sameRepo(name,'He1senbergg/WorkLedger-Data')?defaultRepo:name;
const boundRepo=normalizeRepo(localStorage.getItem(bindingKey)||savedRepo());
localStorage.setItem(bindingKey,boundRepo);
const bindingMatches=()=>sameRepo(savedRepo(),boundRepo)&&sameRepo(localStorage.getItem(bindingKey)||'',boundRepo);
function resetSettings(){ $('repo').value=boundRepo;$('token').value=token;$('remember').checked=!!localStorage.getItem('wl-token'); }
let noticeTimer;
const message=s=>{
 $('status').textContent=s;
 $('syncMessage').textContent=s;
 // Preserve important registration feedback even when the details dialog is closed.
 if(!$('dataDialog').open&&!$('syncDialog').open&&/本机未保存|已保存在此设备|快捷打卡仅|草稿|同步超时|同步失败|冲突待处理|本机记录仍保留/.test(s)){
  const notice=$('timeNotice');notice.textContent=s;notice.hidden=false;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.hidden=true,5000);
 }
};
$('month').value=today().slice(0,7);const rememberedDate=sessionStorage.getItem(editDateKey)||'';$('date').value=validDate(rememberedDate)&&edits[rememberedDate]?rememberedDate:today();resetSettings();
$('syncOpen').addEventListener('click',resetSettings);$('syncDialog').addEventListener('close',resetSettings);
function showTodayCheckout(){
  const date = $('date').value;
  const output = $('todayCheckout');
  output.textContent = '';
  if (date !== today() || !$('start').value) return;
  const selected = attendance();
  try {
    const result = checkoutToday(state.db, date, {
      ...selected,
      start: $('start').value, breakMinutes: $('breakMinutes').value,
    });
    if (result) output.textContent = '预计可下班 ' + (result.overnight ? '次日 ' : '') + result.time;
  } catch (error) {
    output.textContent = error.message;
  }
}
for (const id of ['start', 'type', 'breakMinutes']) $(id).addEventListener('input', showTodayCheckout);
for(const id of [...formControls,'overnight'])$(id).addEventListener('input',()=>{rememberForm();showAttendance();paintRecordStatus();});
function historicalMissing(month,cutoff=today()){
 return dates(month).filter(d=>d<cutoff&&isWork(d,state.db.days[d])&&!(state.db.days[d]?.start&&state.db.days[d]?.end));
}
function forecast(){
 const cutoff=today(),month=cutoff.slice(0,7),missing=historicalMissing(month,cutoff);
 const evidence=$('forecastEvidence');
 evidence.textContent='按 '+month.slice(0,4)+' 年 '+Number(month.slice(5))+' 月结余计算（北京时间）。'+(missing.length?'历史 '+missing.length+' 个应出勤日记录不完整，暂按 0 工时计；预测可能偏高，请先补登。':'没有发现本月历史应出勤日漏登。');
 evidence.dataset.incomplete=String(missing.length>0);
 try{
  const s=stats(state.db,month,cutoff),p=plan(s.balance,+$('future').value,$('arrival').value);
  $('forecast').textContent=`每天需 ${hours(p.required)}，${p.next?'第 '+(p.next+1)+' 天 ':''}${p.end} 可下班。`;
 }catch(e){$('forecast').textContent=e.message;}
}
function render(){
 const month=$('month').value,cutoff=today(),s=stats(state.db,month,cutoff),missing=historicalMissing(month,cutoff),missingSet=new Set(missing);
 $('metrics').innerHTML=[['累计工时',hours(s.total),`截至 ${cutoff}`],['应出勤日日均',hours(s.average),`${s.count} 天 · ${s.missing} 天记录不完整`],['较 10h 基准',`${s.balance>=0?'+':'−'}${hours(Math.abs(s.balance))}`,s.balance>=0?'可用于以后早下班':'仍需补足的工时'],['全月目标',hours(s.monthTarget),`未来 ${s.remaining} 个应出勤日`]].map(([a,b,c])=>`<div class="metric"><small>${a}</small><strong>${b}</strong><span>${c}</span></div>`).join('');
 const notice=$('missingDays');
 notice.hidden=!missing.length;
 notice.textContent=missing.length?`历史应出勤日漏登 ${missing.length} 天：${missing.map(d=>d.slice(5)).join('、')}。暂按 0 工时计入，请点击明细对应日期补登。`:'';
 $('rows').innerHTML=dates(month).map(d=>{
  const r=state.db.days[d],w=isWork(d,r),n=duration(r),incomplete=missingSet.has(d);
  return `<tr data-date="${d}"${incomplete?' class="missing-day" tabindex="0"':''}><td>${d.slice(5)}${d===cutoff?' · 今天':''}</td><td>${['周日','周一','周二','周三','周四','周五','周六'][new Date(d+'T00:00:00Z').getUTCDay()]}</td><td>${({'excluded':'不计入','full':'全天请假','half-am':'上午半天','half-pm':'下午半天'})[r?.leave]||(w?'应出勤':'休息')}</td><td>${esc(r?.start)||'—'}</td><td>${esc(r?.end)||'—'}${r?.overnight?' 次日':''}</td><td>${incomplete?'<span class="missing-mark">漏登 · 0 h</span>':r?.start&&r?.end?hours(n):d===cutoff&&isPendingToday(d,r,cutoff)?'今日待登记':d>cutoff?'未到日期':'—'}</td><td>${d>cutoff||isPendingToday(d,r,cutoff)?'—':hours(n-baseline(d,r))}</td><td>${esc(r?.note)}</td></tr>`;
 }).join('');
 forecast();showTodayCheckout();
 $('syncTime').textContent=`${Object.keys(state.pending).length} 天待同步。${state.lastSync?'上次同步：'+new Date(state.lastSync).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'尚未同步云端'}`;
}
function formFields(){return JSON.stringify(formControls.map(k=>$(k).value).concat($('overnight').checked));}
function load(){
 formDate=$('date').value;sessionStorage.setItem(editDateKey,formDate);
 const draft=edits[formDate];
 if(draft){formVersion=draft.version;formSnapshot=draft.snapshot;setFields(draft.fields);}
 else{
  formVersion=version(state.db,formDate);const r=state.db.days[formDate]||{type:'auto',start:'',end:'',overnight:false,breakMinutes:0,note:''};
  for(const k of formControls)$(k).value=k==='type'?r.leave||r.type:r[k];$('overnight').checked=r.overnight;formSnapshot=formFields();
 }
 showAttendance();showTodayCheckout();
}
function switchDate(){rememberForm();load();paintRecordStatus();}
$('discardDraft').onclick=()=>{delete edits[formDate];persistEdits();load();paintRecordStatus();};
// A cloud/local-tab update can refresh an untouched form, but must never replace
// unsaved inputs or advance their base version past a concurrent edit.
function refreshFormIfClean(){
 if(formDate===$('date').value&&formFields()===formSnapshot&&version(state.db,formDate)!==formVersion)load();
}
function setDay(fresh,d,r){
 fresh.pending[d]??={base:fresh.base[d]||null};fresh.db.days[d]=r;
}
function comparison(localRow,remoteRow,headers=["当前记录","另一版草稿"]){
 const values=r=>r?[
  '有记录',
  ({auto:'按默认',work:'应出勤',off:'休息/休假'})[r.type]+(r.leave?' / '+({'excluded':'不计入','full':'全天请假','half-am':'上午半天','half-pm':'下午半天'})[r.leave]:''),
  r.start||'—',r.end||'—',r.overnight?'是':'否',String(r.breakMinutes)+' 分钟',r.note||'—',
 ]:['没有记录','—','—','—','—','—','—'];
 const a=values(localRow),b=values(remoteRow),titles=['记录状态','出勤类型 / 请假','到岗','离岗','次日离岗','扣除休息','备注'];
 const rows=titles.map((label,i)=>`<tr${a[i]!==b[i]?' class="conflict-changed"':''}><th scope="row">${esc(label)}${a[i]!==b[i]?'<span class="difference-label">不同</span>':''}</th><td>${esc(a[i])}</td><td>${esc(b[i])}</td></tr>`).join('');
 return `<table class="conflict-table"><thead><tr><th scope="col">项目</th><th scope="col">${esc(headers[0])}</th><th scope="col">${esc(headers[1])}</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function paintLocalDrafts(){
 const drafts=Object.values(state.localDrafts||{});
 localReviewVersions.clear();
 $('localDrafts').innerHTML=drafts.map(({date:d,row:r})=>{
  const v=version(state.db,d);localReviewVersions.set(r.version,v);
  return `<article><h2>${esc(d)} 同日草稿待选</h2>${comparison(state.db.days[d],r)}<button data-draft="${esc(r.version)}" data-choice="draft">采用这版草稿</button> <button data-draft="${esc(r.version)}" data-choice="current">保留当前记录</button></article>`;
 }).join('');
}
async function save(){
 const d=$('date').value,expected=formDate===d?formVersion:version(state.db,d);
 const submittedFields=formFields();
 const r={...attendance(),start:$('start').value,end:$('end').value,overnight:$('overnight').checked,breakMinutes:+$('breakMinutes').value,note:$('note').value,version:crypto.randomUUID(),updatedAt:new Date().toISOString()};
 validate({schema:1,days:{[d]:r}});
 const saved=await local(fresh=>{
  if(version(fresh.db,d)!==expected){
   fresh.localDrafts??={};fresh.localDrafts[r.version]={date:d,row:r};return false;
  }
  setDay(fresh,d,r);return true;
 },true);
 const remainingFields=formDate===d?formFields():edits[d]?.fields;
 if(remainingFields==null||remainingFields===submittedFields)delete edits[d];
 else edits[d]={fields:remainingFields,version:saved?r.version:expected,snapshot:submittedFields};
 persistEdits();
 if(formDate===d)load();
 render();paintLocalDrafts();message(saved?'已保存在此设备，等待同步':'另一个标签页已更改这一天。当前记录未覆盖，你的版本已保存为本机草稿，请选择。');
 paintSync();if(saved)void sync();
}
$('localDrafts').onclick=async e=>{
 const b=e.target.closest('button[data-draft]');if(!b)return;
 const id=b.dataset.draft,seen=localReviewVersions.get(id);
 try{
  const done=await local(fresh=>{
   const entry=fresh.localDrafts?.[id];if(!entry)return null;
   if(version(fresh.db,entry.date)!==seen)throw Error('这一天又被改过，请按新版本重新选择。');
   if(b.dataset.choice==='draft')setDay(fresh,entry.date,{...entry.row,version:crypto.randomUUID(),updatedAt:new Date().toISOString()});
   delete fresh.localDrafts[id];return entry.date;
  },true);
  if(done===$('date').value)refreshFormIfClean();render();paintLocalDrafts();paintSync();
  if(done){message(b.dataset.choice==='draft'?'已采用这版草稿，等待同步。':'已保留当前记录。');if(b.dataset.choice==='draft')void sync();}
 }catch(err){try{state=readState();render();paintLocalDrafts();}catch{}message(err.message);}
};
addEventListener('storage',event=>{
 if(event.key==='wl-repo'||event.key===bindingKey||event.key===repoIdKey||event.key==='wl-token'){
  if(!bindingMatches()){
   stopWaiting({disconnect:true});setPaused('blocked');message('已绑定仓库设置出现冲突，已停止同步；本机记录仍保留。');
  }else if(event.key==='wl-token'&&storedToken()!==token){
   stopWaiting({disconnect:true});token=storedToken();if(!$('syncDialog').open)resetSettings();if(busy)queued=!!token;else wake();
  }
  paintSync();return;
 }
 if(event.key!==stateKey||event.newValue===null)return;
 try{state=readState();refreshFormIfClean();render();paintLocalDrafts();paintSync();}catch(err){message('无法读取另一标签页的保存结果：'+err.message);}
});
const pauseKey='wl-sync-pause';
let pause=localStorage.getItem(pauseKey)||'', active=null, queued=false, unresolved=new Set();
let phase='等待同步', hasError=false, lastDuration=null;
function setPaused(value){pause=value;if(value)localStorage.setItem(pauseKey,value);else localStorage.removeItem(pauseKey);}
// Previous versions persisted every failed request as a pause, even temporary outages.
// Retry once on upgrade; only genuine permission/configuration/data problems persist.
if(pause==='error')setPaused('');
function paintRecordStatus(){
 const d=$('date').value,row=state.db.days[d],hasDraft=Object.values(state.localDrafts||{}).some(entry=>entry.date===d);
 let label,tone;
 if(formDate===d&&formFields()!==formSnapshot){label='当前编辑尚未保存';tone='pending';}
 else if(hasDraft||unresolved.has(d)){label='有记录冲突待处理 · 请打开数据明细';tone='pending';}
 else if(!row){label='该日期尚未登记';tone='idle';}
 else if(state.pending[d]){
  label=!token?'已保存本机 · 未连接云端':!navigator.onLine?'已保存本机 · 联网后同步':pause?'已保存本机 · 同步已暂停':hasError?'已保存本机 · 同步失败，等待重试':active?'已保存本机 · 正在同步':'已保存本机 · 等待同步';
  tone='pending';
 }else if(state.base[d]===version(state.db,d)){
  label='本机已保存 · 上次云端已确认';tone='synced';
 }else{label='已保存本机 · 云端尚未确认';tone='pending';}
 $('discardDraft').hidden=!(formDate===d&&formFields()!==formSnapshot);
 const output=$('recordSaveState');
 if(output.textContent!==label)output.textContent=label;
 output.dataset.tone=tone;
}
function paintSync(){
 paintRecordStatus();
 const count=Object.keys(state.pending).length;
 const status=!token?'未连接，仅保存在本机':!navigator.onLine?'离线，修改保留在本机':active?phase:
  unresolved.size||pause==='conflict'?'有同日冲突待处理':pause==='user'?'自动同步已暂停':pause==='blocked'?'同步需要检查权限或数据，自动同步已暂停':hasError?'同步失败，将自动重试':count?'已存本机，等待同步':phase;
 const seconds=active?Math.floor((Date.now()-active.started)/1000):lastDuration;
 const text=status+' · '+count+' 天待同步'+(seconds===null?'':active?' · 已等待 '+seconds+' 秒':' · 上次耗时 '+seconds+' 秒');
 if($('timeSyncState').textContent!==text)$('timeSyncState').textContent=text;
 $('syncOpen').dataset.attention=String(!!count||!token||!navigator.onLine||!!pause||hasError||unresolved.size>0);
 $('syncOpen').title=text;
 $('timeSyncNow').disabled=!token||busy||!navigator.onLine||unresolved.size>0;
 $('timeSyncToggle').disabled=!token||unresolved.size>0;
 $('timeSyncToggle').textContent=pause?'恢复自动同步':'暂停自动同步';
 $('timeSyncStop').hidden=!active;
}
function wake(){if(!document.hidden&&!busy)void sync();else paintSync();}
function stopWaiting({disconnect=false}={}){
 const run=active;active=null;queued=false;run?.ctrl.abort();
 if(!disconnect){setPaused('user');message('已停止等待，本机记录仍保留。已经提交的改动无法撤回，下次同步会重新核对。');}
 paintSync();
}
async function api(run,path,options={}){
 let res;
 try{res=await fetch('https://api.github.com/'+path,{...options,signal:run.ctrl.signal,cache:'no-store',redirect:'error',
  headers:{Authorization:'Bearer '+run.token,Accept:'application/vnd.github+json','Content-Type':'application/json',...options.headers}});}
 catch(cause){const error=Error('网络请求失败',{cause});error.retryable=true;throw error;}
 if(!res.ok){const rateLimited=res.status===403&&(res.headers?.get('x-ratelimit-remaining')==='0'||!!res.headers?.get('retry-after'));
  const error=Error(`GitHub ${res.status}：${res.status===409?'云端版本已更新':rateLimited||res.status===429?'请求暂时受限':res.status===401||res.status===403?'请检查令牌权限':res.status===404?'仓库或工时文件不存在':'同步失败'}`);
  error.status=res.status;error.retryable=rateLimited||[408,409,429].includes(res.status)||res.status>=500;throw error;}
 return res.json();
}
function printConflicts(remote,dates){
 conflictRemote=structuredClone(remote.days);conflictVersions=Object.fromEntries(dates.map(d=>[d,{row:version(state.db,d),base:state.pending[d]?.base}]));unresolved=new Set(dates);setPaused('conflict');
 $('conflicts').innerHTML=dates.map(d=>`<article><h2>${d} 双端修改冲突</h2><p>比较本机与云端版本，标记“不同”的字段。请选择要保留的记录。</p>${comparison(state.db.days[d],remote.days[d],["本机","云端"])}<button data-conflict="${d}" data-choice="local">保留本机这一天</button> <button data-conflict="${d}" data-choice="remote">采用云端这一天</button></article>`).join('');
 message('同一天在两端都改过。本机记录仍保留，尚未覆盖云端。');
}
async function sync({manual=false}={}){
 if(!bindingMatches()){
  setPaused('blocked');message('已绑定仓库设置出现冲突，已停止同步；本机记录仍保留。');paintSync();return;
 }
 if(!token||!navigator.onLine||unresolved.size||(!manual&&pause)){paintSync();return;}
 if(busy){queued=true;return;}
 if(manual&&pause!=='user')setPaused('');
 const run={token,repo:boundRepo,ctrl:new AbortController(),started:Date.now()};
 const timer=setTimeout(()=>run.ctrl.abort('timeout'),30000);active=run;busy=true;hasError=false;
 const connectButton=$('settings').querySelector('button');connectButton.disabled=true;
 const step=(label)=>{phase=label;paintSync();};
 const guard=()=>{if(active!==run||run.ctrl.signal.aborted)throw Error('已停止等待');if(!bindingMatches()||storedToken()!==run.token||(run.repoId&&localStorage.getItem(repoIdKey)!==run.repoId))throw Error('连接已改变，已停止旧同步');};
 try{
  guard();const repo=run.repo;if(!/^[\w.-]+\/[\w.-]+$/.test(repo))throw Error('仓库格式应为 owner/repo');
  step('正在检查私有仓库');
  const meta=await api(run,'repos/'+repo);guard();
  if(!meta.private)throw Error('数据仓必须为私有，已停止同步');
  if(meta.full_name&&!sameRepo(meta.full_name,repo))throw Error('云端仓库身份不一致，已停止同步');
  const repoId=localStorage.getItem(repoIdKey);
  if(repoId&&String(meta.id)!==repoId)throw Error('云端仓库身份不一致，已停止同步');
  if(!repoId&&meta.id!=null)localStorage.setItem(repoIdKey,String(meta.id));
  run.repoId=localStorage.getItem(repoIdKey);
  const path='repos/'+repo+'/contents/workhours.json';
  for(let attempt=0;attempt<3;attempt++){
   const {pending,db:snapshot,base:readBase}=await local(fresh=>({pending:structuredClone(fresh.pending),db:structuredClone(fresh.db),base:{...fresh.base}}));
   guard();step('正在读取云端');
   const file=await api(run,path+'?ref='+encodeURIComponent(meta.default_branch));guard();
   const remote=validate(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0)))));
   const conflicts=[];
   let changed=false;
   for(const [d,p] of Object.entries(pending)){
    const rv=remote.days[d]?.version||null;
    if(rv===snapshot.days[d].version)continue;
    if(rv!==p.base){conflicts.push(d);continue;}
    remote.days[d]=snapshot.days[d];changed=true;
   }
   if(conflicts.length){
    const safe=await local(fresh=>conflicts.every(d=>version(fresh.db,d)===version(snapshot,d)&&fresh.pending[d]?.base===pending[d]?.base));
    guard();if(!safe){if(attempt<2)continue;throw Error('本机冲突记录刚改变，请重试同步');}
    printConflicts(remote,conflicts);return;
   }
   if(changed){
    step('正在提交本机修改');
    const bytes=new TextEncoder().encode(JSON.stringify(remote,null,2));let binary='';for(const n of bytes)binary+=String.fromCharCode(n);
    guard();try{await api(run,path,{method:'PUT',body:JSON.stringify({message:'工时：同步登记',branch:meta.default_branch,sha:file.sha,content:btoa(binary)})});}
    catch(e){if(e.status===409&&attempt<2){guard();continue;}throw e;}
   }
   guard();step('正在确认结果');
   await local(fresh=>{
    guard();
    for(const d of new Set([...Object.keys(remote.days),...Object.keys(fresh.db.days),...Object.keys(fresh.base)])){
     if((fresh.base[d]||null)!==(readBase[d]||null))continue;
     const row=remote.days[d], next=fresh.pending[d], old=Object.hasOwn(pending,d);
     if(next&&!old)continue;
     if(next&&version(fresh.db,d)!==version(snapshot,d)){
      if(row&&row.version===version(snapshot,d)&&next.base===pending[d]?.base){fresh.base[d]=row.version;next.base=row.version;}
      continue;
     }
     if(row){fresh.db.days[d]=row;fresh.base[d]=row.version;}
     else{delete fresh.db.days[d];delete fresh.base[d];}
     delete fresh.pending[d];
    }
    fresh.lastSync=new Date().toISOString();
   },true);
   refreshFormIfClean();render();paintLocalDrafts();
   phase='已同步';message(Object.keys(state.pending).length?'本轮同步完成，新增修改仍在本机等待同步。':'已同步到私有仓。');return;
  }
 }catch(e){
  if(active===run){
   const timedOut=run.ctrl.signal.reason==='timeout',retryable=timedOut||e.retryable===true;
   if(!pause&&!retryable)setPaused('blocked');
   hasError=true;
   message((timedOut?'同步超时':e.message)+(retryable&&!pause?'；将自动重试':'；可在同步与数据中检查并重试')+'；本机记录仍保留。');
  }
 }finally{
  clearTimeout(timer);lastDuration=Math.floor((Date.now()-run.started)/1000);
  if(active===run)active=null;
  busy=false;connectButton.disabled=false;paintSync();
  if(queued){queued=false;if(!pause&&token)void sync();}
 }
}
$('record').onsubmit=async e=>{e.preventDefault();try{await save();}catch(e){message('本机未保存：'+e.message);paintRecordStatus();}};
$('settings').onsubmit=e=>{e.preventDefault();const repo=$('repo').value.trim(),nextToken=$('token').value.trim();if(!sameRepo(repo,boundRepo)){message('当前设备的数据已绑定 '+boundRepo+'，请使用另一浏览器配置其他仓库，避免交叉合并');return;}if(!nextToken){message('请填写 GitHub 令牌');return;}if(active)stopWaiting({disconnect:true});token=nextToken;localStorage.setItem(bindingKey,boundRepo);localStorage.setItem('wl-repo',boundRepo);localStorage.removeItem('wl-token');sessionStorage.removeItem('wl-token');($('remember').checked?localStorage:sessionStorage).setItem('wl-token',token);resetSettings();if(busy){queued=true;if(pause!=='user')setPaused('');}void sync({manual:true});};
$('disconnect').onclick=()=>{token='';stopWaiting({disconnect:true});unresolved.clear();$('conflicts').replaceChildren();setPaused('');phase='等待同步';localStorage.removeItem('wl-token');sessionStorage.removeItem('wl-token');$('token').value='';message('已断开连接，本地数据仍保留');paintSync();};
$('conflicts').onclick=async e=>{
 const b=e.target.closest('button[data-conflict]');if(!b)return;
 const d=b.dataset.conflict;if(!unresolved.has(d))return;
 const r=conflictRemote[d],shown=conflictVersions[d];
 try{
  const applied=await local(fresh=>{
   if(!fresh.pending[d]||version(fresh.db,d)!==shown?.row||fresh.pending[d].base!==shown.base)return false;
   fresh.conflictBackups??=[];fresh.conflictBackups.push({date:d,local:structuredClone(fresh.db.days[d]),remote:r,at:new Date().toISOString()});
   if(b.dataset.choice==='local')fresh.pending[d]={base:r?.version||null};
   else{if(r)fresh.db.days[d]=r;else delete fresh.db.days[d];delete fresh.pending[d];}
   fresh.base[d]=r?.version||null;return true;
  },true);
  if(!applied){unresolved.clear();$('conflicts').replaceChildren();setPaused('');message('本机记录已变化，正在重新核对冲突。');void sync({manual:true});return;}
  render();paintLocalDrafts();if($('date').value===d)refreshFormIfClean();
  unresolved.delete(d);b.closest('article').remove();
  if(unresolved.size){message('还有 '+unresolved.size+' 天需要选择。');paintSync();return;}
  void sync({manual:true});
 }catch(err){message('选择尚未保存：'+err.message);}
};
$('export').onclick=()=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(state.db,null,2)],{type:'application/json'}));a.href=url;a.download='workhours-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
for(const id of ['clockIn','clockOut'])$(id).onclick=async()=>{if($('date').value!==today()){message('快捷打卡仅用于今天，请先将日期改为今天');return;}$(id==='clockIn'?'start':'end').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());try{await save();}catch(e){message('本机未保存：'+e.message);paintRecordStatus();}};
function openRow(tr){if(tr){$('date').value=tr.dataset.date;switchDate();if($('dataDialog').open)$('dataDialog').close();$('record').scrollIntoView({behavior:'smooth',block:'center'});}}
$('rows').onclick=e=>openRow(e.target.closest('tr[data-date]'));
$('rows').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){const tr=e.target.closest('tr.missing-day');if(tr){e.preventDefault();openRow(tr);}}};
$('date').onchange=switchDate;$('month').onchange=render;$('future').oninput=forecast;$('arrival').oninput=forecast;
$('batchOpen').onclick=()=>{
  try{state=readState();batchBase=Object.fromEntries(Object.entries(state.db.days).map(([d,r])=>[d,r.version]));}catch(e){message(e.message);return;}
  $('batchDays').innerHTML=dates($('month').value).map(d=>`<label class="check"><input type="checkbox" value="${d}">${d.slice(8)} 日</label>`).join('');
  $('batchStart').value=$('batchEnd').value=$('batchStatus').textContent='';
  $('batchDialog').showModal();
};
$('batchCancel').onclick=()=>$('batchDialog').close();
$('batchForm').onsubmit=async e=>{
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
    rememberForm();
    const unsaved=[...selected].filter(d=>edits[d]);
    if(unsaved.length)throw Error('所选日期有未保存的登记草稿：'+unsaved.join('、')+'。请先保存或放弃草稿，再批量修改。');
    const mode=$('batchMode').value,updatedAt=new Date().toISOString();
    await local(fresh=>{
    for(const d of selected)if(version(fresh.db,d)!==(batchBase?.[d]||null))throw Error(d+' 已被另一个标签页更改；本次未修改任何日期，请核对后重新打开批量编辑。');
    const changes={};
    for(const d of selected){
      const previous=fresh.db.days[d];
      const timing={'half-am':['09:00','12:00'],'half-pm':['13:30','17:30']}[mode];
      const [start,end]=timing||['',''];
      changes[d]={note:previous?.note||'',type:timing?'work':mode==='auto'?'auto':'off',start,end,
        overnight:false,breakMinutes:0,leave:mode==='auto'?undefined:mode,version:crypto.randomUUID(),updatedAt};
      if(mode==='auto'&&previous&&!previous.leave){
        Object.assign(changes[d],{start:previous.start,end:previous.end,overnight:previous.overnight,breakMinutes:previous.breakMinutes});
      }
    }
    validate({schema:1,days:changes});
    for(const [d,r] of Object.entries(changes))setDay(fresh,d,r);
    },true);
    refreshFormIfClean();render();paintLocalDrafts();$('batchDialog').close();message(`已保存 ${selected.size} 天的修改`);sync();
  }catch(err){$('batchStatus').textContent=err.message;}
};
$('timeSyncNow').onclick=()=>void sync({manual:true});
$('timeSyncToggle').onclick=()=>{if(pause){setPaused('');void sync({manual:true});}else{setPaused('user');paintSync();}};
$('timeSyncStop').onclick=()=>stopWaiting();
window.addEventListener('online',wake);window.addEventListener('offline',paintSync);
document.addEventListener('visibilitychange',wake);
window.addEventListener('pageshow',event=>{if(event.persisted)wake();});
setInterval(wake,60000);setInterval(()=>{if(active)paintSync();},1000);
load();render();paintLocalDrafts();paintSync();message('记录保存在此设备；连接 GitHub 后可跨设备同步');wake();

// Picker and dialog navigation are kept with the existing app asset so older
// Android versions can refresh these UI changes using their fixed asset list.
if(typeof document?.createElement==='function'){
// A history entry for each modal, never for a panel or an ordinary page visit.
// Native dialogs still handle Escape and retain their usual focus restoration.
(() => {
  const key = 'timeDialogDepth';
  const depthOf = state => Number.isSafeInteger(state?.[key]) && state[key] > 0 ? state[key] : 0;
  let depth = depthOf(history.state);
  let returningTo = null;
  let modals = [];

  let backgroundPosition = null;
  const root = document.documentElement;

  function lockBackground() {
    if (modals.length && !backgroundPosition) {
      backgroundPosition = { x: scrollX, y: scrollY };
      root.classList.toggle('time-modal-gutter', innerWidth > root.clientWidth);
      root.classList.add('time-modal-locked');
    } else if (!modals.length && backgroundPosition) {
      const {x, y} = backgroundPosition;
      backgroundPosition = null;
      root.classList.remove('time-modal-locked', 'time-modal-gutter');
      if (scrollX !== x || scrollY !== y) scrollTo({left: x, top: y, behavior: 'instant'});
    }
  }

  function alignHistory() {
    lockBackground();
    if (returningTo !== null) return;
    if (depth > modals.length) {
      returningTo = modals.length;
      history.go(returningTo - depth);
      return;
    }
    while (depth < modals.length) {
      try {
        history.pushState({...history.state, [key]: depth + 1}, '');
        depth++;
      } catch {
        // If the browser disallows history changes, native dialog controls still work.
        break;
      }
    }
  }

  function update(records) {
    for (const {target, oldValue} of records) {
      if (oldValue !== null || !target.matches('dialog:modal')) continue;
      modals = modals.filter(dialog => dialog !== target);
      modals.push(target);
    }
    modals = modals.filter(dialog => dialog.matches('dialog:modal') && dialog.isConnected);
  }

  const observer = new MutationObserver(records => {
    update(records);
    alignHistory();
  });
  observer.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true});

  addEventListener('popstate', event => {
    update(observer.takeRecords());
    const expected = returningTo;
    returningTo = null;
    depth = depthOf(event.state);
    if (expected === null || depth < expected) {
      // A user Back closes the topmost layer. A programmatic Back from ×,
      // Escape or Save must not close an extra dialog.
      while (modals.length > depth) modals.pop().close();
    }
    // Forward into an old modal entry must never recreate a form or a draft.
    alignHistory();
  });

  // A reload while a modal was open recreates the page but not the modal.
  alignHistory();
})();

// Keep native form fields and values, but use the same custom picker UI
// across touch, desktop and landscape viewports.
const pad=n=>String(n).padStart(2,'0');
const monthKey=(y,m)=>String(y).padStart(4,'0')+'-'+pad(m);
const daysInMonth=(y,m)=>[31,(y%4===0&&(y%100!==0||y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
function calendarDays(y,m){
 const d=new Date(0);d.setUTCFullYear(y,m-1,1);
 return [...Array((d.getUTCDay()+6)%7).fill(null),...Array.from({length:daysInMonth(y,m)},(_,i)=>monthKey(y,m)+'-'+pad(i+1))];
}
function shiftMonth(y,m,delta){
 const n=Math.max(12,Math.min(9999*12+11,y*12+m-1+delta));
 return [Math.floor(n/12),n%12+1];
}
const permitted=(value,min,max)=>(!min||value>=min)&&(!max||value<=max);
const monthPermitted=(value,min,max)=>permitted(value,min?.slice(0,7),max?.slice(0,7));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const selector='select:not([multiple]),input[type="date"],input[type="month"],input[type="time"]';
const enabled=control=>control&&!control.disabled&&!control.readOnly&&!control.matches(':disabled')&&!(control instanceof HTMLSelectElement&&control.size>1);
const fieldName=control=>{
 const label=control.labels?.[0]?.cloneNode(true);
 label?.querySelectorAll('input,select,textarea,button,small,[role="status"]').forEach(n=>n.remove());
 return control.getAttribute('aria-label')||label?.textContent.trim()||control.title||({date:'选择日期',month:'选择月份',time:'选择时间','select-one':'选择选项'}[control.type]);
};
const make=(tag,cls='',txt='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(txt)el.textContent=txt;return el;};
const button=(txt,cls,action)=>{const el=make('button',cls,txt);el.type='button';el.addEventListener('click',action);return el;};
function installTimePickers(){
 const dialog=make('dialog','time-picker');
 dialog.id='timePickerDialog';
 dialog.setAttribute('aria-labelledby','timePickerTitle');
 document.body.append(dialog);
 for(const field of document.querySelectorAll(selector)){
  field.setAttribute('aria-haspopup','dialog');field.setAttribute('aria-controls',dialog.id);
 }
 let control=null,touch=null,ignoreTouchClick=false,mode='',draft='',year=0,month=0,yearBase=0;
 let body,footer,subtitle,title,confirm;
 function close(){if(dialog.open)dialog.close();}
 function commit(value,index=null){
  const target=control;
  if(!enabled(target)||!target.isConnected){close();return;}
  const old=target.value,oldIndex=target.selectedIndex;
  if(index===null)target.value=value;else target.selectedIndex=index;
  close();
  if(old!==target.value||(index!==null&&oldIndex!==target.selectedIndex)){
   target.dispatchEvent(new Event('input',{bubbles:true}));
   target.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
 function updateSelection(){
  subtitle.textContent=draft?draft.replaceAll('-',' / '):'尚未选择';
  if(confirm){
   const probe=control.cloneNode(false);probe.value=draft;
   confirm.disabled=!draft||probe.value!==draft||!probe.validity.valid;
  }
 }
 function dates(){
  body.replaceChildren();
  const nav=make('div','fp-nav');
  const current=monthKey(year,month);
  const titleButton=button(year+'年 '+month+'月','fp-period',()=>{mode='months';renderDate();});
  const yearButton=button(year+'年','fp-period',()=>{yearBase=Math.floor(year/12)*12;mode='years';renderDate();});
  const previous=shiftMonth(year,month,-1),next=shiftMonth(year,month,1);
  function navButton(direction,action,allowed){
   const b=button(direction==='prev'?'‹':'›','fp-nav-btn',action);b.setAttribute('aria-label',direction==='prev'?'上一页日期':'下一页日期');b.disabled=!allowed;return b;
  }
  if(mode==='years'){
   const base=Math.max(1,yearBase),end=Math.min(9999,base+11);
   const minYear=Number(control.min?.slice(0,4))||1,maxYear=Number(control.max?.slice(0,4))||9999;
   nav.append(navButton('prev',()=>{yearBase=Math.max(1,base-12);renderDate();},base>minYear),
    make('strong','fp-period',base+'–'+end+'年'),navButton('next',()=>{yearBase=Math.min(9999,base+12);renderDate();},end<maxYear));
   body.append(nav);
   const grid=make('div','fp-year-grid');
   for(let y=base;y<=end;y++){
    const b=button(y+'年','fp-cell',()=>{year=y;mode='months';renderDate();});b.disabled=y<minYear||y>maxYear;
    b.setAttribute('aria-pressed',String(y===year));grid.append(b);
   }body.append(grid);return;
  }
  if(mode==='months'){
   const minYear=Number(control.min?.slice(0,4))||1,maxYear=Number(control.max?.slice(0,4))||9999;
   nav.append(navButton('prev',()=>{year--;renderDate();},year>minYear),yearButton,navButton('next',()=>{year++;renderDate();},year<maxYear));
   body.append(nav);
   const grid=make('div','fp-month-grid');
   for(let m=1;m<=12;m++){
    const key=monthKey(year,m),b=button(m+'月','fp-cell',()=>{
     month=m;
     if(control.type==='month')draft=key;else mode='days';
     updateSelection();renderDate();
    });
    b.disabled=!monthPermitted(key,control.min,control.max);
    b.setAttribute('aria-label',year+'年'+m+'月');
    b.setAttribute('aria-pressed',String(draft?.slice(0,7)===key));
    if(today().slice(0,7)===key)b.classList.add('fp-today');
    grid.append(b);
   }body.append(grid);return;
  }
  nav.append(navButton('prev',()=>{[year,month]=previous;renderDate();},monthKey(...previous)!==current&&monthPermitted(monthKey(...previous),control.min,control.max)),titleButton,
   navButton('next',()=>{[year,month]=next;renderDate();},monthKey(...next)!==current&&monthPermitted(monthKey(...next),control.min,control.max)));
  body.append(nav);
  const weekdays=make('div','fp-weekdays');
  for(const name of ['一','二','三','四','五','六','日'])weekdays.append(make('span','',name));
  const grid=make('div','fp-day-grid');const now=today();
  for(const key of calendarDays(year,month)){
   if(!key){grid.append(make('span'));continue;}
   const b=button(String(Number(key.slice(-2))),'fp-cell',()=>{draft=key;updateSelection();renderDate();});
   b.setAttribute('aria-label',key);b.setAttribute('aria-pressed',String(key===draft));
   if(now===key)b.classList.add('fp-today');
   b.disabled=!permitted(key,control.min,control.max);grid.append(b);
  }body.append(weekdays,grid);
 }
 function renderDate(){
  const focused=document.activeElement;
  const shouldFocus=dialog.open&&dialog.dataset.inputMode==='keyboard'&&body.contains(focused);
  const oldLabel=focused?.getAttribute('aria-label');
  const previousMode=focused?.classList.contains('fp-period');
  dates();updateSelection();
  if(shouldFocus){
   const replacement=[...body.querySelectorAll('button:not(:disabled)')].find(b=>oldLabel&&b.getAttribute('aria-label')===oldLabel)
    ||body.querySelector('[aria-pressed="true"]:not(:disabled)')
    ||(previousMode?body.querySelector('.fp-period'):null)||body.querySelector('button:not(:disabled)');
   replacement?.focus({preventScroll:true});
  }
 }
 function renderTime(){
  body.replaceChildren();
  const grid=make('div','fp-time-grid');
  const current=draft.split(':').map(Number);
  for(const [part,label,count] of [[0,'小时',24],[1,'分钟',60]]){
   const column=make('div','fp-time-column');
   column.append(make('strong','fp-time-label',label));
   const list=make('div','fp-time-list');
   list.setAttribute('role','group');list.setAttribute('aria-label',label);
   function choose(n,focus=false){
    current[part]=n;
    draft=pad(current[0])+':'+pad(current[1]);updateSelection();
    for(const [i,b] of [...list.children].entries()){
     b.setAttribute('aria-pressed',String(i===n));b.tabIndex=i===n?0:-1;
    }
    const selected=list.children[n];
    if(focus)selected.focus({preventScroll:true});
    list.scrollTop=selected.offsetTop-(list.clientHeight-selected.offsetHeight)/2;
   }
   for(let n=0;n<count;n++){
    const b=button(pad(n),'fp-cell',()=>choose(n));
    b.setAttribute('aria-label',pad(n)+label);b.setAttribute('aria-pressed',String(n===current[part]));
    b.tabIndex=n===current[part]?0:-1;
    b.addEventListener('keydown',e=>{
     if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
     e.preventDefault();
     choose(e.key==='Home'?0:e.key==='End'?count-1:Math.max(0,Math.min(count-1,n+(e.key==='ArrowUp'?-1:1))),true);
    });
    list.append(b);
   }
   column.append(list);grid.append(column);
  }
  body.append(grid);updateSelection();
 }
 function centerTime(){
  for(const list of body.querySelectorAll('.fp-time-list')){
   const selected=list.querySelector('[aria-pressed="true"]');
   if(selected)list.scrollTop=selected.offsetTop-(list.clientHeight-selected.offsetHeight)/2;
  }
 }
 function selectOptions(){
  const list=make('div','fp-options');
  const options=[...control.options];
  for(const opt of options){
   const parent=opt.parentElement;
   if(parent.tagName==='OPTGROUP'&&parent.firstElementChild===opt)list.append(make('div','fp-option-group',parent.label));
   const b=button('','fp-option',()=>commit(opt.value,opt.index));
   const selected=opt.index===control.selectedIndex;
   b.disabled=opt.disabled||(parent.tagName==='OPTGROUP'&&parent.disabled);
   b.setAttribute('aria-pressed',String(selected));
   b.append(make('span','fp-option-text',opt.label||'（空）'),make('span','fp-option-check',selected?'✓':''));
   list.append(b);
  }
  body.append(list);
 }
 function open(target,inputMode='pointer'){
  if(!enabled(target)||dialog.open)return;
  dialog.dataset.inputMode=inputMode;
  control=target;dialog.replaceChildren();
  const head=make('div','fp-head'),headText=make('div');
  title=make('h2','',fieldName(control));title.id='timePickerTitle';
  subtitle=make('p','fp-subtitle');
  headText.append(title,subtitle);
  const x=button('×','fp-close',close);x.setAttribute('aria-label','取消选择');
  head.append(headText,x);
  body=make('div','fp-body');footer=make('div','fp-footer');
  dialog.append(head,body,footer);
  confirm=null;
  if(control.tagName==='SELECT'){
   dialog.dataset.kind='options';subtitle.textContent='当前：'+(control.selectedOptions[0]?.label||'未选择');
   selectOptions();footer.append(button('取消','fp-secondary',close));
  }else if(control.type==='time'){
   dialog.dataset.kind='time';
   const now=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
   draft=control.value||now();
   const clear=button('清除','fp-text',()=>commit(''));clear.disabled=control.required;
   const nowBtn=button('现在','fp-text',()=>{draft=now();renderTime();centerTime();});
   confirm=button('确定','fp-primary',()=>commit(draft));footer.append(clear,nowBtn,button('取消','fp-secondary',close),confirm);
   renderTime();
  }else{
   dialog.dataset.kind='calendar';draft=control.value;
   const now=control.type==='month'?today().slice(0,7):today();
   const base=draft||[control.min,control.max].find(v=>v&&!permitted(now,control.min,control.max)&&((v===control.min&&now<v)||(v===control.max&&now>v)))||now;
   [year,month]=base.split('-').map(Number);mode=control.type==='month'?'months':'days';
   const clear=button('清除','fp-text',()=>commit(''));clear.disabled=control.required;
   const nowBtn=button(control.type==='month'?'本月':'今天','fp-text',()=>{draft=now;[year,month]=now.split('-').map(Number);mode=control.type==='month'?'months':'days';renderDate();});
   nowBtn.disabled=!permitted(now,control.min,control.max);
   confirm=button('确定','fp-primary',()=>commit(draft));footer.append(clear,nowBtn,button('取消','fp-secondary',close),confirm);
   renderDate();
  }
  dialog.showModal();
  const initial=dialog.querySelector('[aria-pressed="true"]')||x;
  initial.focus({preventScroll:true});
  if(dialog.dataset.kind==='options')initial.scrollIntoView({block:'nearest'});
  if(dialog.dataset.kind==='time')centerTime();
 }
 // Native controls remain the real fields. Open on click (mouse, keyboard
 // and assistive technology), or a completed touch tap. Never open on
 // pointerup: the following compatibility click can hit an option in the
 // newly shown dialog at the same screen position.
 document.addEventListener('pointerdown',ev=>{
  if(ev.pointerType!=='touch')ignoreTouchClick=false;
  const target=ev.target.closest?.(selector);
  if(!enabled(target)||dialog.open||!ev.isPrimary||ev.button!==0)return;
  ev.preventDefault(); // suppress native mouse-down picker activation
 },true);
 document.addEventListener('touchstart',ev=>{
  ignoreTouchClick=false;
  const target=ev.target.closest?.(selector),finger=ev.changedTouches[0];
  touch=!dialog.open&&enabled(target)&&ev.touches.length===1&&finger?
   {target,id:finger.identifier,x:finger.clientX,y:finger.clientY,moved:false}:null;
 },{capture:true,passive:true});
 document.addEventListener('touchmove',ev=>{
  if(!touch)return;
  const finger=[...ev.changedTouches].find(t=>t.identifier===touch.id);
  if(ev.touches.length!==1||finger&&Math.hypot(finger.clientX-touch.x,finger.clientY-touch.y)>10)touch.moved=true;
 },{capture:true,passive:true});
 document.addEventListener('touchcancel',()=>{touch=null;},{capture:true,passive:true});
 document.addEventListener('touchend',ev=>{
  if(!touch)return;
  const finger=[...ev.changedTouches].find(t=>t.identifier===touch.id);
  if(!finger)return;
  const {target,moved,x,y}=touch;touch=null;
  if(moved||Math.hypot(finger.clientX-x,finger.clientY-y)>10||!ev.cancelable||
     dialog.open||!enabled(target)||!target.isConnected)return;
  // Cancel the touch's default native popup and synthetic click. Suppress
  // any late compatibility click from this same gesture, not a new tap.
  ev.preventDefault();
  ignoreTouchClick=true;
  open(target);
 },{capture:true,passive:false});
 document.addEventListener('click',ev=>{
  if(ignoreTouchClick&&ev.detail!==0){
   ignoreTouchClick=false;
   ev.preventDefault();ev.stopImmediatePropagation();return;
  }
  const target=ev.target.closest?.(selector);
  if(!enabled(target))return;
  ev.preventDefault();
  if(!dialog.open)open(target,ev.detail===0?'keyboard':'pointer');
 },true);
 document.addEventListener('keydown',ev=>{
  const target=ev.target.closest?.(selector);
  if(!enabled(target)||dialog.open||!['Enter',' ','ArrowDown'].includes(ev.key))return;
  ev.preventDefault();open(target,'keyboard');
 },true);
 // Keep programmatic initial focus for screen readers and scroll positioning,
 // but draw a focus indicator only for keyboard navigation.
 dialog.addEventListener('pointerdown',()=>{dialog.dataset.inputMode='pointer';},true);
 dialog.addEventListener('keydown',()=>{dialog.dataset.inputMode='keyboard';},true);
 dialog.addEventListener('click',ev=>{
  if(ev.target===dialog){const r=dialog.getBoundingClientRect();if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)close();}
 });
 dialog.addEventListener('close',()=>{if(dialog.open)return;const old=control;control=null;touch=null;if(old?.isConnected)old.focus({preventScroll:true});});
}
installTimePickers();

}

// Only check the previous year's manual review once per day, never in the
// native isolated WebView (the annual assets are not bundled in Android).
{
 let annualStarted=false;
 const startAnnual=()=>{
  if(typeof location==='undefined'||annualStarted||location.hostname.endsWith('.appassets.androidplatform.net')||location.port==='8768')return;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=k=>parts.find(x=>x.type===k)?.value,year=Number(get('year'))-1,day=get('year')+'-'+get('month')+'-'+get('day');
  if(year<2026)return;
  try{const state=JSON.parse(localStorage.getItem('annual.newyear.manual-state.v2')||'{}').years?.[year]||{};if(state.viewedAt||state.promptDay===day)return;}catch{}
  annualStarted=true;
  const run=()=>void import('../annual/entry.mjs?v=annual-audit-1').catch(()=>{annualStarted=false;});
  if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:3500});else setTimeout(run,1500);
 };
 if(typeof location!=='undefined'){startAnnual();document.addEventListener?.('visibilitychange',startAnnual);}
}
