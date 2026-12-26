import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { sourceModules, vault } from "./helpers.mjs";

globalThis.window = { crypto: webcrypto, setTimeout, clearTimeout };
const load = sourceModules();
const { DEFAULT_SETTINGS } = load("./contracts");
const { Library } = load("./library");
const { ImportQueue } = load("./queue");
const { YueError } = load("./errors");
const { isBusyRejection } = load("./background");
const { readQueue } = load("./utils");
const settings = { ...DEFAULT_SETTINGS, openAfterCreate: false };
const candidate = (id) => ({ input: "https://www.douyin.com/video/" + id, thought: "想法 " + id });
const busy = (extra) => new YueError("忙", { status: 409, code: "SERVICE_BUSY", stage: "request", retryable: true, ...extra });
const result = id => ({ success: true, content_type: "video", title: "测试 " + id, text: "正文", video_id: id });
const done = id => ({ state: "completed", result: result(id) });
const running = { state: "running", stage: "transcribe", elapsed_seconds: 800 };
const gate = () => {
  let open;
  const ready = new Promise(resolve => { open = resolve; });
  return { open, ready };
};

function setup(saved = []) {
  const env = vault(), library = new Library(env.app);
  const snapshots = [], submissions = [], waits = [], polls = [], statuses = [];
  const hooks = {
    save: async () => { snapshots.push(structuredClone(queue.items)); },
    check: async () => ({ success: true, extraction_jobs: true }), report() {},
    changed: () => { if (queue.progress) statuses.push(queue.progress.stage); },
    wait: async ms => { waits.push(ms); },
  };
  const queue = new ImportQueue(env.app, library, readQueue(saved), hooks);
  const client = {
    isLocal: true, address: settings.serverUrl,
    startJob: async (id, url) => { submissions.push([id, url]); return done(url.split("/").at(-1)); },
    jobStatus: async id => { polls.push(id); return done("2"); },
  };
  const add = async (...ids) => (await queue.add(ids.map(candidate))).selected;
  const run = rows => queue.run(rows, settings, client);
  return { ...env, library, hooks, queue, snapshots, statuses, waits, submissions, polls, client, add, run };
}

test("a legacy worker owns the slot, explicit B backs off with one ID, draft C never runs", async () => {
  const t = setup();
  const [b] = await t.add("2");
  let workers = 0;
  t.client.startJob = async (id, url) => {
    const snapshot = t.snapshots.at(-1).find(item => item.input === url);
    assert.equal(snapshot.job.id, id);
    t.submissions.push([id, url]);
    if (t.submissions.length <= 6) throw busy();
    workers++;
    return running;
  };
  t.hooks.wait = async (ms) => {
    if (t.queue.progress.stage === "等待服务空闲") {
      t.waits.push(ms);
      assert.ok(!b.job && !t.snapshots.at(-1)[0].job);
      if (t.waits.length === 1) await t.add("3");
    }
  };
  await t.run([b]);
  assert.deepEqual(t.waits, [3000, 6000, 12000, 24000, 30000, 30000]);
  assert.equal(new Set(t.submissions.map(([id]) => id)).size, 1);
  assert.equal(workers, 1);
  assert.deepEqual(t.polls, [t.submissions[0][0]]);
  assert.equal(t.contents.size, 1);
  assert.match([...t.contents.values()][0], /想法 2/);
  assert.deepEqual(t.queue.items.map(row => row.knownId), ["3"]);
  assert.equal(t.queue.items[0].job, undefined);
});

test("a running batch allows additional explicit requests in FIFO order, not all saved URLs", async () => {
  const t = setup(), started = gate(), finish = gate();
  const [a] = await t.add("1");
  const original = t.client.startJob;
  t.client.startJob = async (id, url) => {
    const response = await original(id, url);
    if (url.endsWith("/1")) { started.open(); await finish.ready; }
    return response;
  };
  const batch = t.run([a]);
  await started.ready;
  const [b, c, d, e] = await t.add("2", "3", "4", "5");
  await t.run([b, b, a]);
  await t.run([d, e]);
  assert.deepEqual([a, b, c, d, e].map(row => t.queue.position(row)), [0, 1, -1, 2, 3]);
  t.queue.cancelWaiting(d);
  t.queue.cancelWaiting(a); // already submitted
  assert.equal(t.queue.progress.total, 3);
  assert.equal(t.submissions.length, 1);
  finish.open();
  await batch;
  assert.deepEqual(t.submissions.map(([,url]) => url.at(-1)), ["1", "2", "5"]);
  assert.deepEqual(t.queue.items, [c, d]);
  assert.equal(t.queue.resumable.length, 0);
});

