import {convertedBalance,parseRates,FX_URL} from './fx.mjs';
import {isInvestment,isValuation} from './finance.mjs';
export const ROLES={expense:'支出',refund:'退款',reimbursement:'报销 / 回款',exclude:'资金往来 / 不计入',review:'待核对'};
export const GROUPS=['机票 / 长途交通','铁路 / 长途客运','住宿','餐饮','当地交通','门票 / 预约','购物 / 代购','签证 / 通信','行李寄存','旅行用品','行程分摊 / 酬谢','换汇 / 储值（不计入）','手机购置','平板 / 手写笔','主机硬件','外设 / 装机工具','存储 / NAS','耳机 / 音箱','手表 / 手环','游戏机 / 手柄','游戏购买 / 充值','手机 / 平板配件','维修 / 零件','GPT订阅 / 礼品卡','GPT API','软件 / 数字订阅','家人出资 / 转售回款'];
export function projectItemGroup(item,record){const g=item.group?.trim();return g&&g!=='其它'?g:'待分类：'+(record?.description||record?.category||'未说明用途').replace(/\s+/g,' ').slice(0,60);}
export function projectCashFlow(item,record){const incoming=['refund','reimbursement'].includes(item.role)||(!['expense','refund','reimbursement'].includes(item.role)&&record.amount<0);return {incoming,amount:Math.abs(item.amountOverride??record.amount),sign:incoming?'+':'-'};}
// Display only: ties retain the saved association order; records without a date follow dated records.
export function chronologicalProjectItems(items, lookup){
 return [...items].sort((a,b)=>(lookup.get(a.recordId)?.date||'9999-12-31').localeCompare(lookup.get(b.recordId)?.date||'9999-12-31'));
}
export function candidatePage(records,page=1,size=100){const pages=Math.max(1,Math.ceil(records.length/size)),current=Math.max(1,Math.min(pages,page));return {page:current,pages,total:records.length,records:records.slice((current-1)*size,current*size)};}
// Candidate-only filter: never change the underlying records or linked items.
export function filterProjectCandidates(records,project,projects,{from=project.start,to=project.end,query='',excludeRelated=false}={}){
 const used=new Set(project.items.map(i=>i.recordId));
 const otherLinked=new Set(projects.filter(p=>p&&!p.deleted&&p.id!==project.id).flatMap(p=>p.items.map(i=>i.recordId)));
 const q=query.toLowerCase();
 const matches=records.filter(r=>!r.deleted&&!used.has(r.id)&&r.date>=from&&r.date<=to&&(!q||[r.category,r.description,r.account,r.date].join(' ').toLowerCase().includes(q))&&(!excludeRelated||(!otherLinked.has(r.id)&&!isInvestment(r)&&!isValuation(r))));
 matches.sort((a,b)=>b.date.localeCompare(a.date)||(b.source?.row??0)-(a.source?.row??0));
 return {matches,otherLinked};
}
export function validateProject(p,recordIds){
 if(!p||typeof p.id!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>120||typeof p.version!=='string'||!['draft','confirmed'].includes(p.status)||!Array.isArray(p.items))throw Error('项目格式无效');
 for(const d of [p.start,p.end])if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||Number.isNaN(Date.parse(d)))throw Error('项目日期无效');
 if(p.start>p.end)throw Error('起始日期不能晚于结束日期');
 if(p.groups!==undefined&&(!Array.isArray(p.groups)||p.groups.length>100||p.groups.some(g=>typeof g!=='string'||!g.trim()||g.length>60)))throw Error('分项最多100个，每项最多60字');
 const ids=new Set;for(const i of p.items){if(!i||!recordIds.has(i.recordId)||ids.has(i.recordId)||!ROLES[i.role])throw Error('项目含无效、重复流水或归类');if(i.amountOverride!==undefined&&(!Number.isFinite(i.amountOverride)||i.amountOverride<0))throw Error('项目调整金额无效');ids.add(i.recordId);}
 for(const[c,r]of Object.entries(p.rates??{}))if(!['CNY','USD','JPY','GBP','HKD','EUR'].includes(c)||!Number.isFinite(r)||r<=0)throw Error('项目汇率无效');
 if(p.rates?.CNY!==undefined&&p.rates.CNY!==1)throw Error('人民币汇率必须为1');
 return p;
}
export function projectTotals(project,records){
 const lookup=new Map(records.map(r=>[r.id,r])),map=new Map;let review=0,excluded=0,missing=0;
 for(const item of project.items){const r=lookup.get(item.recordId);if(!r||r.deleted){missing++;continue;}if(item.role==='review'){review++;continue;}if(item.role==='exclude'){excluded++;continue;}
  const v=map.get(r.currency)||{currency:r.currency,gross:0,refunds:0,reimbursements:0,net:0};const field={expense:'gross',refund:'refunds',reimbursement:'reimbursements'}[item.role];v[field]+=Math.round(Math.abs(item.amountOverride??r.amount)*100);map.set(r.currency,v);
 }const currencies=[...map.values()].map(v=>({...v,gross:v.gross/100,refunds:v.refunds/100,reimbursements:v.reimbursements/100,net:(v.gross-v.refunds-v.reimbursements)/100}));
 const converted={};for(const k of ['gross','refunds','reimbursements','net'])converted[k]=convertedBalance(currencies.map(c=>({currency:c.currency,amount:c[k]})),project.rates??{CNY:1});
 return {currencies,converted,review,excluded,missing};
}
export function mergeProjectMeta(remote,pending){
 const result={...remote};const conflicts=[];
 for(const[k,v]of Object.entries(pending)){if(!k.startsWith('project:')){result[k]=v;continue;}const current=remote?.[k];if(current?.version===v.version){result[k]=current;continue;}if((current?.version??null)!==(v._baseVersion??null)){conflicts.push(k);continue;}const {_baseVersion,...clean}=v;result[k]=clean;}
 return {meta:result,conflicts};
}
// Keep the same live detail region and make the expanded view an ordinary reading page.
// A dedicated history state sits underneath native modal entries (dialog-back.js copies
// existing history.state). Hence one Back closes an editor/picker first, then this page.
export function mountRegionFullscreen({heading, content, title, onClose}) {
 const doc=heading.ownerDocument, win=doc.defaultView, root=doc.documentElement, history=win.history;
 const page=doc.createElement('section'), open=doc.createElement('button'), close=doc.createElement('button');
 const placeholder=doc.createElement('div'), head=doc.createElement('header'), label=doc.createElement('h2');
 const historyKey='financeRegionPage';let saved=null,sequence=0,exitPending=false,returningToInline=false;
 const glyph=(expanded=false)=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${expanded?'M4 10h6V4M20 10h-6V4M4 14h6v6M20 14h-6v6':'M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5'}"/></svg>`;
 page.id=content.id+'FullscreenPage';page.className='ledger-region-page';page.hidden=true;page.setAttribute('role','main');
 label.id=page.id+'Title';label.textContent=title;page.setAttribute('aria-labelledby',label.id);
 head.className='ledger-region-page-heading';
 for(const [button,expanded] of [[open,false],[close,true]]){
  const action=expanded?'退出全屏':'全屏查看';button.type='button';button.className='secondary ledger-region-icon';button.innerHTML=glyph(expanded);button.title=action;
  button.setAttribute('aria-label',title+' · '+action);
 }
 open.setAttribute('aria-controls',page.id);open.setAttribute('aria-expanded','false');
 head.append(label,close);page.append(head);doc.body.append(page);
 heading.classList.add('ledger-region-heading');heading.append(open);
 content.classList.add('ledger-detail-scroll');placeholder.className='ledger-region-placeholder';placeholder.setAttribute('aria-hidden','true');
 if(heading.tagName==='SUMMARY'){
  // The bounded inline table remains keyboard-scrollable and named by its heading.
  if(!heading.id)heading.id=content.id+'InlineTitle';
  content.setAttribute('role','region');content.setAttribute('aria-labelledby',heading.id);content.tabIndex=0;
  for(const type of ['keydown','keyup'])open.addEventListener(type,event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation();});
 }
 function restore(){
  if(!saved)return;
  const {role,tabIndex,ariaLabelledby,top,left,windowX,windowY,scrollRestoration}=saved;
  const scrollToOrigin=()=>{if(!root.classList.contains('ledger-region-reading'))win.scrollTo({left:windowX,top:windowY,behavior:'instant'});};
  placeholder.replaceWith(content);content.classList.remove('ledger-region-expanded');page.hidden=true;
  root.classList.remove('ledger-region-reading');
  for(const [attr,value] of [['role',role],['tabindex',tabIndex],['aria-labelledby',ariaLabelledby]])value===null?content.removeAttribute(attr):content.setAttribute(attr,value);
  content.scrollTop=top;content.scrollLeft=left;saved=null;exitPending=false;returningToInline=false;open.setAttribute('aria-expanded','false');
  if(scrollRestoration)try{history.scrollRestoration=scrollRestoration;}catch{}
  if(open.isConnected&&!open.disabled)open.focus({preventScroll:true});
  scrollToOrigin();win.requestAnimationFrame(scrollToOrigin);onClose?.();
 }
 function exit(){
  if(!saved||returningToInline||doc.querySelector('dialog:modal'))return;
  if(saved.pushed&&history.state?.[historyKey]===saved.token){
   // A just-closed nested dialog may still be unwinding its own history entry.
   if(history.state?.financeDialogDepth>0){exitPending=true;return;}
   returningToInline=true;history.back();
  }else restore();
 }
 win.addEventListener('popstate',event=>{
  if(!saved)return;
  if(event.state?.[historyKey]!==saved.token){restore();return;}
  if(exitPending&&!(event.state?.financeDialogDepth>0)){exitPending=false;exit();}
 });
 win.addEventListener('keydown',event=>{if(saved&&event.key==='Escape'&&!doc.querySelector('dialog:modal')){event.preventDefault();exit();}});
 open.addEventListener('click',event=>{
  // Clicking (or keyboard activating) a summary's expand button does not toggle the disclosure.
  event.preventDefault();event.stopPropagation();if(saved||root.classList.contains('ledger-region-reading')||doc.querySelector('dialog:modal')||history.state?.financeDialogDepth>0)return;
  const token=page.id+':'+Date.now()+':'+(++sequence);
  saved={role:content.getAttribute('role'),tabIndex:content.getAttribute('tabindex'),ariaLabelledby:content.getAttribute('aria-labelledby'),top:content.scrollTop,left:content.scrollLeft,windowX:win.scrollX,windowY:win.scrollY,scrollRestoration:history.scrollRestoration,token,pushed:false};
  // Store the original (including whether the disclosure was collapsed); the reading
  // page starts at its own top, and Back restores the original position, not this scroll.
  content.before(placeholder);page.append(content);content.classList.add('ledger-region-expanded');
  content.setAttribute('role','region');content.setAttribute('aria-labelledby',label.id);if(!content.hasAttribute('tabindex'))content.tabIndex=0;
  try{history.scrollRestoration='manual';history.pushState({...history.state,[historyKey]:token},'');saved.pushed=true;}catch{}
  root.classList.add('ledger-region-reading');page.hidden=false;open.setAttribute('aria-expanded','true');
  close.focus({preventScroll:true});win.scrollTo({left:0,top:0,behavior:'instant'});
 });
 close.addEventListener('click',exit);
 return {button:open,page,isOpen:()=>!!saved};
}
export function createProjectsUI(api){
 const $=id=>document.getElementById(id),e=api.escape,m=api.money;let selected=null,query='',from='',to='',formDirty=false,formVersion=null,lastReview=null;
 const expandedGroups=new Map,expandedReview=new Map,expandedEvidence=new Map;let renderedProject=null;
 const linkedItems=$('projectItems'), linkedHelp=linkedItems.previousElementSibling, linkedHeading=linkedHelp.previousElementSibling;
 linkedHeading.id='labProjectLinksTitle';
 linkedHelp.id='labHelpProjectLinks';
 linkedHelp.hidden=true;
 const projectHelp=document.createElement('button');
 projectHelp.type='button';
 projectHelp.className='lab-help-trigger';
 projectHelp.dataset.labHelp=linkedHelp.id;
 projectHelp.dataset.labHelpTitle='已关联流水与计算依据';
 projectHelp.setAttribute('aria-label','已关联流水与计算依据说明');
 projectHelp.setAttribute('aria-haspopup','dialog');
 projectHelp.textContent='?';
 linkedHeading.append(' ',projectHelp);
 const linkedFullscreen=mountRegionFullscreen({heading:linkedHeading,content:linkedItems,title:'已关联流水与计算依据',onClose:()=>{if(linkedFullscreen.button.disabled){for(const attr of ['role','aria-labelledby','tabindex'])linkedItems.removeAttribute(attr);projectHelp.focus({preventScroll:true});}}});
 let candidateProject=null,candidatePageNumber=1;const candidateSelection=new Set;
 const flow=(i,r)=>{const f=projectCashFlow(i,r);return `<span class="project-flow-${f.incoming?'in':'out'}">${f.sign}${e(m(f.amount,r.currency))}</span>`;};
 const defaultGroups=p=>[...new Set(p.items.map(i=>i.group?.trim()).filter(g=>g&&g!=='其它'))].concat('快递费');
 const projectGroups=p=>[...new Set(p.groups??defaultGroups(p))];
 const groupOptions=(p,current)=>Object.fromEntries([...new Set(['',...projectGroups(p),...(current?[current]:[])])].map(g=>[g,g||'待分类']));
 const projects=()=>Object.entries(api.ledger().meta??{}).filter(([k,p])=>k.startsWith('project:')&&p&&!p.deleted).map(([,p])=>p).sort((a,b)=>b.end.localeCompare(a.end));
 const amount=(v,c='CNY')=>v===null?'待补汇率':m(v,c);
 function options(values,value){return Object.entries(values).map(([k,label])=>`<option value="${e(k)}" ${k===value?'selected':''}>${e(label)}</option>`).join('');}
 function render(){
  if(renderedProject){
   const table=$('projectGroupTable');
   expandedGroups.set(renderedProject,new Set([...table.querySelectorAll('.group-evidence[open]')].map(el=>el.dataset.group)));
   expandedEvidence.set(renderedProject,!!table.querySelector('.project-evidence-details')?.open);
  }
  if(renderedProject){const details=$('projectReview').querySelectorAll('.review-complete-details')[0];if(details)expandedReview.set(renderedProject,details.open);}
  const ps=projects();if(!ps.some(p=>p.id===selected))selected=ps[0]?.id??null;
  const records=api.records();$('projectCards').innerHTML=ps.map(p=>{const t=projectTotals(p,records);return `<button class="project-card ${p.id===selected?'selected':''}" data-project="${e(p.id)}"><span>${e(p.name)}</span><strong>${amount(t.converted.net.amount)}</strong><small>${p.status==='confirmed'?'已核对':'初步归集'} · ${p.items.length} 笔 · ${t.review?`<b class="review-count">${t.review} 笔待核对 · 点此处理</b>`:'无待核对流水'}</small></button>`;}).join('')||'<p class="muted">还没有项目，点「新建项目」开始。</p>';
  $('deletedProjects').innerHTML=Object.entries(api.ledger().meta??{}).filter(([k,p])=>k.startsWith('project:')&&p?.deleted).map(([,p])=>`<div class="deleted-project"><span>${e(p.name)}</span><button class="secondary" data-restore-project="${e(p.id)}">恢复项目</button></div>`).join('')||'<p class="muted">没有已删除项目。</p>';
  const p=ps.find(p=>p.id===selected);$('projectDetail').hidden=!p;if(!p)return;if(formDirty)return;formVersion=p.version;
  $('projectGroups').value=projectGroups(p).join('\n');
  renderReview(p,records);
  const t=projectTotals(p,records);$('projectName').value=p.name;$('projectStart').value=p.start;$('projectEnd').value=p.end;$('projectNotes').value=p.notes||'';$('projectStatus').value=p.status||'draft';
  const state=api.state(),key='project:'+p.id,pending=state.pendingMeta[key],remote=state.ledger.meta?.[key];$('projectConflict').hidden=!(pending&&(pending._baseVersion??null)!==(remote?.version??null)&&pending.version!==remote?.version);
  $('projectSummary').innerHTML=[['累计支出','gross'],['退款','refunds'],['报销 / 回款','reimbursements'],[p.status==='confirmed'?'净支出':'暂定净支出','net']].map(([label,k])=>`<article><span>${label}</span><strong>${amount(t.converted[k].amount)}</strong></article>`).join('');
  $('projectBasis').textContent=`净支出 = 支出 − 退款 − 报销 / 回款。${t.review} 笔待核对，${t.excluded} 笔资金往来不计入${t.missing?'，'+t.missing+' 笔关联流水已删除或缺失':''}。${p.fxSource==='manual'?'外币使用手工指定汇率。':p.fxDate?'外币按 '+p.fxDate+' 参考汇率估算，不等于实际换汇成本。':'外币汇率未指定，原币金额仍完整保留。'}`;
  const netShare=value=>value!==null&&t.converted.net.amount!==null&&t.converted.net.amount>0?(value/t.converted.net.amount*100).toFixed(2)+'%':'—';
  $('projectCurrencyTable').innerHTML=api.table(['币种','支出','退款','报销 / 回款','净支出','占比'],t.currencies.map(c=>[c.currency,...['gross','refunds','reimbursements','net'].map(k=>m(c[k],c.currency)),netShare(convertedBalance([{currency:c.currency,amount:c.net}],p.rates).amount)]),true);
  const lookup=new Map(records.map(r=>[r.id,r]));
  const groups=[...new Set(p.items.filter(i=>['expense','refund','reimbursement'].includes(i.role)).map(i=>projectItemGroup(i,lookup.get(i.recordId))))];
  const groupTotal=g=>projectTotals({...p,items:p.items.filter(i=>projectItemGroup(i,lookup.get(i.recordId))===g)},records);
  $('projectGroupTable').innerHTML=api.table(['支出分项','支出折合 CNY','退款折合 CNY','回款折合 CNY','净支出折合 CNY','占比'],groups.map(g=>{const t=groupTotal(g);return [g,...['gross','refunds','reimbursements','net'].map(k=>amount(t.converted[k].amount)),netShare(t.converted.net.amount)];}),true)+(groups.length?`<details class="project-evidence-details" ${expandedEvidence.get(p.id)?'open':''}><summary>每笔计算依据</summary><p class="muted small">点击分项展开明细。下方流水的「支出分项」可以直接修改。</p>${groups.map(g=>`<details class="group-evidence" data-group="${e(g)}" ${expandedGroups.get(p.id)?.has(g)?'open':' '}><summary>${e(g)} · ${p.items.filter(i=>projectItemGroup(i,lookup.get(i.recordId))===g&&['expense','refund','reimbursement'].includes(i.role)).length} 笔 · 净支出 ${amount(groupTotal(g).converted.net.amount)}</summary>${p.items.filter(i=>projectItemGroup(i,lookup.get(i.recordId))===g&&['expense','refund','reimbursement'].includes(i.role)).map(i=>{const r=lookup.get(i.recordId);return !r||r.deleted?'':`<div class="group-evidence-row"><span>${e(r.date)} · ${e(r.description||r.category)}<br><span class="muted">${e(r.category)} · ${e(ROLES[i.role])}</span></span><strong>${flow(i,r)}</strong><button class="secondary" data-group-record="${e(r.id)}">原流水</button></div>`;}).join('')}</details>`).join('')}</details>`:'');
  const keepLinkedPosition=renderedProject===p.id, linkedScroll=keepLinkedPosition?linkedItems.scrollTop:0;
  const active=document.activeElement;
  const focusKey=keepLinkedPosition&&linkedItems.contains(active)?Object.entries(active.dataset).find(([key])=>['itemRole','itemGroup','openRecord','removeItem'].includes(key)):null;
  linkedFullscreen.button.disabled=!p.items.length;
  if(p.items.length||linkedFullscreen.isOpen()){
   linkedItems.setAttribute('role','region');
   linkedItems.setAttribute('aria-labelledby',linkedFullscreen.isOpen()?linkedFullscreen.page.id+'Title':'labProjectLinksTitle');
   linkedItems.tabIndex=0;
  }else{
   linkedItems.removeAttribute('role');
   linkedItems.removeAttribute('aria-labelledby');
   linkedItems.removeAttribute('tabindex');
  }
  linkedItems.innerHTML=chronologicalProjectItems(p.items,lookup).map(i=>{const r=lookup.get(i.recordId);if(!r||r.deleted)return `<div class="issue">流水已删除或缺失：${e(i.recordId)} <button class="secondary" data-remove-item="${e(i.recordId)}">移出项目</button></div>`;return `<div class="project-item ${i.role==='review'?'needs-review':''}"><div>${i.role==='review'?'<b class="review-count">待核对 · 暂未计入汇总</b>':''}<strong>${e(r.date)} · ${e(r.category||r.description)}</strong><small>${e(r.description)} · ${e(r.account)} · ${flow(i,r)}${i.amountOverride!==undefined?' · 按调整金额计入（原流水不改）':''}</small><small>${e(i.reason||'人工关联')} · ${e(r.source?.file||'软件录入')} ${e(r.source?.cell||'')}</small></div><select aria-label="流水归类" data-item-role="${e(r.id)}">${options(ROLES,i.role)}</select><select aria-label="支出分项" data-item-group="${e(r.id)}">${options(groupOptions(p,i.group),i.group?.trim()||'')}</select><button class="secondary" data-open-record="${e(r.id)}">原流水</button><button class="secondary" data-remove-item="${e(r.id)}">移出项目</button></div>`;}).join('')||'<p class="muted">还没有关联流水。使用下方的搜索选择记录。</p>';
  linkedItems.scrollTop=linkedScroll;
  if(focusKey){
   const [key,value]=focusKey;
   const replacement=[...linkedItems.querySelectorAll('select,button')].find(el=>el.dataset[key]===value);
   (replacement||(p.items.length?linkedItems:projectHelp)).focus({preventScroll:true});
  }
  renderedProject=p.id;
  const currencies=[...new Set(p.items.map(i=>lookup.get(i.recordId)?.currency).filter(c=>c&&c!=='CNY'))];$('projectRates').innerHTML=currencies.map(c=>`<label>1 ${e(c)} = 多少 CNY<input type="number" min="0.000001" step="0.000001" data-project-rate="${e(c)}" value="${p.rates?.[c]??''}" placeholder="待指定"></label>`).join('');
  if(!from){from=p.start;to=p.end;}$('candidateFrom').value=from;$('candidateTo').value=to;$('candidateSearch').value=query;const candidateGroup=$('candidateGroup');const priorGroup=candidateProject===p.id?candidateGroup.value:'';candidateGroup.innerHTML=options(groupOptions(p),priorGroup);renderCandidates(p,records);
 }
 function renderReview(p,records){
  const lookup=new Map(records.map(r=>[r.id,r])),items=p.items.filter(i=>i.role==='review'&&lookup.has(i.recordId)&&!lookup.get(i.recordId).deleted);
  const reviewMarkup=`<h3>${e(p.name)} · ${items.length?'需要你核对 '+items.length+' 笔':'待核对流水已处理完'}</h3><p>这些流水目前<strong>没有计入支出、退款或回款汇总</strong>。先看每笔的疑点，再点对应按钮。处理后自动保存并同步，金额立即重算。</p><div class="review-guide"><span><b>计入支出</b>：这次项目实际支付的费用</span><span><b>计入退款</b>：原消费退回的钱</span><span><b>计入回款</b>：报销或代购收回的钱</span><span><b>不计入</b>：转账、储值、押金或已重复记录的金额</span></div>${items.map(i=>{const r=lookup.get(i.recordId);return `<article class="review-record"><div class="review-record-heading"><strong>${e(r.date)} · ${e(r.category)}</strong><b>${flow(i,r)}</b></div><p class="review-description">${e(r.description)} · ${e(r.account)}</p><p class="review-reason"><b>为什么待核对：</b>${e(i.reason||'尚未确定该如何归类。')}</p><div class="button-row">${[['expense','计入支出'],['refund','计入退款'],['reimbursement','计入回款'],['exclude','不计入']].map(([role,label])=>`<button class="secondary" data-review-id="${e(r.id)}" data-review-role="${role}">${label}</button>`).join('')}<button class="secondary" data-review-open="${e(r.id)}">查看原流水</button></div></article>`;}).join('')}${lastReview?.project===p.id?`<div class="review-done" role="status">刚刚已将「${e(lastReview.label)}」${e(ROLES[lastReview.role])}。<button class="secondary" id="undoReview">撤回这次处理</button></div>`:''}`;
  $('projectReview').innerHTML=items.length?reviewMarkup:`<details class="review-complete-details" ${expandedReview.get(p.id)?'open':' '}><summary>${e(p.name)} · 待核对流水已处理完</summary>${reviewMarkup.slice(reviewMarkup.indexOf('</h3>')+5)}</details>`;
  $('projectReview').classList.toggle('review-complete',!items.length);
 }
 $('projectReview').onclick=async ev=>{if(ev.target.dataset.reviewOpen){api.openRecord(ev.target.dataset.reviewOpen);return;}const undo=ev.target.id==='undoReview',id=undo?lastReview?.id:ev.target.dataset.reviewId,role=undo?'review':ev.target.dataset.reviewRole;if(!id||!role)return;if(formDirty){api.toast('请先保存下面正在编辑的项目资料，再处理待核对流水。');return;}try{const p=projects().find(p=>p.id===selected),r=api.records().find(r=>r.id===id),previous=lastReview;lastReview=undo?null:{project:p.id,id,role,item:p.items.find(i=>i.recordId===id),label:r.description||r.category};try{await update({items:p.items.map(i=>i.recordId===id?(undo?previous.item:{...i,role,reason:'人工核对：'+ROLES[role]}):i)});}catch(err){lastReview=previous;throw err;}api.toast(undo?'已恢复为待核对。':'已保存，汇算金额已更新。');}catch(err){api.toast(err.message);}};
 function renderCandidates(p,records){if(candidateProject!==p.id){candidateProject=p.id;candidatePageNumber=1;candidateSelection.clear();from=p.start;to=p.end;query='';$('candidateFrom').value=from;$('candidateTo').value=to;$('candidateSearch').value=query;}const {matches,otherLinked}=filterProjectCandidates(records,p,projects(),{from,to,query,excludeRelated:$('candidateExcludeRelated').checked});const eligible=new Set(matches.map(r=>r.id));for(const id of candidateSelection)if(!eligible.has(id))candidateSelection.delete(id);const page=candidatePage(matches,candidatePageNumber);candidatePageNumber=page.page;$('candidateCount').textContent=`${page.total} 笔可选 · 每页100笔 · 第 ${page.page}/${page.pages} 页 · 已勾选 ${candidateSelection.size} 笔`; $('candidatePrev').disabled=page.page===1;$('candidateNext').disabled=page.page===page.pages;$('candidatePageNumber').innerHTML=Array.from({length:page.pages},(_,i)=>`<option value="${i+1}" ${i+1===page.page?'selected':''}>第 ${i+1} 页</option>`).join('');$('projectCandidates').innerHTML=page.records.map(r=>`<label class="candidate-row"><input type="checkbox" value="${e(r.id)}" ${candidateSelection.has(r.id)?'checked':''}><span>${e(r.date)} · ${e(r.category||r.description)}<small>${e(r.description)} · ${e(r.account)}${otherLinked.has(r.id)?' · 已关联其它项目':''}</small></span><strong>${m(r.amount,r.currency)}</strong></label>`).join('');}
 async function save(p,old){validateProject(p,new Set(api.records().map(r=>r.id)));if(!p.deleted&&p.status==='confirmed'){const t=projectTotals(p,api.records());if(t.review||t.missing||t.converted.net.amount===null)throw Error('请先处理待核对、缺失流水与汇率，再标记已核对。');}await api.save(p,old);if(p.id===selected)formVersion=p.version;render();api.schedule();}
 async function update(change){const old=projects().find(p=>p.id===selected);if(!old)return;await save({...old,...change,version:crypto.randomUUID(),updatedAt:new Date().toISOString(),status:change.status??'draft'},old);}
 $('projectCards').onclick=ev=>{const b=ev.target.closest('[data-project]');if(b){selected=b.dataset.project;formDirty=false;lastReview=null;query='';from='';to='';render();if(projects().find(p=>p.id===selected)?.items.some(i=>i.role==='review'))$('projectReview').scrollIntoView({behavior:'smooth',block:'start'});}};
 for(const id of ['projectName','projectStart','projectEnd','projectNotes','projectStatus','projectGroups'])$(id).oninput=()=>{formDirty=true;};$('projectRates').oninput=()=>{formDirty=true;};
 $('deleteProject').onclick=async()=>{try{const old=projects().find(p=>p.id===selected);if(!old)return;formDirty=false;await save({...old,deleted:true,version:crypto.randomUUID(),updatedAt:new Date().toISOString()},old);selected=null;from='';to='';render();api.toast('项目已删除，可在已删除项目中恢复。原流水保留。');}catch(err){api.toast(err.message);}};
 $('deletedProjects').onclick=async ev=>{const id=ev.target.dataset.restoreProject;if(!id)return;try{const old=api.ledger().meta['project:'+id];await save({...old,deleted:false,version:crypto.randomUUID(),updatedAt:new Date().toISOString()},old);selected=id;formDirty=false;from='';to='';render();}catch(err){api.toast(err.message);}};
 $('newProject').onclick=async()=>{try{const id=crypto.randomUUID();const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());await save({id,name:'新项目',version:crypto.randomUUID(),start:today,end:today,status:'draft',items:[],rates:{CNY:1},notes:'',updatedAt:new Date().toISOString()},null);selected=id;formDirty=false;from='';to='';render();}catch(err){api.toast(err.message);}};
 $('saveProject').onclick=async()=>{try{const old=projects().find(p=>p.id===selected),rates={CNY:1};if(formVersion!==old.version)throw Error('项目已在其他设备改变，请先导出当前方案或重新选择项目后核对。');for(const input of $('projectRates').querySelectorAll('input'))if(input.value)rates[input.dataset.projectRate]=Number(input.value);const manual=JSON.stringify(rates)!==JSON.stringify(old.rates);const groups=[...new Set($('projectGroups').value.split(/\r?\n/).map(g=>g.trim()).filter(Boolean))];await update({groups,name:$('projectName').value.trim(),start:$('projectStart').value,end:$('projectEnd').value,notes:$('projectNotes').value,status:$('projectStatus').value,rates,fxSource:manual?'manual':old.fxSource});formDirty=false;render();api.toast('项目已保存，等待同步。');}catch(err){api.toast(err.message);}};
 $('projectGroupTable').onclick=ev=>{if(ev.target.dataset.groupRecord)api.openRecord(ev.target.dataset.groupRecord);};
 $('projectItems').onchange=ev=>{const id=ev.target.dataset.itemRole||ev.target.dataset.itemGroup;if(!id)return;const p=projects().find(p=>p.id===selected);update({items:p.items.map(i=>i.recordId===id?{...i,...(ev.target.dataset.itemRole?{role:ev.target.value}:{group:ev.target.value}),reason:'人工核对'}:i)}).catch(err=>api.toast(err.message));};
 $('projectItems').onclick=ev=>{if(ev.target.dataset.openRecord)api.openRecord(ev.target.dataset.openRecord);if(ev.target.dataset.removeItem){const p=projects().find(p=>p.id===selected);update({items:p.items.filter(i=>i.recordId!==ev.target.dataset.removeItem)}).catch(err=>api.toast(err.message));}};
 for(const id of ['candidateFrom','candidateTo','candidateSearch'])$(id).oninput=()=>{from=$('candidateFrom').value;to=$('candidateTo').value;query=$('candidateSearch').value;candidatePageNumber=1;candidateSelection.clear();const p=projects().find(p=>p.id===selected);if(p)renderCandidates(p,api.records());};
 $('candidateExcludeRelated').onchange=()=>{candidatePageNumber=1;const p=projects().find(p=>p.id===selected);if(p)renderCandidates(p,api.records());};
 $('projectCandidates').onchange=ev=>{if(ev.target.type!=='checkbox')return;if(ev.target.checked)candidateSelection.add(ev.target.value);else candidateSelection.delete(ev.target.value);const p=projects().find(p=>p.id===selected);if(p)renderCandidates(p,api.records());};
 const changeCandidatePage=value=>{candidatePageNumber=value;const p=projects().find(p=>p.id===selected);if(p)renderCandidates(p,api.records());};
 $('candidatePrev').onclick=()=>changeCandidatePage(candidatePageNumber-1);$('candidateNext').onclick=()=>changeCandidatePage(candidatePageNumber+1);$('candidatePageNumber').onchange=()=>changeCandidatePage(Number($('candidatePageNumber').value));$('clearCandidateSelection').onclick=()=>{candidateSelection.clear();changeCandidatePage(candidatePageNumber);};
 $('addProjectItems').onclick=()=>{const p=projects().find(p=>p.id===selected);const ids=[...candidateSelection];if(!ids.length){api.toast('先勾选要关联的流水。');return;}update({items:p.items.concat(ids.map(recordId=>({recordId,role:$('candidateRole').value,group:$('candidateGroup').value,reason:'人工选择'})))}).catch(err=>api.toast(err.message));};
 $('historicalProjectFx').onclick=async()=>{try{const p=projects().find(p=>p.id===selected);const response=await fetch(FX_URL+'&date='+p.end,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('历史汇率获取失败');const fx=parseRates(await response.json());await update({rates:fx.rates,fxDate:[...new Set(Object.values(fx.dates))].join(' / '),fxSource:'historical'});}catch(err){api.toast(err.message);}};
 $('exportProjects').onclick=()=>api.download(JSON.stringify({schema:1,projects:projects(),records:api.records().filter(r=>!r.deleted)},null,2),'大项支出项目.json','application/json');
 $('importProjects').onclick=()=>$('projectImportFile').click();$('projectImportFile').onchange=async ev=>{try{const data=JSON.parse(await ev.target.files[0].text());if(data.schema!==1||!Array.isArray(data.projects))throw Error('项目文件格式无效');const seen=new Set;for(const p of data.projects){validateProject(p,new Set(api.records().map(r=>r.id)));if(seen.has(p.id))throw Error('导入含重复项目');seen.add(p.id);const old=projects().find(x=>x.id===p.id);if(old&&old.version!==p.version)throw Error('项目已改变，请重新导出后编辑。');}for(const p of data.projects){const old=projects().find(x=>x.id===p.id);if(old&&old.version!==p.version)throw Error('项目已改变，请重新导出后让 AI 编辑，避免覆盖新版本。');await save({...p,version:crypto.randomUUID(),updatedAt:new Date().toISOString()},old);}render();api.toast('项目方案已载入。');}catch(err){api.toast(err.message);}};
 $('keepLocalProject').onclick=()=>api.resolve(selected,'local').then(render).catch(err=>api.toast(err.message));$('keepCloudProject').onclick=()=>api.resolve(selected,'remote').then(render).catch(err=>api.toast(err.message));
 $('candidateRole').innerHTML=options(ROLES,'review');
 return {render};
}
