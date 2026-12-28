import test from 'node:test';
import assert from 'node:assert/strict';
import {fxChartPoints,fxChartScale,fxChartSegments} from '../finance/statistics-ui.mjs';
const values=(USD,JPY)=>({USD,JPY,GBP:8.7,HKD:.88,EUR:7.8});
const first='2025-12-30',last='2026-01-05';
const archive={start:first,asOf:last,rates:{
 [first]:{sourceDate:first,values:values(7,.045)},
 '2025-12-31':{sourceDate:'2025-12-31',values:values(6.96,.044)},
 '2026-01-01':{sourceDate:'2025-12-31',values:values(6.96,.044)},
 '2026-01-02':{sourceDate:'2025-12-31',values:values(6.96,.044)},
 // deliberately missing calendar date 01-03
 '2026-01-04':{sourceDate:'2025-12-31',values:values(6.96,.044)},
 [last]:{sourceDate:last,values:values(7.01,.0435)}
}};
test('calendar holiday carry preserves source date; dashed until actual publication resumes',()=>{
 const points=fxChartPoints(archive,{from:first,to:last,unit:'day',series:['USD']});
 assert.equal(points.length,7);
 assert.deepEqual(points.map(p=>p.observed),[true,true,false,false,false,false,true]);
 assert.deepEqual(points.map(p=>p.sourceDate),[first,'2025-12-31','2025-12-31','2025-12-31','2025-12-31','2025-12-31',last]);
 assert.deepEqual(fxChartSegments(points).map(s=>s.dashed),[false,true,true,true,true,true]);
});
test('month and year take last in-range value not later or future rates',()=>{
 for(const unit of ['month','year']){
  const points=fxChartPoints(archive,{from:first,to:'2026-01-03',unit,series:['USD','JPY']});
  assert.equal(points.length,2);
  assert.equal(points[1].date,'2026-01-03');
  assert.equal(points[1].sourceDate,'2025-12-31');
  assert.equal(points[1].raw.JPY,.044);
  assert.equal(points[1].observed,false);
 }
});
test('range and normalization share first selected day across currencies',()=>{
 const p=fxChartPoints(archive,{from:'2025-12-31',to:last,unit:'day',series:['USD','JPY'],metric:'change'});
 assert.deepEqual(p[0].values,{USD:0,JPY:0});
 assert.ok(Math.abs(p.at(-1).values.USD-(7.01/6.96-1)*100)<1e-8);
 assert.ok(Math.abs(p.at(-1).values.JPY-(.0435/.044-1)*100)<1e-8);
 assert.equal(p.at(-1).raw.USD,7.01);
 assert.deepEqual(fxChartPoints(archive,{from:last,to:first,series:['USD']}),[]);
 assert.deepEqual(fxChartPoints(archive,{from:first,to:last,series:[]}),[]);
 assert.equal(fxChartPoints(archive,{from:first,to:'2026-01-31',unit:'day',series:['USD']}).at(-1).date,last);
});
test('small JPY rate and constant curve use finite local scale; change includes zero',()=>{
 for(const sample of [[.041342,.04128],[.041342],[.0000001,.00000012]]){
  const s=fxChartScale(sample);
  assert.ok(s.max>s.min&&s.ticks.length>=2);
  assert.ok(s.min>=0&&s.min<=Math.min(...sample)&&s.max>=Math.max(...sample));
 }
 assert.ok(fxChartScale([2,4],'change').min<=0);
 assert.ok(fxChartScale([-2,-4],'change').max>=0);
});

test('history dialog currency selection never overwrites the explicit metric choice',async()=>{
 const {createFxHistoryDialog}=await import('../finance/statistics-ui.mjs');
 const {installFxArchive}=await import('../finance/overview-fx.mjs');
 const original={document:globalThis.document,ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
 const nodes=new Map();
 function node(id){
  if(nodes.has(id))return nodes.get(id);
  const el={value:'',children:[],dataset:{},attributes:{},hidden:false,open:false,innerHTML:'',clientWidth:320,scrollLeft:0,scrollWidth:320,
   setAttribute(k,v){this.attributes[k]=v},classList:{add(){},remove(){}},querySelectorAll(){return []},replaceChildren(){},
   showModal(){this.open=true},close(){this.open=false;this.closeHandler?.()},addEventListener(k,f){if(k==='close')this.closeHandler=f}};
  nodes.set(id,el);return el;
 }
 const button=(key,value)=>({dataset:{[key]:value},attributes:{},setAttribute(k,v){this.attributes[k]=v}});
 node('fxHistoryMetric').children=['rate','change'].map(x=>button('fxMetric',x));
 node('fxHistoryChoices').children=['USD','JPY','EUR','GBP','HKD'].map(x=>button('fxCurrency',x));
 node('fxHistoryMode').value='USD';node('fxHistoryUnit').value='day';node('fxHistorySpacing').value='55';
 globalThis.document={body:{insertAdjacentHTML(){}},getElementById:node};
 globalThis.ResizeObserver=class{observe(){}};
 globalThis.requestAnimationFrame=f=>{f();return 1;};
 try{
  installFxArchive({schema:1,base:'CNY',source:'Frankfurter / CFETS',currencies:['USD','JPY','GBP','HKD','EUR'],...archive});
  const dialog=createFxHistoryDialog({escape:String,today:()=>last});
  dialog.open();
  const selectMode=v=>{node('fxHistoryMode').value=v;node('fxHistoryMode').onchange();};
  const selectMetric=v=>{const b=node('fxHistoryMetric').children.find(x=>x.dataset.fxMetric===v);node('fxHistoryMetric').onclick({target:{closest:()=>b}});};
  const expectMetric=v=>{
   assert.match(node('fxHistoryAxis').innerHTML,v==='rate'?/元 \/ 1外币/:/>%<\//);
   assert.match(node('fxHistoryChart').innerHTML,v==='rate'?/每一单位外币折合人民币/:/相对于起始日的涨跌幅/);
   assert.equal(node('fxHistoryMetric').children.find(x=>x.dataset.fxMetric===v).attributes['aria-pressed'],'true');
  };
  selectMetric('rate');for(const mode of ['JPY','multi','custom','EUR']){selectMode(mode);expectMetric('rate');}
  selectMetric('change');for(const mode of ['USD','custom','multi','GBP']){selectMode(mode);expectMetric('change');}
  node('fxHistoryDialog').close();dialog.open();expectMetric('change');
 }finally{
  installFxArchive(null);
  for(const [key,value] of Object.entries(original)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
 }
});