test("pause releases the timer immediately and resumes just the authorised selection", async () => {
  const t = setup(), entered = gate();
  const [b, draft, d] = await t.add("2", "3", "4");
  const submit = t.client.startJob;
  t.client.startJob = async () => { throw busy(); };
  t.hooks.wait = async (_ms, signal) => {
    entered.open();
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
  };
  const batch = t.run([b, d]);
  await entered.ready;
  t.queue.stop();
  await batch;
  assert.deepEqual(t.queue.resumable, [b, d]);
  assert.equal(t.queue.progress, undefined);
  assert.equal(t.snapshots.at(-1).some(row => row.job || row.error), false);
  t.client.startJob = submit;
  await t.run(t.queue.resumable);
  assert.deepEqual(t.submissions.map(([,url]) => url.at(-1)), ["2", "4"]);
  assert.deepEqual(t.queue.items, [draft]);
});

test("cancel busy B leaves its thought on file, permits explicit D, and never starts C", async () => {
  const t = setup();
  const [b, c, d] = await t.add("2", "3", "4");
  const submit = t.client.startJob;
  t.client.startJob = async (id, url) => {
    if (url === b.input) throw busy();
    return submit(id, url);
  };
  t.hooks.wait = async () => t.queue.cancelWaiting(b);
  await t.run([b,d]);
  assert.equal(t.submissions.length, 1);
  assert.equal(t.submissions[0][1], d.input);
  assert.deepEqual(t.queue.items, [b,c]);
  assert.equal(b.thought, "想法 2");
  assert.equal(b.job, undefined);
  assert.equal(t.queue.resumable.length, 0);
});

test("shutting down during a refusal leaves no job ID, timer or auto-resume permission", async () => {
  const t = setup();
  const [b] = await t.add("2", "3");
  let sends = 0;
  t.client.startJob = async () => { sends++; throw busy(); };
  t.hooks.wait = async () => t.queue.shutdown();
  await t.run([b]);
  assert.equal(sends, 1);
  const reopened = setup(t.snapshots.at(-1));
  assert.equal(reopened.queue.items.length, 2);
  assert.equal(reopened.queue.items.some(row => row.job), false);
  assert.deepEqual(reopened.queue.resumable, []);
});

test("a timeout after a refusal only polls, even if status initially overtakes acceptance", async () => {
  const t = setup();
  const [b, c] = await t.add("2", "3");
  t.client.startJob = async (id, url) => {
    t.submissions.push([id, url]);
    if (t.submissions.length === 1) throw busy();
    throw new YueError("no response", { code: "REQUEST_TIMEOUT" });
  };
  t.client.jobStatus = async id => {
    t.polls.push(id);
    if (t.polls.length === 1) throw new YueError("missing", { code: "JOB_NOT_FOUND", status: 404 });
    return t.polls.length === 2 ? running : done("2");
  };
  await t.run([b]);
  const key = t.submissions[0][0];
  assert.deepEqual(t.submissions, [[key, b.input],[key, b.input]]);
  assert.deepEqual(t.polls, [key,key,key]);
  assert.equal(t.contents.size, 1);
  assert.deepEqual(t.queue.items, [c]);
  assert.ok(t.statuses.includes("确认是否已受理"));
});

test("only the documented busy contract permits automatic resubmission", async () => {
  assert.equal(isBusyRejection(busy()), true);
  for (const error of [busy({ status: 400 }), busy({ code: "JOB_CONFLICT" }), busy({ retryable: false }),
    busy({ stage: "transcribe" }), busy({ stage: undefined }), new Error("SERVICE_BUSY")]) {
    assert.equal(isBusyRejection(error), false);
    const t = setup();
    const [b] = await t.add("2");
    let calls = 0;
    t.client.startJob = async () => { calls++; throw error; };
    await t.run([b]);
    assert.equal(calls, 1);
    assert.deepEqual(t.waits, []);
    assert.equal(t.contents.size, 0);
  }
});

test("a bad or mismatched submit reply can be recovered only by the saved ID", async () => {
  for (const code of ["INVALID_RESPONSE", "INVALID_JOB", "BACKEND_UNREACHABLE"]) {
    const t = setup();
    const [b] = await t.add("2");
    t.client.startJob = async (id, url) => {
      t.submissions.push([id, url]);
      throw new YueError("不确定", { code });
    };
    await t.run([b]);
    assert.equal(t.submissions.length, 1);
    assert.deepEqual(t.polls, [t.submissions[0][0]]);
    assert.equal(t.contents.size, 1);
  }
});

