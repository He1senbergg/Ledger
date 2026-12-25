import { buildPlan, lessonPrompt } from "./courses.mjs?v=study1";

const labels = { theory: "系统理论", practice: "性能实战", quick: "基础知识补充", later: "进阶挑战" };
const paths = {
  theory: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  practice: "M9 3h6M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 14h8",
  review: "M6 4h12a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 0v16m3-11h5m-5 4h4",
  copy: "M9 8h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Zm6-4V3H4a1 1 0 0 0-1 1v11h1",
  time: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
};
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long",
});
const todayLabel = () => dateFormat.format(new Date()).replace("星期", "　星期");
const byId = id => document.getElementById(id);
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

let noticeTimer;
function copyButton(label, text, cls = "") {
  const button = el("button", "copy " + cls, label);
  button.type = "button";
  button.prepend(icon("copy"));
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      const notice = byId("copy-result");
      notice.textContent = "已复制，可粘贴到 Codex";
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { notice.textContent = ""; }, 2200);
    } catch {
      if (!button.isConnected) return;
      const dialog = byId("manual-copy");
      const area = dialog.querySelector("textarea");
      area.value = text;
      dialog.showModal();
      area.focus();
      area.select();
    }
  };
  return button;
}

function lesson(item, active, minutes) {
  const row = el("details", "lesson" + (active ? " active" : ""));
  row.dataset.key = JSON.stringify([item.task.id, item.track, item.number]);
  const summary = el("summary");
  const title = el("span", "lesson-name", item.name);
  if (item.number) summary.append(el("span", "number", item.number));
  summary.append(title);
  if (active || item.task.completed) {
    summary.append(el("span", "badge", active ? "当前学习" : "已完成"));
  }
  const body = el("div", "handout");
  body.append(copyButton("复制本课", lessonPrompt(item, minutes)));
  body.append(el("p", "", item.lesson || "这节课还没有讲义，可以复制课题给 Codex。"));
  row.append(summary, body);
  return row;
}

function trackTitle(key, minutes) {
  const header = el("div", "track-title");
  const title = el("h2", "", labels[key] || "今日复盘");
  if (paths[key]) title.prepend(icon(key));
  header.append(title);
  if (minutes) header.append(el("span", "minutes", minutes + " 分钟"));
  return header;
}

function todayTrack(plan, current) {
  const key = current.track, minutes = plan.duration[key];
  const section = el("section", "track " + key);
  section.append(trackTitle(key, minutes));
  const focus = el("div", "focus-lesson");
  const meta = el("div", "focus-meta");
  if (current.number) meta.append(el("span", "number", current.number));
  meta.append(el("span", "badge", "当前学习"));
  focus.append(meta, el("h3", "", current.name));
  const actions = el("div", "focus-actions");
  const toggle = el("button", "toggle-notes", "展开讲义");
  const notes = el("div", "handout", current.lesson || "这节课还没有讲义，可以复制课题给 Codex。");
  notes.id = key + "-notes";
  notes.hidden = true;
  toggle.setAttribute("aria-controls", notes.id);
  toggle.setAttribute("aria-expanded", "false");
  toggle.onclick = () => {
    const before = toggle.getBoundingClientRect().top;
    notes.hidden = !notes.hidden;
    toggle.setAttribute("aria-expanded", String(!notes.hidden));
    toggle.textContent = notes.hidden ? "展开讲义" : "收起讲义";
    if (toggle === document.activeElement) window.scrollBy(0, toggle.getBoundingClientRect().top - before);
  };
  actions.append(copyButton("复制本课", lessonPrompt(current, minutes)), toggle);
  focus.append(actions, notes);
  section.append(focus);
  const upcoming = plan.tracks[key].filter(c => c !== current && !c.task.completed).slice(0, 3);
  if (upcoming.length) {
    const next = el("details", "up-next");
    next.dataset.key = "next-" + key;
    next.open = !matchMedia("(max-width: 44rem)").matches;
    next.append(el("summary", "", "接下来 · " + upcoming.length), ...upcoming.map(c => lesson(c, false)));
    section.append(next);
  }
  return section;
}

