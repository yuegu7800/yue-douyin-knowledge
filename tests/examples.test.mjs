import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { sourceModules } from "./helpers.mjs";

const root = new URL("../examples/three-seconds/", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const load = sourceModules();
const { bestPassage, choosePair, entryFromMetadata, searchEntries, withBody } = load("./reading");

function sample(title) {
  const name = title + ".md";
  const source = read(name);
  assert.match(source, /^---\ntype: yue-excerpt\n/);
  const author = source.match(/^author: "(.+)"$/m)?.[1];
  assert.ok(author);
  return withBody(entryFromMetadata(name, { type: "yue-excerpt", author }, 0), source);
}

test("the example Canvas can be reproduced from the two published excerpts", () => {
  const list = ["水面下的故事", "给对话留白", "地铁上的观察练习", "让动作代替台词", "窗边的光", "记忆折页"].map(sample);
  const hits = searchEntries(list, "沉默");
  assert.equal(hits.length, 2);
  const pair = choosePair(hits, list[0]);
  assert.equal(pair.bridge, "沉默");
  const first = bestPassage(pair.left, pair.bridge);
  const second = bestPassage(pair.right, pair.bridge);
  const note = read("对读 · 沉默.md");
  for (const item of [first, second]) assert.ok(note.includes("> " + item.text));
  const idea = note.split("## 写场戏\n\n")[1].split("\n\n")[1];
  const canvas = load("./canvas").dialogueCanvas({ pair, first, second, lens: "story", idea }, "对读 · 沉默");
  assert.deepEqual(JSON.parse(canvas), JSON.parse(read("对读 · 沉默.canvas")));
});

test("the shipped SRT and the review example agree at 4.5 seconds", () => {
  const { prepareReview, reviewBody } = load("./proofread");
  const name = "校对练习/月光和日出";
  const draft = prepareReview(name + ".md", read(name + ".md"));
  const { segments } = load("./markdown").parseCaptions(read(name + ".srt"));
  assert.equal(segments.length, 3);
  assert.equal(segments[1].start, 4.5);
  assert.equal(draft.rows.length, 1);
  const diff = draft.rows[0];
  assert.equal(diff.time, "00:04.5");
  assert.equal(diff.caption, segments[1].text);
  assert.equal(diff.spoken, diff.caption.replace("日记", "笔记"));
  diff.value = diff.spoken;
  const answer = read("校对练习/校对 · 月光和日出.md");
  const created = answer.match(/^imported_at: "(.+)"$/m)[1];
  assert.equal(reviewBody(draft, "[[月光和日出#文案]]", created).trim(), answer.trim());
});

test("the demo vault contains working local references without plugin settings", () => {
  const files = fs.readdirSync(root, { recursive: true, withFileTypes: true });
  const names = new Set(files.filter((f) => f.isFile()).map((f) => f.name));
  for (const f of files) {
    assert.ok(!f.name.startsWith("."));
    if (!f.isFile()) continue;
    assert.match(f.name, /\.(md|canvas|srt|mp4)$/);
    if (!f.name.endsWith(".md")) continue;
    const md = fs.readFileSync(f.parentPath + "/" + f.name, "utf8");
    assert.doesNotMatch(md, /https?:\/\/|obsidian:\/\/|douyin_id:/);
    for (const [, target] of md.matchAll(/\[\[([^#|\]]+)/g)) {
      assert.ok(names.has(target) || names.has(target + ".md"), target);
    }
  }
});
