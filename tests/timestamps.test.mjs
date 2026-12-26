import assert from "node:assert/strict";
import test from "node:test";
import { sourceModules, vault } from "./helpers.mjs";

const load = sourceModules();
const { DEFAULT_SETTINGS } = load("./contracts");
const { noteBody, clippingBody } = load("./markdown");
const { writeKnowledgeNote, writeClipping, createDocument } = load("./note-writer");
const { isTranscript, transcriptTimes, exportTranscript } = load("./timestamps");
const { withBody, entryFromMetadata, passages, selectionAnchor } = load("./reading");
const { prepareReview } = load("./proofread");
const { Library } = load("./library");
const { readSettings } = load("./utils");
const id = "7022222233333444555";
const url = "https://www.douyin.com/video/" + id;
const settings = { ...DEFAULT_SETTINGS, timestamps: false };
const sample = {
  success: true, title: "测试作品", author: "测试作者", text: "第一句\n第二句", video_id: id,
  transcript_source: "asr", content_type: "video",
  segments: [{ text: "第一句", start: 0 }, { text: "第二句", start: 63.125 }],
};
const flag = "source_scout_export: true\n";
const sub = "1\n00:07:02,450 --> 00:07:04,000\n这里有字幕\n";

test("reading-off saves all source time positions for video, subtitles and manual clippings", async () => {
  const t = vault();
  assert.equal(readSettings({ timestamps: false }).timestamps, false);
  const note = await writeKnowledgeNote(t.app, settings, {}, sample, url, "想法");
  const clip = await writeClipping(t.app, settings, "片段", sub);
  assert.deepEqual([...transcriptTimes(t.contents.get(note.path)).values()], ["00:00", "01:03.125"]);
  assert.deepEqual([...transcriptTimes(t.contents.get(clip.path)).values()], ["07:02.45"]);
  assert.ok(t.contents.get(note.path).includes(url));
  assert.ok(t.contents.get(note.path).includes("想法"));
  assert.equal(isTranscript({ type: "yue-excerpt" }), true);
  assert.equal(isTranscript({ douyin_id: id }), true);
  assert.equal(isTranscript({ cssclasses: ["yue-transcript"] }), false);
  assert.equal(isTranscript(null), false);
});

