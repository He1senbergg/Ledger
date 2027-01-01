import {filterValues,setFilterValues} from './mobile-pickers.mjs?v=4';
import {scopeOverviewCurrencies} from './statistics.mjs';
import {isOriginalExpense,isRefundInflow,refundTargetIds,refundEquivalentOf,refundCandidates,refundLinks,refundOverviewRecords,validateRefundChange,compareLedgerRows} from './refunds.mjs';
import {backupLabel,readBackupLabel} from './backup-config.mjs';
import {publishNAV,NAV,sha as validNavSha} from './nav-direct.mjs';
import {createOverviewV6,overviewPage,filterFxAllocationRows} from './overview-v6.mjs';
import {profitScale,amountTextChunks} from './investment-ui.mjs';
import {formatAmountAxis,formatMoney as money} from './chart-metrics.mjs';
import {overviewFxRecords,overviewFxReference,refreshOverviewFx,historicalBalanceRates,readFxArchive,installFxArchive,activeFxArchive,newestFxArchive,needsDailyFx,shouldRequestFx,archiveRate,fxPurchaseLots,fxPurchaseAllocations,validateFxPurchaseChange,fxPurchaseTargetIds,fxPurchaseLaterAllowed} from './overview-fx.mjs';
import {readManualNAV,applyWeBankManual,applyFailedCodeManual} from './manual-valuation.mjs';
import {applyAutoValuation,readAutoValuation,newestAutoValuation,autoReportAsOf,readRowValuations,valuationStatus,valuationDays,valuationLines} from './auto-valuation.mjs';
import {tradeOptions,tradeKind} from './trade-options.mjs';
import {productKey,platformName,checkPrincipal,exchange,productNames,valuationRows} from './products.mjs';
import {localBridgeOrigin,authHeaders,readLedgerEnvelope} from './sync-transport.mjs';
import {portfolio,portfolioBefore,round,buildPlatformValuations,historyChartEvidence} from './investment-engine.mjs';
import {tagCatalog,availableTags,updateTag,toggleTag,changeTags,resolveTags} from './tags.mjs';
import {createLedgerCache} from './data-store.mjs';
import {createFinanceUI,maxFittingMetricFont} from './finance-ui.mjs';
import {providentEntries,splitStockBalances,kindLabel,accountOfAsset,isInvestment,isValuation,normalizeTags,inferTags,tagsOf} from './finance.mjs';
import {balanceHistory} from './history.mjs';
function kindColor(kind){kind=kind.replaceAll('投资','理财');return ({'收入':'kind-income','其它':'kind-income','支出':'kind-expense','-':'kind-transfer','理财支出':'kind-investment','国债支出':'kind-investment','理财余额':'kind-balance','国债余额':'kind-balance'})[kind]||'kind-legacy';}
import {createProjectsUI,mergeProjectMeta,mountRegionFullscreen} from './projects.mjs';
import {convertedBalance} from "./fx.mjs";
import {compareDisplayRows,sameMoveGroup,queueLedgerMove,KINDS,ACCOUNTS,validateLedger,mergePending,visibleRecords,totals,accountBalances,accountKey,canonicalAccountName,currencyBalances,csv,queueRecord,queueRecordBatch,acknowledge,transferParts,queueTransfer,resolveTransferConflict} from './core.mjs';
const $=id=>document.getElementById(id), REPO='He1senbergg/FinanceLedger-Data', PATH='账本软件/账本数据/账本.json';
const blank=()=>({schema:1,records:[],snapshots:[],importReport:{months:[],issues:[]},meta:{}});
let linkedRefundsOnly=false,bulkMode=false,bulkSelection=new Set(),bulkUndo=null,bulkDraft=[],bulkSaving=false;
let db,state={ledger:blank(),pending:[],pendingMeta:{},lastSync:null},localMode=localBridgeOrigin(location),token=sessionStorage.getItem('financeledger-token')||localStorage.getItem('financeledger-token')||'',view='ledger',editing=null,editingRecord=null,pageSize=150,syncTimer,busy=false,saving=false,conflicts=[],writeChain=Promise.resolve();
function escape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,5000);}
function notice(s){$('banner').textContent=s;$('banner').hidden=!s;}
function uid(){return crypto.randomUUID();}
const weekdayFormat=new Intl.DateTimeFormat('zh-CN',{weekday:'long'});
let metricLayoutFrame;
function layoutLedgerMetrics(){
 cancelAnimationFrame(metricLayoutFrame);
 metricLayoutFrame=requestAnimationFrame(()=>{
  const grid=document.querySelector('#labMetrics>.metrics');
  if(!grid||!grid.clientWidth)return;
  const gap=parseFloat(getComputedStyle(grid).columnGap)||0;
  let labelWidth=0;
  grid.querySelectorAll('[data-period-label]').forEach(label=>{
   const prior=label.style.whiteSpace;
   label.style.whiteSpace='nowrap';
   labelWidth=Math.max(labelWidth,label.getBoundingClientRect().width);
   label.style.whiteSpace=prior;
  });
  // Choose columns by the stable labels, not by unusually large amounts.
  // An amount must shrink to its minimum and wrap rather than force new columns.
  const columns=[4,2,1].find(n=>(grid.clientWidth-(n-1)*gap)/n>=labelWidth+28)||1;
  grid.style.gridTemplateColumns=`repeat(${columns},minmax(0,1fr))`;
  grid.dataset.columns=columns;
  const cardWidth=(grid.clientWidth-(columns-1)*gap)/columns;
  const padding=Math.max(12,Math.min(23,(cardWidth-labelWidth-4)/2));
  grid.querySelectorAll('article').forEach(card=>card.style.paddingInline=padding+'px');
  const lines=grid.querySelectorAll('.currency-metric-line');
  let commonFit=Infinity;
  for(const line of lines){
   const style=getComputedStyle(line);
   const min=parseFloat(style.getPropertyValue('--period-min'))||12;
   const max=parseFloat(style.getPropertyValue('--period-max'))||27;
   // Measure an unbreakable clone of the inline amount and currency code.
   // A real <wbr> can still split isolated digit chunks in some browsers even
   // while the parent says nowrap, so the measuring copy omits those breaks.
   const probe=document.createElement('span');
   probe.className='period-metric-probe';
   probe.setAttribute('aria-hidden','true');
   for(const child of line.children)if(child.tagName!=='WBR')probe.append(child.cloneNode(true));
   probe.querySelectorAll('wbr').forEach(wbr=>wbr.remove());
   line.append(probe);
   const fit=maxFittingMetricFont(min,max,size=>{
    line.style.setProperty('--period-fit',size+'px');
    return probe.getBoundingClientRect().width<=line.clientWidth;
   });
   commonFit=Math.min(commonFit,fit);
   probe.remove();
  }
  // All four cards and every currency share the largest size that fits the
  // most demanding line. At the 12px floor only long values may wrap.
  for(const line of lines)line.style.setProperty('--period-fit',commonFit+'px');
 });
}

