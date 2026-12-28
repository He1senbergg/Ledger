import test from 'node:test';
import assert from 'node:assert/strict';
import {periodStatistics} from '../finance/statistics.mjs';
import {dailyDetailGroups,dailyDetailMarkup} from '../finance/statistics-ui.mjs';
import {refundOverviewRecords,refundLinks} from '../finance/refunds.mjs';
import {overviewFxRecords} from '../finance/overview-fx.mjs';
import {formatMoney as money} from '../finance/chart-metrics.mjs';
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const row=(id,date,amount,extra={})=>({id,date,amount,currency:'CNY',kind:'支出',category:id,description:id,account:'测试账户',tags:['交通'],tagSource:{method:'manual'},updatedAt:date+'T12:00:00Z',...extra});
const input=[
 row('支出','2026-03-01',100),row('到账退款','2026-03-05',-120,{kind:'其它',refundOf:'支出'}),
 row('工资','2026-03-01',-600,{kind:'收入'}),row('其它','2026-03-01',-10,{kind:'其它'}),
 row('美元支出','2026-03-01',20,{currency:'USD',fxRate:7,description:'<b>长备注</b>'}),
 row('美元收入','2026-03-02',-2,{currency:'USD',fxRate:7,kind:'收入'}),
 row('删除','2026-03-01',900,{deleted:true}),row('投资','2026-03-01',900,{kind:'投资支出'}),row('跨标签','2026-03-01',40,{tags:['饮食']}),
 row('未来','2026-03-31',900),row('旧账','2025-05-01',900)
];
const r=refundLinks(input),raw=refundOverviewRecords(input,{},r),fx=refundOverviewRecords(overviewFxRecords(input).records,{},r,{convertedView:true});
const series=(c,side,{converted=c==='ALL',tag='交通'}={})=>{
 let records=converted?(c==='ALL'?fx:fx.filter(r=>(r._refundTargetCurrency||r._overviewOriginal?.currency||r.currency)===c)):raw;
 return {c,side,days:periodStatistics(records,{from:'2025-01-01',to:'2026-03-31',currency:converted?'CNY':c,tag,includeDayEntries:true}).days};
};
const groups=(s,date='2026-03-01',currency='CNY')=>dailyDetailGroups(s,date,currency,'2026-03-10');
test('支出与收入使用图表同一统计记录，退款回归原支出日，超额到账日归收入',()=>{
 const detail=groups([series('ALL','expense'),series('ALL','income')]);
 assert.deepEqual(detail.map(g=>g.total),[140,610]);
 assert.equal(detail[0].entries.length,3);assert.equal(detail[1].entries.length,2);
 assert.equal(detail[0].entries.find(e=>e.record._refundActualDate).amount,-100);
 assert.equal(groups([series('ALL','income')],'2026-03-05')[0].total,20);
 const markup=dailyDetailMarkup('2026-03-01','支出 '+money(140,'CNY')+' / 收入 '+money(610,'CNY'),detail,{escape,money});
 assert.match(markup,/到账 2026-03-05/);assert.match(markup,/冲减原支出/);assert.match(markup,/&lt;b&gt;长备注/);assert.match(markup,/工资/);
 assert.doesNotMatch(markup,/跨标签|删除|投资|<b>长备注/);
});
test('月、年、单一外币、空日期及历史截止边界',()=>{
 assert.equal(groups([series('ALL','expense')],'2026-03')[0].total,140);
 assert.equal(groups([series('ALL','income')],'2026')[0].total,644);
 assert.equal(groups([series('USD','expense')],'2026-03-01','USD')[0].total,20);
 assert.equal(groups([series('ALL','expense')],'2026-03-08')[0].entries.length,0);
 assert.equal(groups([series('ALL','expense')],'2025')[0].entries.length,0);
});
test('自选中汇总及单币同时存在时不复制流水；独立外币分组仍按人民币折算',()=>{
 const all=groups([series('ALL','expense'),series('USD','expense',{converted:true}),series('CNY','expense',{converted:true})]);
 assert.equal(all.length,1);assert.equal(all[0].total,140);assert.equal(all[0].overlap,true);
 assert.match(dailyDetailMarkup('2026-03-01','汇总',all,{escape,money}),/去重列示/);
 const split=groups([series('CNY','expense',{converted:true}),series('USD','expense',{converted:true})]);
 assert.deepEqual(split.map(s=>s.total),[0,140]);assert.equal(split.flatMap(s=>s.entries).length,3);
});
test('长区间按60笔逐批加载，保留正确汇总；空日期有明确提示',()=>{
 const records=Array.from({length:65},(_,i)=>row('测试'+i,'2026-03-01',1));
 const all=groups([{c:'CNY',side:'expense',days:periodStatistics(records,{from:'2026-03-01',to:'2026-03-31',includeDayEntries:true}).days}]);
 assert.equal(all[0].total,65);
 const html=dailyDetailMarkup('2026-03-01','支出 '+money(65,'CNY'),all,{escape,money},60);
 assert.equal((html.match(/expense-detail-row/g)||[]).length,60);assert.match(html,/剩余 5 笔/);
 assert.equal((dailyDetailMarkup('2026-03-01','支出',all,{escape,money},Infinity).match(/expense-detail-row/g)||[]).length,65);
 assert.match(dailyDetailMarkup('2026-03-08','支出',groups([series('ALL','expense')],'2026-03-08'),{escape,money}),/没有匹配流水/);
});
test('跨月退款按原支出月列示，到账月不重复计入收入',()=>{
 const rows=[row('12月原支出','2025-12-10',100),row('12月收入','2025-12-10',-300,{kind:'收入'}),row('1月回款','2026-01-02',-40,{kind:'其它',refundOf:'12月原支出'}),row('1月内部转账','2026-01-03',-99,{kind:'转账'})];
 const projected=refundOverviewRecords(rows,{},refundLinks(rows)),ds=periodStatistics(projected,{from:'2025-12-01',to:'2026-01-31',includeDayEntries:true}).days;
 const ss=['expense','income'].map(side=>({c:'CNY',side,days:ds}));
 const dec=dailyDetailGroups(ss,'2025-12','CNY','2026-01-31'),jan=dailyDetailGroups(ss,'2026-01','CNY','2026-01-31');
 assert.deepEqual(dec.map(g=>g.total),[60,300]);assert.deepEqual(jan.map(g=>g.total),[0,0]);assert.equal(dec[0].entries.find(e=>e.amount===-40).record._refundActualDate,'2026-01-02');
 assert.equal(jan.flatMap(g=>g.entries).length,0);
});
