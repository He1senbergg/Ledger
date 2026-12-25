import {periodStatistics} from './statistics.mjs';
import {tagsOf} from './finance.mjs';
import {availableTags} from './tags.mjs';
import {overviewFxSourceLabels} from './overview-fx.mjs';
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
const compactTick=n=>{
 const fmt=v=>Number(v.toFixed(2)).toString();
 return Math.abs(n)>=10000?fmt(n/10000)+'万':Math.abs(n)>=1000?fmt(n/1000)+'k':fmt(n);
};
export function createStatisticsUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money,table}=ctx;
 let categoryResults=new Map,activeCategory=null,entryLimit=60;
 let data=null,dailyMode='expense',selection=null,lastRecords,lastMeta,lastFx,lastKey='',choicesRecords,choicesMeta;
 let chartScope=null,chartSeries=[],chartCurrency='CNY',customCurrencies=['ALL'];
 const choices=$('dailyChoices');
 choices.innerHTML=currencyKeys.map(c=>'<button type="button" data-currency="'+c+'" style="--series-color:'+currencyColors[c]+'">'+currencyNames[c]+'</button>').join('');
 choices.onclick=ev=>{const c=ev.target.closest('[data-currency]')?.dataset.currency;if(!c)return;customCurrencies=customCurrencies.includes(c)?customCurrencies.filter(k=>k!==c):currencyKeys.filter(k=>k===c||customCurrencies.includes(k));renderDaily();};
 let breakdownOpen=matchMedia('(min-width:720px)').matches;
 const wide=matchMedia('(min-width:720px)');wide.addEventListener('change',()=>{breakdownOpen=wide.matches;if($('statsCurrencyBreakdown'))$('statsCurrencyBreakdown').open=breakdownOpen;});
 $('dailyFilters').open=true;
 document.body.insertAdjacentHTML('beforeend',`<dialog id="expenseDetailDialog" aria-labelledby="expenseDetailTitle"><div class="dialog-head"><h2 id="expenseDetailTitle"></h2><button type="button" class="secondary" id="closeExpenseDetail" aria-label="关闭支出明细" autofocus>×</button></div><p class="muted small" id="expenseDetailScope"></p><p id="expenseDetailTotal"></p><div id="expenseDetailRows" class="expense-detail-scroll" tabindex="0" aria-label="支出流水"></div><button type="button" class="secondary" id="expenseDetailMore" hidden>显示更多流水</button></dialog>`);
 const expenseDialog=$('expenseDetailDialog');
 $('dailyScroll').insertAdjacentHTML('afterend','<div id="dailyAxisRight" class="daily-axis daily-axis-right" aria-hidden="true" hidden></div>');
 function paintExpenseDetails(){
  const {result,group,entries}=activeCategory,currency=result.currency;
  $('expenseDetailRows').innerHTML=entries.slice(0,entryLimit).map(({record:r,amount})=>`<div class="expense-detail-row"><span class="expense-detail-date"><time datetime="${e(r.date)}">${e(r.date)}</time></span><span class="expense-detail-item"><strong>${e(r.category||r.description||'未填写事项')}</strong>${r.description&&r.description!==r.category?`<small>${e(r.description)}</small>`:''}${r.account&&r.account!=='-'?`<small class="muted">账户：${e(r.account)}</small>`:''}</span><span class="expense-detail-amount"><strong>${e(money(amount,currency))}</strong>${r._overviewOriginal?'<small>'+e(money(Math.abs(r._overviewOriginal.amount),r._overviewOriginal.currency))+' · '+e(overviewFxSourceLabels[r._overviewOriginal.source])+'</small>':''}${amount<0?'<small>冲抵</small>':''}</span></div>`).join('');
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
  const parts=result.groups.filter(g=>g.amount>0),radius=76,circ=2*Math.PI*radius;let offset=0,angle=-Math.PI/2;const labels=[];
  const rings=parts.map(g=>{const length=g.share*circ,mid=angle+g.share*Math.PI;angle+=g.share*2*Math.PI;if(g.share>=.04&&labels.length<6)labels.push({g,mid,right:Math.cos(mid)>=0,y:145+Math.sin(mid)*115});const item=`<circle cx="190" cy="145" r="${radius}" fill="none" stroke="${g.color}" stroke-width="28" stroke-dasharray="${Math.max(.2,length-(parts.length===1?0:2))} ${circ-Math.max(.2,length-(parts.length===1?0:2))}" stroke-dashoffset="${-offset}" transform="rotate(-90 190 145)"><title>${e(g.tag)} · ${e(money(g.amount,currency))} · ${(g.share*100).toFixed(2)}%</title></circle>`;offset+=length;return item;}).join('');
  for(const right of [false,true]){const side=labels.filter(l=>l.right===right).sort((a,b)=>a.y-b.y);side.forEach((l,i)=>l.y=Math.max(30,l.y,i?side[i-1].y+25:0));if(side.at(-1)?.y>265){const diff=side.at(-1).y-265;side.forEach(l=>l.y-=diff);}}
  const total=money(result.positive,currency),font=Math.min(20,112/(total.length*.58));
  return `<svg viewBox="0 0 380 290" class="tag-donut" role="img" aria-label="${e(currency)} 分类分布，4%以下小项隐藏外部标注">${rings}<text x="190" y="136" text-anchor="middle" class="donut-caption">${result.negative?'正净额合计':'区间合计'}</text><text x="190" y="161" text-anchor="middle" class="donut-total" style="font-size:${font}px">${e(total)}</text>${labels.map(({g,mid,right,y})=>`<polyline points="${190+Math.cos(mid)*92},${145+Math.sin(mid)*92} ${right?285:95},${y} ${right?374:6},${y}" stroke="${g.color}" fill="none"/><text x="${right?374:6}" y="${y-5}" text-anchor="${right?'end':'start'}" class="donut-label">${e(g.tag.length>9?g.tag.slice(0,8)+"…":g.tag)} ${(g.share*100).toFixed(1)}%</text>`).join('')}</svg>`;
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
  $('tagStats').innerHTML=isAll?`<section class="currency-stat-section overview-combined"><h3>汇总 · 折合人民币</h3><p class="muted small">原币流水不变。优先按实际购汇或手工汇率，其他按交易当日 Frankfurter 公开参考汇率估算（非中行实时购汇成交价）。</p>${missing.length?'<p class="notice">所选或对比区间有 '+missing.length+' 笔缺少历史汇率，暂不显示不完整汇总。</p>':section(combined)}</section><details id="statsCurrencyBreakdown" class="finance-disclosure" ${breakdownOpen?'open':''}><summary>各币种明细</summary>${parts}</details>`:parts;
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
   const records=converted?(c==='ALL'?scope.fx.records:scope.fx.records.filter(r=>(r._overviewOriginal?.currency||r.currency)===c)):scope.records;
   const days=periodStatistics(records,{from:scope.from,to:scope.to,currency:converted?'CNY':c,meta:scope.meta,tag:scope.tag}).days;
   return sides.map(side=>({id:c+'-'+side,c,side,days,name:(custom?currencyNames[c]+' · ':'')+axisNames[side],color:custom&&keys.length>1?customInks[side][c]:dailyColors[side],dash:custom&&dual&&side==='income'}));
  });
  const rows=shownRows=dailyRows(unit,scope,chartSeries);
  legend.innerHTML=sides.map(side=>{
   const items=chartSeries.filter(s=>s.side===side);
   const heading=dual?axisNames[side]+'（'+(side==='expense'?'左轴':'右轴')+'）':axisNames[side];
   return '<div class="daily-legend-group"><strong style="color:'+axisTextColors[side]+'">'+heading+'</strong>'+items.map(s=>'<span class="daily-legend-item" style="--legend-ink:'+s.color+'"><i aria-hidden="true" class="'+(s.dash?'dashed':'solid')+'"></i>'+e(custom?currencyNames[s.c]:currencyNames[mode])+'</span>').join('')+'</div>';
  }).join('');
  $('dailyScroll').parentElement.classList.toggle('dual-axis',dual);$('dailyAxisRight').hidden=!dual;
  if(!rows.length){$('dailyChart').innerHTML='<p class="muted">当前区间暂无可绘制的收支。</p>';$('dailyAxis').innerHTML='';$('dailyAxisRight').innerHTML='';return;}
  const width=Math.max($('dailyScroll').clientWidth||320,rows.length*spacing+40),height=spacing<=12?278:spacing<=30?260:250,left=14,right=16,top=22,bottom=208;
  // Every currency on a given side shares that side's scale, including custom CNY comparisons.
  const scaleRows=rows.flatMap(r=>keys.map(c=>Object.fromEntries(sides.map(side=>[side,r[c+'-'+side]]))));
  const {steps,below,scales}=dailyScales(scaleRows,sides),levels=Array.from({length:steps+1},(_,i)=>i-below);
  const x=i=>rows.length===1?width/2:left+i*(width-left-right)/Math.max(1,rows.length-1);
  const levelY=n=>bottom-(n+below)/steps*(bottom-top),y=(v,key)=>levelY(v/scales[key]);
  const axis=(key,isRight)=>{
   const ink=axisTextColors[key],x=isRight?6:axisWidth-6,lineX=isRight?2:axisWidth-2,anchor=isRight?'start':'end';
   return `<svg width="${axisWidth}" height="${height}" aria-hidden="true"><text x="${x}" y="11" text-anchor="${anchor}" font-size="10" font-weight="700" fill="${ink}">${axisNames[key]} ${e(chartCurrency)}</text><path d="M${lineX} ${top}V${bottom}" stroke="${dailyColors[key]}" stroke-opacity=".48"/>${levels.map(n=>`<text x="${x}" y="${levelY(n)+4}" text-anchor="${anchor}" font-size="11" fill="${ink}">${compactTick(n*scales[key])}</text>`).join('')}</svg>`;
  };
  $('dailyAxis').innerHTML=axis(sides[0],false);
  $('dailyAxisRight').innerHTML=dual?axis('income',true):'';
  $('dailyChart').innerHTML=`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="收支曲线，${e(chartCurrency)}"><g>${levels.map(n=>{const yy=levelY(n);return `<line x1="${left}" x2="${width-right}" y1="${yy}" y2="${yy}" stroke="${n===0?'#d4c8c3':'#e3e7df'}" ${n===0?'':'stroke-dasharray="3 4"'}/>`;}).join('')}</g>${chartSeries.map(s=>`<polyline points="${rows.map((d,i)=>x(i)+','+y(d[s.id],s.side)).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.5" ${s.dash?'stroke-dasharray="5 3"':''}/>`).join('')}${rows.map((d,i)=>`<g role="button" tabindex="0" aria-pressed="false" data-daily-date="${d.date}" aria-label="${d.date} ${chartSeries.map(s=>e(s.name+' '+money(d[s.id],chartCurrency))).join('，')}"><rect x="${x(i)-Math.min(spacing/2,26)}" y="${top}" width="${Math.min(spacing,52)}" height="${bottom-top}" fill="transparent"/>${chartSeries.map(s=>`<circle cx="${x(i)}" cy="${y(d[s.id],s.side)}" r="3.5" fill="${s.color}"/>`).join('')}<text x="${x(i)}" y="${spacing<=30?height-8:235}" text-anchor="${spacing<=30?'start':'middle'}" ${spacing<=30?'transform="rotate('+(spacing<=12?-90:-50)+' '+x(i)+' '+(height-8)+')"':''} fill="#849080" font-size="11">${unit==='day'?d.date.slice(5):d.date}</text></g>`).join('')}</svg>`;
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
