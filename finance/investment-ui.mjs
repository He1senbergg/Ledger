import {createInvestmentCarousel} from './investment-carousel.mjs';
import {sampleRange,formatAmountAxis,formatPercentAxis} from './chart-metrics.mjs';
import {paintValuationStatus} from './auto-valuation.mjs';
import {valuationRows,productNames,productKey,platformName} from './products.mjs';
import {tradeOptions} from './trade-options.mjs';
import {createInvestmentEventIndex,eventAction,eventAsset,eventAssetColor,actionNames} from './investment-events.mjs';
import {portfolio,portfolioBefore,profitHistory,plotProfitHistory,seriesNames,marketNames,marketColors,platformOf,positionKey,round} from './investment-engine.mjs';
// Keep the sign/currency prefix attached to the first digit; allow later
// characters to flow left to right at the same boundaries in both summaries.
export function amountTextChunks(value){return String(value).match(/^[^\d]*\d,?|\d,?|./gu)||[];}
// Keep confirmed endpoints linked without adding hover points, values or axis ticks in gaps.
export function profitSeriesLines(points,key,x,y,hasCn){
 const color=marketColors[key],overlap=key==='lowVol'&&hasCn;
 let previous=null,run=[],path='';
 const coordinate=i=>x(i)+','+y(points[i][key]);
 const flush=()=>{
  if(run.length>1)path+=`<polyline data-profit-series="${key}" points="${run.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" ${overlap?'stroke-dasharray="5 5"':''}/>`;
  run=[];
 };
 for(let i=0;i<points.length;i++){
  if(!Number.isFinite(points[i][key])){flush();continue;}
  if(previous!==null&&(i>previous+1||points[i].localCarry||points[previous].localCarry)){
   flush();
   path+=`<line data-profit-bridge="${key}" x1="${x(previous)}" y1="${y(points[previous][key])}" x2="${x(i)}" y2="${y(points[i][key])}" stroke="${color}" stroke-width="2" stroke-opacity=".65" stroke-dasharray="2 5" stroke-linecap="round" aria-hidden="true"/>`;
  }
  run.push(coordinate(i));previous=i;
 }
 flush();
 return path;
}

