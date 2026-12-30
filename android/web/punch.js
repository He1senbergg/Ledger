// TimeLedger's wake() skips the initial pull in a hidden shortcut WebView.
if(document.hidden&&!busy)void sync();

// The native timestamp is captured before loading WebView or contacting GitHub.
function punchTarget(field,at){
 if(!['start','end'].includes(field)||!Number.isSafeInteger(at))throw Error('打卡参数无效');
 const instant=new Date(at);
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'
 }).formatToParts(instant).map(x=>[x.type,x.value]));
 const time=parts.hour+':'+parts.minute;
 let date=[parts.year,parts.month,parts.day].join('-');
 const overnight=field==='end'&&time<'05:00';
 if(overnight)date=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 return {field,date,time,overnight};
}

function mergePunch(previous,{date,time,field,overnight}){
 const row=previous?{...previous}:{type:'auto',start:'',end:'',overnight:false,breakMinutes:0,note:''};
 if(field==='start'){
  if(row.start&&row.start<=time)return null;
  row.start=time;
 }else{
  // Compare on a continuous 48-hour axis, including a previous overnight end.
  const minute=(t,next)=>Number(t.slice(0,2))*60+Number(t.slice(3))+(next?1440:0);
  if(row.end&&minute(row.end,row.overnight)>=minute(time,overnight))return null;
  row.end=time;row.overnight=overnight;
 }
 row.version=crypto.randomUUID();row.updatedAt=new Date().toISOString();
 validate({schema:1,days:{[date]:row}});
 return row;
}

function punchNotice(text,ms=6500){
 const notice=$('timeNotice');
 clearTimeout(noticeTimer);notice.textContent=text;notice.hidden=false;
 if(ms)noticeTimer=setTimeout(()=>notice.hidden=true,ms);
}

let punching=false;
window.ledgerPunchResult=null;
window.ledgerSaving=()=>punching||busy;
async function registerPunch(field,at){
 const target=punchTarget(field,at),d=target.date,arrival=field==='start';
 const title=d+' '+(arrival?'上班':'下班')+' ';
 punchNotice(title+(target.overnight?'次日 ':'')+target.time+' · 正在核对',0);
 // Opening TimeLedger starts its ordinary pull. Use the latest remote row if
 // available, including a start entered from a different device.
 const until=performance.now()+31000;
 while(busy&&performance.now()<until)await new Promise(resolve=>setTimeout(resolve,80));
 const result=await local(fresh=>{
  // A new shortcut has no in-memory conflict list. Preserve pending rows until reviewed.
  if(unresolved.has(d)||(pause==='conflict'&&!unresolved.size&&fresh.pending[d])||Object.values(fresh.localDrafts||{}).some(x=>x.date===d))
   throw Error('当天有冲突或草稿，请先核对');
  const previous=fresh.db.days[d];
  const next=mergePunch(previous,target);
  if(next)setDay(fresh,d,next);
  return {row:next||previous,changed:!!next};
 },true);
 const {row,changed}=result;
 if(formFields()===formSnapshot&&formDate===$('date').value){
  $('date').value=d;$('month').value=d.slice(0,7);load();
 }
 render();paintLocalDrafts();paintSync();
 const stamp=title+(!changed?'保留':'')+(!arrival&&row.overnight?'次日 ':'')+row[field];
 punchNotice(stamp+' · 已存本机',0);
 if(changed||state.pending[d])await sync();
 let status,completion='attention';
 if(!token)status='仅存本机，请连接工时私仓并记住令牌';
 else if(unresolved.has(d)||pause==='conflict')status='本机已保存，有冲突待处理';
 else if(!state.pending[d]&&state.base[d]===row.version&&!hasError&&!busy&&!pause&&navigator.onLine){
  status='已同步';completion='synced';
 }else if(!navigator.onLine){
  status='已存本机，联网后重试';completion=pause?'attention':'local';
 }else if(pause)status='已存本机，请检查同步设置';
 else{status='已存本机，等待同步';completion='local';}
 punchNotice(stamp+' · '+status);
 window.ledgerPunchResult=completion;
}
window.ledgerPunch=(field,at)=>{
 if(punching)return false;
 punching=true;
 window.ledgerPunchResult=null;
 registerPunch(field,at).catch(err=>{
  window.ledgerPunchResult='failed';
  punchNotice('请核对打卡结果：'+err.message,10000);
 }).finally(()=>{punching=false;});
 return true;
};
