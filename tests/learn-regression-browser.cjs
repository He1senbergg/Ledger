const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");
const root = path.resolve(__dirname, "..");
const origin = "https://learn-regression.test";
const api = "https://api.github.com/repos/He1senbergg/LearnLedger-Data";
const task = (extra = {}) => ({ id: "current", title: "03.01 + P01｜测试双线课程", quadrant: "now", notes: "测试讲义", completed: false, ...extra });
const legacy = task({ id: "legacy", title: "历史完成项", completed: true });
const base = [task(), legacy];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const types = { ".html": "text/html", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

let browser;
test.before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
});
test.after(async () => browser?.close());

async function fixture({ mobile = false, reader = false, narrow = false, tasks = base } = {}) {
  const ctx = await browser.newContext({
    viewport: mobile || narrow ? { width: 390, height: 844 } : { width: 1200, height: 840 },
    isMobile: mobile, hasTouch: mobile, colorScheme: mobile ? "dark" : "light", serviceWorkers: "block",
  });
  const calls = [], errors = [], unknown = [];
  const state = { tasks: structuredClone(tasks), status: 200, sha: "1".padStart(40, "0"), malformed: false, retryAfter: null, brokenNetwork: false };
  await ctx.addInitScript(({ tasks }) => {
    localStorage.setItem("learnledger.board.v1", JSON.stringify({ tasks, baseline: tasks }));
    localStorage.setItem("learnledger-token", "EDITOR_TEST");
    localStorage.setItem("learnledger.reader.token.v1", "READER_TEST");
    const interval = window.setInterval.bind(window);
    window.setInterval = (f, delay, ...args) => interval(f, delay === 20000 || delay === 60000 ? 300 : delay, ...args);
    const RealDate = Date;
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : ["2026-12-29T01:00:00Z"])); }
    };
  }, { tasks });
  await ctx.route("**/*", async r => {
    const req = r.request(), url = new URL(req.url());
    if (url.origin === origin) {
      let name = decodeURIComponent(url.pathname);
      if (name.endsWith("/")) name += "index.html";
      try {
        return r.fulfill({ contentType: types[path.extname(name)] || "application/octet-stream", body: await fs.readFile(path.join(root, name)) });
      } catch { return r.fulfill({ status: 404 }); }
    }
    if (!req.url().startsWith(api)) { unknown.push(req.url()); return r.abort(); }
    const method = req.method(), endpoint = url.pathname.endsWith("/contents/tasks.json") ? "tasks" : "repo";
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET,PUT,OPTIONS" };
    const send = (value, status = 200) => r.fulfill({ json: value, status, headers: { ...cors, ...(state.retryAfter && { "retry-after": String(state.retryAfter), "access-control-expose-headers": "retry-after" }) } });
    if (method === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    calls.push({ method, endpoint, token: req.headers().authorization, status: state.status });
    if (state.brokenNetwork) return r.abort("failed");
    if (state.status !== 200) return send({}, state.status);
    if (method === "GET") return send(endpoint === "repo" ? { private: true } : {
      sha: state.sha, encoding: "base64", content: Buffer.from(JSON.stringify(state.malformed ? [{ id: "invalid" }] : state.tasks)).toString("base64"),
    });
    if (method === "PUT") {
      const body = req.postDataJSON();
      if (body.sha !== state.sha) return send({}, 409);
      state.tasks = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
      state.sha = (Number(state.sha) + 1).toString().padStart(40, "0");
      return send({}, 201);
    }
    return send({}, 405);
  });
  const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/learn/" + (reader ? "?readonly=1&edit=1&sync=write#editor" : ""));
  const label = async name => page.waitForFunction(name => document.querySelector("#sync-state").textContent === name, name, { timeout: 8000 });
  await label(reader ? "已读取" : "已同步");
  return { ctx, page, state, calls, errors, unknown, label };
}

test("ordinary mode recovers transient 503 without manual retry; permission and schema errors stay blocked", { timeout: 40000 }, async () => {
  const f = await fixture();
  try {
    const { state, page, calls, label } = f;
    state.status = 503;
    await label("同步失败");
    const before = calls.length;
    state.tasks = [...base, task({ id: "fresh", title: "弱网后云端新增" })];
    state.status = 200;
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await label("已同步");
    assert.ok(calls.length > before);
    assert.ok((await page.locator("#board").textContent()).includes("弱网后云端新增"));
    state.status = 401;
    await label("同步失败");
    const stopped = calls.length;
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await sleep(900);
    assert.equal(calls.length, stopped);
    assert.ok((await page.locator("#board").textContent()).includes("弱网后云端新增"));
    state.status = 200;
    await page.locator("#open-sync").click();
    await page.locator("#sync-now").click();
    await label("已同步");
    state.malformed = true;
    await label("同步失败");
    const invalid = calls.length;
    await sleep(900);
    assert.equal(calls.length, invalid);
    assert.ok((await page.locator("#board").textContent()).includes("弱网后云端新增"));
    assert.deepEqual(f.errors, []);
    assert.deepEqual(f.unknown, []);
    assert.equal(calls.filter(c => c.method === "PUT").length, 0);
    console.log("503 recovered automatically; 401 and invalid schema retained local board and required manual retry");
  } finally { await f.ctx.close(); }
});