test("duplicate found while waiting preserves the new thought without another submission", async () => {
  const t = setup();
  const [b] = await t.add("2");
  let calls = 0;
  t.client.startJob = async () => { calls++; throw busy(); };
  t.hooks.wait = async () => t.library.remember("2", t.create("已有.md", "我的原稿"));
  await t.run([b]);
  assert.equal(calls, 1);
  assert.equal(t.contents.size, 1);
  assert.equal(t.contents.get("已有.md"), "我的原稿");
  assert.deepEqual(t.queue.held, [{ id: "2", path: "已有.md", text: "想法 2" }]);
  assert.equal(t.queue.receipts[0].type, "duplicate");
});

test("only a local legacy request can retry after a positive refusal, never a timeout", async () => {
  for (const [local, error, expected] of [
    [true, busy(), 2], [false, busy(), 1], [true, new YueError("长请求超时", { code: "REQUEST_TIMEOUT" }), 1],
  ]) {
    const t = setup();
    const rows = await t.add("2");
    t.hooks.check = async () => ({ success: true });
    t.client.isLocal = local;
    let calls = 0;
    t.client.extract = async () => {
      if (++calls === 1) throw error;
      return result("2");
    };
    await t.run(rows);
    assert.equal(calls, expected);
    assert.equal(t.contents.size, expected - 1);
    assert.equal(t.submissions.length, 0);
  }
});

test("a worker that finished before a vault failure is received, never resubmitted", async () => {
  const t = setup();
  const [b] = await t.add("2", "3");
  t.app.vault.create = async () => { throw new Error("磁盘空间不足"); };
  await t.run([b]);
  assert.equal(b.job.state, "completed");
  assert.match(b.error, /磁盘空间/);
  const reopened = setup(t.snapshots.at(-1));
  const [failed, draft] = reopened.queue.items;
  assert.equal(failed.job.state, "completed");
  await reopened.run([failed]);
  assert.deepEqual(reopened.polls, [b.job.id]);
  assert.equal(reopened.submissions.length, 0);
  assert.deepEqual(reopened.queue.items, [draft]);
  assert.equal(reopened.contents.size, 1);
});

test("if clearing the refused checkpoint fails, stop before the next submit", async () => {
  const t = setup();
  const [b] = await t.add("2");
  let calls = 0, fail = false;
  const save = t.hooks.save;
  t.hooks.save = async () => {
    if (fail) { fail = false; throw new Error("设置写入失败"); }
    return save();
  };
  t.client.startJob = async () => { calls++; fail = true; throw busy(); };
  await t.run([b]);
  assert.equal(calls, 1);
  assert.equal(t.waits.length, 0);
  assert.equal(b.job, undefined);
  assert.match(b.error, /设置写入失败/);
});

test("only an explicitly negative HTTP envelope may trigger busy waiting", async () => {
  for (const success of [undefined, true, false]) {
    const { BackendClient } = sourceModules({ requestUrl: async () => ({
      status: 409, json: { success, error_code: "SERVICE_BUSY", stage: "request", retryable: true },
    }) })("./backend");
    const client = new BackendClient({serverUrl: settings.serverUrl, timeoutSeconds: 30});
    await assert.rejects(client.startJob("b".repeat(32), candidate("2").input, "small", "auto", ""),
      { code: success === false ? "SERVICE_BUSY" : "INVALID_RESPONSE" });
  }
});

test("active and explicitly queued rows are shown before older drafts without reordering storage", async () => {
  const t = setup();
  const items = await t.add("10","11","12","13","14","15","16","17","18");
  t.client.startJob = async () => { throw busy(); };
  t.hooks.wait = async () => {
    assert.deepEqual(t.queue.inProgressOrder().slice(0,2), [items[8],items[6]]);
    assert.deepEqual(t.queue.items, items);
    t.queue.stop();
  };
  await t.run([items[8],items[6]]);
  assert.deepEqual(t.queue.resumable, [items[8],items[6]]);
  assert.deepEqual(t.queue.items, items);
});

test("malformed old receipts cannot authorize a poll or a startup extraction", () => {
  const saved = readQueue([null, 1, "link", {}, { ...candidate("2"), knownId:"2", job:[] },
    { ...candidate("3"), knownId:"3", job:{ id: "q".repeat(32), server:settings.serverUrl } }]);
  assert.equal(saved.length,2);
  assert.equal(saved.some(item => item.job), false);
});