window.addEventListener('resize',layoutLedgerMetrics);
new ResizeObserver(layoutLedgerMetrics).observe(document.querySelector('#labMetrics>.metrics'));
document.fonts?.ready.then(layoutLedgerMetrics);
const ledgerCache=createLedgerCache();
function all(){return ledgerCache.get(state).records;}
function currentLedger(){return ledgerCache.get(state).ledger;}
let historyRecords,historySnapshots,historyCache=new Map();
function getBalanceHistory(unit='month'){const ledger=currentLedger(),records=all();if(historyRecords!==records||historySnapshots!==ledger.snapshots){historyRecords=records;historySnapshots=ledger.snapshots;historyCache.clear();}if(!historyCache.has(unit))historyCache.set(unit,balanceHistory(ledger,records,unit));return historyCache.get(unit);}
function dayToday(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());}
function dbOpen(){return new Promise((resolve,reject)=>{const r=indexedDB.open('FinanceLedger',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function dbGet(){return new Promise((resolve,reject)=>{const r=db.transaction('state').objectStore('state').get('main');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function persist(update=s=>s){const job=writeChain.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{const tx=db.transaction('state','readwrite'),store=tx.objectStore('state');let next;const request=store.get('main');request.onsuccess=()=>{try{next=typeof update==='function'?update(request.result||state):update;store.put(next,'main');}catch(e){reject(e);tx.abort();}};tx.oncomplete=()=>{state=next;resolve();};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('本地保存被取消'));}));writeChain=job;return job;}
async function jsonFetch(url,options={}){const timeout=AbortSignal.timeout(url==='/api/backup'?240000:30000),signal=options.signal&&AbortSignal.any?AbortSignal.any([options.signal,timeout]):options.signal||timeout;let response;try{response=await fetch(url,{...options,signal});}catch(e){if(e instanceof TypeError)e.retryable=true;throw e;}if(!response.ok){let message;try{message=(await response.json()).error;}catch{}throw syncHttpError(response,message||`请求失败 (${response.status})`);}return response.json();}
function pendingCount(){return state.pending.length+Object.keys(state.pendingMeta).length;}
let syncStage='',syncElapsedTimer,syncClockStart,syncController,syncFeedback='',syncFailures=0,autoSyncPaused=localStorage.getItem('financeledger-auto-sync-paused')==='true';
function setSyncStage(stage){syncStage=stage+'…';syncStatus();}
function syncStatus(message){$('connection').textContent=navigator.onLine?'已连接网络':'离线可记账';$('syncLine').textContent=message||syncStage||syncFeedback||`${state.pending.length?`${state.pending.length} 笔待同步 · `:''}${Object.keys(state.pendingMeta).length?'设置修改待同步 · ':''}${state.lastSync?'上次同步 '+new Date(state.lastSync).toLocaleString('zh-CN',{hour12:false}):'已保存在当前设备'}${localMode?' · Windows 已连接 GitHub':token?' · 已填写 GitHub 令牌':' · 尚未连接 GitHub'}`;}
function monthRange(){const start=$('month').value,end=$('monthEnd').value||start;return {start,end};}
function monthName(m){return m.slice(0,4)+'年'+Number(m.slice(5))+'月';}
function inMonthRange(r){const {start,end}=monthRange();return r.date.slice(0,7)>=start&&r.date.slice(0,7)<=end;}
function filtered(){const {start,end}=monthRange(),currencies=filterValues($('currency')),kinds=filterValues($('kindFilter')),accounts=filterValues($('accountFilter')),tags=filterValues($('tagFilter')),q=$('search').value.trim().toLowerCase(),meta=currentLedger().meta;return all().filter(r=>{const month=r.date.slice(0,7);return month>=start&&month<=end&&(!currencies.length||currencies.includes(r.currency))&&(!kinds.length||kinds.includes(kindLabel(r.kind)))&&(!accounts.length||accounts.includes(r.account))&&(!tags.length||tags.some(tag=>tagsOf(r,meta).includes(tag)))&&(!linkedRefundsOnly||refundTargetIds(r).length>0)&&(!q||[r.category,r.description,r.account,r.kind].join(' ').toLowerCase().includes(q));}).sort(compareDisplayRows);}
function dailyEntries(range){
 const tags=filterValues($('tagFilter')),currencies=filterValues($('currency'));
 if(bulkMode||linkedRefundsOnly||tags.length||(currencies.length&&!currencies.includes('CNY')))return [];
 const kinds=filterValues($('kindFilter')),accounts=filterValues($('accountFilter')).map(kindLabel);
 if(kinds.length&&!kinds.some(k=>['每日估值','投资余额','国债余额'].includes(k)))return [];
 const q=$('search').value.trim().toLowerCase(),meta=currentLedger().meta;
 const manual=[...readManualNAV(meta),...readRowValuations(meta)];
 const days=valuationDays(autoFeed(),manual,range.start,range.end,dayToday());
 return days.flatMap(day=>{
  const items=day.items.filter(x=>{
   const balance=x.product==='bond'?'国债余额':'投资余额';
   return (!kinds.length||kinds.includes('每日估值')||kinds.includes(balance))&&
     (!accounts.length||accounts.includes(balance)||accounts.includes(x.platform));
  });
  if(!items.length)return [];
  const lines=valuationLines({...day,items},effectiveInvestment(day.date)).map(x=>({
   ...x,name:platformName(x.platform)+' · '+(productNames[x.product]||'国债')
  })).filter(x=>!q||['每日估值',x.source,x.name,x.note,x.product==='bond'?'国债余额':'投资余额'].join(' ').toLowerCase().includes(q));
  return lines.length?[{date:day.date,lines}]:[];
 });
}
function valuationHTML(lines,date,open){
 const used=lines.filter(x=>x.value!==null),total=used.reduce((n,x)=>n+Math.round(x.value*100),0)/100;
 const label=[...new Set(lines.map(x=>x.source))].join(' · ')+(autoNAVReadError&&lines.some(x=>x.source==='自动估值')?' · 缓存':'');
 const details=lines.map(x=>`<div><span>${escape(x.name)}<small>${escape([x.source,x.note].filter(Boolean).join(' · '))}</small></span><strong>${x.value===null?'—':escape(money(x.value))}</strong></div>`).join('');
 return `<details class="daily-nav" data-day="${date}" ${open?'open':''}><summary class="row"><span class="row-icon kind-balance" aria-hidden="true">≈</span><div><div class="row-title">每日估值</div><div class="row-note">${label}</div></div><span class="badge">不计收支</span><span class="row-account">${used.length} 组市值</span><span class="amount kind-balance">${used.length?escape(money(total)):'待核对'}</span><span class="row-arrow" aria-hidden="true">›</span></summary><div class="daily-nav-items"><p class="muted small">仅汇总当天采纳的估值，不计入收支或投资净投入。</p>${details}</div></details>`;
}
let drag;
async function moveRow(seen,move,keyboard=false){
 let changed=false;
 try{
  await persist(s=>{
   const next=queueLedgerMove(s,seen,move);
   changed=next!==s;
   return next;
  });
  if(!changed)return;
  render();scheduleSync();
  const source=seen.find(r=>r.id===move.id);
  const scope=source.transferGroup?'整组转账':source.provident?.action==='withdraw'?'两笔公积金流水':'流水';
  toast(scope+(source.date===move.date?'顺序已调整。':'已移至 '+move.date+'。'));
  if(keyboard)$('rows').querySelector(`[data-move="${CSS.escape(move.id)}"]`)?.focus();
 }catch(e){toast(e.message);}
}
function stopRowDrag(){
 if(!drag)return;
 const d=drag;drag=null;
 clearTimeout(d.timer);cancelAnimationFrame(d.frame);
 d.tip?.remove();
 d.mark?.removeAttribute('data-insert');
 for(const el of d.group)el.classList.remove('moving');
 if(d.handle.hasPointerCapture(d.pointer))d.handle.releasePointerCapture(d.pointer);
}
function rowDropPoint(){
 const d=drag;
 d.mark?.removeAttribute('data-insert');
 d.mark=null;d.move=null;
 const el=document.elementFromPoint(d.x,d.y)?.closest('.ledger-row,.day-heading,.daily-nav');
 let hint='移到日期或另一笔流水';
 if(el&&$('rows').contains(el)&&!d.group.includes(el)){
  const targetId=el.querySelector('[data-move]')?.dataset.move;
  const date=el.dataset.day;
  const box=el.getBoundingClientRect();
  const after=targetId?d.y>=box.top+box.height/2:el.classList.contains('daily-nav');
  d.mark=el;
  if(targetId){
   const target=d.seen.find(r=>r.id===targetId);
   if(target.transferGroup||target.provident?.group){
    const peers=d.seen.filter(r=>sameMoveGroup(target,r)).map(r=>r.id);
    const rows=[...$('rows').querySelectorAll('[data-move]')].filter(b=>peers.includes(b.dataset.move));
    d.mark=rows.at(after?-1:0).parentElement;
   }
  }
  d.mark.dataset.insert=(targetId?after:!after)?'after':'before';
  d.move={id:d.handle.dataset.move,date,targetId,after};
  hint=date+' · '+(targetId?(after?'放在下方':'放在上方'):(after?'放在当天末尾':'放在当天开头'));
 }
 d.tip.textContent=d.title+' · '+hint;
 d.tip.style.top=(d.y<76?d.y+28:d.y-58)+'px';
}
function scrollRowDrag(){
 const d=drag;
 if(!d?.tip)return;
 const top=matchMedia('(max-width:760px)').matches?$('sidebar').getBoundingClientRect().bottom:0;
 const delta=d.y<top+44?-10:d.y>innerHeight-44?10:0;
 if(delta){window.scrollBy(0,delta);rowDropPoint();}
 d.frame=requestAnimationFrame(scrollRowDrag);
}
const rowList=$('rows');
rowList.addEventListener('pointerdown',e=>{
 const handle=e.target.closest('[data-move]');
 if(!handle||!e.isPrimary||e.button!==0||drag||bulkMode)return;
 handle.setPointerCapture(e.pointerId);
 const d=drag={handle,pointer:e.pointerId,x:e.clientX,y:e.clientY,group:[],seen:all()};
 d.timer=setTimeout(()=>{
  const source=d.seen.find(r=>r.id===handle.dataset.move);
  const ids=new Set(d.seen.filter(r=>sameMoveGroup(source,r)).map(r=>r.id));
  d.group=[...rowList.querySelectorAll('[data-move]')].filter(b=>ids.has(b.dataset.move)).map(b=>b.parentElement);
  for(const el of d.group)el.classList.add('moving');
  d.title=source.transferGroup?'整组转账':ids.size>1?'整组流水':'移动流水';
  d.tip=document.createElement('div');d.tip.className='ledger-drag-tip';document.body.append(d.tip);
  rowDropPoint();
 },360);
});
rowList.addEventListener('pointermove',e=>{
 if(e.pointerId!==drag?.pointer)return;
 if(!drag.tip){
  if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>8)stopRowDrag();
  return;
 }
 drag.x=e.clientX;drag.y=e.clientY;
 rowDropPoint();
 if(!drag.frame)scrollRowDrag();
});
rowList.addEventListener('pointerup',e=>{
 if(e.pointerId!==drag?.pointer)return;
 const {seen,move}=drag;
 stopRowDrag();
 if(move)void moveRow(seen,move);
});
for(const event of ['pointercancel','lostpointercapture'])rowList.addEventListener(event,e=>{
 if(e.pointerId===drag?.pointer)stopRowDrag();
});
window.addEventListener('blur',stopRowDrag);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopRowDrag();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')stopRowDrag();});
rowList.addEventListener('contextmenu',e=>{if(e.target.closest('[data-move]'))e.preventDefault();});
rowList.addEventListener('keydown',e=>{
 const id=e.target.dataset.move;
 if(!id||!['ArrowUp','ArrowDown'].includes(e.key))return;
 e.preventDefault();
 const seen=all(),source=seen.find(r=>r.id===id),after=e.key==='ArrowDown';
 const visible=filtered(),index=visible.indexOf(source);
 const target=(after?visible.slice(index+1):visible.slice(0,index).reverse()).find(r=>!sameMoveGroup(source,r));
 if(target)void moveRow(seen,{id,date:target.date,targetId:target.id,after},true);
});

function renderLedger(){
 stopRowDrag();
const rs=all(),selected=filterValues($('currency')),multi=selected.length!==1;
 const range=monthRange(),single=range.start===range.end,period=rs.filter(r=>r.date.slice(0,7)>=range.start&&r.date.slice(0,7)<=range.end),periodTotals=new Map;
 const currencies=(selected.length?selected:[...new Set(period.map(r=>r.currency))]).sort((a,b)=>(a==='CNY'?-1:b==='CNY'?1:a.localeCompare(b)));
 const sum=currency=>{if(!periodTotals.has(currency))periodTotals.set(currency,totals(period,currency));return periodTotals.get(currency);};
 document.querySelectorAll('[data-period-label]').forEach(el=>el.textContent=(single?'本月':'期间')+el.dataset.periodLabel);
 for(const k of ['income','expense','net','investment']){$(k).innerHTML=currencies.length?currencies.map(currency=>`<span class="currency-metric-line"><span class="period-metric-value">${amountTextChunks(money(k==='net'?sum(currency).income-sum(currency).expense:sum(currency)[k],currency,multi?'narrowSymbol':'symbol')).map(chunk=>`<bdi class="investment-amount-chunk">${escape(chunk)}</bdi>`).join('<wbr>')}</span>${multi?`<wbr><small>${currency}</small>`:''}</span>`).join(''):'—';$(k).classList.toggle('all-currency-sum',multi);}
 $('labCashFlow').textContent=currencies.map(c=>money(sum(c).net,c)).join(' / ')||'—';layoutLedgerMetrics();
 renderFilterOptions();const list=filtered();const visibleIds=new Set(list.map(r=>r.id));bulkSelection=new Set([...bulkSelection].filter(id=>visibleIds.has(id)));renderBulkToolbar();
 const days=dailyEntries(range),openDays=new Set([...$('rows').querySelectorAll('details[open]')].map(el=>el.dataset.day));
 const display=days.length?[...list,...days].sort(compareDisplayRows):list;
 const monthDays=new Map();
 for(const {date} of days){const m=date.slice(0,7);monthDays.set(m,(monthDays.get(m)||0)+1);}
 const countLabel=(n,d)=>[n||!d?n.toLocaleString()+' 笔':'',d?d+' 天估值':''].filter(Boolean).join(' · ');
 const legacy=currencies.filter(c=>sum(c).legacyNet).map(c=>money(sum(c).legacyNet,c)).join(' / ');
 $('count').textContent=`${countLabel(list.length,days.length)}${legacy?' · 历史净流出 '+legacy:''}`;$('listTitle').textContent=single?monthName(range.start)+'流水':monthName(range.start)+'—'+monthName(range.end)+'流水';
 const meta=currentLedger().meta,pendingIds=new Set(state.pending.map(op=>op.record.id));
 const dayCounts=new Map,monthCounts=new Map,dayMoney=new Map;for(const r of list){dayCounts.set(r.date,(dayCounts.get(r.date)||0)+1);if(['支出','收入','其它'].includes(r.kind)){const ds=dayMoney.get(r.date)||{};const line=ds[r.currency]||{inc:0,out:0};if(r.kind==='支出')line.out+=Math.round(r.amount*100);else line.inc-=Math.round(r.amount*100);ds[r.currency]=line;dayMoney.set(r.date,ds);}const month=r.date.slice(0,7);monthCounts.set(month,(monthCounts.get(month)||0)+1);}let html='',day='',groupMonth='';for(const r of display.slice(0,pageSize)){
  const recordMonth=r.date.slice(0,7);if(!single&&recordMonth!==groupMonth){groupMonth=recordMonth;html+=`<div class="month-heading"><h3>${monthName(recordMonth)}流水</h3><span>${countLabel(monthCounts.get(recordMonth)||0,monthDays.get(recordMonth))}</span></div>`;}
  if(r.date!==day){day=r.date;html+=`<div class="day-heading" data-day="${day}"><span>${escape(day)} · ${weekdayFormat.format(new Date(day+'T12:00:00'))}</span><span class="lab-day-sum">${Object.entries(dayMoney.get(day)||{}).map(([c,v])=>[v.inc?'收 '+money(v.inc/100,c):'',v.out?'支 '+money(v.out/100,c):''].filter(Boolean).join(' · ')).filter(Boolean).join(' / ')||(dayCounts.has(day)?dayCounts.get(day)+' 笔':'估值记录')}</span></div>`;}
  if(!r.id&&r.lines){html+=valuationHTML(r.lines,day,openDays.has(day));continue;}
  const tags=tagsOf(r,meta),snapshot=isValuation(r),label=snapshot?money(r.amount,r.currency):(r.amount<0?'+':'−')+money(Math.abs(r.amount),r.currency);
  if(!bulkMode)html+=`<div class="ledger-row" data-day="${day}"><button type="button" class="row-grip" data-move="${escape(r.id)}" aria-label="移动${escape(r.category||r.description||'流水')}，长按拖动或按上下方向键" title="长按拖动，或用上下方向键移动"></button>`;
  html+=`<div class="row ${bulkMode?'bulk-selectable':''} ${bulkMode&&bulkSelection.has(r.id)?'bulk-selected':''}" tabindex="0" role="button" ${bulkMode?`aria-pressed="${bulkSelection.has(r.id)}"`:""} data-id="${escape(r.id)}" aria-label="${bulkMode?'选择':'编辑'} ${escape(r.category||r.description)} ${escape(label)}"><div class="row-icon ${kindColor(r.kind)}">${bulkMode?(bulkSelection.has(r.id)?'☑':'☐'):r.kind==='收入'?'↙':snapshot?'≈':r.kind.includes('支出')?'↗':'·'}</div><div><div class="row-title">${escape(r.category||r.description||'未填写事项')}</div><div class="row-note">${escape(r.description||r.account)}${tags.length?'<span class="record-tags">'+tags.map(t=>'<i>'+escape(t)+'</i>').join('')+'</span>':''}${r.tagSource&&!r.tagSource.reviewed&&r.tags?.length?' · 自动标签，可编辑':''}${refundTargetIds(r).length?' · 已关联 '+refundTargetIds(r).length+' 笔原支出':''}${pendingIds.has(r.id)?' · 待同步':''}</div></div><span class="badge">${escape(r.kind==='-'?'账户往来':kindLabel(r.kind))}</span><span class="row-account">${escape(r.account)}</span><div class="amount ${kindColor(r.kind)}">${escape(label)}</div><span class="row-arrow">›</span></div>`;
  if(!bulkMode)html+='</div>';
 }
 $('rows').innerHTML=html||'<div class="empty">这个月份还没有匹配的记录。点「记一笔」开始。</div>';$('more').hidden=display.length<=pageSize;
}
const backupFiles=['账本.json','自动估值.json','历史汇率.json','auto-fund-holdings.json','账本.xlsx','流水.csv'];
function backupSummary(completed){
 const files=Array.isArray(completed.files)?completed.files:[];
 const missing=backupFiles.filter(name=>!files.includes(name));
 if(missing.length)return files.length+' 个文件 · 缺少 '+missing.map(name=>name==='auto-fund-holdings.json'?'基金持仓配置':name.replace('.json','')).join('、');
 return files.length+' 个文件'+(backupFiles.every(name=>completed.sha256?.[name])?' · 已校验':'');
}
function render(){const started=performance.now();syncStatus();if(view==='ledger')renderLedger();else if(view==='overview'){renderOverview();}else if(view==='investments')renderInvestments();else if(view==='accounts')renderAccounts();else if(view==='planning')renderPlanning();else if(view==='import')renderImport();else if(view==='projects')projectsUI.render();renderConflicts();
 const completed=state.ledger.meta?.backupCompleted,request=state.ledger.meta?.backupRequest;$('backupStatus').textContent=state.pendingMeta.backupRequest?'备份请求保存在本机，等待同步。':completed?`上次备份：${new Date(completed.at).toLocaleString('zh-CN')} · ${backupSummary(completed)}${request&&request.id!==completed.id?' · 有请求等待 Windows 执行':''}`:request?'备份请求已同步，等待 Windows 执行。':'尚未备份。';
if(performance.getEntriesByName('render:'+view).length>=40)performance.clearMeasures('render:'+view);document.documentElement.dataset.renderMs=(performance.now()-started).toFixed(2);document.documentElement.dataset.renderView=view;performance.measure('render:'+view,{start:started,end:performance.now()});}
let overviewV6,overviewFxCache;
function renderOverview(){
 const records=all(),meta=currentLedger().meta||{},selected=filterValues($('statsCurrency')),allCurrency=selected.length!==1,currency=allCurrency?'CNY':selected[0];
 if(!overviewFxCache||overviewFxCache.source!==records||overviewFxCache.meta!==meta){
  const resolution=refundLinks(records),fx=overviewFxRecords(records,meta,overviewFxReference);
  overviewFxCache={source:records,meta,statRecords:refundOverviewRecords(records,meta,resolution),fx:{...fx,rawMissing:fx.missing,records:refundOverviewRecords(fx.records,meta,resolution,{convertedView:true}),missing:refundOverviewRecords(fx.missing,meta,resolution,{convertedView:true})},invalid:resolution.invalid.size};
 }
 const {invalid}=overviewFxCache;
 const {records:statRecords,fx}=scopeOverviewCurrencies(overviewFxCache.statRecords,overviewFxCache.fx,selected.length>1?selected:[]);
 $('refundOverviewWarning').hidden=!invalid;
 $('refundOverviewWarning').textContent=invalid?'有 '+invalid+' 笔退款关联失效，暂按原流水统计；请在编辑流水中重新选择或取消关联。':'';
 financeUI.statistics(overviewFxCache.statRecords,meta,overviewFxCache.fx);
 const info=$('overviewFxArchiveStatus');if(info)info.textContent=fxArchiveLabel()+' · 归档参考 '+fx.referenceCounts.archive+' 笔，公开备选参考 '+fx.referenceCounts.fallback+' 笔';
 overviewV6??=createOverviewV6({$,money,escape,table});
 renderFxAllocationOverview(records,overviewFxCache.fx,allCurrency);
 const notice=$('overviewFxIssues');
 notice.hidden=!allCurrency||!fx.missing.length;
 const list=$('overviewFxMissing');list.replaceChildren();
 if(!notice.hidden)for(const r of fx.rawMissing){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=r.date+' · '+r.currency+' · '+(r.category||'流水');b.onclick=()=>openEditor(r.id);const li=document.createElement('li');li.append(b);list.append(li);}
 overviewV6.render(allCurrency?(fx.missing.length?[]:fx.records):statRecords,currency,{allCurrency,latest:overviewToLatest,missing:allCurrency?fx.missing.length:0});
 overviewToLatest=false;
 if(allCurrency)void refreshHistoryRates();
}

// Keep this independent of the upper tag/date statistics, like investment history.
let fxAllocationSource=null,fxAllocationIndex=[],fxAllocationPageNumber=1,fxAllocationTimer=null;
function renderFxAllocationOverview(records,fx,allCurrency){
 const summary=$('fxAllocationOverview');summary.hidden=!allCurrency||!fx.fxPurchaseLinks.size;
 if(fxAllocationSource!==fx){
  fxAllocationSource=fx;const byId=new Map(records.map(r=>[r.id,r])),converted=new Map(fx.records.map(r=>[r.id,r._overviewOriginal]));
  fxAllocationIndex=[...fx.fxPurchaseLinks].map(([id,link])=>{const record=byId.get(id);if(!record)return null;const original=converted.get(id),allocationText=link.allocations.map(a=>a.date+' · '+money(a.foreign/100,record.currency)+' → '+money(a.cny/100));
   const search=[record.date,record.category,record.description,record.account,record.currency,record.amount,money(record.amount,record.currency),money(link.cny/100),...allocationText,...link.allocations.map(a=>a.foreign/100),link.unallocated?'未分配':'',link.invalidIds.length?'关联失效':''].join(' ');
   return {record,link,original,allocationText,search};}).filter(Boolean).sort((a,b)=>compareLedgerRows(a.record,b.record));
 }
 renderFxAllocationPage();
}
function renderFxAllocationPage(){
 const summary=$('fxAllocationOverview');if(summary.hidden||!summary.open)return;
 const filtered=filterFxAllocationRows(fxAllocationIndex,{from:$('fxAllocationFrom').value,to:$('fxAllocationTo').value,search:$('fxAllocationSearch').value});
 const page=overviewPage(filtered||[],fxAllocationPageNumber,100);fxAllocationPageNumber=page.page;
 $('fxAllocationCount').textContent=filtered?`共 ${page.total.toLocaleString()} 笔 · ${page.total?`第 ${page.offset+1}—${page.offset+page.rows.length} 笔 · `:''}每页100笔`:'开始日期不能晚于结束日期。';
 for(const id of ['fxAllocationPrev','fxAllocationPrevBottom'])$(id).disabled=page.page<=1;
 for(const id of ['fxAllocationNext','fxAllocationNextBottom'])$(id).disabled=page.page>=page.pages;
 const picker=$('fxAllocationPage');picker.disabled=!page.total;if(picker.options.length!==page.pages)picker.innerHTML=Array.from({length:page.pages},(_,i)=>`<option value="${i+1}">第 ${i+1} / ${page.pages} 页</option>`).join('');picker.value=String(page.page);$('fxAllocationPageBottom').textContent=`第 ${page.page} / ${page.pages} 页`;
 $('fxAllocationRows').innerHTML=!filtered?'<p class="notice">请调整日期区间。</p>':page.rows.map(({record:r,link:x,original:y,allocationText})=>{
  const converted=Number.isFinite(y?.rate)?money(Math.round(r.amount*y.rate*100)/100):money(x.cny/100);
  const details=[...allocationText.map(text=>`<span>${escape(text)}</span>`),x.unallocated?`<span>未分配 ${escape(money(x.unallocated/100,r.currency))}（普通汇率规则）</span>`:'',x.invalidIds.length?'<span class="fx-allocation-warning">关联已失效，请核对</span>':'',Number.isFinite(y?.rate)?`<span>综合 1 ${escape(r.currency)} ≈ ${y.rate.toFixed(5)} CNY</span>`:'<span>仅显示已分配购汇成本</span>'].filter(Boolean).join('');
  return `<button type="button" class="investment-event secondary fx-allocation-record" data-fx-allocation-id="${escape(r.id)}"><span class="investment-event-title">${escape(r.date)} · ${escape(r.category||r.description||'支出')}</span><strong>${escape(converted)}</strong><small class="investment-event-meta">${escape([r.description,r.account,r.currency,money(r.amount,r.currency)].filter(Boolean).join(' · '))}</small><small class="fx-allocation-detail">${details}</small></button>`;
 }).join('')||'<p class="empty">没有匹配的购汇关联记录。可调整日期或清空搜索。</p>';
}
function resetFxAllocationPage(){clearTimeout(fxAllocationTimer);fxAllocationPageNumber=1;renderFxAllocationPage();}
function turnFxAllocationPage(page){clearTimeout(fxAllocationTimer);fxAllocationPageNumber=page;renderFxAllocationPage();$('fxAllocationOverview').scrollIntoView({block:'start',behavior:'auto'});}
$('fxAllocationOverview').addEventListener('toggle',renderFxAllocationPage);
for(const id of ['fxAllocationFrom','fxAllocationTo'])$(id).onchange=resetFxAllocationPage;
$('fxAllocationSearch').oninput=()=>{clearTimeout(fxAllocationTimer);fxAllocationTimer=setTimeout(resetFxAllocationPage,150);};
$('fxAllocationSearch').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();resetFxAllocationPage();}};
$('fxAllocationReset').onclick=()=>{$('fxAllocationFrom').value=$('fxAllocationTo').value=$('fxAllocationSearch').value='';resetFxAllocationPage();};
for(const id of ['fxAllocationPrev','fxAllocationPrevBottom'])$(id).onclick=()=>turnFxAllocationPage(fxAllocationPageNumber-1);
for(const id of ['fxAllocationNext','fxAllocationNextBottom'])$(id).onclick=()=>turnFxAllocationPage(fxAllocationPageNumber+1);
$('fxAllocationPage').onchange=()=>turnFxAllocationPage(Number($('fxAllocationPage').value));
$('fxAllocationRows').onclick=ev=>{const b=ev.target.closest('[data-fx-allocation-id]');if(b)openEditor(b.dataset.fxAllocationId);};
mountRegionFullscreen({heading:$('tagMonths').previousElementSibling,content:$('tagMonths'),title:'区间内各月收支'});
mountRegionFullscreen({heading:$('dailyDetailHeader'),content:$('dailyDetailRows'),title:'收支流水明细',onClose:()=>$('dailyDetailRows').dispatchEvent(new Event('daily-detail-restore'))});

$('overviewFxRetry').onclick=async()=>{const b=$('overviewFxRetry');b.disabled=true;try{const changed=await refreshHistoryRates(true);overviewFxCache=null;renderOverview();if(!changed)toast('未取得新的汇率归档，可稍后重试。');}finally{b.disabled=false;}};
let fxArchiveToken=null,fxArchiveRequest=null,fxArchiveChecked=0,fxArchiveCheckedDay='',fxArchiveCheckedPhase='',fxArchiveCached=false,fxArchiveError='';
const FX_ARCHIVE_PATH='账本软件/账本数据/历史汇率.json';
const fxArchiveURL=()=>`https://api.github.com/repos/${REPO}/contents/${FX_ARCHIVE_PATH.split('/').map(encodeURIComponent).join('/')}`;
function fxArchiveLabel(){const data=activeFxArchive(),check=data?.lastCheck;return data?'历史汇率归档（Frankfurter / CFETS）截至 '+data.asOf+(check?.day===dayToday()&&check.state==='failed'?'（今日获取失败）':'')+(fxArchiveCached?'（本机缓存）':''):'归档未读取，使用公开备选参考汇率（非成交价）';}
function balanceQuotes(bs,date){return historicalBalanceRates(currencyBalances(bs),date,overviewFxReference);}
function refreshFxViews(){overviewFxCache=null;if(view==='overview')renderOverview();else if(view==='accounts')renderAccounts();else if(view==='planning')renderPlanning(false);else if(view==='investments')renderInvestments(false);}
async function fxArchiveCache(active,incoming=null){
 try{
  const cacheKey='fx-archive:'+await navDigest(REPO+'\n'+active);
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('state',incoming?'readwrite':'readonly'),store=tx.objectStore('state'),req=store.get(cacheKey);
   let result=null;
   req.onsuccess=()=>{try{const prior=readFxArchive(req.result);result=newestFxArchive(prior?.asOf<=dayToday()?prior:null,incoming);if(incoming&&result===incoming)store.put(result,cacheKey);}catch(e){reject(e);tx.abort();}};
   tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
 }catch{return incoming;}
}
async function refreshHistoryRates(force=false){
 const active=token, switched=fxArchiveToken!==active,today=dayToday(),phase=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',hourCycle:'h23'}).format(new Date()))<10?'early':'daytime';
 if(switched){fxArchiveToken=active;fxArchiveChecked=0;fxArchiveCheckedDay='';fxArchiveCheckedPhase='';fxArchiveRequest=null;fxArchiveCached=false;fxArchiveError='';installFxArchive(null);overviewFxCache=null;}
 if(fxArchiveRequest||(!switched&&!force&&fxArchiveCheckedDay===today&&fxArchiveCheckedPhase===phase&&Date.now()-fxArchiveChecked<5*60_000))return false;
 const request={};fxArchiveRequest=request;fxArchiveChecked=Date.now();fxArchiveCheckedDay=today;fxArchiveCheckedPhase=phase;fxArchiveError='';
 const stillActive=()=>active===token&&fxArchiveRequest===request&&today===dayToday();
 let changed=false;
 async function useCache(value,remote=false){
  if(!stillActive()||!value||value.asOf>today)return;
  // Never replace a newer snapshot with an older response.
  const stored=await fxArchiveCache(active,value);if(!stillActive())return;
  const next=stored||value;
  installFxArchive(next);fxArchiveCached=!remote||next!==value;changed=true;
 }
 try{
  if(!localMode&&!active){
   changed=await refreshOverviewFx(today,{force});
   return changed;
  }
  if(switched){
   const cached=await fxArchiveCache(active);if(!stillActive())return false;
   if(cached&&cached.asOf<=today){installFxArchive(cached);fxArchiveCached=true;changed=true;refreshFxViews();}
  }
  if(!navigator.onLine){fxArchiveCached=!!activeFxArchive();return changed;}
  const options={credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)};
  const headers=localMode?{}:authHeaders(active);
  async function read(){
   if(!stillActive())throw Error('连接或日期已变化');
   if(localMode){
    const archive=readFxArchive(await jsonFetch('/api/fx-archive'));
    if(!archive||archive.asOf>today||archive.source!=='Frankfurter / CFETS')throw Error('无效的本机汇率归档');
    return {archive};
   }
   const response=await fetch(fxArchiveURL()+'?ref=main',{...options,signal:AbortSignal.timeout(15000),headers});
   if(!response.ok)throw Error('读取云端归档失败');
   const meta=await response.json();
   if(meta?.type!=='file'||!validNavSha(meta.sha)||!Number.isInteger(meta.size)||meta.size>20_000_000)throw Error('无效云端归档版本');
   let body;
   if(meta.encoding==='base64'&&meta.content)body=decode(meta.content);
   else{
    const raw=await fetch(`https://api.github.com/repos/${REPO}/git/blobs/${meta.sha}`,{...options,signal:AbortSignal.timeout(15000),headers:{...headers,Accept:'application/vnd.github.raw+json'}});
    if(!raw.ok)throw Error('下载云端归档失败');body=await raw.text();
   }
   if(body.length>20_000_000)throw Error('汇率归档过大');
   const archive=readFxArchive(JSON.parse(body));
   if(!archive||archive.asOf>today||archive.source!=='Frankfurter / CFETS')throw Error('无效或未来日期的云端归档');
   return {archive,sha:meta.sha};
  }
  // The browser never writes the archive or requests fund valuation.
  // Contents:write is already required for ledger sync and repository_dispatch.
  const first=await read();if(!stillActive())return false;
  await useCache(first.archive,true);
  if(!localMode&&needsDailyFx(today,first.archive,phase)){
   const key='fx-dispatch:'+await navDigest(REPO+'\n'+active);
   let last=null;try{last=JSON.parse(localStorage.getItem(key)||'null');}catch{}
   if(shouldRequestFx(today,first.archive,last,Date.now(),10*60_000,phase)){
    const now=Date.now();try{localStorage.setItem(key,JSON.stringify({day:today,at:now,phase}));}catch{}
    if(!stillActive())return false;
    const response=await fetch(`https://api.github.com/repos/${REPO}/dispatches`,{...options,signal:AbortSignal.timeout(15000),method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({event_type:'financeledger-fx-request',client_payload:{date:today}})});
    if(!response.ok){fxArchiveError='汇率任务未触发，沿用最近有效汇率';return changed;}
   }
   fxArchiveError='等待汇率任务，暂用最近有效汇率';refreshFxViews();
   // Only read while waiting; no extra provider or valuation calls.
   for(const delay of [5,10,20,30,45]){
    await new Promise(resolve=>setTimeout(resolve,delay*1000));
    if(!stillActive()||!navigator.onLine)return changed;
    const next=await read();await useCache(next.archive,true);
    const check=next.archive.lastCheck;
    if(check?.day===today&&check.state==='failed'&&check.phase===phase&&check.checkedAt!==first.archive.lastCheck?.checkedAt){fxArchiveError='今日汇率任务获取失败，沿用最近有效汇率';break;}
    if(!needsDailyFx(today,next.archive,phase)){fxArchiveError='';break;}
   }
   if(fxArchiveError==='等待汇率任务，暂用最近有效汇率')fxArchiveError='汇率任务尚未完成，可稍后刷新';
  }
 }catch(e){
  if(localMode&&stillActive()&&!activeFxArchive())changed=await refreshOverviewFx(today,{force});
  if(stillActive()){fxArchiveCached=!!activeFxArchive();fxArchiveError=activeFxArchive()?'归档更新未完成，沿用最近有效汇率':'归档暂不可用';}
 }finally{
  if(fxArchiveRequest===request){fxArchiveRequest=null;if(changed||view==='accounts'||view==='planning'||view==='overview')refreshFxViews();}
 }
 return changed;
}
function historicalPoint(p,current=false){
 const balances=currencyBalances(p.balances),quotes=historicalBalanceRates(balances,current?dayToday():p.date,overviewFxReference);
 return {...p,...convertedBalance(balances,quotes.rates),rateDates:[...new Set(balances.filter(b=>b.currency!=='CNY'&&b.amount!==0).map(b=>quotes.dates?.[b.currency]).filter(Boolean))]};
}
let autoNAV=null, autoNAVToken='', autoNAVPending=null, autoNAVChecked=0, autoNAVReadError=false,autoNAVCached=false;
const shanghaiDate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const autoFeed=()=>autoNAVToken===token?autoNAV:null;
function dateValuationStatus(date){
 const data=autoReportAsOf(autoFeed(),date);
 const status=valuationStatus(data,{today:date,readError:autoNAVReadError});
 const estimate=data?.asOf===date?effectiveInvestment(date):null;
 const pending=estimate?.reconciliation?.filter(x=>x.asOf===date)||[];
 if(data?.asOf===date){const applied=estimate?.applied?.filter(x=>x.asOf===date)||[],good=applied.filter(x=>!x.failedCodes?.length);status.detail+=' · 已采纳 '+good.length+' 组（含沿用旧净值）';if(status.state==='ok')status.title='日报完成';}
 if(data&&pending.length){status.title=status.state==='failed'?'部分抓取失败／待核对':'日报完成 · 待核对';status.detail+=' · '+pending.length+' 组未采纳（见下方）';if(status.state==='ok')status.state='pending';}
 if(data&&autoNAVCached)status.detail+=' · 显示本机缓存';
 return status;
}
function baseBalancesAsOf(date){return accountBalances(currentLedger(),all(),date.slice(0,7),date);}
let projectionInput=null,projectionMemo=new WeakMap();
function projectionFor(records){
 const ledger=currentLedger(),data=autoFeed(),today=dayToday(),pending=state.pendingMeta;
 if(!projectionInput||projectionInput.ledger!==ledger||projectionInput.data!==data||projectionInput.today!==today||projectionInput.pending!==pending){
  projectionInput={ledger,data,today,pending};projectionMemo=new WeakMap();
 }
 let project=projectionMemo.get(records);
 if(project)return project;
 const allMeta={...ledger.meta,...pending},manual=readManualNAV(allMeta),manualRows=readRowValuations(allMeta);
 const cache=new Map(),tradeRows=records.filter(r=>!r.deleted&&isInvestment(r)&&!isValuation(r));
 project=(date,base)=>{
  const prior=cache.get(date);if(prior)return prior;
  const report=autoReportAsOf(data,date);
  const hasManual=manual.some(x=>x.asOf<=date)||manualRows.some(x=>x.asOf<=date);
  if(base&&!report&&!hasManual)return {portfolio:base};
  base??=portfolio(records,date);
  const balances=baseBalancesAsOf(date);
  const changed=(platform,market,product,holdingsDate)=>tradeRows.some(r=>
   r.date>=holdingsDate&&r.date<=date&&r.investment?.platform===platform&&(!r.investment?.product||r.investment.product===product));
  const bank=applyWeBankManual(base,balances,manual,{date,today:date});
  const feed=applyFailedCodeManual(report,manual);
  const result=applyAutoValuation(bank.portfolio,bank.balances,feed.report,{date,today,changed,manualRows});
  const projected={...result,manualApplied:bank.manualApplied,failedManualApplied:feed.applied};
  cache.set(date,projected);
  return projected;
 };
 projectionMemo.set(records,project);
 return project;
}
function effectiveInvestment(date){return projectionFor(all())(date);}
function historyProjection(records){
 const project=projectionFor(records);
 const forHistory=(base,date)=>{
  const estimate=project(date,base);
  const manual=[...(estimate.rowManualApplied||[]),...(estimate.manualApplied||[])];
  const auto=(estimate.applied||[]).filter(q=>!q.failedCodes?.length);
  return {...estimate.portfolio,chartCoverage:[...manual,...auto]};
 };
 const feed=autoFeed(),meta={...currentLedger().meta,...state.pendingMeta};
 forHistory.chartEvidence=historyChartEvidence(records,meta.historyChartEvidence);
 forHistory.observationDates=[feed?.asOf,...Object.keys(feed?.history||{}),
  ...readManualNAV(meta).map(x=>x.asOf),...readRowValuations(meta).map(x=>x.asOf)].filter(Boolean);
 return forHistory;
}
function valuationReport(date){
 const a=autoReportAsOf(autoFeed(),date);
 return a?.asOf===date?a:null;
}
async function saveRowValuations(date,rows){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>dayToday()||!rows.length)throw Error('没有可保存的估值。');
 const allowed=new Set(valuationRows(portfolio(all(),date).productPositions).map(r=>r.platform+'|'+(r.product||'bond')));
 const patch={},saved=new Set(),now=new Date().toISOString();
 for(const r of rows){
  const product=r.product||'bond',key=r.platform+'|'+product,value=Number(r.value);
  if(!allowed.has(key)||saved.has(key)||r.value===''||!Number.isFinite(value)||value<0||value>1e12)throw Error('请填写有效的非负持仓市值。');
  saved.add(key);
  patch['nav-row:'+crypto.randomUUID()]={schema:1,platform:r.platform,product,asOf:date,value:round(value),updatedAt:now};
 }
 await persist(s=>({...s,pendingMeta:{...s.pendingMeta,...patch}}));
 scheduleSync();render();
}
function balancesAsOf(date){return effectiveInvestment(date).balances;}
function accountDetailBalances(balances,date){
 const groups=new Map();
 for(const balance of splitStockBalances(balances,effectiveInvestment(date).portfolio)){
  const name=balance.account,group=groups.get(name)||[];
  group.push(balance);groups.set(name,group);
 }
 return [...groups.values()].flat();
}
function investmentAssetTotal(date){
 const balances=balancesAsOf(date);
 return balances.length?convertedBalance(currencyBalances(balances),balanceQuotes(balances,date).rates).amount:null;
}
function renderAccounts(){
 const today=dayToday(),date=accountAsOf||today;
 const input=$('balanceDate');
 if(input){
  const firstMonth=getBalanceHistory('month')[0]?.month;
  input.min=firstMonth?firstMonth+'-01':'';
  input.max=today;
  input.value=date;
 }
 const bs=balancesAsOf(date);
 $('accountTitle').textContent='账户余额';
 const names={CNY:'人民币',USD:'美元',JPY:'日元',GBP:'英镑',HKD:'港币',EUR:'欧元'};$('currencySummary').hidden=!bs.length;void refreshHistoryRates();renderConvertedBalance(bs,date);$('currencyBalances').innerHTML=currencyBalances(bs).map(b=>`<div class="currency-card"><span>${escape(names[b.currency]||b.currency)}总余额 <small>${escape(b.currency)}</small></span><strong>${b.amount===null?'余额未知':escape(money(b.amount,b.currency))}</strong>${['USD','JPY'].includes(b.currency)?`<div class="currency-cny" data-currency-cny="${escape(b.currency)}">待汇率</div>`:''}<small>${b.accounts} 个账户合计 · 占比 <b data-currency-share="${escape(b.currency)}">待汇率</b>${b.currency==='CNY'?' · 含投资及国债余额':''}</small></div>`).join('');const details=accountDetailBalances(bs,date);$('balances').innerHTML=details.length?details.map(b=>`<div class="account-line"><span class="account-name">${escape(kindLabel(b.account))}</span><strong class="account-amount">${b.amount===null?'余额未知':escape(money(b.amount,b.currency,'narrowSymbol'))}</strong><small class="account-source">${escape(b.currency)}</small><span class="account-share" data-account-share="${escape(accountKey(b.account,b.currency))}">待汇率</span></div>`).join(''):'<p class="muted">该月份原始记录没有可用的期初余额。流水仍可编辑。</p>';renderBalanceShares(bs,details,date);renderBalanceTrend();financeUI.accounts(details,balanceQuotes(bs,date).rates);}
