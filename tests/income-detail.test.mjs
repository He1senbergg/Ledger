import test from 'node:test';
import assert from 'node:assert/strict';
import {categoryDetailAttributes,categoryDetailData,categoryDetailRows,createStatisticsUI} from '../finance/statistics-ui.mjs';
import {periodStatistics} from '../finance/statistics.mjs';
import {overviewFxRecords} from '../finance/overview-fx.mjs';
import {refundLinks,refundOverviewRecords} from '../finance/refunds.mjs';
import {formatMoney as money} from '../finance/chart-metrics.mjs';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const range={from:'2026-03-01',to:'2026-03-31',side:'income',includeEntries:true};
const tag='测试收入';
const row=(id,date,amount,extra={})=>({id,date,amount,currency:'CNY',kind:'收入',category:id,description:id,account:'测试账户',tags:[tag],tagSource:{method:'manual'},updatedAt:date+'T12:00:00Z',...extra});
const records=[
 row('人民币工资','2026-03-01',-12345.67),
 row('美元其它','2026-03-03',-20,{currency:'USD',kind:'其它',fxRate:7,description:'备注 <b> 不应渲染成标记 '+ '长文本'.repeat(30),orderAt:'2026-03-03T08:00:00Z'}),
 row('美元其他','2026-03-03',-5,{currency:'USD',kind:'其他',fxRate:7.2,orderAt:'2026-03-03T09:00:00Z'}),
 row('冲抵','2026-03-02',5),
 row('前期','2026-02-10',-500),
 row('已删除','2026-03-08',-999,{deleted:true}),
 row('待分类','2026-03-04',-1,{tags:[]}),
 row('原支出','2026-02-28',20,{kind:'支出',tags:['交通']}),
 row('超额回款','2026-03-04',-50,{kind:'其它',refundOf:'原支出'}),
 row('本期支出','2026-03-06',100,{kind:'支出',tags:['交通']}),
];
const resolution=refundLinks(records),raw=refundOverviewRecords(records,{},resolution),converted=overviewFxRecords(records),fx={...converted,records:refundOverviewRecords(converted.records,{},resolution,{convertedView:true}),missing:refundOverviewRecords(converted.missing,{},resolution,{convertedView:true})};
const stats=(records,currency,scope,side='income')=>({...periodStatistics(records,{...range,currency,side}),currency,scope,side});
const results=new Map([['CNY',stats(raw,'CNY')],['USD',stats(raw,'USD')],['ALL',stats(fx.records,'CNY','ALL')]]);

test('income groups use the same statistical rows in ALL/native currency views',()=>{
 const all=categoryDetailData(results,'ALL',tag,'income'),cny=categoryDetailData(results,'CNY',tag,'income'),usd=categoryDetailData(results,'USD',tag,'income');
 assert.equal(all.group.amount,12546.67);assert.equal(cny.group.amount,12370.67);assert.equal(usd.group.amount,25);
 assert.equal(all.group.count,5);assert.equal(cny.group.count,3);assert.equal(usd.group.count,2);
 assert.deepEqual(all.entries.map(e=>e.amount),[30,36,140,-5,12345.67]);
 assert.deepEqual(usd.entries.map(e=>e.record.id),['美元其他','美元其它']);
 assert.equal(all.entries[0].record._refundExcess,true);
 assert.equal(all.entries.some(e=>['前期','已删除','本期支出','原支出'].includes(e.record.id)),false);
 assert.equal(categoryDetailData(results,'ALL',tag,'expense'),null);
 assert.equal(categoryDetailData(results,'ALL','不存在','income'),null);
 assert.equal(categoryDetailData(results,'ALL','待分类','income').group.amount,1);
});
test('income drill-down buttons are scope-specific and use existing escaped rows, totals and FX context',()=>{
 for(const scope of ['ALL','CNY','USD']){
  const d=categoryDetailData(results,scope,tag,'income'),attributes=categoryDetailAttributes(d.group,d.result,escape);
  assert.match(attributes,new RegExp('data-income-currency="'+scope+'"'));
  assert.match(attributes,/data-income-group="测试收入"/);
  assert.match(attributes,new RegExp('查看 '+d.group.count+' 笔收入流水'));
 }
 const d=categoryDetailData(results,'ALL',tag,'income');
 const markup=categoryDetailRows(d,{escape,money});
 assert.equal((markup.match(/class="expense-detail-row"/g)||[]).length,5);
 assert.match(markup,/关联回款超出剩余待冲减金额的部分，计入实际到账日收入/);
 assert.match(markup,/流水实际汇率/);assert.match(markup,/冲抵收入/);
 assert.ok(markup.includes(escape(money(140,'CNY'))));assert.ok(markup.includes(escape(money(20,'USD'))));
 assert.ok(markup.includes(escape(money(12345.67,'CNY'))));
 assert.ok(markup.includes('&lt;b&gt;'));assert.ok(!markup.includes('备注 <b>'));
 const native=categoryDetailRows(categoryDetailData(results,'USD',tag,'income'),{escape,money});
 assert.ok(native.includes(escape(money(20,'USD'))));assert.ok(!native.includes('流水实际汇率'));
 const expenses=new Map([['CNY',stats(raw,'CNY',undefined,'expense')]]),detail=categoryDetailData(expenses,'CNY','交通','expense');
 assert.match(categoryDetailAttributes(detail.group,detail.result,escape),/data-expense-group="交通"/);
 assert.equal(categoryDetailRows(detail,{escape,money}).includes('冲抵收入'),false);
 assert.equal(categoryDetailAttributes({count:0},d.result,escape),'');
});
test('long income categories keep all entries but the dialog shows 60 at a time',()=>{
 const r=Array.from({length:65},(_,i)=>row('收入 '+i,'2026-03-05',-1));
 const d=categoryDetailData(new Map([['CNY',stats(r,'CNY')]]),'CNY',tag,'income');
 assert.equal(d.entries.length,65);
 assert.equal((categoryDetailRows(d,{escape,money}).match(/class="expense-detail-row"/g)||[]).length,60);
 assert.equal((categoryDetailRows(d,{escape,money},120).match(/class="expense-detail-row"/g)||[]).length,65);
});

