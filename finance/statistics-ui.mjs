import {filterValues,setFilterValues} from './mobile-pickers.mjs?v=4';
import {periodStatistics,scopeOverviewCurrencies} from './statistics.mjs';
import {formatAmountAxis} from './chart-metrics.mjs';
import {tagsOf} from './finance.mjs';
import {availableTags} from './tags.mjs';
import {swipePage} from './investment-carousel.mjs';
import {overviewFxDetailLabel,activeFxArchive} from './overview-fx.mjs';
import {compareLedgerRows} from './refunds.mjs';
const icons={'饮食':'食','个人护理':'剪','账户验证':'验','住房水电':'⌂','电子设备':'▣','餐饮':'餐','交通':'车','食品饮料':'食','娱乐学习':'娱','日用服饰':'衣','医疗健康':'＋','旅行':'旅','工资奖金':'薪','公积金':'金','待分类':'?'};
// The category palette is shared by rings, bars and icons; only the glyph ink
// adapts to its own swatch. Pick by WCAG relative luminance, not raw RGB.
function categoryIconInk(hex){
 const luminance=color=>color.slice(1).match(/../g).map(c=>parseInt(c,16)/255).reduce((sum,c,i)=>sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0);
 const bg=luminance(hex),dark='#191615',darkContrast=(bg+.05)/(luminance(dark)+.05),lightContrast=1.05/(bg+.05);
 if(darkContrast>=4.5&&darkContrast>=lightContrast)return dark;
 return lightContrast>=4.5?'#ffffff':'#000000';
}
const dailyColors={expense:'#e95f64',income:'#238052'};
const axisTextColors={expense:'#ae343d',income:'#238052'};
const axisNames={expense:'支出',income:'收入'};
const axisWidth=50, axisSteps=4;
const currencyNames={ALL:'汇总',CNY:'人民币',USD:'美元',JPY:'日元',GBP:'英镑',HKD:'港币',EUR:'欧元'};
const currencyColors={ALL:'#963e32',CNY:'#e95f64',USD:'#4289ed',JPY:'#e2932e',GBP:'#9b70d5',HKD:'#00a9a5',EUR:'#778da9'};
const currencyKeys=Object.keys(currencyNames);
// Use warm expense tones and cool income tones; in one-currency mode keep the
// established red/green axes and line colors, even when selected via Custom.
const customInks={
 expense:{ALL:'#963e32',CNY:'#e95f64',USD:'#c47b22',JPY:'#d4549b',GBP:'#9b59b6',HKD:'#b56540',EUR:'#875b3c'},
 income:{ALL:'#17663c',CNY:'#238052',USD:'#4289ed',JPY:'#00a9a5',GBP:'#5263b0',HKD:'#65a44b',EUR:'#416c82'}
};