function table(headers,rows,numeric=false){return `<div class="table-wrap"><table><thead><tr>${headers.map((h,i)=>`<th class="${numeric&&i?'number':''}">${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((v,i)=>`<td class="${numeric&&i?'number':''}">${escape(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
function renderImport(){const report=state.ledger.importReport||{months:[],issues:[]};$('importSummary').textContent=`已提取 ${state.ledger.records.filter(r=>r.source).length.toLocaleString()} 笔历史记录，覆盖 ${report.months.length} 个月。原始正负号和来源位置均保留。`;const resolved=state.ledger.meta?.resolvedIssues??[];$('issues').innerHTML=report.issues.filter(i=>!resolved.includes(`${i.file}|${i.sheet}|${i.row}|${i.reason}`)).map(i=>{const record=all().find(r=>r.source?.file===i.file&&r.source?.sheet===i.sheet&&r.source?.row===i.row);return `<div class="issue">${record?`<button class="secondary" data-issue-id="${escape(record.id)}">编辑核对</button>`:''}<strong>${escape(i.reason)}</strong><br>${escape(i.file)} / ${escape(i.sheet)} / 第 ${i.row} 行<br>${escape(i.date||i.value||[i.category,i.description].filter(Boolean).join(' · '))}${!record?' · 原件保留，未生成金额流水':''}</div>`;}).join('')||'<p class="muted">没有待核对事项。</p>';$('importMonths').innerHTML=table(['月份','来源','结构','流水笔数','待核对'],report.months.map(m=>[m.month,m.file,m.layout,m.count,m.unresolved]));}
let balanceTrendToLatest=true,overviewToLatest=true,selectedBalancePoint=null,accountAsOf=null;
const VIEW_STORAGE_KEY='financeledger-active-view';
const VIEW_NAMES=['ledger','overview','accounts','investments','planning','projects','import','settings'];
// One cancel control, moved to the appropriate existing region only when the layout changes.
const compactSyncLayout=matchMedia('(max-width: 760px)');
function positionCancelSync(){
 const button=$('cancelSync');
 const target=compactSyncLayout.matches?(view==='ledger'?$('labHomeActions'):$('sync').parentElement):$('syncLine').parentElement;
 if(button.parentElement!==target)target.append(button);
}
compactSyncLayout.addEventListener('change',positionCancelSync);

function setView(v){if(!VIEW_NAMES.includes(v))v='ledger';sessionStorage.setItem(VIEW_STORAGE_KEY,v);if(v==='accounts'){balanceTrendToLatest=true;selectedBalancePoint=null;accountAsOf=null;$('balanceTrendDetail').hidden=true;}if(v==='overview')overviewToLatest=true;view=v;positionCancelSync();for(const n of VIEW_NAMES)$(n+'View').hidden=n!==v;document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.view===v));$('pageTitle').textContent={ledger:'流水账本',overview:'收支概览',accounts:'账户余额',investments:'投资收益',planning:'资产规划',projects:'大项支出',import:'历史导入',settings:'同步与备份'}[v];$('subtitle').textContent={ledger:'每一笔，都有来处。',overview:'看清每个月的进与出。',accounts:'钱在哪里，一目了然。',investments:'本金、持仓与回款，一起算清。',planning:'资产里程碑与财富动态平衡。',projects:'把一件事的费用，完整算清楚。',import:'把旧账接进来，保留每一处来源。',settings:'同一份账本，三个设备。'}[v];render();if(v==='ledger')void refreshAutoNAV();delete document.documentElement.dataset.financeRestoring;}
let labTagKind=null;
// This value is an editor control, never a persisted ledger kind.
const editorTrade='investment-record';
const editorKind=kind=>isInvestment({kind})||isValuation({kind})?editorTrade:kindLabel(kind);
const oldTradeAction=r=>r?.investment?.action||(r&&isValuation(r)?'valuation':r?.amount<0?'sell':'buy');
const labTagOptional=new Set([editorTrade,'历史净额']);
function syncEditorTags(kind){
 const key=kindLabel(kind),optional=labTagOptional.has(key),region=$('labRecordTags'),summary=$('labRecordTagsSummary');
 if(labTagKind!==key){region.open=!optional;labTagKind=key;}
 summary.hidden=!optional;
 const count=normalizeTags($('recordForm').elements.tags.value).length;
 $('labTagCount').textContent=count?' · 已有 '+count+' 个':'';
}
let refundSelected=new Set(),fxSelected=new Set();
function refundDraft(){
 const f=$('recordForm').elements,kind=f.kind.value;
 return {id:editingRecord?.id||'__refund_draft__',kind,date:f.date.value,currency:f.currency.value,source:editingRecord?.source,orderAt:editingRecord?.orderAt||editingRecord?.updatedAt||new Date().toISOString(),amount:f.amount.value===''?0:Math.round(Number(f.amount.value)*100)/100*(kind==='收入'?-1:1)};
}
function refreshRefundLink(){
 const draft=refundDraft(),box=$('refundLinkFields'),list=$('refundOriginal');
 const eligible=isRefundInflow(draft);
 box.hidden=!eligible;
 if(!eligible)return;
 const records=all(),selected=[...refundSelected],{rows,total,linkedCounts,invalidSelected}=refundCandidates(records,draft,{query:$('refundSearch').value,selected,includeLater:$('refundIncludeLater').checked,includeOtherCurrencies:$('refundIncludeOtherCurrencies').checked});
 const selectedRows=selected.map(id=>records.find(r=>r.id===id)).filter(Boolean);
 const crossRows=selectedRows.filter(r=>r.currency!==draft.currency);
 const cross=crossRows.length>0&&crossRows.length===selectedRows.length&&crossRows.every(r=>r.currency===crossRows[0].currency)?crossRows[0]:null;
 const equivalent=$('refundEquivalentAmount');
 $('refundEquivalentField').hidden=!cross;
 $('refundEquivalentLabel').textContent=cross?'回款折合原支出币种（'+cross.currency+'）':'折合原支出币种金额';
 if(!cross)equivalent.value='';
 const scroll=list.scrollTop,focus=document.activeElement?.dataset?.refundId||'';
 const rowHTML=r=>{
  const count=linkedCounts.get(r.id)||0,locked=!refundSelected.has(r.id)&&(selectedRows.length>0&&r.currency!==selectedRows[0].currency),detail=[r.description&&r.description!==r.category?r.description:'',r.account].filter(Boolean).join(' · ');
  return `<label class="refund-candidate ${count?'refund-linked':''}"><input type="checkbox" data-refund-id="${escape(r.id)}" ${refundSelected.has(r.id)?'checked':''} ${locked?'disabled':''}><span class="refund-candidate-body"><span class="refund-candidate-title">${escape(r.date+' · '+(r.category||r.description||'未填写事项'))}</span>${detail?`<small>${escape(detail)}</small>`:''}${r.date>draft.date?'<small>先回款后支出</small>':''}${r.currency!==draft.currency?`<small>其他币种 · ${escape(r.currency)}</small>`:''}${count?`<small class="refund-linked-note">已有 ${count} 笔回款关联</small>`:''}</span><strong>${escape(money(r.amount,r.currency))}</strong></label>`;
 };
 list.innerHTML=invalidSelected.map(id=>`<label class="refund-candidate refund-invalid"><input type="checkbox" data-refund-id="${escape(id)}" checked><span class="refund-candidate-body">原关联已失效，请取消勾选</span></label>`).join('')+rows.map(rowHTML).join('')||'<p class="muted small refund-empty">未找到符合条件的支出，可扩大搜索范围。</p>';
 list.scrollTop=scroll;
 if(focus){[...list.querySelectorAll('input[data-refund-id]')].find(el=>el.dataset.refundId===focus)?.focus({preventScroll:true});}
 $('refundClear').disabled=!refundSelected.size;
 const matching=total>80?'仅显示最近80笔匹配支出，可继续搜索。':total?'找到 '+total+' 笔可关联支出。':'未找到匹配支出。';
 if(invalidSelected.length){$('refundLinkHint').textContent='有原关联已失效，保存前请取消或重新选择。';return;}
 if(!selected.length){$('refundLinkHint').textContent=matching;return;}
 if(crossRows.length&&!cross){$('refundLinkHint').textContent='请每次只选择同一种原支出币种，可多选。';return;}
 if(cross&&!(Number(equivalent.value)>0)){$('refundLinkHint').textContent='请填写这笔回款实际折合的 '+cross.currency+' 金额。';return;}
 const projected=refundLinks(records.filter(r=>r.id!==draft.id).concat({...draft,...(selected.length===1?{refundOf:selected[0]}:{refundOfIds:selected}),...(cross?{[selected.length===1?'refundEquivalent':'refundMultiEquivalent']:{currency:cross.currency,amount:Number(equivalent.value)}}:{})})).links.get(draft.id);
 if(!projected){$('refundLinkHint').textContent='请核对选中的原支出。';return;}
 const selectedTotal=projected.targets.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
 const applied=projected.allocations.reduce((n,a)=>n+a.cents,0)/100;
 const principalCurrency=cross?.currency||draft.currency;
 $('refundLinkHint').textContent='已选 '+selected.length+' 笔 · 原支出 '+money(selectedTotal,principalCurrency)+' · 本次冲减 '+money(applied,principalCurrency)+(projected.excessCents?' · 余款 '+money(projected.excessCents/100,draft.currency)+' 按到账日计收入':'')+(total>80?' · 可继续搜索':'');
}
function refreshFxPurchaseLink(){
 const draft=refundDraft(),box=$('fxPurchaseFields'),list=$('fxPurchaseList');
 box.hidden=!((draft.kind==='支出'||(draft.kind==='历史净额'&&draft.source))&&draft.currency!=='CNY'&&Number.isFinite(draft.amount)&&draft.amount>=0);
 if(box.hidden)return;
 const records=all(),later=$('fxPurchaseLater').checked,ids=[...fxSelected];
 const live=records.filter(r=>r.id!==draft.id),planned=fxPurchaseAllocations([...live,{...draft,...(draft.kind==='历史净额'?{legacyFxPurchaseIds:ids,legacyFxPurchaseIncludeLater:later}:{fxPurchaseIds:ids,fxPurchaseIncludeLater:later})}]);
 const result=planned.links.get(draft.id),words=$('fxPurchaseSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const visible=[...planned.lots.values()].filter(r=>r.currency===draft.currency&&(r.date<=draft.date||later||fxSelected.has(r.id)));
 const matched=visible.filter(r=>words.every(q=>[r.date,r.description,r.account,r.foreign/100,r.rate].join(' ').toLowerCase().includes(q))).sort(compareLedgerRows);
 const subset=[...visible.filter(r=>fxSelected.has(r.id)&&!matched.slice(0,80).some(v=>v.id===r.id)),...matched.slice(0,80)].sort(compareLedgerRows);
 const scroll=list.scrollTop,focus=document.activeElement?.dataset?.fxId;
 const invalid=ids.filter(id=>!visible.some(r=>r.id===id));
 list.innerHTML=invalid.map(id=>`<label class="refund-candidate refund-invalid"><input type="checkbox" data-fx-id="${escape(id)}" checked><span class="refund-candidate-body">原购汇关联已失效，请取消勾选</span></label>`).join('')+subset.map(r=>{
  const count=planned.counts.get(r.id)||0,remaining=(r.foreign-(planned.used.get(r.id)||0))/100,mine=(result?.allocations.find(a=>a.id===r.id)?.foreign||0)/100;
  return `<label class="refund-candidate ${count?'refund-linked':''}"><input type="checkbox" data-fx-id="${escape(r.id)}" ${fxSelected.has(r.id)?'checked':''}><span class="refund-candidate-body"><span class="refund-candidate-title">${escape(r.date+' · '+r.description)}</span><small>${escape(r.account+' · '+money(r.cost/100)+' · 1 '+r.currency+' ≈ '+r.rate.toFixed(5)+' CNY')}</small><small>${count?'已有 '+count+' 笔关联 · ':''}尚未分配额度 ${escape(money(remaining,r.currency))}${mine?' · 本笔 '+escape(money(mine,r.currency)):''}${r.date>draft.date?' · 支出后的购汇':''}</small></span><strong>${escape(money(r.foreign/100,r.currency))}</strong></label>`;
 }).join('')||'<p class="muted small refund-empty">没有符合条件的实际购汇，可扩大日期或搜索。</p>';
 list.scrollTop=scroll;if(focus)[...list.querySelectorAll('input[data-fx-id]')].find(el=>el.dataset.fxId===focus)?.focus({preventScroll:true});
 $('fxPurchaseClear').disabled=!ids.length;
 const remaining=result?.unallocated??Math.round(draft.amount*100);
 $('fxPurchaseHint').textContent=(result?.invalidIds.length?'有关联失效或购汇晚于支出，请调整。':'已选 '+ids.length+' 组 · 额度仅扣除已关联支出，并非实际账户余额 · 本笔实际购汇分配 '+money((Math.round(draft.amount*100)-remaining)/100,draft.currency)+'，计 '+money((result?.cny||0)/100)+' CNY')+(remaining?' · 未分配 '+money(remaining/100,draft.currency)+' 按普通汇率规则折算':'')+(matched.length>80?' · 可继续搜索':'');
}
function hint(){
 const kind=$('recordForm').elements.kind.value;
 $('recordTransfer').hidden=kind!=='支出'||!isOriginalExpense(editingRecord);
 syncEditorTags(kind);
 refreshRefundLink();refreshFxPurchaseLink();
 $('investmentFields').disabled=$('investmentFields').hidden=kind!==editorTrade;
 $('amountHint').textContent=kind==='收入'?'收入填正数，退款或冲回填负数。保存时自动转换为原账本的入账负号。':'支出、投入填正数；退款、转入填负数。账户往来不计入日常收支。';
}
function openEditor(id=null){const grouped=id?all().find(r=>r.id===id):null;if(grouped?.transferGroup)return openLedgerTransfer(grouped.transferGroup);if(grouped?.investment?.products){financeUI.openSplit(null,null,grouped);return;}if(grouped?.provident?.group){openProvident(grouped);return;}renderEditorOptions();editing=id;const r=id?all().find(r=>r.id===id):null;editingRecord=r;labTagKind=null;$('tradeError').textContent='';const f=$('recordForm');f.reset();f.elements.kind.innerHTML=[...new Set([...KINDS,...(r?[r.kind]:[])].map(editorKind))].map(k=>`<option value="${escape(k)}">${escape(k===editorTrade?'投资记录':k==='-'?'账户往来':kindLabel(k))}</option>`).join('');for(const k of ['date','kind','category','description','account','currency'])f.elements[k].value=(k==='kind'&&r?editorKind(r.kind):r?.[k])??({date:dayToday(),kind:'支出',account:canonicalAccountName(localStorage.getItem('financeledger-last-account')||'中行'),currency:'CNY'}[k]||'');f.elements.tags.value=r?tagsOf(r,currentLedger().meta).join('，'):'';initTradeOptions(r);f.elements.investmentAction.value=oldTradeAction(r);f.elements.costSold.value=r?.investment?.costSold??'';f.elements.investmentClosed.checked=!!r?.investment?.closed;f.elements.amount.value=r?(r.investment?.positionValue??(r.kind==='收入'?-r.amount:r.amount)):'';$('editorTitle').textContent=r?'编辑这笔账':'记一笔';$('delete').hidden=!r;$('sourceHint').textContent=r?.source?`原始来源：${r.source.file} / ${r.source.sheet} / ${r.source.cell}，原始 Excel 保持不变。`:'';$('fxPurchaseSearch').value='';fxSelected=new Set(fxPurchaseTargetIds(r));$('fxPurchaseLater').checked=fxPurchaseLaterAllowed(r);$('fxPurchaseFields').open=fxSelected.size>0;$('refundSearch').value='';refundSelected=new Set(refundTargetIds(r));$('refundIncludeLater').checked=all().some(t=>refundSelected.has(t.id)&&t.date>r?.date);$('refundIncludeOtherCurrencies').checked=!!refundEquivalentOf(r);$('refundEquivalentAmount').value=refundEquivalentOf(r)?.amount??'';$('refundOriginal').replaceChildren();$('refundLinkFields').open=refundSelected.size>0;hint();investmentHint();$('editor').showModal();if(!r)setTimeout(()=>f.elements.amount.focus(),50);}
function replacePending(s,record,old){return queueRecord(s,record,old);}
function prepareTrade(r,old,f,product){
 const i=r.investment,{market,platform,action}=i;
 delete i.product;
 delete i.productRemainingValue;
 const before=market?portfolioBefore(all(),old,r.date):null;
 const combined=before?.positions.find(p=>p.market===market&&p.platform===platform);
 let target=combined;
 if(market){
  if(platform===exchange && !before.productStart && action!=='buy')
   throw Error('请先记录场内买入，并在「更新全部持仓估值」中完成首次拆分。');
  if(before.productStart){
   if(!product)throw Error('请选择具体投资标的。');
   i.product=product;
   target=before.productPositions.find(p=>p.key===productKey(i));
   if(!target && (platform!==exchange || action!=='buy'))
    throw Error(platform===exchange?'请先记录该标的的场内买入，再更新市值、卖出或分红。':'请检查标的与平台。');
  }else if(market==='us' && (!old||product)){
   if(!product)throw Error('请选择标普500或纳斯达克100。');
   if(action!=='buy')throw Error('请先在投资收益 → 更新全部持仓估值中完成首次美股拆分。');
   i.product=product;
  }else if(market==='cn' && product){
   // Editing a note on a pre-split A-share trade must not backfill product data.
   const original=old&&!old.investment?.product?tradeOptions(old):null;
   if(!original||original.selected!==product||original.platform!==platform)i.product=product;
  }
 }
 if(action==='valuation'&&market){
  if(before.unallocated||target?.value==null)throw Error('请先到投资收益 → 更新全部持仓估值，完整建立各平台估值。');
  const positions=before.productStart?before.productPositions:before.positions;
  const rows=positions.filter(p=>['cn','us'].includes(p.market)&&p.platform!=='历史合并')
   .map(p=>({market:p.market,platform:p.platform,product:p.product,value:p===target?r.amount:p.value}));
  const [valuation]=buildPlatformValuations(rows);
  i.positionValue=r.amount;
  i.breakdown=valuation.investment.breakdown;
  if(valuation.investment.products)i.products=valuation.investment.products;
  r.amount=valuation.amount;
 }else if(action==='valuation'&&old?.investment?.breakdown){
  if(round(i.breakdown.reduce((n,p)=>n+p.value,0))!==r.amount)throw Error('请在投资收益的平台拆分界面更新。');
 }
 if(action!=='sell')return;
 const closed=f.investmentClosed.checked;
 i.closed=closed;
 if(closed&&target?.cost!=null)i.costSold=target.cost;
 if(f.costSold.value)i.costSold=Number(f.costSold.value);
}
async function saveRecord(again=false){if(saving)return;const f=$('recordForm');if(!f.reportValidity())return;saving=true;const old=editingRecord,kind=f.elements.kind.value,trade=kind===editorTrade;const r={...old,id:old?.id||uid(),version:uid(),date:f.elements.date.value,kind,category:f.elements.category.value.trim(),description:f.elements.description.value.trim(),account:canonicalAccountName(f.elements.account.value.trim()),currency:f.elements.currency.value,amount:Math.round(Number(f.elements.amount.value)*100)/100*(kind==='收入'?-1:1),deleted:false,updatedAt:new Date().toISOString()};try{r.tags=normalizeTags(f.elements.tags.value);r.tagSource={method:'manual',at:new Date().toISOString(),reviewed:true};if(!r.tags.length&&!old&&!trade)r.tags=inferTags(r,currentLedger().meta);if(!trade)delete r.investment;else{
 const choice=tradeChoices.get(f.elements.investmentAsset.value);
 if(!choice)throw Error('请选择投资资产。');
 const {market,product,platforms}=choice,action=f.elements.investmentAction.value;
 const asset=['cn','us'].includes(market)?'fund':market;
 const platform=f.elements.investmentPlatform.value;
 if(platforms.length&&!platforms.includes(platform))throw Error('请选择该资产对应的平台。');
 const sameOperation=old&&editorKind(old.kind)===editorTrade&&oldTradeAction(old)===action;
 const oldChoice=old?tradeOptions(old):null;
 if(f.elements.investmentAsset.value==='legacy'&&!sameOperation)throw Error('请先选择具体资产，再更改这笔历史记录的动作。');
 const sameAsset=oldChoice?.selected===f.elements.investmentAsset.value&&oldChoice?.platform===platform;
 const outputKind=tradeKind(market,action);
 const equivalentKind=sameOperation&&kindLabel(old.kind)===outputKind;
 r.kind=equivalentKind?old.kind:outputKind;
 if(action==='valuation')r.account=equivalentKind&&sameAsset?old.account:accountOfAsset[asset];
 if(r.currency!=='CNY')throw Error('当前投资收益按人民币成本核算，请先填写实际人民币金额。');
 if(action==='buy'||action==='valuation')r.amount=Math.abs(r.amount);else r.amount=-Math.abs(r.amount);
 // An unchanged legacy cash flow keeps its original inference and old data shape on a note edit.
 const inferred=old&&!old.investment?tradeOptions(r):null;
 const retainLegacy=!!(inferred&&equivalentKind&&sameAsset&&r.date===old.date&&inferred.selected===oldChoice.selected&&inferred.platform===oldChoice.platform&&inferred.choices.get(inferred.selected)?.market===market);
 // Memo/tag changes must not re-price or re-split an existing investment row.
 const retainInvestment=old?.investment&&equivalentKind&&sameAsset&&r.date===old.date&&r.amount===old.amount&&r.currency===old.currency&&(r.account===old.account||action!=='valuation')&&(action!=='sell'||(Number(f.elements.costSold.value||0)===Number(old.investment.costSold||0)&&f.elements.investmentClosed.checked===!!old.investment.closed));
 if(!retainLegacy&&!retainInvestment){
 r.investment={...(old?.investment||{}),asset,action,platform};delete r.investment.market;if(action!=='valuation'){delete r.investment.breakdown;delete r.investment.breakdownPartial;delete r.investment.positionValue;}if(action!=='sell')for(const k of ['remainingValue','positionRemainingValue','costSold','closed'])delete r.investment[k];
 if(['cn','us'].includes(market))r.investment.market=market;
 prepareTrade(r,old,f.elements,product);
 }
 }delete r.fxPurchaseIds;delete r.fxPurchaseIncludeLater;delete r.legacyFxPurchaseIds;delete r.legacyFxPurchaseIncludeLater;if(r.currency!=='CNY'&&r.amount>0&&fxSelected.size){if(r.kind==='支出'){r.fxPurchaseIds=[...fxSelected];if($('fxPurchaseLater').checked)r.fxPurchaseIncludeLater=true;}else if(r.kind==='历史净额'&&r.source){r.legacyFxPurchaseIds=[...fxSelected];if($('fxPurchaseLater').checked)r.legacyFxPurchaseIncludeLater=true;}}delete r.refundOf;delete r.refundOfIds;delete r.refundEquivalent;delete r.refundMultiEquivalent;
 if(isRefundInflow(r)&&refundSelected.size){
  const ids=[...refundSelected],targets=ids.map(id=>all().find(t=>t.id===id));
  if(targets.some(t=>!t)||targets.some(t=>t.currency!==targets[0].currency))throw Error('请选择同一种原支出币种。');
  if(ids.length===1)r.refundOf=ids[0];else r.refundOfIds=ids;
  if(targets[0].currency!==r.currency){const amount=Math.round(Number($('refundEquivalentAmount').value)*100)/100;if(!(amount>0))throw Error('请填写实际折合的原支出币种金额。');r[ids.length===1?'refundEquivalent':'refundMultiEquivalent']={currency:targets[0].currency,amount};}
 }validateLedger({schema:1,records:[r]});await persist(s=>{validateRefundChange(visibleRecords(s.ledger,s.pending),r);validateFxPurchaseChange(visibleRecords(s.ledger,s.pending),r);return replacePending(s,r,old);});if(!isValuation(r))localStorage.setItem('financeledger-last-account',r.account);$('editor').close();if(!old){$('month').value=r.date.slice(0,7);$('monthEnd').value=$('month').value;}render();toast(autoSyncEnabled()?'已保存到本机，等待自动同步。':'已保存到本机，可点「同步账本」上传。');scheduleSync();if(again)openEditor();}catch(e){logEvent('record-save','failed');$('tradeError').textContent='保存失败：'+e.message;$('tradeError').scrollIntoView({block:'nearest'});}finally{saving=false;}}
async function deleteRecord(){if(saving||!editingRecord||!confirm('删除这笔账？同步后其他设备也会删除，原始 Excel 不会修改。'))return;const old=editingRecord,record={...old,version:uid(),deleted:true,updatedAt:new Date().toISOString()};await persist(s=>{validateRefundChange(visibleRecords(s.ledger,s.pending),record);validateFxPurchaseChange(visibleRecords(s.ledger,s.pending),record);return replacePending(s,record,old);});$('editor').close();render();toast('已删除，等待同步。');scheduleSync();}
function b64(s){const b=new TextEncoder().encode(s);let v='';for(let i=0;i<b.length;i+=0x8000)v+=String.fromCharCode(...b.subarray(i,i+0x8000));return btoa(v);}
function decode(s){return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g,'')),c=>c.charCodeAt(0)));}
// Keep the read-only valuation journal separate from the ledger and pending sync queue.
async function autoNAVCache(active,incoming=null){
 try{
  const cacheKey='auto-nav:'+await navDigest(REPO+'\n'+active);
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('state',incoming?'readwrite':'readonly'),store=tx.objectStore('state'),req=store.get(cacheKey);
   let result=null;
   req.onsuccess=()=>{
    try{
     result=newestAutoValuation(req.result?.asOf<=dayToday()?req.result:null,incoming);
     if(incoming&&result===incoming)store.put(result,cacheKey);
    }catch(e){reject(e);tx.abort();}
   };
   tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
 }catch{return incoming;}
}
async function restoreAutoNAV(active){
 const cached=await autoNAVCache(active);
 if(active!==token||active!==autoNAVToken||!cached)return;
 const next=newestAutoValuation(autoNAV,cached);
 if(next!==autoNAV&&next?.asOf<=dayToday()){autoNAV=next;autoNAVCached=true;}
}
async function refreshAutoNAV(force=false){
 if(!localMode&&!token)return;
 const active=token,switched=autoNAVToken!==active;
 if(switched){autoNAV=null;autoNAVToken=active;autoNAVChecked=0;autoNAVPending=null;autoNAVReadError=false;autoNAVCached=false;}
 if(autoNAVPending||(!switched&&!navigator.onLine)||(!force&&Date.now()-autoNAVChecked<5*60_000))return;
 const pending={};autoNAVPending=pending;
 try{
  if(switched)await restoreAutoNAV(active);
  if(active!==token||autoNAVPending!==pending||!navigator.onLine)return;
  autoNAVChecked=Date.now();
  const subject='账本软件/账本数据/自动估值.json'.split('/').map(encodeURIComponent).join('/');
  const response=await fetch(localMode?'/api/auto-valuation':`https://api.github.com/repos/${REPO}/contents/${subject}?ref=main`,{
   headers:localMode?{}:{...authHeaders(active),Accept:'application/vnd.github.raw+json'},
   credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(active!==token||autoNAVPending!==pending)return;
  if(!response.ok){autoNAVReadError=true;autoNAVCached=!!autoNAV;return;}
  const bytes=await response.text();if(active!==token||autoNAVPending!==pending)return;
  if(bytes.length>20_000_000){autoNAVReadError=true;autoNAVCached=!!autoNAV;return;}
  const next=readAutoValuation(JSON.parse(bytes));
  if(!next||next.asOf>dayToday()){autoNAVReadError=true;autoNAVCached=!!autoNAV;return;}
  // Store a full validated snapshot atomically. An older response cannot overwrite a newer tab's cache.
  const stored=await autoNAVCache(active,newestAutoValuation(autoNAV,next));
  if(active!==token||autoNAVPending!==pending)return;
  autoNAV=newestAutoValuation(autoNAV,stored||next);
  autoNAVReadError=false;autoNAVCached=autoNAV!==next&&
    (autoNAV.asOf!==next.asOf||autoNAV.generatedAt!==next.generatedAt);
 }catch{if(active===token&&autoNAVPending===pending){autoNAVReadError=true;autoNAVCached=!!autoNAV;}}
 finally{if(autoNAVPending===pending){autoNAVPending=null;if(view==='ledger')renderLedger();else if(view==='accounts'||view==='investments')render();else if(view==='planning')renderPlanning(false);}}
}
const githubURL=()=>`https://api.github.com/repos/${REPO}/contents/${PATH.split('/').map(encodeURIComponent).join('/')}?ref=main`;
async function githubRequest(stage,url,options,handleResponse){
 setSyncStage(stage);
 const parent=syncController?.signal, request=new AbortController();
 const cancel=()=>request.abort();
 if(parent?.aborted)cancel();
 parent?.addEventListener('abort',cancel,{once:true});
 const deadline=setTimeout(cancel,20000);
 try{
  return await handleResponse(await fetch(url,{...options,signal:request.signal}));
 }catch(e){
  if(e.name==='AbortError')throw Object.assign(Error(parent?.aborted?'已停止等待':stage+'超时（20 秒），可稍后重试'),{retryable:!parent?.aborted});
  if(e instanceof TypeError)throw Object.assign(Error(stage+'时浏览器未能完成 GitHub 请求。可重试；若 GitHub 已保存，重试会自动确认'),{retryable:true});
  e.message=stage+'失败：'+e.message.replace(/[。.]$/,'');
  throw e;
 }finally{
  clearTimeout(deadline);
  parent?.removeEventListener('abort',cancel);
 }
}
function syncHttpError(response,message){
 const remaining=response.headers.get('x-ratelimit-remaining'),retryAfter=response.headers.get('retry-after'),limited=response.status===429||response.status===403&&(remaining==='0'||retryAfter!==null);
 const seconds=retryAfter===null?NaN:Number(retryAfter),retryDate=retryAfter===null?NaN:Date.parse(retryAfter),reset=remaining==='0'?Number(response.headers.get('x-ratelimit-reset'))*1000:0;
 const retryAt=Math.max(Number.isFinite(seconds)?Date.now()+seconds*1000:Number.isFinite(retryDate)?retryDate:0,Number.isFinite(reset)?reset:0);
 return Object.assign(Error(message),{retryable:limited||response.status===408||response.status>=500,retryAt});
}
function checkGitHubRead(res){
 if(res.status===404)throw Error('请检查令牌是否授权私有 FinanceLedger-Data 仓库');
 if(res.status===401)throw Error('GitHub 拒绝了当前令牌（401），请更换有效令牌');
 if(res.status===403)throw syncHttpError(res,'GitHub 拒绝读取（403），请检查令牌权限、仓库授权或 API 限流');
 if(!res.ok)throw syncHttpError(res,`GitHub 返回 HTTP ${res.status}`);
}
let lastRemoteRead;
async function cloudRead(force=false){
 const known=!force&&!pendingCount()?state.remoteSha:'';
 if(localMode){setSyncStage('通过 Windows 服务读取 GitHub 账本');try{const remote=await jsonFetch('/api/cloud'+(known?'?knownSha='+encodeURIComponent(known):''),{signal:syncController?.signal});if(!remote.unchanged)validateLedger(remote.ledger);return remote;}catch(e){if(e instanceof TypeError)throw Object.assign(Error('无法连接本机账本服务，请启动 Windows 账本服务后重试'),{retryable:true});throw e;}}
 const headers=authHeaders(token);
 const meta=await githubRequest('读取 GitHub 账本版本',githubURL(),{headers,cache:'no-store'},res=>{
  checkGitHubRead(res);
  return res.json();
 });
 if(known&&meta.sha===known)return {unchanged:true,sha:known};
 if(!force&&lastRemoteRead?.sha===meta.sha)return lastRemoteRead;
 lastRemoteRead=await readLedgerEnvelope(meta,sha=>githubRequest('下载 GitHub 账本',`https://api.github.com/repos/${REPO}/git/blobs/${sha}`,{headers:{...headers,Accept:'application/vnd.github.raw+json'},cache:'no-store'},res=>{
  checkGitHubRead(res);
  return res.text();
 }),decode,validateLedger);
 return lastRemoteRead;
}


const navSend=$('navDirectSend'),navVersion=$('navDirectVersion'),navPayload=$('navDirectPayload'),navStatus=$('navDirectStatus');
const navDigest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
function navIO(active){
 const base='https://api.github.com',repo='/repos/'+REPO;
 async function request(path,{body,raw=false}={}){
  if(localMode||!active||active!==token)throw Error('连接已经变化，未继续发布');
  const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...authHeaders(active),...(body?{'Content-Type':'application/json'}:{}),...(raw?{Accept:'application/vnd.github.raw+json'}:{})},body:body&&JSON.stringify(body),credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('GitHub 请求未完成（'+r.status+'）');return raw?r.text():r.json();
 }
 async function head(){const ref=await request(repo+'/git/ref/heads/main');if(!validNavSha(ref?.object?.sha))throw Error('未核实主分支版本');return ref.object.sha;}
 async function read(path,ref){
  if(!validNavSha(ref))throw Error('无效文件版本');
  const u=repo+'/contents/'+path.split('/').map(encodeURIComponent).join('/')+'?ref='+ref,meta=await request(u);
  if(meta?.type!=='file'||!validNavSha(meta.sha)||!Number.isInteger(meta.size)||meta.size>20_000_000)throw Error('云端文件版本无效');
  const raw=meta.encoding==='base64'&&meta.content?decode(meta.content):await request(u,{raw:true});
  if(raw.length>20_000_000)throw Error('云端文件超限');return {json:JSON.parse(raw),sha:meta.sha};
 }
 async function commit(expectedHeadOid,raw){
  const input={branch:{repositoryNameWithOwner:REPO,branchName:'main'},expectedHeadOid,message:{headline:'更新基金自动估值（Dot 备用）'},fileChanges:{additions:[{path:NAV,contents:b64(raw)}]}};
  const r=await request('/graphql',{body:{query:'mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}',variables:{input}}});
  const id=r?.data?.createCommitOnBranch?.commit?.oid;if(r.errors?.length||!validNavSha(id))throw Error('原子提交未确认');return id;
 }
 return {head,read,commit};
}
navVersion?.addEventListener('click',async()=>{
 if(localMode||!token){navStatus.textContent='先在本页连接 GitHub 私有仓。';return;}
 navVersion.disabled=true;navStatus.textContent='正在读取当前版本…';
 try{const io=navIO(token),h=await io.head(),m=await io.read(NAV,h);navStatus.textContent='主分支 '+h+' · 估值文件 '+m.sha+' · '+m.json.asOf+' '+(m.json.state==='ok'?'成功':'未成功');}
 catch{navStatus.textContent='未读到当前版本。';}finally{navVersion.disabled=false;}
});
navSend?.addEventListener('click',async()=>{
 if(localMode||!token){navStatus.textContent='先在本页连接 GitHub 私有仓。';return;}
 const file=navPayload.files?.[0],active=token;
 if(!file||file.size>24_000_000){navStatus.textContent='请选择本机生成且未超限的发布包。';return;}
 navSend.disabled=true;navPayload.disabled=true;navStatus.textContent='核验文件版本和持仓配置…';
 try{
  const result=await publishNAV(JSON.parse(await file.text()),{...navIO(active),today:shanghaiDate,hash:navDigest});
  navStatus.textContent=result.state==='already'?'已有今日成功结果，未覆盖。':result.commit?'已发布并回读 '+result.commit.slice(0,8):'已回读确认结果；提交回执未确认。';
  autoNAVChecked=0;void refreshAutoNAV();void refreshHistoryRates();
 }catch(e){navStatus.textContent=e instanceof SyntaxError?'发布包不是有效 JSON。':(e.message||'核验或发布失败，未自动重试。');}
 finally{navPayload.value='';navPayload.disabled=false;navSend.disabled=false;}
});