test("mobile touch completion writes a date, undo removes it, historical completion stays undated", { timeout: 20000 }, async () => {
  const f = await fixture({ mobile: true });
  try {
    const { page, state, calls, label } = f;
    await page.locator('#study nav [aria-controls="quadrants"]').tap();
    const current = page.locator(".pending-list .task").filter({ hasText: "测试双线课程" });
    await current.locator(".toggle").tap();
    await page.waitForFunction(() => document.querySelector("#sync-state").textContent === "已同步" && document.querySelector("#summary").textContent.includes("2 项已完成"));
    assert.equal(state.tasks.find(t => t.id === "current").completedAt, "2026-12-29T01:00:00.000Z");
    assert.ok(!Object.hasOwn(state.tasks.find(t => t.id === "legacy"), "completedAt"));
    const { learnSummary, annualWindow } = await import("../annual/data.mjs");
    const annual = learnSummary(state.tasks, annualWindow(2026, "2027-01-01"));
    assert.equal(annual.recordedCompletions, 1);
    assert.equal(annual.undated, 1);
    await page.locator('#study nav [aria-controls="history"]').tap();
    assert.equal(await page.locator("#finished .lesson").count(), 3);
    await page.locator('#study nav [aria-controls="quadrants"]').tap();
    await page.locator('.quadrant[data-id="now"] .completed > summary').tap();
    assert.equal(await page.locator(".completed-list .task").filter({ hasText: "测试双线课程" }).locator("time").getAttribute("datetime"), "2026-12-29T01:00:00.000Z");
    assert.ok((await page.locator(".completed-list .task").filter({ hasText: "历史完成项" }).textContent()).includes("完成日期未记录"));
    await page.locator(".completed-list .task").filter({ hasText: "测试双线课程" }).locator(".toggle").tap();
    await label("已同步");
    const undone = state.tasks.find(t => t.id === "current");
    assert.equal(undone.completed, false);
    assert.ok(!Object.hasOwn(undone, "completedAt"));
    await current.locator(".toggle").tap();
    await label("已同步");
    assert.equal(state.tasks.find(t => t.id === "current").completedAt, "2026-12-29T01:00:00.000Z");
    assert.equal(calls.filter(c => c.method === "PUT").length, 3);
    assert.deepEqual(f.errors, []);
    assert.deepEqual(f.unknown, []);
    console.log("new completion recorded on cloud; undo removed date; re-completion recorded; old completion unchanged");
  } finally { await f.ctx.close(); }
});

test("narrow touch has no sticky hover, desktop mouse hover remains, read-only uses only GET", { timeout: 25000 }, async () => {
  for (const variant of [{mobile:true}, {mobile:true,reader:true}, {narrow:true}, {}]) {
    const {mobile, reader, narrow} = variant;
    const f = await fixture(variant);
    try {
      const { page, calls } = f;
      const btn = page.locator(".toggle-notes").first();
      const colors = async () => btn.evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderColor, getComputedStyle(el).color]);
      if (mobile) {
        const before = await colors();
        await btn.tap();
        assert.equal(await btn.getAttribute("aria-expanded"), "true");
        await sleep(500);
        assert.deepEqual(await colors(), before, "touch must not change hover-only color");
        assert.equal(await btn.evaluate(el => getComputedStyle(el).webkitTapHighlightColor), "rgba(0, 0, 0, 0)");
        if(reader) {
          assert.equal(await page.locator("#editor").count(), 0);
          await page.locator('#study nav [aria-controls="quadrants"]').tap();
          assert.equal(await page.locator("#board .toggle,#board .edit,#board .add").count(), 0);
          assert.ok(calls.every(c => c.method === "GET" && c.token === "Bearer READER_TEST"));
        }
      } else {
        const before = await colors();
        await btn.hover();
        if(narrow) assert.deepEqual(await colors(), before, "narrow screen has no hover");
        else assert.notDeepEqual(await colors(), before, "desktop hover feedback remains");
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1), false);
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.unknown, []);
    } finally { await f.ctx.close(); }
  }
  console.log("390px dark touch has no sticky hover; 1200px light mouse still highlights; reader GET only");
});

test("retry preserves pending drafts, explicit pause, and rate-limit delay", { timeout: 30000 }, async () => {
  const f = await fixture({ mobile: true });
  try {
    const { state, page, calls, label } = f;
    state.brokenNetwork = true;
    await label("同步失败");
    await page.locator("#open-sync").tap();
    await page.locator("#sync-stop").tap();
    await label("已暂停");
    await page.locator("#close-sync").tap();
    await page.locator('#study nav [aria-controls="quadrants"]').tap();
    await page.locator(".pending-list .task").filter({ hasText: "测试双线课程" }).locator(".toggle").tap();
    const pausedAt = calls.length;
    state.brokenNetwork = false;
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await sleep(2300);
    assert.equal(calls.length, pausedAt, "pause must suppress automatic recovery even with pending edits");
    assert.equal(state.tasks.find(t => t.id === "current").completed, false);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("learnledger.board.v1")).tasks.find(t => t.id === "current").completed), true);
    await page.locator("#open-sync").tap();
    await page.locator("#sync-now").tap();
    await label("已同步");
    assert.equal(state.tasks.find(t => t.id === "current").completed, true);
    assert.equal(calls.filter(c => c.method === "PUT").length, 1);
    state.status = 429;
    state.retryAfter = 3;
    await label("同步失败");
    const throttledAt = calls.length;
    state.status = 200;
    state.retryAfter = null;
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await sleep(900);
    assert.equal(calls.length, throttledAt, "rate limit must not be bypassed by online event");
    await label("已同步");
    assert.ok(calls.length > throttledAt);
    assert.equal(calls.filter(c => c.method === "PUT").length, 1);
    assert.deepEqual(f.errors, []);
    assert.deepEqual(f.unknown, []);
    console.log("network error preserves unsynced draft; explicit pause survives online; resume commits once; 429 honors backoff");
  } finally { await f.ctx.close(); }
});
