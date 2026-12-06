import {createInvestmentUI} from './investment-ui.mjs';
import {createStatisticsUI} from './statistics-ui.mjs';
import {combinedInvestment} from './statistics.mjs';
import {allocation,investmentSummary,tagStats,tagsOf,savingBaseline,reachMonth,kindLabel} from './finance.mjs';
import {createWealthUI} from './wealth-ui.mjs';
function formatMilestoneDuration(months){
 const years=Math.floor(months/12);
 return (years ? years+'年' : '')+months%12+'月';
}
export function createFinanceUI(ctx){
 const $=id=>document.getElementById(id),{escape:e,money,table}=ctx;
 let baselineKey='',amountNow=null,dateNow='',lastMeta={},planningSnapshot;
 const wealth=createWealthUI($('wealth-balance'),settings=>ctx.saveMeta('wealthAssumptions',settings));
 const forecastFields={salary:'forecastSalary',provident:'forecastProvident',bonus:'forecastBonus',expense:'forecastExpense',big:'forecastBig',rate:'forecastReturn'};
 const rateFormat=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:6});
 const forecastValues=()=>Object.fromEntries(Object.entries(forecastFields).map(([key,id])=>[key,Number($(id)?.value??lastMeta.forecastAssumptions?.[key]??0)]));
 const colors=['#466c59','#d2a44d','#8e71b5','#e48064','#5f91b3','#8ba762','#bc7c9e','#879390'];
 function pie(items,total,label){
  if(!items.length||total<=0||items.some(i=>i.amount<0))return '<p class="muted">当前没有可绘制的正余额；负值请查看明细。</p>';
  let angle=-Math.PI/2;const parts=items.filter(i=>i.amount>0),labels=[];
  const paths=parts.map((v,index)=>{const a=angle,b=angle+v.amount/total*Math.PI*2;angle=b;const x=t=>250+Math.cos(t)*102,y=t=>155+Math.sin(t)*102,mid=(a+b)/2,right=Math.cos(mid)>=0;labels.push({v,index,mid,right,y:155+Math.sin(mid)*130});return b-a>Math.PI*2-.001?`<circle cx="250" cy="155" r="102" fill="${v.color||colors[index%colors.length]}"/>`:`<path d="M250,155 L${x(a)},${y(a)} A102,102 0 ${b-a>Math.PI?1:0},1 ${x(b)},${y(b)} Z" fill="${v.color||colors[index%colors.length]}" stroke="white" stroke-width="2"/>`;});
  for(const right of [false,true]){const side=labels.filter(l=>l.right===right).sort((a,b)=>a.y-b.y);side.forEach((l,i)=>l.y=Math.max(35,Math.min(263,l.y),i?side[i-1].y+46:0));if(side.at(-1)?.y>273){const shift=side.at(-1).y-273;side.forEach(l=>l.y-=shift);}}
  const mobileLabels=labels.map(({v,mid,index})=>{const slot=index===0?{x:487,y:60,anchor:'end'}:index===1?{x:250,y:350,anchor:'middle'}:{x:13,y:60,anchor:'start'};const x1=250+Math.cos(mid)*93,y1=175+Math.sin(mid)*93;return `<polyline points="${index===1?`${x1},${y1} 140,292 140,364 360,364`:`${x1},${y1} ${index===0?385:115},${slot.y+9} ${slot.x},${slot.y+9}`}" fill="none" stroke="${v.color||'#81917a'}"/><text x="${slot.x}" y="${slot.y-29}" text-anchor="${slot.anchor}" class="pie-name">${e(v.name)} ${(v.amount/total*100).toFixed(2)}%</text><text x="${slot.x}" y="${slot.y-3}" text-anchor="${slot.anchor}" class="pie-money">${e(money(v.amount))}</text>`;}).join('');
  const mobile=`<svg class="allocation-svg pie-mobile" viewBox="0 0 500 390" role="img" aria-label="${e(label)}"><g transform="translate(0 20)">${paths.join('')}</g>${mobileLabels}</svg>`;
  return mobile+`<svg class="allocation-svg pie-desktop" viewBox="0 0 500 310" role="img" aria-label="${e(label)}">${paths.join('')}${labels.map(({v,mid,right,y})=>{const x1=250+Math.cos(mid)*95,y1=155+Math.sin(mid)*95,x2=right?372:128,x3=right?487:13,anchor=right?'end':'start';return `<polyline points="${x1},${y1} ${x2},${y} ${x3},${y}" fill="none" stroke="${v.color||'#81917a'}"/><text x="${x3}" y="${y-18}" text-anchor="${anchor}" class="pie-name">${e(v.name)} ${(v.amount/total*100).toFixed(2)}%</text><text x="${x3}" y="${y-4}" text-anchor="${anchor}" class="pie-money">${e(money(v.amount))}</text>`;}).join('')}</svg>`;
 }
 function accounts(balances,rates){
  const a=allocation(balances,rates);$('assetAllocation').innerHTML=a.missing?'<p class="muted">等待完整汇率后显示分布。</p>':pie(a.items,a.total,'现金存款、国债、投资分布');
  $('assetAllocationRows').innerHTML=a.items.map(i=>`<div class="allocation-row"><span><i style="background:${i.color}"></i>${i.name}</span><strong>${a.missing?'—':e(money(i.amount))}</strong><span>${a.missing?'—':(i.share*100).toFixed(2)+'%'}</span></div>`).join('');
 }
 function planning(balances,records,ledger,rates,date){
  const a=allocation(balances,rates);
  amountNow=!balances.length||a.missing?null:a.total;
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
  planningSnapshot={...planningSnapshot,date,total:a.total,allocation:a.items,provident:restricted,
   targetWeights:available?positive.slice(0,2).map(value=>value/available*100):[0,0],
   unavailable:!balances.length?'暂无可用的账本余额。':a.missing?'等待完整汇率后计算财富动态平衡。':a.total<0?'账本总余额为负，暂无法预测打平时间。':''};
  renderMilestones();
 }
 function renderMilestones(){
  const {salary,provident,bonus,expense,big,rate:annualPercent}=forecastValues();
  const income=salary+provident+bonus/12;
  const monthly=income-expense-big/12,rate=annualPercent/100;
  const amounts=[['50万',5e5],['100万',1e6],['200万',2e6],['500万',5e6],['1000万',1e7],['2000万',2e7],['5000万',5e7],['1亿',1e8]];
  $('forecastMonthly').textContent=`月均税后收入 ${money(income)}（含月公积金和年终奖折月）；每月新增资产 ${money(monthly)}；年收益假设 ${rateFormat.format(annualPercent)}%。`;
  const points=(ctx.history?.()||[]).filter(p=>p.date<=dateNow);
  const realized=amounts.map(([,target])=>points.find(p=>p.amount!==null&&p.amount>=target)?.date);
  $('milestones').innerHTML=amounts.map(([name,target],index)=>{const hit=realized[index],months=amountNow===null?null:reachMonth(amountNow,monthly,rate,target);let when='100年内未达到';if(months!==null){const d=new Date(dateNow+'T00:00:00Z');d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);when=months===0?'当前已达到':d.toISOString().slice(0,7)+'（约'+formatMilestoneDuration(months)+'）';}if(amountNow===null)when='暂无可用余额';return `<div class="milestone"><div><strong>${name}</strong><span>${hit?'最早记录达标 '+hit:when}</span></div><progress max="100" value="${Math.min(100,Math.max(0,(amountNow||0)/target*100))}"></progress><small>${amountNow===null?'—':((amountNow||0)/target*100).toFixed(2)+'% · 距目标 '+money(Math.max(0,target-amountNow))}</small></div>`;}).join('');
  if(planningSnapshot)wealth.render({...planningSnapshot,saved:{salary,provident,bonus,expense,big,rate:annualPercent},settings:lastMeta.wealthAssumptions,targets:amounts.map(([,target])=>target),realized});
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
