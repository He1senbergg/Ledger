const storageKey = "learnledger.entries.v1";
const form = document.querySelector("#entry-form");
const fields = form.elements;
const formTitle = document.querySelector("#form-title");
const cancel = document.querySelector("#cancel");
const status = document.querySelector("#status");
const summary = document.querySelector("#summary");
const list = document.querySelector("#records");
let entries = [];
let editingId = null;
let storageReady = true;

function resetForm() {
  editingId = null;
  form.reset();
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  fields.date.value = localDate.toISOString().slice(0, 10);
  formTitle.textContent = "新增记录";
  cancel.hidden = true;
}

function save(updatedEntries) {
  if (!storageReady) return false;
  try {
    localStorage.setItem(storageKey, JSON.stringify(updatedEntries));
  } catch {
    status.textContent = "保存失败，请检查浏览器的存储设置或可用空间。";
    return false;
  }
  entries = updatedEntries;
  render();
  return true;
}

function append(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

function edit(entry) {
  editingId = entry.id;
  for (const name of ["topic", "date", "minutes", "outcome", "next"]) {
    fields[name].value = entry[name];
  }
  formTitle.textContent = "编辑记录";
  cancel.hidden = false;
  status.textContent = "";
  fields.topic.focus();
}

function render() {
  list.replaceChildren();
  const total = entries.reduce((sum, entry) => sum + entry.minutes, 0);
  summary.textContent = entries.length
    ? `${entries.length} 条记录 · 共 ${total} 分钟`
    : "暂无学习记录。";
  for (const entry of [...entries].reverse().sort((a, b) => b.date.localeCompare(a.date))) {
    const row = append(list, "li", "");
    append(row, "h3", entry.topic);
    append(row, "p", `${entry.date} · ${entry.minutes} 分钟`).className = "meta";
    if (entry.outcome) append(row, "p", `收获或产出：${entry.outcome}`);
    if (entry.next) append(row, "p", `下一步：${entry.next}`);
    const actions = append(row, "div", "");
    actions.className = "actions";
    append(actions, "button", "编辑").addEventListener("click", () => edit(entry));
    append(actions, "button", "删除").addEventListener("click", () => {
      if (!window.confirm(`删除「${entry.topic}」这条记录？`)) return;
      if (save(entries.filter((item) => item.id !== entry.id))) {
        if (editingId === entry.id) resetForm();
        status.textContent = "记录已删除。";
      }
    });
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const topic = fields.topic.value.trim();
  if (!topic) {
    status.textContent = "请输入学习主题。";
    fields.topic.focus();
    return;
  }
  const entry = {
    id: editingId ?? crypto.randomUUID(),
    topic,
    date: fields.date.value,
    minutes: fields.minutes.valueAsNumber,
    outcome: fields.outcome.value.trim(),
    next: fields.next.value.trim(),
  };
  const updatedEntries = editingId
    ? entries.map((item) => item.id === editingId ? entry : item)
    : [...entries, entry];
  if (save(updatedEntries)) {
    resetForm();
    status.textContent = "记录已保存。";
  }
});

cancel.addEventListener("click", () => {
  resetForm();
  status.textContent = "";
  fields.topic.focus();
});

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(saved)) throw new Error("Invalid entries");
    entries = saved;
    storageReady = true;
    form.querySelector('button[type="submit"]').disabled = false;
  } catch {
    storageReady = false;
    status.textContent = "无法读取浏览器中的学习记录。";
    form.querySelector('button[type="submit"]').disabled = true;
  }
  render();
}

window.addEventListener("storage", (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  load();
  if (editingId && !entries.some((entry) => entry.id === editingId)) {
    resetForm();
    if (storageReady) status.textContent = "正在编辑的记录已在其他标签页删除。";
  }
});

resetForm();
load();