function batchURL(id){return `https://api.github.com/repos/${REPO}/contents/.ledger-sync/${id}.json`;}
async function readBatchStatus(id){
 return githubRequest('检查 GitHub 合并状态',batchURL(id)+'?ref=main&check='+Date.now(),{headers:authHeaders(token),cache:'no-store'},async response=>{
  if(response.status===404)return null;
  checkGitHubRead(response);
  const envelope=await response.json();
  return envelope.encoding==='base64'&&envelope.content?JSON.parse(decode(envelope.content)).status??'queued':'queued';
 });
}
async function submitBatch(batch){
 const created=await githubRequest('上传账本改动',batchURL(batch.id),{method:'PUT',headers:{...authHeaders(token),'Content-Type':'application/json'},body:JSON.stringify({message:'账本：提交增量修改',content:b64(batch.payload),branch:'main'})},response=>{
  if([409,422].includes(response.status))return false;
  if(response.status===401)throw Error('GitHub 拒绝了当前令牌（401），请更换有效令牌');
  if(!response.ok)throw syncHttpError(response,`GitHub 返回 HTTP ${response.status}，请检查 Contents 写权限`);
  return true;
 });
 if(created)return 'queued';
 const status=await readBatchStatus(batch.id);
 if(!status)throw Object.assign(Error('GitHub 未确认本批修改，可稍后重试'),{retryable:true});
 return status;
}
let confirmationTimer, confirmationChecks=0;
function waitForBatch(){
 syncStage='';
 syncFeedback='改动已上传，等待 GitHub 合并。可以继续记账或稍后回来查看。';
 syncStatus();
 clearTimeout(confirmationTimer);
 if(confirmationChecks<10)confirmationTimer=setTimeout(()=>sync(false,true),Math.min(30000,4000*++confirmationChecks));
 else{syncFeedback='改动已上传，GitHub 尚未确认合并。可点「同步账本」重新检查。';syncStatus();}
}
async function resumeBatch(batch,status){
 status??=await readBatchStatus(batch.id);
 if(!status)status=await submitBatch(batch);
 if(status==='queued'){waitForBatch();return true;}
 if(status!=='applied'&&status!=='conflict'&&status!=='invalid')throw Error('GitHub 返回了未知的合并状态');
 if(status==='invalid')throw Error('GitHub 无法校验本批修改，可下载待同步修改进行恢复');
 const remote=status==='applied'?await cloudRead(true):null;
 await persist(s=>{
  ensureSyncActive();
  if(s.syncBatch?.id!==batch.id)return s;
  const updated=remote?{...acknowledge(s,remote.ledger,batch.ops,batch.metaOps,new Date().toISOString()),remoteSha:remote.sha}:s;
  return {...updated,syncBatch:null};
 });
 if(!remote)return false;
 conflicts=[];
 finishSuccessfulSync();
 if(pendingCount())syncFeedback='上一批已合并。此设备还有新修改待上传。';
 render();
 return true;
}
async function cloudWrite(ledger,sha,ops,metaOps){
 if(localMode){
  setSyncStage('通过 Windows 服务上传账本修改');
  return jsonFetch('/api/cloud',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ledger,sha}),signal:syncController?.signal});
 }
 const payload=JSON.stringify({format:1,baseSha:sha,ops,metaOps});
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
 const id=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
 await persist(s=>{
  ensureSyncActive();
  return s.syncBatch?s:{...s,syncBatch:{id,payload,ops,metaOps}};
 });
 const batch=state.syncBatch;
 const status=batch.id===id?await submitBatch(batch):'queued';
 if(status==='queued'){waitForBatch();return null;}
 if(await resumeBatch(batch,status))return null;
 const error=Error('这批修改与最新账本冲突，正在重新读取');
 error.conflict=true;
 throw error;
}
async function sync(force=false,checking=false){if(busy){if(checking)waitForBatch();return;}if(!localMode&&!token){syncStatus('已保存在当前设备。请到「同步与备份」连接 GitHub。');return;}if(!navigator.onLine){syncStatus('离线中，修改已保存在当前设备。');return;}const syncStarted=performance.now();busy=true;clearTimeout(syncTimer);clearTimeout(confirmationTimer);if(!checking)confirmationChecks=0;setSyncControls(true);setSyncStage('正在同步');try{
 if(!localMode){
  const latest=await dbGet();
  if(latest?.syncBatch&&await resumeBatch(latest.syncBatch))return;
  if(checking&&!latest?.syncBatch)return;
  // Record versions let the server check conflicts without downloading the whole ledger first.
  if(!latest?.syncBatch&&latest?.remoteSha&&latest.pending.length&&!Object.keys(latest.pendingMeta).length&&!conflicts.length){
   try{await cloudWrite(null,latest.remoteSha,latest.pending,{});return;}
   catch(e){if(!e.conflict)throw e;}
  }
 }
 for(let retry=0;retry<3;retry++){
  let remote=await cloudRead(force);await persist();ensureSyncActive();if(remote.unchanged){if(pendingCount()){remote=await cloudRead(true);ensureSyncActive();}else{await persist(s=>({...s,lastSync:new Date().toISOString()}));finishSuccessfulSync();syncStatus();logEvent('sync','unchanged',performance.now()-syncStarted);return;}}let writtenSha=remote.sha;const ops=state.pending.slice();const metaOps={...state.pendingMeta};const result=mergePending(remote.ledger,ops);conflicts=result.conflicts;
  if(conflicts.length){await persist(s=>({...s,ledger:remote.ledger}));pauseAutoSync(result.relationshipConflicts?'关联冲突，修改仍保留在本机，请先修正。':'请选择要保留的流水版本。');render();notice(result.relationshipConflicts?'合并会使退款或购汇关联失效。整批修改未提交，请先核对关联。':'有 '+conflicts.length+' 笔账在两端被修改，请在下方选择保留的版本。');return;}
  // A device that has already synced a first hit wins over stale local calculations.
  const uploadMeta={...metaOps};
  for(const key of Object.keys(uploadMeta)){
   if(key.startsWith('milestone:')&&remote.ledger.meta?.[key])delete uploadMeta[key];
  }
  const projectMerge=mergeProjectMeta(result.ledger.meta??{},uploadMeta);if(projectMerge.conflicts.length){await persist(s=>({...s,ledger:remote.ledger}));pauseAutoSync('请选择要保留的项目版本。');setView('projects');notice('项目方案在两端被修改，请选择保留版本。');return;}const recordsChanged=result.ledger.records.some((record,index)=>record!==remote.ledger.records[index]);
  const metaChanged=Object.keys(metaOps).some(key=>JSON.stringify(projectMerge.meta[key])!==JSON.stringify(remote.ledger.meta?.[key]));
  const needsUpload=recordsChanged||metaChanged||result.ledger.snapshots!==remote.ledger.snapshots;
  let next=needsUpload?{...result.ledger,meta:projectMerge.meta,updatedAt:new Date().toISOString()}:remote.ledger;
  if(needsUpload){try{const saved=await cloudWrite(next,remote.sha,ops,uploadMeta);if(!saved)return;writtenSha=saved.sha||saved.content?.sha||null;if(saved.ledger)next=validateLedger(saved.ledger);}catch(e){if((e.conflict||e.message.includes('(409)'))&&retry<2)continue;throw e;}}
  await persist(s=>({...acknowledge(s,next,ops,metaOps,new Date().toISOString()),remoteSha:writtenSha}));logEvent('sync','success',performance.now()-syncStarted);finishSuccessfulSync();render();return;
 }
}catch(e){if(syncWasStopped())return;logEvent('sync','failed:'+(/令牌|登录/.test(e.message)?'credential':/大文件/.test(e.message)?'github-blob':/校验/.test(e.message)?'ledger-validation':/本机/.test(e.message)?'local-bridge':'request'),performance.now()-syncStarted);notice('同步暂未完成：'+e.message.replace(/[。.]$/,'')+'。当前设备的修改仍保留。');handleSyncFailure(e,'同步失败，待同步修改已保留。自动同步已暂停，可手动重试。');}finally{busy=false;setSyncControls(false);}}
async function refreshFromGitHub(){
 if(busy||localMode)return;
 if(!token){toast('请先在此设备配置 GitHub 访问令牌。');return;}
 if(!navigator.onLine){toast('离线中，无法拉取 GitHub 账本。');return;}
 busy=true;
 setSyncControls(true);
 try{
  const remote=await cloudRead(true);
  void refreshAutoNAV(true);
  await persist(current=>{
   ensureSyncActive();
   return {...current,ledger:remote.ledger,remoteSha:remote.sha};
  });
  conflicts=mergePending(state.ledger,state.pending).conflicts;
  notice('');
  syncStage='';
  const pending=pendingCount();
  syncFeedback=pending?`已拉取 GitHub 账本，${pending} 项本机修改仍待上传。`:'已拉取 GitHub 账本。';
  if(autoSyncPaused&&$('autoSync').checked)syncFeedback+='自动同步仍暂停。';
  render();
 }catch(e){
  if(syncWasStopped())return;
  notice('拉取失败：'+e.message.replace(/[。.]$/,'')+'。本机修改仍保留。');
  handleSyncFailure(e,'拉取失败，自动同步已暂停。');
 }finally{
  busy=false;
  setSyncControls(false);
 }
}
async function rebuildFromGitHub(){
 if(busy||localMode)return;
 if(!token){toast('请先在此设备配置 GitHub 访问令牌。');return;}
 if(!confirm('以 GitHub 为准重建本机账本？下载并校验成功后，你可以确认丢弃本机待同步的流水和设置。此操作只读取 GitHub。'))return;
 busy=true;
 setSyncControls(true);
 try{
  const remote=await cloudRead(true);
  ensureSyncActive();
  const before=await dbGet()||state;
  const pendingSignature=s=>JSON.stringify([s.pending,s.pendingMeta,s.syncBatch?.id]);
  const signature=pendingSignature(before);
  const count=remote.ledger.records.filter(r=>!r.deleted).length;
  const settings=Object.keys(before.pendingMeta).length;
  if(!confirm(`已校验 GitHub 账本（${count} 笔有效流水）。确定替换本机账本，并丢弃本机 ${before.pending.length} 笔待同步流水和 ${settings} 项待同步设置？`)){
   syncStage='';
   syncStatus();
   return;
  }
  await persist(current=>{
   if(pendingSignature(current)!==signature||current.remoteSha!==before.remoteSha)throw Error('本机账本已有新修改，请重新检查后重试');
   return {...current,ledger:remote.ledger,remoteSha:remote.sha,pending:[],pendingMeta:{},syncBatch:null,lastSync:new Date().toISOString()};
  });
  conflicts=[];
  bulkUndo=null;
  bulkSelection.clear();
  finishSuccessfulSync();
  render();
  toast('已用 GitHub 账本重建本机数据。');
 }catch(e){
  if(syncWasStopped())return;
  notice('重建失败：'+e.message.replace(/[。.]$/,'')+'。');
  pauseAutoSync('重建未完成，本机数据仍保留。自动同步已暂停。');
 }finally{
  busy=false;
  setSyncControls(false);
 }
}
function renderSyncElapsed(running){
 const seconds=Math.floor((performance.now()-syncClockStart)/1000);
 $('syncElapsed').textContent=` · ${running?'已等待':'本次耗时'} ${seconds} 秒`;
}
function ensureSyncActive(){
 if(syncController?.signal.aborted)throw Error('已停止等待');
}
function syncWasStopped(){
 if(!syncController?.signal.aborted)return false;
 pauseAutoSync('已停止等待，自动同步已暂停。修改保留在本机。');
 return true;
}
function setSyncControls(disabled){
 $('cancelSync').hidden=!disabled;
 if(disabled){
  syncController=new AbortController();
  $('cancelSync').disabled=false;
  syncClockStart=performance.now();
  renderSyncElapsed(true);
  syncElapsedTimer=setInterval(()=>renderSyncElapsed(true),1000);
 }else{
  syncController=null;
  clearInterval(syncElapsedTimer);
  renderSyncElapsed(false);
  if(syncStage&&$('syncLine').textContent===syncStage){syncStage='';syncStatus();}
  syncStage='';
 }
 for(const id of ['sync','connect','disconnect','refreshFromGitHub','rebuildFromGitHub'])$(id).disabled=disabled;
}
function setAutoSyncPaused(paused){
 autoSyncPaused=paused;
 if(paused)localStorage.setItem('financeledger-auto-sync-paused','true');
 else localStorage.removeItem('financeledger-auto-sync-paused');
}
let syncRetryAt=0,syncRateLimitUntil=0;
function handleSyncFailure(error,message){
 if((error.retryable||error.name==='TimeoutError')&&$('autoSync').checked&&!autoSyncPaused){
  syncFailures++;syncRateLimitUntil=Math.max(syncRateLimitUntil,error.retryAt||0);const delay=Math.min(60000,2000*2**Math.min(5,syncFailures-1));syncRetryAt=Math.max(Date.now()+delay,syncRateLimitUntil);
  syncStage='';syncFeedback='网络暂时异常，当前修改已保留。将在网络恢复或 '+Math.ceil((syncRetryAt-Date.now())/1000)+' 秒后自动重试。';syncStatus();scheduleSync(syncRetryAt-Date.now());return;
 }
 pauseAutoSync(message);
}
function pauseAutoSync(message){
 clearTimeout(syncTimer);
 clearTimeout(confirmationTimer);
 setAutoSyncPaused(true);
 syncFailures=0;syncRetryAt=0;syncRateLimitUntil=0;
 syncStage='';
 syncFeedback=message;
 syncStatus();
}
let backupLookup=0;
function resetBackupLabel(){
 backupLookup++;
 const input=$('nasPath');
 input.value='';
 input.placeholder='连接私仓后读取备份目录';
}
async function refreshBackupLabel(){
 const generation=++backupLookup,active=token,input=$('nasPath');
 if(!localMode&&!active){resetBackupLabel();return;}
 try{
  const label=localMode?backupLabel((await jsonFetch('/api/status')).nasPath):await readBackupLabel(REPO,active);
  if(generation===backupLookup&&token===active)input.value=label;
 }catch{
  if(generation!==backupLookup||token!==active)return;
  input.value='';input.placeholder='未读取到私仓目录，请检查连接和配置';
 }
}
function finishSuccessfulSync(){
 void refreshBackupLabel();
 void refreshAutoNAV();void refreshHistoryRates();
 setAutoSyncPaused(false);
 syncFailures=0;syncRetryAt=0;syncRateLimitUntil=0;
 syncFeedback='';
 syncStage='';
 notice('');
 scheduleSync(pendingCount()?1800:60000);
}
function autoSyncEnabled(){
 return $('autoSync').checked&&!autoSyncPaused;
}
function runAutoSync(){
 if(autoSyncEnabled()&&(localMode||token)&&navigator.onLine)return sync();
}
function scheduleSync(delay=1800){
 clearTimeout(syncTimer);
 if(autoSyncEnabled())syncTimer=setTimeout(runAutoSync,Math.max(delay,0,syncRetryAt-Date.now()));
}
function renderConflicts(){ $('conflictsPanel').hidden=!conflicts.length;$('conflicts').innerHTML=conflicts.map(c=>`<div class="conflict"><strong>${escape(c.local.date)} · ${escape(c.local.category)}</strong><pre>本机：${escape([c.local.kind,c.local.description,c.local.account,money(c.local.amount,c.local.currency),c.local.deleted?'已删除':''].join(' · '))}\n云端：${escape(c.remote?[c.remote.kind,c.remote.description,c.remote.account,money(c.remote.amount,c.remote.currency),c.remote.deleted?'已删除':''].join(' · '):'没有这笔记录')}</pre>${c.local.transferGroup||c.remote?.transferGroup?'<p class="notice">选择版本时将一起处理这组转账和手续费。</p>':''}${c.reason?`<p class="notice">${escape(c.reason)}</p><button class="secondary" data-conflict="${escape(c.id)}" data-choice="edit">修正本机流水关联</button>`:`<button class="primary" data-conflict="${escape(c.id)}" data-choice="local">保留本机版本</button>`} <button class="secondary" data-conflict="${escape(c.id)}" data-choice="remote">保留云端版本</button></div>`).join('');}
async function chooseConflict(id,choice){const c=conflicts.find(x=>x.id===id);if(!c)return;if(choice==='edit'){if(c.local.deleted){toast('该笔流水已标记删除，请先保留云端版本，调整关联后重新删除。');return;}openEditor(id);return;}await persist(s=>{
 if(c.local.transferGroup||c.remote?.transferGroup)return resolveTransferConflict(s,c,choice);
 const pending=s.pending.filter(p=>p.record.id!==id);if(choice==='local')pending.push({baseVersion:c.remote?.version??null,record:{...c.local,version:uid(),updatedAt:new Date().toISOString()}});return {...s,pending};});conflicts=mergePending(state.ledger,state.pending).conflicts;render();if(!conflicts.length){setAutoSyncPaused(false);scheduleSync();}}
