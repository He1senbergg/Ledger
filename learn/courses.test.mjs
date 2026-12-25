import test from "node:test";
import assert from "node:assert/strict";
import {buildPlan, lessonPrompt} from "./courses.mjs";

const task = (title, quadrant = "plan", notes = "") =>
  Object.freeze({id: title, title, quadrant, notes, completed: false});

test("combined card keeps the exact daily instruction and separates the two lessons", () => {
  const instructions = [
    "理论 110、性能实战 60、一起复盘 10。",
    "• 03.01　推导注意力。先手算。",
    "P01｜首字延迟",
    "只看模拟时间线。",
    "最后 10 分钟，回顾今天的重点。",
  ].join("\n");
  const pair = task("03.01 + P01｜本次主题", "now",
    "【从这里开始 · 整段复制给内网 Codex】\n" + instructions + "\n【复制到这里即可】\n理论详解");
  const plan = buildPlan([pair,task("03.02｜下一课"),task("P02｜下一次实战")]);
  assert.equal(plan.total,180);
  assert.equal(plan.headline,"本次主题");
  assert.equal(plan.daily,instructions);
  assert.deepEqual(plan.current.map(c => c.name),["推导注意力","首字延迟"]);
  const [theory, lab] = plan.current.map(c => lessonPrompt(c, plan.duration[c.track]));
  assert.match(theory,/理论详解/);
  assert.doesNotMatch(theory,/模拟时间线/);
  assert.match(lab,/模拟时间线/);
  assert.doesNotMatch(lab,/回顾今天|理论详解|03.01/);
});

test("numeric order, now preference, completed and optional courses stay separate", () => {
  const tasks = Object.freeze([
    task("P10｜十"), task("P2｜二"), task("03.10｜十"), task("03.02｜二"),
    task("03.05｜优先", "now"), task("01.01｜补充","quick"), task("X.01｜挑战","later"),
    {...task("03.01 + P01｜已结束","now"), completed:true},
  ]);
  const plan = buildPlan(tasks);
  assert.deepEqual(plan.current.map(c => c.number), ["03.05","P2"]);
  assert.deepEqual(plan.tracks.theory.map(c => c.number), ["03.01","03.02","03.05","03.10"]);
  assert.equal(plan.tracks.quick.length,1);
  assert.equal(plan.tracks.later.length,1);
  assert.doesNotMatch(plan.daily,/已结束|挑战|补充|P10/);
});

test("unknown format, separate cards, empty and completed plans", () => {
  const pair = buildPlan([task("04.01＋P05｜主题","now","无标记的备课内容")]);
  assert.equal(pair.daily.split("无标记的备课内容").length,2);
  const solo = task("从一个普通任务开始","now","练习");
  assert.equal(buildPlan([solo]).total,120);
  assert.match(buildPlan([solo]).daily,/练习/);
  assert.equal(buildPlan([{...solo,completed:true}]).current.length,0);
  assert.deepEqual(buildPlan([]).current,[]);
});