// A lightweight DOM harness exercises createStatisticsUI's actual render,
// delegated category-button click, and close callbacks. Browser layout and
// native dialog history are additionally checked in the integrated preview.
function mockDom(){
 const map=new Map();
 class Element{
  constructor(id=''){this.id=id;this.value='';this.hidden=false;this.open=false;this.children=[];this.dataset={};this.handlers={};this.attrs={};this.clientWidth=320;this.scrollWidth=320;this.scrollTop=0;this.classList={add(){},remove(){},toggle(){}};this.parentElement={classList:this.classList};this._html='';}
  set innerHTML(html){this._html=html;for(const m of html.matchAll(/\bid="([^"]+)"/g))if(!map.has(m[1]))map.set(m[1],new Element(m[1]));}
  get innerHTML(){return this._html;}
  insertAdjacentHTML(where,html){this.innerHTML=this.innerHTML+html;}
  replaceChildren(){this.innerHTML='';this.children=[];}
  querySelector(){return null;}
  querySelectorAll(){return [];}
  addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
  emit(name,event={}){for(const fn of this.handlers[name]||[])fn(event);}
  setAttribute(name,value){this.attrs[name]=String(value);}
  getAttribute(name){return this.attrs[name]??null;}
  showModal(){this.open=true;}
  close(){this.open=false;this.emit('close');}
 }
 const get=id=>{if(!map.has(id))map.set(id,new Element(id));return map.get(id);};
 const document={body:new Element('body'),getElementById:get,addEventListener(){},activeElement:null};
 const globals={document,ResizeObserver:class{observe(){}disconnect(){}},matchMedia:()=>({matches:false,addEventListener(){}}),requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame(){}};
 const previous=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]));Object.assign(globalThis,globals);
 const button=(side,scope,group)=>{
  const expected='data-'+side+'-group="'+escape(group)+'" data-'+side+'-currency="'+scope+'"';
  assert.ok(get('tagStats').innerHTML.includes(expected),'actual category button markup not rendered: '+expected);
  const target={hasAttribute:name=>name==='data-'+side+'-group',dataset:{[side+'Group']:group,[side+'Currency']:scope},closest(selector){return selector.includes('data-'+side+'-group')?this:null;}};
  get('tagStats').emit('click',{target});
 };
 return {get,button,restore(){for(const [key,val]of Object.entries(previous))if(val===undefined)delete globalThis[key];else globalThis[key]=val;}};
}

test('actual statistics renderer opens income detail from combined and foreign category buttons, then resets to expense',()=>{
 const dom=mockDom();
 try{
  const $=dom.get;
  for(const [id,value] of Object.entries({statsFrom:range.from,statsTo:range.to,statsCurrency:'ALL',statsSide:'income',statsTag:'',dailyCurrency:'ALL',dailyMode:'expense',dailyUnit:'day',dailySpacing:'55'}))$(id).value=value;
  const ui=createStatisticsUI({escape,money,table:()=>'',today:()=>range.to,renderOverview(){}});
  ui.render(raw,{},fx);
  const dialog=$('expenseDetailDialog');
  dom.button('income','ALL',tag);
  assert.equal(dialog.open,true);
  assert.equal($('expenseDetailTitle').textContent,tag+' · 收入流水');
  assert.equal($('expenseDetailTotal').textContent,'净收入 '+money(12546.67,'CNY'));
  assert.match($('expenseDetailScope').textContent,/CNY · 5 笔/);
  assert.equal($('closeExpenseDetail').getAttribute('aria-label'),'关闭收入明细');
  assert.equal($('expenseDetailRows').getAttribute('aria-label'),'收入流水');
  $('closeExpenseDetail').onclick();assert.equal(dialog.open,false);assert.equal($('expenseDetailRows').innerHTML,'');
  dom.button('income','USD',tag);assert.equal($('expenseDetailTotal').textContent,'净收入 '+money(25,'USD'));assert.match($('expenseDetailScope').textContent,/USD · 2 笔/);
  $('closeExpenseDetail').onclick();
  $('statsCurrency').value='CNY';ui.render(raw,{},fx);dom.button('income','CNY',tag);assert.equal($('expenseDetailTotal').textContent,'净收入 '+money(12370.67,'CNY'));$('closeExpenseDetail').onclick();
  $('statsSide').value='expense';ui.render(raw,{},fx);dom.button('expense','CNY','交通');assert.equal($('expenseDetailTitle').textContent,'交通 · 支出流水');assert.equal($('expenseDetailTotal').textContent,'净支出 '+money(100,'CNY'));assert.equal($('closeExpenseDetail').getAttribute('aria-label'),'关闭支出明细');$('closeExpenseDetail').onclick();
 }finally{dom.restore();}
});