function axisStep(raw){
 const unit=10**Math.floor(Math.log10(Math.max(.01,raw)));
 return unit*([1,2,2.5,5,10].find(n=>n*unit>=raw-1e-10)||10);
}
// Use a shared zero line, but independently scale the income and expense series.
export function dailyScales(rows,series){
 const bounds=series.map(k=>({key:k,above:Math.max(0,...rows.map(r=>r[k])),below:-Math.min(0,...rows.map(r=>r[k]))}));
 const pos=Math.max(0,...bounds.map(b=>b.above/(b.above+b.below||1)));
 const neg=Math.max(0,...bounds.map(b=>b.below/(b.above+b.below||1)));
 const below=neg?(pos?Math.min(axisSteps-1,Math.max(1,Math.round(axisSteps*neg/(neg+pos)))):axisSteps):0;
 const above=axisSteps-below;
 const scales=Object.fromEntries(bounds.map(b=>[b.key,axisStep(Math.max(above?b.above/above:0,below?b.below/below:0)||1)]));
 return {steps:axisSteps,below,scales};
}
// Calendar periods use the last archived value within the selected range.
// Dates with no newly published quote retain the last real sourceDate.
const fxCodes=['USD','JPY','GBP','HKD','EUR'];
const fxDateValid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function fxChartPoints(archive,{from,to,unit='month',series=fxCodes,metric='rate'}={}){
 if(!archive||!fxDateValid(from)||!fxDateValid(to)||from>to||!series.length||!['year','month','day'].includes(unit))return [];
 const begin=from>archive.start?from:archive.start,end=to<archive.asOf?to:archive.asOf;
 if(begin>end)return [];
 const keys=Object.keys(archive.rates).sort(),buckets=new Map();
 let i=0,prior=null,base=null;
 for(let time=Date.parse(begin);time<=Date.parse(end);time+=86400000){
  const date=new Date(time).toISOString().slice(0,10);
  while(i<keys.length&&keys[i]<=date){const k=keys[i++],r=archive.rates[k];if(r?.sourceDate<=date&&series.every(c=>Number.isFinite(r.values?.[c])&&r.values[c]>0))prior=r;}
  if(!prior)continue;
  const raw=Object.fromEntries(series.map(c=>[c,prior.values[c]]));base??=raw;
  const key=date.slice(0,unit==='year'?4:unit==='month'?7:10),fresh=prior.sourceDate===date;
  const old=buckets.get(key),values=Object.fromEntries(series.map(c=>[c,metric==='change'?(raw[c]/base[c]-1)*100:raw[c]]));
  buckets.set(key,{key,date,sourceDate:prior.sourceDate,raw,values,observed:!!old?.observed||fresh,carried:!fresh,baseDate:begin});
 }
 return [...buckets.values()];
}
// Price ranges need a local scale (JPY per 1 unit is only ~0.04 CNY).
// A shared change scale instead includes the zero baseline for comparisons.
export function fxChartScale(values,metric='rate'){
 const sample=values.filter(Number.isFinite);if(!sample.length)return {ticks:[],min:0,max:1,step:1};
 let lo=sample.reduce((m,v)=>Math.min(m,v),Infinity),hi=sample.reduce((m,v)=>Math.max(m,v),-Infinity);
 if(metric==='change'){lo=Math.min(0,lo);hi=Math.max(0,hi);}
 const spread=hi-lo,pad=spread*0.06||Math.max(Math.abs(hi)*.01,metric==='change'?.1:.000001);
 lo-=pad;hi+=pad;
 if(metric==='rate')lo=Math.max(0,lo);
 const rough=(hi-lo)/5,power=10**Math.floor(Math.log10(rough));
 const step=power*([1,2,2.5,5,10].find(v=>v*power>=rough)||10);
 const lower=Math.floor(lo/step+1e-10),upper=Math.ceil(hi/step-1e-10),ticks=Array.from({length:Math.max(2,upper-lower+1)},(_,i)=>Number(((lower+i)*step).toPrecision(12)));
 return {ticks,min:ticks[0],max:ticks.at(-1),step};
}
export function fxChartSegments(points){
 return points.slice(1).map((p,i)=>({from:i,to:i+1,dashed:!points[i].observed||!p.observed}));
}
export function createFxHistoryDialog(ctx){
 const $=id=>document.getElementById(id),e=ctx.escape;
 const options=fxCodes.map(c=>'<option value="'+c+'">'+currencyNames[c]+' '+c+'</option>').join('');
 document.body.insertAdjacentHTML('beforeend',`<dialog id="fxHistoryDialog" aria-labelledby="fxHistoryTitle"><div class="dialog-head"><h2 id="fxHistoryTitle">历史汇率</h2><button type="button" class="icon-button" id="closeFxHistory" aria-label="关闭历史汇率" autofocus>×</button></div><div class="fx-history-heading"><p class="muted small" id="fxHistoryStatus"></p><div id="fxHistoryMetric" role="group" aria-label="汇率显示方式"><button type="button" data-fx-metric="rate" aria-pressed="true">汇率</button><button type="button" data-fx-metric="change" aria-pressed="false">涨跌幅</button></div></div><details id="fxHistoryFilters" open><summary>图表筛选</summary><div class="stats-controls compact-chart-filters fx-history-filters"><label>开始日期<input id="fxHistoryFrom" type="date"></label><label>结束日期<input id="fxHistoryTo" type="date"></label><label>曲线<select id="fxHistoryMode">${options}<option value="multi">多线</option><option value="custom">自选</option></select></label><label>粒度<select id="fxHistoryUnit"><option value="year">年</option><option value="month" selected>月</option><option value="day">日</option></select></label><label>横坐标间距<select id="fxHistorySpacing"><option value="110">宽松</option><option value="55" selected>标准</option><option value="30">紧凑（斜排）</option><option value="12">密集（竖排）</option></select></label></div></details><div id="fxHistoryLegend" class="chart-legend"></div><div id="fxHistoryChoices" role="group" aria-label="自选汇率曲线" hidden></div><div id="fxHistoryPlot" class="profit-plot"><div id="fxHistoryAxis" class="profit-axis" aria-hidden="true"></div><div id="fxHistoryScroll" class="chart-scroll" tabindex="0" aria-label="历史汇率折线图，可左右滑动"><div id="fxHistoryChart"></div></div></div><div id="fxHistoryDetail" class="chart-detail" hidden></div><p class="muted small" id="fxHistoryNote">来自 Frankfurter / CFETS 日度归档；月、年取区间内最后一日有效值，虚线表示没有新发布的汇率，沿用此前实际发布日。</p></dialog>`);
 const dialog=$('fxHistoryDialog'),scroll=$('fxHistoryScroll'),choices=$('fxHistoryChoices');
 let lastArchive=null,points=[],series=['USD'],custom=['USD','JPY'],metric='rate',selected=null,lastDefaultEnd='',lastDefaultStart='',frame=0,lastWidth=0;
 choices.innerHTML=fxCodes.map(c=>`<button type="button" data-fx-currency="${c}" style="--series-color:${currencyColors[c]}">${currencyNames[c]} ${c}</button>`).join('');
 const pct=v=>(v>0?'+':'')+(Math.abs(v)<.005?0:v).toFixed(2)+'%';
 const rate=v=>Number(v).toFixed(6).replace(/(\.\d*?[1-9])0+$/,'$1').replace(/\.0+$/,'');
 function selectMetric(next){metric=next;for(const b of $('fxHistoryMetric').children)b.setAttribute('aria-pressed',String(b.dataset.fxMetric===metric));}
 function render({latest=false}={}){
  if(!dialog.open)return;
  const a=activeFxArchive(),mode=$('fxHistoryMode').value,unit=$('fxHistoryUnit').value,spacing=Number($('fxHistorySpacing').value);
  series=mode==='multi'?fxCodes:mode==='custom'?custom:[mode];
  choices.hidden=mode!=='custom';$('fxHistoryLegend').hidden=mode==='custom';
  for(const b of choices.children)b.setAttribute('aria-pressed',String(series.includes(b.dataset.fxCurrency)));
  $('fxHistoryLegend').innerHTML=series.map(c=>`<span style="color:${currencyColors[c]}">● ${currencyNames[c]} ${c}</span>`).join('');
  $('fxHistoryStatus').textContent=a?`归档范围：${a.start} 至 ${a.asOf} · Frankfurter / CFETS`:'暂无有效汇率归档；联网同步后可查看，本图不另行请求公开汇率。';
  if(a){
   const from=$('fxHistoryFrom'),to=$('fxHistoryTo'),limit=a.asOf<ctx.today()?a.asOf:ctx.today();
   if(!from.value||from.value===lastDefaultStart)from.value=a.start;
   if(!to.value||to.value===lastDefaultEnd||to.value>limit)to.value=limit;
   for(const input of [from,to]){input.min=a.start;input.max=limit;}
   lastDefaultStart=a.start;lastDefaultEnd=limit;
  }
  const from=$('fxHistoryFrom').value,to=$('fxHistoryTo').value;
  const rangeValid=!!a&&from>=a.start&&to<=lastDefaultEnd&&from<=to;
  points=rangeValid?fxChartPoints(a,{from,to,unit,series,metric}):[];
  const axis=$('fxHistoryAxis'),chart=$('fxHistoryChart'),plot=$('fxHistoryPlot'),detail=$('fxHistoryDetail');
  if(!points.length){plot.classList.remove('with-profit-axis');axis.replaceChildren();detail.hidden=true;chart.innerHTML='<p class="muted">'+(!series.length?'请选择至少一条汇率曲线。':!a?'没有汇率归档。':!rangeValid?'请选择归档范围内的有效起止日期。':'所选区间暂无可绘制汇率。')+'</p>';return;}
  const values=points.flatMap(p=>series.map(c=>p.values[c])),{ticks,min,max,step}=fxChartScale(values,metric);
  const oldScroll=scroll.scrollLeft,width=Math.max(scroll.clientWidth||300,80+(points.length-1)*spacing),height=spacing<25?325:spacing<50?290:255;
  const offset=(width-80-(points.length-1)*spacing)/2;
  const x=i=>points.length===1?width/2:40+offset+i*spacing,y=v=>200-(v-min)/(max-min)*170;
  const precision=Math.min(8,Math.max(0,Math.ceil(-Math.log10(step))+1));
  plot.classList.add('with-profit-axis');
  axis.innerHTML=`<span class="profit-axis-unit">${metric==='change'?'%':'元 / 1外币'}</span>${ticks.map(v=>`<span style="--axis-y:${y(v)}px"${v===0?' class="profit-axis-zero"':''}>${metric==='change'?pct(v):Number(v.toFixed(precision))}</span>`).join('')}`;
  const segments=fxChartSegments(points),lines=series.map(c=>{
   let run=[],out='';
   const flush=()=>{if(run.length>1)out+=`<polyline data-fx-series="${c}" points="${run.join(' ')}" fill="none" stroke="${currencyColors[c]}" stroke-width="2.5"/>`;run=[];};
   for(const seg of segments){const p=points[seg.from],n=points[seg.to],a=x(seg.from)+','+y(p.values[c]),b=x(seg.to)+','+y(n.values[c]);if(seg.dashed){flush();out+=`<line data-fx-dashed="${c}" x1="${x(seg.from)}" y1="${y(p.values[c])}" x2="${x(seg.to)}" y2="${y(n.values[c])}" stroke="${currencyColors[c]}" stroke-width="2" stroke-opacity=".7" stroke-dasharray="3 5" stroke-linecap="round"/>`;}else{if(!run.length)run.push(a);run.push(b);}}flush();return out;
  }).join('');
  chart.innerHTML=`<svg width="${width}" height="${height}" role="img" aria-label="历史汇率曲线，${metric==='change'?'相对于起始日的涨跌幅':'每一单位外币折合人民币'}">${ticks.map(v=>`<line x1="0" x2="${width}" y1="${y(v)}" y2="${y(v)}" stroke="${v===0?'#a68d86':'#e6ddda'}" stroke-width="${v===0?1.4:1}"/>`).join('')}${lines}${points.map((p,i)=>`<g tabindex="0" role="button" data-fx-point="${i}" aria-pressed="false" aria-label="${p.key} ${series.map(c=>c+' '+rate(p.raw[c])).join('，')}，汇率发布日期 ${p.sourceDate}"><rect x="${x(i)-spacing/2}" y="15" width="${spacing}" height="195" fill="transparent"/>${series.map(c=>`<circle cx="${x(i)}" cy="${y(p.values[c])}" r="${spacing<25?2.5:4}" fill="${p.carried?'none':currencyColors[c]}" stroke="${currencyColors[c]}" stroke-width="${p.carried?1.5:0}"/>`).join('')}<text x="${x(i)}" y="229" text-anchor="${spacing<50?'end':'middle'}" ${spacing<50?`transform="rotate(${spacing<25?-90:-50} ${x(i)} 229)"`:''} font-size="11" fill="#826e69">${p.key}</text></g>`).join('')}</svg>`;
  if(latest)scroll.scrollLeft=scroll.scrollWidth;else scroll.scrollLeft=oldScroll;
  $('fxHistoryNote').textContent='来自 Frankfurter / CFETS 日度归档。月、年取所选区间内当期最后一日有效值；虚线表示没有新报价的区间，空心点为沿用值。'+(metric==='change'?' 涨跌幅以所选起始日可用汇率为基准，便于比较不同币种，实际汇率仍可点击查看。':' 每 1 单位外币折合人民币。');
  if(selected!==null){const i=points.findIndex(p=>p.key===selected);if(i>=0)paintPoint(i);else clearPoint();}
 }
 function clearPoint(){selected=null;$('fxHistoryDetail').hidden=true;for(const b of $('fxHistoryChart').querySelectorAll('.fx-history-selected')){b.classList.remove('fx-history-selected');b.setAttribute('aria-pressed','false');}}
 function paintPoint(index){const p=points[index];if(!p)return;clearPoint();selected=p.key;const target=$('fxHistoryChart').querySelector(`[data-fx-point="${index}"]`);target?.classList.add('fx-history-selected');target?.setAttribute('aria-pressed','true');const detail=$('fxHistoryDetail');detail.hidden=false;detail.innerHTML=`<div class="profit-detail-title"><h3>${e(p.key===p.date?p.date:p.key+' · 截至 '+p.date)}</h3><button type="button" class="icon-button" data-clear-fx aria-label="关闭汇率点明细">×</button></div><p class="muted small">报价发布日期：${e(p.sourceDate)}${p.carried?' · 沿用此前有效汇率':''}</p>${series.map(c=>`<div class="fx-history-point-row"><span style="color:${currencyColors[c]}">● ${currencyNames[c]} ${c}</span><strong>1 ${c} ≈ ${rate(p.raw[c])} CNY${metric==='change'?' · '+pct(p.values[c]):''}</strong></div>`).join('')}`;}
 function update(){const a=activeFxArchive();if(dialog.open&&a!==lastArchive){lastArchive=a;render({latest:false});}}
 function open(){if(dialog.open)return;lastArchive=activeFxArchive();dialog.showModal();selected=null;render({latest:true});requestAnimationFrame(()=>{if(dialog.open)scroll.scrollLeft=scroll.scrollWidth;});}
 $('closeFxHistory').onclick=()=>dialog.close();
 $('fxHistoryDetail').onclick=ev=>{if(ev.target.closest('[data-clear-fx]'))clearPoint();};
 choices.onclick=ev=>{const b=ev.target.closest('[data-fx-currency]');if(!b)return;const c=b.dataset.fxCurrency;custom=custom.includes(c)?custom.filter(x=>x!==c):fxCodes.filter(x=>x===c||custom.includes(x));clearPoint();render();};
 $('fxHistoryMetric').onclick=ev=>{const b=ev.target.closest('[data-fx-metric]');if(b){selectMetric(b.dataset.fxMetric);render();}};
 // The chart metric is a dialog-wide user preference, independent of currency selection.
 $('fxHistoryMode').onchange=()=>{clearPoint();render({latest:true});};
 for(const id of ['fxHistoryFrom','fxHistoryTo','fxHistoryUnit','fxHistorySpacing'])$(id).onchange=()=>{clearPoint();render({latest:true});};
 $('fxHistoryChart').onclick=ev=>{const b=ev.target.closest('[data-fx-point]');if(b)paintPoint(Number(b.dataset.fxPoint));};
 $('fxHistoryChart').onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){const b=ev.target.closest('[data-fx-point]');if(b){ev.preventDefault();paintPoint(Number(b.dataset.fxPoint));}}};
 new ResizeObserver(()=>{const w=scroll.clientWidth;if(!dialog.open||!w||w===lastWidth)return;lastWidth=w;cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>render());}).observe(scroll);
 dialog.addEventListener('close',()=>{selected=null;lastWidth=0;});
 return {open,update};
}

