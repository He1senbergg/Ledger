import {BOOKS,BOOK_KEYS,ANNUAL_TOKEN_KEY} from './credentials.mjs';
import {shanghaiDay,localStudySummary,annualWindow} from './data.mjs';
import {cloudTokens,createCloudClient,readyForPrompt} from './cloud.mjs?v=annual-audit-1';
import {FIRST_REVIEW_YEAR,patchState,statusFor} from './prompt-state.mjs?v=annual-audit-1';
import {validNarrative,narrativeMarkdown,curatedFootprint} from './narrative.mjs?v=transport-relief-2';
import {journeyMarkup,initJourney} from './journey.mjs?v=annual-audit-1';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nfmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}),cfmt=new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',minimumFractionDigits:2});
const fmt=n=>Number.isFinite(n)?nfmt.format(n):'—',money=n=>Number.isFinite(n)?cfmt.format(n):'—';
const hour=n=>Number.isFinite(n)?fmt(n/60)+' 小时':'未记录';
const names={overview:'年度总览',life:'人生',finance:'财务',time:'时间',learn:'学习',weekly:'周报',archive:'历年档案'};
const colors={life:'#20473c',finance:'#9d4534',time:'#1d5560',learn:'#345a8a',weekly:'#613d76'};
const keyIcon={overview:'A',life:'L',finance:'F',time:'T',learn:'L',weekly:'W',archive:'档'};
const readOnly=new URLSearchParams(location.search).get('readonly')==='1';
const today=shanghaiDay(),current=Number(today.slice(0,4)),requested=Number(new URL(location.href).searchParams.get('year'));
let selected=Number.isInteger(requested)&&requested>=1900&&requested<=current?requested:today.endsWith('-01-01')?current-1:current;
let active=Object.hasOwn(names,location.hash.slice(1))?location.hash.slice(1):'overview',report=null,compareReport=null,footprint=null,travelStatus='',sequence=0,controller,comparison=false,connectionDisabled=false,storyStep=0,narrative=null,storyPages=[];
const archiveKey='annual.real.archive.v1',letterKey='annual.real.letter.v1',history=new Map(),drafts=new Map();
let readingIndex=[],pollTimer=null,comparisonState='idle',compareSequence=0,lastReadError=false,retainedPrevious=false,checkedAt=null;
const viewing=new Set();
const stored=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
const storedToken=()=>{try{return sessionStorage.getItem(ANNUAL_TOKEN_KEY)||localStorage.getItem(ANNUAL_TOKEN_KEY)||'';}catch{return '';}};
const remembered=()=>{try{return !!localStorage.getItem(ANNUAL_TOKEN_KEY);}catch{return false;}};
const auth=()=>connectionDisabled?null:cloudTokens();
const value=k=>report?.sections?.[k]?.state==='ready'?report.sections[k].value:null;
const hasData=()=>report&&BOOK_KEYS.some(k=>report.sections[k]?.state==='ready');
const drawEmpty=(text='这个维度暂时没有可读取的记录。')=>'<div class="card"><p class="muted">'+esc(text)+'</p></div>';
const title=(label,sub='')=>'<div class="section-title"><h2>'+esc(label)+'</h2><span>'+esc(sub)+'</span></div>';
const metrics=items=>'<div class="stats">'+items.map(([label,amount,caption])=>'<div class="real-metric"><span>'+esc(label)+'</span><strong>'+esc(amount)+'</strong><small>'+esc(caption)+'</small></div>').join('')+'</div>';
const warning=msg=>'<p class="real-warning">'+esc(msg)+'</p>';
const row=(a,b)=>'<div class="real-row"><span>'+esc(a)+'</span><strong>'+esc(b)+'</strong></div>';
const rows=items=>'<div class="card">'+items.map(([a,b])=>row(a,b)).join('')+'</div>';
const sourceLabel=k=>BOOKS[k].name+' · '+names[k];
function sourceCards(r){
 if(!r)return '';
 return '<div class="real-sources">'+BOOK_KEYS.map(k=>{
  const x=r.sections[k];return '<div class="real-source" data-state="'+esc(x.state)+'"><strong>'+esc(BOOKS[k].name)+'</strong>'+
   (x.state==='ready'?'<small>已读取私有仓 · '+esc(x.source.ref.slice(0,7))+'</small><small>提交时间 '+esc(x.source.commitDate||'未提供')+'</small>':'<small>'+esc(x.error)+'</small>')+'</div>';
 }).join('')+'</div>';
}
const yearList=[...new Set(Array.from({length:Math.min(25,current-1899)},(_,i)=>current-i).concat([selected]))].sort((a,b)=>b-a);
$('year').innerHTML=yearList.map(y=>'<option value="'+y+'">'+y+' 年</option>').join('');
$('year').value=String(selected);
function updateNav(){
 const rail=$('nav'),prior=rail.scrollLeft;
 rail.innerHTML=Object.entries(names).map(([k,label])=>'<button type="button" class="nav-button '+(active===k?'active':'')+'" style="--color:'+(colors[k]||'#20473c')+'" data-report-view="'+k+'" '+(active===k?'aria-current="page"':'')+'><span class="nav-icon" aria-hidden="true">'+keyIcon[k]+'</span><span>'+esc(label)+'</span></button>').join('');
 document.body.dataset.view=active;
 document.documentElement.style.setProperty('--accent',colors[active]||'#20473c');
 if(matchMedia('(max-width:760px)').matches){rail.scrollLeft=prior;const current=rail.querySelector('[aria-current=page]');if(current){const a=current.getBoundingClientRect(),b=rail.getBoundingClientRect();if(a.left<b.left)rail.scrollLeft+=a.left-b.left;else if(a.right>b.right)rail.scrollLeft+=a.right-b.right;}}
}
const jumpNames={'年度纪实':'年度纪实','数据来源':'数据来源','这一年的四个数字':'年度数字','年度足迹':'年度足迹','五个 Ledger，五份年报':'五维年报','年度叙事':'年度叙事','一年大事 · 五维时间轴':'时间轴','数据覆盖与完整性':'数据覆盖','写给未来的自己':'年度信件','年度对比':'年度对比'};
function updateReading(){
 document.querySelector('.reading-fab')?.remove();document.querySelector('.reading-index')?.remove();readingIndex=[];
 if(active!=='overview')return;
 const hero=$('content').querySelector('.hero');if(!hero)return;
 [...$('content').querySelectorAll('.section-title h2,.journey-intro h2,.journey-asset-head h2')].forEach((h,j)=>{const label=jumpNames[h.textContent]||(h.closest('.journey-intro')?'年度记忆':h.closest('.journey-asset-head')?'资产轨迹':'');if(!label)return;const sec=h.closest('.section-title,.journey-stories,.journey-assets'),id='annual-section-'+j;sec.id=id;sec.classList.add('reading-anchor');readingIndex.push({id,title:label});});
 const row=document.createElement('div');row.className='reading-index';row.innerHTML='<span class="reading-label">快速定位</span><div class="reading-chips">'+readingIndex.map(x=>'<button type="button" data-jump="'+x.id+'">'+esc(x.title)+'</button>').join('')+'</div>';hero.after(row);
 const fab=document.createElement('button');fab.className='reading-fab';fab.type='button';fab.setAttribute('aria-label','打开年报目录');fab.setAttribute('data-reading-index','');fab.textContent='☰ 目录';fab.hidden=!matchMedia('(max-width:760px)').matches&&window.scrollY<650;document.body.appendChild(fab);
}
window.addEventListener('scroll',()=>{const fab=document.querySelector('.reading-fab');if(fab)fab.hidden=active!=='overview'||!matchMedia('(max-width:760px)').matches&&window.scrollY<650;},{passive:true});
function statusText(loading=false){
 const status=$('sourceStatus');
 if(loading){status.innerHTML='<b>正在读取</b><span>正在读取私有年度纪实和统计快照，不逐个读取五个原始账本。</span>';return;}
 if(!report)status.innerHTML=narrative?'<b>已读取年度纪实</b><span>统计快照未取得。</span>':'<b>尚未读取</b><span>请连接年度私有数据仓。不会展示模拟数据替代真实记录。</span>';
 else{
  const ready=BOOK_KEYS.filter(k=>report.sections[k].state==='ready').length;
  const label=report.archived?'本机历史快照':report.provisional?'统计快照 · 截至 '+report.to:'年度统计 · 截至 '+report.to;
  status.innerHTML='<b>'+esc(label)+'</b><span>'+ready+'/5 数据源可读 · '+(report.ready?'已取得报告':'部分数据暂不可用')+' · '+esc(new Date(report.generatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))+' 生成；未记录不等于零。</span>';
 }
 if(lastReadError)status.insertAdjacentHTML('beforeend','<small>本次读取部分失败'+(retainedPrevious?'，已保留本年度上次成功读取的内容':'')+'。检查时间 '+esc(checkedAt||'')+'；请检查权限或稍后重试。</small>');
}
function receiptWarning(message){
 $('receiptWarning')?.remove();if(!message)return;
 const el=document.createElement('small');el.id='receiptWarning';el.textContent=message;$('sourceStatus').append(el);
}
function markVisibleViewed(){
 const gen=sequence,year=selected,key=gen+':'+year;
 const canRead=()=>gen===sequence&&year===selected&&document.visibilityState==='visible'&&!readOnly&&year>=FIRST_REVIEW_YEAR&&active!=='archive'&&!report?.archived&&readyForPrompt(narrative,year)&&$('content').querySelector('.annual-editorial');
 if(!canRead()||viewing.has(key)||statusFor(year).viewedAt)return;
 viewing.add(key);
 requestAnimationFrame(()=>requestAnimationFrame(async()=>{
  try{
   if(!canRead())return;
   const c=createCloudClient(auth()||[],{signal:AbortSignal.timeout(25000)}),ok=await c.markViewed(year);
   if(ok){patchState(year,{viewedAt:new Date().toISOString()});if(gen===sequence)receiptWarning('');}
   else if(gen===sequence)receiptWarning('已读尚未跨设备同步，请确认年度私仓 Contents 读写权限后重新读取。');
  }catch{if(gen===sequence)receiptWarning('已读同步失败，请检查年度私仓权限或重新读取。');}
  finally{viewing.delete(key);}
 }));
}
document.addEventListener('visibilitychange',markVisibleViewed);

