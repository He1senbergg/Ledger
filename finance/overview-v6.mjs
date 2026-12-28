
import {totals} from './core.mjs';
import {formatAmountAxis} from './chart-metrics.mjs';

const start = '2025-06';
const byUnit = {year:4,month:7,day:10};
const unitNames = {year:'年',month:'月',day:'日'};
const fundKinds = new Set(['理财支出','投资支出']);
const incomeKinds = new Set(['收入','其它','支出']);
const chartKinds = new Set([...fundKinds,...incomeKinds,'历史净额','国债支出']);
const monthPattern=/^\d{4}-(?:0[1-9]|1[0-2])$/;
const cent=n=>Math.round(n*100);
const sum=(rs,match)=>rs.reduce((s,r)=>s+(match(r)?cent(r.amount):0),0)/100;
function investmentReturnReason(r){
 const asset=r.investment?.asset;
 if(asset==='gold')return r.investment?.action==='sell'?'黄金赎回':'黄金回款';
 if(r.investment?.action==='dividend')return '投资分红';
 if(asset==='fund')return '股票/基金回款';
 return '投资回款';
}

export function bucketOverview(records,currency,unit='month',mode='all',chart=true) {
 const grouping=new Map();
 for(const r of records) {
  if(r.deleted || r.currency!==currency || (chart&&(r.date.slice(0,7)<start||!chartKinds.has(r.kind))))continue;
  if(chart&&mode==='invest'&&!fundKinds.has(r.kind)&&r.kind!=='国债支出'&&r.kind!=='历史净额')continue;
  if(chart&&mode==='income'&&!incomeKinds.has(r.kind)&&r.kind!=='历史净额'&&unit!=='month')continue;
  const key=r.date.slice(0,byUnit[unit]||7);
  if(!grouping.has(key))grouping.set(key,[]);
  grouping.get(key).push(r);
 }
 return [...grouping].sort(([a],[b])=>a.localeCompare(b)).map(([key,rs])=>{
  const ledgerMonths=new Map();
  const relevant=r=>mode==='invest'?fundKinds.has(r.kind)||r.kind==='国债支出':incomeKinds.has(r.kind)||fundKinds.has(r.kind)||r.kind==='国债支出';
  for(const r of rs) {
   const m=r.date.slice(0,7), o=ledgerMonths.get(m)||{legacy:false,classified:false};
   o.legacy||=r.kind==='历史净额';
   o.classified||=relevant(r);
   ledgerMonths.set(m,o);
  }
  const legacy=rs.some(r=>r.kind==='历史净额');
  const hasReal=rs.some(relevant);
  const unresolved=[...ledgerMonths.values()].some(m=>m.legacy&&!m.classified);
  return {key,month:key,...totals(rs,currency),fund:sum(rs,r=>fundKinds.has(r.kind)),bond:sum(rs,r=>r.kind==='国债支出'),fundReturnReasons:[...new Set(rs.filter(r=>fundKinds.has(r.kind)&&r.amount<0).map(investmentReturnReason))],legacy,unknownSplit:legacy&&(!hasReal||(unit==='year'&&unresolved))};
 });
}

export function rangeOverview(data,from,to) {
 if((from&&!monthPattern.test(from))||(to&&!monthPattern.test(to))||(from&&to&&from>to))return null;
 return data.filter(p=>(!from||p.key>=from)&&(!to||p.key<=to));
}

// All detail pagers share the same bounds; empty and invalid queries never
// retain a page beyond the current filtered result.
export function overviewPage(rows,page=1,size=12){
 size=Math.max(1,Math.floor(Number(size)||12));const total=rows.length,pages=Math.max(1,Math.ceil(total/size));
 page=Math.min(pages,Math.max(1,Math.floor(Number(page)||1)));const offset=(page-1)*size;
 return {rows:rows.slice(offset,offset+size),page,pages,offset,total,size};
}
const normalizeFxQuery=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/(?<=\d)[,，](?=\d)/g,'');
export function filterFxAllocationRows(rows,{from='',to='',search=''}={}){
 if(from&&to&&from>to)return null;
 const terms=normalizeFxQuery(search).trim().split(/\s+/).filter(Boolean);
 return rows.filter(x=>(!from||x.record.date>=from)&&(!to||x.record.date<=to)&&terms.every(term=>normalizeFxQuery(x.search).includes(term)));
}