// Preserve the chosen currency, not just its ordinal, when filters or sync
// change the list of cards. If it disappears, retain the nearest position.
export function currencyCardIndex(codes,selected,index){
 const match=codes.indexOf(selected);
 return match>=0?match:Math.max(0,Math.min(codes.length-1,index));
}

// Use the Ledger mobile viewport breakpoint itself. A narrow central panel
// inside a wide desktop viewport must not enable the touch carousel.
export const CURRENCY_CAROUSEL_MEDIA='(max-width:760px)';
export const currencyCarouselEnabled=(narrow,count)=>Boolean(narrow)&&count>1;

function packCurrencyCards(cards,list,narrow){
 const style=getComputedStyle(cards),gap=parseFloat(style.columnGap),min=parseFloat(style.getPropertyValue('--currency-card-min'));
 const columns=narrow?0:Math.min(list.length,Math.floor((cards.clientWidth+gap)/(min+gap)));
 cards.classList.toggle('currency-masonry',columns>=2);
 if(!(columns>=2))return;
 cards.style.setProperty('--currency-columns',columns);
 const heights=list.map(card=>card.getBoundingClientRect().height),bottoms=Array(columns).fill(0);
 list.forEach((card,i)=>{
  const column=bottoms.indexOf(Math.min(...bottoms));
  card.style.setProperty('--currency-column',column+1);
  card.style.setProperty('--currency-top',bottoms[column]+'px');
  bottoms[column]+=heights[i]+gap;
 });
}