function today(plan, readOnly) {
  const hero = el("div", "hero");
  const info = el("div", "day-info");
  info.append(el("time", "", todayLabel()));
  hero.append(info);
  if (plan.current.length) {
    info.append(icon("time"), el("span", "", "计划 " + plan.total + " 分钟"));
    hero.append(el("h2", "", plan.headline), copyButton("复制今日任务给 Codex", plan.daily, "copy-day"));
  } else {
    hero.append(el("h2", "", "暂无待学主课"));
    const hint = readOnly ? "可在课程目录回看已学内容，或在其他设备更新计划。" :
      "连接 GitHub 读取学习计划，或在四象限里添加课程。";
    hero.append(el("p", "", hint));
  }
  const result = [hero];
  if (plan.current.length) {
    const pair = el("div", "tracks");
    pair.append(...plan.current.map(item => todayTrack(plan, item)));
    const review = el("section", "track review");
    review.append(trackTitle("review", plan.duration.review),
      el("p", "", "闭卷复述今天学到的内容，记下实验结果、卡点和下一步。"),
      copyButton("复制复盘提示词", plan.review));
    result.push(pair, review);
  }
  for (const key of ["quick", "later"]) {
    const items = plan.tracks[key].filter(c => !c.task.completed);
    if (!items.length) continue;
    const extra = el("details", "extra");
    extra.dataset.key = key;
    extra.append(el("summary", "", labels[key] + " · " + items.length), ...items.map(c => lesson(c, false)));
    result.push(extra);
  }
  return result;
}

function directory(plan, finished) {
  const sections = [];
  for (const [key, list] of Object.entries(plan.tracks)) {
    const items = finished ? list.filter(c => c.task.completed) : list;
    if (!items.length) continue;
    const section = el("section", "track " + key);
    section.append(trackTitle(key), ...items.map(c => lesson(c, plan.current.includes(c))));
    sections.push(section);
  }
  if (!sections.length) sections.push(el("p", "no-courses", finished ? "暂无已完成的课程。" : "暂无课程。"));
  return sections;
}

export function startStudy(readOnly) {
  const study = byId("study");
  const buttons = study.querySelectorAll("nav button");
  for (const button of buttons) {
    button.onclick = () => {
      for (const tab of buttons) {
        const selected = tab === button;
        if (selected) tab.setAttribute("aria-current", "page");
        else tab.removeAttribute("aria-current");
        byId(tab.getAttribute("aria-controls")).hidden = !selected;
      }
      byId("status").textContent = "";
    };
  }
  const manual = byId("manual-copy");
  manual.onclose = () => { manual.querySelector("textarea").value = ""; };
  const updateDay = () => {
    const date = study.querySelector("time");
    if (date) date.textContent = todayLabel();
  };
  document.addEventListener("visibilitychange", updateDay);
  window.setInterval(updateDay, 60000);

  return tasks => {
    if (readOnly && tasks.length === 0) {
      manual.close();
      manual.querySelector("textarea").value = "";
      byId("copy-result").textContent = "";
    }
    // Retain open lessons across background refreshes, including on a long reading page.
    const plan = buildPlan(tasks);
    for (const [id, contents] of [
      ["today", today(plan, readOnly)], ["catalog", directory(plan, false)], ["finished", directory(plan, true)],
    ]) {
      const panel = byId(id);
      const open = new Map([...panel.querySelectorAll("details")].map(n => [n.dataset.key, n.open]));
      const expanded = [...panel.querySelectorAll('[aria-expanded="true"]')].map(n => n.getAttribute("aria-controls"));
      panel.replaceChildren(...contents);
      for (const row of panel.querySelectorAll("details")) row.open = open.get(row.dataset.key) ?? row.open;
      for (const toggle of panel.querySelectorAll("[aria-controls]")) {
        if (expanded.includes(toggle.getAttribute("aria-controls"))) toggle.click();
      }
    }
    if (!readOnly) study.hidden = false;
  };
}
