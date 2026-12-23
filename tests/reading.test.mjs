import assert from "node:assert/strict";
import test from "node:test";
import { sourceModules, vault } from "./helpers.mjs";

const load = sourceModules();
const { dialogueCanvas } = load("./canvas");
const { withBody, entryFromMetadata, searchEntries, choosePair, bestPassage, passages } = load("./reading");
const { Library } = load("./library");
const { noteBody, markDifference, parseCaptions, clippingBody, literal, plain } = load("./markdown");
const { validId, readSettings, safeFolder, noteFilename, joinUrl, clockLabel, scanLinks, douyinUrl } = load("./utils");
const { DEFAULT_SETTINGS } = load("./contracts");
const original = { video_id: "7561056239876543210", author: "记录者", title: "一段话", content_type: "video", text: "第一句\n第二句" };
const note = (path, n, text) => withBody(entryFromMetadata(path,
  { douyin_id: String(n), author: "写作者" + n, source: "https://www.douyin.com/video/" + n }, 50),
  "---\ntitle: source\n---\n# 例子 " + n + "\n## 原视频\n链接\n## 文案\n" + text + "\n## 其他\n不属于文案");

test("19 digit IDs do not pass through floating point", () => {
  assert.equal(validId(original.video_id), original.video_id);
  assert.equal(validId(Number(original.video_id)), undefined);
  assert.equal(validId(123), "123");
  assert.equal(validId("abc"), undefined);
});

test("scan handles adjacent Chinese punctuation, modal links, tracking and mixed hosts", () => {
  const link = "https://www.douyin.com/video/123";
  const result = scanLinks("这是（" + link + "?track=1），https://v.douyin.com/Abc/。" +
    "https://www.douyin.com/?modal_id=123 https://other.example/");
  assert.deepEqual(result, { links: [link, "https://v.douyin.com/Abc/"], repeated: 1, skipped: 1 });
  for (const url of ["file:///abc", "https://example.com/123", "https://notdouyin.com/video/234",
    "https://douyin.com@other.example/a", "https://example.com@v.douyin.com/a"]) assert.equal(douyinUrl(url), undefined);
});

test("a long and otherwise identical title keeps the complete work ID", () => {
  const name = noteFilename("超长标题".repeat(130), original.video_id);
  assert.ok(name.endsWith("-" + original.video_id + ".md"));
  assert.ok(name.length <= 83);
  assert.notEqual(name, noteFilename("超长标题".repeat(130), "7561056239876543211"));
});

test("paths are limited to relative visible folders", () => {
  for (const value of ["", ".", "../outside", "A/../B", "D:\\docs", ".obsidian/files", "/abs", "a|b", "a/aux", "a//b"]) {
    assert.throws(() => safeFolder(value));
  }
  assert.equal(safeFolder("收集\\附件"), "收集/附件");
  assert.equal(joinUrl("http://127.0.0.1:5051", "/files/one.jpg"), "http://127.0.0.1:5051/files/one.jpg");
  assert.throws(() => joinUrl("http://127.0.0.1:5051", "https://example.com/two.jpg"));
});

test("old settings merge with the new defaults without losing a deliberate custom port", () => {
  assert.equal(DEFAULT_SETTINGS.serverUrl, "http://127.0.0.1:5051");
  assert.deepEqual(readSettings({}), DEFAULT_SETTINGS);
  const merged = readSettings({ serverUrl: "http://localhost:5251", saveImages: false,
    requestTimeoutSeconds: Infinity, transcriptMode: "invented" });
  assert.equal(merged.serverUrl, "http://localhost:5251");
  assert.equal(merged.saveImages, false);
  assert.equal(merged.transcriptMode, "auto");
  assert.equal(merged.requestTimeoutSeconds, 600);
});

test("timestamps preserve SRT / WebVTT precision and hour rollover", () => {
  assert.deepEqual(["00:00", "00:03.25", "00:04.5", "01:00", "1:00:00.001"],
    [0, 3.25, 4.5, 59.9999, 3600.001].map(clockLabel));
  const srt = "1\r\n00:00:00,000 --> 00:00:04,400\r\n开头\r\n\r\n2\r\n00:00:04,500 --> 00:00:06,000\r\n结尾";
  assert.equal(parseCaptions(srt).text, "开头\n结尾");
  const vtt = "WEBVTT\n\n00:03.250 --> 00:05.000 align:left\n一段话";
  assert.equal(parseCaptions(vtt).segments[0].start, 3.25);
  assert.ok(clippingBody("片段", vtt, true, "2026").includes("00:03.25"));
  assert.ok(!clippingBody("片段", vtt, false, "2026").includes("00:03.25"));
});

test("partial subtitle matches cannot silently drop prose", () => {
  const mixed = "00:01.000 --> 00:03.000\n一\n\n另外的想法";
  assert.deepEqual(parseCaptions(mixed), { text: mixed, segments: [] });
  assert.equal(parseCaptions("00:06.000 --> 00:03.000\n倒序").segments.length, 0);
});

test("captions and attribution are preserved as text, including square brackets", () => {
  const string = '一行 [[名字]] 和 ![原图](https://example.com/p.png) <tag> #标题';
  assert.equal(plain(literal(string)), string);
  const body = noteBody({ ...original, title: "第一行\n## 第二行", text: string }, "bad", []);
  assert.ok(body.includes('douyin_id: "' + original.video_id + '"'));
  assert.ok(body.includes("https://www.douyin.com/video/" + original.video_id));
  assert.ok(!body.includes("![原图]"));
  assert.ok(!body.includes("\n## 第二行"));
});

