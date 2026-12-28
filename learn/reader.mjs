const repo = "https://api.github.com/repos/He1senbergg/LearnLedger-Data";
const readerTokenKey = "learnledger.reader.token.v1";

// Never load an editor token, merge drafts or write to the local board.
export async function readCloudTasks(token, signal) {
  async function get(path) {
    const response = await fetch(repo + path, {
      method: "GET", cache: "no-store", credentials: "omit", redirect: "error", signal,
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
    });
    if (!response.ok) {
      const reason = {
        401: "令牌无效或已过期。",
        403: "请检查 Contents 读取权限或 GitHub 请求限额。",
        404: "请确认令牌已授权 LearnLedger-Data，且仓库包含 tasks.json。",
      };
      const error = Error("GitHub " + response.status + " · " + (reason[response.status] || "读取失败，请稍后重试。"));
      error.status = response.status;
      throw error;
    }
    return response.json();
  }
  if ((await get("")).private !== true) throw Error("数据仓库必须是私有仓库。");
  const file = await get("/contents/tasks.json");
  if (file.encoding !== "base64" || !file.content) throw Error("无法读取云端任务文件。");
  const bytes = Uint8Array.from(atob(file.content), c => c.charCodeAt(0));
  const tasks = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(tasks) || tasks.some(task => !task || typeof task.title !== "string" ||
      !["now", "plan", "quick", "later"].includes(task.quadrant))) {
    throw Error("云端任务格式有误。");
  }
  return tasks;
}

export function startReader(render) {
  const node = id => document.getElementById(id);
  const dialog = node("sync-dialog"), form = node("connect"), state = node("sync-state");
  const message = node("sync-message"), details = node("sync-details"), help = node("sync-help");
  const refresh = node("sync-now"), disconnect = node("disconnect");
  const prompt = "只显示云端任务，保留本机草稿，不上传任何改动。";
  let token = "", remember = false, active, lastRead = "", lastContent, retryable = false;
  node("sync-title").textContent = "只读模式";
  node("sync-label").textContent = "只读模式";
  node("subtitle").textContent = "云端学习计划 · 只读";
  node("open-sync").onclick = () => dialog.showModal();
  node("close-sync").onclick = () => dialog.close();
  help.textContent = "只读模式只需为 LearnLedger-Data 开启 Contents 读取权限；年度回顾只读模式仅查看已生成的报告，不触发、不写入；勿为公司电脑配置写权限。";
  const annualHelp=node("annual-sync-help");if(annualHelp)annualHelp.textContent="年度回顾只读模式不触发任务或写入；如仅查看已生成的报告，可另用 AnnualReview-Data Contents 只读令牌。公司电脑不需要配置写权限。";
  form.querySelector("button").textContent = "只读连接";
  refresh.textContent = "刷新任务";
  disconnect.textContent = "断开并清屏";
  node("study").hidden = true;

  function show(label, text, tone = "") {
    state.textContent = label;
    state.dataset.tone = tone;
    message.textContent = text;
    node("status").textContent = lastRead ? "" : tone === "attention" ? text :
      token ? "正在读取云端学习事项…" : "点击右上角的「只读模式」连接 GitHub，查看云端学习计划。";
    details.hidden = !lastRead;
    details.textContent = "上次读取 · " + lastRead;
    form.hidden = help.hidden = Boolean(token) && tone !== "attention";
    disconnect.hidden = refresh.hidden = !token;
    refresh.disabled = Boolean(active);
  }

  function forget() {
    try { localStorage.removeItem(readerTokenKey); } catch {}
  }

  async function load(manual = false) {
    if (active || !token) return;
    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort(), 30000);
    if (!lastRead || manual) show("读取中", "正在读取云端学习事项…");
    try {
      const tasks = await readCloudTasks(token, controller.signal);
      if (active !== controller) return;
      const content = JSON.stringify(tasks);
      // Keep the user's text selection intact during background refreshes.
      if (lastContent !== content) render(tasks);
      lastContent = content;
      node("study").hidden = false;
      lastRead = new Date().toLocaleString();
      active = null;
      retryable = false;
      let stored = true;
      if (remember) {
        try { localStorage.setItem(readerTokenKey, token); remember = false; } catch { stored = false; }
      }
      show("已读取", stored ? prompt : "已读取，但浏览器无法记住令牌。", "ready");
      if (manual && stored) dialog.close();
    } catch (error) {
      if (active !== controller) return;
      active = null;
      retryable = controller.signal.aborted || error instanceof TypeError || error.status >= 500 || error.status === 429;
      const reason = controller.signal.aborted ? "读取超时。" :
        error instanceof TypeError ? "无法连接 GitHub API，请检查网络。" :
        error instanceof SyntaxError ? "云端文件无法解析。" : error.message;
      show("读取失败", reason + (lastRead ? " 仍显示上次读取的内容。" : ""), "attention");
    } finally {
      clearTimeout(timer);
    }
  }

  function clearReader() {
    active?.abort();
    active = lastContent = undefined;
    lastRead = token = "";
    remember = retryable = false;
    forget();
    form.reset();
    render([]);
    node("summary").textContent = "";
    node("study").hidden = true;
    show("未连接", prompt);
  }
  form.onsubmit = event => {
    event.preventDefault();
    const value = form.elements.token.value.trim();
    const saveToken = form.elements.remember.checked;
    if (!/^[\x21-\x7e]+$/.test(value)) {
      show("令牌有误", "请输入有效的 GitHub 令牌。", "attention");
      return;
    }
    clearReader();
    token = value;
    remember = saveToken;
    void load(true);
  };
  disconnect.onclick = clearReader;
  refresh.onclick = () => void load(true);
  const update = () => {
    if (!document.hidden && (state.dataset.tone === "ready" || retryable)) void load();
  };
  document.addEventListener("visibilitychange", update);
  window.addEventListener("online", update);
  window.setInterval(update, 60000);
  show("未连接", prompt);
  try { token = localStorage.getItem(readerTokenKey) || ""; } catch {}
  if (token) void load();
  else dialog.showModal();
}
