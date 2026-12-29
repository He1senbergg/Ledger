import { startStudy } from "./study.mjs?v=study1";

const readOnly = new URLSearchParams(location.search).get("readonly") === "1";
const { boardKey, readBoard, writeBoard, startSync, startReader, setTaskCompleted } = readOnly
  ? await import("./reader.mjs?v=annual-2")
  : await import("./sync.mjs?v=sync2");

const quadrants = [
  { id: "now", title: "优先学", axes: "重要 · 紧急" },
  { id: "plan", title: "计划学", axes: "重要 · 不紧急" },
  { id: "quick", title: "快速补", axes: "不重要 · 紧急" },
  { id: "later", title: "有空再学", axes: "不重要 · 不紧急" },
];
let syncLocalChange = () => {};
const board = document.querySelector("#board");
const summary = document.querySelector("#summary");
const status = document.querySelector("#status");
const editor = document.querySelector("#editor");
const form = document.querySelector("#task-form");
const fields = form.elements;
const editorTitle = document.querySelector("#editor-title");
const editorError = document.querySelector("#editor-error");
const remove = document.querySelector("#remove");
const quadrantTemplate = document.querySelector("#quadrant-template");
const taskTemplate = document.querySelector("#task-template");
let editingId = null;
let editingOriginal = null;

const showStudy = startStudy(readOnly);

const panels = quadrants.map(({ id, title, axes }) => {
  const panel = quadrantTemplate.content.firstElementChild.cloneNode(true);
  panel.dataset.id = id;
  const heading = panel.querySelector("h2");
  heading.id = "quadrant-" + id;
  heading.textContent = title;
  panel.setAttribute("aria-labelledby", heading.id);
  panel.querySelector(".axes").textContent = axes;
  const add = panel.querySelector(".add");
  if (readOnly) add.remove();
  else {
    add.setAttribute("aria-label", title + "：添加学习事项");
    add.addEventListener("click", () => openEditor(id));
    fields.quadrant.add(new Option(title + "（" + axes + "）", id));
  }
  board.append(panel);
  return {
    id, add,
    empty: panel.querySelector(".empty"),
    pending: panel.querySelector(".pending-list"),
    completed: panel.querySelector(".completed-list"),
    details: panel.querySelector("details"),
    summary: panel.querySelector("summary"),
  };
});

function readList(key) {
  const value = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(value)) throw new Error("Invalid stored list");
  return value;
}

function render(tasks) {
  showStudy(tasks);
  const completed = tasks.filter((task) => task.completed).length;
  summary.textContent = (tasks.length - completed) + " 项待学 · " + completed + " 项已完成";
  for (const panel of panels) {
    const items = tasks.filter((task) => task.quadrant === panel.id);
    const pending = items.filter((task) => !task.completed);
    const done = items.filter((task) => task.completed);
    panel.empty.hidden = pending.length > 0;
    panel.pending.replaceChildren(...pending.map(taskRow));
    panel.completed.replaceChildren(...done.map(taskRow));
    panel.details.hidden = done.length === 0;
    if (!done.length) panel.details.open = false;
    panel.summary.textContent = "已完成（" + done.length + "）";
  }
}

function update(change) {
  if (readOnly) return false;
  try {
    const boardState = readBoard();
    const updated = change(boardState.tasks);
    writeBoard({ ...boardState, tasks: updated });
    render(updated);
    syncLocalChange();
    return true;
  } catch (error) {
    const message = error.name === "DraftChanged" ? error.message : "保存失败，请检查浏览器的存储设置。";
    (editor.open ? editorError : status).textContent = message;
    return false;
  }
}

function taskRow(task) {
  const row = taskTemplate.content.firstElementChild.cloneNode(true);
  row.querySelector("h3").textContent = task.title;
  const notes = row.querySelector("p");
  notes.textContent = task.notes;
  notes.hidden = !task.notes;
  if (task.completed) {
    const date = document.createElement("p");
    const raw = task.completedAt;
    const timestamp = typeof raw === "string" ? Date.parse(raw) : NaN;
    const validDate = Number.isFinite(timestamp) && (/^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? new Date(timestamp).toISOString().slice(0, 10) === raw
      : /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw));
    if (validDate) {
      const time = document.createElement("time");
      time.dateTime = task.completedAt;
      time.textContent = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(timestamp);
      date.append("完成于 ", time);
    } else date.textContent = "完成日期未记录";
    row.querySelector(".task-body").append(date);
  }
  if (readOnly) {
    row.querySelector(".toggle").remove();
    row.querySelector(".edit").remove();
    row.classList.add("reading");
    return row;
  }
  const toggle = row.querySelector(".toggle");
  toggle.checked = task.completed;
  toggle.setAttribute("aria-label", (task.completed ? "恢复待学：" : "标记完成：") + task.title);
  toggle.addEventListener("change", () => {
    const completed = toggle.checked;
    if (!update((tasks) => tasks.map((item) => item.id === task.id ? setTaskCompleted(item, completed) : item))) {
      toggle.checked = !completed;
      return;
    }
    const panel = panels.find((item) => item.id === task.quadrant);
    const destination = completed ? panel.summary : panel.pending.querySelector(".toggle");
    (destination ?? panel.add).focus();
    status.textContent = completed ? "已完成：" + task.title : "已恢复待学：" + task.title;
  });
  const edit = row.querySelector(".edit");
  edit.setAttribute("aria-label", "编辑：" + task.title);
  edit.addEventListener("click", () => openEditor(task.quadrant, task));
  return row;
}