function download(content,name,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
async function backup(){if(busy){$('backup').disabled=true;$('backupStatus').textContent='等待当前同步完成，随后自动备份…';while(busy)await new Promise(resolve=>setTimeout(resolve,500));$('backup').disabled=false;}if(localMode){$('backup').disabled=true;$('backupStatus').textContent='正在同步最新账本…';try{await sync();if(pendingCount()){toast('还有未同步修改，请先完成同步。');return;}const destination=(await jsonFetch('/api/status')).nasPath;backupLabel(destination);const began=performance.now();let job=await jsonFetch('/api/backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:destination})});while(job.state==='running'){ $('backupStatus').textContent=job.stage+' · '+job.percent+'% · '+Math.round((performance.now()-began)/1000)+' 秒';await new Promise(resolve=>setTimeout(resolve,1500));job=await jsonFetch('/api/backup-status');}if(job.state==='failed')throw Error(job.error||'备份失败');const result=job.result;logEvent('backup','success',performance.now()-began);await persist(s=>({...s,ledger:{...s.ledger,meta:{...s.ledger.meta,backupCompleted:result.meta.backupCompleted}}}));render();toast('极空间备份：'+backupSummary(result.meta.backupCompleted));}catch(e){toast('备份失败：'+e.message);$('backupStatus').textContent=e.message;}finally{$('backup').disabled=false;}}else{if(!token){setView('settings');toast('先连接 GitHub，才能向 Windows 发送备份请求。');return;}await persist(s=>s.pendingMeta.backupRequest?s:{...s,pendingMeta:{...s.pendingMeta,backupRequest:{id:uid(),requestedAt:new Date().toISOString()}}});render();await sync();toast(state.pendingMeta.backupRequest?'备份请求保存在本机，等待同步。':'已请求 Windows 备份到极空间。');}}
async function exportPending(){
 const latest=await dbGet()||state;
 if(!latest.pending.length&&!Object.keys(latest.pendingMeta).length){toast('当前没有待同步修改。');return;}
 download(JSON.stringify({format:'financeledger-pending-v1',pending:latest.pending,pendingMeta:latest.pendingMeta}),'FinanceLedger-待同步修改.json','application/json');
}
async function importPending(file){
 if(!file)return;
 if(busy)throw Error('请在当前同步完成后再导入');
 if(!localMode&&!state.remoteSha)throw Error('请先连接 FinanceLedger-Data 并拉取云端账本');
 const transfer=JSON.parse(await file.text());
 const ops=transfer?.pending,meta=transfer?.pendingMeta;
 if(!['financeledger-pending-v1','lifeledger-pending-v1'].includes(transfer?.format)||!Array.isArray(ops)||!meta||typeof meta!=='object'||Array.isArray(meta)||Object.keys(meta).some(k=>['__proto__','prototype','constructor'].includes(k)))throw Error('请选择从账本下载的待同步修改文件');
 if(ops.some(op=>!op||(op.baseVersion!==null&&typeof op.baseVersion!=='string')))throw Error('待同步修改缺少版本信息');
 validateLedger({schema:1,records:ops.map(op=>op.record)});
 if(!confirm(`导入 ${ops.length} 笔流水修改和 ${Object.keys(meta).length} 项设置，到本机待同步队列？`))return;
 await persist(current=>{
  const pending=new Map(current.pending.map(op=>[op.record.id,op]));
  for(const op of ops){
   const existing=pending.get(op.record.id);
   if(existing&&existing.record.version!==op.record.version)throw Error('本机账本已有同一笔流水的待同步修改，请先处理');
   pending.set(op.record.id,op);
  }
  for(const [key,value] of Object.entries(meta)){
   if(Object.hasOwn(current.pendingMeta,key)&&JSON.stringify(current.pendingMeta[key])!==JSON.stringify(value))throw Error('本机账本已有相同设置的待同步修改，请先处理');
  }
  return {...current,pending:[...pending.values()],pendingMeta:{...current.pendingMeta,...meta}};
 });
 render();
 toast('已导入本机待同步队列。请检查后点击「同步账本」。');
}
async function restore(file){if(!file)return;if(busy)throw Error('请等待同步完成后再恢复。');const incoming=validateLedger(JSON.parse(await file.text()));if(!confirm(`从文件恢复 ${incoming.records.length} 笔记录？现有不同版本会进入冲突核对。建议先下载当前 JSON。`))return;await persist(s=>{const base=new Map(s.ledger.records.map(r=>[r.id,r]));let pending=s.pending.slice();for(const r of incoming.records){const current=base.get(r.id);if(current&&JSON.stringify(current)===JSON.stringify(r))continue;if(pending.some(o=>o.record.id===r.id))continue;pending.push({baseVersion:current?r.version:null,record:{...r,version:uid(),updatedAt:new Date().toISOString()}});}return {...s,ledger:s.ledger.records.length?s.ledger:{...incoming,records:[]},pending};});render();toast('恢复文件已载入，等待同步。');scheduleSync();}
async function start(){
 try{db=await dbOpen();const saved=await dbGet();if(saved){validateLedger(saved.ledger);state={...state,...saved};}if(localMode||token){autoNAVToken=token;await restoreAutoNAV(token);}void refreshBackupLabel();if(localMode&&!state.ledger.records.length){const seed=validateLedger(await jsonFetch('/api/ledger'));await persist({...state,ledger:seed});}if(!state.ledger.records.length&&!token&&!localMode)notice('此设备首次使用。到「同步与备份」连接 GitHub，即可获取同一份账本。');
 $('localMode').hidden=!localMode;$('settingsForm').hidden=localMode;$('nasPath').readOnly=!localMode;if(!localMode)$('backup').textContent='请求 Windows 备份';$('token').value=token;$('remember').checked=!!localStorage.getItem('financeledger-token');
 const months=[...new Set(all().map(r=>r.date.slice(0,7)))].sort();$('month').value=months.at(-1)||dayToday().slice(0,7);$('monthEnd').value=$('month').value;$('kindFilter').innerHTML+=[...new Set([...KINDS,'每日估值',...all().map(r=>r.kind)].map(kindLabel))].map(k=>`<option value="${escape(k)}">${escape(k==='-'?'账户往来':kindLabel(k))}</option>`).join('');$('autoSync').checked=(localStorage.getItem('financeledger-auto-sync')??String(localMode))==='true';if(autoSyncPaused&&$('autoSync').checked)syncFeedback='自动同步已暂停，可点「同步账本」手动重试。';setView(sessionStorage.getItem(VIEW_STORAGE_KEY));
}catch(e){notice('本地账本无法打开：'+e.message+'。请保留当前浏览器数据，不要清理缓存。');$('add').disabled=true;return;}
 document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>setView(b.dataset.view));$('add').onclick=()=>openEditor();$('closeEditor').onclick=()=>$('editor').close();$('recordForm').onsubmit=e=>{e.preventDefault();saveRecord();};$('saveAnother').onclick=()=>saveRecord(true);$('delete').onclick=()=>deleteRecord().catch(e=>toast(e.message));$('sync').onclick=()=>{void refreshAutoNAV(true);void sync();};$('more').onclick=()=>{pageSize+=150;render();};
 for(const id of ['month','monthEnd','currency','kindFilter','accountFilter','tagFilter'])$(id).onchange=()=>{if($('month').value>$('monthEnd').value){if(id==='month')$('monthEnd').value=$('month').value;else $('month').value=$('monthEnd').value;}pageSize=150;bulkSelection.clear();render();};$('search').oninput=()=>{pageSize=150;bulkSelection.clear();render();};$('rows').onclick=e=>{const row=e.target.closest('[data-id]');if(row){if(bulkMode)toggleBulkRow(row.dataset.id);else openEditor(row.dataset.id);}};$('rows').onkeydown=e=>{if(['Enter',' '].includes(e.key)&&e.target.dataset.id){e.preventDefault();if(bulkMode)toggleBulkRow(e.target.dataset.id);else openEditor(e.target.dataset.id);}};$('issues').onclick=e=>{if(e.target.dataset.issueId)openEditor(e.target.dataset.issueId);};$('conflicts').onclick=e=>{if(e.target.dataset.conflict)chooseConflict(e.target.dataset.conflict,e.target.dataset.choice).catch(e=>toast(e.message));};
 $('settingsForm').onsubmit=async e=>{e.preventDefault();if(busy)return;const nextToken=$('token').value.trim();if(!nextToken){toast('请填写 GitHub 访问令牌。');return;}try{authHeaders(nextToken);}catch(err){toast(err.message);return;}resetBackupLabel();token=nextToken;if($('remember').checked){localStorage.setItem('financeledger-token',token);sessionStorage.removeItem('financeledger-token');}else{sessionStorage.setItem('financeledger-token',token);localStorage.removeItem('financeledger-token');}await sync(true);};$('refreshFromGitHub').onclick=()=>refreshFromGitHub();$('rebuildFromGitHub').onclick=()=>rebuildFromGitHub();$('disconnect').onclick=()=>{if(busy)return;token='';resetBackupLabel();localStorage.removeItem('financeledger-token');sessionStorage.removeItem('financeledger-token');$('token').value='';render();toast('已断开 GitHub，本地账本仍保留。');};$('backup').onclick=()=>backup().catch(e=>toast(e.message));$('exportJson').onclick=()=>download(JSON.stringify(currentLedger(),null,2),'账本.json','application/json');$('exportCsv').onclick=()=>download(csv(all()),'流水.csv','text/csv;charset=utf-8');$('restore').onclick=()=>$('restoreFile').click();$('restoreFile').onchange=e=>restore(e.target.files[0]).catch(e=>toast('恢复失败：'+e.message));
 $('exportPending').onclick=()=>exportPending().catch(e=>toast('导出失败：'+e.message));
 $('importPending').hidden=false;
 $('importPending').onclick=()=>$('pendingFile').click();
 $('pendingFile').onchange=e=>{
  const file=e.target.files[0];
  e.target.value='';
  importPending(file).catch(e=>toast('导入失败：'+e.message));
 };

 $('autoSync').onchange=()=>{
  localStorage.setItem('financeledger-auto-sync',String($('autoSync').checked));
  clearTimeout(syncTimer);
  if($('autoSync').checked){
   setAutoSyncPaused(false);syncFailures=0;syncRetryAt=0;syncRateLimitUntil=0;
   runAutoSync();
  }
 };
 $('cancelSync').onclick=()=>{
  $('cancelSync').disabled=true;
  syncController?.abort();
 };
 void refreshAutoNAV();void refreshHistoryRates();
 window.addEventListener('online',()=>{syncStatus();void refreshAutoNAV(true);void refreshHistoryRates(true);if(autoSyncEnabled()&&Date.now()>=syncRateLimitUntil)runAutoSync();else if(autoSyncEnabled())scheduleSync(syncRetryAt-Date.now());});
 window.addEventListener('offline',()=>syncStatus());
 // Refresh a visible ledger even when transaction auto-sync is disabled.
 const checkReport=()=>{if(!document.hidden&&['ledger','accounts','investments','planning'].includes(view))void refreshAutoNAV();};
 document.addEventListener('visibilitychange',checkReport);
 setInterval(checkReport,5*60_000);
 if(!localMode&&state.syncBatch&&token&&navigator.onLine&&!autoSyncPaused)sync(false,true);
 else runAutoSync();
}
function renderConvertedBalance(bs,date){
 const quotes=balanceQuotes(bs,date),result=convertedBalance(currencyBalances(bs),quotes.rates),data=activeFxArchive();
 $('convertedTotal').textContent=result.unknown.length?'余额未知':result.amount===null?'汇率暂不可用':money(result.amount,'CNY');
 $('refreshFx').disabled=!!fxArchiveRequest;
 const required=[...new Set(currencyBalances(bs).filter(b=>b.currency!=='CNY'&&b.amount!==0).map(b=>b.currency))];
 const dates=[...new Set(required.map(c=>quotes.dates[c]).filter(Boolean))].sort();
 const row=required.length?archiveRate(required[0],date):null;
 let status=dates.length?`参考汇率日期：${dates.join(' / ')} · ${row?'汇率归档':'公开备选参考'}`:required.length?'等待获取外币汇率':'当前余额均为人民币，无需折算';
 if(row&&row.date<date)status+=' · 沿用此前有效汇率';
 const check=data?.lastCheck;if(date===dayToday()&&check?.day===date){if(check.state==='published')status+=' · 今日已获取';else if(check.state==='carried')status+=' · 今日未发布或非交易日，已核对';else if(check.state==='failed')status+=' · 今日获取失败';if(Number.isFinite(Date.parse(check.checkedAt)))status+=' · 核对于 '+new Date(check.checkedAt).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});}
 if(row&&data?.asOf<date)status+=' · 当日尚未归档';
 if(row&&fxArchiveCached)status+=' · 本机缓存';
 if(fxArchiveRequest)status+=' · 正在更新';
 if(fxArchiveError&&required.length)status+=' · '+fxArchiveError;
 if(result.unknown.length)status+=' · '+bs.filter(b=>b.amount===null).map(b=>b.account+'（'+b.currency+'）').join('、')+' 缺少期初余额，未计算不完整总额';
 if(result.missing.length&&!fxArchiveRequest)status+=' · 缺少 '+result.missing.join('、')+' 汇率，未显示不完整的总额';
 $('fxStatus').textContent=status;
 $('fxRates').innerHTML=required.filter(c=>quotes.rates[c]).map(c=>`<span>1 ${escape(c)} ≈ ${quotes.rates[c].toFixed(6)} CNY</span>`).join('');
}
$('refreshFx').onclick=async()=>{const b=$('refreshFx');b.disabled=true;try{await refreshHistoryRates(true);}finally{b.disabled=!!fxArchiveRequest;if(view==='accounts')renderConvertedBalance(balancesAsOf(accountAsOf||dayToday()),accountAsOf||dayToday());}};
function renderBalanceShares(bs,details,date){
 const {rates}=balanceQuotes(bs,date),total=convertedBalance(currencyBalances(bs),rates).amount;
 const share=b=>{const rate=b.currency==='CNY'?1:rates[b.currency];return b.amount!==null&&total!==null&&total>0&&Number.isFinite(rate)?(b.amount*rate/total*100).toFixed(2)+'%':'—';};
 const currencies=currencyBalances(bs);document.querySelectorAll('[data-currency-share]').forEach(el=>{const b=currencies.find(b=>b.currency===el.dataset.currencyShare);el.textContent=b?share(b):'—';});
 document.querySelectorAll('[data-currency-cny]').forEach(el=>{const b=currencies.find(b=>b.currency===el.dataset.currencyCny),amount=b?convertedBalance([b],rates).amount:null;el.textContent=amount===null?(b?.amount===null?'（余额未知）':'（等待汇率）'):'(≈'+money(amount).replace('¥','￥')+')';});
 document.querySelectorAll('[data-account-share]').forEach(el=>{const b=details.find(b=>accountKey(b.account,b.currency)===el.dataset.accountShare);el.textContent=b?share(b):'—';el.title='按同一参考汇率折合CNY后，占全局CNY余额的比例';});
}
const projectsUI=createProjectsUI({ledger:currentLedger,state:()=>state,records:()=>currentLedger().records,escape,money,table,toast,download,openRecord:openEditor,schedule:scheduleSync,
 save:async(p,old)=>{await persist(s=>{const key='project:'+p.id,current=s.pendingMeta[key]||s.ledger.meta?.[key];if((current?.version??null)!==(old?.version??null))throw Error('项目已在另一个窗口改变，请重新打开后编辑。');const base=s.pendingMeta[key]?s.pendingMeta[key]._baseVersion:s.ledger.meta?.[key]?.version??null;return {...s,pendingMeta:{...s.pendingMeta,[key]:{...p,_baseVersion:base}}};});},
 resolve:async(id,choice)=>{await persist(s=>{const key='project:'+id,pendingMeta={...s.pendingMeta};if(choice==='remote')delete pendingMeta[key];else if(pendingMeta[key])pendingMeta[key]={...pendingMeta[key],_baseVersion:s.ledger.meta?.[key]?.version??null,version:uid()};return {...s,pendingMeta};});scheduleSync();}
});
let ledgerTools;
const ledgerAccountKey=accountKey;
function ledgerToolAccounts({reconcile=false,transfer=false}={}){
 const by=new Map();
 const add=(name,currency,amount)=>{
  if(!name||!currency)return;
  const id=ledgerAccountKey(name,currency);
  by.set(id,{id,name:kindLabel(canonicalAccountName(name)),currency,balance:amount});
 };
 const today=dayToday();
 if(reconcile){
  for(const r of all())add(r.account,r.currency);
  for(const snapshot of currentLedger().snapshots||[])for(const r of snapshot.balances||[])add(r.account.replace(/\s*\(\$\)/g,'').trim(),r.currency);
  for(const a of [...ACCOUNTS,'黄金余额'])if(![...by.keys()].some(id=>JSON.parse(id)[0]===a))add(a,/日元|ICOCA/.test(a)?'JPY':'CNY');
  for(const r of balancesAsOf(today))add(r.account,r.currency,r.amount);
 }else{
  const excluded=new Set(['国债余额','投资余额','理财余额','黄金余额','历史未记录',...(transfer?[]:['公积金','补充公积金'])]);
  for(const r of baseBalancesAsOf(today))if(!excluded.has(r.account)&&r.amount!==null)add(r.account,r.currency,r.amount);
 }
 return [...by.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.currency.localeCompare(b.currency));
}
function ledgerToolRecords(entries){
 const accounts=new Map(ledgerToolAccounts({transfer:!!entries[0]?.transferId}).map(a=>[a.id,a]));
 const now=new Date().toISOString();
 return entries.map(x=>{
  const a=accounts.get(x.accountId);
  if(!a||x.currency!==a.currency)throw Error('该账户缺少可确定的期初和币种，请先确认账户。');
  if(x.date>dayToday())throw Error('请不要填写未来日期的流水。');
  return {id:x.id,version:uid(),date:x.date,kind:x.type==='income'?'收入':x.type==='expense'?'支出':'-',category:x.category||(x.transferId?'账户转账':'未分类'),description:x.description||'',account:JSON.parse(a.id)[0],amount:['income','transfer-in'].includes(x.type)?-x.amount:x.amount,currency:x.currency,updatedAt:now,...(x.transferId?{transferGroup:x.transferId}:{}),...(x.sourceKey?{importSourceKey:x.sourceKey}:{})};
 });
}
function openLedgerTransfer(group,expense=null){
 const rows=expense?[expense]:all().filter(r=>r.transferGroup===group);
 const dialog=$('labTransferDialog'),host=$('labTransferRows'),submit=$('labTransferSave'),remove=$('labTransferDelete');
 if(!rows.length||dialog.open||submit.disabled)return;
 const save=async records=>{
  remove.disabled=true;
  try{
   await persist(s=>queueTransfer(s,rows,records));
   dialog.close();
   if(expense)$('editor').close();
   render();scheduleSync();
   toast(!records.length?'转账已整组删除。':expense?'已将这笔支出改为转账。':'转账已整组保存。');
  }finally{remove.disabled=false;}
 };
 $('labTransferTitle').textContent=expense?'将支出改为转账':'编辑账户转账';
 remove.hidden=!!expense;
 remove.onclick=async()=>{
  if(expense||submit.disabled||!confirm('删除整组转账和手续费？'))return;
  submit.disabled=true;
  try{await save([]);}catch(e){host.querySelector('[data-msg]').textContent=e.message;}
  finally{submit.disabled=false;}
 };
 let parts;
 submit.hidden=false;
 try{parts=expense?{out:expense}:transferParts(rows);}
 catch(e){
  submit.hidden=true;
  host.innerHTML=table(['账户','金额'],rows.map(r=>[r.account,money(r.amount,r.currency)]))+'<p role="alert" data-msg></p>';
  host.querySelector('[data-msg]').textContent=e.message;
  dialog.showModal();
  return;
 }
 const {out,incoming,fee}=parts;
 const fields=expense?$('recordForm').elements:null;
 host.replaceChildren();
 window.FinanceLedgerTools.mountTransfer(host,{
  getTransferAccounts:()=>ledgerToolAccounts({transfer:true}),submit,
  commit:entries=>save(ledgerToolRecords(entries))
 },{
  group,from:ledgerAccountKey(fields?.account.value||out.account,fields?.currency.value||out.currency),
  to:incoming?ledgerAccountKey(incoming.account,incoming.currency):'',
  amount:fields?.amount.value??out.amount,fee:fee?.amount,date:fields?.date.value??out.date,
  description:fields?.description.value??out.description
 });
 dialog.showModal();
}
const ledgerToolEntry=r=>({id:r.id,date:r.date,accountId:ledgerAccountKey(r.account,r.currency),type:r.kind==='收入'?'income':r.kind==='支出'?'expense':r.transferGroup?(r.amount<0?'transfer-in':'transfer-out'):'other',amount:Math.abs(r.amount),description:r.description,sourceKey:r.importSourceKey});
function setupLedgerTools(){
 const mq=matchMedia('(max-width:760px)'),search=$('search'),anchor=document.createComment('搜索原位置');
 search.before(anchor);
 const layout=()=>{if(mq.matches)$('labSearchSlot').append(search);else anchor.after(search);};
 $('labMetrics').open=!mq.matches;
 $('labMetrics').addEventListener('toggle',layoutLedgerMetrics);
 mq.addEventListener('change',layout);layout();
 const dialog=$('labWorkDialog');
 function buildTools(){
  return window.FinanceLedgerTools.mount($('labToolsMount'),{
   formatMoney:(value,currency)=>money(value,currency,'symbol',null),
   getAccounts:()=>ledgerToolAccounts(),
   getTransferAccounts:()=>ledgerToolAccounts({transfer:true}),
   getReconcileAccounts:()=>ledgerToolAccounts({reconcile:true}),
   getEntries:()=>all().map(ledgerToolEntry),
   getBalance:(id,date)=>{
    const [account,currency]=JSON.parse(id);
    return date>dayToday()?null:balancesAsOf(date).find(x=>x.account===account&&x.currency===currency)?.amount??null;
   },
   commit:async entries=>{
    const records=ledgerToolRecords(entries);
    validateLedger({schema:1,records});
    await persist(s=>{
     const active=visibleRecords(s.ledger,s.pending),ids=new Set(active.map(r=>r.id)),keys=new Set(active.map(r=>r.importSourceKey).filter(Boolean));
     if(records.length&&records.every(r=>r.transferGroup&&ids.has(r.id)))return s;
     for(const r of records){if(ids.has(r.id)||(r.importSourceKey&&keys.has(r.importSourceKey)))throw Error('账本已出现同一笔记录，请重新预览。');ids.add(r.id);if(r.importSourceKey)keys.add(r.importSourceKey);}
     return records.reduce((next,r)=>queueRecord(next,r),s);
    });
    render();scheduleSync();
   }
  });
 }
 document.querySelectorAll('[data-lab-tool]').forEach(b=>b.onclick=()=>{dialog.showModal();ledgerTools=buildTools();ledgerTools.open(b.dataset.labTool);});
 $('labWorkClose').onclick=()=>dialog.close();
 $('labTransferClose').onclick=()=>$('labTransferDialog').close();
 $('recordTransfer').onclick=()=>openLedgerTransfer(null,editingRecord);
}
setupLedgerTools();

start();

function renderBalanceTrend(){
 const ledger=currentLedger(),records=all(),unit=$('balanceTrendUnit').value;const points=getBalanceHistory(unit).map(p=>historicalPoint(p,$('balanceTrendFx').value==='current'));refreshHistoryRates();
 const valid=points.filter(p=>Number.isFinite(p.amount));const axis=$('balanceTrendAxis');$('balanceTrendPlot').classList.toggle('with-profit-axis',!!valid.length);if(!valid.length){axis.replaceChildren();$('balanceTrendDetail').hidden=true;$('balanceTrend').innerHTML='<p class="muted">等待汇率或可用余额记录。</p>';return;}
 const spacing=Number($('balanceTrendSpacing').value),width=Math.max($('balanceTrendScroll').clientWidth||320,80+Math.max(1,points.length-1)*spacing),height=spacing<25?300:spacing<50?270:240,pad=40,{min,max,ticks}=profitScale(valid.map(p=>p.amount)),range=max-min,x=i=>points.length===1?width/2:pad+i*(width-pad*2)/Math.max(1,points.length-1),y=value=>190-(value-min)/range*160;
 axis.innerHTML=`<span class="profit-axis-unit">元</span>${ticks.map(v=>`<span style="--axis-y:${y(v)}px"${v===0?' class="profit-axis-zero"':''}>${formatAmountAxis(v)}</span>`).join('')}`;
 const grid=ticks.map(v=>`<line x1="0" x2="${width}" y1="${y(v)}" y2="${y(v)}" stroke="${v===0?'#a68d86':'#e6ddda'}" stroke-width="${v===0?1.4:1}"/>`).join('');
 const step=Math.max(12,(width-pad*2)/Math.max(1,points.length-1)),bandWidth=points.length===1?spacing:step;
 let paths='',segment=[];for(let i=0;i<points.length;i++){const p=points[i];if(p.amount===null){if(segment.length)paths+=`<polyline points="${segment.join(' ')}"/>`;segment=[];}else segment.push(x(i)+','+y(p.amount));}if(segment.length)paths+=`<polyline points="${segment.join(' ')}"/>`;
 $('balanceTrend').innerHTML=`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="账户总余额折线图，月份由旧到新">${grid}<g fill="none" stroke="#98594c" stroke-width="2.5">${paths}</g>${points.map((p,i)=>`<text x="${x(i)}" y="220" fill="#826e69" font-size="11" ${spacing<25?`transform="rotate(-90 ${x(i)} 220)"`:spacing<50?`transform="rotate(-50 ${x(i)} 220)"`:""} text-anchor="${spacing<50?"end":"middle"}">${p.key}</text>${p.amount===null?'':`<g class="${p.key===selectedBalancePoint?'balance-trend-selected':''}" tabindex="0" role="button" aria-pressed="${p.key===selectedBalancePoint}" aria-label="${p.key} 总余额 ${money(p.amount)}" data-balance-month="${p.month}" data-balance-key="${p.key}" data-balance-date="${p.date}" data-balance-amount="${p.amount}"><title>${p.month} ${money(p.amount)}</title><rect class="balance-point-hit" x="${x(i)-bandWidth/2}" y="14" width="${bandWidth}" height="180" fill="transparent"/><circle cx="${x(i)}" cy="${y(p.amount)}" r="${spacing<25?3:5}" fill="#98594c"/></g>`}`).join('')}</svg>`;
 if(selectedBalancePoint){const p=points.find(p=>p.key===selectedBalancePoint);$('balanceTrendDetail').hidden=!p||p.amount===null;if(p&&p.amount!==null)$('balanceTrendDetail').textContent=p.key+' 账户总余额：'+money(p.amount)+' CNY · '+($('balanceTrendFx').value==='current'?'按今日归档汇率':'按历史参考汇率')+(p.rateDates.length?' · 汇率日 '+p.rateDates.join('、'):'');}
 if(balanceTrendToLatest){requestAnimationFrame(()=>{$('balanceTrendScroll').scrollLeft=$('balanceTrendScroll').scrollWidth;});balanceTrendToLatest=false;}
}
function showBalancePoint(ev){const p=ev.target.closest('[data-balance-month]');if(!p||p.dataset.balanceDate>dayToday())return;selectedBalancePoint=p.dataset.balanceKey;accountAsOf=p.dataset.balanceDate;renderAccounts();}
$('balanceTrend').onclick=showBalancePoint;$('balanceTrend').onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();showBalancePoint(ev);}};
function clearBalanceTrendSelection(){
 selectedBalancePoint=null;$('balanceTrendDetail').hidden=true;
 const old=$('balanceTrend').querySelector('.balance-trend-selected');
 if(old){old.classList.remove('balance-trend-selected');old.setAttribute('aria-pressed','false');}
}
document.addEventListener('click',ev=>{if(!ev.target.closest('[data-balance-month]'))clearBalanceTrendSelection();});