test("comparison shows exact differing characters and keeps the original transcript", () => {
  assert.equal(markDifference("写进日记", "写进笔记"), "写进==日==记");
  const result = { ...original, segments: [{ start: 0, text: "第一句" }, { start: 4.5, text: "第二句" }],
    review: { status: "compared", compared: 2, captions: 2, differences: [{ start: 4.5, caption: "第二句", spoken: "第三句" }] } };
  const md = noteBody(result, "", [], "留作示例");
  assert.match(md, /review_count: 1/);
  assert.match(md, /00:04.5/);
  assert.match(md, /==二==/);
  assert.match(md, /==三==/);
  assert.ok(md.split("## 文案")[1].includes("第二句"));
  assert.ok(!md.split("## 文案")[1].includes("第三句"));
  assert.ok(noteBody({ ...original, segments: [{ text: "unrelated", start: 0 }] }, "", []).includes("第一句"));
});

test("carousel includes its description, ordered images and OCR page numbers", () => {
  const md = noteBody({ ...original, text: "描述\n第一句\n第二句", content_type: "image",
    segments: [{ image_index: 1, text: "第一句" }, { image_index: 2, text: "第二句" }] }, "", ["a.jpg", "b.jpg"]);
  assert.match(md, /描述[\s\S]*第 1 张[\s\S]*第一句[\s\S]*第 2 张[\s\S]*第二句/);
  assert.ok(md.indexOf("a.jpg") < md.indexOf("b.jpg"));
});

test("legacy headings, multi-term search, and same-work duplicates", () => {
  const a = note("a.md", 11, "第一个问题\n是关于沉默的");
  const b = note("b.md", 12, "沉默也值得观察。");
  const c = note("c.md", 11, "沉默的第三种含义");
  assert.equal(a.section, "文案");
  assert.equal(a.url, "https://www.douyin.com/video/11");
  assert.equal(entryFromMetadata("x.md", {}, 0), undefined);
  assert.equal(searchEntries([a, b], "沉默 写作者12")[0], b);
  assert.deepEqual(searchEntries([a, b], "不属于文案"), []);
  assert.equal(choosePair([a, c], a), undefined);
  const pair = choosePair([a, b, c], a);
  assert.equal(pair.right, b);
  assert.equal(pair.bridge, "沉默");
  assert.ok(bestPassage(a, pair.bridge).text.includes("沉默"));
  assert.ok(passages(a).every((part) => a.text.includes(part.text)));
});

test("timed cues remain separate and attributed", () => {
  const ticks = String.fromCharCode(96);
  const row = note("a.md", 1, ticks + "00:00" + ticks + " 开始\n" + ticks + "00:04.25" + ticks + " 再见");
  assert.deepEqual(bestPassage(row, "再见"), { text: "再见", time: "00:04.25" });
});

test("each canvas has two linked sources, two literal quotes, a prompt and an idea without overlaps", () => {
  const left = note("笔记/甲.md", 51, "留给她三秒钟的沉默。");
  const right = note("笔记/乙.md", 52, "沉默也是一种回应。");
  const draft = { pair: { left, right, bridge: "沉默" }, first: bestPassage(left), second: bestPassage(right),
    lens: "story", idea: "把钥匙留在门口。" };
  const { nodes, edges } = JSON.parse(dialogueCanvas(draft, "对读 · 沉默"));
  assert.equal(nodes.length, 6);
  assert.equal(edges.length, 5);
  assert.equal(new Set([...nodes, ...edges].map((item) => item.id)).size, 11);
  assert.deepEqual(nodes.filter((node) => node.type === "file").map((n) => n.file), [left.path, right.path]);
  assert.ok(nodes.filter((node) => node.type === "file").every((n) => n.subpath === "#文案"));
  assert.ok(nodes.some((item) => item.text?.includes(draft.idea)));
  for (const node of nodes) for (const other of nodes) {
    if (node.id !== other.id) assert.ok(node.x >= other.x + other.width || other.x >= node.x + node.width ||
      node.y >= other.y + other.height || other.y >= node.y + node.height);
  }
  for (const edge of edges) for (const key of ["fromNode", "toNode"]) {
    assert.ok(nodes.some((node) => node.id === edge[key]));
  }
});

test("library reads only opted-in files and resolves a duplicate to the copy with a transcript", async () => {
  const env = vault();
  const file = env.create("old.md", "## 文案\n正确的笔记");
  const other = env.create("copy.md", "## 原视频\n没有字幕");
  env.metadata.set(file, { frontmatter: { douyin_id: "13" }, headings: [{ level: 2, heading: "文案" }] });
  env.metadata.set(other, { frontmatter: { douyin_id: "13" } });
  const privateFile = env.create("private.md", "unrelated");
  const fetched = [];
  env.app.vault.cachedRead = async (note) => { fetched.push(note); return env.contents.get(note.path); };
  const library = new Library(env.app);
  assert.equal(library.lookup("13"), file);
  const entries = await library.read(() => true, () => {});
  assert.equal(entries.length, 2);
  assert.ok(!fetched.includes(privateFile));
  env.files.delete(file.path);
  library.invalidate(file);
  assert.equal(library.lookup("13"), other);
});
