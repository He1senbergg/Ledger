'use strict';
// Mock-only annual extras; all inputs are supplied fiction, never connect to real ledgers.
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const LETTER_KEY='ledger-demo-annual-letters-v3';
function readLetter(y){let all=safelyRead(LETTER_KEY,{});let a=all&&all[y];return a&&typeof a==='object'?{letter:String(a.letter??''),question:String(a.question??''),answer:String(a.answer??''),previousQuestion:String(a.previousQuestion??''),savedAt:a.savedAt??null}:{letter:'',question:'',answer:'',previousQuestion:'',savedAt:null}}
function writeLetter(y,letter,question,answer,previousQuestion){let all=safelyRead(LETTER_KEY,{});if(!all||typeof all!=='object')all={};all[y]={letter,question,answer,previousQuestion,savedAt:new Date().toISOString()};return safelyWrite(LETTER_KEY,all)}
function goalsFor(y){
 let a=d(y),f=fStats(a.finance),savingTarget=y===2026?200000:160000;
 return [
 {label:'课程计划',source:'LearnLedger',target:a.learn.planned,actual:a.learn.done,unit:'项',status:a.learn.done>=a.learn.planned?'完成':'部分完成',note:'完成状态来自课程记录；未完成的课程继续保留，不把阅读时间等同于掌握。'},
 {label:'净储蓄目标',source:'FinanceLedger',target:savingTarget,actual:f.net,unit:'元',status:f.net>=savingTarget?'完成':'未达目标',note:'模拟年初目标；年度统计只计真实收支类型，不把内部转账重复计算。'},
 {label:'重要决策后续复盘',source:'LifeLedger',target:a.life.decisions,actual:a.life.resolved,unit:'项',status:a.life.resolved===a.life.decisions?'完成':'待验证',note:'只统计有后续证据的决策，未验证不等于错误。'}
 ];
}
function markerMonth(t){if(t.startsWith('Q'))return Number(t[1])*3-2;return Number(t.match(/\d+/)?.[0]??12)}
function mixedTimeline(y){
 let arr=[];for(let i=1;i<=5;i++)d(y)[keys[i]].timeline.forEach((v,j)=>arr.push({month:markerMonth(v[0]),period:v[0],source:i,index:j,title:v[1],description:v[2],day:null}));
 for(let [j,v] of makeFootprint(y).stops.entries())if(v.id!=='SA')arr.push({month:Number(v.date.slice(5,7)),period:v.date.slice(5),source:1,index:j,title:'到访 '+v.name,description:v.source+' · '+v.evidence,day:Number(v.date.slice(8)),travel:true});
 arr.sort((a,b)=>a.month-b.month||(a.day??0)-(b.day??0)||a.source-b.source);return arr
}
let timelineFilter=0,timelineExpanded=false;
function mixedTimelineMarkup(y,filter=0,expanded=false){let a=mixedTimeline(y).filter(x=>!filter||x.source===filter),months=[...new Set(a.map(x=>x.month))];return (expanded?months:months.slice(0,4)).map(m=>'<section class="cross-month"><div class="cross-date">'+String(m).padStart(2,'0')+'<small>月</small></div><div class="cross-events">'+a.filter(x=>x.month===m).map(x=>'<button class="cross-event" style="--event-color:'+colors[x.source]+'" data-cross-source="'+x.source+'" data-cross-index="'+x.index+'" '+(x.travel?'data-cross-travel':'')+'><span class="cross-tag">'+names[x.source]+' · '+x.period+'</span><b>'+x.title+'</b><span>'+x.description+'</span></button>').join('')+'</div></section>').join('')||'<p class="use-note">此筛选暂无示例记录。</p>'}
function timelineView(y){return '<div class="section-title"><h2>一年大事 · 五维时间轴</h2><span>跨账本合并，不推断因果</span></div><div class="card"><div class="timeline-filter"><button aria-pressed="true" data-timeline-filter="0">全部</button>'+names.slice(1,6).map((_,j)=>'<button data-timeline-filter="'+(j+1)+'" aria-pressed="false">'+short[j+1]+'</button>').join('')+'</div><div id="crossTimeline" class="cross-timeline">'+mixedTimelineMarkup(y,0,false)+'</div><button data-timeline-expand style="margin-top:13px;width:100%">展开完整时间轴</button><p class="use-note">时间粒度沿用原记录：月度或季度条目不虚构具体日期。正式版按可追溯事件合并。</p></div>'}
function goalsView(y){return '<div class="section-title"><h2>年初目标 vs 年末结果</h2><span>虚构目标 · 可核对结果</span></div><div class="grid goal-grid">'+goalsFor(y).map(g=>'<div class="card"><div class="card-head"><h3>'+g.label+'</h3><span class="goal-status '+(g.status==='完成'?'success':'')+'">'+g.status+'</span></div><small class="goal-source">'+g.source+'</small><div class="goal-values"><div><small>年初目标</small><b>'+(g.unit==='元'?money(g.target):fmt(g.target)+' '+g.unit)+'</b></div><div><small>年末结果</small><b>'+(g.unit==='元'?money(g.actual):fmt(g.actual)+' '+g.unit)+'</b></div></div><div class="track"><span style="width:'+Math.min(100,g.actual/g.target*100)+'%"></span></div><p class="use-note">'+g.note+'</p></div>').join('')+'</div><div class="card" style="margin-top:12px"><div class="card-head"><h3>判断有没有被证实？</h3><small>示例 · 人工复核</small></div><div class="status-pair"><span>年初假设</span><b>只要投入学习时间，就代表掌握知识</b></div><p class="narrative" style="margin-top:14px;font-size:16px">证据不足。时长能够说明投入，但掌握程度必须由实验和独立解决问题来验证。这样的判断应当被修正，而不是在年报里包装成成功。</p></div>'}
function coverageView(y){let seriesBy=keys.slice(1,6).map((_,j)=>series(j+1,y));return '<div class="section-title"><h2>数据覆盖与完整性</h2><span>没有记录 ≠ 零</span></div><div class="card coverage-card"><div class="coverage-legend"><span><i></i>有记录，完整性待核</span><span><i class="missing"></i>未记录</span></div><div class="coverage-table"><div class="coverage-row coverage-header"><span>账本 / 月份</span>'+Array.from({length:12},(_,j)=>'<span>'+(j+1)+'</span>').join('')+'</div>'+seriesBy.map((a,j)=>'<div class="coverage-row"><b title="'+names[j+1]+'">'+short[j+1]+'</b>'+a.map((v,m)=>'<button title="'+(m+1)+' 月 '+(v===null?'未记录':'有记录')+'" aria-label="'+names[j+1]+' '+(m+1)+'月 '+(v===null?'未记录':'有记录')+'" class="coverage-cell '+(v===null?'missing':'')+'" data-cover-ledger="'+(j+1)+'" data-cover-month="'+m+'">'+(v===null?'—':'✓')+'</button>').join('')+'</div>').join('')+'</div><p class="use-note">有记录仅代表该月存在示例数据，不表示完整覆盖每一天。切换至 2025 年可见学习账本最初两个月未收录的情形：统计只合计有记录月份，不补零、不外推。</p></div>'}
function letterView(y){let v=readLetter(y);return '<div class="section-title"><h2>写给未来的自己</h2><span>本机文字 · 导出包含填写内容，不与正式年报共享</span></div><div class="card letter-card"><div class="letter-head"><span class="eyebrow">A LETTER TO MY FUTURE SELF</span><strong>致 '+(y+1)+' 年的我</strong></div><label for="annualLetter">想留下的话</label><textarea id="annualLetter" rows="5" placeholder="这一年，我最想记住的是……">'+esc(v.letter)+'</textarea><label for="annualQuestion">下次年度回顾时，想验证的问题</label><textarea id="annualQuestion" rows="2" placeholder="例如：今年做出的选择，一年后结果如何？">'+esc(v.question)+'</textarea>'+priorQuestionView(y,v)+'<div class="letter-foot"><span id="letterStatus">'+(v.savedAt?'已保存于本机样稿空间':'尚未保存 · 不写入正式账本')+'</span><button class="primary" data-save-letter>保存示例文字</button></div><p class="use-note">归档当前年度时，已保存的话与问题会随版本一起封存。未来版本保留旧版本，不覆盖。</p></div>'}
function addAnnualPlus(i){
 if(i===0){
  timelineFilter=0;timelineExpanded=false;
  let base=el('content'),placeholder=document.createElement('div');placeholder.id='footprintAnchor';placeholder.innerHTML=footprintMarkup(year);
  let stat=base.querySelector('.stats');stat.after(placeholder);
  let a=document.createElement('div');a.innerHTML=timelineView(year)+goalsView(year)+coverageView(year)+letterView(year);
  base.append(a);initGlobe(year);
 } else if(i>=1&&i<=5){
  const n=document.createElement('div');n.innerHTML=coverageView(year);el('content').append(n);
 } else if(i===6){
  const note=document.createElement('div');note.className='card';note.style.marginTop='14px';note.innerHTML='<h3 style="margin:0">年度封存策略</h3><p>每年 1 月 1 日以当时可用数据生成上一年度快照。在实际数据补齐后，可以重新生成 v2、v3，保留 v1 的原文章节、目标、足迹、私人信件以及源数据版本。</p><p class="use-note">样稿的归档按钮已经保存完整虚构数据快照。正式版需要用户授权实际读取和持久化。</p>';el('content').append(note);
 }
}
function annualPlusMarkdown(y){
 const f=makeFootprint(y),letter=readLetter(y),lines=['','## 年度足迹（虚构）','',...f.stops.map(x=>'- '+x.date+' '+x.name+' · '+x.source+' / '+x.evidence),'','### 未成行计划（不计实际到访）',...(f.canceled||[]).map(x=>'- '+x.date+' '+x.from.name+' → '+x.to.name+' · '+x.reason),'','## 年初目标与年末结果（虚构）','',...goalsFor(y).map(g=>'- '+g.label+'：目标 '+g.target+' '+g.unit+'；结果 '+g.actual+' '+g.unit+'；'+g.status),'','## 数据覆盖','',...keys.slice(1,6).map((_,j)=>'- '+names[j+1]+'：'+series(j+1,y).map((x,i)=>x===null?(i+1)+'月未记录':(i+1)+'月有记录').join('、')),'','## 一年大事（虚构）','',...mixedTimeline(y).map(e=>'- '+e.period+' '+names[e.source]+'｜'+e.title),'','## 写给未来的自己','',letter.letter||'（尚未填写）','','## 下次验证的问题','',letter.question||'（尚未填写）','','## 上一年度的问题与我的回答','',letter.previousQuestion||'（暂无已保存问题）','',letter.answer||'（尚未回答）',''];
 return lines
}
document.addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-timeline-filter')){let n=Number(b.dataset.timelineFilter);timelineFilter=n;timelineExpanded=false;for(let v of document.querySelectorAll('[data-timeline-filter]'))v.setAttribute('aria-pressed',String(v===b));el('crossTimeline').innerHTML=mixedTimelineMarkup(year,n,false);document.querySelector('[data-timeline-expand]').textContent='展开完整时间轴'}
 else if(b.hasAttribute('data-timeline-expand')){timelineExpanded=!timelineExpanded;el('crossTimeline').innerHTML=mixedTimelineMarkup(year,timelineFilter,timelineExpanded);b.textContent=timelineExpanded?'收起时间轴':'展开完整时间轴'}
 else if(b.hasAttribute('data-cross-source')){let i=Number(b.dataset.crossSource),j=Number(b.dataset.crossIndex);if(b.hasAttribute('data-cross-travel')){let p=makeFootprint(year).stops[j];modal(p.name+' · 足迹时间轴','<div class="detail-box"><small>'+p.date+' · 虚构记录</small><p>'+p.source+' · '+p.evidence+'</p></div><p>正式版链接至原始地点证据。</p>')}else{let x=d()[keys[i]].timeline[j];modal(x[1],'<div class="detail-box"><small>'+names[i]+' · '+x[0]+' · 虚构记录</small><p>'+x[2]+'</p></div><p>正式版可打开原始记录，不会自动推断其他账本事件之间的因果关系。</p>')}}
 else if(b.hasAttribute('data-cover-ledger')){let i=Number(b.dataset.coverLedger),m=Number(b.dataset.coverMonth),a=series(i,year)[m];modal(names[i]+' · '+(m+1)+' 月数据','<div class="detail-box"><small>'+year+' 年 · 虚构数据</small><strong>'+(a===null?'未记录':'有记录')+'</strong><p>'+(a===null?'缺失不参与统计，不补 0。':chartNames[i]+'：'+fmt(a)+' '+chartUnits[i]+'。仍需核查是否覆盖该月所有应记录范围。')+'</p></div><p>正式版将列明原始记录范围、首次/末次同步时间和缺失原因。</p>')}
 else if(b.hasAttribute('data-save-letter')){let ok=writeLetter(year,el('annualLetter').value,el('annualQuestion').value,el('annualAnswer')?.value??'',el('priorQuestion')?.textContent??'');el('letterStatus').textContent=ok?'已保存 · 随年度版本归档':'当前浏览器不允许保存，请先导出文字';}
 else if(b.hasAttribute('data-story-globe')){el('story').close();year=storyYear;if(active!==0)go(0);else render(true);el('footprintAnchor').scrollIntoView({block:'start'});}
});