$('balanceDate')?.addEventListener('change',event=>{
 const input=event.currentTarget;
 if(!input.validity.valid){input.value=accountAsOf||dayToday();return;}
 accountAsOf=input.value||null;
 selectedBalancePoint=null;
 $('balanceTrendDetail').hidden=true;
 renderAccounts();
});

for(const id of ['balanceTrendUnit','balanceTrendSpacing','balanceTrendFx'])$(id).onchange=()=>{balanceTrendToLatest=true;selectedBalancePoint=null;$('balanceTrendDetail').hidden=true;renderBalanceTrend();};
let balanceTrendWidth=0,balanceTrendFrame;
new ResizeObserver(()=>{const w=$('balanceTrendScroll').clientWidth;if(!w||w===balanceTrendWidth||view!=='accounts')return;balanceTrendWidth=w;cancelAnimationFrame(balanceTrendFrame);balanceTrendFrame=requestAnimationFrame(()=>renderBalanceTrend());}).observe($('balanceTrendScroll'));


async function saveFinanceMeta(key,value){await persist(s=>({...s,pendingMeta:{...s.pendingMeta,[key]:value}}));scheduleSync();}
async function saveMilestones(additions){
 try{
  await persist(s=>{
   const pendingMeta={...s.pendingMeta};
   for(const [key,date] of Object.entries(additions)){
    if(!s.ledger.meta?.[key]&&!pendingMeta[key])pendingMeta[key]=date;
   }
   return {...s,pendingMeta};
  });
  syncStatus();scheduleSync();
 }catch{toast('首次达标日期暂未保存，请重新打开资产规划重试。');}
}
const financeUI=createFinanceUI({renderOverview,currentEstimate:effectiveInvestment,valuationStatus:dateValuationStatus,valuationReport,saveRowValuations,historyProjection,saveMilestones,escape,money,table,today:dayToday,toast,saveMeta:saveFinanceMeta,ledger:currentLedger,records:all,openRecord:openEditor,openInvestment,saveBreakdown,assetTotal:investmentAssetTotal,dailyBalanceHistory:()=>{refreshHistoryRates();const a=activeFxArchive();if(token&&!localMode&&!a)return [];return getBalanceHistory('day').filter(p=>!a||p.date<a.start||(p.date<=a.asOf&&(p.date<dayToday()||a.rates[p.date]?.sourceDate===p.date))).map(p=>historicalPoint(p));}});
function renderPlanning(refresh=true){
 if(refresh)void refreshAutoNAV();void refreshHistoryRates();
 const date=dayToday(),balances=balancesAsOf(date);
 financeUI.planning(balances,all(),currentLedger(),balanceQuotes(balances,date).rates,date,investmentAssetTotal(date));

}
function renderInvestments(refresh=true){if(refresh)void refreshAutoNAV();void refreshHistoryRates();const date=dayToday();financeUI.investments(balancesAsOf(date),all(),date);}
let diagnostics=[];try{diagnostics=JSON.parse(localStorage.getItem('financeledger-diagnostics')||'[]');}catch{}
function logEvent(event,result,ms=0){diagnostics.push({at:new Date().toISOString(),event,result,durationMs:Math.round(ms),version:'42'});diagnostics=diagnostics.slice(-300);try{localStorage.setItem('financeledger-diagnostics',JSON.stringify(diagnostics));}catch{}}
window.addEventListener('error',()=>logEvent('script','error'));window.addEventListener('unhandledrejection',()=>logEvent('promise','error'));
async function logDump(){let windows=[];if(localMode){try{windows=(await jsonFetch('/api/logs')).events;}catch{}}return {version:42,at:new Date().toISOString(),device:localMode?'Windows':'Browser',events:diagnostics,windows};}
$('exportLogs').onclick=async()=>download(JSON.stringify(await logDump(),null,2),'诊断日志.json','application/json');
$('dumpLogs').onclick=async()=>{let device=localStorage.getItem('financeledger-device-id');if(!device){device=uid();localStorage.setItem('financeledger-device-id',device);}await saveFinanceMeta('diagnostics:'+device,await logDump());await sync();$('logStatus').textContent=pendingCount()?'日志已保存在本机，等待同步。':'日志已转储到私有仓库账本数据的 diagnostics 区域。';};

