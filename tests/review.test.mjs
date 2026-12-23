import test from "node:test";
import assert from "node:assert/strict";
import { sourceModules, vault } from "./helpers.mjs";

const load = sourceModules();
const { noteBody } = load("./markdown");
const { prepareReview, reviewBody, saveReview } = load("./proofread");
const { entryFromMetadata, withBody, selectionAnchor, choosePair, bestPassage } = load("./reading");
const { ImportQueue } = load("./queue");
const { Library } = load("./library");
const { DEFAULT_SETTINGS } = load("./contracts");

const id = "7011122233344455566";
const path = "月光和日出.md";
const caption = "请把这句话写进日记";
const spoken = "请把这句话写进笔记";
const source = "https://www.douyin.com/video/" + id;
test("speech hints are optional and stay off non-loopback services and OCR-only requests", async () => {
  globalThis.window = globalThis;
  const sent = [];
  const { BackendClient } = sourceModules({ requestUrl: async (req) => {
    sent.push(JSON.parse(req.body));
    return { status: 200, json: { success: true } };
  } })("./backend");
  for (const host of ["127.0.0.1", "localhost", "[::1]", "example.com"]) {
    const client = new BackendClient({ serverUrl: "http://" + host + ":5051", timeoutSeconds: 20 });
    await client.extract(source, "small", "auto", "新词");
    await client.extract(source, "small", "ocr", "新词");
    await client.extract(source, "small", "compare", "");
    assert.equal(sent.at(-3).hotwords, host === "example.com" ? undefined : "新词");
    assert.equal(sent.at(-2).hotwords, undefined);
    assert.equal(sent.at(-1).hotwords, undefined);
  }
});
const intro = "月光照在安静的海面上";
const last = "明天我们一起去看日出";
const video = (timed = true, repeat = false) => {
  const segments = [intro, caption, repeat ? caption : last].map((text,i) => ({ text, start: i * 4.5 }));
  return noteBody({video_id: id, title: "月光和日出", author: "月", content_type: "video",
    text: segments.map((s) => s.text).join("\n"), segments, transcript_source: "video_ocr",
    review: { status: "compared", compared: 3, captions: 3, differences: [{ start: 4.5, caption, spoken }] }
  }, source, [], "这几句话有用。", timed);
};

test("choose spoken text, save as a separate linked note with time and edit history", async () => {
  const env = vault();
  const raw = video().replace(/\n/g, "\r\n");
  const existing = env.create(path, raw);
  env.metadata.set(existing, { frontmatter: { douyin_id: id } });
  const draft = prepareReview(path, raw);
  assert.equal(draft.skipped, 0);
  assert.equal(draft.rows[0].time, "00:04.5");
  assert.equal(draft.rows[0].caption, caption);
  assert.equal(draft.rows[0].spoken, spoken);
  draft.rows[0].value = draft.rows[0].spoken;
  const file = await saveReview(env.app, draft, "月");
  const body = env.contents.get(file.path);
  assert.equal(env.contents.get(path), raw);
  assert.match(file.path, /^月\/校对\/校对 · 月光和日出\.md$/);
  assert.ok(body.includes("[[月光和日出#文案]]"));
  assert.match(body, /source_douyin_id: "7011122233344455566"/);
  assert.doesNotMatch(body, /^douyin_id:/m);
  assert.ok(body.includes(caption + " → " + spoken));
  const parsed = withBody(entryFromMetadata(file.path, { type: "yue-excerpt", source_douyin_id: id }, 10), body);
  assert.equal(parsed.kind, "manual");
  assert.equal(parsed.id, id);
  assert.ok(parsed.text.includes(spoken) && parsed.text.includes(intro) && parsed.text.includes(last));
  assert.equal(parsed.text.includes(caption), false);
  const previous = withBody(entryFromMetadata(path, { douyin_id: id }, 10), raw);
  assert.equal(choosePair([previous, parsed]), undefined);
});

