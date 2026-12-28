import {periodStatistics} from './statistics.mjs';
import {formatAmountAxis} from './chart-metrics.mjs';
import {tagsOf} from './finance.mjs';
import {availableTags} from './tags.mjs';
import {overviewFxDetailLabel} from './overview-fx.mjs';
const icons={'饮食':'食','个人护理':'剪','账户验证':'验','住房水电':'⌂','电子设备':'▣','餐饮':'餐','交通':'车','食品饮料':'食','娱乐学习':'娱','日用服饰':'衣','医疗健康':'＋','旅行':'旅','工资奖金':'薪','公积金':'金','待分类':'?'};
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
export function createStatisticsUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money,table}=ctx;
 let categoryResults=new Map,activeCategory=null,entryLimit=60;
 let data=null,dailyMode='expense',selection=null,lastRecords,lastMeta,lastFx,lastKey='',choicesRecords,choicesMeta;
 let chartScope=null,chartSeries=[],chartCurrency='CNY',customCurrencies=['ALL'];
 const choices=$('dailyChoices');
 choices.innerHTML=currencyKeys.map(c=>'<button type="button" data-currency="'+c+'" style="--series-color:'+currencyColors[c]+'">'+currencyNames[c]+'</button>').join('');
 choices.onclick=ev=>{const c=ev.target.closest('[data-currency]')?.dataset.currency;if(!c)return;customCurrencies=customCurrencies.includes(c)?customCurrencies.filter(k=>k!==c):currencyKeys.filter(k=>k===c||customCurrencies.includes(k));renderDaily();};
 let breakdownOpen=false;
 $('dailyFilters').open=true;
 document.body.insertAdjacentHTML('beforeend',`<dialog id="expenseDetailDialog" aria-labelledby="expenseDetailTitle"><div class="dialog-head"><h2 id="expenseDetailTitle"></h2><button type="button" class="secondary" id="closeExpenseDetail" aria-label="关闭支出明细" autofocus>×</button></div><p class="muted small" id="expenseDetailScope"></p><p id="expenseDetailTotal"></p><div id="expenseDetailRows" class="expense-detail-scroll" tabindex="0" aria-label="支出流水"></div><button type="button" class="secondary" id="expenseDetailMore" hidden>显示更多流水</button></dialog>`);
 const expenseDialog=$('expenseDetailDialog');
 $('dailyScroll').insertAdjacentHTML('afterend','<div id="dailyAxisRight" class="daily-axis daily-axis-right" aria-hidden="true" hidden></div>');
 function paintExpenseDetails(){
  const {result,group,entries}=activeCategory,currency=result.currency;
  $('expenseDetailRows').innerHTML=entries.slice(0,entryLimit).map(({record:r,amount})=>{
   const notes=[
    r._overviewOriginal?money(Math.abs(r._overviewOriginal.amount),r._overviewOriginal.currency)+' · '+overviewFxDetailLabel(r._overviewOriginal):'',
    r._refundTargetCurrency?(r._refundReceiptCurrency?'实际回款 '+money(Math.abs(r._refundReceiptAmount),r._refundReceiptCurrency):'折合原支出 '+money(Math.abs(r._refundTargetAmount),r._refundTargetCurrency)):'',
    r._refundActualDate?'冲减原支出':amount<0?'冲抵':''
   ].filter(Boolean);
   return `<div class="expense-detail-row"><span class="expense-detail-date"><time datetime="${e(r.date)}">${e(r.date)}</time>${r._refundActualDate?'<small>到账 '+e(r._refundActualDate)+'</small>':''}</span><span class="expense-detail-item"><strong>${e(r.category||r.description||'未填写事项')}</strong>${r.description&&r.description!==r.category?`<small>${e(r.description)}</small>`:''}${r.account&&r.account!=='-'?`<small class="muted">账户：${e(r.account)}</small>`:''}</span><span class="expense-detail-amount"><strong>${e(money(amount,currency))}</strong></span>${notes.length?`<span class="expense-detail-notes muted">${notes.map(note=>`<small>${e(note)}</small>`).join('')}</span>`:''}</div>`;
  }).join('');
  const more=$('expenseDetailMore'),left=entries.length-entryLimit;
  more.hidden=left<=0;
  if(left>0)more.textContent=`显示更多流水（剩余 ${left} 笔）`;
  else if(document.activeElement===more)$('expenseDetailRows').focus();
 }
 $('tagStats').addEventListener('click',evt=>{
  const row=evt.target.closest('button[data-expense-group]');
  if(!row||expenseDialog.open)return;
  const result=categoryResults.get(row.dataset.expenseCurrency),group=result?.groups.find(g=>g.tag===row.dataset.expenseGroup);
  if(!group?.entries?.length)return;
  const entries=[...group.entries].sort((a,b)=>b.record.date.localeCompare(a.record.date)||(b.record.orderAt||b.record.updatedAt||'').localeCompare(a.record.orderAt||a.record.updatedAt||''));
  activeCategory={result,group,entries};entryLimit=60;
  $('expenseDetailTitle').textContent=group.tag+' · 支出流水';
  $('expenseDetailScope').textContent=`${result.from} 至 ${result.to} · ${result.currency} · ${group.count} 笔`;
  $('expenseDetailTotal').textContent='净支出 '+money(group.amount,result.currency);
  paintExpenseDetails();expenseDialog.showModal();$('expenseDetailRows').scrollTop=0;
 });
 $('closeExpenseDetail').onclick=()=>expenseDialog.close();
 $('expenseDetailMore').onclick=()=>{entryLimit+=60;paintExpenseDetails();};
 expenseDialog.addEventListener('close',()=>{activeCategory=null;$('expenseDetailRows').replaceChildren();});
 function donut(result,currency){
  if(result.positive<=0)return '<p class="empty">此区间没有正净额分类可绘图。退款净流入仍显示在下方。</p>';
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
 function render(records,meta,fx){
  if(!$('statsFrom').value)$('statsFrom').value=ctx.today().slice(0,7)+'-01';if(!$('statsTo').value)$('statsTo').value=ctx.today();
  if(records!==choicesRecords||meta!==choicesMeta){choicesRecords=records;choicesMeta=meta;const tags=availableTags(records,meta,tagsOf).map(t=>t.name).sort(),chosen=$('statsTag').value;$('statsTag').innerHTML='<option value="">全部标签</option>'+tags.map(t=>`<option ${t===chosen?'selected':''}>${e(t)}</option>`).join('');}
  const from=$('statsFrom').value,to=$('statsTo').value,currency=$('statsCurrency').value,side=$('statsSide').value,key=[from,to,currency,side,$('statsTag').value].join('|');
  if(!from||!to||from>to){$('tagStats').innerHTML='<p class="notice">请选择有效的起止日期。</p>';$('dailyChart').innerHTML='';$('dailyAxis').innerHTML='';$('dailyAxisRight').innerHTML='';$('dailyAxisRight').hidden=true;$('dailyScroll').parentElement.classList.remove('dual-axis');$('dailyDetail').hidden=true;$('tagMonths').innerHTML='';data=null;chartScope=null;return;}
  if(data&&records===lastRecords&&meta===lastMeta&&fx===lastFx&&key===lastKey)return;lastRecords=records;lastMeta=meta;lastFx=fx;lastKey=key;
  const currencies=currency==='ALL'?[...new Set(records.filter(r=>!r.deleted&&r.date>=from&&r.date<=to&&['支出','收入','其它','其他','历史净额'].includes(r.kind)).map(r=>r.currency))].sort():[currency];
  if(!currencies.length)currencies.push('CNY');
  const results=currencies.map(c=>({...periodStatistics(records,{from,to,currency:c,side,tag:$('statsTag').value,meta,includeEntries:side==='expense'}),currency:c,side}));
  const isAll=currency==='ALL', combined=isAll&&fx?{...periodStatistics(fx.records,{from,to,currency:'CNY',side,tag:$('statsTag').value,meta,includeEntries:side==='expense'}),currency:'CNY',scope:'ALL',side}:null;
  categoryResults=new Map(results.map(r=>[r.currency,r]));if(combined)categoryResults.set('ALL',combined);
  const missing=isAll&&fx?fx.missing.filter(r=>r.date>=from&&r.date<=to||r.date>=combined.previous.from&&r.date<=combined.previous.to):[];
  if($('statsCurrencyBreakdown'))breakdownOpen=$('statsCurrencyBreakdown').open;

  const section=(data)=>{const currency=data.currency;
  return `<div class="tag-stat-total"><strong>${e(money(data.total,currency))}</strong><span>${data.count} 笔 · ${data.pending} 笔待分类</span></div>${data.legacyCount?`<p class="muted small">历史净流出（负数为净流入）：${e(money(data.legacyNet,currency))} · ${data.legacyCount} 笔旧账，未拆入收入或支出。</p>`:''}<div class="tag-distribution"><div>${donut(data,currency)}<p class="muted small">${data.negative?'环图及分类百分比按正净额合计计算；退款净流入 '+e(money(data.negative,currency))+' 单列，不绘成负扇区。':'小于4%的分类不标在图外，全部分类均列于下方。'}</p></div><div class="category-list">${data.groups.filter(g=>g.count||g.amount).map(g=>{const increase=g.change>=0,good=side==='income'?increase:!increase,interactive=side==='expense'&&g.count>0,element=interactive?'button':'div';return `<${element} class="category-stat" ${interactive?`type="button" data-expense-group="${e(g.tag)}" data-expense-currency="${e(data.scope||currency)}" aria-haspopup="dialog" aria-label="${e(g.tag)}，查看 ${g.count} 笔支出流水"`:''}><span class="category-icon" style="background:${g.color}">${e(icons[g.tag]||g.tag.slice(0,1))}</span><span class="category-content"><span class="category-stat-head"><span><strong>${e(g.tag)}</strong> <small>${g.amount<0?'退款净流入':(g.share*100).toFixed(2)+'%'}</small></span><strong class="category-amount">${e(money(g.amount,currency))}</strong></span><span class="category-change ${good?'cash-in':'cash-out'}">${!data.previousComplete?'同期尚未完整分类，暂不比较':`较${data.previous.label} ${increase?'↑ +':'↓ '}${e(money(g.change,currency))}${g.changeRate===null?(g.amount?' · 新增':''):' · '+(g.changeRate>=0?'+':'')+(g.changeRate*100).toFixed(1)+'%'}`}</span><span class="category-track"><span style="background:${g.color};width:${Math.max(0,g.share*100)}%"></span></span></span></${element}>`;}).join('')||'<p class="muted">此区间没有匹配的收支。</p>'}</div></div><p class="muted small">对比：${data.previous.from} 至 ${data.previous.to}（${data.previous.label}）。每笔按首个标签统计一次；2025-06前 ${data.early} 笔不参与标签统计。</p>`;
  };
  const parts=results.map(d=>`<section class="currency-stat-section"><h3>${e(d.currency)}</h3>${section(d)}</section>`).join('');
  $('tagStats').innerHTML=isAll?`<section class="currency-stat-section overview-combined"><h3>汇总 · 折合人民币<button type="button" class="lab-help-trigger" data-lab-help="labHelpOverviewFx" data-lab-help-title="汇总 · 折合人民币" aria-label="人民币汇总汇率说明" aria-haspopup="dialog" aria-controls="labHelpDialog">?</button></h3><div id="labHelpOverviewFx" class="lab-help-source" hidden><p>仅将外币流水折合人民币作收支统计，不修改原来的币种、金额、日期或账户余额。</p><p><strong>1. 已关联实际购汇：</strong>在外币支出中勾选一笔或多笔购汇流水。先用最新一笔购汇尚未分配的额度，不足再使用更早的购汇；每部分按其购入汇率分别折算后相加。例：100 美元消费关联两笔购汇，新购汇剩 3.64 美元、旧购汇剩 96.36 美元，就分别按这两个汇率折算。</p><p>多笔支出可共享同一购汇，但合计分配不会超过购汇金额。较早的支出先分配，同日先录入者优先。绿色表示已有支出关联，仍可勾选。尚未分配额度仅扣除已关联支出，并非实际账户余额；未关联支出不会自动占用额度。</p><p><strong>2. 未关联或额度不足的部分：</strong>优先使用流水保存的实际汇率，或关联项目唯一有效的手工汇率；否则当天有实际购汇取同日实际汇率（多组取平均）；没有则使用 GitHub Actions 每日归档的 CFETS 人民币中间价。非交易日或当天尚未更新时，取此前最后一个有效汇率，绝不取未来汇率。今天缺少归档时，首次联网打开触发独立汇率任务，不额外查询基金；凌晨未发布的报价会在工作日 10:00 后或晚间复核。</p><p>例如今天消费 100 美元，没有关联或购汇，暂按 7.00 折算为 ¥700；同步到当日中间价 7.05 后，统计变为 ¥705。离线可使用上次同步到本机的归档；归档不可用时标明公开备选，无有效汇率不显示不完整汇总。</p><p>关联回款按实际到账日折算，再归入原支出日期，实际到账金额不变。</p></div><p class="muted small">关联实际购汇的部分按各笔购汇成本折算；未关联或额度不足的部分按手工、同日实际购汇、当日归档汇率依次处理。</p>${missing.length?'<p class="notice">所选或对比区间有 '+missing.length+' 笔缺少历史汇率，暂不显示不完整汇总。</p>':section(combined)}</section><details id="statsCurrencyBreakdown" class="finance-disclosure" ${breakdownOpen?'open':''}><summary>各币种明细</summary>${parts}</details>`:parts;
  data=isAll?(missing.length?null:combined):results[0];chartScope={from,to,records,meta,fx,tag:$('statsTag').value};selection=null;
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
   for(const day of s.days){const row=map.get(day.date.slice(0,len));if(row)row[s.id]=Math.round((row[s.id]+day[s.side])*100)/100;}
  }
  return [...map.values()];
 }
 let shownRows=[];
 function renderDaily({latest=true}={}){
  clearDay();dailyMode=$('dailyMode').value;
  const unit=$('dailyUnit').value,spacing=Number($('dailySpacing').value)||55,mode=$('dailyCurrency').value,custom=mode==='custom',keys=custom?customCurrencies:[mode],sides=dailyMode==='all'?['expense','income']:[dailyMode],dual=sides.length===2;
  $('dailyStatsTitle').textContent=({day:'日',month:'月',year:'年'}[unit])+'收支统计';
  choices.hidden=!custom;
  for(const button of choices.children)button.setAttribute('aria-pressed',keys.includes(button.dataset.currency));
  chartCurrency=custom||mode==='ALL'?'CNY':mode;
  const scope=chartScope,legend=$('dailyLegend'),note=$('dailyCurrencyNote');
  note.hidden=!custom;note.textContent=custom?'自选曲线统一按交易当日汇率折合人民币；各币种与汇总分别绘制，不重复相加。':'';
  const missing=scope?.fx?.missing?.filter(r=>r.date>=scope.from&&r.date<=scope.to&&['收入','支出','其它','其他'].includes(r.kind)&&(keys.includes('ALL')||keys.includes(r.currency)))||[];
  if(!scope||!keys.length||((custom||mode==='ALL')&&(!scope.fx||missing.length))){
   chartSeries=[];shownRows=[];legend.innerHTML='';$('dailyAxis').innerHTML='';$('dailyAxisRight').innerHTML='';$('dailyAxisRight').hidden=true;$('dailyScroll').parentElement.classList.remove('dual-axis');
   $('dailyChart').innerHTML='<p class="muted">'+(!keys.length?'请选择至少一种币种。':missing.length?'所选曲线有 '+missing.length+' 笔缺少历史汇率，暂不显示不完整曲线。':'当前区间暂无可绘制的收支。')+'</p>';return;
  }
  chartSeries=keys.flatMap(c=>{
   const converted=custom||c==='ALL';
   const records=converted?(c==='ALL'?scope.fx.records:scope.fx.records.filter(r=>(r._refundTargetCurrency||r._overviewOriginal?.currency||r.currency)===c)):scope.records;
   const days=periodStatistics(records,{from:scope.from,to:scope.to,currency:converted?'CNY':c,meta:scope.meta,tag:scope.tag}).days;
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
  if(latest)requestAnimationFrame(()=>{$('dailyScroll').scrollLeft=$('dailyScroll').scrollWidth;});
 }
 function clearDay(){selection=null;$('dailyDetail').hidden=true;const old=$('dailyChart').querySelector('.daily-selected');if(old){old.classList.remove('daily-selected');old.setAttribute('aria-pressed','false');}}
 function showDay(ev){const el=ev.target.closest('[data-daily-date]');if(!el||!chartScope)return;const date=el.dataset.dailyDate;if(selection===date){clearDay();return;}clearDay();selection=date;el.classList.add('daily-selected');el.setAttribute('aria-pressed','true');const d=shownRows.find(d=>d.date===date);if(!d)return;$('dailyDetail').textContent=date+' · '+chartSeries.map(s=>s.name+' '+money(d[s.id],chartCurrency)).join(' / ');$('dailyDetail').hidden=false;}
 $('dailyChart').onclick=showDay;$('dailyChart').onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();showDay(ev);}};
 document.addEventListener('click',ev=>{if(selection&&!ev.target.closest('#dailyChart'))clearDay();});
 for(const id of ['dailyCurrency','dailyMode','dailyUnit','dailySpacing'])$(id).onchange=()=>renderDaily();
 for(const id of ['statsFrom','statsTo','statsCurrency','statsSide','statsTag'])$(id).onchange=()=>ctx.renderOverview();
 let dailyWidth=0,dailyResizeFrame;
 new ResizeObserver(()=>{const width=$('dailyScroll').clientWidth;if(!chartScope||!width||width===dailyWidth)return;dailyWidth=width;cancelAnimationFrame(dailyResizeFrame);dailyResizeFrame=requestAnimationFrame(()=>renderDaily({latest:false}));}).observe($('dailyScroll'));
 return {render};
}