const tradeForm=$('recordForm').elements;
let tradeChoices,previousPlatform='';
function initTradeOptions(record,quick){
 const {choices,selected,platform}=tradeOptions(record,quick);
 tradeChoices=choices;
 const asset=tradeForm.investmentAsset;
 const prompt=quick?.market==='us'?'请选择美股标的':'请选择资产';
 asset.replaceChildren(new Option(prompt,''),...[...choices].map(([id,row])=>new Option(row.label,id)));
 asset.value=selected;
 refreshPlatforms(platform,true);
}
function syncPlatformCategory(){
 const {category,investmentPlatform}=tradeForm;
 if(!category.value||category.value===previousPlatform)category.value=investmentPlatform.value;
 previousPlatform=investmentPlatform.value;
}
function refreshPlatforms(preferred=tradeForm.investmentPlatform.value,initial=false){
 const {investmentAsset,investmentPlatform}=tradeForm;
 const asset=tradeChoices.get(investmentAsset.value);
 const platforms=asset?.platforms||(preferred?[preferred]:[]);
 const value=platforms.includes(preferred)?preferred:platforms.length===1?platforms[0]:'';
 const placeholder=asset?'请选择平台':'请先选择资产';
 investmentPlatform.replaceChildren(...(platforms.length===1?[]:[new Option(placeholder,'')]),
  ...platforms.map(name=>new Option(platformName(name),name)));
 investmentPlatform.value=value;
 investmentPlatform.disabled=!platforms.length;
 if(initial)previousPlatform=value;
 else syncPlatformCategory();
}
function investmentHint(){
 const isTrade=!$('investmentFields').hidden,action=tradeForm.investmentAction.value;
 const needsAccount=!isTrade||action!=='valuation';
 $('editorAccountField').hidden=!needsAccount;
 tradeForm.account.disabled=!needsAccount;
 $('editorAccountLabel').textContent=!isTrade?'账户':action==='buy'?'付款账户':'收款账户';
 if(!isTrade)return;
 document.querySelectorAll('[data-sell-only]').forEach(el=>el.hidden=action!=='sell');
 $('amountHint').textContent=({
  buy:'填写买入金额；更新现金和本金，不更新持仓市值。',
  sell:'填写卖出到账金额（正负均可），自动按入账保存；持仓市值请另录估值。',
  valuation:'填写当前持仓估值；只更新持仓，不改变现金账户。',
  dividend:'填写现金分红到账金额，自动按入账保存；持仓价值不变。'
 })[action];
}
function investmentActionChanged(){
 tradeForm.kind.value=editorTrade;
 hint();
 investmentHint();
}
tradeForm.investmentAction.onchange=investmentActionChanged;
tradeForm.investmentAsset.onchange=()=>{refreshPlatforms();investmentActionChanged();};
tradeForm.investmentPlatform.onchange=syncPlatformCategory;
for(const field of [tradeForm.amount,tradeForm.date,tradeForm.currency])field.addEventListener('input',()=>refreshRefundLink());
$('fxPurchaseSearch').addEventListener('input',refreshFxPurchaseLink);
$('fxPurchaseLater').addEventListener('change',refreshFxPurchaseLink);
$('fxPurchaseClear').addEventListener('click',()=>{fxSelected.clear();refreshFxPurchaseLink();});
$('fxPurchaseList').addEventListener('change',event=>{const el=event.target.closest('input[data-fx-id]');if(!el)return;if(el.checked)fxSelected.add(el.dataset.fxId);else fxSelected.delete(el.dataset.fxId);refreshFxPurchaseLink();});
for(const key of ['date','currency','amount'])$('recordForm').elements[key].addEventListener(key==='amount'?'input':'change',refreshFxPurchaseLink);
$('refundSearch').addEventListener('input',()=>refreshRefundLink());
for(const id of ['refundIncludeLater','refundIncludeOtherCurrencies'])$(id).addEventListener('change',()=>refreshRefundLink());
$('refundEquivalentAmount').addEventListener('input',()=>refreshRefundLink());
$('refundOriginal').addEventListener('change',event=>{const el=event.target.closest('input[data-refund-id]');if(!el)return;if(el.checked)refundSelected.add(el.dataset.refundId);else refundSelected.delete(el.dataset.refundId);$('refundEquivalentAmount').value='';refreshRefundLink();});
$('refundClear').addEventListener('click',()=>{refundSelected.clear();refreshRefundLink();});
tradeForm.kind.onchange=()=>{
 hint();
 investmentHint();
};
function renderEditorOptions(){renderFilterOptions();}

