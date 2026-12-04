const api = "https://api.github.com/repos/He1senbergg/LearnLedger-Data";
const tokenKey = "learnledger-token";
export const boardKey = "learnledger.board.v1";

export function readBoard() {
  const value = localStorage.getItem(boardKey);
  if (value === null) {
    return { tasks: JSON.parse(localStorage.getItem("learnledger.tasks.v1") ?? "[]"), baseline: [] };
  }
  const board = JSON.parse(value);
  if (!Array.isArray(board.tasks) || !Array.isArray(board.baseline)) throw Error("本地学习事项格式有误。");
  return board;
}

export function writeBoard(board) {
  localStorage.setItem(boardKey, JSON.stringify(board));
}

function merge(remote, local, baseline) {
  const merged = new Map(remote.map((task) => [task.id, task]));
  const previous = new Map(baseline.map((task) => [task.id, task]));
  const localIds = new Set(local.map((task) => task.id));
  for (const { id } of baseline) {
    if (!localIds.has(id)) merged.delete(id);
  }
  for (const task of local) {
    const before = previous.get(task.id);
    if (!before) {
      merged.set(task.id, task);
      continue;
    }
    const changed = Object.keys(task).filter((key) => task[key] !== before[key]);
    if (changed.length) {
      const combined = { ...(merged.get(task.id) ?? task) };
      for (const key of changed) combined[key] = task[key];
      merged.set(task.id, combined);
    }
  }
  return [...merged.values()];
}

function decode(content) {
  return new TextDecoder().decode(Uint8Array.from(atob(content), (char) => char.charCodeAt(0)));
}

function encode(text) {
  return btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));
}

export function startSync(render) {
  const form = document.querySelector("#connect");
  const message = document.querySelector("#sync-message");
  const disconnect = document.querySelector("#disconnect");
  const refresh = document.querySelector("#sync-now");
  let session;
  let running = false;
  let queued = false;
  let localRevision = 0;

  async function request(connection, path, body) {
    const response = await fetch(api + path, {
      method: body ? "PUT" : "GET",
      headers: {
        Authorization: "Bearer " + connection.token,
        Accept: "application/vnd.github+json",
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: connection.abort.signal,
    });
    if (!response.ok) {
      const error = Error(response.status === 401 || response.status === 403 || response.status === 404
        ? "无法访问私有仓库。请检查令牌有效期和 Contents 读写权限。"
        : "GitHub 同步失败（" + response.status + "）。");
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function sync() {
    if (!session) return;
    if (running) {
      queued = true;
      return;
    }
    running = true;
    const connection = session;
    try {
      if (!connection.verified) {
        const repo = await request(connection, "");
        if (repo.private !== true) throw Error("数据仓库必须是私有仓库。");
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const file = await request(connection, "/contents/tasks.json");
        const remote = JSON.parse(decode(file.content));
        if (!Array.isArray(remote)) throw Error("云端学习事项格式有误。");
        const local = readBoard();
        const merged = merge(remote, local.tasks, local.baseline);
        if (JSON.stringify(remote) !== JSON.stringify(merged)) {
          try {
            await request(connection, "/contents/tasks.json", {
              message: "Sync LearnLedger tasks",
              content: encode(JSON.stringify(merged, null, 2) + "\n"),
              sha: file.sha,
            });
          } catch (error) {
            if (error.status === 409) continue;
            throw error;
          }
        }
        if (session !== connection) return;
        const latest = readBoard();
        const tasks = merge(merged, latest.tasks, local.tasks);
        if (JSON.stringify(latest) !== JSON.stringify({ tasks, baseline: merged })) {
          writeBoard({ tasks, baseline: merged });
        }
        if (JSON.stringify(tasks) !== JSON.stringify(latest.tasks)) render(tasks);
        if (JSON.stringify(tasks) !== JSON.stringify(merged)) queued = true;
        connection.verified = true;
        if (connection.remember) {
          try {
            localStorage.setItem(tokenKey, connection.token);
          } catch {
            message.textContent = "已同步。本浏览器无法记住令牌。";
            return;
          }
        }
        message.textContent = "已同步 · " + new Date().toLocaleTimeString();
        return;
      }
      throw Error("云端有并发更新，将自动重试。");
    } catch (error) {
      if (session === connection) message.textContent = error.message + " 本地改动仍在。";
    } finally {
      running = false;
      if (queued) {
        queued = false;
        void sync();
      }
    }
  }

  function connect(token, remember) {
    session?.abort.abort();
    session = { token, remember, abort: new AbortController() };
    message.textContent = "正在连接 GitHub…";
    disconnect.hidden = refresh.hidden = false;
    void sync();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const token = form.elements.token.value.trim();
    if (!/^[\x21-\x7e]+$/.test(token)) {
      message.textContent = "请输入有效的 GitHub 令牌。";
      return;
    }
    try { localStorage.removeItem(tokenKey); } catch {}
    connect(token, form.elements.remember.checked);
    form.elements.token.value = "";
  });
  disconnect.addEventListener("click", () => {
    session?.abort.abort();
    session = null;
    try { localStorage.removeItem(tokenKey); } catch {}
    disconnect.hidden = refresh.hidden = true;
    message.textContent = "仅保存在当前浏览器";
  });
  refresh.addEventListener("click", sync);
  window.addEventListener("focus", sync);
  window.addEventListener("online", sync);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void sync();
  });
  window.setInterval(() => {
    if (!document.hidden) void sync();
  }, 20000);

  try {
    const stored = localStorage.getItem(tokenKey);
    if (stored) connect(stored, true);
  } catch {}
  return () => {
    if (!session) return;
    const revision = ++localRevision;
    message.textContent = "已保存到本地，等待同步…";
    window.setTimeout(() => {
      if (revision === localRevision) void sync();
    }, 600);
  };
}
