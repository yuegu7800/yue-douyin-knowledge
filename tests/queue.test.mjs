import assert from "node:assert/strict";
import test from "node:test";
import { sourceModules, vault } from "./helpers.mjs";

const load = sourceModules();
const { ImportQueue } = load("./queue");
const { Library } = load("./library");
const { DEFAULT_SETTINGS, SERVICE_ID } = load("./contracts");
const { YueError } = load("./errors");
const { readQueue, noteFilename } = load("./utils");
const { writeKnowledgeNote } = load("./note-writer");

const link = (id) => "https://www.douyin.com/video/" + id;
const inputs = (...ids) => ids.map((id) => ({ input: link(id), thought: "一段想法" }));
const health = { success: true, service_id: SERVICE_ID, transcription_modes: ["auto", "ocr", "asr", "compare"] };
const item = (id) => ({ title: "示例标题", text: "示例正文", video_id: String(id), author: "作者", content_type: "video", source_url: link(id) });

function scenario() {
  const env = vault();
  const library = new Library(env.app);
  const snapshots = [];
  const calls = [];
  const hooks = {
    changed() {}, report() {},
    save: async () => { snapshots.push(JSON.parse(JSON.stringify(queue.items))); },
    check: async () => health,
  };
  const queue = new ImportQueue(env.app, library, [], hooks);
  const client = {
    info: async () => item(1),
    extract: async (url) => { calls.push(url); return item(url.split("/").pop()); },
    mediaUrl: (name) => "http://127.0.0.1:5051/files/" + name,
    download: async () => new Uint8Array([1,2]).buffer,
  };
  const run = (rows = queue.items) => queue.run(rows, DEFAULT_SETTINGS, client);
  return { ...env, library, snapshots, calls, hooks, queue, client, run };
}

test("queued links and thoughts survive a restart without starting a network request", async () => {
  const { queue, snapshots, calls } = scenario();
  const added = await queue.add(inputs(1, 2, 1));
  assert.equal(added.added, 2);
  assert.equal(added.existing, 1);
  const restored = readQueue(snapshots.at(-1));
  assert.equal(restored[1].thought, "一段想法");
  assert.deepEqual(restored.map((item) => item.knownId), ["1", "2"]);
  assert.deepEqual(calls, []);
});

test("inbox import is capped per run, not silently dropped at paste time", async () => {
  const { queue, calls, run, contents, opened } = scenario();
  await queue.add(inputs(...Array.from({ length: 13 }, (_, i) => i + 1)));
  await run();
  assert.equal(calls.length, 10);
  assert.equal(queue.items.length, 3);
  assert.equal(contents.size, 10);
  assert.equal(opened.length, 1);
  await run();
  assert.equal(contents.size, 13);
  assert.equal(queue.items.length, 0);
});

test("a cold metadata cache cannot cause a second fetch for a just-saved work", async () => {
  const { queue, run, calls, contents } = scenario();
  await queue.add([...inputs(1), { input: "https://v.douyin.com/short/" }]);
  await run();
  assert.equal(contents.size, 1);
  assert.equal(calls.length, 1);
  assert.equal((await queue.add(inputs(1))).existing, 1);
  assert.equal(queue.items.length, 0);
  assert.ok([...contents.values()][0].includes("一段想法"));
});

test("a write failure does not mark the ID as processed and is retryable", async () => {
  const env = scenario();
  const create = env.app.vault.create;
  env.app.vault.create = async () => { throw new Error("磁盘已满"); };
  await env.queue.add(inputs(3));
  await env.run();
  assert.equal(env.queue.items[0].error, "磁盘已满");
  assert.equal(env.library.lookup("3"), undefined);
  env.app.vault.create = create;
  await env.run();
  assert.equal(env.queue.items.length, 0);
  assert.equal(env.contents.size, 1);
});

test("storage failure leaves the pending state unchanged", async () => {
  const { queue, hooks } = scenario();
  await queue.add(inputs(2));
  hooks.save = async () => { throw new Error("无法保存"); };
  await assert.rejects(queue.add(inputs(3)), /无法保存/);
  await assert.rejects(queue.remove(queue.items[0]), /无法保存/);
  assert.deepEqual(queue.items.map((row) => row.knownId), ["2"]);
});

test("an offline health check never sends work URLs and preserves the whole queue", async () => {
  const { queue, hooks, calls, run, snapshots } = scenario();
  await queue.add(inputs(1, 2, 3));
  hooks.check = async () => { throw new Error("offline"); };
  await assert.rejects(run(), /offline/);
  assert.equal(calls.length, 0);
  assert.equal(queue.items.length, 3);
  assert.equal(snapshots.at(-1).length, 3);
  assert.equal(queue.progress, undefined);
});

test("short link resolving to an existing note returns the link without another extract", async () => {
  const { queue, run, metadata, calls, create } = scenario();
  const existing = create("移动后的旧笔记.md", "old");
  metadata.set(existing, { frontmatter: { douyin_id: "1" } });
  await queue.add([{ input: "https://v.douyin.com/abc/" }]);
  await run();
  assert.equal(calls.length, 0);
  assert.equal(queue.receipts[0].path, existing.path);
  assert.equal(queue.receipts[0].type, "duplicate");
});

