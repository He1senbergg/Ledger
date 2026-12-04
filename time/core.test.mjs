import {test} from 'node:test';import assert from 'node:assert/strict';import {duration,stats,plan,validate,checkoutToday} from './core.mjs';
test('基准、跨日与休息扣除',()=>{assert.equal(duration({start:'08:30',end:'18:30'}),600);assert.equal(duration({start:'20:00',end:'06:30',overnight:true,breakMinutes:30}),600);assert.throws(()=>duration({start:'20:00',end:'06:30'}));});
test('按应出勤日计算、未登记不隐藏、休息日加班',()=>{const db={days:{'2026-11-03':{start:'08:30',end:'20:30'},'2026-11-01':{start:'10:00',end:'12:00'}}};const s=stats(db,'2026-11','2026-11-03');assert.equal(s.total,840);assert.equal(s.count,2);assert.equal(s.average,420);assert.equal(s.balance,-360);assert.equal(s.missing,1);});
test('结余抵扣、欠时补足及零工时下限',()=>{assert.equal(plan(120,2,'08:30').end,'17:30');assert.equal(plan(-120,2,'08:30').end,'19:30');assert.equal(plan(6000,2,'08:30').required,0);});
test('调休和未来月份',()=>{const db={days:{'2026-11-02':{type:'off'},'2026-11-07':{type:'work'}}};assert.equal(stats(db,'2026-11','2026-11-08').count,5);assert.equal(stats(db,'2026-12','2026-11-29').total,0);});
test('拒绝损坏的云端记录',()=>{assert.throws(()=>validate({schema:1,days:{'2026-02-30':{}}}));});

test('入职前不计入，半天按5小时目标计3或4小时',()=>{
  const db={days:{
    '2026-11-02':{type:'off',leave:'excluded',start:'09:00',end:'19:00'},
    '2026-11-03':{type:'work',leave:'half-am',start:'09:00',end:'12:00'},
    '2026-11-04':{type:'work',leave:'half-pm',start:'13:30',end:'17:30'},
  }};
  const s=stats(db,'2026-11','2026-11-04');
  assert.equal(s.total,420);
  assert.equal(s.target,600);
  assert.equal(s.balance,-180);
});

test('当天到岗未离岗时不计入已结算工时与基准',()=>{
  const db={days:{
    '2026-12-01':{start:'08:30',end:'18:40'},
    '2026-12-02':{start:'08:30'},
  }};
  const pending=stats(db,'2026-12','2026-12-02');
  assert.deepEqual([pending.total,pending.target,pending.balance,pending.average,pending.count,pending.missing],[610,600,10,610,1,0]);
  db.days['2026-12-02'].end='18:30';
  const completed=stats(db,'2026-12','2026-12-02');
  assert.deepEqual([completed.total,completed.target,completed.balance],[1210,1200,10]);
});

test('预计离岗按实际到岗、本月此前结余和休息分钟计算',()=>{
  const db={days:{
    '2026-11-30':{start:'08:00',end:'22:00'},
    '2026-12-01':{start:'08:00',end:'19:00'},
    '2026-12-02':{start:'08:35',end:'20:00'},
  }};
  assert.deepEqual(checkoutToday(db,'2026-12-02',{start:'08:35',breakMinutes:30}),{time:'18:05',overnight:false});
  assert.deepEqual(checkoutToday(db,'2026-12-02',{start:'19:00'}),{time:'04:00',overnight:true});
});