export function profitScale(values){
 const sample=values.filter(Number.isFinite);
 const low=sample.reduce((m,v)=>Math.min(m,v),0),high=sample.reduce((m,v)=>Math.max(m,v),0);
 const rough=Math.max(0.01,(high-low||1)/5),magnitude=10**Math.floor(Math.log10(rough));
 const step=( [1,2,2.5,5,10].find(n=>n*magnitude>=rough) || 10 )*magnitude;
 const bottom=Math.floor(low/step),top=Math.ceil(high/step);
 const ticks=bottom===top?[0,step]:Array.from({length:top-bottom+1},(_,i)=>(bottom+i)*step);
 return {ticks,min:ticks[0],max:ticks.at(-1)};
}
// Summary dates are real daily samples; coarse charts can only mark their containing bucket.
export function profitDateIndex(points,key,date,unit){
 const exact=points.findIndex(p=>p.observations?.[key]?.date===date);
 if(exact>=0)return exact;
 const bucket=date.slice(0,unit==='year'?4:unit==='month'?7:10);
 return points.findIndex(p=>p.key===bucket);
}
export function profitNeighborhoodDates(date){
 const pivot=new Date(date+'T00:00:00Z');
 return Array.from({length:3},(_,i)=>new Date(+pivot+(i-1)*86400000).toISOString().slice(0,10));
}
// Expand only the selected date neighborhood, independent of the summary's filter.
export function profitInlineNeighborhood(base,observed,{date,key,unit,from,to,asOf}){
 const days=profitNeighborhoodDates(date),start=days[0],end=days.at(-1);
 const index=profitDateIndex(base,key,date,unit),byDay=new Map();
 let last=null;
 for(const p of observed){
  const o=p.observations?.[key];
  if(!o?.observed||o.label||!Number.isFinite(o.amount))continue;
  if(p.date<start)last=o;
  else byDay.set(p.date,p);
 }
 const local=days.map(d=>{
  const p=byDay.get(d),o=p?.observations[key];
  if(o)last=o;
  return {...p,date:d,key:d,localDay:true,localPivot:d===date,localOutside:d<from||d>to,
   localCarry:!o&&d<=asOf?last:null,[key]:o?.amount??(d<=asOf?last?.amount:null)??null,
   observations:o?{[key]:o}:{}};
 });
 const other=base.flatMap((p,i)=>{
  const observedDate=p.observations?.[key]?.date,d=observedDate||p.date;
  return (i===index&&!observedDate)||(d>=start&&d<=end)?[]:[{p,d}];
 });
 // Keep the three day positions consecutive even when a neighboring bucket's sample is nearby.
 return [...other.filter(r=>r.d<start).map(r=>r.p),...local,...other.filter(r=>r.d>end).map(r=>r.p)];
}
// Use the same catalog as the investment editor, not hardcoded lists of
// an individual ledger's current holdings.
export function investmentCategoryTypes(market){
 return [...tradeOptions(null).choices.values()]
  .filter(asset=>asset.market===market)
  .map(asset=>({name:productNames[asset.product]||marketNames[market],platforms:asset.platforms.map(platformName)}));
}
export function createInvestmentUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money}=ctx;let records=[],asOf='',result=null,selection=null,scrollLatest=true,curveKey='',points=[],busy=false,selectedAsOf=null,lastDefaultEnd='';
 const toggle=$('investmentCardsToggle'),cards=$('investmentCards'),summary=toggle.parentElement;
 const categoryCarousel=createInvestmentCarousel(cards,summary,$('investmentCardDots'));
 let wideDefault=null;
 const desktopCategoryDefault=matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)');
 function setCategoriesExpanded(expanded){
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.firstElementChild.textContent=expanded?'收起分类':'展开分类';
  cards.hidden=!expanded;
  categoryCarousel.refresh();
 }
 function updateCategoryDefault(){
  const width=summary.getBoundingClientRect().width;
  if(!width)return; // No layout while the investment tab is hidden.
  const style=getComputedStyle(cards),min=parseFloat(style.getPropertyValue('--investment-card-min')),gap=parseFloat(style.getPropertyValue('--investment-card-gap'));
  const next=desktopCategoryDefault.matches||width>=4*min+3*gap;
  if(next!==wideDefault){wideDefault=next;setCategoriesExpanded(next);}
 }
 new ResizeObserver(updateCategoryDefault).observe(summary);
 desktopCategoryDefault.addEventListener('change',updateCategoryDefault);
 toggle.onclick=()=>setCategoriesExpanded(toggle.getAttribute('aria-expanded')!=='true');
 const disclosure=(toggle,body,onOpen)=>{
  let choice=null;
  function setExpanded(expanded){
   if(body.hidden===!expanded)return;
   toggle.setAttribute('aria-expanded',String(expanded));
   if(!expanded&&body.contains(document.activeElement))toggle.focus();
   body.hidden=!expanded;
   if(expanded)onOpen?.();
  }
  toggle.onclick=()=>{choice=body.hidden;setExpanded(choice);};
  return wide=>{if(choice===null)setExpanded(wide);};
 };
 const platformDefault=disclosure($('investmentPlatformToggle'),$('investmentPlatformBody'));
 const eventsBody=$('investmentEventsBody'),eventsDefault=disclosure($('investmentEventsToggle'),eventsBody,renderEvents);
 const platformHeading=$('investmentPlatformHeading');
 function updatePlatformDefault(){
  const width=platformHeading.getBoundingClientRect().width;
  if(width){platformDefault(width>=620);eventsDefault(false);}
 }
 new ResizeObserver(updatePlatformDefault).observe(platformHeading);
 const amount=n=>n===null?'待补拆分估值':e(money(n));
 // Keep the currency prefix and first digit together; each remaining digit
 // may wrap independently, filling the available width before moving down.
 const wrappedAmount=(n,signed=false)=>n===null?'待补拆分估值':
  amountTextChunks((signed&&n>=0?'+':'')+String(money(n)))
   .map(chunk=>`<bdi class="investment-amount-chunk">${e(chunk)}</bdi>`).join('<wbr>');

 function openAction(market,platform,action,product){if(action==='valuation'&&['cn','us'].includes(market)){openSplit(market,platform,null,product);return;}ctx.openInvestment({market,platform,action,product});}
 function render(rs,date){date=selectedAsOf||date;if(date>ctx.today())date=ctx.today();$('investmentDate').max=ctx.today();$('investmentDate').value=date;records=rs;asOf=date;const source=ctx.currentEstimate?.(date);result=source?.portfolio??portfolio(rs,date);refreshOpenSplit();const s=result.overall,total=ctx.assetTotal(date);
  const share=value=>Number.isFinite(total)&&total>0&&Number.isFinite(value)?(value/total*100).toFixed(2)+'%':'—';
  $('investmentAsOf').textContent=`截至 ${date} · 以账本持仓估值计算，不是实时行情；买卖不更新持仓市值；尚未录入新估值时沿用上次记录。占总资产按同日账户余额折合人民币计算。`;
  $('investmentOverall').innerHTML=`<div><span>整体累计收益率</span><strong>${s.roi===null?'—':(s.roi*100).toFixed(2)+'%'}</strong></div><div><span class="lab-help-caption">累计收益<button type="button" class="lab-help-trigger lab-help-inverse" data-lab-help="labHelpOverallProfit" data-lab-help-title="累计收益统计口径" aria-label="累计收益统计口径" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></span><strong class="investment-amount-text">${wrappedAmount(s.profit,true)}</strong></div><div><span class="lab-help-caption">累计买入本金<button type="button" class="lab-help-trigger lab-help-inverse" data-lab-help="labHelpCapital" data-lab-help-title="成本本金怎么维护？" aria-label="成本本金怎么维护？说明" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></span><strong class="investment-amount-text">${wrappedAmount(s.buys)}</strong></div><div><span>当前持仓估值</span><strong class="investment-amount-text">${wrappedAmount(s.value)}</strong></div>`;
  updateCategoryDefault();
  updatePlatformDefault();
  const categoryHelp=c=>`<div id="investmentCategoryHelp-${c.asset}" class="lab-help-source" hidden><dl class="investment-help-types">${investmentCategoryTypes(c.asset).map(type=>`<dt>${e(type.name)}</dt><dd>${type.platforms.map(e).join(' · ')}</dd>`).join('')}</dl><p>以上为账本支持的标的与平台，具体持仓和收益见下方。</p><p class="investment-help-gesture">窄屏下快速连点分类卡片三次（避开按钮），可切换纵向排列与横向滑动。</p></div>`;
  cards.innerHTML=result.cards.map(c=>`<article class="investment-card"><h3 class="investment-card-heading"><span class="investment-card-title">${c.name}</span><button type="button" class="lab-help-trigger" data-lab-help="investmentCategoryHelp-${c.asset}" data-lab-help-title="${c.name} · 标的与平台" aria-label="${c.name}标的与平台说明" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></h3><strong class="investment-amount-text ${c.profit===null?'':c.profit>=0?'cash-in':'cash-out'}">${wrappedAmount(c.profit,true)}</strong><span>累计账面收益</span><dl><dt>累计买入本金</dt><dd>${amount(c.buys)}</dd><dt>卖出到账</dt><dd>${amount(c.sells)}</dd><dt>现金分红</dt><dd>${amount(c.distributed)}</dd><dt>当前持仓估值</dt><dd>${amount(c.value)}</dd><dt>占总资产</dt><dd>${share(c.value)}</dd><dt>剩余成本本金</dt><dd>${c.cost===null?'待补卖出本金':amount(c.cost)}</dd><dt>累计收益率</dt><dd>${c.roi===null?'—':(c.roi*100).toFixed(2)+'%'}</dd></dl><button type="button" class="secondary" data-quick-market="${c.asset}">＋ 记录${c.name}</button>${categoryHelp(c)}</article>`).join('');
  categoryCarousel.refresh();
  $('investmentUnallocated').hidden=!result.unallocated;$('investmentUnallocated').textContent=`股票合计 ${money(result.unallocated)}：部分持仓缺少A股/美股拆分，仍完整计入整体。分项收益暂不完整；请更新平台拆分估值。`;
  const defaults=[['cn','博时'],['us','博时'],['us','支付宝'],['us','微众'],['bond','支付宝'],['gold','中行']],map=new Map(result.positions.map(p=>[p.key,p]));for(const [market,platform]of defaults)if(!map.has(positionKey(market,platform)))map.set(positionKey(market,platform),{market,platform,key:positionKey(market,platform),value:null,buys:0,sells:0,distributed:0,profit:null,lastValuation:null});
  const displayed=[...map.values()].filter(p=>p.platform!=='历史合并'&&(!result.productStart||!['cn','us'].includes(p.market)));
  if(result.productStart){
   const positions=new Map(result.productPositions.map(p=>[p.key,p]));
   displayed.unshift(...valuationRows(result.productPositions).map(row=>positions.get(productKey(row))).filter(Boolean));
  }
  $('investmentPlatforms').innerHTML=displayed.map(p=>`<article class="platform-position"><div><h4>${e(platformName(p.platform))} · ${e(productNames[p.product]||marketNames[p.market]||'A股＋美股（待拆）')}</h4><span>持仓 ${amount(p.value)} · 占总资产 ${share(p.value)} · 累计买入 ${amount(p.buys)}</span><small>收益 ${amount(p.profit)} · 收益率 ${p.roi===null||p.roi===undefined?'—':(p.roi*100).toFixed(2)+'%'}${(()=>{const b=[...(source?.rowManualApplied||[]),...(source?.manualApplied||[])].find(r=>r.platform===p.platform&&r.product===(p.product||p.market));if(b)return ' · 手填 '+e(b.asOf);const a=source?.applied?.find(r=>r.platform===p.platform&&r.product===(p.product||p.market));return a?' · 自动净值 '+e(a.navDates.join('、'))+(a.failedCodes.length?'（有失败项沿用旧值）':'')+(a.manualCodes?.length?' · 有手填补录':''):p.lastValuation?' · 最近估值 '+p.lastValuation:'';})()}</small></div><div class="position-actions">${['cn','us','bond','gold'].includes(p.market)?[['buy','买入'],['sell','卖出'],['valuation','更新估值'],['dividend','分红']].map(([action,label])=>`<button type="button" class="secondary" data-product="${e(p.product||'')}" data-position-market="${p.market}" data-position-platform="${e(p.platform)}" data-position-action="${action}">${label}</button>`).join(''):'<span class="muted">请用平台拆分估值补齐分类</span>'}</div></article>`).join('');
  renderEvents();
  if(!$('profitFrom').value)$('profitFrom').value=result.cards.map(c=>c.first).filter(Boolean).sort()[0]||date;if(!$('profitTo').value||$('profitTo').value===lastDefaultEnd)$('profitTo').value=date;lastDefaultEnd=date;renderCurve();
 }

 const eventIndex=createInvestmentEventIndex();let eventPage=1,eventTimer=null,eventRows=null,eventRenderKey='',eventOptionCount=0;
 function renderEvents(){
  if(eventsBody.hidden)return;
  const page=eventIndex.query(records,{from:$('investmentEventFrom').value,to:$('investmentEventTo').value,search:$('investmentEventSearch').value,page:eventPage});eventPage=page.page;
  const key=[page.generation,page.page,page.valid].join('|');
  if(key===eventRenderKey&&eventRows===page.matches)return;eventRenderKey=key;eventRows=page.matches;
  $('investmentEventCount').textContent=page.valid?`共 ${page.total.toLocaleString()} 笔 · ${page.total?`第 ${page.offset+1}—${page.offset+page.rows.length} 笔 · `:''}每页100笔`:'开始日期不能晚于结束日期。';
  for(const id of ['investmentEventPrev','investmentEventPrevBottom'])$(id).disabled=!page.valid||page.page<=1;
  for(const id of ['investmentEventNext','investmentEventNextBottom'])$(id).disabled=!page.valid||page.page>=page.pages;
  $('investmentEventPage').disabled=!page.valid||!page.total;
  if(eventOptionCount!==page.pages){eventOptionCount=page.pages;$('investmentEventPage').innerHTML=Array.from({length:page.pages},(_,i)=>`<option value="${i+1}">第 ${i+1} / ${page.pages} 页</option>`).join('');}
  $('investmentEventPage').value=String(page.page);$('investmentEventPageBottom').textContent=`第 ${page.page} / ${page.pages} 页`;
  $('investmentEvents').innerHTML=!page.valid?'<p class="notice">请调整日期区间。</p>':page.rows.map(r=>{
   const color=eventAssetColor(r);
   return `<button type="button" class="investment-event secondary" data-investment-record="${e(r.id)}"><span class="investment-event-title">${r.date} · ${e(r.description||r.category)}</span><small class="investment-event-meta"><span${color?` class="investment-event-asset" style="--event-asset-color:${color}"`:''}>${e(eventAsset(r))}</span> · ${e(actionNames[eventAction(r)])} · ${e(platformName(platformOf(r)))} · ${e(r.account)}</small><strong>${e(money(r.investment?.positionValue??r.amount,r.currency))}</strong></button>`;
  }).join('')||'<p class="empty">没有匹配的投资记录。可调整日期或清空搜索。</p>';
 }
 function filterEvents(){clearTimeout(eventTimer);eventPage=1;renderEvents();}
 for(const id of ['investmentEventFrom','investmentEventTo'])$(id).onchange=filterEvents;
 $('investmentEventSearch').oninput=()=>{clearTimeout(eventTimer);eventPage=1;eventTimer=setTimeout(filterEvents,160);};
 $('investmentEventSearch').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();filterEvents();}};
 $('investmentEventReset').onclick=()=>{$('investmentEventFrom').value='';$('investmentEventTo').value='';$('investmentEventSearch').value='';filterEvents();};
 function changeEventPage(page){clearTimeout(eventTimer);eventPage=page;renderEvents();$('investmentEventsDisclosure').scrollIntoView({block:'start',behavior:'auto'});}
 for(const id of ['investmentEventPrev','investmentEventPrevBottom'])$(id).onclick=()=>changeEventPage(eventPage-1);
 for(const id of ['investmentEventNext','investmentEventNextBottom'])$(id).onclick=()=>changeEventPage(eventPage+1);
 $('investmentEventPage').onchange=()=>changeEventPage(Number($('investmentEventPage').value));
 $('investmentDate').onchange=()=>{selectedAsOf=$('investmentDate').value;if(selectedAsOf){$('profitTo').value=selectedAsOf;render(records,selectedAsOf);}};
 const allSeries=Object.keys(seriesNames),choiceKey='financeledger-profit-series';
 const choices=$('profitChoices'),scroll=$('profitScroll');
 let series=['total'],customSeries=null,anchor=null,metric='amount',historyRange=null,plotGeometry=null,extremeNeighborhood=null;
 try{
  const saved=JSON.parse(localStorage.getItem(choiceKey));
  if(Array.isArray(saved)){
   const valid=allSeries.filter(k=>saved.includes(k));
   if(valid.length||!saved.length)customSeries=valid;
  }
 }catch{} // The chart also works without browser storage.
 choices.innerHTML=allSeries.map(k=>`<button type="button" data-series="${k}" style="--series-color:${marketColors[k]}">${seriesNames[k]}</button>`).join('');
 function renderLegend(mode){
  const custom=mode==='custom';
  choices.hidden=!custom;
  $('profitLegend').hidden=custom;
  if(custom){
   customSeries??=series;
   series=customSeries;
   for(const button of choices.children)button.setAttribute('aria-pressed',series.includes(button.dataset.series));
  }else{
   series=mode==='multi'?allSeries:[mode];
   $('profitLegend').innerHTML=series.map(k=>`<span style="color:${marketColors[k]}">● ${seriesNames[k]}</span>`).join('');
  }
 }
 choices.onclick=ev=>{
  const button=ev.target.closest('[data-series]');
  if(!button)return;
  const key=button.dataset.series;
  customSeries=series.includes(key)
   ?series.filter(k=>k!==key)
   :allSeries.filter(k=>k===key||series.includes(k));
  try{localStorage.setItem(choiceKey,JSON.stringify(customSeries));}catch{}
  // Different start dates can insert or remove points before the visible window.
  if(points.length&&scroll.scrollWidth>scroll.clientWidth){
   const spacing=Number($('profitSpacing').value);
   const index=Math.min(points.length-1,Math.round(scroll.scrollLeft/spacing));
   anchor={date:points[index].date,offset:scroll.scrollLeft-index*spacing};
  }
  renderCurve();
 };
 const signs=n=>n>0?'+':'';
 const signed=n=>Number.isFinite(n)?signs(n)+money(n):'—';
 const percent=n=>Number.isFinite(n)?signs(n)+(Math.abs(n)<.005?0:n).toFixed(2)+'%':'—';
 const labelOf={estimated:'估算：沿用前值加买入',reconstructed:'按已有总额重建',carried:'沿用上次估值',adjusted:'按已确认交易调整'};
 const valueLabel=(p,key)=>{
  const sample=p.observations?.[key];
  if(p.localCarry){const c=p.localCarry;return (metric==='rate'?percent(c.rate):signed(c.amount))+'（沿用 '+c.date+'，当日无新记录）';}
  if(p.localDay&&!sample)return '无当日记录';
  if(sample){
   const text=metric==='rate'?sample.rate===null?'暂无可用本金':percent(sample.rate):signed(sample.amount);
   return text+(labelOf[sample.label]?'（'+labelOf[sample.label]+'）':'');
  }
  return { 'awaiting-valuation':'待估值', 'not-started':'尚无投资记录', 'no-observation':'本期无估值记录' }[p.states?.[key]]||'待补拆分估值';
 };
 function renderCurve(){
  plotGeometry=null;
  const caption=$('profitInlineCaption');
  if(caption)caption.hidden=true;
  const from=$('profitFrom').value,to=$('profitTo').value,unit=$('profitUnit').value,mode=$('profitMode').value;
  const spacing=Number($('profitSpacing').value),key=[from,to,unit].join('|');
  renderLegend(mode);
  $('profitDetail').hidden=true;$('profitSummary').hidden=true;
  if(scrollLatest||curveKey!==key){scrollLatest=true;selection=null;curveKey=key;anchor=null;}
  if(!series.length||!records.length||!from||!to||from>to){
   points=[];$('profitAxis').innerHTML='';$('profitPlot').classList.remove('with-profit-axis');
   const message=!series.length?'请选择至少一条收益曲线。':!records.length?'暂无投资记录。':'请选择有效的起止日期。';
   $('profitChart').innerHTML=`<p class="muted">${message}</p>`;
   return;
  }
  const end=to>asOf?asOf:to;
  const project=ctx.historyProjection?.(records);
  points=plotProfitHistory(records,{from,to:end,unit,project},series);
  const range=series.length===1&&sampleRange(profitHistory(records,{from,to:end,unit:'day',project,observationsOnly:true}),series[0],metric);
  historyRange=range;renderRange(range);
  const extrema=selection?.card==='high'||selection?.card==='low';
  const item=extrema&&range?.[selection.card];
  if(item){
   const date=item.sample.date,dates=profitNeighborhoodDates(date),cacheKey=[date,asOf].join('|');
   if(extremeNeighborhood?.records!==records||extremeNeighborhood?.cacheKey!==cacheKey){
    const first=records.reduce((m,r)=>r.date<m?r.date:m,dates[0]);
    const stop=dates.at(-1)<asOf?dates.at(-1):asOf;
    extremeNeighborhood={records,cacheKey,samples:profitHistory(records,{from:first,to:stop,unit:'day',project,observationsOnly:true})};
   }
   points=profitInlineNeighborhood(points,extremeNeighborhood.samples,{date,key:series[0],unit,from,to:end,asOf});
  }else if(extrema)selection=null;
  if(caption&&item){
   caption.hidden=false;
   const outside=points.some(p=>p.localOutside);
   caption.textContent='已展开前后各一天 · 虚线沿用上次记录'+(outside?' · 浅色日期在筛选范围外':'');
  }
  const names=seriesNames,plotPoints=metric==='amount'?points:points.map(p=>({...p,...Object.fromEntries(series.map(k=>[k,p.observations?.[k]?.rate??p.localCarry?.rate??null]))}));
  const values=plotPoints.flatMap(p=>series.map(k=>p[k]).filter(Number.isFinite));
  const highlightDays=new Set([range?.high?.sample.date,range?.low?.sample.date].filter(Boolean));

  const {min,max,ticks}=profitScale(values),span=max-min,hasNumbers=values.length>0;
  const axis=$('profitAxis');
  $('profitPlot').classList.toggle('with-profit-axis',hasNumbers);
  const localStep=Math.min(48,Math.max(29,Math.floor(((scroll.clientWidth||320)-26)/3)));
  const offsets=[0];
  for(let i=1;i<points.length;i++)offsets.push(offsets[i-1]+(points[i].localDay&&points[i-1].localDay?localStep:spacing));
  const width=Math.max(scroll.clientWidth||320,80+offsets.at(-1)),height=spacing<25?325:spacing<50?290:255;
  const offset=(width-80-offsets.at(-1))/2;
  const x=i=>points.length===1?width/2:40+offset+offsets[i],y=v=>200-(v-min)/span*170;
  plotGeometry={width,x,unit,spacing};
  axis.innerHTML=hasNumbers?`<span class="profit-axis-unit">${metric==='rate'?'%':'元'}</span>${ticks.map(v=>`<span style="--axis-y:${y(v)}px"${v===0?' class="profit-axis-zero"':''}>${metric==='rate'?formatPercentAxis(v):formatAmountAxis(v)}</span>`).join('')}`:'';
  $('profitNote').textContent='收益率 = 累计收益 ÷ 同一条记录的累计买入本金。历史卡片按筛选范围内实际记录计算，不受日、月、年切换影响。最大回撤是当前曲线先到达高点、再跌到后续低点的最大落差，收益率用百分点。月线和年线按每条曲线取当期最后一次有效记录，点开可看实际日期。日线遇到交易后未估值，标记「待估值」。相邻有数据的点以实线连接；浅色点线跨过缺值区间，只连接两端，不代表中间有收益记录。红利低波与 A 股重合时以短虚线叠加。';
  if(points.length&&!hasNumbers){
   const awaiting=points.some(p=>series.some(k=>p.states?.[k]==='awaiting-valuation'));
   $('profitChart').innerHTML=`<p class="muted">${awaiting?'待估值：这个区间没有覆盖交易后持仓的估值，暂不绘制收益。':points.some(p=>series.some(k=>p.states?.[k]==='unknown'))?'待补拆分估值：该区间没有可靠的分项数据。':metric==='rate'&&points.some(p=>series.some(k=>p.observations?.[k]))?'有收益记录，但没有可用本金，暂不绘制收益率。':'该区间没有估值记录。'}</p>`;return;
  }
  $('profitChart').innerHTML=points.length?`<svg width="${width}" height="${height}" role="img" aria-label="${metric==='rate'?'投资收益率曲线':'投资累计收益曲线，单位人民币元'}">${hasNumbers?ticks.map(v=>`<line x1="0" x2="${width}" y1="${y(v)}" y2="${y(v)}" stroke="${v===0?'#a68d86':'#e6ddda'}" stroke-width="${v===0?1.4:1}"/>`).join(''):''}<g data-profit-drawdown-range pointer-events="none"></g>${series.map(k=>profitSeriesLines(plotPoints,k,x,y,series.includes('cn'))).join('')}${points.map((p,i)=>`<g tabindex="0" role="button" data-profit-index="${i}" ${p.localDay?`data-profit-local-day="${p.date}" class="${p.localOutside?'profit-local-outside':'profit-local-day'}"`:''} aria-label="${p.key} ${series.map(k=>names[k]+' '+valueLabel(p,k)).join('，')}"><title>${p.key}：${series.map(k=>names[k]+' '+valueLabel(p,k)).join('，')}</title><rect x="${x(i)-Math.min((p.localDay?localStep:spacing)/2,i?(x(i)-x(i-1))/2:Infinity)}" y="15" width="${p.localDay?Math.min(localStep,i?(x(i)-x(i-1)):Infinity,i+1<points.length?(x(i+1)-x(i)):Infinity):spacing}" height="195" fill="transparent"/>${series.filter(k=>!p.localCarry&&Number.isFinite(plotPoints[i][k])).map(k=>`<circle cx="${x(i)}" cy="${y(plotPoints[i][k])}" r="${highlightDays.has(p.observations?.[k]?.date)?5.5:spacing<25?2.5:4}" fill="${marketColors[k]}" />`).join('')}<text x="${x(i)}" y="229" text-anchor="${!p.localDay&&spacing<50?'end':'middle'}" ${!p.localDay&&spacing<50?`transform="rotate(${spacing<25?-90:-50} ${x(i)} 229)"`:''} font-size="${p.localDay?9:11}" fill="#826e69">${p.localDay?p.date.slice(5):p.key}</text></g>`).join('')}</svg>`:'<p class="muted">所选区间暂无可绘制的收益记录：尚未开始投资，或缺少可靠的拆分估值。</p>';
  if(scrollLatest){
   scroll.scrollLeft=scroll.scrollWidth;
   scrollLatest=false;
  }else if(anchor&&points.length&&scroll.scrollWidth>scroll.clientWidth){
   const index=points.findIndex(p=>p.date>=anchor.date);
   scroll.scrollLeft=index<0?scroll.scrollWidth:x(index)-40+anchor.offset;
   anchor=null;
  }
  if(selection?.card)showSummary(selection.card,false);
  else if(selection?.key)paintPoint(points.findIndex(p=>p.key===selection.key));
  paintSummarySelection();
 }
 function paintSummarySelection(){
  for(const button of $('profitSummary').querySelectorAll('[data-summary-card]')){
   button.setAttribute('aria-pressed',String(button.dataset.summaryCard===selection?.card));
  }
 }
 function renderRange(range){
  const host=$('profitSummary');
  host.hidden=!range;
  if(host.hidden)return;
  const card=(caption,key,item)=>{
   if(!item)return `<div class="profit-stat"><span>${caption}</span><strong>—</strong><small>无可核记录</small></div>`;
   const {sample}=item,n=sample[metric];
   return `<button type="button" class="profit-stat ${key==='latest'?'profit-stat-main':''}" data-summary-card="${key}"><span>${caption}</span><strong class="${n>=0?'cash-in':'cash-out'}">${metric==='rate'?percent(n):signed(n)}</strong><small>${sample.date}</small></button>`;
  };
  const d=range.drawdown, fmt=v=>metric==='rate'?v.toFixed(2)+' 个百分点':signed(v);
  const shortEnd=d?.trough&&d.peak.sample.date.slice(0,4)===d.trough.sample.date.slice(0,4)?d.trough.sample.date.slice(5):d?.trough?.sample.date;
  const draw=d?.trough?`<button type="button" class="profit-stat" data-summary-card="drawdown"><span>最大回撤</span><strong class="cash-out">${fmt(d.value)}</strong><small class="profit-peak-dates" aria-label="${d.peak.sample.date} 至 ${d.trough.sample.date}"><span>${d.peak.sample.date}</span> <span>→ ${shortEnd}</span></small></button>`:`<div class="profit-stat"><span>最大回撤</span><strong>${d?fmt(0):'—'}</strong><small>${d?'区间内未出现回撤':'至少需两条可核记录'}</small></div>`;
  host.innerHTML=card('历史最高','high',range.high)+card('历史最低','low',range.low)+draw+card('当前最新','latest',range.latest);
 }
 function paintPoint(index,actual=null,comparison=null,extreme=null){
  const p=actual||points[index];if(!p)return;
  const host=$('profitDetail');
  paintDrawdown(comparison);
  const openKeys=new Set([...host.querySelectorAll('details[open]')].map(d=>d.dataset.detailKey));
  for(const node of $('profitChart').querySelectorAll('[data-profit-index]')){
   const selected=!comparison&&Number(node.dataset.profitIndex)===index;
   node.classList.toggle('profit-selected',selected);node.setAttribute('aria-pressed',String(selected));
  }
  const cash=n=>Number.isFinite(n)?money(n):'—';
  const details=series.map(key=>{
   const o=p.observations?.[key];
   if(!o)return `<section class="profit-record"><div class="profit-record-head"><strong>${seriesNames[key]}</strong><span class="muted">${valueLabel(p,key)}</span></div></section>`;
   const status=labelOf[o.label]||(!o.observed?'当日不是新估值记录':'');
   const values=[['持仓市值',cash(o.value)],['累计买入本金',cash(o.buys)],['累计卖出到账',cash(o.sells)],['现金分红',cash(o.distributed)]];
   if(o.adjustment)values.push(['曲线调整',signed(o.adjustment)]);
   const breakdown=o.breakdown.map(c=>`<li><span>${e(c.name)}${c.date?` <small>估值 ${c.date}</small>`:''}</span><strong class="${c.profit>0?'cash-in':c.profit<0?'cash-out':''}">${signed(c.profit)}</strong></li>`).join('');
   const basis=o.productStart&&['sp500','nasdaq100','lowVol'].includes(key)?`<p class="muted small">拆分自 ${o.productStart} 起；该分项用自己的本金记录。</p>`:'';
   return `<section class="profit-record"><div class="profit-record-head"><div><strong>${seriesNames[key]}</strong><small>实际记录 ${o.date}${status?' · '+status:''}</small></div><div><strong class="${o.amount>=0?'cash-in':'cash-out'}">${signed(o.amount)}</strong><span class="profit-rate-chip">${percent(o.rate)}</span></div></div><details data-detail-key="${key}"${openKeys.has(key)?' open':''}><summary>查看计算明细</summary><dl>${values.map(([label,amount])=>`<div><dt>${label}</dt><dd>${amount}</dd></div>`).join('')}</dl>${o.navDate&&o.navDate!==o.date?`<p class="muted small">最近持仓估值：${o.navDate}</p>`:''}${basis}${breakdown?`<ul class="profit-contributions">${breakdown}</ul>`:key==='total'?'<p class="muted small">该样本没有可完整核对的分项明细。</p>':''}</details></section>`;
  });
  const compare=comparison?`<p class="profit-drawdown-detail">${comparison.peak.sample.date}（高点 ${metric==='rate'?percent(comparison.peak.sample.rate):signed(comparison.peak.sample.amount)}） → ${comparison.trough.sample.date}（低点 ${metric==='rate'?percent(comparison.trough.sample.rate):signed(comparison.trough.sample.amount)}）</p>`:'';
  host.innerHTML=`<div class="profit-detail-title"><h3>${p.key} · ${comparison?'最大回撤明细':extreme==='high'?'历史最高':extreme==='low'?'历史最低':'选点明细'}</h3><button type="button" class="secondary" data-clear-profit aria-label="关闭选点明细">×</button></div>${compare}${details.join('')}`;

  host.hidden=false;
 }
 function paintDrawdown(comparison){
  const layer=$('profitChart').querySelector('[data-profit-drawdown-range]');
  if(!layer)return;
  layer.innerHTML='';
  if(!comparison||!plotGeometry)return;
  const {x,width,unit,spacing}=plotGeometry,key=series[0];
  const a=comparison.peak.sample.date,b=comparison.trough.sample.date;
  const i=profitDateIndex(points,key,a,unit),j=profitDateIndex(points,key,b,unit);
  if(i<0||j<0)return;
  const start=Math.min(x(i),x(j)),end=Math.max(x(i),x(j)),pad=Math.max(6,Math.min(17,spacing/2));
  const label=(px,pos,date)=>`<text x="${px}" y="27" text-anchor="${pos}">${date}</text>`;
  layer.innerHTML=`<title>回撤区间：${a} 至 ${b}${unit==='day'?'':'；主图按所在月份或年份标记'}</title><rect class="profit-drawdown-band" x="${start-pad}" y="14" width="${end-start+2*pad}" height="196" rx="5"/>${end-start>=115?label(start+4,'start','峰 '+a.slice(5))+label(end-4,'end','谷 '+b.slice(5)):label(Math.min(width-54,Math.max(54,(start+end)/2)),'middle',a.slice(5)+' → '+b.slice(5))}`;
 }
 function collapseInline(){
  const selected=selection,previous=selected?.priorScroll;
  selection=null;renderCurve();
  if(Number.isFinite(previous))scroll.scrollLeft=previous;
 }
 function clearSelection(){
  if(selection?.card==='high'||selection?.card==='low'){collapseInline();return;}
  selection=null;paintSummarySelection();paintDrawdown(null);$('profitDetail').hidden=true;
  for(const b of $('profitChart').querySelectorAll('.profit-selected')){b.classList.remove('profit-selected');b.setAttribute('aria-pressed','false');}
 }
 function selectPoint(index){
  const p=points[index];if(!p)return;
  if(selection?.card==='high'||selection?.card==='low'){
   if(p.localDay){selection.localKey=p.key;paintPoint(index);return;}
   collapseInline();
   const restored=points.findIndex(q=>q.key===p.key);
   if(restored>=0){selection={key:p.key};paintPoint(restored);}
   return;
  }
  selection={key:p.key};paintSummarySelection();paintPoint(index);
 }
 function showPoint(ev){const b=ev.target.closest('[data-profit-index]');if(b)selectPoint(Number(b.dataset.profitIndex));}
 $('profitChart').onclick=showPoint;
 $('profitChart').onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();showPoint(ev);}if(ev.key==='Escape')clearSelection();};
 $('profitDetail').onclick=ev=>{if(ev.target.closest('[data-clear-profit]'))clearSelection();};
 // Dismiss on blank space, but allow interacting with the chosen record, point and chart controls.
 document.addEventListener('click',ev=>{
  if(!selection || $('profitDetail').hidden)return;
  if(ev.target.closest?.('#profitChart [data-profit-index],#profitDetail,#profitSummary [data-summary-card],#profitMetric button,#profitChoices button,#profitFilters,[data-lab-help],#labHelpDialog'))return;
  clearSelection();
 });

 function showSummary(card,move){
  if(!historyRange||series.length!==1)return;
  const comparison=card==='drawdown'?historyRange.drawdown:null;
  const item=comparison?.trough||historyRange[card];if(!item?.point)return;
  const extreme=card==='high'||card==='low';
  const selected=extreme&&selection?.localKey;
  if(!extreme)selection={card};
  paintSummarySelection();
  const i=points.findIndex(p=>selected?p.localDay&&p.date===selected:p.observations?.[series[0]]?.date===item.sample.date);
  if(selected&&i>=0)paintPoint(i);
  else paintPoint(i,item.point,comparison,extreme?card:null);
  const scrollIndex=comparison?profitDateIndex(points,series[0],item.sample.date,plotGeometry?.unit):i;
  if(move)centerProfitPoint(scrollIndex);
 }
 function centerProfitPoint(i){
  const mark=i>=0&&$('profitChart').querySelector(`[data-profit-index="${i}"]`);
  if(mark){
   const target=mark.querySelector('rect').getBoundingClientRect();
   scroll.scrollLeft+=target.left+target.width/2-scroll.getBoundingClientRect().left-scroll.clientWidth/2;
  }
 }
 $('profitSummary').onclick=ev=>{
  const b=ev.target.closest('[data-summary-card]');if(!b)return;
  ev.stopPropagation(); // renderCurve replaces the clicked button before document dismiss sees it.
  const card=b.dataset.summaryCard;
  if(selection?.card===card)return; // Summary buttons do not dismiss an active selection.
  const hadInline=selection?.card==='high'||selection?.card==='low';
  if(card==='high'||card==='low'){
   selection={card,priorScroll:hadInline?selection.priorScroll:scroll.scrollLeft};
   renderCurve();
   centerProfitPoint(points.findIndex(p=>p.localPivot));
  }else{
   if(hadInline)collapseInline();
   showSummary(card,true);
  }
 };
 $('profitMetric').onclick=ev=>{const b=ev.target.closest('[data-profit-metric]');if(!b||metric===b.dataset.profitMetric)return;metric=b.dataset.profitMetric;for(const tab of $('profitMetric').children)tab.setAttribute('aria-pressed',String(tab===b));renderCurve();};
 const filters=$('profitFilters');const wide=matchMedia('(min-width: 720px)');filters.open=wide.matches;wide.addEventListener('change',()=>{filters.open=wide.matches;});
 for(const id of ['profitFrom','profitTo','profitMode','profitUnit','profitSpacing'])$(id).onchange=()=>{scrollLatest=true;renderCurve();};let lastWidth=0;new ResizeObserver(()=>{const width=$('profitScroll').clientWidth;if(width&&width!==lastWidth){lastWidth=width;renderCurve();}}).observe($('profitScroll'));
 $('investmentCards').onclick=ev=>{const b=ev.target.closest('[data-quick-market]');if(b)openAction(b.dataset.quickMarket,b.dataset.quickMarket==='gold'?'中行':b.dataset.quickMarket==='bond'?'支付宝':'博时','buy');};
 $('investmentPlatforms').onclick=ev=>{const b=ev.target.closest('[data-position-action]');if(b)openAction(b.dataset.positionMarket,b.dataset.positionPlatform,b.dataset.positionAction,b.dataset.product);};$('investmentEvents').onclick=ev=>{const b=ev.target.closest('[data-investment-record]');if(b){const r=records.find(r=>r.id===b.dataset.investmentRecord);if(r?.investment?.breakdown)openSplit('cn','博时',r);else ctx.openRecord(b.dataset.investmentRecord);}};
 $('newInvestmentPosition').onclick=()=>ctx.openInvestment({market:'us',platform:'',action:'buy'});
 let splitRows=[],editingSplit=null,legacy=false;
 function splitInputs(){
  if(!legacy){
   for(const [index,row] of splitRows.entries()){
    const el=$('splitRows').querySelector(`[data-row="${index}"]`);
    row.value=el.querySelector('[data-value]').value;
    if(row.principal!==undefined)row.principal=el.querySelector('[data-principal]').value;
   }
   return;
  }
  splitRows=[...document.querySelectorAll('#splitRows .split-row')].map(row=>({market:row.querySelector('[data-market]').value,platform:row.querySelector('[data-platform]').value,value:row.querySelector('[data-value]').value}));}
 function drawSplit(){ $('splitRows').innerHTML=splitRows.map((r,i)=>`<div class="split-row"><select data-market aria-label="资产类别 ${i+1}"><option value="cn" ${r.market==='cn'?'selected':''}>A股</option><option value="us" ${r.market==='us'?'selected':''}>美股</option><option value="bond" ${r.market==='bond'?'selected':''}>国债</option></select><select data-platform aria-label="平台 ${i+1}"><option value="">请选择平台</option>${[...new Set(['博时','支付宝','微众','中行',...(r.platform?[r.platform]:[])])].map(p=>`<option value="${e(p)}" ${p===r.platform?'selected':''}>${e(p)}</option>`).join('')}</select><label class="split-value"><small>持仓市值（CNY）</small><input data-value aria-label="持仓市值 ${i+1}" type="number" min="0" step="0.01" value="${e(r.value??'')}" placeholder="市值，无持仓填0"></label><button type="button" class="secondary" data-remove-split="${i}" aria-label="移除平台行 ${i+1}">×</button></div>`).join('');}
 let partial=false,draftTouched=false,editorFeedKey='';
 function drawProducts(snapshot,source){
  const opening=source?source.some(r=>r.principal!==undefined):!snapshot.productStart;
  const held=source||snapshot.productPositions;
  const date=$('splitDate').value;
  partial=!opening&&!editingSplit;
  $('splitEditor').classList.toggle('daily-valuation',partial);
  const estimate=partial?ctx.currentEstimate(date):null,report=partial?ctx.valuationReport(date):null;
  splitRows=valuationRows(held).filter(r=>!editingSplit||r.product).map(row=>{
   const key=productKey(row),product=row.product||'bond',check=x=>x.platform===row.platform&&x.product===product&&x.asOf===date;
   const match=held.find(p=>productKey(p)===key);
   const previous=snapshot.positions.find(p=>p.market===row.market&&p.platform===row.platform);
   const display=row.product?estimate?.portfolio?.productPositions.find(p=>productKey(p)===key):estimate?.portfolio?.positions.find(p=>p.market==='bond'&&p.platform===row.platform);
   const value=match?match.value:(row.market==='us'?null:previous?.value),latest=display?.value??value;
   const bot=estimate?.applied?.find(check),manual=[...(estimate?.rowManualApplied||[]),...(estimate?.manualApplied||[])].find(check);
   const confirmed=(match||previous)?.lastValuation===date;
   const raws=report?.positions?.filter(x=>x.platform===row.platform&&x.product===product)||[];
   const failed=Boolean(bot?.failedCodes?.length||raws.some(x=>x.status==='failed'));
   const reconcile=estimate?.reconciliation?.find(check), needs=Boolean(raws.length&&!bot&&!confirmed&&!manual);
   const stale=raws.length>0&&raws.every(x=>x.status==='stale');
   const locked=partial&&Number.isFinite(latest)&&Boolean(manual||confirmed||(bot&&!failed));
   const sourceLabel=manual||confirmed?'手动已记录':failed?'抓取失败 · 待手填':needs?'待核对 · '+(reconcile?.reason||'估值尚未采纳'):bot?`${stale?'已核对，沿用':'更新成功'} · 净值 ${bot.navDates.join('、')}`:row.platform==='微众'?'微众手填':'未更新';
   return {...row,value:partial?(locked?latest:''):(value??''),latest,locked,sourceLabel,...(row.market==='us'&&opening?{principal:match?.principal??match?.cost??''}:{})};
  });
  const field=(label,key,val)=>`<input type="number" data-${key} aria-label="${label}" min="0" step="0.01" inputmode="decimal" required value="${e(val)}" placeholder="无持仓填 0">`;
  $('splitRows').innerHTML=Object.entries({...productNames,bond:'国债'}).map(([key,name])=>{
   const items=splitRows.filter(row=>(row.product||'bond')===key);
   if(!items.length)return '';
   const cost=items[0].principal!==undefined;
   return `<section class="valuation-group"><div class="valuation-line ${cost?'with-cost':''}"><strong>${name}</strong>${cost?'<small>持仓本金</small>':''}<small>持仓市值</small></div>${items.map(r=>{
    const platform=platformName(r.platform),label=name+' '+platform;
    const valueField=partial?`<div class="valuation-entry"><div class="valuation-editline"><input type="number" data-value aria-label="${e(label+' 市值')}" min="0" max="1000000000000" step="0.01" inputmode="decimal" ${r.locked?'readonly tabindex="-1"':''} value="${e(r.value)}" placeholder="${e(Number.isFinite(r.latest)?money(r.latest):'填写市值')}">${r.locked?`<button type="button" data-unlock-nav class="valuation-edit secondary" aria-label="${e('编辑 '+label+' 市值')}" title="编辑"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4-.8L20 7l-3-3L5 16zM15 6l3 3"/></svg></button>`:''}</div><small class="valuation-source">${e(r.sourceLabel)}</small></div>`:field(label+' 市值','value',r.value);
    return `<div class="valuation-line ${cost?'with-cost':''}" data-row="${splitRows.indexOf(r)}"><span>${platform}</span>${cost?field(label+' 本金','principal',r.principal):''}${valueField}</div>`;
   }).join('')}</section>`;
  }).join('')+'<p class="muted small" id="splitTotals" aria-live="polite"></p>';
  $('splitHelp').textContent=opening?'首次拆分请填同一天的美股本金和市值。本金只用于分配已有持仓，不会再扣现金。无持仓填 0。':partial?'深底为当天已记录或已核对，点铅笔可修改。沿用旧净值会标注原日期；空框不填不会覆盖。':'按估值日修改市值。买卖和分红请单独记账。';
  if(!partial)$('splitHelp').textContent+=' 场内买入请在「＋ 平台 / 投资记录」中选择「场内」，保存后自动显示该标的的估值行。';
  const us=snapshot.cards.find(c=>c.asset==='us');
  $('splitReference').textContent=`账本美股本金 ${us.cost===null?'待补':money(us.cost)} · 上次市值 ${us.value===null?'待补':money(us.value)} · 国债 ${money(snapshot.groups.find(g=>g.asset==='bond').value)}`;
  function totals(){
   splitInputs();
   const rows=splitRows.filter(r=>r.market==='us');
   const sum=key=>round(rows.reduce((n,r)=>n+Number(r[key]===''&&partial&&key==='value'?r.latest??0:r[key]||0),0));
   $('splitTotals').textContent=(opening?`已分配本金 ${money(sum('principal'))} · 差额 ${money(round(us.cost-sum('principal')))} · `:'')+`美股市值 ${money(sum('value'))} · 较账本 ${money(round(sum('value')-us.value))}`;
  }
  $('splitRows').oninput=()=>{draftTouched=true;totals();};
  $('splitSave').textContent=partial?'保存已填写的估值':'保存全部平台估值';
  totals();
 }
 function paintSplitStatus(date){
  const status=ctx.valuationStatus(date);
  const feed=ctx.valuationReport(date);
  paintValuationStatus($('autoNavEditorStatus'),status);
  return JSON.stringify([status,feed?.positions?.map(r=>[r.platform,r.product,r.code,r.status,r.value,r.navDate])]);
 }
 function refreshOpenSplit(){
  if(!$('splitEditor').open)return;
  const key=paintSplitStatus($('splitDate').value);
  if(!draftTouched&&!busy&&key!==editorFeedKey)loadSplit();
 }
 function loadSplit(){
  const date=$('splitDate').value;
  if(!date)return;
  draftTouched=false;editorFeedKey=paintSplitStatus(date);
  const snapshot=portfolioBefore(records,editingSplit,date);
  $('splitError').textContent='';
  $('splitAdd').hidden=!legacy;
  $('splitRows').oninput=null;
  if(!legacy){drawProducts(snapshot,editingSplit?.investment.products);return;}
  partial=false;$('splitEditor').classList.remove('daily-valuation');$('splitSave').textContent='保存全部平台估值';
  splitRows=editingSplit.investment.breakdown.map(row=>({...row}));
  $('splitReference').textContent='历史平台估值 · 保留原市场和平台分类';
  $('splitHelp').textContent='编辑历史估值不会自动拆分美股。';
  drawSplit();
 }
 function openSplit(market,platform,old=null,product){
  records=ctx.records();editingSplit=old;legacy=!!old&&!old.investment.products;
  $('splitDate').value=old?.date||asOf;
  $('splitDate').max=ctx.today();
  const first=portfolio(records).productStart||'';
  $('splitDate').min=old?'':first;
  if(legacy && first && old.date<first)$('splitDate').max=first;
  $('splitDate').disabled=!!old?.investment.products;
  if(!old&&asOf<$('splitDate').min)$('splitDate').value=ctx.today();
  loadSplit();$('splitEditor').showModal();
  const index=splitRows.findIndex(r=>r.market===market&&r.platform===platform&&(!product||product===r.product));
  if(index>=0){const entry=$('splitRows').querySelector(`[data-row="${index}"]`);(entry?.querySelector('[data-unlock-nav]')||entry?.querySelector('[data-value]'))?.focus();}
 }
 $('splitEquities').onclick=()=>openSplit();$('closeSplit').onclick=()=>$('splitEditor').close();$('splitAdd').onclick=()=>{splitInputs();splitRows.push({market:'us',platform:'',value:''});drawSplit();};$('splitRows').onclick=ev=>{const edit=ev.target.closest('[data-unlock-nav]');if(edit){const input=edit.closest('.valuation-entry').querySelector('[data-value]');input.readOnly=false;input.removeAttribute('tabindex');edit.hidden=true;draftTouched=true;input.focus();return;}const b=ev.target.closest('[data-remove-split]');if(b){splitInputs();splitRows.splice(Number(b.dataset.removeSplit),1);drawSplit();}};
 $('splitDate').onchange=loadSplit;
 $('splitForm').onsubmit=async ev=>{ev.preventDefault();if(busy)return;busy=true;$('splitSave').disabled=true;try{splitInputs();const date=$('splitDate').value;
  if(partial){
   const edits=splitRows.filter((r,i)=>{
    const input=$('splitRows').querySelector(`[data-row="${i}"] [data-value]`);
    return input&&!input.readOnly&&String(r.value).trim()!==''&&(!r.locked||Math.round(Number(r.value)*100)!==Math.round(r.latest*100));
   });
   if(!edits.length)throw Error('没有新填写或修改的金额。');
   await ctx.saveRowValuations(date,edits);
  }else await ctx.saveBreakdown(date,splitRows,editingSplit);
  if(!editingSplit && date>asOf){selectedAsOf=date;$('profitTo').value=date;render(ctx.records(),date);}$('splitEditor').close();ctx.toast(partial?'已保存修改的估值，其他持仓未改动。':'平台拆分估值已保存，账户余额和收益曲线已更新。');}catch(err){$('splitError').textContent=err.message;}finally{busy=false;$('splitSave').disabled=false;}};
 return {render,openSplit};
}
