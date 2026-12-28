import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {overviewPage,filterFxAllocationRows} from '../finance/overview-v6.mjs';

test('monthly detail pages show 12 months and clamp when filters reduce results',()=>{
 const rows=Array.from({length:76},(_,i)=>i);assert.deepEqual(overviewPage(rows,1,12).rows,rows.slice(0,12));
 assert.deepEqual(overviewPage(rows,7,12).rows,[72,73,74,75]);assert.equal(overviewPage(rows.slice(0,2),7,12).page,1);assert.equal(overviewPage([],9,12).pages,1);
});
test('purchase allocation queries match currency, purchase dates and four-digit separators',()=>{
 const rows=[{record:{date:'2026-04-04'},search:'USD 2026-03-01 1,0000.00 礼品卡'},{record:{date:'2026-05-04'},search:'JPY 2026-04-01 5000 交通'}];
 assert.deepEqual(filterFxAllocationRows(rows,{search:'usd 10000.00'}),[rows[0]]);
 assert.deepEqual(filterFxAllocationRows(rows,{search:'2026-04-01 交通'}),[rows[1]]);
 assert.deepEqual(filterFxAllocationRows(rows,{from:'2026-05-04',to:'2026-05-04'}),[rows[1]]);
 assert.equal(filterFxAllocationRows(rows,{from:'2026-07-01',to:'2026-05-04'}),null);
 const many=Array.from({length:123},(_,i)=>i);assert.equal(overviewPage(many,2,100).rows.length,23);
});
test('investment events explanation is hidden and available to the independent help trigger',()=>{
 const html=readFileSync(new URL('../finance/index.html',import.meta.url),'utf8');
 assert.match(html,/data-lab-help="labHelpInvestmentEvents"/);assert.match(html,/id="labHelpInvestmentEvents" class="lab-help-source" hidden/);assert.equal((html.match(/全量投资流水，每页100笔/g)||[]).length,1);
});
