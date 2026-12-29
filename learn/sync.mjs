const api = "https://api.github.com/repos/He1senbergg/LearnLedger-Data";
const tokenKey = "learnledger-token";
const lastSyncKey = "learnledger.sync.last.v1";
const conflictKey = "learnledger.sync.conflicts.v1";
export const boardKey = "learnledger.board.v1";

export function readBoard() {
  const value = localStorage.getItem(boardKey);
  if (value === null) {
    return { tasks: validateTasks(JSON.parse(localStorage.getItem("learnledger.tasks.v1") ?? "[]"), "本地"), baseline: [] };
  }
  const board = JSON.parse(value);
  validateTasks(board.tasks, "本地");
  validateTasks(board.baseline, "上次同步");
  return board;
}

export function writeBoard(board) {
  localStorage.setItem(boardKey, JSON.stringify(board));
}

function decode(content) {
  return new TextDecoder().decode(Uint8Array.from(atob(content), (char) => char.charCodeAt(0)));
}

function encode(text) {
  return btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));
}


function plain(task) {
  return task !== null && typeof task === "object" && !Array.isArray(task);
}

function validateTasks(tasks, label) {
  const ids = new Set();
  if (!Array.isArray(tasks) || tasks.some((task) => {
    if (!plain(task) || typeof task.id !== "string" || !task.id || ids.has(task.id) ||
        typeof task.title !== "string" || !["now", "plan", "quick", "later"].includes(task.quadrant) ||
        typeof task.completed !== "boolean" || (task.notes != null && typeof task.notes !== "string")) return true;
    ids.add(task.id);
    return false;
  })) throw Error(label + "学习事项格式有误，未改写任何记录。");
  return tasks;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (plain(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}

function equal(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function valueAt(task, key) {
  return task && Object.hasOwn(task, key) ? task[key] : undefined;
}

const completionFields = ["completed", "completedAt"];
function completionOf(task) {
  return Object.fromEntries(completionFields.filter(key => task && Object.hasOwn(task, key)).map(key => [key, task[key]]));
}

export function setTaskCompleted(task, completed, now = new Date()) {
  if (task.completed === completed) return task;
  const { completedAt, ...rest } = task;
  return completed ? { ...rest, completed: true, completedAt: now.toISOString() } : { ...rest, completed: false };
}

export function mergeTasks(remote, local, baseline, selections = new Map()) {
  validateTasks(remote, "云端");
  validateTasks(local, "本地");
  validateTasks(baseline, "上次同步");
  const maps = [remote, local, baseline].map((items) => new Map(items.map((task) => [task.id, task])));
  const ids = new Set([...maps[0].keys(), ...maps[1].keys(), ...maps[2].keys()]);
  const tasks = [], conflicts = [];
  for (const id of ids) {
    const [cloud, device, before] = maps.map((map) => map.get(id));
    const label = device?.title || cloud?.title || before?.title || id;
    function resolve(field, a, b, base) {
      const key = JSON.stringify([id, field ?? null, ...[a, b, base].map((value) => value === undefined ? [] : [canonical(value)])]);
      const selection = selections.get(key);
      if (selection === "local") return a;
      if (selection === "remote") return b;
      conflicts.push({ key, label, field, local: a, remote: b, base });
      return a;
    }
    let merged;
    if (equal(device, cloud)) merged = device;
    else if (equal(device, before)) merged = cloud;
    else if (equal(cloud, before)) merged = device;
    else if (!device || !cloud) merged = resolve(null, device, cloud, before);
    else {
      const mergeField = (field, a, b, base) => equal(a, b) || equal(b, base) ? a : equal(a, base) ? b : resolve(field, a, b, base);
      merged = Object.fromEntries([...new Set([...Object.keys(cloud), ...Object.keys(device), ...Object.keys(before ?? {})])].flatMap((field) => {
        if (completionFields.includes(field)) return [];
        const value = mergeField(field, ...[device, cloud, before].map(record => valueAt(record, field)));
        return value === undefined ? [] : [[field, value]];
      }));
      Object.assign(merged, mergeField("completed", ...[device, cloud, before].map(completionOf)));
    }
    if (merged !== undefined) tasks.push(merged);
  }
  return { tasks, conflicts };
}

function readLastSync() {
  try { return localStorage.getItem(lastSyncKey); } catch { return null; }
}

export function startSync(render) {
  const node = (id) => document.getElementById(id);
  const form = node("connect"), message = node("sync-message"), dialog = node("sync-dialog");
  const state = node("sync-state"), details = node("sync-details"), conflictList = node("sync-conflicts");
  const disconnect = node("disconnect"), refresh = node("sync-now"), stop = node("sync-stop"),
    apply = node("sync-apply"), choices = new Map();
  const labels = {
    local: "仅本地", connecting: "连接中", reading: "读取云端", writing: "正在上传",
    pending: "待同步", synced: "已同步", conflict: "待处理冲突", paused: "已暂停", error: "同步失败",
  };
  const fields = { title: "学习事项", quadrant: "象限", notes: "备注", completed: "完成状态" };
  let session, running = false, queued = false, paused = false, blocked = false, typing;
  let retryTimer, retryAttempts = 0;
  let conflicts = [];
  try {
    const saved = JSON.parse(localStorage.getItem(conflictKey) ?? "[]");
    if (Array.isArray(saved)) conflicts = saved;
  } catch {}

  function setConflicts(next) {
    conflicts = next;
    for (const key of choices.keys()) {
      if (!next.some((item) => item.key === key)) choices.delete(key);
    }
    try {
      if (next.length) localStorage.setItem(conflictKey, JSON.stringify(next));
      else localStorage.removeItem(conflictKey);
    } catch { /* Board data is authoritative; conflicts can be rebuilt. */ }
  }

  function describe(value, field) {
    if (value === undefined) return field ? "未填写" : "删除事项";
    if (!field) return [value.title || "未命名事项", ({ now:"优先学", plan:"计划学", quick:"快速补", later:"有空再学" })[value.quadrant] || value.quadrant, value.completed ? "已完成" : "待学", value.notes].filter(Boolean).join(" · ");
    if (field === "completed") {
      const completed = typeof value === "boolean" ? value : value.completed;
      const date = typeof value === "object" && value.completedAt;
      return completed ? "已完成" + (date ? " · " + date : " · 日期未记录") : "待学";
    }
    if (field === "quadrant") return ({ now:"优先学", plan:"计划学", quick:"快速补", later:"有空再学" })[value] ?? String(value);
    return typeof value === "string" ? value || "（空）" : JSON.stringify(value);
  }

  function renderChoices() {
    conflictList.hidden = !conflicts.length;
    const fragment = document.createDocumentFragment();
    for (const [index, item] of conflicts.entries()) {
      const group = document.createElement("fieldset"), label = document.createElement("legend");
      label.textContent = item.label + " · " + (item.field ? fields[item.field] ?? item.field : "删除与修改冲突");
      group.append(label);
      for (const [side, name] of [["local", "本机"], ["remote", "云端"]]) {
        const option = document.createElement("label"), input = document.createElement("input");
        const value = document.createElement("span");
        input.type = "radio";
        input.name = "learn-conflict-" + index;
        input.checked = choices.get(item.key) === side;
        input.disabled = running;
        value.textContent = name + "：" + describe(item[side], item.field);
        input.addEventListener("change", () => {
          choices.set(item.key, side);
          apply.disabled = !conflicts.every((conflict) => choices.has(conflict.key));
        });
        option.append(input, value);
        group.append(option);
      }
      fragment.append(group);
    }
    conflictList.replaceChildren(fragment);
    apply.hidden = !conflicts.length;
    apply.disabled = !session || running || !conflicts.every((item) => choices.has(item.key));
  }

  function show(phase, text) {
    state.textContent = labels[phase];
    state.dataset.tone = phase === "synced" ? "ready" : ["conflict", "pending", "paused", "error"].includes(phase) ? "attention" : "";
    message.textContent = text;
    let pending = "待同步：无法读取";
    try {
      const { tasks, baseline } = readBoard();
      const before = new Map(baseline.map((task) => [task.id, task]));
      const now = new Map(tasks.map((task) => [task.id, task]));
      const count = [...new Set([...before.keys(), ...now.keys()])].filter((id) => !equal(before.get(id), now.get(id))).length;
      pending = "待同步：" + count + " 项";
    } catch {}
    const time = readLastSync();
    details.textContent = pending + " · 上次成功：" + (time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString() : "尚未完成");
    form.hidden = Boolean(session) && (phase !== "error" || !blocked);
    node("sync-help").hidden = form.hidden;
    disconnect.hidden = refresh.hidden = !session;
    refresh.disabled = running;
    refresh.textContent = phase === "error" ? "重试" : paused ? "继续同步" : "立即同步";
    stop.hidden = !session || paused;
    renderChoices();
  }

  function ensureActive(connection, signal) {
    if (session !== connection || signal.aborted) throw new DOMException("同步已停止", "AbortError");
  }

  async function request(connection, signal, path, body) {
    let response;
    try {
      response = await fetch(api + path, {
        method: body ? "PUT" : "GET", cache: "no-store", redirect: "error", signal,
        headers: {
          Authorization: "Bearer " + connection.token,
          Accept: "application/vnd.github+json",
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });
    } catch (error) {
      if (error instanceof TypeError) error.retryable = true;
      throw error;
    }
    if (!response.ok) {
      const rateLimited = response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")));
      const error = Error(!rateLimited && [401, 403, 404].includes(response.status)
        ? "无法访问私有仓库。请检查令牌有效期和 Contents 读写权限。"
        : "GitHub 同步失败（" + response.status + "）。");
      error.status = response.status;
      error.retryable = rateLimited || response.status === 408 || response.status >= 500;
      if (rateLimited) {
        const after = response.headers.get("retry-after");
        const reset = response.headers.get("x-ratelimit-reset");
        error.retryAfter = after ? (/^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now())
          : reset ? Number(reset) * 1000 - Date.now() : 0;
      }
      throw error;
    }
    return response.json();
  }

  async function synchronize(connection, signal, useChoices) {
    ensureActive(connection, signal);
    if (!connection.verified) {
      show("connecting", "正在验证 GitHub 私有仓库…");
      const repo = await request(connection, signal, "");
      ensureActive(connection, signal);
      if (repo.private !== true) throw Error("数据仓库必须是私有仓库。");
      connection.verified = true;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      ensureActive(connection, signal);
      show("reading", "正在读取云端学习事项…");
      const file = await request(connection, signal, "/contents/tasks.json");
      ensureActive(connection, signal);
      if (file.encoding !== "base64" || typeof file.content !== "string" || typeof file.sha !== "string" || !file.sha) {
        throw Error("云端文件无法读取或版本缺失。");
      }
      const remote = JSON.parse(decode(file.content));
      const local = readBoard();
      const result = mergeTasks(remote, local.tasks, local.baseline, useChoices ? choices : new Map());
      if (result.conflicts.length) {
        // Do not accept a choice that was made against changed task data.
        const all = mergeTasks(remote, local.tasks, local.baseline).conflicts;
        setConflicts(all);
        return ["conflict", "本机与云端都改了同一字段，或一端删除而另一端修改。请选择；未向云端写入。"];
      }
      const merged = result.tasks;
      if (!equal(remote, merged)) {
        show("writing", "正在上传已核对的改动…");
        try {
          await request(connection, signal, "/contents/tasks.json", {
            message: "Sync LearnLedger tasks", content: encode(JSON.stringify(merged, null, 2) + "\n"), sha: file.sha,
          });
        } catch (error) {
          // The content SHA is a compare-and-swap. Re-read before retrying; never reuse the stale payload.
          if (error.status === 409) continue;
          throw error;
        }
      }
      ensureActive(connection, signal);
      const latest = readBoard();
      const rebased = mergeTasks(merged, latest.tasks, local.tasks);
      if (rebased.conflicts.length) {
        // Preserve the in-flight original and latest local edits. On reload, comparing this
        // base with the live cloud regenerates both the unresolved conflicts and safe merges.
        writeBoard({ ...latest, baseline: local.tasks });
        choices.clear();
        setConflicts(rebased.conflicts);
        try { localStorage.setItem(lastSyncKey, new Date().toISOString()); } catch {}
        return ["conflict", "部分内容已同步；上传期间又出现冲突，本地新改动仍在。请选择。"];
      }
      if (!equal(latest, { ...latest, tasks: rebased.tasks, baseline: merged })) {
        writeBoard({ ...latest, tasks: rebased.tasks, baseline: merged });
      }
      if (!equal(rebased.tasks, latest.tasks)) render(rebased.tasks);
      choices.clear();
      setConflicts([]);
      try { localStorage.setItem(lastSyncKey, new Date().toISOString()); } catch {}
      if (connection.remember) {
        try { localStorage.setItem(tokenKey, connection.token); }
        catch { connection.couldNotRemember = true; }
      }
      if (!equal(rebased.tasks, merged)) {
        queued = true;
        return ["pending", "新改动已保存在本机，等待上传。"];
      }
      return ["synced", connection.couldNotRemember ? "已同步，但浏览器无法记住令牌。" : "本机与云端已同步。"];
    }
    throw Object.assign(Error("云端持续更新，请稍后重试。"), { retryable: true });
  }

  function resetRetry() {
    window.clearTimeout(retryTimer);
    retryTimer = undefined;
    retryAttempts = 0;
  }

  function scheduleRetry(delay) {
    const backoff = Math.min(60000, 2000 * 2 ** Math.min(retryAttempts++, 5));
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined;
      refreshVisible();
    }, Math.min(2147483647, Math.max(backoff, Number.isFinite(delay) ? delay : 0)));
  }

  async function sync({ manual = false, useChoices = false } = {}) {
    if (!session || (!manual && (paused || blocked || conflicts.length || retryTimer !== undefined || navigator.onLine === false))) return;
    if (running) { queued = true; return; }
    if (manual) resetRetry();
    running = true;
    paused = blocked = false;
    const connection = session, abort = new AbortController();
    connection.abort = abort;
    const timeout = window.setTimeout(() => abort.abort("timeout"), 30000);
    let finalStatus = ["pending", "已保存在本机，等待同步。"], retryDelay;
    try {
      const run = () => {
        return synchronize(connection, abort.signal, useChoices);
      };
      finalStatus = navigator.locks
        ? await navigator.locks.request(boardKey + ".sync", { signal: abort.signal }, run)
        : await run();
    } catch (error) {
      if (paused) finalStatus = ["paused", "已暂停，可继续编辑。若上传已发出，恢复时会重新确认云端。"];
      else {
        const timedOut = abort.signal.reason === "timeout";
        const retryable = !conflicts.length && (timedOut || error.retryable === true);
        if (retryable) retryDelay = error.retryAfter || 0;
        const reason = timedOut ? "同步超时。" : error instanceof SyntaxError ? "学习事项文件无法解析。" :
          error instanceof TypeError && retryable ? "无法连接 GitHub API，请检查网络。" : error.message || "无法连接 GitHub。";
        finalStatus = ["error", reason + " 本地改动仍在。" + (retryable ? " 网络恢复后自动重试。" : " 请检查后手动重试。")];
      }
    } finally {
      window.clearTimeout(timeout);
      running = false;
      const again = queued;
      queued = false;
      if (session === connection) {
        blocked = finalStatus[0] === "error" && retryDelay === undefined;
        if (retryDelay !== undefined && !paused) scheduleRetry(retryDelay);
        else resetRetry();
        show(...finalStatus);
      }
      if (again && session && !paused && (session !== connection || !["error", "conflict"].includes(finalStatus[0]))) void sync({ manual: session !== connection });
    }
  }

  function connect(token, remember) {
    session?.abort?.abort();
    choices.clear();
    session = { token, remember };
    paused = blocked = false;
    resetRetry();
    show("connecting", "正在连接 GitHub…");
    // A stored conflict may be stale after reconnecting; only re-read, never apply old choices.
    if (running) queued = true;
    else void sync({ manual: true });
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const token = form.elements.token.value.trim();
    if (!/^[\x21-\x7e]+$/.test(token)) {
      show("error", "请输入有效的 GitHub 令牌。");
      return;
    }
    try { localStorage.removeItem(tokenKey); } catch {}
    connect(token, form.elements.remember.checked);
    form.elements.token.value = "";
  });
  disconnect.addEventListener("click", () => {
    session?.abort?.abort();
    session = undefined;
    paused = blocked = false;
    resetRetry();
    choices.clear();
    try { localStorage.removeItem(tokenKey); } catch {}
    show("local", "仅保存在当前浏览器。未同步改动仍在。");
  });
  stop.addEventListener("click", () => {
    paused = true;
    queued = false;
    resetRetry();
    session?.abort?.abort();
    show("paused", "已暂停，可继续编辑。若上传已发出，恢复时会重新确认云端。");
  });
  refresh.addEventListener("click", () => void sync({ manual: true }));
  apply.addEventListener("click", () => void sync({ manual: true, useChoices: true }));
  node("open-sync").addEventListener("click", () => dialog.showModal());
  node("close-sync").addEventListener("click", () => dialog.close());
  const refreshVisible = () => { if (!document.hidden) void sync(); };
  window.addEventListener("focus", refreshVisible);
  window.addEventListener("online", refreshVisible);
  document.addEventListener("visibilitychange", refreshVisible);
  window.setInterval(refreshVisible, 20000);

  show("local", "仅保存在当前浏览器。");
  try {
    const stored = localStorage.getItem(tokenKey);
    if (stored) connect(stored, true);
  } catch {}
  return () => {
    choices.clear();
    if (!running) {
      if (!session) show("local", "已保存在当前浏览器。");
      else if (paused) show("paused", "已保存在本机，待恢复同步。");
      else if (blocked) show("error", "新改动已保存在本机。请手动重试同步。");
      else if (retryTimer !== undefined) show("error", "新改动已保存在本机。网络恢复后自动重试同步。");
      else if (conflicts.length) show("conflict", "本地已保存。请重新读取云端，确认当前的冲突内容。");
      else show("pending", "已保存在本机，等待同步。");
    }
    window.clearTimeout(typing);
    typing = window.setTimeout(() => {
      if (session && !paused && !blocked) void sync({ manual: Boolean(conflicts.length) });
    }, 600);
  };
}
