import test from 'node:test';
import assert from 'node:assert/strict';
import {annualWindow,timeSummary} from '../annual/data.mjs';
test('excluded dates are neither work dates nor actual off days; break and coverage are explicit',()=>{
 const row=(x)=>({type:'auto',version:'a',start:'',end:'',overnight:false,breakMinutes:0,note:'',...x});
 const value=timeSummary({schema:1,days:{
  '2026-11-02':row({type:'off',leave:'excluded'}),
  '2026-11-08':row({type:'off'}),
  '2026-11-23':row({type:'work',start:'09:00',end:'19:00',breakMinutes:60}),
  '2026-11-24':row({type:'work',start:'09:00',end:'19:00'}),
  '2026-11-25':row({type:'work',start:'09:00'})
 }},annualWindow(2026,'2026-12-28'));
 assert.deepEqual([value.excluded,value.off,value.complete,value.incomplete,value.minutes,value.registeredBreakMinutes],[1,1,2,1,1140,60]);
 assert.deepEqual(value.completeCoverage,['2026-11-23','2026-11-24']);
});
