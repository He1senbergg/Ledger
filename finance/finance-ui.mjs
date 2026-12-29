import {createInvestmentUI} from './investment-ui.mjs';
import {createStatisticsUI} from './statistics-ui.mjs';
import {combinedInvestment} from './statistics.mjs';
import {allocation,investmentSummary,tagStats,tagsOf,savingBaseline,reachMonth,kindLabel} from './finance.mjs';
import {createWealthUI} from './wealth-ui.mjs';
// The previous visible size is the minimum, even when the value needs wrapping.
export function maxFittingMetricFont(min,max,fits){
 let low=min,high=max;
 while(low<high){const mid=Math.ceil((low+high)/2);if(fits(mid))low=mid;else high=mid-1;}
 return low;
}
function formatMilestoneDuration(months){
 const years=Math.floor(months/12);
 return (years ? years+'年' : '')+months%12+'月';
}
export function milestoneDates(targets,meta,until,history) {
 const additions={};
 const realized=targets.map(target=>{
  const saved=meta['milestone:'+target];
  return typeof saved==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(saved)?saved:null;
 });
 let next=realized.indexOf(null);
 if(next<0)return {realized,additions};
 // Targets and dates are ascending. Never freeze a later date across a missing FX quote.
 for(const point of history()){
  if(point.date>until || !Number.isFinite(point.amount))break;
  while(next>=0 && point.amount>=targets[next]){
   realized[next]=additions['milestone:'+targets[next]]=point.date;
   next=realized.indexOf(null,next+1);
  }
  if(next<0)break;
 }
 return {realized,additions};
}
export function createFinanceUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money,table}=ctx;
 let baselineKey='',amountNow=null,dateNow='',lastMeta={},planningSnapshot;
 const wealth=createWealthUI($('wealth-balance'),settings=>ctx.saveMeta('wealthAssumptions',settings));
 const forecastFields={salary:'forecastSalary',provident:'forecastProvident',bonus:'forecastBonus',expense:'forecastExpense',big:'forecastBig',rate:'forecastReturn'};
 const rateFormat=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:6});
 const forecastValues=()=>Object.fromEntries(Object.entries(forecastFields).map(([key,id])=>[key,Number($(id)?.value??lastMeta.forecastAssumptions?.[key]??0)]));
 const milestones=[['50万',5e5],['100万',1e6],['200万',2e6],['500万',5e6],['1000万',1e7],['2000万',2e7],['5000万',5e7],['1亿',1e8]];
 function pie(items,total,label){
  const parts=items.filter(item=>item.amount>0);
  if(!parts.length||total<=0||items.some(item=>item.amount<0))return '<p class="muted">当前没有可绘制的资产分布，请查看金额明细。</p>';
  const gap=55;
  const width=520,height=Math.max(280,56+(parts.length-1)*gap);
  const centerX=width/2,centerY=height/2,radius=88;
  const point=value=>[centerX+radius*Math.cos(value),centerY+radius*Math.sin(value)];
  const callouts=[];
  let angle=-Math.PI/2;
  const slices=parts.map(item=>{
   const title=`<title>${e(item.name)} ${(item.share*100).toFixed(2)}% · ${e(money(item.amount))}</title>`;
   const start=angle;
   angle+=item.amount/total*Math.PI*2;
   const [x,y]=point(parts.length===1?0:(start+angle)/2);
   callouts.push({item,x,y,side:x<centerX?-1:1});
   if(parts.length===1)return `<circle cx="${centerX}" cy="${centerY}" r="${radius}" fill="${item.color}">${title}</circle>`;
   return `<path d="M${centerX},${centerY} L${point(start)} A${radius},${radius} 0 ${angle-start>Math.PI?1:0},1 ${point(angle)} Z" fill="${item.color}" stroke="white" stroke-opacity=".65" stroke-width="1.2">${title}</path>`;
  });
  let leftCount=callouts.filter(callout=>callout.side===-1).length;
  const nearVertical=callouts.filter(callout=>Math.abs(callout.x-centerX)<=radius*.25)
   .sort((a,b)=>Math.abs(a.x-centerX)-Math.abs(b.x-centerX));
  for(const callout of nearVertical){
   const imbalance=2*leftCount-callouts.length;
   if(Math.abs(imbalance)<2||callout.side!==-Math.sign(imbalance))continue;
   leftCount+=callout.side;
   callout.side*=-1;
   callout.exitY=centerY+Math.sign(callout.y-centerY)*(radius+8);
  }
  const labels=[-1,1].flatMap(side=>{
   const rows=callouts.filter(callout=>callout.side===side).sort((a,b)=>(a.exitY??a.y)-(b.exitY??b.y));
   let nextY=44;
   return rows.map(({item,x,y,exitY=y},index)=>{
    const rowY=Math.max(nextY,Math.min(exitY,height-12-gap*(rows.length-1-index)));
    nextY=rowY+gap;
    const edgeX=centerX+side*92, elbowX=centerX+side*108, endX=side===1?width-12:12;
    const anchor=side===1?'end':'start';
    const heading=`${item.name} ${(item.share*100).toFixed(2)}%`;
    const fit=item.name.length>5?' textLength="134" lengthAdjust="spacingAndGlyphs"':'';
    const start=exitY===y?`${x},${y}`:`${x},${y} ${x},${exitY}`;
    return `<polyline points="${start} ${edgeX},${exitY} ${elbowX},${rowY} ${endX},${rowY}" fill="none" stroke="${item.color}" stroke-width="1.5"/><text x="${endX}" y="${rowY-25}" text-anchor="${anchor}" fill="currentColor" font-size="16" font-weight="600"${fit}>${e(heading)}</text><text x="${endX}" y="${rowY-7}" text-anchor="${anchor}" fill="currentColor" font-size="15">${e(money(item.amount))}</text>`;
   });
  });
  return `<svg class="allocation-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${e(label)}">${slices.join('')}${labels.join('')}</svg>`;
 }
 function accounts(balances,rates){
  const a=allocation(balances,rates,true);
  const items=a.items.filter(item=>item.amount!==0||item.name==='公积金');
  $('assetAllocation').innerHTML=a.missing?'<p class="muted">等待完整期初余额或汇率后显示分布。</p>':pie(items,a.total,'资产分布');
  $('assetAllocationRows').innerHTML=items.map(i=>`<div class="allocation-row"><span><i style="background:${i.color}"></i>${i.name}</span><strong>${a.missing?'—':e(money(i.amount))}</strong><span>${a.missing?'—':(i.share*100).toFixed(2)+'%'}</span></div>`).join('');
 }
 function planning(balances,records,ledger,rates,date,accountTotal){
  const a=allocation(balances,rates);
  amountNow=accountTotal;
  $('planningCurrentBalance').textContent=amountNow===null?`截至 ${date} · 暂无可用总余额`:`当前总余额 ${money(amountNow)} · 截至 ${date}`;
  dateNow=date;lastMeta=ledger.meta||{};loadForecast(lastMeta);
  const key=date+'|'+records.map(r=>r.version).join('|');if(key!==baselineKey){baselineKey=key;const b=savingBaseline(records.filter(r=>r.date<=date),date,ledger.meta);
   $('forecastBasis').textContent=b.months.length
    ? `历史参考 · 最近 ${b.months.length} 个完整月（${b.months[0]} 至 ${b.months.at(-1)}）：月工资收入 ${money(b.salary)}（中位数），月日常开销 ${money(b.routine)}（中位数），年度旅行 / 设备预算 ${money(b.annualBig)}（月均折年）。`
    : '历史参考：暂无完整月份的账本记录。';
   for(const[id,value]of [['forecastSalary',b.salary],['forecastExpense',b.routine],['forecastBig',b.annualBig]])if(!$(id).dataset.edited)$(id).value=value;
   planningSnapshot={history:b};
  }
  const cash=Math.max(0,a.items[0].amount);
  const provident=allocation(balances.filter(b=>['公积金','补充公积金'].includes(b.account)),rates).total;
  const restricted=Math.min(cash,Math.max(0,provident));
  const positive=[cash-restricted,...a.items.slice(1).map(item=>Math.max(0,item.amount))];
  const available=positive.reduce((sum,value)=>sum+value,0);
  const today=ctx.today();
  const {realized,additions}=milestoneDates(milestones.map(([,target])=>target),lastMeta,date<today?date:today,ctx.dailyBalanceHistory);
  if(Object.keys(additions).length)ctx.saveMilestones(additions);
  planningSnapshot={...planningSnapshot,date,total:amountNow??a.total,allocation:a.items,provident:restricted,realized,
   targetWeights:available?positive.slice(0,2).map(value=>value/available*100):[0,0],
   unavailable:!balances.length?'暂无可用的账本余额。':(a.missing||amountNow===null)?'等待完整期初余额或汇率后计算财富动态平衡。':amountNow<0?'账本总余额为负，暂无法预测打平时间。':''};
  renderMilestones();
 }
 function renderMilestones(){
  const {salary,provident,bonus,expense,big,rate:annualPercent}=forecastValues();
  const income=salary+provident+bonus/12;
  const monthly=income-expense-big/12,rate=annualPercent/100;
  $('forecastMonthly').textContent=`月均税后收入 ${money(income)}（含月公积金和年终奖折月）；每月新增资产 ${money(monthly)}；年收益假设 ${rateFormat.format(annualPercent)}%。`;
  $('milestones').innerHTML=milestones.map(([name,target],index)=>{const hit=planningSnapshot?.realized[index],months=amountNow===null?null:reachMonth(amountNow,monthly,rate,target);let when='100年内未达到';if(months!==null){const d=new Date(dateNow+'T00:00:00Z');d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);when=months===0?'当前已达到':d.toISOString().slice(0,7)+'（约'+formatMilestoneDuration(months)+'）';}if(amountNow===null)when='暂无可用余额';return `<div class="milestone"><div><strong>${name}</strong><span>${hit?'首次达标 '+hit:when}</span></div><progress max="100" value="${Math.min(100,Math.max(0,(amountNow||0)/target*100))}"></progress><small>${amountNow===null?'—':((amountNow||0)/target*100).toFixed(2)+'% · 距目标 '+money(Math.max(0,target-amountNow))}</small></div>`;}).join('');
  if(planningSnapshot)wealth.render({...planningSnapshot,saved:{salary,provident,bonus,expense,big,rate:annualPercent},settings:lastMeta.wealthAssumptions,targets:milestones.map(([,target])=>target)});
 }
 for(const id of Object.values(forecastFields)){
  const field=$(id);
  if(!field)continue;
  const update=()=>{field.dataset.edited='1';renderMilestones();};
  field.addEventListener('input',update);
  field.addEventListener('change',update);
 }
 $('saveForecast').onclick=()=>{
  renderMilestones();
  return ctx.saveMeta('forecastAssumptions',forecastValues()).then(()=>ctx.toast('预测假设已保存，随账本同步。'));
 };
 let loadedForecast=false;
 function loadForecast(meta){
  if(loadedForecast||!meta.forecastAssumptions)return;
  loadedForecast=true;
  for(const[key,id]of Object.entries(forecastFields)){
   const field=$(id),value=meta.forecastAssumptions[key];
   if(field&&!field.dataset.edited&&Number.isFinite(value)){field.value=value;field.dataset.edited='1';}
  }
 }
 const investmentUI=createInvestmentUI(ctx);
 const statisticsUI=createStatisticsUI(ctx);
 return {accounts,planning,investments:(_balances,records,date)=>investmentUI.render(records,date),openSplit:investmentUI.openSplit,statistics:statisticsUI.render,pie};
}