test("repeated phrases need timestamps and changed captions are skipped", () => {
  const repeated = prepareReview(path, video(true, true));
  assert.equal(repeated.rows[0].line, 1);
  repeated.rows[0].value = spoken;
  const corrected = reviewBody(repeated, "link", "2026");
  assert.ok(corrected.includes("`00:04.5` " + spoken));
  assert.ok(corrected.includes("`00:09` " + caption));
  assert.equal(prepareReview(path, video(false, true)).rows.length, 0);
  assert.equal(prepareReview(path, video(false)).rows.length, 1);
  const mismatched = prepareReview(path, video().replace(caption, "手动修改过的文案"));
  assert.equal(mismatched.rows.length, 0);
  assert.equal(mismatched.skipped, 1);
});

test("review respects manual changes, empty lines, literal text and concurrent source edits", async () => {
  const env = vault();
  const raw = video();
  env.create(path, raw);
  const draft = prepareReview(path, raw);
  assert.throws(() => reviewBody(draft, "link", "2026"), /还没有改动/);
  draft.rows[0].value = "   ";
  assert.throws(() => reviewBody(draft, "link", "2026"), /保留内容/);
  draft.rows[0].value = "我的笔记 [[不创建链接]] <名词>";
  const edited = reviewBody(draft, "link", "2026");
  assert.equal(edited.includes("[[不创建链接]]"), false);
  env.contents.set(path, raw + "\n新的文案");
  await assert.rejects(saveReview(env.app, draft, "月"), /原文已变化/);
  assert.equal(env.contents.size, 1);
});

test("start with a selected phrase only when it is a verbatim quote from this source", () => {
  const entry = withBody(entryFromMetadata(path, { douyin_id: id }, 0), video());
  const anchor = selectionAnchor(entry, "写进日记");
  assert.equal(bestPassage(anchor).text, "写进日记");
  assert.equal(bestPassage(anchor).time, "00:04.5");
  assert.equal(selectionAnchor(entry, "原文里没有"), undefined);
  assert.equal(selectionAnchor(entry, "这几句话有用。"), undefined);
  assert.equal(selectionAnchor(entry, " "), undefined);
  assert.equal(selectionAnchor(entry, "文案".repeat(151)), undefined);
  assert.equal(selectionAnchor(entry, "`00:04.5` " + caption).text, caption);
});

test("short duplicate keeps the user's new thought across restart, without changing the old note", async () => {
  const env = vault();
  const file = env.create(path, "旧笔记");
  env.metadata.set(file, { frontmatter: { douyin_id: id } });
  const lib = new Library(env.app);
  const hooks = { save: async () => {}, check: async () => ({}), report() {}, changed() {} };
  const queue = new ImportQueue(env.app, lib, [], hooks);
  const thought = "这次我想到了另一个结尾。";
  const client = { info: async () => ({ video_id: id }) };
  await queue.add([{ input: "https://v.douyin.com/demo/", thought }]);
  await queue.run(queue.items, DEFAULT_SETTINGS, client);
  assert.equal(queue.items.length, 0);
  assert.equal(queue.held[0].text, thought);
  const restored = new ImportQueue(env.app, lib, [], hooks, JSON.parse(JSON.stringify(queue.held)));
  await restored.add([{ input: source, thought }]);
  assert.equal(restored.held.length, 1);
  const entry = restored.held[0];
  await Promise.all([restored.release(entry, "月"),restored.release(entry, "月")]);
  assert.equal(env.contents.size, 2);
  assert.equal(env.contents.get(path), "旧笔记");
  const saved = [...env.contents.values()][1];
  assert.ok(saved.includes(thought) && saved.includes("[[月光和日出]]"));
  assert.equal(restored.held.length, 0);
});

test("a rejected inbox save never consumes a new duplicate thought", async () => {
  const env = vault();
  env.metadata.set(env.create(path, "旧笔记"), { frontmatter: { douyin_id: id } });
  const hooks = { save: async () => { throw new Error("只读"); }, changed() {} };
  const queue = new ImportQueue(env.app, new Library(env.app), [], hooks);
  await assert.rejects(queue.add([{ input: source, thought: "未提交" }]), /只读/);
  assert.equal(queue.held.length, 0);
  assert.equal(env.contents.size, 1);
});