test("images retain their original numbering regardless of reading or export setting", async () => {
  const data = { ...sample, content_type: "image", transcript_source: "image_ocr",
    segments: sample.segments.map((segment, i) => ({ ...segment, image_index: i + 1 })) };
  const t = vault();
  const note = await writeKnowledgeNote(t.app, settings, {}, data, url);
  const raw = t.contents.get(note.path);
  for (const value of [raw, exportTranscript(raw, false), exportTranscript(raw, true), noteBody(data,url,[],"",false)]) {
    assert.match(value, /### 第 1 张[\s\S]+第一句[\s\S]+### 第 2 张[\s\S]+第二句/);
  }
  assert.equal(transcriptTimes(raw).size, 2);
  assert.equal(transcriptTimes(exportTranscript(raw, false)).size, 0);
});

test("handwriting, code, callouts, blank lines, HTML, comments, invalid times and CRLF survive export", () => {
  const source = [
    "\uFEFF---", 'douyin_id: "' + id + '"', 'title: "`01:02` 不处理"', "---",
    "# 题目", "", "`00:00` 手写日志  ", "## 校对线索", "> [!question] 00:04.5 · 请核对原片",
    "`03:23` 校对  ", "", "````md", "## 文案", "```", "`02:22` 示例  ", "````",
    "## 文案", "", "`00:04.5` 正文第一段  ", "`1:04:03.001` 正文第二段  ", "",
    "这是 `22:01` 句内时间。", "`08:08` 一行手记", "    `02:34` 缩进代码  ", "> `01:05` 引用  ",
    "`99:98` 无效  ", "```ts", "`00:01` hello  ", "```", "~~~", "`00:02` bye  ", "~~~",
    "%%", "`03:00` 注释  ", "%%", "<!-- 备注", "`04:00` 注释  ", "-->",
    "<pre>", "`05:00` 原样  ", "</pre>", "$$", "`00:03` 公式  ", "$$",
    "### 我的补充", "`02:10` 手写  ", "## 修改记录", "`21:00` 手写  ", "",
  ].join("\r\n");
  const times = transcriptTimes(source);
  assert.deepEqual([...times.values()], ["00:04.5", "1:04:03.001"]);
  const strip = s => s.replace("source_scout_export: true\r\n", "");
  assert.equal(strip(exportTranscript(source, true)), source);
  assert.equal(strip(exportTranscript(source, false)),
    source.replace("`00:04.5` 正文第一段", "正文第一段").replace("`1:04:03.001` 正文第二段", "正文第二段"));
  assert.throws(() => exportTranscript("## 文案\n`00:01` 原文  \n", false), /属性/);
});

test("legacy text with no timing is never guessed and existing timed notes are recognized", () => {
  for (const original of [noteBody(sample, url, [], "", false), clippingBody("标题", sub, false, "2026"),
    clippingBody("手动", "`01:23` 是我写下的例子", true, "2026")]) {
    assert.equal(transcriptTimes(original).size, 0);
    for (const use of [false, true]) assert.equal(exportTranscript(original,use).replace(flag,""), original);
  }
  for (const heading of ["文案", "正文", "原文", "转写文本", "字幕"]) {
    const old = noteBody(sample,url,[]).replace("## 文案","## " + heading);
    assert.deepEqual([...transcriptTimes(old).values()], ["00:00", "01:03.125"]);
  }
});

test("exports never replace originals or take over deduplication, recovery, or reading-list identity", async () => {
  const t = vault(), library = new Library(t.app);
  const raw = noteBody(sample, url, [], "留给以后");
  const body = exportTranscript(raw, false);
  const meta = { douyin_id: id, source_scout_export: true };
  const one = await createDocument(t.app, "库/导出", "副本-" + id, () => body);
  const two = await createDocument(t.app, "库/导出", "副本-" + id, () => body);
  assert.notEqual(one.path, two.path);
  assert.ok(t.contents.get(one.path).includes(url));
  assert.ok(t.contents.get(two.path).includes("留给以后"));
  for (const file of [one,two]) t.metadata.set(file, { frontmatter: meta });
  assert.equal(library.lookup(id), undefined);
  assert.equal(await library.findPendingNote(id), undefined);
  assert.deepEqual(await library.read(() => true, () => {}), []);
  assert.equal(isTranscript(meta), false);
  assert.equal(entryFromMetadata("副本.md", { ...meta, type: "yue-excerpt" }, 123), undefined);
  const real = t.create("库/原稿.md",raw);
  t.metadata.set(real, { frontmatter: { douyin_id: id } });
  library.invalidate();
  assert.equal(library.lookup(id), real);
});

test("2,264 cues keep exact wording, positions, review evidence and source in a near-hour transcript", async () => {
  const t = vault();
  const segments = Array.from({ length: 2264 }, (_, i) => ({
    text: "第" + (i + 1) + "段只有条件成立才建议选择这张牌。", start: Math.round(3598.75 * i / 2263 * 1000) / 1000,
  }));
  const text = segments.map(s => s.text).join("\n");
  const review = { status: "compared", compared: 2264, captions: 2264,
    differences: [{ start: 3598.75, caption: segments.at(-1).text, spoken: "第2264段必须选择这张牌。" }] };
  const file = await writeKnowledgeNote(t.app, settings, {}, { ...sample, segments, text, review }, url, "卡牌规则");
  const raw = t.contents.get(file.path);
  const marks = [...transcriptTimes(raw).values()];
  assert.equal(marks.length, 2264);
  assert.equal(marks.at(-1), "59:58.75");
  const entry = withBody(entryFromMetadata(file.path, { douyin_id: id, source_url: url }, 123), raw);
  assert.equal(passages(entry).length, 2264);
  assert.equal(selectionAnchor(entry, segments[2263].text).cues[0].time, "59:58.75");
  assert.equal(prepareReview(file.path,raw).rows[0].time, "59:58.75");
  const plain = exportTranscript(raw, false);
  assert.equal(plain.split("## 文案\n\n")[1], segments.map(s => s.text + "  \n").join(""));
  assert.ok(plain.includes("[!question] 59:58.75 · 请核对原片"));
  assert.ok(plain.includes("卡牌规则"));
  assert.ok(plain.includes(url));
  assert.equal(exportTranscript(raw, true).replace(flag,""), raw);
  assert.equal(t.contents.get(file.path), raw);
});