function setView(v,scroll=true){
 if(!Object.hasOwn(names,v))return;active=v;historyReplace();render();if(scroll)window.scrollTo({top:0,behavior:'instant'});
}
function historyReplace(){
 const u=new URL(location.href);u.searchParams.set('year',String(selected));u.hash=active;window.history.replaceState(null,'',u.href);
}
function rangeCaption(){
 if(!report){const w=annualWindow(selected);return w.from+' — '+w.to;}
 return report.from+' — '+report.to;
}
function heading(eyebrow,h,sub,extra=''){
 const heroColor=colors[active]||'#20473c';
 const isOverview=active==='overview',headline=isOverview?'<span>'+esc(selected)+'</span>把这一年，<wbr><nobr>留下来。</nobr>':esc(h);
 return '<section class="hero'+(isOverview?'':' report-hero')+'" style="--accent:'+heroColor+'"><div class="hero-copy"><div class="eyebrow">'+esc(eyebrow)+'</div><h1>'+headline+'</h1><p>'+esc(sub)+'</p><p class="hero-period">'+esc(rangeCaption())+'</p>'+extra+'</div></section>';
}
function monthChart(label,arr,{mode='count',caption='未记录月份以 — 表示'}={}){
 if(!arr?.some(x=>x!==null&&x!==undefined))return drawEmpty('没有可用于这张图的明确日期记录。');
 const vals=arr.flatMap(x=>x===null||x===undefined?[]:mode==='flow'?[x.income,x.expense]:[x]).filter(Number.isFinite);
 const max=Math.max(1,...vals.map(Math.abs));
 const html=arr.map((x,i)=>{
  const missing=x===null||x===undefined,nums=missing?[]:mode==='flow'?[x.income,x.expense]:[mode==='hours'?x/60:x];
  const bars=missing?'<div class="missing"></div>':(mode==='flow'?[x.income,x.expense]:[x]).map((v,j)=>'<i'+(j===1?' class="out"':'')+' style="height:'+Math.max(1,Math.min(100,Math.abs(v)/max*100))+'%"></i>').join('');
  return '<button class="real-month" data-month-detail="'+i+'" data-chart-label="'+esc(label)+'" data-chart-value="'+esc(missing?'未记录':nums.map(v=>mode==='flow'?money(v):fmt(v)+(mode==='hours'?' 小时':'')).join(' / '))+'" aria-label="'+esc((i+1)+'月 · '+(missing?'未记录':nums.map(fmt).join(' / ')))+'"><span class="bars">'+bars+'</span><small>'+(i+1)+'月</small></button>';
 }).join('');
 return '<div class="card"><div class="card-head"><h3>'+esc(label)+'</h3><span>'+esc(caption)+'</span></div><div class="real-months">'+html+'</div></div>';
}
function coverage(){
 if(!report)return '';
 const columns=BOOK_KEYS.map(k=>{
  const x=value(k),m=x?(k==='life'?x.reviewMonths:k==='time'?x.recordedMonths:x.months):null;
  return '<div class="real-row"><span>'+esc(BOOKS[k].name)+'</span><small>'+esc(m?m.map((v,i)=>v!==null&&v!==undefined?String(i+1).padStart(2,'0')+'月':'').filter(Boolean).join(' · ')||'未记录':report.sections[k].state==='ready'?'未记录':'尚未读取')+'</small></div>';
 }).join('');
 return title('数据覆盖与完整性','有记录的月份，不自动补零')+'<div class="card">'+columns+'</div>';
}
const paragraphs=a=>a.map(p=>'<p>'+esc(p)+'</p>').join('');
function editorialChapter(view){const c=narrative?.chapters?.find(c=>c.view===view);return c?'<article class="card annual-editorial"><div class="eyebrow">年度纪实 · '+esc(narrative.author)+' 撰写</div><h2>'+esc(c.heading)+'</h2>'+paragraphs(c.paragraphs)+'<p class="muted">资料截至 '+esc(narrative.asOf)+'，与下方自动统计独立。</p></article>':'';}
function editorialOverview(){
 if(!narrative)return '';
 return title('年度纪实','独立撰写 · '+narrative.author+' · 截至 '+narrative.asOf)+'<article class="card annual-editorial"><div class="eyebrow">LEDGER PERSONAL YEAR IN REVIEW</div><h2>'+esc(narrative.title)+'</h2><p class="muted">'+esc(narrative.subtitle)+'</p>'+paragraphs(narrative.opening)+'<details class="annual-editorial-full"><summary>阅读完整年度纪实</summary>'+narrative.chapters.map(c=>'<h3>'+esc(c.heading)+'</h3>'+paragraphs(c.paragraphs)).join('')+'<h3>'+esc(narrative.closing.heading)+'</h3>'+paragraphs(narrative.closing.paragraphs)+'<h3>事实依据与统计口径</h3>'+paragraphs(narrative.notes)+'</details><div class="real-actions"><button type="button" data-export-narrative>导出年度纪实</button></div></article>';
}
function overview(){
 const l=value('life'),f=value('finance'),t=value('time'),learn=value('learn'),w=value('weekly');
 const sc=report?sourceCards(report):drawEmpty('没有取得真实数据。请连接 AnnualReview-Data。');
 const state=(hasData()||narrative)?'五种记录，一个人生。年度纪实与原始账本的统计快照，回顾这一年留下的变化。':'等待年度私有仓连接。未读取的数据不会显示成零或模拟数字。';
 let html=heading('LEDGER ANNUAL REVIEW · 年度档案',selected+'\n把这一年，留下来。',state,'<div class="hero-actions"><button type="button" data-story-start '+(!hasData()&&!narrative?'disabled':'')+'>▶ 开始年度故事</button><button type="button" data-report-view="archive">历年档案</button><button type="button" data-open-connect>数据连接</button></div>');
 html+=journeyMarkup(narrative?.journey,selected);
 html+='<div id="realFootprint">'+footprintMarkupReal()+'</div>';
 html+=editorialOverview();
 html+=title('数据来源','只读 · 固定提交版本')+sc;
 html+=title('这一年的四个数字','点击五个维度获取统计依据')+metrics([
  ['复盘日档',l?fmt(l.reviewDays)+' 日':'—','LifeLedger · 日期文件去重'],['快照截止日资产',money(f?.assetEnd?.amount),'FinanceLedger · '+(f?.assetEnd?.warnings?.length?'估值待核实':'截至 '+(report?.to||'所选日期'))],
  ['已登记在岗时长',hour(t?.minutes),'TimeLedger · 完整上下班记录，仅扣已登记休息'],['明确完成日期的学习事项',learn?.recordedCompletions!=null?fmt(learn.recordedCompletions)+' 项':'未记录','LearnLedger · 不推算学习时长']
 ]);
 const preview=[[l?fmt(l.reviewDays)+' 个复盘日期':'未读取','这一年，我经历了什么','life'],[money(f?.assetEnd?.amount),'这一年，我积累了什么','finance'],[hour(t?.minutes),'这一年，我的时间去了哪里','time'],[learn?.recordedCompletions!=null?fmt(learn.recordedCompletions)+' 项明确完成事项':'年度完成时间未记录','这一年，我学会了什么','learn'],[w?fmt(w.published)+' 篇已归档':'未读取','这一年，世界发生了什么','weekly']];
 html+=title('五个 Ledger，五份年报','选择维度深入回看')+'<div class="grid">'+preview.map(([amount,h,k])=>'<article class="card"><div class="eyebrow" style="color:'+colors[k]+'">'+esc(BOOKS[k].name)+'</div><h3>'+esc(h)+'</h3><div class="real-metric"><strong>'+esc(amount)+'</strong><span>真实记录口径</span></div><button type="button" data-report-view="'+k+'">查看年报</button></article>').join('')+'</div>';
 if(!narrative)html+=title('年度叙事','不凭空生成 AI 评价')+'<div class="card"><p>目前仅从明确的原始资料提取日期、记录数量和财务汇总；未经核实的经历、学习时长、目标与结果不编造。</p></div>';
 html+=timeline()+coverage()+letterView();
 if(comparison)html+=comparisonMarkup();
 return html;
}
function footprintMarkupReal(){
 if(footprint?.stops?.length)return window.footprintMarkup(selected)+(footprint.curated?warning('经人工核对的行程示意；不是 GPS 轨迹。中转与取消行程不计入到访，日期待核处明确标注。'):!footprint.complete?warning('足迹提取尚未覆盖全部日期复盘，图中城市只是已读取部分。'):'')+unknownCancel();
 let content=title('年度足迹','确定性提取 · 不猜测所在地');
 const l=value('life');
 if(!l)return content+drawEmpty('该年度未取得实际足迹。');
 content+='<div class="card"><p>'+esc(travelStatus||'待核实实际行程记录；不会推测未记录的行踪。')+'</p>'+
 '<button type="button" id="readFootprint">'+(travelStatus.startsWith('正在')?'正在提取…':'重新读取足迹')+'</button></div>';
 if(footprint)content+=warning('没有提取到符合明确到达规则的城市。未到访不等于未旅行；可补入经核对的私有结构化地点记录。')+unknownCancel();
 return content;
}
function unknownCancel(){
 if(!footprint?.unlocatedCanceled?.length)return '';
 return '<div class="card"><h3>未成行记录 · 起点未核实</h3>'+footprint.unlocatedCanceled.map(x=>'<div class="real-row"><span>'+esc(x.date)+' · '+esc(x.reason)+'</span><small>'+esc(x.path||'')+'</small></div>').join('')+'<p class="muted">不猜测出发地，不绘制虚构路线，不计入到访。</p></div>';
}
function privateLink(path,section){
 if(!path||path.includes('..')||!section?.source?.ref)return '';
 const url='https://github.com/'+BOOKS.life.repo+'/blob/'+section.source.ref+'/'+path.split('/').map(encodeURIComponent).join('/');
 return '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">查看原文</a>';
}
function lifeView(){
 const x=value('life');let html=heading('LifeLedger · 年度报告','这一年，我经历了什么','日期文件只计一次，未收录的日期不推算。');
 html+=editorialChapter('life');
 if(!x)return html+drawEmpty(report?.sections.life?.error||'尚未读取');
 html+=metrics([['复盘日期',fmt(x.reviewDays)+' 日','每日复盘文件'],['饮食记录日期',fmt(x.mealDays)+' 日','不是实际餐食笔数'],['独立年度复盘',fmt(x.annual.length)+' 篇','年度复盘目录'],['记录覆盖',x.coverage?x.coverage.join(' 至 '):'未记录','不推算完整年度']]);
 html+=monthChart('每月复盘日期数',x.reviewMonths)+monthChart('每月饮食记录日期数',x.mealMonths);
 html+=title('每日复盘索引','本次读取的日期文件')+'<div class="card">'+(x.review?.map(r=>'<div class="real-row"><span>'+esc(r.date)+'</span>'+privateLink(r.path,report.sections.life)+'</div>').join('')||'<p class="muted">本地快照仅保留汇总，不含原文目录。</p>')+'</div>';
 return html;
}
function financeView(){
 const f=value('finance');let html=heading('FinanceLedger · 年度报告','这一年，我积累了什么','按原账本退款及历史汇率口径；区分资产统计截止日、估值有效日及读取日期。');
 html+=editorialChapter('finance');
 if(!f)return html+drawEmpty(report?.sections.finance?.error||'尚未读取');
 html+=metrics([['期初资产',money(f.assetStart.amount),'截至 '+f.assetStart.date],['期末／截至资产',money(f.assetEnd.amount),'截至 '+f.assetEnd.date+' · '+(f.assetEnd.warnings.length?'待核实估值':'按账本报价')],['账面分类收入',money(f.income),f.classifiedOnly?'仅可拆分记录':'含公积金等，非可支配现金'],['账面分类支出',money(f.expense),f.classifiedOnly?'仅可拆分记录':'退款按原支出日冲减'],['账面收支差额',money(f.net),'旧净额或缺汇率时不计算'],['记录笔数',fmt(f.recorded)+' 笔','所有未删除的入账记录']]);
 const warn=[...f.warnings,...f.assetStart.warnings,...f.assetEnd.warnings];
 if(warn.length)html+=[...new Set(warn)].map(warning).join('');
 html+=monthChart('每月已拆分收支',f.months,{mode:'flow',caption:'绿：收入 · 红：支出；高度表示绝对金额，符号见明细'});
 html+=title('日常支出分类','仅可拆分、已折合人民币')+rows(f.expenseGroups.map(g=>[g.tag+' · '+g.count+' 笔',money(g.amount)]));
 html+=title('统计依据与估值日期','不以最新价格回填历史')+'<div class="card">'+[
  ['历史净额笔数',fmt(f.legacyCount)+' 笔'],['历史净流出',money(f.legacyNet)],['旧记录未拆分',f.earlyIncome+' 笔收入／'+f.earlyExpense+' 笔支出'],['缺汇率流水',fmt(f.excludedUnconverted)+' 笔'],['退款关联无效',fmt(f.invalidLinks)+' 笔（全账本校验）'],['历史汇率归档截至',f.fxArchiveAsOf||'未读取']
 ].map(([a,b])=>row(a,b)).join('')+[f.assetStart,f.assetEnd].map(p=>'<h3>'+esc(p.date)+' · 资产估值</h3>'+row('自动估值报告日期',p.autoAsOf||'无')+row('报告生成时间',p.autoGeneratedAt||'未提供')+row('账户估值记录日期',p.recordValuationDates?.join('、')||'未提供')+row('资产折算汇率有效日期',Object.entries(p.fxDates||{}).map(([k,v])=>k+' '+v).join('；')||'未使用或未取得')+p.nav.map(n=>row(n.platform+' · '+n.product,n.navDates.length?'净值日 '+n.navDates.join('、')+(n.failed?' · 有失败沿用项':''):'估值日 '+n.asOf+' · 人工')).join('')).join('')+'</div>';
 return html;
}
function timeView(){
 const t=value('time');let html=heading('TimeLedger · 年度报告','这一年，我的时间去了哪里','只统计已登记且完整的到岗、离岗记录，扣除已登记休息。排除统计日期不是实际休假；未登记休息不代表没有休息。');
 html+=editorialChapter('time');
 if(!t)return html+drawEmpty(report?.sections.time?.error||'尚未读取');
 html+=metrics([['已登记在岗时长',hour(t.minutes),'扣除明确登记的休息分钟'],['完整工时日期',fmt(t.complete)+' 日','含跨午夜'],['不完整工作日',fmt(t.incomplete)+' 日','无完整上下班记录'],['实际登记非工作日',t.excluded==null?'旧快照未分列':fmt(t.off)+' 日','不包括排除统计日期'],['排除统计日期',t.excluded==null?'待刷新快照':fmt(t.excluded)+' 日','不代表实际休假'],['已登记休息扣除',t.registeredBreakMinutes==null?'旧快照未提供':fmt(t.registeredBreakMinutes)+' 分钟','不推算未登记的休息']]);
 return html+monthChart('每月已登记在岗时长',t.months,{mode:'hours'})+rows([['有记录日期',fmt(t.recorded)+' 日'],['完整工作记录覆盖',t.completeCoverage?t.completeCoverage.join(' 至 '):'未记录或旧版快照'],['登记日期覆盖',t.coverage?t.coverage.join(' 至 '):'未记录']]);
}
function learnView(){
 const l=value('learn');let html=heading('LearnLedger · 年度报告','这一年，我学会了什么','课程计划不等于实际学习；无明确完成日期的任务不能归入某年。');
 html+=editorialChapter('learn');
 if(!l)return html+drawEmpty(report?.sections.learn?.error||'尚未读取');
 return html+metrics([['明确完成日期的任务',l.recordedCompletions!=null?fmt(l.recordedCompletions)+' 项':'未记录','仅显式完成日期'],['本机历史学习时长',hour(l.localStudy?.minutes),'只来源于当前浏览器明确历史记录，未并入云端统计'],['当前任务快照',fmt(l.current)+' 项','不是历史年度新增任务'],['当前已勾完成',fmt(l.currentDone)+' 项','不是该年度完成数']])+warning('当前已完成任务中 '+l.undated+' 项无完成日期。不把未记录解释为没有学习，也不自动用课时计划代替实际学习。')+monthChart('明确日期的完成事项',l.months)+(l.localStudy?monthChart('本机历史学习分钟',l.localStudy.months,{mode:'hours',caption:'仅本机存档，不跨设备合并'}):'');
}
function weeklyView(){
 const w=value('weekly');let html=heading('WeeklyLedger · 年度报告','这一年，世界发生了什么','按周报索引的发布日期统计归档。阅读进度是本机状态，不等于实际阅读。');
 html+=editorialChapter('weekly');
 if(!w)return html+drawEmpty(report?.sections.weekly?.error||'尚未读取');
 html+=metrics([['已归档周报',fmt(w.published)+' 篇','发布日期'],['AI Infra',fmt(w.infra)+' 篇','主题索引'],['Agent Harness',fmt(w.agent)+' 篇','主题索引'],['已阅读','未统计','各设备本地进度不合并']])+monthChart('每月归档周报',w.months);
 return html+title('周报目录','只列当年度归档')+'<div class="card">'+(w.reports||[]).map(r=>'<div class="real-row"><span>'+esc(r.title)+'<br><small>'+esc(r.date+' · '+r.topic)+'</small></span><a href="../weekly/#report/'+r.id.split('/').map(encodeURIComponent).join('/')+'" target="_blank" rel="noopener noreferrer">周报</a></div>').join('')+'</div>';
}
function timeline(){
 if(!report)return '';
 const l=value('life'),w=value('weekly'),t=value('time'),f=value('finance'),learn=value('learn'),entries=[];
 for(let i=0;i<12;i++){
  const m=String(i+1).padStart(2,'0')+'月',bits=[];
  if(l?.reviewMonths?.[i]!=null)bits.push('复盘 '+l.reviewMonths[i]+' 日');
  if(w?.months?.[i]!=null)bits.push('周报 '+w.months[i]+' 篇');
  if(t?.months?.[i]!=null)bits.push('已登记工时 '+hour(t.months[i]));
  if(f?.months?.[i])bits.push('收支 '+money(f.months[i].income)+' / '+money(f.months[i].expense));
  if(learn?.months?.[i]!=null)bits.push('明确完成日期事项 '+learn.months[i]+' 项');
  if(bits.length)entries.push([m,bits.join(' · ')]);
 }
 return title('一年大事 · 五维时间轴','按月合并实际已有记录，不推断因果')+rows(entries.length?entries:[['记录','尚无明确时间节点']]);
}
function letterView(){
 const old=drafts.get(selected)||stored(letterKey,{})[selected]||{};
 return title('写给未来的自己','本机私有文字 · 不由 AI 代写')+'<div class="card"><p>写给 '+(selected+1)+' 年的我。文字仅在本机保存；导出年报时会包含这些文字。不会写入 GitHub 或公开仓。</p><label for="realLetter">想留下的话</label><textarea class="real-note" id="realLetter">'+esc(old.letter||'')+'</textarea><label for="realQuestion">下一年想验证的问题</label><textarea class="real-note" id="realQuestion">'+esc(old.question||'')+'</textarea><div class="real-actions"><button data-save-letter>保存本机文字</button><span id="letterStatus" class="muted"></span></div></div>';
}
function comparableMetrics(a){
 const get=k=>a?.sections?.[k]?.state==='ready'?a.sections[k].value:null;
 const l=get('life'),f=get('finance'),t=get('time'),w=get('weekly'),learn=get('learn');
 return [['复盘日期',l?.reviewDays,fmt],['截止总资产',f?.assetEnd?.amount,money],['账面收支差额',f?.net,money],['已登记在岗时长',t?.minutes,hour],['有明确完成日期事项',learn?.recordedCompletions,fmt],['周报已归档',w?.published,fmt]];
}
function comparisonMarkup(){
 if(!compareReport){const text={loading:'正在读取前一年度。',missing:'前一年度尚未制作。',failed:'未取得前一年度数据。请确认数据连接。',idle:'尚未读取前一年度。'}[comparisonState];return title('年度对比','同口径 · 未记录不作差')+'<div class="card"><p class="muted" role="status">'+esc(text)+'</p>'+(comparisonState==='loading'?'':'<button type="button" data-retry-comparison>重新读取前一年度</button>')+'</div>';}
 const a=comparableMetrics(report),b=comparableMetrics(compareReport);
 return title('年度对比',selected+' 与 '+(selected-1)+'；数据覆盖可能不同')+rows(a.map((x,i)=>[x[0],x[2](x[1])+' / '+x[2](b[i][1])]));
}
function archiveView(){
 const store=stored(archiveKey,{}),years=Object.keys(store).filter(y=>Array.isArray(store[y])).sort((a,b)=>Number(b)-Number(a));
 let html=heading('Ledger Annual Review · 年度档案','历年档案','只读报告由当前五仓记录确定；本机快照保留当时的版本，修订只增加新版本。');
 html+='<div class="card"><p>只在你明确保存时，才在此浏览器留存真实年报汇总。不会上传原始数据或者复制虚构样稿的信件，清理浏览器会删除本机快照；可把 Markdown / JSON 导出到你自己的私有归档。</p><div class="real-actions"><button data-save-archive '+(!report?.ready||report?.provisional||report?.archived?'disabled':'')+'>保存本机年度快照</button><button data-export-json '+(!hasData()?'disabled':'')+'>导出真实 JSON</button></div></div>';
 if(report?.provisional)html+=warning('当前年度尚未结束，暂不能封存为上一年度快照。');
 html+=title('本机快照书架','仅对本机浏览器可见')+(years.length?years.map(y=>'<div class="card"><h3>'+esc(y)+' 年</h3>'+store[y].map((r,i)=>'<div class="real-row"><span>v'+(i+1)+' · '+esc(r.generatedAt||'')+'</span><button data-archive-year="'+esc(y)+'" data-archive-index="'+i+'">查看快照</button></div>').join('')+'</div>').join(''):drawEmpty('尚无真实年度快照。'));
 return html;
}
const views={overview,life:lifeView,finance:financeView,time:timeView,learn:learnView,weekly:weeklyView,archive:archiveView};
function render(){
 window.disposeGlobe?.();
 updateNav();
 window.setAnnualRealFootprint(selected,footprint);
 $('content').innerHTML=views[active]();
 initJourney($('content'));
 if(active==='overview'&&footprint?.stops?.length)window.initGlobe?.(selected);
 updateReading();
 $('export').disabled=!hasData();markVisibleViewed();
}
async function load({force=false}={}){
 const gen=++sequence;controller?.abort();controller=new AbortController();clearTimeout(pollTimer);
 if(!force){report=null;compareReport=null;footprint=null;narrative=null;travelStatus='';comparisonState='idle';lastReadError=false;checkedAt=null;}
 const creds=auth();
 if(!creds?.length){statusText();render();return;}
 if(!report){statusText(true);render();}$('refresh').disabled=true;
 try{
  const c=createCloudClient(creds,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])});
  const forYear=selected;
  const docs=await Promise.allSettled([c.getReport(forYear),c.getNarrative(forYear)]);
  if(gen!==sequence)return;
  retainedPrevious=(docs[0].status==='rejected'&&!!report)||(docs[1].status==='rejected'&&!!narrative);
  if(docs[0].status==='fulfilled')report=docs[0].value;
  if(docs[1].status==='fulfilled')narrative=docs[1].value;
  lastReadError=docs.some(x=>x.status==='rejected');checkedAt=new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
  footprint=curatedFootprint(narrative?.footprint,selected)||report?.footprint||null;travelStatus=report?.footprintStatus||'年度足迹以经核实的纪实为准';
  if(report){
   if(report.sections.learn.state==='ready')report.sections.learn.value.localStudy=localStudySummary(stored('learnledger.entries.v1',[]),report);
   history.set(selected,report);
  }
  statusText();render();
  if(!narrative&&docs[1].status==='fulfilled')$('sourceStatus').insertAdjacentHTML('beforeend','<span>年度纪实尚未制作，请在与 dot 的对话中请我整理。统计快照仅供参考。</span>');
  else if(narrative&&!readyForPrompt(narrative,selected))$('sourceStatus').insertAdjacentHTML('beforeend','<span>年度纪实仍在准备或验收中。</span>');
  if(comparison)void loadCompare();
 }catch(e){if(gen!==sequence)return;$('sourceStatus').textContent='读取未完成。请检查 AnnualReview-Data 权限或稍后重试。';}
 finally{if(gen===sequence)$('refresh').disabled=false;}
}
function refreshFootprintRegion(){
 const root=$('realFootprint');if(active!=='overview'||!root)return;
 window.disposeGlobe?.();window.setAnnualRealFootprint(selected,footprint);
 root.innerHTML=footprintMarkupReal();if(footprint?.stops?.length)window.initGlobe?.(selected);updateReading();
}
async function readFootprint(){travelStatus='正在重新读取私仓足迹…';refreshFootprintRegion();void load({force:true});}
async function loadCompare(){
 const gen=sequence,req=++compareSequence,y=selected-1;if(y<1900||!comparison)return;
 const current=()=>gen===sequence&&req===compareSequence&&comparison&&selected===y+1;
 comparisonState='loading';compareReport=null;if(active==='overview')render();
 try{
  const c=createCloudClient(auth()||[],{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])});
  const r=history.get(y)||await c.getReport(y);if(!current())return;
  if(!r)comparisonState='missing';else{history.set(y,r);compareReport=r;comparisonState='ready';}
 }catch{if(!current())return;comparisonState='failed';}
 if(current()&&active==='overview')render();
}
function switchYear(y){if(!Number.isInteger(y)||y<1900||y>current)return;report=null;footprint=null;selected=y;$('year').value=String(y);historyReplace();void load();}
function showConnection(){
 $('annualToken').value='';$('rememberAnnual').checked=remembered();
 $('connectMessage').textContent=storedToken()?'Annual 已单独连接；留空可继续使用已保存令牌。':'未单独绑定 Annual 令牌；可复用已同时授权 AnnualReview-Data 的现有令牌。';
 $('connectDialog').showModal();
}
$('connect').onclick=showConnection;$('closeConnect').onclick=()=>$('connectDialog').close();
$('connectionForm').addEventListener('submit',e=>{
 e.preventDefault();const token=$('annualToken').value.trim();
 if(token&&!/^[\x21-\x7e]{1,2048}$/.test(token)){$('connectMessage').textContent='令牌不能包含空白或非英文字符。';return;}
 try{if(token){sessionStorage.removeItem(ANNUAL_TOKEN_KEY);localStorage.removeItem(ANNUAL_TOKEN_KEY);($('rememberAnnual').checked?localStorage:sessionStorage).setItem(ANNUAL_TOKEN_KEY,token);}}catch{$('connectMessage').textContent='当前浏览器禁止保存会话令牌，无法连接。';return;}
 $('annualToken').value='';$('connectDialog').close();connectionDisabled=false;history.clear();report=null;footprint=null;void load({force:false});
});
$('disconnectAnnual').onclick=()=>{
 try{localStorage.removeItem(ANNUAL_TOKEN_KEY);sessionStorage.removeItem(ANNUAL_TOKEN_KEY);}catch{}
 $('annualToken').value='';$('connectMessage').textContent='已清除 Annual 专用令牌。可继续复用其他账本令牌，或者关闭并停止本会话读取。';
 controller?.abort();clearTimeout(pollTimer);sequence++;history.clear();report=null;compareReport=null;footprint=null;narrative=null;lastReadError=false;comparisonState='idle';connectionDisabled=true;$('refresh').disabled=false;statusText();render();
};
$('refresh').onclick=()=>{connectionDisabled=false;void load({force:true});};
$('year').onchange=()=>switchYear(Number($('year').value));
$('compare').onclick=()=>{comparison=!comparison;$('compare').setAttribute('aria-pressed',String(comparison));if(comparison){setView('overview',false);void loadCompare();}else{compareSequence++;compareReport=null;comparisonState='idle';render();}};
function download(text,name,type='text/plain;charset=utf-8'){
 const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function aggregateCopy(r){
 const x=structuredClone(r),l=x.sections.life?.value,w=x.sections.weekly?.value;
 if(l){delete l.review;delete l.meals;delete l.paths;}if(w)delete w.reports;
 return x;
}
function exportMd(){
 if(!hasData())return;
 const l=stored(letterKey,{})[selected]||{},m=comparableMetrics(report);
 const lines=['# Ledger '+selected+' 年度回顾（真实私有报告）','', '> 私有数据；来自已读取的账本。若包含个人信件，请勿公开分享。','',report.from+' 至 '+report.to+(report.provisional?' · 年度未结束':'')+'；读取 '+report.generatedAt,'','## 来源版本'];
 for(const k of BOOK_KEYS){const s=report.sections[k];lines.push('- '+BOOKS[k].name+'：'+(s.state==='ready'?s.source.ref+'（提交 '+(s.source.commitDate||'未提供')+'）':s.error));}
 lines.push('','## 核心数字',...m.map(([k,v,f])=>'- '+k+'：'+f(v)));
 const f=value('finance');if(f){lines.push('','## 财务口径及估值日期',...f.warnings.map(x=>'- '+x),...f.assetEnd.warnings.map(x=>'- '+x),'- 资产统计截止：'+f.assetEnd.date,'- 自动估值报告日期：'+(f.assetEnd.autoAsOf||'未读取'),'- 自动报告生成时间：'+(f.assetEnd.autoGeneratedAt||'未提供'),'- 估值净值日：'+f.assetEnd.nav.map(x=>x.platform+'/'+x.product+' '+x.navDates.join('、')).join('；'),'- 折算汇率日：'+JSON.stringify(f.assetEnd.fxDates));}
 if(footprint){lines.push('','## 已明确到访城市',...footprint.stops.map(x=>'- '+x.date+' '+x.name+' · '+(x.path||x.source)),'','### 未成行计划',...footprint.canceled.map(x=>'- '+x.date+' '+x.from.name+' → '+x.to.name+' · '+x.path));}
 if(narrative)lines.push('','## 独立撰写的年度纪实','',narrativeMarkdown(narrative));
 lines.push('','## 写给未来的自己（本机文字）',l.letter||'（尚未保存）','','## 下一年想验证的问题',l.question||'（尚未保存）','');
 download(lines.join('\n'),'Ledger-'+selected+'-年度回顾-私有.md','text/markdown;charset=utf-8');
}
$('export').onclick=exportMd;
function saveArchive(){
 if(!report?.ready||report.provisional||report.archived)return;
 const s=stored(archiveKey,{}),copy=aggregateCopy(report);copy.archived=true;copy.footprint=footprint?structuredClone(footprint):null;copy.letter=stored(letterKey,{})[selected]||null;copy.narrative=narrative?structuredClone(narrative):null;
 // Explicit archive action stores no tokens, raw ledger or raw journal text.
 (s[selected]??=[]).push(copy);
 if(save(archiveKey,s))render();else modal('无法保存','<p>浏览器存储不可用，请导出真实 JSON 留档。</p>');
}
function showArchived(y,i){
 const x=stored(archiveKey,{})[y]?.[i];if(!x||!x.archived||x.schema!==1)return;
 controller?.abort();sequence++;selected=Number(y);$('year').value=String(y);report=x;footprint=x.footprint||null;narrative=validNarrative(x.narrative,Number(y))?x.narrative:null;comparison=false;compareReport=null;$('compare').setAttribute('aria-pressed','false');
 setView('overview');statusText();
}
function buildStoryPages(){
 if(narrative)return narrative.slides.map(x=>[x.heading,x.title,x.text]);
 const r=report;if(!r)return [];
 const m=comparableMetrics(r);
 return [['年度回顾',String(selected),'把已记录的这一年留下来。'],['人生 · LifeLedger',m[0][2](m[0][1]),'复盘日期文件，不是推算全年活动。'],['年度足迹',footprint?fmt(footprint.cityCount)+' 座城市':'待提取','只显示能够从明确记录确认的城市；取消计划不计到访。'],['财务 · FinanceLedger',m[1][2](m[1][1]),'截至 '+r.to+'。尚待披露的持仓估值保持暂定。'],['时间 · TimeLedger',m[3][2](m[3][1]),'只统计完整登记的净工时。'],['学习 · LearnLedger',m[4][2](m[4][1]),'明确完成日期事项；没有学习时长则不推算。'],['周报 · WeeklyLedger',m[5][2](m[5][1]),'按已归档周报发布日期。'],['把记录留下来',r.ready?'5/5 数据源':'部分数据源','原始记录和统计版本相互独立；未记录不补零。']];
}
function story(){
 const pages=storyPages;if(!pages.length)return;
 const [h,n,p]=pages[storyStep];
 $('storyProgress').innerHTML=pages.map((_,i)=>'<i style="opacity:'+(i<=storyStep?'1':'.25')+'"></i>').join('');
 $('storyStage').innerHTML='<div class="real-story-inner"><div class="eyebrow">LEDGER YEAR IN REVIEW · '+selected+'</div><h2>'+esc(h)+'</h2><strong>'+esc(n)+'</strong><p>'+esc(p)+'</p></div>';
 $('storyCount').textContent=(storyStep+1)+' / '+pages.length;$('storyPrev').disabled=storyStep===0;$('storyNext').textContent=storyStep===pages.length-1?'结束故事':'下一章';
}
$('storyClose').onclick=()=>$('story').close();$('storyPrev').onclick=()=>{if(storyStep>0){storyStep--;story();}};$('storyNext').onclick=()=>{if(storyStep===storyPages.length-1)$('story').close();else{storyStep++;story();}};
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-report-view'))setView(b.dataset.reportView);
 else if(b.hasAttribute('data-open-connect'))showConnection();
 else if(b.hasAttribute('data-retry-comparison'))void loadCompare();
 else if(b.id==='readFootprint')void readFootprint();
 else if(b.hasAttribute('data-month-detail'))modal(b.dataset.chartLabel+' · '+(Number(b.dataset.monthDetail)+1)+' 月','<p>'+esc(b.dataset.chartValue)+'</p>');
 else if(b.hasAttribute('data-jump')){if($('detail').open)$('detail').close();$(b.dataset.jump)?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
 else if(b.hasAttribute('data-reading-index'))modal(selected+' 年度回顾 · 目录','<div class="reading-modal">'+readingIndex.map(x=>'<button type="button" data-jump="'+x.id+'">'+esc(x.title)+'</button>').join('')+'</div>');
 else if(b.hasAttribute('data-save-letter')){
  const s=stored(letterKey,{});s[selected]={letter:$('realLetter').value,question:$('realQuestion').value,updatedAt:new Date().toISOString()};
  drafts.set(selected,s[selected]);$('letterStatus').textContent=save(letterKey,s)?'已保存本机':'保存失败，可先复制文字';
 }
 else if(b.hasAttribute('data-save-archive'))saveArchive();
 else if(b.hasAttribute('data-archive-year'))showArchived(b.dataset.archiveYear,Number(b.dataset.archiveIndex));
 else if(b.hasAttribute('data-export-json')&&hasData())download(JSON.stringify({...aggregateCopy(report),footprint,narrative,letter:stored(letterKey,{})[selected]||null},null,2),'Ledger-'+selected+'-年度回顾-私有.json','application/json');
 else if(b.hasAttribute('data-export-narrative')&&narrative)download(narrativeMarkdown(narrative),'Ledger-'+selected+'-年度纪实-私有.md');
 else if(b.hasAttribute('data-story-start')&&(hasData()||narrative)){storyPages=buildStoryPages();storyStep=0;if(storyPages.length){$('story').showModal();story();}}
});
document.addEventListener('input',e=>{if(e.target.id==='realLetter'||e.target.id==='realQuestion')drafts.set(selected,{letter:$('realLetter').value,question:$('realQuestion').value});});
window.addEventListener('hashchange',()=>{const v=location.hash.slice(1);if(Object.hasOwn(names,v)&&v!==active){active=v;render();}});
render();void load();
