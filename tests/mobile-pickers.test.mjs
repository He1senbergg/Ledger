import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarDays,daysInMonth,shiftMonth} from '../finance/mobile-pickers.mjs';

test('date grid uses Monday start and leap-year lengths',()=>{
 assert.equal(calendarDays(2026,12)[0],null);
 assert.equal(calendarDays(2026,12)[1],'2026-12-01');
 assert.equal(calendarDays(2026,12).at(-1),'2026-12-31');
 assert.equal(daysInMonth(2024,2),29);
 assert.equal(daysInMonth(1900,2),28);
 assert.equal(daysInMonth(2000,2),29);
});
test('month navigation crosses years, preserving legal calendar bounds',()=>{
 assert.deepEqual(shiftMonth(2026,12,1),[2027,1]);
 assert.deepEqual(shiftMonth(2026,1,-1),[2025,12]);
 assert.deepEqual(shiftMonth(1,1,-1),[1,1]);
 assert.deepEqual(shiftMonth(9999,12,1),[9999,12]);
});