test("partial failure preserves stage and request ID, later items can succeed", async () => {
  const { client, queue, snapshots, run, contents } = scenario();
  const extract = client.extract;
  client.extract = async (url) => {
    if (url.endsWith("2")) throw new YueError("测试", { code: "OFFLINE_SAMPLE", stage: "resolve", requestId: "req-9" });
    return extract(url);
  };
  await queue.add(inputs(1, 2, 3));
  await run();
  assert.equal(contents.size, 2);
  const pending = snapshots.at(-1);
  assert.equal(pending.length, 1);
  assert.match(pending[0].error, /OFFLINE_SAMPLE/);
  assert.match(pending[0].error, /req-9/);
  assert.match(pending[0].error, /resolve/);
  client.extract = extract;
  await run();
  assert.equal(contents.size, 3);
  assert.equal(queue.items.length, 0);
});

test("mismatched ID, empty transcript or unsupported comparison writes no note", async () => {
  const { queue, client, contents, hooks, run } = scenario();
  await queue.add([...inputs(1,2), { input: link(3), mode: "compare" }]);
  client.extract = async (url) => url.endsWith("1") ? item(2) : { ...item(2), text: "" };
  hooks.check = async () => ({ success: true });
  await run();
  assert.equal(contents.size, 0);
  assert.equal(queue.items.length, 3);
  assert.match(queue.items[0].error, /编号不同/);
  assert.match(queue.items[1].error, /没有可保存/);
  assert.match(queue.items[2].error, /不支持对照/);
});

test("double run is coalesced and pause stops before the next item", async () => {
  const { queue, client, run, calls } = scenario();
  await queue.add(inputs(3, 4));
  const extract = client.extract;
  client.extract = async (url) => { queue.stop(); return extract(url); };
  await Promise.all([run(), run()]);
  assert.equal(calls.length, 1);
  assert.equal(queue.items[0].knownId, "4");
});

test("unload in the middle of extraction leaves unsaved work in the inbox", async () => {
  const { queue, client, run, contents, snapshots } = scenario();
  await queue.add(inputs(3, 4));
  client.extract = async () => { queue.shutdown(); return item(3); };
  await run();
  assert.equal(contents.size, 0);
  assert.equal(snapshots.at(-1).length, 2);
  assert.equal(queue.items.length, 2);
});

test("a backend that is busy stops the batch and the other requests stay pending", async () => {
  const { queue, client, run } = scenario();
  await queue.add(inputs(123, 456));
  client.extract = async () => { throw new YueError("busy", { code: "SERVICE_BUSY" }); };
  await run();
  assert.match(queue.items[0].error, /SERVICE_BUSY/);
  assert.equal(queue.items[1].error, undefined);
});

test("matching filenames alone are not counted as imports, no old data is overwritten", async () => {
  const env = scenario();
  const original = item(1);
  const path = DEFAULT_SETTINGS.noteFolder + "/" + noteFilename(original.title, original.video_id);
  env.create(path, "手写文章");
  const fresh = await writeKnowledgeNote(env.app, DEFAULT_SETTINGS, env.client, original, link(1));
  assert.notEqual(path, fresh.path);
  assert.equal(env.contents.get(path), "手写文章");
  assert.equal(env.contents.size, 2);
});

test("a failed image download creates no partial files, names are collision-safe", async () => {
  const env = scenario();
  const image = { ...item(99), content_type: "image", images: ["one.jpg", "two.jpg"] };
  const download = env.client.download;
  env.client.download = async (url) => { if (url === "two.jpg") throw new Error("failed"); return download(); };
  await assert.rejects(writeKnowledgeNote(env.app, DEFAULT_SETTINGS, env.client, image, link(99)));
  assert.equal(env.contents.size, 0);
  env.client.download = download;
  const existing = DEFAULT_SETTINGS.attachmentFolder + "/99/image-01.jpg";
  env.create(existing, "existing");
  const file = await writeKnowledgeNote(env.app, DEFAULT_SETTINGS, env.client, image, link(99));
  assert.equal(env.contents.get(existing), "existing");
  assert.match(env.contents.get(file.path), /image-01 \(2\)\.jpg/);
});

test("a valid-looking 200 error still surfaces API diagnostics, and wrong services are rejected", async () => {
  globalThis.window = globalThis;
  const responses = [
    { success: true, service_id: "not-yue" }, { success: false, error: "failure", error_code: "NOT_READY", stage: "request" },
    { success: true, service_id: SERVICE_ID },
  ];
  const { BackendClient } = sourceModules({ requestUrl: async () => ({ status: 200, json: responses.shift() }) })("./backend");
  const client = new BackendClient({ serverUrl: DEFAULT_SETTINGS.serverUrl, timeoutSeconds: 1000 });
  await assert.rejects(client.health(), { code: "SERVICE_MISMATCH" });
  await assert.rejects(client.health(), { code: "NOT_READY" });
  assert.equal((await client.health()).service_id, SERVICE_ID);
});


test("browser verification and busy states stop the batch and leave unattempted works ready", async () => {
  for (const code of ["DOUYIN_BROWSER_BUSY", "DOUYIN_VERIFICATION_REQUIRED", "DOUYIN_BROWSER_LOGIN_REQUIRED"]) {
    const { queue, client, run } = scenario();
    await queue.add(inputs(21, 22));
    let attempts = 0;
    client.extract = async () => { attempts++; throw new YueError("稍后重试", { code }); };
    await run();
    assert.equal(attempts, 1);
    assert.equal(queue.items.length, 2);
    assert.ok(queue.items[0].error.includes(code));
    assert.equal(queue.items[1].error, undefined);
  }
});