const titleCase = type=>type==='income'?'Income':'Investment';
const config = {
 income:{chart:'chart',scroll:'incomeChartScroll',detail:'chartDetail',label:'每月收支',mode:'line',baseSeries:[
  {key:'income',label:'收入',color:'#238052',bar:''},
  {key:'expense',label:'日常支出',color:'#e95f64',bar:'out'},
  {key:'legacyNet',label:'历史净额',color:'#8756a0',bar:'legacy'},
 ]},
 investment:{chart:'investmentChart',scroll:'investmentChartScroll',detail:'investmentDetail',label:'投资支出',mode:'line',baseSeries:[
  {key:'fund',label:'投资净投入',color:'#203f36',bar:'investment fund'},
  {key:'bond',label:'国债净投入',color:'#8e71b5',bar:'bond'},
 ]},
};
// The legacy net series belongs to the expense (left) axis: it is not
// classified income. Scale every left-side series independently of the right.
const axesByType={
 income:[{side:'left',keys:['expense','legacyNet'],label:'支出',color:'#ae343d'},{side:'right',keys:['income'],label:'收入',color:'#238052'}],
 investment:[{side:'left',keys:['fund'],label:'投资',color:'#203f36'},{side:'right',keys:['bond'],label:'国债',color:'#8e71b5'}],
};
function axisFor(type,key){return axesByType[type].find(a=>a.keys.includes(key)).side;}
// Pick one common zero position and grid count that minimize unused
// ranges on both axes, then round each axis's step independently.
function niceOverviewStep(raw){
 const magnitude=10**Math.floor(Math.log10(Math.max(.01,raw)));
 return magnitude*([1,2,2.5,5,10].find(n=>n*magnitude>=raw-1e-10)||10);
}
export function overviewLineScales(type,points,series){
 const bounds={left:{positive:0,negative:0},right:{positive:0,negative:0}};
 for(const t of points)for(const o of series){
  const n=o.key==='legacyNet'?(t.legacy?t.legacyNet:null):t.unknownSplit?null:t[o.key];
  if(!Number.isFinite(n))continue;
  const b=bounds[axisFor(type,o.key)];
  b.positive=Math.max(b.positive,n);b.negative=Math.max(b.negative,-n);
 }
 const sides=Object.keys(bounds),hasPos=sides.some(k=>bounds[k].positive>0),hasNeg=sides.some(k=>bounds[k].negative>0);
 let best;
 for(const steps of [4,5,6])for(let below=0;below<=steps;below++){
  const above=steps-below;
  if((hasPos&&!above)||(hasNeg&&!below)||(!hasNeg&&below)||(!hasPos&&hasNeg&&above))continue;
  const scales={};let score=0;
  for(const k of sides){
   const {positive,negative}=bounds[k],span=positive+negative;
   const raw=Math.max(above?positive/above:0,below?negative/below:0);
   scales[k]=raw?niceOverviewStep(raw):1;
   if(span)score+=Math.log(Math.max(1,steps*scales[k]/span));
  }
  // Prefer fewer grid lines if the amount of unused space is identical.
  if(!best||score<best.score-1e-10)best={steps,below,scales,score};
 }
 const {steps,below,scales}=best;
 return {steps,below,scales};
}