// Keep layout toggles on the chart header and allow swipes across the card.
function createCurrencyCarousel(root){
 const key='financeledger-overview-currency-layout',narrow=matchMedia(CURRENCY_CAROUSEL_MEDIA);
 let preferred=false;
 try{preferred=localStorage.getItem(key)==='carousel';}catch{}
 let selected='',page=0,enabled=false,active=false,taps=null,gesture=null,suppressedUntil=0;
 const container=()=>root.querySelector('[data-currency-cards]');
 const slides=()=>[...(container()?.children||[])];
 const targetCard=target=>target.closest?.('[data-currency-gesture]')?.closest('[data-currency-card]');
 const interactive=target=>target.closest?.('button,a,input,select,textarea,[contenteditable]');
 function measure(){
  const cards=container(),card=slides()[page];
  if(!active||!cards||!card)return;
  const height=Math.ceil(card.getBoundingClientRect().height);
  if(height>0&&cards.style.height!==height+'px')cards.style.height=height+'px';
 }
 function paint(){
  const cards=container(),dots=root.querySelector('[data-currency-dots]');
  if(!cards||!dots)return;
  const list=slides();
  page=currencyCardIndex(list.map(card=>card.dataset.currencyCard),selected,page);
  selected=list[page]?.dataset.currencyCard||selected;
  cards.classList.toggle('currency-carousel-capable',enabled);
  cards.classList.toggle('currency-carousel',active);
  cards.style.setProperty('--currency-page',String(page));
  if(!active)cards.style.removeProperty('height');
  list.forEach((card,i)=>{
   card.inert=active&&i!==page;
   if(active&&i!==page)card.setAttribute('aria-hidden','true');else card.removeAttribute('aria-hidden');
   const zone=card.querySelector('[data-currency-gesture]');
   if(zone){zone.tabIndex=enabled?0:-1;zone.setAttribute('aria-label',`${card.dataset.currencyCard} 分类图表${enabled?'，快速连点三次或按回车切换排列，横向模式左右滑动或按方向键切换币种':''}`);}
  });
  dots.hidden=!active||list.length<2;
  const label=list.length?`${selected}（${page+1}/${list.length}）`:'';
  if(dots.getAttribute('aria-label')!==label){
   dots.setAttribute('aria-label',label);
   dots.replaceChildren(...list.map((_,i)=>{
    const dot=document.createElement('span');dot.className=i===page?'active':'';return dot;
   }));
  }
  packCurrencyCards(cards,list,narrow.matches);
  measure();
 }
 function stopDrag(){
  gesture=null;
  const cards=container();cards?.classList.remove('currency-dragging');cards?.style.setProperty('--currency-drag','0px');
 }
 function refresh(){
  const cards=container(),count=slides().length;
  if(!cards){stopDrag();enabled=active=false;return;}
  enabled=currencyCarouselEnabled(narrow.matches,count);
  const next=enabled&&preferred;
  if(next!==active){stopDrag();taps=null;active=next;}
  paint();
 }
 const observer=new ResizeObserver(refresh);
 narrow.addEventListener('change',refresh);
 function updated(){
  stopDrag();taps=null;observer.disconnect();observer.observe(root);
  for(const card of slides())observer.observe(card);
  refresh();
 }
 function select(index,focus=false){
  const list=slides(),old=page;
  const target=list[Math.max(0,Math.min(list.length-1,index))];
  if(!target)return;
  selected=target.dataset.currencyCard;page=list.indexOf(target);
  paint();
  // Inert is removed by paint; keyboard navigation must focus the new card.
  if(focus&&page!==old)target.querySelector('[data-currency-gesture]')?.focus({preventScroll:true});
 }
 function toggle(card){
  if(!enabled)return;
  const top=card.getBoundingClientRect().top;
  preferred=!preferred;selected=card.dataset.currencyCard;page=slides().indexOf(card);
  stopDrag();
  try{localStorage.setItem(key,preferred?'carousel':'grid');}catch{}
  refresh();
  const shift=card.getBoundingClientRect().top-top;
  if(shift)window.scrollBy({top:shift,behavior:'instant'});
 }
 root.addEventListener('click',ev=>{
  if(enabled&&ev.detail!==0&&performance.now()<suppressedUntil&&ev.target.closest?.('[data-currency-cards]')){
   ev.preventDefault();ev.stopImmediatePropagation();taps=null;return;
  }
  const card=targetCard(ev.target);
  if(!card||interactive(ev.target)||ev.detail===0){taps=null;return;}
  if(!enabled)return;
  const time=performance.now(),x=ev.clientX,y=ev.clientY;
  taps=taps&&taps.card===card&&time-taps.time<=380&&Math.hypot(x-taps.x,y-taps.y)<=28?{card,time,x,y,count:taps.count+1}:{card,time,x,y,count:1};
  if(taps.count===3){taps=null;toggle(card);}
 });
 // A pointer may focus a chart region, but must not display a browser focus
 // ring. Tab navigation from anywhere restores the keyboard-only ring.
 document.addEventListener('keydown',ev=>{if(ev.key==='Tab'||targetCard(ev.target))root.classList.remove('currency-pointer-input');},true);
 root.addEventListener('mousedown',ev=>{if(enabled&&ev.button===0&&targetCard(ev.target)&&!interactive(ev.target))ev.preventDefault();});
 root.addEventListener('keydown',ev=>{
  if(!enabled||interactive(ev.target)||!ev.target.matches?.('[data-currency-gesture]'))return;
  const card=targetCard(ev.target);
  if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();toggle(card);}
  else if(active&&(ev.key==='ArrowLeft'||ev.key==='ArrowRight')){ev.preventDefault();select(page+(ev.key==='ArrowRight'?1:-1),true);}
 });
 root.addEventListener('pointerdown',ev=>{
  if(!enabled||!ev.isPrimary||ev.button!==0||!ev.target.closest?.('[data-currency-card]'))return;
  if(targetCard(ev.target)&&!interactive(ev.target))root.classList.add('currency-pointer-input');
  if(!active)return;
  stopDrag();suppressedUntil=0;
  const cards=container();
  gesture={id:ev.pointerId,x:ev.clientX,y:ev.clientY,width:cards.clientWidth,axis:null,peak:0};
 });
 root.addEventListener('pointermove',ev=>{
  if(!gesture||gesture.id!==ev.pointerId)return;
  const dx=ev.clientX-gesture.x,dy=ev.clientY-gesture.y,cards=container();
  if(!gesture.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8){
   gesture.axis=Math.abs(dx)>Math.abs(dy)?'x':'y';taps=null;
   if(gesture.axis==='x'){cards.classList.add('currency-dragging');try{cards.setPointerCapture(ev.pointerId);}catch{}}
  }
  if(gesture.axis!=='x')return;
  if(!gesture.peak||(Math.sign(dx)===Math.sign(gesture.peak)&&Math.abs(dx)>Math.abs(gesture.peak)))gesture.peak=dx;
  if(ev.cancelable)ev.preventDefault();
  const width=gesture.width,edge=(page===0&&dx>0)||(page===slides().length-1&&dx<0);
  cards.style.setProperty('--currency-drag',Math.max(-width,Math.min(width,edge?0:dx))+'px');
 });
 function finish(ev,cancel=false){
  if(!gesture||gesture.id!==ev.pointerId)return;
  let next=page;
  if(gesture.axis==='x'){
   if(!cancel){const dx=ev.clientX-gesture.x,peak=!gesture.peak||(Math.sign(dx)===Math.sign(gesture.peak)&&Math.abs(dx)>Math.abs(gesture.peak))?dx:gesture.peak;next=swipePage(page,dx,gesture.width,slides().length,peak);}
   suppressedUntil=performance.now()+350;taps=null;
  }
  stopDrag();select(next);
 }
 root.addEventListener('pointerup',ev=>finish(ev));
 root.addEventListener('pointercancel',ev=>finish(ev,true));
 root.addEventListener('lostpointercapture',ev=>{if(ev.target===container())finish(ev,true);});
 return {updated};
}

const flowName=side=>side==='income'?'收入':'支出';
const categoryNetLabel=side=>side==='income'?'收入净流出':'退款净流入';