function openEditor(quadrant, task) {
  if (readOnly) return;
  form.reset();
  editingId = task?.id ?? null;
  editingOriginal = task ? structuredClone(task) : null;
  editorTitle.textContent = task ? "编辑学习事项" : "添加学习事项";
  fields.title.value = task?.title ?? "";
  fields.quadrant.value = quadrant;
  fields.notes.value = task?.notes ?? "";
  remove.hidden = !task;
  editorError.textContent = "";
  editor.showModal();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = fields.title.value.trim();
  if (!title) {
    editorError.textContent = "请输入学习事项。";
    fields.title.focus();
    return;
  }
  const details = { title, quadrant: fields.quadrant.value, notes: fields.notes.value.trim() };
  const saved = update((tasks) => {
    if (!editingId) return [...tasks, { ...details, id: crypto.randomUUID(), completed: false }];
    const latest = tasks.find((task) => task.id === editingId);
    if (!latest) throw draftChanged("这项已在别处删除。请关闭编辑窗口确认；当前输入不会自动恢复为新事项。");
    const patch = Object.fromEntries(Object.entries(details).filter(([key, value]) => value !== (editingOriginal[key] ?? "")));
    if (Object.entries(patch).some(([key, value]) => latest[key] !== editingOriginal[key] && latest[key] !== value)) {
      throw draftChanged("这项的同一字段已在别处修改。请先复制需要保留的输入，再关闭编辑窗口重新查看。");
    }
    return tasks.map((task) => task.id === editingId ? { ...task, ...patch } : task);
  });
  if (saved) {
    editor.close();
    panels.find((panel) => panel.id === details.quadrant).add.focus();
    status.textContent = editingId ? "学习事项已更新。" : "已添加学习事项。";
  }
});
document.querySelector("#cancel").addEventListener("click", () => editor.close());
function draftChanged(message) {
  const error = new Error(message);
  error.name = "DraftChanged";
  return error;
}
remove.addEventListener("click", () => {
  if (!window.confirm("删除这项学习事项？")) return;
  if (update((tasks) => {
    const latest = tasks.find((task) => task.id === editingId);
    if (latest && JSON.stringify(latest) !== JSON.stringify(editingOriginal)) {
      throw draftChanged("这项在编辑窗口打开后已更新。关闭并重新查看，再决定是否删除。");
    }
    return tasks.filter((task) => task.id !== editingId);
  })) {
    editor.close();
    panels.find((panel) => panel.id === fields.quadrant.value).add.focus();
    status.textContent = "已删除学习事项。";
  }
});

function loadTasks() {
  try {
    render(readBoard().tasks);
  } catch {
    status.textContent = "无法读取浏览器中的学习事项。";
  }
}

function loadArchive() {
  try {
    const records = readList("learnledger.entries.v1");
    const list = document.querySelector("#archive-list");
    list.replaceChildren(...records.slice().reverse().map((record) => {
      const item = document.createElement("li");
      const title = document.createElement("h3");
      title.textContent = record.topic;
      const detail = document.createElement("p");
      detail.textContent = [
        record.date + " · " + record.minutes + " 分钟",
        record.outcome && "收获或产出：" + record.outcome,
        record.next && "下一步：" + record.next,
      ].filter(Boolean).join("\n");
      item.append(title, detail);
      return item;
    }));
    document.querySelector("#archive-title").textContent = "历史学习记录（" + records.length + "）";
    document.querySelector("#archive").hidden = records.length === 0;
  } catch {
    status.textContent = "无法读取历史学习记录。";
  }
}

if (readOnly) {
  editor.remove();
  const link = document.querySelector("#switch-mode");
  link.textContent = "返回双向同步模式";
  link.href = "./";
  link.onclick = () => window.confirm("切回双向模式可能自动上传本机待同步的改动。确定切换？");
  startReader(render);
} else {
  window.addEventListener("storage", (event) => {
    if (event.key === boardKey || event.key === null) loadTasks();
    if (event.key === "learnledger.entries.v1" || event.key === null) loadArchive();
  });

  loadTasks();
  loadArchive();
  syncLocalChange = startSync(render);
}
document.querySelector("#startup").hidden = true;

// Only check the previous year's manual review once per day, never in the
// native isolated WebView (the annual assets are not bundled in Android).
{
 let annualStarted=false;
 const startAnnual=()=>{
  if(readOnly||typeof location==='undefined'||annualStarted||location.hostname.endsWith('.appassets.androidplatform.net')||location.port==='8768')return;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=k=>parts.find(x=>x.type===k)?.value,year=Number(get('year'))-1,day=get('year')+'-'+get('month')+'-'+get('day');
  if(year<2026)return;
  try{const state=JSON.parse(localStorage.getItem('annual.newyear.manual-state.v2')||'{}').years?.[year]||{};if(state.viewedAt||state.promptDay===day)return;}catch{}
  annualStarted=true;
  const run=()=>void import('../annual/entry.mjs?v=annual-audit-1').catch(()=>{annualStarted=false;});
  if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:3500});else setTimeout(run,1500);
 };
 if(typeof location!=='undefined'){startAnnual();document.addEventListener?.('visibilitychange',startAnnual);}
}
