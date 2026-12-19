import {paintValuationStatus} from './auto-valuation.mjs';
import {valuationRows,productNames,productKey,platformName} from './products.mjs';
import {createInvestmentEventIndex,eventAction,eventAsset,actionNames} from './investment-events.mjs';
import {portfolio,portfolioBefore,plotProfitHistory,seriesNames,marketNames,marketColors,platformOf,positionKey,round} from './investment-engine.mjs';
export function createInvestmentUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money}=ctx;let records=[],asOf='',result=null,selection=null,scrollLatest=true,curveKey='',points=[],busy=false,selectedAsOf=null,lastDefaultEnd='';
 const amount=n=>n===null?'待补拆分估值':e(money(n));
 function openAction(market,platform,action,product){if(action==='valuation'&&['cn','us'].includes(market)){openSplit(market,platform,null,product);return;}ctx.openInvestment({market,platform,action,product});}
 function render(rs,date){date=selectedAsOf||date;if(date>ctx.today())date=ctx.today();$('investmentDate').max=ctx.today();$('investmentDate').value=date;records=rs;asOf=date;const source=ctx.currentEstimate?.(date);result=source?.portfolio??portfolio(rs,date);refreshOpenSplit();const s=result.overall,total=ctx.assetTotal(date);
  const share=value=>Number.isFinite(total)&&total>0&&Number.isFinite(value)?(value/total*100).toFixed(2)+'%':'—';
  $('investmentAsOf').textContent=`截至 ${date} · 以账本持仓估值计算，不是实时行情；买卖不更新持仓市值；尚未录入新估值时沿用上次记录。占总资产按同日账户余额折合人民币计算。`;
  $('investmentOverall').innerHTML=`<div><span>整体累计收益率 · 非年化</span><strong>${s.roi===null?'—':(s.roi*100).toFixed(2)+'%'}</strong></div><div><span class="lab-help-caption">累计收益<button type="button" class="lab-help-trigger lab-help-inverse" data-lab-help="labHelpOverallProfit" data-lab-help-title="累计收益统计口径" aria-label="累计收益统计口径" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></span><strong>${s.profit>=0?'+':''}${amount(s.profit)}</strong></div><div><span class="lab-help-caption">累计买入本金<button type="button" class="lab-help-trigger lab-help-inverse" data-lab-help="labHelpCapital" data-lab-help-title="成本本金怎么维护？" aria-label="成本本金怎么维护？说明" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></span><strong>${amount(s.buys)}</strong></div><div><span>当前持仓估值</span><strong>${amount(s.value)}</strong></div>`;
  $('investmentCards').innerHTML=result.cards.map(c=>`<article class="investment-card"><h3>${c.name}</h3><strong class="${c.profit===null?'':c.profit>=0?'cash-in':'cash-out'}">${c.profit!==null&&c.profit>=0?'+':''}${amount(c.profit)}</strong><span>累计账面收益</span><dl><dt>累计买入本金</dt><dd>${amount(c.buys)}</dd><dt>卖出到账</dt><dd>${amount(c.sells)}</dd><dt>现金分红</dt><dd>${amount(c.distributed)}</dd><dt>当前持仓估值</dt><dd>${amount(c.value)}</dd><dt>占总资产</dt><dd>${share(c.value)}</dd><dt>剩余成本本金</dt><dd>${c.cost===null?'待补卖出本金':amount(c.cost)}</dd><dt>累计收益率（非年化）</dt><dd>${c.roi===null?'—':(c.roi*100).toFixed(2)+'%'}</dd></dl><button type="button" class="secondary" data-quick-market="${c.asset}">＋ 记录${c.name}</button></article>`).join('');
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
  if(!$('investmentEventsDisclosure').open)return;
  const page=eventIndex.query(records,{from:$('investmentEventFrom').value,to:$('investmentEventTo').value,search:$('investmentEventSearch').value,page:eventPage});eventPage=page.page;
  const key=[page.generation,page.page,page.valid].join('|');
  if(key===eventRenderKey&&eventRows===page.matches)return;eventRenderKey=key;eventRows=page.matches;
  $('investmentEventCount').textContent=page.valid?`共 ${page.total.toLocaleString()} 笔 · ${page.total?`第 ${page.offset+1}—${page.offset+page.rows.length} 笔 · `:''}每页100笔`:'开始日期不能晚于结束日期。';
  for(const id of ['investmentEventPrev','investmentEventPrevBottom'])$(id).disabled=!page.valid||page.page<=1;
  for(const id of ['investmentEventNext','investmentEventNextBottom'])$(id).disabled=!page.valid||page.page>=page.pages;
  $('investmentEventPage').disabled=!page.valid||!page.total;
  if(eventOptionCount!==page.pages){eventOptionCount=page.pages;$('investmentEventPage').innerHTML=Array.from({length:page.pages},(_,i)=>`<option value="${i+1}">第 ${i+1} / ${page.pages} 页</option>`).join('');}
  $('investmentEventPage').value=String(page.page);$('investmentEventPageBottom').textContent=`第 ${page.page} / ${page.pages} 页`;
  $('investmentEvents').innerHTML=!page.valid?'<p class="notice">请调整日期区间。</p>':page.rows.map(r=>`<button type="button" class="investment-event secondary" data-investment-record="${e(r.id)}"><span>${r.date} · ${e(r.description||r.category)}<small>${e(eventAsset(r))} · ${e(actionNames[eventAction(r)])} · ${e(platformName(platformOf(r)))} · ${e(r.account)}</small></span><strong>${e(money(r.investment?.positionValue??r.amount,r.currency))}</strong></button>`).join('')||'<p class="empty">没有匹配的投资记录。可调整日期或清空搜索。</p>';
 }
 $('investmentEventsDisclosure').addEventListener('toggle',()=>{if($('investmentEventsDisclosure').open)renderEvents();});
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
 let series=['total'],customSeries=null,anchor=null;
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
 function renderCurve(){
  const from=$('profitFrom').value,to=$('profitTo').value,unit=$('profitUnit').value,mode=$('profitMode').value;
  const spacing=Number($('profitSpacing').value),key=[from,to,unit].join('|');
  renderLegend(mode);
  $('profitDetail').hidden=true;
  if(scrollLatest||curveKey!==key){scrollLatest=true;selection=null;curveKey=key;anchor=null;}
  if(!series.length||!records.length||!from||!to||from>to){
   points=[];
   const message=!series.length?'请选择至少一条收益曲线。':!records.length?'暂无投资记录。':'请选择有效的起止日期。';
   $('profitChart').innerHTML=`<p class="muted">${message}</p>`;
   return;
  }
  const end=to>asOf?asOf:to;
  points=plotProfitHistory(records,{from,to:end,unit,project:ctx.historyProjection?.(records)},series);
  const names=seriesNames,values=points.flatMap(p=>series.map(k=>p[k]).filter(v=>v!==null));
  const min=Math.min(0,...values),max=Math.max(1,...values),span=Math.max(1,max-min);
  const width=Math.max(scroll.clientWidth||320,80+Math.max(1,points.length-1)*spacing),height=spacing<25?325:spacing<50?290:255;
  const x=i=>points.length===1?width/2:40+i*(width-80)/Math.max(1,points.length-1),y=v=>200-(v-min)/span*170;
  $('profitNote').textContent='累计收益金额（CNY）：从首笔投资开始绘制，真实零收益保留；已核实的自动估值按记录日计入；缺少估值时在左右已知值之间按日期补线，末尾沿用上次金额。补齐值仅用于绘图，不改变实际收益统计。红利低波与 A 股重合时以虚线叠加，标普500、纳斯达克100 从首次拆分日开始。';
  $('profitChart').innerHTML=points.length?`<svg width="${width}" height="${height}" role="img" aria-label="投资累计收益曲线"><line x1="40" x2="${width-40}" y1="${y(0)}" y2="${y(0)}" stroke="#e3d5d2"/>${series.map(k=>{let path='',segment=[];const flush=()=>{if(segment.length)path+=`<polyline points="${segment.join(' ')}" fill="none" stroke="${marketColors[k]}" stroke-width="2.5" ${k==='lowVol'&&series.includes('cn')?'stroke-dasharray="5 5"':''}/>`;segment=[];};points.forEach((p,i)=>{if(p[k]===null)flush();else segment.push(x(i)+','+y(p[k]));});flush();return path;}).join('')}${points.map((p,i)=>`<g tabindex="0" role="button" data-profit-index="${i}" aria-label="${p.key} ${series.map(k=>names[k]+' '+(p[k]===null?(p.states?.[k]==='not-started'?'尚无投资记录':'待拆分'):money(p[k]))).join('，')}"><rect x="${x(i)-Math.max(4,spacing/2)}" y="15" width="${Math.max(8,spacing)}" height="195" fill="transparent"/>${series.filter(k=>p[k]!==null).map(k=>`<circle cx="${x(i)}" cy="${y(p[k])}" r="${spacing<25?2.5:4}" fill="${marketColors[k]}"/>`).join('')}<text x="${x(i)}" y="229" text-anchor="${spacing<50?'end':'middle'}" ${spacing<50?`transform="rotate(${spacing<25?-90:-50} ${x(i)} 229)"`:''} font-size="11" fill="#826e69">${p.key}</text></g>`).join('')}</svg>`:'<p class="muted">所选区间暂无可绘制的收益记录：尚未开始投资，或缺少可靠的拆分估值。</p>';
  if(scrollLatest){
   scroll.scrollLeft=scroll.scrollWidth;
   scrollLatest=false;
  }else if(anchor&&points.length&&scroll.scrollWidth>scroll.clientWidth){
   const index=points.findIndex(p=>p.date>=anchor.date);
   scroll.scrollLeft=index<0?scroll.scrollWidth:index*spacing+anchor.offset;
   anchor=null;
  }
 }
 function showPoint(ev){
  const b=ev.target.closest('[data-profit-index]');
  if(!b)return;
  const p=points[Number(b.dataset.profitIndex)];
  selection=p.key;
  const keys=$('profitMode').value==='custom'?series:allSeries;
  const details=keys.map(key=>{
   const value=p[key]===null
    ?(p.states?.[key]==='not-started'?'尚无投资记录':'待补拆分估值')
    :money(p[key])+(p.filled?.[key]?'（绘图补齐）':'');
   return seriesNames[key]+' '+value;
  });
  $('profitDetail').textContent=`${p.date}：${details.join(' / ')}`;
  $('profitDetail').hidden=false;
 }
 $('profitChart').onclick=showPoint;$('profitChart').onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();showPoint(ev);}if(ev.key==='Escape')$('profitDetail').hidden=true;};document.addEventListener('click',ev=>{if(!ev.target.closest('#profitChart')){selection=null;$('profitDetail').hidden=true;}});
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
   const failed=Boolean(bot?.failedCodes?.length||raws.some(x=>x.status==='failed')||(raws.length&&!bot&&!confirmed&&!manual));
   const stale=raws.length>0&&raws.every(x=>x.status==='stale');
   const locked=partial&&Number.isFinite(latest)&&Boolean(manual||confirmed||(bot&&!failed&&!stale));
   const sourceLabel=manual||confirmed?'手动已记录':failed?'更新失败 · 待手填':bot?`${stale?'已核对，沿用':'更新成功'} · 净值 ${bot.navDates.join('、')}`:row.platform==='微众'?'微众手填':'未更新';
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
  $('splitHelp').textContent=opening?'首次拆分请填同一天的美股本金和市值。本金只用于分配已有持仓，不会再扣现金。无持仓填 0。':partial?'深底为当天记录，点铅笔可修改。空框的灰字是参考值，不填不会覆盖。':'按估值日修改市值。买卖和分红请单独记账。';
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