// Both statistical sides use the same projected records used by the totals.
// This includes uncategorized receipts and the excess of a linked receipt,
// but never counts the portion already assigned to an original expense.
export function categoryDetailAttributes(group,result,e){
 if(!group.entries?.length||!['income','expense'].includes(result.side))return '';
 const side=result.side;
 return `type="button" data-${side}-group="${e(group.tag)}" data-${side}-currency="${e(result.scope||result.currency)}" aria-haspopup="dialog" aria-label="${e(group.tag)}，查看 ${group.count} 笔${flowName(side)}流水"`;
}
export function categoryDetailData(results,scope,tag,side){
 const result=results.get(scope);
 if(!result||result.side!==side)return null;
 const group=result.groups.find(g=>g.tag===tag);
 if(!group?.entries?.length)return null;
 const entries=[...group.entries].sort((a,b)=>b.record.date.localeCompare(a.record.date)||(b.record.orderAt||b.record.updatedAt||'').localeCompare(a.record.orderAt||a.record.updatedAt||''));
 return {result,group,entries};
}
export function categoryDetailRows(category,{escape:e,money},limit=60){
 const {result,entries}=category,currency=result.currency;
 return entries.slice(0,limit).map(({record:r,amount})=>{
  const notes=[
   r._overviewOriginal?money(Math.abs(r._overviewOriginal.amount),r._overviewOriginal.currency)+' · '+overviewFxDetailLabel(r._overviewOriginal):'',
   r._refundTargetCurrency?(r._refundReceiptCurrency?'实际回款 '+money(Math.abs(r._refundReceiptAmount),r._refundReceiptCurrency):'折合原支出 '+money(Math.abs(r._refundTargetAmount),r._refundTargetCurrency)):'',
   result.side==='income'&&r._refundExcess?'关联回款超出剩余待冲减金额的部分，计入实际到账日收入':'',
   r._refundActualDate?'冲减原支出':amount<0?(result.side==='income'?'冲抵收入':'冲抵'):''
  ].filter(Boolean);
  return `<div class="expense-detail-row"><span class="expense-detail-date"><time datetime="${e(r.date)}">${e(r.date)}</time>${r._refundActualDate?'<small>到账 '+e(r._refundActualDate)+'</small>':''}</span><span class="expense-detail-item"><strong>${e(r.category||r.description||'未填写事项')}</strong>${r.description&&r.description!==r.category?`<small>${e(r.description)}</small>`:''}${r.account&&r.account!=='-'?`<small class="muted">账户：${e(r.account)}</small>`:''}</span><span class="expense-detail-amount"><strong>${e(money(amount,currency))}</strong></span>${notes.length?`<span class="expense-detail-notes muted">${notes.map(note=>`<small>${e(note)}</small>`).join('')}</span>`:''}</div>`;
 }).join('');
}

// The detail uses exactly the projected, tagged and rounded rows for each chart
// series. When ALL overlaps currency-specific curves, display the ALL records
// once, not as multiple copies of the same ledger movement.
export function dailyDetailGroups(series,date,chartCurrency,end){
 const groups=[];
 for(const side of ['expense','income']){
  const eligible=series.filter(s=>s.side===side);
  const all=eligible.find(s=>s.c==='ALL');
  for(const s of all?[all]:eligible){
   const entries=s.days.filter(d=>d.date<=end&&d.date.startsWith(date)).flatMap(d=>(d.entries||[]).filter(entry=>entry.side===side)).sort((a,b)=>compareLedgerRows(a.record,b.record));
   const total=entries.reduce((sum,e)=>sum+Math.round(e.amount*100),0)/100;
   groups.push({name:flowName(side)+(s.c==='ALL'?'':' · '+currencyNames[s.c]),result:{currency:chartCurrency,side},entries,total,overlap:!!all&&eligible.length>1});
  }
 }
 return groups;
}
export function dailyDetailMarkup(date,summary,groups,ctx,limit=60){
 const {escape:e,money}=ctx;
 const note=groups.some(g=>g.overlap)?'<p class="muted small daily-detail-note">汇总已包含所选币种，以下流水去重列示。</p>':'';
 const body=groups.map(g=>'<section class="daily-detail-group"><h4>'+e(g.name)+'流水 <small>'+g.entries.length+' 笔 · '+e(money(g.total,g.result.currency))+'</small></h4>'+ (g.entries.length?categoryDetailRows(g,ctx,limit):'<p class="muted small">此期间没有匹配流水。</p>')+(g.entries.length>limit?'<p class="muted small">尚有 '+(g.entries.length-limit)+' 笔未显示</p>':'')+'</section>').join('');
 const left=groups.reduce((n,g)=>n+Math.max(0,g.entries.length-limit),0);
 return '<div class="daily-detail-summary">'+e(date+' · '+summary)+'</div>'+note+body+(left?'<button type="button" class="secondary daily-detail-more" data-daily-more>显示更多流水（剩余 '+left+' 笔）</button>':'');
}

