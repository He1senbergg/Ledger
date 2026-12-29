import { element, externalLink, renderMarkdown } from "./markdown.mjs";

const repository = "He1senbergg/WeeklyLedger-data";
const api = "https://api.github.com/repos/" + repository;
const topics = { "ai-infra": "AI Infra", agent: "Agent Harness" };
const reportId = /^(?:ai-infra|agent)\/\d{4}\/W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const $ = (id) => document.getElementById(id);
const archive = $("archive");
const report = $("report");
const connection = $("connection");
const tokenKey = "weeklyledger-token";
let session, routeRequest, library, active, refreshReadingControls;
let topic = "all";
const sidebarToggle = $("sidebarToggle");
sidebarToggle.addEventListener("click", () => {
  const collapsed = document.body.classList.toggle("sidebar-collapsed");
  sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  sidebarToggle.title = collapsed ? "展开菜单" : "收起菜单";
  sidebarToggle.setAttribute("aria-label", sidebarToggle.title);
});
const topicLabels = { all: "全部周报", ...topics, saved: "收藏", unread: "未读周报" };
function showCurrentTopic() {
  const tracker = location.hash === "#biren";
  $("page-title").textContent = tracker ? "壁仞追踪" : topicLabels[topic];
  for (const filter of document.querySelectorAll("[data-topic]")) {
    filter.setAttribute("aria-pressed", String(!tracker && filter.dataset.topic === topic));
  }
  if (tracker) $("tracker-link").setAttribute("aria-current", "page");
  else $("tracker-link").removeAttribute("aria-current");
}
const readingPrefix = "weeklyledger.reading.v2.";
const readerId = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);
const memoryReading = new Map();
function storedReading(key) {
  try { const value = localStorage.getItem(key); if (value !== null) return JSON.parse(value); } catch {}
  return memoryReading.get(key);
}
function writeReading(key, value) {
  memoryReading.set(key, value);
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
function legacyReading(id) {
  try { return JSON.parse(localStorage.getItem("weeklyledger.reading") || "{}")[id]; } catch { return undefined; }
}
const readingKey = (id, field) => readingPrefix + encodeURIComponent(id) + "." + field;
const revisionKey = (item, field) => readingKey(item.id, encodeURIComponent(item.contentRevision ?? "") + "." + field);
function flag(id, field) {
  return storedReading(readingKey(id, field)) ?? legacyReading(id)?.[field] ?? false;
}
function positionFor(item) {
  const legacy = legacyReading(item.id);
  return storedReading(revisionKey(item,"position")) ?? (legacy?.contentRevision === item.contentRevision ? legacy?.position : undefined);
}
function progressFor(item) {
  const legacy = legacyReading(item.id);
  let value = legacy?.contentRevision === item.contentRevision ? Number(legacy.progress) || 0 : 0;
  const prefix = revisionKey(item,"progress.");
  for (const [key, progress] of memoryReading) if (key.startsWith(prefix)) value = Math.max(value, Number(progress) || 0);
  try {
    for (let i=0;i<localStorage.length;i++) {
      const key=localStorage.key(i);
      if(key?.startsWith(prefix)) value=Math.max(value,Number(storedReading(key))||0);
    }
  } catch {}
  return Math.min(100,value);
}
function saveProgress(item, value, position) {
  const key=revisionKey(item,"progress.")+readerId;
  const old=Number(storedReading(key))||0;
  if(value>old)writeReading(key,value);
  writeReading(revisionKey(item,"position"),position);
}

// A snapshot always belongs to one token, one repository and one commit.
// Use the same storage lifetime as the credential, never put it in the snapshot.
const cacheKey = "weeklyledger.cache.v1";
const maxPages = 16;
const maxChars = 1_000_000;

function cacheSnapshot(s) {
  try {
    const {store,scope}=s.cache;
    if(store.getItem(tokenKey)!==s.token)return;
    const snapshot=JSON.parse(store.getItem(cacheKey));
    if(snapshot?.scope!==scope || !/^[\da-f]{40}$/.test(snapshot.ref))return;
    const reports=parseIndex(snapshot,snapshot.ref);
    if(!Array.isArray(snapshot.pages)||snapshot.pages.length>maxPages)return;
    for(const page of snapshot.pages) {
      if(page?.id==="biren")validateTracker(page.content?.tracker);
      else {
        if(!reportId.test(page?.id)||typeof page.content?.markdown!=="string")return;
        validateReportData(page.content.data);
      }
    }
    return {...snapshot,reports};
  } catch { return undefined; }
}
async function openCache(s, remember) {
  try {
    const store = remember ? localStorage : sessionStorage;
    if (store.getItem(tokenKey) !== s.token) return;
    const bytes = new TextEncoder().encode(api + "\n" + s.token);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const scope = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
    if (session !== s || store.getItem(tokenKey) !== s.token) return;
    s.cache = { store, scope };
    const snapshot=cacheSnapshot(s);
    if(snapshot) return { reports:snapshot.reports,ref:snapshot.ref,checkedAt:snapshot.checkedAt,pages:snapshot.pages };
  } catch {}
}

function mergePages(next, previous) {
  const pages=new Map();
  for(const page of [...next,...previous]) {
    if(!pages.has(page.id)||(page.accessedAt||0)>(pages.get(page.id).accessedAt||0))pages.set(page.id,page);
  }
  return [...pages.values()].sort((a,b)=>(b.accessedAt||0)-(a.accessedAt||0)).slice(0,maxPages);
}
async function persist(s,{reports=library,expectedRef,owner=s}={}) {
  if(session!==owner||!s.cache||!reports)return true;
  const {store,scope}=s.cache;
  const write=()=>{
    if(session!==owner)return false;
    try {
      if(store.getItem(tokenKey)!==s.token)return false;
      const previous=cacheSnapshot(s);
      if(previous&&previous.ref!==s.ref&&previous.ref!==expectedRef)return false;
      if(previous?.ref===s.ref){
        s.pages=mergePages(s.pages,previous.pages);
        if((previous.checkedAt||"")>(s.checkedAt||""))s.checkedAt=previous.checkedAt;
      }
      const snapshot={scope,ref:s.ref,checkedAt:s.checkedAt,reports,pages:s.pages};
      for(;;){
        const text=JSON.stringify(snapshot);
        if(text.length<=maxChars){try{store.setItem(cacheKey,text);return true;}catch{}}
        if(!snapshot.pages.length)return true;
        snapshot.pages=snapshot.pages.slice(0,-1);
      }
    } catch { return true; }
  };
  try {
    if(store===localStorage&&navigator.locks)return await navigator.locks.request("weeklyledger.cache."+scope,write);
  } catch {}
  return write();
}
async function rememberPage(s,id,content) {
  if(session!==s)return;
  s.pages=[{id,content,accessedAt:Date.now()},...s.pages.filter(page=>page.id!==id)].slice(0,maxPages);
  if(!await persist(s)&&session===s)syncStatus(s,"其他标签页已更新缓存，当前阅读仍保持原版本；可检查更新");
}

function cachedPage(s, id) {
  return s.pages.find(page => page.id === id)?.content;
}

async function request(token, path, signal, raw = false) {
  const response = await fetch(api + path, {
    headers: { Authorization: "Bearer " + token, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : signal,
  });
  if (!response.ok) {
    const error = Error("GitHub 请求失败（" + response.status + "）。请检查私有仓库访问权限。");
    const denied = response.status === 403 && response.headers.get("x-ratelimit-remaining") !== "0"
      && !response.headers.has("retry-after");
    error.revoked = response.status === 401 || denied || (!raw && response.status === 404);
    throw error;
  }
  return raw ? response.text() : response.json();
}

function readFile(path, signal, s) {
  return request(s.token, "/contents/" + path + "?ref=" + s.ref, signal, true);
}
function syncStatus(s, message) {
  const version = s?.ref ? " · 当前版本 " + s.ref.slice(0, 7) : "";
  const checked = s?.checkedAt ? " · 上次成功检查 " + new Date(s.checkedAt).toLocaleString("zh-CN") : "";
  $("sync-detail").textContent = message + version + checked;
}
async function latestRef(s) {
  const repo = await request(s.token, "", s.controller.signal);
  if (repo.private !== true || repo.full_name?.toLowerCase() !== repository.toLowerCase()) {
    throw Object.assign(Error("数据源必须是指定的私有仓库。"), { revoked: true });
  }
  const commit = await request(s.token, "/commits/" + encodeURIComponent(repo.default_branch), s.controller.signal);
  if (!/^[\da-f]{40}$/.test(commit.sha)) throw Error("无法确认数据仓版本。");
  return commit.sha;
}
async function readIndex(s) {
  return parseIndex(JSON.parse(await readFile("index.json", s.controller.signal, s)),s.ref);
}

const isObject = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const strings = value => Array.isArray(value) && value.every(v=>typeof v==="string");
const optional = (value,valid) => value==null || valid(value);
const string = value => typeof value==="string";
function parseIndex(index,ref) {
  if(!Array.isArray(index?.reports)||!index.reports.every(entry=>isObject(entry)&&string(entry.id)&&reportId.test(entry.id)&&entry.id.startsWith(entry.topic+"/")&&
    /^\d{4}-\d{2}-\d{2}$/.test(entry.date)&&Number.isFinite(Date.parse(entry.date))&&new Date(entry.date).toISOString().slice(0,10)===entry.date&&string(entry.title)&&optional(entry.tags,strings)&&optional(entry.contentRevision,string)) ||
    new Set(index.reports.map(entry=>entry.id)).size!==index.reports.length)throw Error("周报索引无效。");
  return index.reports.map(entry=>({...entry,contentRevision:entry.contentRevision||ref})).sort((a,b)=>b.date.localeCompare(a.date));
}
function validateReportData(data) {
  const validSource = item=>isObject(item)&&string(item.title)&&string(item.url)&&optional(item.date,string);
  const validPoint = point=>isObject(point)&&string(point.label)&&Number.isFinite(point.value)&&optional(point.group,string);
  const validChart = chart=>isObject(chart)&&string(chart.title)&&string(chart.unit)&&Array.isArray(chart.points)&&chart.points.every(validPoint)&&optional(chart.note,string);
  if(!isObject(data)||!optional(data.flow,strings)||!optional(data.charts,v=>Array.isArray(v)&&v.every(validChart))||
    !optional(data.sources,v=>Array.isArray(v)&&v.every(validSource))||!optional(data.simulator,v=>v==="gpu-sharing"))throw Error("周报图表或资料结构无效。");
  return data;
}
function validateTracker(data){
  validateReportData(data);
  if(!Array.isArray(data.events)||!data.events.every(item=>isObject(item)&&string(item.label)&&string(item.date)&&string(item.summary)))throw Error("追踪数据无效。");
  return data;
}
function revoke(s, error) {
  if (session !== s || !error.revoked) return false;
  try {
    const store = s.cache?.store;
    if (store?.getItem(tokenKey) === s.token) store.removeItem(cacheKey);
  } catch {}
  disconnect(error.message);
  $("connection-status").textContent = error.message;
  return true;
}

async function checkUpdates(fromCache = false) {
  const s = session;
  const button = $("check-updates");
  if (!s?.ref || !library || button.disabled) return;
  button.disabled = true;
  syncStatus(s, fromCache ? "已打开本地缓存，正在检查更新…" : "正在检查 GitHub 更新…");
  try {
    const expectedRef = cacheSnapshot(s)?.ref;
    const ref = await latestRef(s);
    if (session !== s) return;
    if (ref === s.ref) {
      s.checkedAt = new Date().toISOString();
      const saved=await persist(s);
      if(session===s)syncStatus(s,saved ? "已是最新版本" : "其他标签页已更新缓存，请再次检查");
      return;
    }
    const candidate = { ...s, ref, pages: [] };
    const nextLibrary = await readIndex(candidate);
    if (session !== s) return;
    // A refresh must not evict the live report if its replacement cannot be fetched.
    const hash = location.hash;
    const id = /^#report\/(.+\/W\d\d)(?:\/|$)/.exec(hash)?.[1];
    const item = nextLibrary.find(entry => entry.id === id);
    let prepared, view;
    if (item) {
      prepared = await readReport(id, s.controller.signal, candidate);
      view = buildReport(item,prepared.markdown,prepared.data,nextLibrary);
    } else if (hash === "#biren") {
      prepared = await readTracker(s.controller.signal, candidate);
      view = buildTracker(prepared.tracker);
    }
    if (session !== s) return;
    if (location.hash !== hash) {
      syncStatus(s, "阅读位置已变化，未替换当前内容，请再次检查");
      return;
    }
    const scrollY=window.scrollY;
    candidate.checkedAt=new Date().toISOString();
    if(prepared)candidate.pages=[{id:item?.id||"biren",content:prepared,accessedAt:Date.now()}];
    if(!await persist(candidate,{reports:nextLibrary,expectedRef,owner:s})){
      if(session===s)syncStatus(s,"其他标签页已先更新缓存，请再次检查");
      return;
    }
    if(session!==s||location.hash!==hash)return;
    session=candidate;
    library=nextLibrary;
    active=undefined;
    await route(prepared,view);
    if(session===candidate){
      if(!prepared&&!active)window.scrollTo(0,scrollY);
      syncStatus(candidate,"已更新");
    }
  } catch (error) {
    if (session === s && !revoke(s, error)) syncStatus(s, "检查失败，保留本地版本。" + error.message);
  } finally { if (session?.controller === s.controller) button.disabled = false; }
}
$("check-updates").addEventListener("click", () => checkUpdates());

function stats() {
  const unread = library.filter(({ id }) => !flag(id,"read")).length;
  $("stats").textContent = library.length + " 篇报告 · " + unread + " 篇未读 · 2 个订阅主题";
}

let listView=null, restorePending=false, readingFrame=0;
const listPositions=new Map();
try{history.scrollRestoration='manual';}catch{}
function rememberList(){if(listView===null)return;listPositions.set(listView,window.scrollY);
  if(!$('search').value)try{sessionStorage.setItem('weeklyledger.archive-scroll.'+topic,String(window.scrollY));}catch{}
}
function listOffset(){if(listPositions.has(listView))return listPositions.get(listView);if($('search').value)return 0;
  try{return Math.max(0,Number(sessionStorage.getItem('weeklyledger.archive-scroll.'+topic))||0);}catch{return 0;}
}
const listKey=()=>topic+'|'+$('search').value;
const isUnread=item=>!flag(item.id,"read");
function listReports(selected) {
  stats();
  for(const button of document.querySelectorAll('[data-topic]')){
    const name=button.dataset.topic;
    if(!['ai-infra','agent'].includes(name))continue;
    button.textContent=topics[name]+' · '+library.filter(item=>item.topic===name&&isUnread(item)).length+' 未读';
  }
  archive.replaceChildren();
  const query = $("search").value.trim().toLowerCase();
  let year;
  for (const item of library) {
    if(topic==="unread"&&!isUnread(item))continue;
    if (topic === "unread" ? false : topic === "saved" ? !flag(item.id,"saved") : topic !== "all" && topic !== item.topic) continue;
    if (![item.title, item.id, ...(item.tags ?? [])].join(" ").toLowerCase().includes(query)) continue;
    const nextYear = item.date.slice(0, 4);
    if (nextYear !== year) {
      archive.append(element("h3", nextYear));
      year = nextYear;
    }
    const link = element("a", item.title);
    link.href = "#report/" + item.id;
    if (item.id === selected) link.setAttribute("aria-current", "page");
    link.append(element("small", item.date + " · " + topics[item.topic] + (flag(item.id,"read") ? " · 已读" : "")));
    archive.append(link);
  }
  if (!archive.children.length) archive.append(element("p", "没有匹配的报告。"));
}

function saveFlag(id,field,value) {
  writeReading(readingKey(id,field),value);
  if(library)listReports(active?.id);
  refreshReadingControls?.();
}

function appendSources(target,sources) {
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
  target.append(heading, list);
}

function chart(target,{ title, unit, points, note }) {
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
  target.append(figure);
}

function diagram(target,labels) {
  if (!labels?.length) return;
  const flow = element("ol");
  flow.className = "flow";
  flow.setAttribute("aria-label", "架构流程");
  for (const label of labels) flow.append(element("li", label));
  target.append(element("h2", "架构流程"), flow);
}

function simulator(target) {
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
  target.append(figure);
}

function savedProgress(item) { return progressFor(item); }

function updateProgress(value) {
  $("progress").value = value;
  $("progress-label").textContent = "阅读进度 " + value + "%";
}

function buildReport(item, markdown, data, items=library) {
  const target=document.createDocumentFragment(), toc=document.createDocumentFragment();
  const title=element("h1",item.title);
  const meta=element("p",item.date+" · "+topics[item.topic]+" · 公开来源历史摘编");
  meta.className="meta";
  const actions=element("div");actions.className="actions";
  const buttons=[];
  for(const [key,on,off] of [["saved","取消收藏","收藏"],["read","标为未读","标为已读"]]){
    const button=element("button");
    buttons.push(()=>{const value=flag(item.id,key);button.textContent=value?on:off;button.setAttribute("aria-pressed",String(Boolean(value)));});
    button.onclick=()=>saveFlag(item.id,key,button.getAttribute("aria-pressed")!=="true");
    actions.append(button);
  }
  const {output}=renderMarkdown(markdown);
  const first=output.firstElementChild;
  if(first?.tagName==='H2'&&first.textContent===item.title){title.id=first.id;first.remove();}
  target.append(meta,title,actions,output);
  diagram(target,data.flow);
  for(const value of data.charts??[])chart(target,value);
  if(data.simulator==="gpu-sharing")simulator(target);
  appendSources(target,data.sources);
  const footer=element('div');footer.className='actions reading-footer';
  const mark=element('button'),next=element('a','下一篇未读');
  function refresh(){
    buttons.forEach(update=>update());
    mark.textContent=isUnread(item)?'标为已读':'已读';mark.disabled=!isUnread(item);
    const after=items.slice(items.indexOf(item)+1),before=items.slice(0,items.indexOf(item));
    const nextItem=[...after,...before].find(x=>x.topic===item.topic&&isUnread(x))||[...after,...before].find(isUnread);
    next.hidden=!nextItem;if(nextItem)next.href='#report/'+nextItem.id;
  }
  mark.onclick=()=>saveFlag(item.id,'read',true);
  footer.append(mark,next);target.append(footer);refresh();
  for(const [index,heading] of [...target.querySelectorAll('h2,h3,h4')].entries()){
    heading.id||='extra-'+index;
    const link=element('a',heading.textContent);
    link.href='#report/'+item.id+'/'+heading.id;
    link.dataset.heading=heading.id;toc.append(link);
  }
  return {target,toc,refresh};
}
function showReport(item,{target,toc,refresh}){
  report.replaceChildren(target);$('toc').replaceChildren(toc);
  active=item;refreshReadingControls=refresh;refresh();
  updateProgress(savedProgress(item));
  $('reading').hidden=false;$('mobile-toc').hidden=!$('toc').children.length;
}
function buildTracker(data){
  const target=document.createDocumentFragment();
  target.append(element('h1','壁仞科技追踪'));
  for(const item of data.events)target.append(element('h2',item.label),element('p',item.date+' · '+item.summary));
  for(const value of data.charts??[])chart(target,value);
  appendSources(target,data.sources);
  return target;
}

function jump(section,resume=false,restoreHistory=false){
  const item=active,state=item&&positionFor(item),previous=history.state?.weeklyPosition;
  restorePending=true;
  const canRestore=restoreHistory&&item&&previous?.id===item.id&&previous.revision===item.contentRevision&&Number.isFinite(previous.y);
  const anchor=section?document.getElementById(section):resume&&state?.heading?document.getElementById(state.heading):null;
  let y=anchor?window.scrollY+anchor.getBoundingClientRect().top-80:0;
  if(canRestore)y=previous.y;
  else if(!section&&resume&&item&&state){
    if(anchor)y+=Number.isFinite(state.offset)?state.offset:0;
    else if(!state.heading&&Number.isFinite(state.offset))y=Math.max(0,window.scrollY+report.getBoundingClientRect().top+state.offset);
  }
  window.scrollTo(0,Math.max(0,y));
  requestAnimationFrame(()=>{restorePending=false;trackReading(false);});
}
function rememberHistory(item){
  try{history.replaceState({...history.state,weeklyPosition:{id:item.id,revision:item.contentRevision,y:window.scrollY}},'');}catch{}
}
function trackReading(store=true){
  if(!active||restorePending)return;
  const b=report.getBoundingClientRect(),current=[...report.querySelectorAll('h2[id],h3[id],h4[id]')].filter(h=>h.getBoundingClientRect().top<=81).at(-1);
  for(const a of $('toc').children){if(a.dataset.heading===current?.id)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');}
  const value=Math.round(100*Math.max(0,Math.min(1,(innerHeight-b.top)/Math.max(1,b.height))));
  if(store&&b.top<innerHeight){
    const base=current?current.getBoundingClientRect().top-80:b.top;
    saveProgress(active,value,{heading:current?.id||null,offset:Math.round(-base)});
  }
  rememberHistory(active);
  updateProgress(savedProgress(active));
}

async function readReport(id, signal, s) {
  const path = "reports/" + id;
  const [markdown, data] = await Promise.all([
    readFile(path + "/report.md", signal, s),
    readFile(path + "/data.json", signal, s).then(JSON.parse),
  ]);
  validateReportData(data);
  return { markdown, data };
}

async function readTracker(signal, s) {
  const tracker = JSON.parse(await readFile("trackers/biren.json", signal, s));
  validateTracker(tracker);
  return { tracker };
}

async function route(prepared,preparedView,restoreHistory=false) {
  const s = session;
  if (!library) return;
  const hash = location.hash.slice(1);
  const match = /^report\/(.+\/W\d\d)(?:\/((?:section|extra)-\d+|sources))?$/.exec(hash);
  const id = match?.[1];
  if (id && active?.id === id) {
    jump(match[2],false,restoreHistory);
    return;
  }
  routeRequest?.abort();
  routeRequest = new AbortController();
  const signal = routeRequest.signal;
  if(listView!==null){rememberList();listView=null;}
  active = refreshReadingControls = undefined;
  $("mobile-toc").hidden=true;
  $("reading").classList.remove("toc-show");
  $("mobile-toc").setAttribute("aria-expanded","false");
  $("reading").hidden = true;
  const category = /^topic\/(all|ai-infra|agent|saved|unread)$/.exec(hash)?.[1];
  if (!hash || category) topic = category || "all";
  const isList = !hash || Boolean(category);
  $("archive-area").hidden = !isList;
  report.hidden = isList;
  listReports(id);
  showCurrentTopic();
  if (isList) {
    report.replaceChildren();
    listView=listKey();
    window.scrollTo(0,listOffset());
    return;
  }
  if (hash === "biren") {
    report.replaceChildren(element("h1", "壁仞科技追踪"), element("p", "正在读取公开披露…"));
    try {
      const page = prepared ?? cachedPage(s, "biren") ?? await readTracker(signal, s);
      if (signal.aborted || session !== s) return;
      report.replaceChildren(preparedView??buildTracker(page.tracker));
      await rememberPage(s,"biren",page);
      if(signal.aborted||session!==s)return;
      jump();
    } catch (error) {
      if (!signal.aborted && session === s && !revoke(s, error)) report.replaceChildren(element("p", error.message));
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
    const page = prepared ?? cachedPage(s, item.id) ?? await readReport(item.id, signal, s);
    if (signal.aborted || session !== s) return;
    showReport(item,preparedView??buildReport(item,page.markdown,page.data));
    jump(match[2],true,restoreHistory);
    await rememberPage(s,item.id,page);
  } catch (error) {
    if (!signal.aborted && session === s && !revoke(s, error)) report.replaceChildren(element("p", error.message));
  }
}

for (const button of document.querySelectorAll("[data-topic]")) {
  button.setAttribute("aria-pressed", button.dataset.topic === topic);
  button.addEventListener("click", () => {
    const hash = "#topic/" + button.dataset.topic;
    if (location.hash === hash) route();
    else location.hash = hash;
  });
}
$("search-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!library) return;
  if (!$("archive-area").hidden) listReports();
  else {
    const hash = "#topic/" + (location.hash === "#biren" ? "all" : topic);
    if (location.hash === hash) route();
    else location.hash = hash;
  }
});
$("search").addEventListener("input", () => {
  if (library && !$("archive-area").hidden) listReports();
});
window.addEventListener("hashchange", () => route(undefined,undefined,true));
$("mobile-toc").onclick=()=>{const open=$("reading").classList.toggle("toc-show");$("mobile-toc").setAttribute("aria-expanded",open);};
$("toc").addEventListener("click",()=>{if(active)rememberHistory(active);$("reading").classList.remove("toc-show");$("mobile-toc").setAttribute("aria-expanded","false");});
window.addEventListener("scroll",()=>{if(!readingFrame)readingFrame=requestAnimationFrame(()=>{readingFrame=0;rememberList();trackReading();});},{passive:true});

function disconnect(message = "连接私有数据仓后即可阅读周报。") {
  session?.controller.abort();
  routeRequest?.abort();
  session = library = active = refreshReadingControls = undefined;
  $("connect").hidden = false;
  $("sidebar-disconnect").hidden = true;
  $("check-updates").disabled = false;
  $("sync-detail").textContent = "";
  $("stats").textContent = "";
  $("search").value = "";
  archive.replaceChildren();
  report.replaceChildren();
  $("toc").replaceChildren();
  $("mobile-toc").hidden=true;listPositions.clear();listView=null;
  $("library").hidden = $("stats").hidden = $("topics").hidden = $("archive-area").hidden = true;
  $("status").hidden = false;
  $("status").textContent = message;
}

$("connect").addEventListener("click", () => connection.showModal());
$("close").addEventListener("click", () => connection.close());
function storedToken(storageName) {
  try { return window[storageName].getItem(tokenKey) ?? ""; } catch { return ""; }
}

window.addEventListener("storage", event => {
  if(event.storageArea===localStorage && (event.key?.startsWith(readingPrefix)||event.key==="weeklyledger.reading") && library){
    if(event.key?.startsWith(readingPrefix)&&!/\.progress\.|\.position$/.test(event.key)){listReports(active?.id);refreshReadingControls?.();}
    else if(event.key==="weeklyledger.reading"){listReports(active?.id);refreshReadingControls?.();}
    if(active)updateProgress(savedProgress(active));
  }
  if(event.key===cacheKey&&session?.cache?.store===event.storageArea&&!$("check-updates").disabled){
    const cached=cacheSnapshot(session);
    if(cached&&cached.ref!==session.ref)syncStatus(session,"其他标签页已更新缓存，当前阅读仍保持原版本；可检查更新");
  }
  if (session?.cache?.store === event.storageArea && (event.key === tokenKey || event.key === null)
      && event.newValue !== session.token) disconnect("连接已变更，请重新连接。");
});

function clearToken() {
  for (const name of ["sessionStorage", "localStorage"]) {
    try {
      const storage = window[name];
      storage.removeItem(cacheKey);
      storage.removeItem(tokenKey);
    } catch {}
  }
}

function disconnectUser() {
  clearToken();
  disconnect();
  $("credentials").reset();
  $("connection-status").textContent = "";
  connection.close();
}
$("disconnect").addEventListener("click", disconnectUser);
$("sidebar-disconnect").addEventListener("click", disconnectUser);

$("credentials").addEventListener("submit", (event) => {
  event.preventDefault();
  const { token, remember } = event.currentTarget.elements;
  const value = token.value.trim();
  if (!value) return;
  token.value = "";
  connect(value, remember.checked);
});

function showLibrary() {
  $("connect").hidden = true;
  $("sidebar-disconnect").hidden = false;
  $("library").hidden = $("stats").hidden = $("topics").hidden = false;
  $("status").hidden = true;
  $("connection-status").textContent = "已连接。";
}

async function connect(token, remember) {
  disconnect("正在验证 GitHub 连接…");
  const controller = new AbortController();
  const candidate = { token, controller, pages: [] };
  session = candidate;
  $("connection-status").textContent = "正在验证私有仓库…";
  try {
    if (remember === undefined) {
      const snapshot = await openCache(candidate, !storedToken("sessionStorage"));
      if (session !== candidate) return;
      if (snapshot) {
        const { reports, ...state } = snapshot;
        Object.assign(candidate, state);
        library = reports;
        showLibrary();
        route();
        checkUpdates(true);
        return;
      }
    }
    candidate.ref = await latestRef(candidate);
    if (session !== candidate) return;
    const nextLibrary = await readIndex(candidate);
    if (session !== candidate) return;
    library = nextLibrary;
    candidate.checkedAt = new Date().toISOString();
    syncStatus(candidate, "已连接 · 只读");
    if (remember !== undefined) {
      clearToken();
      try { window[remember ? "localStorage" : "sessionStorage"].setItem(tokenKey, token); } catch {}
      await openCache(candidate, remember);
      if (session !== candidate) return;
    }
    showLibrary();
    await persist(candidate);
    if(session!==candidate)return;
    connection.close();
    route();
  } catch (error) {
    if (controller.signal.aborted || revoke(candidate, error)) return;
    disconnect(error.message);
    $("connection-status").textContent = error.message;
  }
}

const rememberedToken = storedToken("localStorage");
const savedToken = storedToken("sessionStorage") || rememberedToken;
$("credentials").elements.remember.checked = Boolean(rememberedToken);
if (savedToken) connect(savedToken);

// Only check the previous year's manual review once per day, never in the
// native isolated WebView (the annual assets are not bundled in Android).
{
 let annualStarted=false;
 const startAnnual=()=>{
  if(typeof location==='undefined'||annualStarted||location.hostname.endsWith('.appassets.androidplatform.net')||location.port==='8768')return;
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
