'use strict';
// Mock-only UI. No external API or ledger integrations.
const safelyRead=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const safelyWrite=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}};
let savedArchive=safelyRead('ledger-demo-annual-archives-v2',{});
if(!savedArchive||typeof savedArchive!=='object'||Array.isArray(savedArchive))savedArchive={};
const promptKey='ledger-demo-january-first-v2';
let mockPrompt={date:'2027-01-01',visited:false,seen:[],selected:0,on:false,...safelyRead(promptKey,{})};
if(!Array.isArray(mockPrompt.seen))mockPrompt.seen=[];
function savePrompt(){safelyWrite(promptKey,mockPrompt)}
window.addEventListener('storage',e=>{if(e.key!==promptKey)return;mockPrompt={date:'2027-01-01',visited:false,seen:[],selected:0,on:false,...safelyRead(promptKey,{})};if(active===7)render();});
let storyIndex=0,storyYear=year,storyTouch=null;
const chapters=['序章','LifeLedger','年度足迹','FinanceLedger','TimeLedger','LearnLedger','WeeklyLedger','尾声'];
function startStory(){storyIndex=active>=1&&active<=5?(active>=2?active+1:active):0;storyYear=year;renderStory();el('story').showModal();el('storyNext').focus();}
function storyMove(dir){let next=storyIndex+dir;if(next>=chapters.length){el('story').close();return}if(next<0)return;storyIndex=next;renderStory()}
function renderStory(){
 stopStoryGlobe();const i=storyIndex,r=i>2?i-1:i,a=d(storyYear),stat=i===2||i===7?null:metrics(r,storyYear),color=i===2?'#0d2430':i===7?colors[0]:colors[r];
 el('story').style.setProperty('--story-color',color);
 el('storyProgress').innerHTML=chapters.map((_,j)=>'<span class="'+(j<=i?'lit':'')+'" aria-hidden="true"></span>').join('');
 el('storyCount').textContent=(i+1)+' / '+chapters.length;
 el('storyPrev').disabled=i===0;el('storyNext').textContent=i===7?'结束回顾':'下一章';
 let body;
 if(i===0)body='<div class="story-serif">'+storyYear+'</div><h2>把这一年，<br>留给未来的你。</h2><p>五个维度，八个章节。它们一起构成这一年的个人历史。</p><div class="story-mosaic">'+['人生','财务','时间','学习','周报'].map((n,j)=>'<span style="background:'+colors[j+1]+'55">'+icons[j+1]+'<small>'+n+'</small></span>').join('')+'</div>';
 else if(i===2)body=storyGlobeMarkup(storyYear);
 else if(i===7)body='<div class="story-serif">'+(storyYear+1)+'</div><h2>下一年，从这里开始。</h2><p>把已有的事实留下，把未完成的目标带走。过去不是一组分数，而是理解自己的证据。</p><div class="story-actions"><button data-story-report>阅读完整年报</button><button data-export>导出 Markdown</button></div>';
 else {let m=stat[0],x=a[keys[r]].insight;body='<div class="story-kicker">'+chapters[i]+' · '+storyYear+' 年</div><h2>'+mainTitles[r]+'</h2><div class="story-number">'+(m[2]==='元'?money(m[1]):fmt(m[1])+'<small>'+m[2]+'</small>')+'</div><div class="story-label">'+m[0]+'</div><div class="story-ministats">'+stat.slice(1,4).map(q=>'<div><strong>'+(q[2]==='元'?money(q[1]):fmt(q[1]))+'</strong><span>'+q[0]+(q[2]==='元'?'':' · '+q[2])+'</span></div>').join('')+'</div><div class="story-insight">'+x+'</div><button class="story-link" data-story-detail="'+r+'">查看本章节完整报告</button>'}
 el('storyStage').innerHTML='<div class="story-meta"><span>LEDGER YEAR IN REVIEW</span><span>虚构样稿 · '+chapters[i]+'</span></div><div class="story-inner">'+body+'</div>';
 el('storyStage').scrollTop=0;el('story').scrollTop=0;if(i===2)requestAnimationFrame(()=>initStoryGlobe(storyYear));
}
el('storyClose').addEventListener('click',()=>el('story').close());
el('storyNext').addEventListener('click',()=>storyMove(1));
el('storyPrev').addEventListener('click',()=>storyMove(-1));
el('story').addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();storyMove(1)}if(e.key==='ArrowLeft'){e.preventDefault();storyMove(-1)}});
el('storyStage').addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;storyTouch=[e.clientX,e.clientY]});
el('storyStage').addEventListener('pointerup',e=>{if(!storyTouch)return;let dx=e.clientX-storyTouch[0],dy=e.clientY-storyTouch[1];storyTouch=null;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.6)storyMove(dx<0?1:-1)});
el('storyStage').addEventListener('pointercancel',()=>storyTouch=null);
function archiveVersions(y){let list=savedArchive[y];return Array.isArray(list)?list:[]}
function archiveSave(){let old=archiveVersions(year);let ver={version:old.length+1,recorded:'样稿归档 '+(old.length+1),data:metrics(0,year),year:year,generatedAt:new Date().toISOString(),source:'虚构数据集 v0.4',snapshot:JSON.parse(JSON.stringify(d())),letter:readLetter(year),footprint:makeFootprint(year),summary:keys.slice(1,6).map((_,j)=>({name:names[j+1],metrics:metrics(j+1,year),insight:d()[keys[j+1]].insight}))};savedArchive={...savedArchive,[year]:[...old,ver]};let persisted=safelyWrite('ledger-demo-annual-archives-v2',savedArchive);render();modal('模拟归档成功','<div class="detail-box"><small>'+year+' 年 · 版本 v'+ver.version+'</small><strong>年度快照已保留</strong><p>当前五份报告的数值和解读被保存为独立版本。'+(persisted?'保存在本机浏览器的示例空间。':'当前浏览器不允许持久存储，本次仅保留在页面会话。')+'</p></div><p>正式版应保存来源版本与生成时间，后续修订追加版本而非覆盖历史。</p>')}
function metricText(m){return m[2]==='元'?money(m[1]):fmt(m[1])+' '+m[2]}
function archiveView(){
 const years=[2026,2025];
 let rows=[{i:1,j:0,label:'复盘记录'},{i:2,j:0,label:'年末总资产'},{i:2,j:3,label:'净储蓄'},{i:3,j:0,label:'净工时'},{i:4,j:0,label:'学习投入'},{i:5,j:0,label:'归档周报'}];
 return '<section class="hero report-hero"><div class="hero-copy"><div class="eyebrow">Ledger Archive · 历年档案</div><h1>人生，不止一页。</h1><p>每年一本年报。统计口径保持一致，记录完整性与修订历史同步保留。</p><div class="date">2025—2026 · 两份虚构档案</div></div><div class="yearstamp">ARCH</div></section><div class="section-title"><h2>年度书架</h2><span>独立版本可回读</span></div><div class="grid">'+years.map(y=>{let v=archiveVersions(y);return '<article class="card book"><div class="book-cover"><div class="eyebrow">LEDGER ANNUAL ARCHIVE</div><strong>'+y+'</strong><p>五个维度 · 一份人生年报</p><span>'+ (v.length?'本机样稿 v'+v.length:'示例 · 尚未归档')+'</span></div><div class="book-info"><div><h3>'+y+' 年度回顾</h3><span>'+fmt(sum(d(y).life.reviews))+' 篇复盘 · '+money(fStats(d(y).finance).end)+' 年末资产</span></div><button data-open-year="'+y+'">阅读年报</button></div>'+(v.length?'<div class="archive-version-list">'+v.map(z=>'<button data-version-year="'+y+'" data-version="'+z.version+'">查看 v'+z.version+'</button>').join('')+'</div>':'')+'</article>'}).join('')+'</div><div class="section-title"><h2>跨年变化</h2><span>同口径展示，不合成总分</span></div><div class="card long-trend"><div class="legend"><span><i style="background:#9eaca1"></i>2025 年</span><span><i></i>2026 年</span></div>'+rows.map(r=>{let a=metrics(r.i,2025)[r.j],b=metrics(r.i,2026)[r.j],max=Math.max(a[1],b[1],1);return '<div class="trend-row"><b>'+r.label+'</b><div class="trend-data"><div><span class="mini-track"><i style="width:'+a[1]/max*100+'%;background:#a5b2a7"></i></span><strong>'+metricText(a)+'</strong></div><div><span class="mini-track"><i style="width:'+b[1]/max*100+'%"></i></span><strong>'+metricText(b)+'</strong></div></div></div>'}).join('')+'<p class="use-note">各行独立刻度，避免将不同单位的数据画在同一坐标轴。数据缺失时应显示未记录，而不是补零。</p></div><div class="section-title"><h2>归档与修订</h2><span>样稿体验</span></div><div class="card archive-flow"><div><span>1</span><b>提取原始记录</b><p>保存账本日期范围及数据版本</p></div><div><span>2</span><b>计算并回看</b><p>校验数字与 AI 叙事的来源</p></div><div><span>3</span><b>生成年度快照</b><p>归档后保留版本，修订只追加</p></div></div><div class="note"><div><b>将 '+year+' 年报告模拟归档</b><p>仅保存在当前浏览器的示例状态，不写入正式账本。</p></div><button data-save-archive>归档当前年度</button></div>';
}
function entryView(){
 const banner=mockPrompt.visited?'已访问 2026 年度回顾。五个账本均不再提示。':mockPrompt.seen.length?'已提示 '+mockPrompt.seen.length+' 个账本，尚未访问年度回顾。':'尚未访问年度回顾，也没有收到元旦提示。';
 let children=names.slice(1,6).map((n,j)=>{let i=j+1;return '<button class="entry-ledger" style="--color:'+colors[i]+'" data-demo-ledger="'+i+'"><span class="ledger-icon">'+icons[i]+'</span><span><b>'+n+'</b><small>'+subtitles[i]+'</small></span><span class="entry-open">打开</span></button>'}).join('');
 return '<section class="hero report-hero"><div class="hero-copy"><div class="eyebrow">Ledger 首页 · 入口演示</div><h1>只在一级，有一个年度入口。</h1><p>年度回顾并不是第六个数据账本，而是五份数据的统一阅读与归档层。二级账本本身保持原样。</p></div></section><div class="section-title"><h2>一级首页样稿</h2><span>可点击预览</span></div><div class="grid entry-grid"><div class="card entry-home"><div class="demo-entry-header"><div><div class="entry-logo">Ledger</div><p>我的账本</p></div><button class="demo-top-annual" data-demo-annual><img src="annual.svg" width="28" height="28" alt="">年度回顾</button></div>'+children+'</div><div class="card entry-explain"><h3>元旦引导模拟</h3><p>模拟日期：<b>2027-01-01</b>（上一年度为 2026）</p><div class="demo-state"><span class="state-indicator '+(mockPrompt.visited?'ok':'')+'"></span><b>'+banner+'</b></div><p class="use-note">点击左侧任意二级账本：元旦第一次打开时弹出引导；点击「稍后」保留原页，当前账本当日不重复提示。访问年度回顾后，其余账本也不会再提示。所有状态仅保存于样稿所在的浏览器空间。</p><div class="prompt-checks">'+names.slice(1,6).map((n,j)=>'<div><span>'+n+'</span><b>'+ (mockPrompt.visited?'已停止提示':mockPrompt.seen.includes(j+1)?'已提示':'尚未触发')+'</b></div>').join('')+'</div><button data-reset-prompt>重置元旦演示</button><div class="entry-rule"><b>正式版建议</b><p>使用上海时区判断日期，按年度同步「已访问」状态。同一浏览器同源标签即时共享；不保证跨浏览器或设备同步。非元旦不打扰。</p></div></div></div><div class="section-title"><h2>结构一览</h2><span>数据与阅读职责分离</span></div><div class="card architecture"><div class="arch-root">Ledger 一级主页</div><div class="arch-branch"><div><b>五个二级账本</b><span>各自原始数据、编辑、日常使用</span><div class="arch-labels">'+names.slice(1,6).map(n=>'<span>'+n+'</span>').join('')+'</div></div><div><b>年度回顾（统一入口）</b><span>汇总阅读 · 年度档案 · 跨年比较</span><div class="arch-labels"><span>五份独立章节</span><span>年度故事</span><span>年度快照</span></div></div></div><p class="use-note">只读取和汇总原始账本；不在二级账本重复开发年度报告。</p></div>';
}
function promptLedger(i){
 mockPrompt.on=true;mockPrompt.selected=i;
 if(mockPrompt.visited||mockPrompt.seen.includes(i)){
  modal(names[i]+' · 二级账本示意','<div class="detail-box"><small>模拟打开二级账本</small><strong>正常进入</strong><p>当前没有年度回顾弹窗。'+(mockPrompt.visited?'已经访问年度回顾。':'该账本今天已提示过。')+'</p></div><p>正式的二级账本不会有年报入口，也不会改变现有页面。</p>');return;
 }
 mockPrompt.seen.push(i);savePrompt();render();
 modal('新的一年，回看 2026','<div class="newyear-prompt"><span class="eyebrow">LEDGER · 元旦限定引导</span><div>2026</div><h3>把过去的一年留给未来的自己。</h3><p>你今年尚未访问年度回顾，五个 Ledger 的年度总结已在统一入口等待你。</p></div><div class="prompt-actions"><button id="promptLater">稍后</button><button class="primary" data-demo-annual>查看年度回顾</button></div><p class="use-note">虚构演示 · '+names[i]+' 本日首次打开</p>');
}
function visitDemoAnnual(){mockPrompt.on=true;mockPrompt.visited=true;savePrompt();year=2026;if(el('detail').open)el('detail').close();if(active===0)render(true);else go(0)}
function decorateReport(i){
 const hero=document.querySelector('.hero-copy');
 const toolbar=document.createElement('div');toolbar.className='hero-actions';toolbar.innerHTML='<button data-start-story>▶ '+(i===0?'开始年度故事':'阅读本章节故事')+'</button>'+(i===0?'<button data-go="6">历年档案</button><button data-go="7">入口演示</button>':'<button data-go="0">年度总览</button>');
 hero.append(toolbar);
 if(i===0){
  const node=document.createElement('div');node.className='overview-overview';node.innerHTML='<div class="section-title"><h2>年度总结怎么生成</h2><span>事实与解读分开</span></div><div class="card archive-flow"><div><span>1</span><b>程序计算</b><p>日期、数量、资产与工时以记录为准</p></div><div><span>2</span><b>AI 回顾</b><p>提取选择、变化、结果及待解决问题</p></div><div><span>3</span><b>永久存档</b><p>保留一年的快照，跨年对比，导出 Markdown</p></div></div>';
  el('content').append(node);
  return;
 }
 const byId=document.querySelector('.timeline'); const extra=document.createElement('div');extra.className='deep-section';
 if(i===1){
  extra.innerHTML='<div class="section-title"><h2>选择与结果</h2><span>决策复盘示例</span></div><div class="grid"><div class="card"><h3>尝试新的日常节奏</h3><div class="status-pair"><span>原始决策</span><b>持续学习与运动</b></div><p>后续观察：样稿中的计划经历多次调整，记录了执行中断，而非只展示成绩。</p><button data-event="3">查看复盘依据</button></div><div class="card"><h3>仍未验证的选择</h3><p>规划并不等于结果。将未完成或待验证的决策留在年度档案里，下一年继续追踪。</p><span class="pill">待后续验证</span></div></div>';
 }
 if(i===3){
  let a=d().time,months=a.hours,max=Math.max(...months);extra.innerHTML='<div class="section-title"><h2>全年强度日历</h2><span>月度工时热度 · 不伪造逐日记录</span></div><div class="card month-grid">'+months.map((v,j)=>'<div style="background:color-mix(in srgb,var(--accent) '+Math.round(15+v/max*50)+'%,white)"><small>'+(j+1)+'月</small><b>'+v+' h</b></div>').join('')+'</div>';
 }
 if(i===4){
  const a=d().learn;extra.innerHTML='<div class="section-title"><h2>学习闭环</h2><span>计划、完成、待跟进</span></div><div class="grid"><div class="card"><div class="card-head"><h3>课程完成度</h3><small>'+a.done+' / '+a.planned+'</small></div><div class="big-ratio">'+Math.round(a.done/a.planned*100)+'%</div><div class="track"><span style="width:'+a.done/a.planned*100+'%"></span></div><p class="use-note">完成状态不等于已经完全掌握，需结合练习与实验。</p></div><div class="card"><h3>可验证成果</h3><p>已归档 '+a.projects+' 项独立实验；未完成的 '+(a.planned-a.done)+' 项课程保留在后续计划，不作为已学内容。</p><button data-event="2">查看实践记录示意</button></div></div>';
 }
 if(i===5){
  const a=d().weekly;extra.innerHTML='<div class="section-title"><h2>从周报到认知</h2><span>阅读覆盖与判断</span></div><div class="grid"><div class="card"><h3>阅读覆盖</h3><div class="big-ratio">'+Math.round(a.read/sum(a.reports)*100)+'%</div><div class="track"><span style="width:'+a.read/sum(a.reports)*100+'%"></span></div><p class="use-note">只统计标记已阅读的归档周报。</p></div><div class="card"><h3>年初判断 ↔ 年末证据</h3><p>将技术主题的初始判断与已有周报、后续实验和阅读笔记对照，明确哪些观察获得支持，哪些仍未证实。</p><button data-event="3">查看主题演进示意</button></div></div>';
 }
 if(extra.innerHTML&&byId)byId.after(extra);
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-start-story'))startStory();
 else if(b.hasAttribute('data-story-detail')){el('story').close();year=storyYear;let n=Number(b.dataset.storyDetail);if(active===n)render(true);else go(n)}
 else if(b.hasAttribute('data-story-report')){el('story').close();year=storyYear;if(active===0)render(true);else go(0)}
 else if(b.hasAttribute('data-open-year')){year=Number(b.dataset.openYear);go(0)}
 else if(b.hasAttribute('data-save-archive'))archiveSave();
 else if(b.hasAttribute('data-version')){let y=Number(b.dataset.versionYear),v=archiveVersions(y).find(z=>z.version===Number(b.dataset.version));if(!v)return;modal(y+' 年归档 v'+v.version,'<p>本机浏览器示例快照 · 非真实账本数据</p><p class="use-note">'+(v.generatedAt?'模拟生成时间：'+new Date(v.generatedAt).toLocaleString('zh-CN')+' · '+v.source:'早期样稿版本')+'</p>'+v.summary.map(q=>'<div class="detail-box"><b>'+q.name+'</b>'+q.metrics.map(m=>'<div class="row-label"><span>'+m[0]+'</span><strong style="font-size:16px">'+metricText(m)+'</strong></div>').join('')+'<p>'+q.insight+'</p></div>').join('')+(v.footprint?'<div class="detail-box"><b>年度足迹快照</b><p>'+v.footprint.cityCount+' 个城市 · '+v.footprint.stops.length+' 个到访节点（示例）</p></div>':'')+(v.letter?'<div class="detail-box"><b>写给未来的自己</b><p style="white-space:pre-wrap">'+esc(v.letter.letter||'（尚未填写）')+'</p><b>下次验证的问题</b><p style="white-space:pre-wrap">'+esc(v.letter.question||'（尚未填写）')+'</p>'+(v.letter.previousQuestion?'<b>上一年的问题</b><p style="white-space:pre-wrap">'+esc(v.letter.previousQuestion)+'</p><b>今年的回答</b><p style="white-space:pre-wrap">'+esc(v.letter.answer||'（尚未回答）')+'</p>':'')+'</div>':''))}
 else if(b.hasAttribute('data-demo-ledger'))promptLedger(Number(b.dataset.demoLedger));
 else if(b.hasAttribute('data-demo-annual'))visitDemoAnnual();
 else if(b.id==='promptLater')el('detail').close();
 else if(b.hasAttribute('data-reset-prompt')){mockPrompt.visited=false;mockPrompt.seen=[];mockPrompt.on=false;savePrompt();render()}
});