let optionsRecords,optionsMeta;
function renderFilterOptions(){const rs=all(),meta=currentLedger().meta;if(optionsRecords===rs&&optionsMeta===meta)return;optionsRecords=rs;optionsMeta=meta; const accounts=[...new Set([...ACCOUNTS,...rs.map(r=>r.account)])].sort();const selected=filterValues($('accountFilter')).map(canonicalAccountName);$('accountFilter').innerHTML='<option value="">全部账户</option>'+accounts.map(a=>`<option value="${escape(a)}">${escape(kindLabel(a))}</option>`).join('');setFilterValues($('accountFilter'),selected);
 const editorAccount=canonicalAccountName($('accountOptions').value);$('accountOptions').innerHTML=accounts.map(a=>`<option value="${escape(a)}">${escape(kindLabel(a))}</option>`).join('');if(accounts.includes(editorAccount))$('accountOptions').value=editorAccount;$('categoryOptions').innerHTML=[...new Set(rs.map(r=>r.category).filter(Boolean))].slice(-500).map(a=>`<option value="${escape(a)}"></option>`).join('');
 const tagSelected=filterValues($('tagFilter')),tags=[...new Set([...rs.flatMap(r=>tagsOf(r,currentLedger().meta)),...tagSelected])].sort();$('tagFilter').innerHTML='<option value="">全部标签</option>'+tags.map(t=>`<option>${escape(t)}</option>`).join('');setFilterValues($('tagFilter'),tagSelected);$('tagOptions').innerHTML=availableTags(rs,meta,tagsOf).filter(t=>!t.deleted).map(t=>t.name).map(t=>`<option value="${escape(t)}"></option>`).join('');}

let editingTag=null;
function tagChoices(){return availableTags(all(),currentLedger().meta,tagsOf);}
function pickerMarkup(selected){const items=tagChoices().filter(t=>!t.deleted||selected.includes(t.name));for(const name of selected)if(!items.some(t=>t.name===name))items.push({name,description:''});return items.map(t=>`<button type="button" class="secondary tag-choice ${selected.includes(t.name)?'tag-chosen':''}" aria-pressed="${selected.includes(t.name)}" data-pick-tag="${escape(t.name)}" title="${escape(t.description||'')}">${escape(t.name)}</button>`).join('');}
function renderTagPicker(){const input=$('recordForm').elements.tags;$('tagPicker').innerHTML=pickerMarkup(resolveTags(normalizeTags(input.value),currentLedger().meta));}
$('tagPicker').onclick=ev=>{const b=ev.target.closest('[data-pick-tag]');if(!b)return;const input=$('recordForm').elements.tags;input.value=toggleTag(resolveTags(normalizeTags(input.value),currentLedger().meta),b.dataset.pickTag).join('，');renderTagPicker();};
$('recordForm').elements.tags.addEventListener('input',renderTagPicker);
function renderTagManager(){const query=$('tagSearch').value.trim().toLowerCase(),items=tagChoices().filter(t=>(t.name+' '+t.description).toLowerCase().includes(query));$('tagManagerList').innerHTML=items.map(t=>`<div class="tag-manager-row"><div><strong>${escape(t.name)}${t.deleted?'（已删除）':''}</strong><small>${t.count} 笔 · ${escape(t.description||'暂无说明')}</small></div><div><button type="button" class="secondary" data-edit-tag="${escape(t.id)}">编辑</button><button type="button" class="${t.deleted?'secondary':'danger'}" data-toggle-tag="${escape(t.id)}">${t.deleted?'恢复':'删除'}</button></div></div>`).join('')||'<p>没有匹配的标签。</p>';}
function editTag(t){editingTag=t;$('tagName').value=t?.name||'';$('tagDescription').value=t?.description||'';$('tagEditTitle').textContent=t?'编辑标签':'新增标签';$('tagError').textContent='';}
function openTags(){editTag(null);renderTagManager();$('tagManager').showModal();}
$('manageTags').onclick=openTags;$('editorManageTags').onclick=openTags;$('closeTags').onclick=()=>$('tagManager').close();$('tagSearch').oninput=renderTagManager;$('newTag').onclick=()=>editTag(null);
$('tagManagerList').onclick=async ev=>{const edit=ev.target.closest('[data-edit-tag]'),toggle=ev.target.closest('[data-toggle-tag]'),id=edit?.dataset.editTag||toggle?.dataset.toggleTag,t=tagChoices().find(t=>t.id===id);if(!t)return;if(edit){editTag(t);$('tagName').focus();return;}await saveFinanceMeta('tag:'+t.id,{...t,deleted:!t.deleted,updatedAt:new Date().toISOString()});renderTagManager();renderTagPicker();render();};
$('tagEditForm').onsubmit=async ev=>{ev.preventDefault();try{const existing=editingTag||{id:uid(),aliases:[]},catalog={items:tagChoices()},t=updateTag(existing,{name:$('tagName').value,description:$('tagDescription').value,deleted:existing.deleted},catalog);await saveFinanceMeta('tag:'+t.id,t);editTag(t);renderTagManager();renderTagPicker();render();toast('标签已保存，将随账本同步。');}catch(err){$('tagError').textContent=err.message;}};
$('tagManager').addEventListener('close',()=>{renderTagPicker();render();});
new MutationObserver(()=>{if($('editor').open)renderTagPicker();}).observe($('editor'),{attributes:true,attributeFilter:['open']});

function renderBulkToolbar(){const linked=$('linkedRefundsOnly');linked.setAttribute('aria-pressed',String(linkedRefundsOnly));linked.classList.toggle('primary',linkedRefundsOnly);linked.classList.toggle('secondary',!linkedRefundsOnly);$('batchTags').textContent=bulkMode?'退出批量选择':'批量改标签';$('batchActions').hidden=!bulkMode;$('batchCount').textContent=`已选择 ${bulkSelection.size} 笔`;$('batchOpen').disabled=!bulkSelection.size;$('batchUndo').hidden=!bulkUndo;}
function toggleBulkRow(id){if(all().some(r=>r.id===id&&r.transferGroup))return;if(bulkSelection.has(id))bulkSelection.delete(id);else bulkSelection.add(id);renderLedger();}
$('linkedRefundsOnly').onclick=()=>{linkedRefundsOnly=!linkedRefundsOnly;pageSize=150;bulkSelection.clear();renderLedger();};
$('batchTags').onclick=()=>{bulkMode=!bulkMode;bulkSelection.clear();renderLedger();};
$('batchSelectAll').onclick=()=>{bulkSelection=new Set(filtered().filter(r=>!r.transferGroup).map(r=>r.id));renderLedger();};$('batchClearSelection').onclick=()=>{bulkSelection.clear();renderLedger();};
function renderBulkPreview(){const chosen=resolveTags(normalizeTags($('bulkTagInput').value),currentLedger().meta),mode=$('bulkTagMode').value;$('bulkTagFields').hidden=mode==='clear';$('bulkTagPicker').innerHTML=pickerMarkup(chosen);$('bulkPreview').textContent=bulkDraft.slice(0,3).map(r=>{try{return `${r.date} ${r.category||r.description}：${changeTags(tagsOf(r,currentLedger().meta),chosen,mode).join('、')||'无标签'}`;}catch(e){return e.message;}}).join('；')+(bulkDraft.length>3?'；…':'');}
$('batchOpen').onclick=()=>{const meta=currentLedger().meta;bulkDraft=filtered().filter(r=>bulkSelection.has(r.id)).map(r=>({...r,_tagsAtOpen:tagsOf(r,meta)}));$('bulkScope').textContent=`将修改选中的 ${bulkDraft.length} 笔流水（含已选但尚未加载显示的记录）。只改标签，不改金额、日期和账户。`;$('bulkTagInput').value='';$('bulkTagMode').value='add';$('bulkError').textContent='';renderBulkPreview();$('bulkTagEditor').showModal();};
$('closeBulkTags').onclick=()=>$('bulkTagEditor').close();$('bulkTagInput').oninput=renderBulkPreview;$('bulkTagMode').onchange=renderBulkPreview;
$('bulkTagPicker').onclick=ev=>{const b=ev.target.closest('[data-pick-tag]');if(!b)return;$('bulkTagInput').value=toggleTag(resolveTags(normalizeTags($('bulkTagInput').value),currentLedger().meta),b.dataset.pickTag).join('，');renderBulkPreview();};
$('bulkTagForm').onsubmit=async ev=>{ev.preventDefault();if(bulkSaving)return;bulkSaving=true;$('bulkSave').disabled=true;try{const mode=$('bulkTagMode').value,chosen=resolveTags(normalizeTags($('bulkTagInput').value),currentLedger().meta);if(mode!=='clear'&&!chosen.length)throw Error('请先选择至少一个标签。');const changes=bulkDraft.flatMap(old=>{const tags=changeTags(old._tagsAtOpen,chosen,mode);if(JSON.stringify(tags)===JSON.stringify(old._tagsAtOpen))return [];const {_tagsAtOpen,...record}=old;return [{old,record:{...record,tags,tagSource:{method:'manual',at:new Date().toISOString(),reviewed:true},version:uid(),updatedAt:new Date().toISOString()}}];});if(!changes.length){$('bulkError').textContent='所选流水的标签已符合要求，无需修改。';return;}await persist(s=>queueRecordBatch(s,changes));bulkUndo=changes.map(c=>({id:c.old.id,version:c.record.version,tags:c.old.tags,tagSource:c.old.tagSource}));$('bulkTagEditor').close();bulkSelection.clear();render();scheduleSync();toast(`已修改 ${changes.length} 笔标签，可撤销上次批量修改。`);}catch(e){$('bulkError').textContent=e.message;}finally{bulkSaving=false;$('bulkSave').disabled=false;}};
$('batchUndo').onclick=async()=>{if(!bulkUndo||bulkSaving)return;bulkSaving=true;try{const records=new Map(all().map(r=>[r.id,r])),changes=bulkUndo.map(saved=>{const old=records.get(saved.id);if(!old||old.version!==saved.version)throw Error('这批流水之后已有新修改，为避免覆盖，请手动修改标签。');const record={...old,version:uid(),updatedAt:new Date().toISOString()};if(saved.tags===undefined)delete record.tags;else record.tags=saved.tags;if(saved.tagSource===undefined)delete record.tagSource;else record.tagSource=saved.tagSource;return {old,record};});await persist(s=>queueRecordBatch(s,changes));bulkUndo=null;render();scheduleSync();toast('已撤销上次批量标签修改。');}catch(e){toast(e.message);}finally{bulkSaving=false;}};

function openInvestment(quick){
 openEditor();
 initTradeOptions(null,quick);
 tradeForm.investmentAction.value=quick.action;
 tradeForm.currency.value='CNY';
 tradeForm.category.value=tradeForm.investmentPlatform.value;
 investmentActionChanged();
}
async function saveBreakdown(date,rows,old=null){if(!date)throw Error('请选择估值日期。');const valuations=buildPlatformValuations(rows);
 const products=valuations.find(v=>v.investment.products)?.investment.products;
 if(!products&&old&&date!==old.date&&portfolioBefore(all(),old,date).productStart)
  throw Error('历史美股合并估值不能移到标的拆分之后。');
 if(products){
  const opening=products.some(p=>p.principal!==undefined);
  const before=portfolioBefore(all(),old,date);
  if(before.productPositions.some(p=>p.platform===exchange && !products.some(row=>productKey(row)===p.key)))
   throw Error('账本新增了场内持仓，请重新打开估值并核对。');
  if(opening){
   if(all().some(r=>r.id!==old?.id&&r.investment?.products?.some(p=>p.principal!==undefined)))
    throw Error('账本已有首次拆分，请选择该日或之后的日期，重新打开估值。');
   checkPrincipal(products,before);
  }else if(!before.productStart)throw Error('请先完成首次拆分。');
 }
 if(old&&!valuations.some(v=>v.investment.asset==='fund'))throw Error('编辑股票估值时请保留股票行。');
 const changes=valuations.map(v=>{
  const previous=v.investment.asset==='fund'?old:null;
  // Two devices initializing the same holdings must conflict instead of double-seeding them.
  const initial=v.investment.products?.some(p=>p.principal!==undefined);
  const id=previous?.id||(initial?'equity-products-opening':uid());
  const record={...previous,...v,id,version:uid(),date,account:'-',currency:'CNY',updatedAt:new Date().toISOString(),deleted:false};
  return {record,old:previous};
 });
 validateLedger({schema:1,records:changes.map(c=>c.record)});
 await persist(s=>changes.reduce((next,c)=>queueRecord(next,c.record,c.old),s));
 render();scheduleSync();
}

let providentOld=[],providentBusy=false;
function providentPreview(){const f=$('providentForm'),withdraw=f.elements.action.value==='withdraw';$('providentBankLabel').hidden=!withdraw;$('providentPreview').textContent=withdraw?'自动保存两笔账户往来：公积金账户减少，银行卡等额增加。不是新的收入，总资产不因提取改变。':'记录本次实际缴存到账的总额（个人＋单位，若有）。公积金余额和当期收入增加；以后提取不再重复算收入。';}
function openProvident(old=null){const f=$('providentForm');f.reset();providentOld=old?all().filter(r=>r.provident?.group===old.provident.group):[];f.elements.date.value=old?.date||dayToday();f.elements.action.value=old?.provident?.action||'deposit';f.elements.action.disabled=!!old;f.elements.account.value=old?.provident?.account||'公积金';f.elements.amount.value=old?Math.abs(old.amount):'';f.elements.note.value=old?.description||'';const bank=old?.provident?.bank||'中行';f.elements.bank.innerHTML=[...new Set(['中行','招行','建行','微众',...(bank?[bank]:[])])].map(b=>`<option value="${escape(b)}">${escape(b)}</option>`).join('');f.elements.bank.value=bank;$('providentError').textContent='';$('deleteProvident').hidden=!old;$('providentTitle').textContent=old?'编辑公积金记录':'公积金缴存 / 提取';providentPreview();$('providentEditor').showModal();}
$('recordProvident').onclick=()=>{$('editor').close();openProvident();};$('accountProvident').onclick=()=>openProvident();$('closeProvident').onclick=()=>$('providentEditor').close();$('providentForm').elements.action.onchange=providentPreview;
async function persistProvident(changes){await persist(s=>{const current=new Map(visibleRecords(s.ledger,s.pending).map(r=>[r.id,r]));for(const c of changes)if(c.old&&current.get(c.old.id)?.version!==c.old.version)throw Error('这组记录已有新修改，请关闭后重新打开。');return changes.reduce((next,c)=>queueRecord(next,c.record,c.old),s);});render();scheduleSync();}
$('providentForm').onsubmit=async ev=>{ev.preventDefault();if(providentBusy)return;providentBusy=true;$('saveProvident').disabled=true;try{const f=$('providentForm'),action=f.elements.action.value,account=f.elements.account.value,bank=f.elements.bank.value,entries=providentEntries({action,account,bank,amount:f.elements.amount.value,note:f.elements.note.value});if(providentOld.length&&providentOld.length!==entries.length)throw Error('这组记录不完整，请先核对对应流水。');const group=providentOld[0]?.provident.group||uid(),changes=entries.map((entry,index)=>{const old=providentOld.find(r=>r.provident.side===index);return {old,record:{...old,...entry,id:old?.id||uid(),version:uid(),date:f.elements.date.value,updatedAt:new Date().toISOString(),deleted:false,provident:{group,action,account,bank:action==='withdraw'?bank:null,side:index}}};});validateLedger({schema:1,records:changes.map(c=>c.record)});await persistProvident(changes);$('providentEditor').close();toast(action==='withdraw'?'提取已保存：两边账户同时更新，不重复计收入。':'缴存已记入公积金账户和收入。');}catch(e){$('providentError').textContent=e.message;}finally{providentBusy=false;$('saveProvident').disabled=false;}};
$('deleteProvident').onclick=async()=>{if(providentBusy||!providentOld.length||!confirm('删除这组公积金记录？提取记录会同时删除两边的账户往来。'))return;providentBusy=true;try{await persistProvident(providentOld.map(old=>({old,record:{...old,deleted:true,version:uid(),updatedAt:new Date().toISOString()}})));$('providentEditor').close();toast('已删除这组公积金记录。');}catch(e){$('providentError').textContent=e.message;}finally{providentBusy=false;}};

const sidebarToggle = $('sidebarToggle');
sidebarToggle.onclick = () => {
 const collapsed = document.body.classList.toggle('sidebar-collapsed');
 sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
 sidebarToggle.title = collapsed ? '展开菜单' : '收起菜单';
 sidebarToggle.setAttribute('aria-label', sidebarToggle.title);
};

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
