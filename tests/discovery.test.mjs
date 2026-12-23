import assert from "node:assert/strict";
import test from "node:test";
import { sourceModules } from "./helpers.mjs";

const load = sourceModules();
const { coverUrl, DiscoverySelection, normalizeResults } = load("./discovery-model");
const { scanLinks } = load("./utils");
const link = id => "https://www.douyin.com/video/" + id;
const card = (id, props = {}) => ({
  video_id: String(id), title: "逆光人像 " + id, author: "光圈", source_url: link(id), ...props,
});

test("work IDs keep all digits, direct links are canonical and stale or malformed rows are skipped", () => {
  const id = "9000000000000000123";
  const rows = normalizeResults([
    null, 5, {}, card(id, { source_url: link(id) + "?x=1", duration_seconds: 16.5 }),
    card(id), card(1, { video_id: Number(id) }), card(2, { source_url: link(3) }),
    card(3, { source_url: "https://example.com/video/3" }),
    card(4, { title: [], author: 12, duration_seconds: 999999 }),
    card(5, { source_url: "https://www.douyin.com/note/5", duration_seconds: 500 }),
  ]);
  assert.deepEqual(rows.map(r => r.video_id), [id, "4", "5"]);
  assert.equal(rows[0].source_url, link(id));
  assert.equal(rows[0].duration_seconds, 17);
  assert.equal(rows[1].duration_seconds, undefined);
  assert.equal(rows[1].author, "");
  assert.ok(rows[1].title.includes("4"));
  assert.equal(rows[2].content_type, "image");
  assert.equal(rows[2].duration_seconds, undefined);
  assert.deepEqual(normalizeResults(null), []);
  assert.equal(normalizeResults(Array.from({ length: 40 }, (_, i) => card(i + 1))).length, 30);
});

test("previews only accept HTTPS image addresses on known media hosts", () => {
  const good = "https://p3.douyinpic.com/path.jpg";
  assert.equal(coverUrl(good), good);
  for (const url of [null, {}, "file:///tmp/image", "http://p3.douyinpic.com/a", "https://p3.douyinpic.com.example.org/",
    "https://mydouyinpic.com/path.jpg", "https://example.org/p3.douyinpic.com", "https://p3.douyinpic.com:5051/",
    "https://user@p3.douyinpic.com/", good + "a".repeat(4096)]) assert.equal(coverUrl(url), undefined);
});

test("title and author terms combine with type and availability without losing hidden picks", () => {
  const rows = normalizeResults([card(1, { author: "Alice" }), card(2, { content_type: "image" }), card(3), card(4)]);
  const model = new DiscoverySelection(rows, item =>
    item.video_id === "3" ? "saved" : item.video_id === "4" ? "queued" : "new");
  assert.equal(model.chosen.size, 0);
  model.terms = "  逆光     aliCe  ";
  assert.deepEqual(model.visible(), [rows[0]]);
  model.selectVisible();
  model.terms = "";
  model.kind = "image";
  assert.deepEqual(model.visible(), [rows[1]]);
  model.selectVisible();
  model.kind = "video";
  assert.equal(model.visible().length, 3);
  model.onlyNew = true;
  assert.deepEqual(model.visible(), [rows[0]]);
  assert.equal(model.select(rows[2], true), false);
  assert.equal(model.select(rows[3], true), false);
  assert.deepEqual([...model.chosen], ["1", "2"]);
  const candidates = model.candidates("ocr", "  周末练习  ");
  assert.equal(candidates.length, 2);
  assert.equal(candidates[1].input, "https://www.douyin.com/note/2");
  assert.ok(candidates.every(c => c.mode === "ocr" && c.thought === "周末练习"));
});

test("bulk picks respect ten across all filters and recheck queue state immediately before saving", () => {
  const rows = normalizeResults(Array.from({ length: 17 }, (_, i) => card(i + 1)));
  const queued = new Set(["2", "5"]);
  const model = new DiscoverySelection(rows, r => queued.has(r.video_id) ? "queued" : "new");
  model.selectVisible();
  assert.equal(model.chosen.size, 10);
  assert.equal(model.select(rows[16], true), false);
  model.select(rows[0], false);
  model.terms = "17";
  model.selectVisible();
  assert.equal(model.chosen.has("17"), true);
  assert.equal(model.chosen.size, 10);
  queued.add("17");
  assert.equal(model.candidates("auto", "").length, 9);
  assert.equal(model.chosen.has("17"), false);
  assert.ok(model.candidates("auto", "  ").every(c => !queued.has(c.knownId) && !c.thought));
});

test("pasted titles, zero-width separators and punctuation preserve dedupe and skip non-work pages", () => {
  const found = scanLinks('“https://v.dou\u200byin.com/ABC/”\nhttps://www.douyin.com/user/abc ' +
    'https://www.douyin.com/search/人像 https://www.douyin.com/note/7。' +
    'https://www.douyin.com/?modal_id=7 https://www.douyin.com/live/8 https://example.com/');
  assert.deepEqual(found, {
    links: ["https://v.douyin.com/ABC/", "https://www.douyin.com/note/7"], repeated: 1, skipped: 4,
  });
});

test("opening a browser requires an explicit local request and normal searches stay backwards compatible", async () => {
  globalThis.window = globalThis;
  const sent = [];
  const { BackendClient } = sourceModules({ requestUrl: async request => {
    sent.push(request);
    return { status: 200, json: { success: true, items: [] } };
  } })("./backend");
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    const c = new BackendClient({ serverUrl: "http://" + host + ":5051", timeoutSeconds: 30 });
    await c.search("摄影");
    assert.deepEqual(JSON.parse(sent.at(-1).body), { query: "摄影", limit: 20 });
    assert.equal(sent.at(-1).headers["X-Source-Scout-Window"], undefined);
    await c.search("摄影", 10, true);
    assert.deepEqual(JSON.parse(sent.at(-1).body), { query: "摄影", limit: 10, interactive: true });
    assert.equal(sent.at(-1).headers["X-Source-Scout-Window"], "open");
  }
  const remote = new BackendClient({ serverUrl: "https://example.test/", timeoutSeconds: 30 });
  assert.throws(() => remote.search("摄影", 5, true), /本机/);
  assert.equal(sent.length, 6);
});