const noteByMode = {
 independent:'投资和国债分别按各自最高绝对值缩放。国债最高柱略高于投资最高柱；柱高不代表两者金额比例。点击月份查看实际净投入。',
 shared:'投资和国债采用同一金额刻度，柱高可直接比较。柱高显示绝对金额，净赎回仍以负额显示在详情中。',
 line:'投资（含股票/基金和黄金）与国债按所选时间单位汇总净投入，两条曲线使用独立金额刻度（投资左轴、国债右轴），零线对齐，曲线高度不代表两者金额比例。只绘制有相关记录的期间，未拆分的历史期间不当作零。',
};

export function createOverviewV6({$,money,escape,table}){
 const prefix=type=>'month'+titleCase(type);
 const states = Object.keys(config).reduce((o,type)=>(o[type]={selection:{},unitState:{},points:[],unit:'month',mode:config[type].mode,spacing:55,positions:[]},o),{});
 let current={records:[],currency:'CNY',allCurrency:false};
 let monthData=[],monthPage=1,monthCurrency=null;
 function createControls(type){
  const id=prefix(type), c=config[type];
  if(!$(id+'Mode')){
   const row=document.createElement('div');row.className='lab-overview-mode-row is-line';
   row.innerHTML='<label>图形<select id="'+id+'Mode">'+(type==='income'
    ?'<option value="bar">柱形图</option><option value="line" selected>折线图</option>'
    :'<option value="independent">柱形图（独立比例）</option><option value="shared">柱形图（同一比例）</option><option value="line" selected>折线图</option>')+'</select></label>'+
    '<div id="'+id+'LineOptions" class="lab-overview-line-options" hidden><label>时间单位<select id="'+id+'Unit"><option value="year">年</option><option value="month" selected>月</option><option value="day">日</option></select></label>'+
    '<label>点间距<select id="'+id+'Spacing"><option value="110">宽松</option><option value="55" selected>标准</option><option value="30">紧凑（斜排）</option><option value="12">密集（竖排）</option></select></label></div>';
   $(c.scroll).before(row);
   const plot=document.createElement('div');plot.className='profit-plot overview-month-plot';
   const axis=document.createElement('div');axis.className='profit-axis';axis.id=id+'Axis';axis.setAttribute('aria-hidden','true');
   const axisRight=document.createElement('div');axisRight.className='profit-axis overview-axis-right';axisRight.id=id+'AxisRight';axisRight.setAttribute('aria-hidden','true');
   $(c.scroll).before(plot);plot.append(axis,$(c.scroll),axisRight);
   const legend=document.querySelector(type==='income'?'#overviewView .chart-legend':'.investment-legend');
   legend.id=id+'Legend';row.after(legend);
  }
  for(const key of ['Mode','Unit','Spacing'])$(id+key).addEventListener('change',()=>renderChart(type));
  $(c.chart).addEventListener('click',ev=>{const p=ev.target.closest('[data-month]');if(p)select(type,p.dataset.month,true);});
  $(c.chart).addEventListener('keydown',ev=>{
   if(ev.key==='Escape'){select(type,null,false);return;}
   const p=ev.target.closest('[data-month]');
   if(p&&['Enter',' '].includes(ev.key)){ev.preventDefault();select(type,p.dataset.month,true);}
  });
 }
 function createMonthlyList(){
  if(!$('overviewMonthList')){
   const original=$('monthlyTable'), d=document.createElement('details');
   d.className='finance-disclosure';d.id='overviewMonthList';
   d.innerHTML='<summary>每月收支明细</summary><div class="lab-overview-month-range"><label>起始月（含）<input id="overviewMonthsFrom" type="month"></label><label>结束月（含）<input id="overviewMonthsTo" type="month"></label><button type="button" id="overviewMonthsReset" class="secondary">全部月份</button></div><p class="muted small" id="overviewMonthsStatus" role="status"></p>';
   original.before(d);d.append(original);
   const top=document.createElement('div');top.className='investment-event-pagination detail-pager';top.id='overviewMonthPager';top.innerHTML='<button type="button" id="overviewMonthPrev" class="secondary">上一页</button><select id="overviewMonthPage" aria-label="每月收支明细页码"></select><button type="button" id="overviewMonthNext" class="secondary">下一页</button>';original.before(top);
   const bottom=document.createElement('div');bottom.className='investment-event-pagination detail-pager';bottom.id='overviewMonthPagerBottom';bottom.innerHTML='<button type="button" id="overviewMonthPrevBottom" class="secondary">上一页</button><span class="detail-pager-label" id="overviewMonthPageBottom"></span><button type="button" id="overviewMonthNextBottom" class="secondary">下一页</button>';original.after(bottom);
  }
  $('overviewMonthList').addEventListener('toggle',renderTable);
  const reset=()=>{monthPage=1;renderTable();};
  for(const input of ['overviewMonthsFrom','overviewMonthsTo'])$(input).addEventListener('change',reset);
  $('overviewMonthsReset').addEventListener('click',()=>{
   $('overviewMonthsFrom').value='';$('overviewMonthsTo').value='';reset();
  });
  const move=page=>{monthPage=page;renderTable();$('overviewMonthList').scrollIntoView({block:'start',behavior:'auto'});};
  for(const id of ['overviewMonthPrev','overviewMonthPrevBottom'])$(id).onclick=()=>move(monthPage-1);
  for(const id of ['overviewMonthNext','overviewMonthNextBottom'])$(id).onclick=()=>move(monthPage+1);
  $('overviewMonthPage').onchange=()=>move(Number($('overviewMonthPage').value));
 }
 function renderTable(){
  const details=$('overviewMonthList'), target=$('monthlyTable');
  if(!details.open){target.replaceChildren();return;}
  const left=$('overviewMonthsFrom').value, right=$('overviewMonthsTo').value,
   selected=rangeOverview(monthData,left,right), status=$('overviewMonthsStatus');
  if(!selected){status.textContent='起始月不能晚于结束月。';target.replaceChildren();$('overviewMonthPager').hidden=$('overviewMonthPagerBottom').hidden=true;return;}
  const page=overviewPage([...selected].reverse(),monthPage,12);monthPage=page.page;
  status.textContent=selected.length+' 个月 · '+(page.total?`第 ${page.offset+1}—${page.offset+page.rows.length} 月 · `:'')+'每页12个月 · 起止月均包含 · 此筛选只影响下方明细';
  $('overviewMonthPager').hidden=$('overviewMonthPagerBottom').hidden=!page.total;
  for(const id of ['overviewMonthPrev','overviewMonthPrevBottom'])$(id).disabled=page.page<=1;
  for(const id of ['overviewMonthNext','overviewMonthNextBottom'])$(id).disabled=page.page>=page.pages;
  const picker=$('overviewMonthPage');if(picker.options.length!==page.pages)picker.innerHTML=Array.from({length:page.pages},(_,i)=>`<option value="${i+1}">第 ${i+1} / ${page.pages} 页</option>`).join('');picker.value=String(page.page);$('overviewMonthPageBottom').textContent=`第 ${page.page} / ${page.pages} 页`;
  if(!selected.length){target.innerHTML='<p class="muted">所选范围内暂无记录。</p>';return;}
  const c=current.currency;
  target.innerHTML=table(['月份','收入','日常支出','日常结余','投资后剩余','投资 / 国债净投入','历史净流出（负数为净流入）'],
   page.rows.map(t=>[t.key,...['income','expense','net','netCash','investment','legacyNet'].map(k=>
    k==='legacyNet'&&!t.legacy?'—':t.unknownSplit&&k!=='legacyNet'?'—':money(k==='net'?t.income-t.expense:k==='netCash'?t.net:t[k],c))]),true);
 }
 function summary(type,t){
  const f=x=>money(x,current.currency);
  const legacy=t.legacy?' / 历史净'+(t.legacyNet<0?'流入 ':'流出 ')+f(Math.abs(t.legacyNet)):'';
  if(type==='investment'){
   const fundNote=t.fund<0?'（净收回'+(t.fundReturnReasons.length?'：'+t.fundReturnReasons.join('、'):'')+'）':'';
   const bondNote=t.bond<0?'（净收回：国债回款）':'';
   return t.key+'：'+(t.unknownSplit?'投资、国债未拆分':'投资净投入 '+f(t.fund)+fundNote+' / 国债净投入 '+f(t.bond)+bondNote+' / 合计 '+f(t.investment))+legacy;
  }
  return t.key+'：'+(t.unknownSplit?'收入与支出未拆分':'收入 '+f(t.income)+' / 支出 '+f(t.expense)+' / 日常结余 '+f(t.income-t.expense)+(states[type].unit==='month'?' / 投资与国债净投入 '+f(t.investment):''))+legacy;
 }
 function select(type,key,toggle){
  const c=config[type], d=states[type], box=$(c.detail);
  const prior=d.selection[d.unit];
  const selected=toggle&&key===prior?null:key;
  d.selection[d.unit]=selected;
  const p=d.points.find(x=>x.key===selected);
  box.hidden=!p;
  box.textContent=p?summary(type,p):'';
  for(const node of $(c.chart).querySelectorAll('[data-month]')){
   const hit=!!p&&node.dataset.month===selected;
   node.classList.toggle('selected-month',hit);
   node.setAttribute('aria-expanded',String(hit));
  }
 }
 function value(t,key){
  if(key==='legacyNet')return t.legacy?t.legacyNet:null;
  return t.unknownSplit?null:t[key];
 }
 function seriesFor(type,points,line){
  const out=[...config[type].baseSeries];
  return out.filter(s=>s.key!=='legacyNet'||points.some(t=>t.legacy));
 }
 function barGraph(type,d,host,scroll,series){
  const p=d.points,w=Math.max(720,p.length*76);
  const amount=s=>Math.max(1,...p.map(t=>Math.abs(value(t,s.key)??0)));
  const shared=Math.max(...series.map(amount));
  const scales=Object.fromEntries(series.map(s=>[s.key,d.mode==='independent'?amount(s):shared]));
  host.style.minWidth=w+'px';host.style.width='';host.classList.add('chart');host.classList.remove('lab-overview-line');
  host.innerHTML=p.map(t=>'<div class="chart-col" role="button" data-month="'+t.key+'" aria-label="'+escape(summary(type,t))+'" aria-expanded="false" tabindex="0">'+
   series.map(s=>{const n=value(t,s.key);if(n===null)return '';const col=s.key==='legacyNet'&&n<0?s.bar+' legacy-in':s.bar;
    const maxHeight=type==='income'?150:(d.mode==='independent'&&s.key==='bond'?154:140);
    return '<div class="chart-bar '+col+'" aria-hidden="true" style="height:'+Math.abs(n)/scales[s.key]*maxHeight+'px"></div>';}).join('')+
   '<span>'+t.key+'</span></div>').join('');
 }
 function lineGraph(type,d,host,scroll,series){
  const p=d.points,s=d.spacing,width=Math.max(scroll.clientWidth||320,80+Math.max(0,p.length-1)*s),
   height=s<25?325:s<50?290:255,pad=40;
  const values=p.flatMap(t=>series.map(o=>value(t,o.key)).filter(Number.isFinite));
  const {steps,below,scales}=overviewLineScales(type,p,series);
  const levels=Array.from({length:steps+1},(_,i)=>i-below);
  const x=i=>p.length===1?width/2:pad+i*(width-2*pad)/Math.max(1,p.length-1),
   levelY=n=>200-(n+below)/steps*170,y=(n,key)=>levelY(n/scales[axisFor(type,key)]);
  for(const a of axesByType[type]){
   const host=$(prefix(type)+(a.side==='right'?'AxisRight':'Axis'));
   host.style.setProperty('--axis-ink',a.color);
   host.innerHTML=values.length?`<span class="profit-axis-unit">${a.label} · ${current.currency==='CNY'?'元':escape(current.currency)}</span>${levels.map(n=>{const v=n*scales[a.side];return `<span style="--axis-y:${levelY(n)}px"${n===0?' class="profit-axis-zero"':''}>${formatAmountAxis(v)}</span>`;}).join('')}`:'';
  }
  const paths=series.map(o=>{
   const fragments=[];let parts=[];
   const flush=()=>{if(parts.length>1)fragments.push(parts.join(' '));parts=[];};
   p.forEach((t,i)=>{const n=value(t,o.key);if(n===null)flush();else parts.push(x(i)+','+y(n,o.key));});flush();
   return fragments.map(points=>'<polyline points="'+points+'" fill="none" stroke="'+o.color+'" stroke-width="2.5" '+(o.key==='legacyNet'?'stroke-dasharray="5 4"':'')+'/>').join('');
  }).join('');
  const step=p.length===1?width:Math.max(12,(width-2*pad)/(p.length-1)), labelY=229;
  const grid=values.length?levels.map(n=>'<line x1="0" x2="'+width+'" y1="'+levelY(n)+'" y2="'+levelY(n)+'" stroke="'+(n===0?'#a68d86':'#e6ddda')+'" stroke-width="'+(n===0?1.4:1)+'"/>').join(''):'';
  host.classList.remove('chart');host.classList.add('lab-overview-line');host.style.width=width+'px';host.style.minWidth='';
  host.innerHTML='<svg width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'" role="group" aria-label="'+config[type].label+'折线图">'+grid+paths+p.map((t,i)=>
   '<g tabindex="0" role="button" data-month="'+t.key+'" aria-expanded="false" aria-label="'+escape(summary(type,t))+'"><rect class="lab-overview-point-hit" x="'+(x(i)-step/2)+'" y="15" width="'+step+'" height="195" fill="transparent"/>'+
   series.map(o=>{const v=value(t,o.key);return v===null?'':'<circle cx="'+x(i)+'" cy="'+y(v,o.key)+'" r="'+(s<25?2.5:4)+'" fill="'+o.color+'"/>';}).join('')+
   '<text x="'+x(i)+'" y="'+labelY+'" text-anchor="'+(s<50?'end':'middle')+'" '+(s<50?'transform="rotate('+(s<25?-90:-50)+' '+x(i)+' '+labelY+')"':'')+'>'+t.key+'</text></g>').join('')+'</svg>';
 }
 function renderChart(type,{latest=false}={}){
  const c=config[type], d=states[type], id=prefix(type), scroll=$(c.scroll), host=$(c.chart);
  const nextMode=$(id+'Mode').value,line=nextMode==='line',nextUnit=line?$(id+'Unit').value:'month',spacing=Number($(id+'Spacing').value)||55;
  const preserve=Math.abs(scroll.scrollWidth-scroll.clientWidth-scroll.scrollLeft)>6 && !latest;
  const oldScroll=scroll.scrollLeft,oldPoints=d.points,oldPosition=d.positions;
  if(preserve&&oldPoints.length){
   const nth=oldPosition.findIndex(x=>x>=oldScroll);
   if(nth>=0)d.unitState[d.unit]={key:oldPoints[nth].key,offset:oldPosition[nth]-oldScroll};
  }else if(!latest)delete d.unitState[d.unit];
  d.mode=nextMode;d.unit=nextUnit;d.spacing=spacing;d.points=bucketOverview(current.records,current.currency,nextUnit,line?(type==='investment'?'invest':'income'):'all',line);
  if(!line)d.points=d.points.filter(p=>p.key>=start);
  $(id+'LineOptions').hidden=!line;
  $(id+'Mode').closest('.lab-overview-mode-row').classList.toggle('is-line',line);
  const series=seriesFor(type,d.points,line);
  const plot=scroll.parentElement, axis=$(id+'Axis'),axisRight=$(id+'AxisRight'),legend=$(id+'Legend');
  const withAxis=line&&d.points.some(t=>series.some(s=>Number.isFinite(value(t,s.key))));
  plot.classList.toggle('with-profit-axis',withAxis);if(!withAxis){axis.replaceChildren();axisRight.replaceChildren();}
  const barColors={income:'#dfb4a8',expense:'#98594c',legacyNet:'#a47ab8',fund:'#202020',bond:'#7950a6'};
  legend.innerHTML=series.map(s=>`<span style="color:${line?s.color:barColors[s.key]}">● ${escape(s.label)}${line?(axisFor(type,s.key)==='left'?'（左轴）':'（右轴）'):s.key==='bond'&&d.mode==='independent'?'（独立比例）':''}</span>`).join('');
  if(type==='investment'){
   const note=$('monthInvestmentScaleNote')||document.querySelector('#labHelpInvestInputs p');
   if(note)note.textContent=noteByMode[d.mode];
  }else $('chartRange').textContent=start+' 起 · '+d.points.length+' 个有记录的'+unitNames[d.unit]+'度区间 · 左侧较早，右侧最新 · 点击查看金额'+(line?' · 支出左轴、收入右轴，独立比例；曲线高度不可直接比较。历史净额（如有）沿用左轴。':'');
  if(d.points.length){
   if(line)lineGraph(type,d,host,scroll,series);
   else barGraph(type,d,host,scroll,series);
  }else{
   host.classList.remove('chart','lab-overview-line');host.style.width='';host.style.minWidth='';
   host.innerHTML='<p class="muted lab-overview-empty">当前币种暂无可绘制的'+(type==='investment'?'投资/国债':'收支')+'记录。</p>';
  }
  const first=scroll.getBoundingClientRect().left;
  d.positions=[...host.querySelectorAll('[data-month]')].map(n=>n.getBoundingClientRect().left-first+scroll.scrollLeft);
  const anchor=d.unitState[d.unit], i=anchor?d.points.findIndex(p=>p.key===anchor.key):-1;
  scroll.scrollLeft=latest||i<0?scroll.scrollWidth:d.positions[i]-anchor.offset;
  select(type,d.selection[d.unit],false);
 }
 for(const type of Object.keys(config)){
  createControls(type);let lastWidth=0,frame;const plot=$(config[type].scroll).parentElement;
  new ResizeObserver(()=>{const width=plot.clientWidth;if(!width||width===lastWidth)return;lastWidth=width;cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(states[type].mode==='line')renderChart(type);});}).observe(plot);
 }
 document.addEventListener('click',ev=>{
  const target=ev.target;
  if(!(target instanceof Element)||$('overviewView').hidden||
   target.closest('[data-month], [role="button"], button, input, select, textarea, summary, label, a, #chartDetail, #investmentDetail, .lab-overview-mode-row, dialog'))return;
  for(const type of Object.keys(config)){
   const d=states[type];
   if(d.mode==='line'&&d.selection[d.unit])select(type,null,false);
  }
 });
 createMonthlyList();
 return {render(records,currency,{allCurrency=false,latest=false,missing=0}={}){
  if(monthCurrency!==currency){monthPage=1;monthCurrency=currency;}
  current={records,currency,allCurrency};
  $('overviewCurrencyNote').textContent=allCurrency?(missing?'有 '+missing+' 笔外币流水缺少历史汇率，暂不显示不完整的人民币汇总。':'全部币种按实际购汇／手工汇率或交易日或此前最近归档发布日的参考汇率（归档不可用时为公开备选）折合人民币 CNY。每月图保留完整历史。'):'当前统计币种：'+currency;
  for(const type of Object.keys(config))renderChart(type,{latest});
  monthData=bucketOverview(records,currency,'month','all',false);
  renderTable();
 }};
}
