import { element, externalLink, renderMarkdown } from "./markdown.mjs";

const api = "https://api.github.com/repos/He1senbergg/WeeklyLedger-data";
const topics = { "ai-infra": "AI Infra", agent: "Agent Harness" };
const reportId = /^(?:ai-infra|agent)\/\d{4}\/W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const $ = (id) => document.getElementById(id);
const archive = $("archive");
const report = $("report");
const connection = $("connection");
const tokenKey = "weeklyledger-token";
let session, routeRequest, library, active;
let topic = "all";
let reading = {};
try { reading = JSON.parse(localStorage.getItem("weeklyledger.reading") || "{}") || {}; } catch {}

async function request(token, path, signal, raw = false) {
  const response = await fetch(api + path, {
    headers: { Authorization: "Bearer " + token, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" },
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw Error("GitHub 请求失败（" + response.status + "）。请检查私有仓库访问权限。");
  return raw ? response.text() : response.json();
}

function readFile(path, signal, s = session) {
  return request(s.token, "/contents/" + path + "?ref=" + s.ref, signal, true);
}
function syncStatus(s, message) {
  const version = s?.ref ? " · 当前版本 " + s.ref.slice(0, 7) : "";
  const checked = s?.checkedAt ? " · 上次成功检查 " + new Date(s.checkedAt).toLocaleString("zh-CN") : "";
  $("sync-detail").textContent = message + version + checked;
}
async function latestRef(s) {
  const repo = await request(s.token, "", s.controller.signal);
  if (!repo.private || repo.full_name.toLowerCase() !== "he1senbergg/weeklyledger-data") throw Error("数据源必须是指定的私有仓库。");
  const commit = await request(s.token, "/commits/" + encodeURIComponent(repo.default_branch), s.controller.signal);
  if (!/^[\da-f]{40}$/.test(commit.sha)) throw Error("无法确认数据仓版本。");
  return commit.sha;
}
async function readIndex(s) {
  const index = JSON.parse(await readFile("index.json", s.controller.signal, s));
  if (!Array.isArray(index.reports)) throw Error("周报索引无效。");
  return index.reports.filter(({ id, topic }) => reportId.test(id) && id.startsWith(topic + "/")).sort((a,b) => b.date.localeCompare(a.date));
}
async function checkUpdates() {
  const s = session;
  const button = $("check-updates");
  if (!s?.ref || !library || button.disabled) return;
  button.disabled = true;
  syncStatus(s, "正在检查 GitHub 更新…");
  try {
    const ref = await latestRef(s);
    if (session !== s) return;
    if (ref === s.ref) {
      s.checkedAt = new Date().toISOString();
      syncStatus(s, "已是最新版本");
      return;
    }
    const candidate = { ...s, ref };
    const nextLibrary = await readIndex(candidate);
    if (session !== s) return;
    // A refresh must not evict the live report if its replacement cannot be fetched.
    const hash = location.hash;
    const id = /^#report\/(.+\/W\d\d)(?:\/|$)/.exec(hash)?.[1];
    const item = nextLibrary.find(entry => entry.id === id);
    let prepared;
    if (item) {
      const path = "reports/" + id;
      const [markdown, data] = await Promise.all([readFile(path + "/report.md", s.controller.signal, candidate), readFile(path + "/data.json", s.controller.signal, candidate)]);
      prepared = { markdown, data: JSON.parse(data) };
    } else if (hash === "#biren") {
      prepared = { tracker:JSON.parse(await readFile("trackers/biren.json", s.controller.signal, candidate)) };
    }
    if (session !== s) return;
    if (location.hash !== hash) {
      syncStatus(s, "阅读位置已变化，未替换当前内容，请再次检查");
      return;
    }
    const scrollY = window.scrollY;
    candidate.checkedAt = new Date().toISOString();
    session = candidate;
    library = nextLibrary;
    active = undefined;
    await route(prepared);
    if (session === candidate) {
      window.scrollTo(0, scrollY);
      syncStatus(candidate, "已更新");
    }
  } catch (error) {
    if (session === s && !s.controller.signal.aborted) syncStatus(s, "检查失败，保留当前版本。" + error.message);
  } finally { button.disabled = false; }
}
$("check-updates").addEventListener("click", checkUpdates);

function stats() {
  const unread = library.filter(({ id }) => !reading[id]?.read).length;
  $("stats").textContent = library.length + " 篇报告 · " + unread + " 篇未读 · 2 个订阅主题";
}

function listReports(selected) {
  stats();
  archive.replaceChildren();
  const query = $("search").value.trim().toLowerCase();
  let year;
  for (const item of library) {
    if (topic === "saved" ? !reading[item.id]?.saved : topic !== "all" && topic !== item.topic) continue;
    if (![item.title, item.id, ...(item.tags ?? [])].join(" ").toLowerCase().includes(query)) continue;
    const nextYear = item.date.slice(0, 4);
    if (nextYear !== year) {
      archive.append(element("h3", nextYear));
      year = nextYear;
    }
    const link = element("a", item.title);
    link.href = "#report/" + item.id;
    if (item.id === selected) link.setAttribute("aria-current", "page");
    link.append(element("small", item.date + " · " + topics[item.topic] + (reading[item.id]?.read ? " · 已读" : "")));
    archive.append(link);
  }
  if (!archive.children.length) archive.append(element("p", "没有匹配的报告。"));
}

function save(id, patch) {
  reading[id] = { ...reading[id], ...patch };
  try { localStorage.setItem("weeklyledger.reading", JSON.stringify(reading)); } catch {}
}

function appendSources(sources) {
  if (!sources?.length) return;
  const heading = element("h2", "引用");
  heading.id = "sources";
  const list = element("ol");
  for (const item of sources) {
    const row = element("li");
    row.append(externalLink(item.title, item.url));
    if (item.date) row.append(" · " + item.date);
    list.append(row);
  }
  report.append(heading, list);
}

function chart({ title, unit, points, note }) {
  const figure = element("figure");
  figure.className = "chart";
  figure.append(element("figcaption", title));
  const max = Math.max(1, ...points.map(({ value }) => Math.abs(value)));
  const select = element("select");
  select.setAttribute("aria-label", title + "显示范围");
  for (const label of ["全部", ...new Set(points.map(({ group }) => group).filter(Boolean))]) select.add(new Option(label));
  const rows = element("div");
  function render() {
    rows.replaceChildren();
    for (const point of points) {
      if (select.value !== "全部" && point.group !== select.value) continue;
      const label = element("label", point.label + " · " + point.value + " " + unit);
      const bar = element("meter");
      bar.min = point.value < 0 ? -max : 0;
      bar.max = point.value < 0 ? 0 : max;
      bar.value = point.value;
      label.append(bar);
      rows.append(label);
    }
  }
  select.addEventListener("change", render);
  if (select.options.length > 1) figure.append(select);
  figure.append(rows);
  if (note) figure.append(element("p", note));
  render();
  report.append(figure);
}

function diagram(labels) {
  if (!labels?.length) return;
  const flow = element("ol");
  flow.className = "flow";
  flow.setAttribute("aria-label", "架构流程");
  for (const label of labels) flow.append(element("li", label));
  report.append(element("h2", "架构流程"), flow);
}

function simulator() {
  const figure = element("figure");
  figure.className = "chart";
  const slider = element("input");
  Object.assign(slider, { type: "range", min: 0, max: 8, value: 4 });
  const label = element("label", "在线业务保留 GPU");
  label.append(slider);
  const result = element("output");
  function update() {
    result.textContent = "在线 " + slider.value + " 张 · 离线最多 " + (8 - Number(slider.value)) + " 张";
  }
  slider.addEventListener("input", update);
  update();
  figure.append(element("figcaption", "8 卡共享容量示意"), label, result, element("p", "按卡数计算的容量示意，未计入唤醒、抢占和显存开销。"));
  report.append(figure);
}

function savedProgress(item) {
  const state = reading[item.id];
  return state?.contentRevision === item.contentRevision ? (state?.progress ?? 0) : 0;
}

function updateProgress(value) {
  $("progress").value = value;
  $("progress-label").textContent = "阅读进度 " + value + "%";
}

function renderReport(item, markdown, data) {
  active = item;
  const title = element("h1", item.title);
  const meta = element("p", item.date + " · " + topics[item.topic] + " · 公开来源历史摘编");
  meta.className = "meta";
  const actions = element("div");
  actions.className = "actions";
  for (const [key, on, off] of [["saved", "取消收藏", "收藏"], ["read", "标为未读", "标为已读"]]) {
    const button = element("button");
    function update() {
      const value = !!reading[item.id]?.[key];
      button.textContent = value ? on : off;
      button.setAttribute("aria-pressed", value);
    }
    button.addEventListener("click", () => {
      save(item.id, { [key]: !reading[item.id]?.[key] });
      update();
      listReports(item.id);
    });
    update();
    actions.append(button);
  }
  const { output } = renderMarkdown(markdown);
  report.replaceChildren(meta, title, actions, output);
  diagram(data.flow);
  for (const value of data.charts ?? []) chart(value);
  if (data.simulator === "gpu-sharing") simulator();
  appendSources(data.sources);
  const toc = $("toc");
  toc.replaceChildren();
  for (const [index, heading] of [...report.querySelectorAll("h2,h3,h4")].entries()) {
    heading.id ||= "extra-" + index;
    const link = element("a", heading.textContent);
    link.href = "#report/" + item.id + "/" + heading.id;
    toc.append(link);
  }
  updateProgress(savedProgress(item));
  $("reading").hidden = false;
}

function jump(section) {
  if (section) document.getElementById(section)?.scrollIntoView();
  else window.scrollTo(0, 0);
}

async function route(prepared) {
  if (!library) return;
  const hash = location.hash.slice(1);
  const match = /^report\/(.+\/W\d\d)(?:\/((?:section|extra)-\d+|sources))?$/.exec(hash);
  const id = match?.[1];
  if (id && active?.id === id) {
    jump(match[2]);
    return;
  }
  routeRequest?.abort();
  routeRequest = new AbortController();
  const signal = routeRequest.signal;
  active = undefined;
  $("reading").hidden = true;
  listReports(id);
  if (hash === "biren") {
    report.replaceChildren(element("h1", "壁仞科技追踪"), element("p", "正在读取公开披露…"));
    try {
      const data = prepared?.tracker ?? JSON.parse(await readFile("trackers/biren.json", signal));
      if (signal.aborted) return;
      for (const item of data.events) {
        report.append(element("h2", item.label), element("p", item.date + " · " + item.summary));
      }
      for (const value of data.charts ?? []) chart(value);
      appendSources(data.sources);
      jump();
    } catch (error) {
      if (!signal.aborted) report.replaceChildren(element("p", error.message));
    }
    return;
  }
  const item = library.find((entry) => entry.id === id);
  if (!item) {
    report.replaceChildren(element("h1", hash ? "找不到这期周报" : "周报归档"), element("p", "从历史归档选择一期，或按主题和关键词查找。"));
    jump();
    return;
  }
  report.replaceChildren(element("p", "正在读取周报…"));
  try {
    const path = "reports/" + item.id;
    const [markdown, data] = prepared ? [prepared.markdown, prepared.data] :
      await Promise.all([readFile(path + "/report.md", signal), readFile(path + "/data.json", signal).then(JSON.parse)]);
    if (signal.aborted) return;
    renderReport(item, markdown, data);
    jump(match[2]);
  } catch (error) {
    if (!signal.aborted) report.replaceChildren(element("p", error.message));
  }
}

for (const button of document.querySelectorAll("[data-topic]")) {
  button.setAttribute("aria-pressed", button.dataset.topic === topic);
  button.addEventListener("click", () => {
    topic = button.dataset.topic;
    for (const filter of document.querySelectorAll("[data-topic]")) filter.setAttribute("aria-pressed", filter === button);
    listReports(active?.id);
  });
}
$("search").addEventListener("input", () => listReports(active?.id));
window.addEventListener("hashchange", route);
window.addEventListener("scroll", () => {
  if (!active) return;
  const bounds = report.getBoundingClientRect();
  if (bounds.top >= innerHeight) return;
  const value = Math.round(100 * Math.max(0, Math.min(1, (innerHeight - bounds.top) / bounds.height)));
  updateProgress(value);
  if (value > savedProgress(active)) save(active.id, { progress: value, contentRevision: active.contentRevision });
}, { passive: true });

function disconnect(message = "连接私有数据仓后即可阅读周报。") {
  session?.controller.abort();
  routeRequest?.abort();
  session = library = active = undefined;
  archive.replaceChildren();
  report.replaceChildren();
  $("toc").replaceChildren();
  $("library").hidden = $("stats").hidden = true;
  $("status").hidden = false;
  $("status").textContent = message;
}

$("connect").addEventListener("click", () => connection.showModal());
$("close").addEventListener("click", () => connection.close());
function storedToken(storageName) {
  try { return window[storageName].getItem(tokenKey) ?? ""; } catch { return ""; }
}

function clearToken() {
  for (const name of ["sessionStorage", "localStorage"]) {
    try { window[name].removeItem(tokenKey); } catch {}
  }
}

$("disconnect").addEventListener("click", () => {
  clearToken();
  disconnect();
  $("credentials").reset();
  $("connection-status").textContent = "";
  connection.close();
});

$("credentials").addEventListener("submit", (event) => {
  event.preventDefault();
  const { token, remember } = event.currentTarget.elements;
  const value = token.value.trim();
  if (!value) return;
  token.value = "";
  connect(value, remember.checked);
});

async function connect(token, remember) {
  disconnect("正在验证 GitHub 连接…");
  const controller = new AbortController();
  const candidate = { token, controller };
  session = candidate;
  $("connection-status").textContent = "正在验证私有仓库…";
  try {
    candidate.ref = await latestRef(candidate);
    if (session !== candidate) return;
    const nextLibrary = await readIndex(candidate);
    if (session !== candidate) return;
    library = nextLibrary;
    candidate.checkedAt = new Date().toISOString();
    syncStatus(candidate, "已连接 · 只读");
    $("library").hidden = $("stats").hidden = false;
    $("status").hidden = true;
    if (remember !== undefined) {
      clearToken();
      try { window[remember ? "localStorage" : "sessionStorage"].setItem(tokenKey, token); } catch {}
    }
    $("connection-status").textContent = "已连接。";
    connection.close();
    route();
  } catch (error) {
    if (controller.signal.aborted) return;
    disconnect(error.message);
    $("connection-status").textContent = error.message;
  }
}

const rememberedToken = storedToken("localStorage");
const savedToken = storedToken("sessionStorage") || rememberedToken;
$("credentials").elements.remember.checked = Boolean(rememberedToken);
if (savedToken) connect(savedToken);
