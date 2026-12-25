import test from "node:test";
import assert from "node:assert/strict";
import { readCloudTasks } from "./reader.mjs";

const repo = "https://api.github.com/repos/He1senbergg/LearnLedger-Data";
const tasks = [{ id: "1", title: "多头注意力", quadrant: "now", notes: "A → B", completed: false }];
function file(data) {
  return Response.json({ encoding: "base64", content: Buffer.from(JSON.stringify(data)).toString("base64") });
}

test("reader uses GET only and returns the unmerged cloud tasks", async t => {
  const controller = new AbortController();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.method, "GET");
    assert.equal(options.body, undefined);
    assert.equal(options.signal, controller.signal);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer test");
    calls.push(url);
    return url === repo ? Response.json({private: true}) : file(tasks);
  });
  assert.deepEqual(await readCloudTasks("test", controller.signal), tasks);
  assert.deepEqual(calls, [repo, repo + "/contents/tasks.json"]);
});

test("reader stops on a public repository and reports access errors", async t => {
  const replies = [Response.json({ private: false }), ...[401,403,404].map(status => new Response(null, {status}))];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const reason of [/私有仓库/, /401/, /403/, /404/]) {
    await assert.rejects(readCloudTasks("test"), reason);
  }
});

test("reader rejects malformed tasks instead of displaying a partial board", async t => {
  t.mock.method(globalThis, "fetch", async url => url === repo ? Response.json({private: true}) : file([...tasks, {}]));
  await assert.rejects(readCloudTasks("test"), /任务格式/);
});