export function createStatisticsUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money,table}=ctx;
 let categoryResults=new Map,activeCategory=null,entryLimit=60;
 let data=null,dailyMode='expense',selection=null,lastRecords,lastMeta,lastFx,lastKey='',choicesRecords,choicesMeta;
 let chartScope=null,chartSeries=[],chartCurrency='CNY',customCurrencies=['ALL'];
 const historyDialog=createFxHistoryDialog(ctx);
 const currencyCarousel=createCurrencyCarousel($('tagStats'));
 $('tagStats').addEventListener('click',ev=>{if(ev.target.closest('[data-open-fx-history]'))historyDialog.open();});
 const choices=$('dailyChoices');
 choices.innerHTML=currencyKeys.map(c=>'<button type="button" data-currency="'+c+'" style="--series-color:'+currencyColors[c]+'">'+currencyNames[c]+'</button>').join('');
 choices.onclick=ev=>{const c=ev.target.closest('[data-currency]')?.dataset.currency;if(!c)return;customCurrencies=customCurrencies.includes(c)?customCurrencies.filter(k=>k!==c):currencyKeys.filter(k=>k===c||customCurrencies.includes(k));renderDaily();};
 let breakdownOpen=false;
 $('dailyFilters').open=true;
 document.body.insertAdjacentHTML('beforeend',`<dialog id="expenseDetailDialog" aria-labelledby="expenseDetailTitle"><div class="dialog-head"><h2 id="expenseDetailTitle"></h2><button type="button" class="secondary" id="closeExpenseDetail" aria-label="关闭支出明细" autofocus>×</button></div><p class="muted small" id="expenseDetailScope"></p><p id="expenseDetailTotal"></p><div id="expenseDetailRows" class="expense-detail-scroll" tabindex="0" aria-label="支出流水"></div><button type="button" class="secondary" id="expenseDetailMore" hidden>显示更多流水</button></dialog>`);
 const expenseDialog=$('expenseDetailDialog');
 $('dailyScroll').insertAdjacentHTML('afterend','<div id="dailyAxisRight" class="daily-axis daily-axis-right" aria-hidden="true" hidden></div>');
 function paintExpenseDetails(){
  const {entries}=activeCategory;
  $('expenseDetailRows').innerHTML=categoryDetailRows(activeCategory,ctx,entryLimit);
  const more=$('expenseDetailMore'),left=entries.length-entryLimit;
  more.hidden=left<=0;
  if(left>0)more.textContent=`显示更多流水（剩余 ${left} 笔）`;
  else if(document.activeElement===more)$('expenseDetailRows').focus();
 }
 $('tagStats').addEventListener('click',evt=>{
  const row=evt.target.closest('button[data-expense-group],button[data-income-group]');
  if(!row||expenseDialog.open)return;
  const side=row.hasAttribute('data-income-group')?'income':'expense';
  const category=categoryDetailData(categoryResults,row.dataset[side+'Currency'],row.dataset[side+'Group'],side);
  if(!category)return;
  activeCategory=category;entryLimit=60;
  const {result,group}=category,name=flowName(side);
  $('expenseDetailTitle').textContent=group.tag+' · '+name+'流水';
  $('expenseDetailScope').textContent=`${result.from} 至 ${result.to} · ${result.currency} · ${group.count} 笔`;
  $('expenseDetailTotal').textContent='净'+name+' '+money(group.amount,result.currency);
  $('closeExpenseDetail').setAttribute('aria-label','关闭'+name+'明细');
  $('expenseDetailRows').setAttribute('aria-label',name+'流水');
  paintExpenseDetails();expenseDialog.showModal();$('expenseDetailRows').scrollTop=0;
 });
 $('closeExpenseDetail').onclick=()=>expenseDialog.close();
 $('expenseDetailMore').onclick=()=>{entryLimit+=60;paintExpenseDetails();};
 expenseDialog.addEventListener('close',()=>{activeCategory=null;$('expenseDetailRows').replaceChildren();});
 function donut(result,currency){
  if(result.positive<=0)return '<p class="empty">此区间没有正净额分类可绘图。'+categoryNetLabel(result.side)+'仍显示在下方。</p>';
  const parts=result.groups.filter(g=>g.amount>0),width=460,radius=72,outer=86,gap=48;
  const height=Math.max(280,36+Math.min(6,parts.length)*gap),cx=width/2,cy=height/2,circ=2*Math.PI*radius;
  let offset=0,angle=-Math.PI/2;const labels=[];
  const rings=parts.map(g=>{
   const length=g.share*circ,mid=angle+g.share*Math.PI;angle+=g.share*2*Math.PI;
   if(g.share>=.04&&labels.length<6){
    const x=cx+Math.cos(mid)*(outer+2),y=cy+Math.sin(mid)*(outer+2);
    labels.push({g,x,y,side:x<cx?-1:1});
   }
   const visible=Math.max(.2,length-(parts.length===1?0:2));
   const item=`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${g.color}" stroke-width="28" stroke-dasharray="${visible} ${circ-visible}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})"><title>${e(g.tag)} · ${e(money(g.amount,currency))} · ${(g.share*100).toFixed(2)}%</title></circle>`;
   offset+=length;return item;
  }).join('');
  const callouts=[-1,1].flatMap(side=>{
   const rows=labels.filter(l=>l.side===side).sort((a,b)=>a.y-b.y);
   let next=42;
   return rows.map(({g,x,y},i)=>{
    const rowY=Math.max(next,Math.min(y,height-12-gap*(rows.length-1-i)));next=rowY+gap;
    const end=side>0?width-9:9,anchor=side>0?'end':'start',edge=cx+side*(outer+6),elbow=cx+side*(outer+14);
    const heading=g.tag+' '+(g.share*100).toFixed(2)+'%',amount=money(g.amount,currency);
    const fit=(str,size)=>[...str].reduce((w,c)=>w+(/[\u4e00-\u9fff]/.test(c)?size:size*.6),0)>126?' textLength="126" lengthAdjust="spacingAndGlyphs"':'';
    return `<polyline points="${x},${y} ${edge},${y} ${elbow},${rowY} ${end},${rowY}" stroke="${g.color}" stroke-width="1.5" fill="none"/><text x="${end}" y="${rowY-23}" text-anchor="${anchor}" class="donut-label-title"${fit(heading,14)}>${e(heading)}</text><text x="${end}" y="${rowY-6}" text-anchor="${anchor}" class="donut-label-amount"${fit(amount,13)}>${e(amount)}</text>`;
   });
  });
  const total=money(result.positive,currency),font=Math.min(20,106/(total.length*.58));
  return `<svg viewBox="0 0 ${width} ${height}" class="tag-donut" role="img" aria-label="${e(currency)} 分类分布，4%以下小项隐藏外部标注">${rings}<text x="${cx}" y="${cy-9}" text-anchor="middle" class="donut-caption">${result.negative?'正净额合计':'区间合计'}</text><text x="${cx}" y="${cy+16}" text-anchor="middle" class="donut-total" style="font-size:${font}px">${e(total)}</text>${callouts.join('')}</svg>`;

 }
 function render(allRecords,meta,allFx){
  historyDialog.update();
  if(!$('statsFrom').value)$('statsFrom').value=ctx.today().slice(0,7)+'-01';if(!$('statsTo').value)$('statsTo').value=ctx.today();
  if(allRecords!==choicesRecords||meta!==choicesMeta){choicesRecords=allRecords;choicesMeta=meta;const tags=availableTags(allRecords,meta,tagsOf).map(t=>t.name).sort(),chosen=filterValues($('statsTag'));$('statsTag').innerHTML='<option value="">全部标签</option>'+tags.map(t=>`<option>${e(t)}</option>`).join('');setFilterValues($('statsTag'),chosen);}
  const from=$('statsFrom').value,to=$('statsTo').value,selected=filterValues($('statsCurrency')),tag=filterValues($('statsTag')),side=$('statsSide').value,key=JSON.stringify([from,to,selected,side,tag]);
  if(!from||!to||from>to){$('tagStats').innerHTML='<p class="notice">请选择有效的起止日期。</p>';currencyCarousel.updated();$('dailyChart').innerHTML='';$('dailyAxis').innerHTML='';$('dailyAxisRight').innerHTML='';$('dailyAxisRight').hidden=true;$('dailyScroll').parentElement.classList.remove('dual-axis');$('dailyDetail').hidden=true;$('tagMonths').innerHTML='';data=null;chartScope=null;return;}
  if(data&&allRecords===lastRecords&&meta===lastMeta&&allFx===lastFx&&key===lastKey)return;lastRecords=allRecords;lastMeta=meta;lastFx=allFx;lastKey=key;
  const {records,fx}=scopeOverviewCurrencies(allRecords,allFx,selected.length>1?selected:[]);
  const currencies=!selected.length?[...new Set(records.filter(r=>!r.deleted&&r.date>=from&&r.date<=to&&['支出','收入','其它','其他','历史净额'].includes(r.kind)).map(r=>r.currency))].sort():[...selected].sort();
  if(!currencies.length)currencies.push('CNY');
  const results=currencies.map(c=>({...periodStatistics(records,{from,to,currency:c,side,tag,meta,includeEntries:true}),currency:c,side}));
  const isAll=selected.length!==1, combined=isAll&&fx?{...periodStatistics(fx.records,{from,to,currency:'CNY',side,tag,meta,includeEntries:true}),currency:'CNY',scope:'ALL',side}:null;
  categoryResults=new Map(results.map(r=>[r.currency,r]));if(combined)categoryResults.set('ALL',combined);
  const missing=isAll&&fx?fx.missing.filter(r=>(r.date>=from&&r.date<=to||r.date>=combined.previous.from&&r.date<=combined.previous.to)&&(!tag.length||tag.some(t=>tagsOf(r,meta).includes(t)))):[];
  if($('statsCurrencyBreakdown'))breakdownOpen=$('statsCurrencyBreakdown').open;

  const section=(data,card=false)=>{const currency=data.currency;
  const amount=`<div class="tag-stat-total"><strong>${e(money(data.total,currency))}</strong><span>${data.count} 笔 · ${data.pending} 笔待分类</span></div>${data.legacyCount?`<p class="muted small">历史净流出（负数为净流入）：${e(money(data.legacyNet,currency))} · ${data.legacyCount} 笔旧账，未拆入收入或支出。</p>`:''}`;
  const chart=`<div class="currency-donut-region">${donut(data,currency)}<p class="muted small">${data.negative?'环图及分类百分比按正净额合计计算；'+categoryNetLabel(data.side)+' '+e(money(data.negative,currency))+' 单列，不绘成负扇区。':'小于4%的分类不标在图外，全部分类均列于下方。'}</p></div>`;
  const categories=`<div class="category-list">${data.groups.filter(g=>g.count||g.amount).map(g=>{const increase=g.change>=0,good=side==='income'?increase:!increase,attributes=categoryDetailAttributes(g,data,e),element=attributes?'button':'div';return `<${element} class="category-stat" ${attributes}><span class="category-icon" style="background:${g.color};color:${categoryIconInk(g.color)}">${e(icons[g.tag]||g.tag.slice(0,1))}</span><span class="category-content"><span class="category-stat-head"><span><strong>${e(g.tag)}</strong> <small>${g.amount<0?categoryNetLabel(data.side):(g.share*100).toFixed(2)+'%'}</small></span><strong class="category-amount">${e(money(g.amount,currency))}</strong></span><span class="category-change ${good?'cash-in':'cash-out'}">${!data.previousComplete?'同期尚未完整分类，暂不比较':`较${data.previous.label} ${increase?'↑ +':'↓ '}${e(money(g.change,currency))}${g.changeRate===null?(g.amount?' · 新增':''):' · '+(g.changeRate>=0?'+':'')+(g.changeRate*100).toFixed(1)+'%'}`}</span><span class="category-track"><span style="background:${g.color};width:${Math.max(0,g.share*100)}%"></span></span></span></${element}>`;}).join('')||'<p class="muted">此区间没有匹配的收支。</p>'}</div>`;
  const caption=`<p class="muted small">对比：${data.previous.from} 至 ${data.previous.to}（${data.previous.label}）。每笔按首个标签统计一次；2025-06前 ${data.early} 笔不参与标签统计。</p>`;
  if(card)return `<div data-currency-gesture role="group"><h3>${e(currency)}</h3>${amount}${chart}</div>${categories}${caption}`;
  return amount+`<div class="tag-distribution">${chart}${categories}</div>`+caption;
  };
  const parts=results.map(d=>isAll?`<section class="overview-currency-card investment-card" data-currency-card="${e(d.currency)}">${section(d,true)}</section>`:`<section class="currency-stat-section"><h3>${e(d.currency)}</h3>${section(d)}</section>`).join('');
  $('tagStats').innerHTML=isAll?`<section class="currency-stat-section overview-combined"><div class="list-heading fx-history-entry"><h3>汇总 · 折合人民币<button type="button" class="lab-help-trigger" data-lab-help="labHelpOverviewFx" data-lab-help-title="汇总 · 折合人民币" aria-label="人民币汇总汇率说明" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></h3><button type="button" class="secondary" data-open-fx-history aria-haspopup="dialog" aria-controls="fxHistoryDialog">历史汇率</button></div><div id="labHelpOverviewFx" class="lab-help-source" hidden><p class="muted small" id="overviewFxArchiveStatus"></p><p>仅将外币流水折合人民币作收支统计，不修改原来的币种、金额、日期或账户余额。</p><p>关联实际购汇的部分按各笔购汇成本折算；未关联或额度不足的部分按手工、同日实际购汇、当日归档汇率依次处理。</p><p><strong>1. 已关联实际购汇：</strong>在外币支出中勾选一笔或多笔购汇流水。先用最新一笔购汇尚未分配的额度，不足再使用更早的购汇；每部分按其购入汇率分别折算后相加。例：100 美元消费关联两笔购汇，新购汇剩 3.64 美元、旧购汇剩 96.36 美元，就分别按这两个汇率折算。</p><p>多笔支出可共享同一购汇，但合计分配不会超过购汇金额。较早的支出先分配，同日先录入者优先。绿色表示已有支出关联，仍可勾选。尚未分配额度仅扣除已关联支出，并非实际账户余额；未关联支出不会自动占用额度。</p><p><strong>2. 未关联或额度不足的部分：</strong>优先使用流水保存的实际汇率，或关联项目唯一有效的手工汇率；否则当天有实际购汇取同日实际汇率（多组取平均）；没有则使用 GitHub Actions 每日归档的 CFETS 人民币中间价。非交易日或当天尚未更新时，取此前最后一个有效汇率，绝不取未来汇率。今天缺少归档时，首次联网打开触发独立汇率任务，不额外查询基金；凌晨未发布的报价会在工作日 10:00 后或晚间复核。</p><p>例如今天消费 100 美元，没有关联或购汇，暂按 7.00 折算为 ¥700；同步到当日中间价 7.05 后，统计变为 ¥705。离线可使用上次同步到本机的归档；归档不可用时标明公开备选，无有效汇率不显示不完整汇总。</p><p>关联回款按实际到账日折算，再归入原支出日期，实际到账金额不变。</p></div>${missing.length?'<p class="notice">所选或对比区间有 '+missing.length+' 笔缺少历史汇率，暂不显示不完整汇总。</p>':section(combined)}</section><details id="statsCurrencyBreakdown" class="finance-disclosure" ${breakdownOpen?'open':''}><summary>各币种明细</summary><div data-currency-cards class="overview-currency-cards">${parts}</div><div data-currency-dots class="investment-card-dots" role="img" hidden></div></details>`:parts;
  currencyCarousel.updated();
  data=isAll?(missing.length?null:combined):results[0];chartScope={from,to,records,meta,fx,tag};if(!expandedDaily())selection=null;
  $('tagMonths').innerHTML=data?table(['月份 · '+data.currency,'收入（含其它）','日常支出'],data.months.map(m=>[m.month,money(m.income,data.currency),money(m.expense,data.currency)]),true):'';
  renderDaily();
 }
 function dailyRows(unit,scope,series){
  const map=new Map(),end=scope.to<ctx.today()?scope.to:ctx.today(),from=scope.from<'2025-06-01'?'2025-06-01':scope.from;
  if(from>end)return [];
  const len={year:4,month:7,day:10}[unit],cursor=new Date(from+'T00:00:00Z');
  while(cursor.toISOString().slice(0,10)<=end){
   const key=cursor.toISOString().slice(0,len);if(!map.has(key))map.set(key,{date:key,...Object.fromEntries(series.map(s=>[s.id,0]))});cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  for(const s of series){
   for(const day of s.days){if(day.date>end)continue;const row=map.get(day.date.slice(0,len));if(row)row[s.id]=Math.round((row[s.id]+day[s.side])*100)/100;}
  }
  return [...map.values()];
 }
 let shownRows=[],dailyDeferred=false;
 const expandedDaily=()=>!!$('dailyDetailRows').classList.contains?.('ledger-region-expanded');
 function renderDaily({latest=true,preserveSelection=false}={}){
  if(expandedDaily()){dailyDeferred=true;return;}
  const previous=preserveSelection?selection:null,detailTop=$('dailyDetailRows').scrollTop;
  clearDay();dailyMode=$('dailyMode').value;
  const unit=$('dailyUnit').value,spacing=Number($('dailySpacing').value)||55,mode=$('dailyCurrency').value,custom=mode==='custom',keys=custom?customCurrencies:[mode],sides=dailyMode==='all'?['expense','income']:[dailyMode],dual=sides.length===2;
  $('dailyStatsTitle').textContent=({day:'日',month:'月',year:'年'}[unit])+'收支统计';
  choices.hidden=!custom;
  for(const button of choices.children)button.setAttribute('aria-pressed',keys.includes(button.dataset.currency));
  chartCurrency=custom||mode==='ALL'?'CNY':mode;
  const scope=chartScope,legend=$('dailyLegend'),note=$('dailyCurrencyNote');
  note.hidden=!custom;note.textContent=custom?'自选曲线统一按交易当日汇率折合人民币；各币种与汇总分别绘制，不重复相加。':'';
  const missing=scope?.fx?.missing?.filter(r=>r.date>=scope.from&&r.date<=scope.to&&['收入','支出','其它','其他'].includes(r.kind)&&(keys.includes('ALL')||keys.includes(r._refundTargetCurrency||r.currency))&&(!scope.tag.length||scope.tag.some(t=>tagsOf(r,scope.meta).includes(t))))||[];
  if(!scope||!keys.length||((custom||mode==='ALL')&&(!scope.fx||missing.length))){
   chartSeries=[];shownRows=[];legend.innerHTML='';$('dailyAxis').innerHTML='';$('dailyAxisRight').innerHTML='';$('dailyAxisRight').hidden=true;$('dailyScroll').parentElement.classList.remove('dual-axis');
   $('dailyChart').innerHTML='<p class="muted">'+(!keys.length?'请选择至少一种币种。':missing.length?'所选曲线有 '+missing.length+' 笔缺少历史汇率，暂不显示不完整曲线。':'当前区间暂无可绘制的收支。')+'</p>';return;
  }
  chartSeries=keys.flatMap(c=>{
   const converted=custom||c==='ALL';
   const records=converted?(c==='ALL'?scope.fx.records:scope.fx.records.filter(r=>(r._refundTargetCurrency||r._overviewOriginal?.currency||r.currency)===c)):scope.records;
   const days=periodStatistics(records,{from:scope.from,to:scope.to,currency:converted?'CNY':c,meta:scope.meta,tag:scope.tag,includeDayEntries:true}).days;
   return sides.map(side=>({id:c+'-'+side,c,side,days,name:(custom?currencyNames[c]+' · ':'')+axisNames[side],color:custom&&keys.length>1?customInks[side][c]:dailyColors[side],dash:custom&&dual&&side==='income'}));
  });
  const rows=shownRows=dailyRows(unit,scope,chartSeries);
  legend.innerHTML=chartSeries.map(s=>{
   const label=axisNames[s.side]+' · '+currencyNames[s.c]+(dual?'（'+(s.side==='expense'?'左轴':'右轴')+'）':'');
   return `<span class="daily-legend-item" style="color:${s.color}">${s.dash?'◌':'●'} ${e(label)}</span>`;
  }).join('');
  $('dailyScroll').parentElement.classList.toggle('dual-axis',dual);$('dailyAxisRight').hidden=!dual;
  if(!rows.length){$('dailyChart').innerHTML='<p class="muted">当前区间暂无可绘制的收支。</p>';$('dailyAxis').innerHTML='';$('dailyAxisRight').innerHTML='';return;}
  const width=Math.max($('dailyScroll').clientWidth||320,rows.length*spacing+40),height=spacing<=12?325:spacing<=30?290:255,left=14,right=16,top=30,bottom=200;
  // Every currency on a given side shares that side's scale, including custom CNY comparisons.
  const scaleRows=rows.flatMap(r=>keys.map(c=>Object.fromEntries(sides.map(side=>[side,r[c+'-'+side]]))));
  const {steps,below,scales}=dailyScales(scaleRows,sides),levels=Array.from({length:steps+1},(_,i)=>i-below);
  const x=i=>rows.length===1?width/2:left+i*(width-left-right)/Math.max(1,rows.length-1);
  const levelY=n=>bottom-(n+below)/steps*(bottom-top),y=(v,key)=>levelY(v/scales[key]);
  const axis=(key,isRight)=>{
   const ink=axisTextColors[key],x=isRight?5:axisWidth-5,anchor=isRight?'start':'end';
   const unit=chartCurrency==='CNY'?'元':chartCurrency;
   return `<svg width="${axisWidth}" height="${height}" aria-hidden="true"><text x="${x}" y="15" text-anchor="${anchor}" font-size="10" fill="${ink}">${axisNames[key]} · ${e(unit)}</text>${levels.map(n=>`<text x="${x}" y="${levelY(n)+4}" text-anchor="${anchor}" font-size="11" fill="${ink}"${n===0?' font-weight="700"':''}>${formatAmountAxis(n*scales[key])}</text>`).join('')}</svg>`;

  };
  $('dailyAxis').innerHTML=axis(sides[0],false);
  $('dailyAxisRight').innerHTML=dual?axis('income',true):'';
  $('dailyChart').innerHTML=`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="收支曲线，${e(chartCurrency)}"><g>${levels.map(n=>{const yy=levelY(n);return `<line x1="0" x2="${width}" y1="${yy}" y2="${yy}" stroke="${n===0?'#a68d86':'#e6ddda'}" stroke-width="${n===0?1.4:1}"/>`;}).join('')}</g>${chartSeries.map(s=>`<polyline points="${rows.map((d,i)=>x(i)+','+y(d[s.id],s.side)).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.5" ${s.dash?'stroke-dasharray="5 3"':''}/>`).join('')}${rows.map((d,i)=>`<g role="button" tabindex="0" aria-pressed="false" data-daily-date="${d.date}" aria-label="${d.date} ${chartSeries.map(s=>e(s.name+' '+money(d[s.id],chartCurrency))).join('，')}"><rect x="${x(i)-Math.min(spacing/2,26)}" y="${top}" width="${Math.min(spacing,52)}" height="${bottom-top}" fill="transparent"/>${chartSeries.map(s=>`<circle cx="${x(i)}" cy="${y(d[s.id],s.side)}" r="3.5" fill="${s.color}"/>`).join('')}<text x="${x(i)}" y="${spacing<=30?height-8:235}" text-anchor="${spacing<=30?'start':'middle'}" ${spacing<=30?'transform="rotate('+(spacing<=12?-90:-50)+' '+x(i)+' '+(height-8)+')"':''} fill="#826e69" font-size="11">${unit==='day'?d.date.slice(5):d.date}</text></g>`).join('')}</svg>`;
  if(previous&&shownRows.some(d=>d.date===previous)){const selected=$('dailyChart').querySelector('[data-daily-date=+previous+]');if(selected){selection=previous;selected.classList.add('daily-selected');selected.setAttribute('aria-pressed','true');paintDay();$('dailyDetailRows').scrollTop=detailTop;}}
  if(latest)requestAnimationFrame(()=>{$('dailyScroll').scrollLeft=$('dailyScroll').scrollWidth;});
 }
 function clearDay(){selection=null;$('dailyDetail').hidden=true;$('dailyDetailSummary').textContent='';$('dailyDetailRows').replaceChildren();const old=$('dailyChart').querySelector('.daily-selected');if(old){old.classList.remove('daily-selected');old.setAttribute('aria-pressed','false');}}
 function paintDay(){const d=shownRows.find(d=>d.date===selection);if(!d||!chartScope)return;
  const end=chartScope.to<ctx.today()?chartScope.to:ctx.today(),groups=dailyDetailGroups(chartSeries,selection,chartCurrency,end);
  const summary=chartSeries.map(s=>s.name+' '+money(d[s.id],chartCurrency)).join(' / ');
  $('dailyDetailSummary').textContent=selection+' · '+summary;
  // All records are inside the bounded inline scrollbox; the same live list
  // is moved into the existing fullscreen reading page without truncation.
  $('dailyDetailRows').innerHTML=dailyDetailMarkup(selection,summary,groups,ctx,Infinity);
  $('dailyDetail').hidden=false;
 }
 function showDay(ev){const el=ev.target.closest('[data-daily-date]');if(!el||!chartScope)return;const date=el.dataset.dailyDate;if(selection===date){clearDay();return;}clearDay();selection=date;el.classList.add('daily-selected');el.setAttribute('aria-pressed','true');paintDay();$('dailyDetailRows').scrollTop=0;}
 $('dailyChart').onclick=showDay;$('dailyChart').onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();showDay(ev);}};
 $('dailyDetailRows').addEventListener('daily-detail-restore',()=>{if(!dailyDeferred)return;dailyDeferred=false;renderDaily({latest:false,preserveSelection:true});});
 document.addEventListener('click',ev=>{if(selection&&!expandedDaily()&&!ev.target.closest('#dailyChart,#dailyDetail,#dailyDetailRowsFullscreenPage'))clearDay();});
 for(const id of ['dailyCurrency','dailyMode','dailyUnit','dailySpacing'])$(id).onchange=()=>renderDaily();
 for(const id of ['statsFrom','statsTo','statsCurrency','statsSide','statsTag'])$(id).onchange=()=>ctx.renderOverview();
 let dailyWidth=0,dailyResizeFrame;
 new ResizeObserver(()=>{const width=$('dailyScroll').clientWidth;if(!chartScope||!width||width===dailyWidth)return;dailyWidth=width;cancelAnimationFrame(dailyResizeFrame);dailyResizeFrame=requestAnimationFrame(()=>renderDaily({latest:false}));}).observe($('dailyScroll'));
 return {render};
}
