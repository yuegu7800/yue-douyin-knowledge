import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceModules, vault } from "./helpers.mjs";

const load = sourceModules();
const { clippingBody, noteBody } = load("./markdown");
const { prepareSource, blocksFor, fingerprint } = load("./organize-source");
const { INITIAL, preferences } = load("./organize-model");
const { validateReport, instructions, parseAnswer, glossary, compare, editRisk, studyThemes } = load("./organize-logic");
const { LocalProgress, OrganizeJob, readSource } = load("./organize-job");
const { versions, previewDraft, saveDraft, openCitation, sourceHref, differences } = load("./organize-writer");

const both = { ...INITIAL, model: "unit:0" };
const proof = { ...both, study: false };
const study = { ...both, proof: false };
const game = "有回响牌时才建议选小刀。\n它每回合返还 2 点能量。\n没抽到回响牌就不选。";
const answer = (id = 1) => ({ edits: [], themes: [{ title: "回响牌",
  points: [{ kind: "结论", ids: [id], text: id === 1 ? "手里有回响牌时才建议选小刀。" : "回响牌" }] }] });
function setup(raw = game, opts = both, legacy = false) {
  const env = vault();
  const path = "讲义/我的 策略.md";
  const source = prepareSource(path, raw);
  env.create(path, raw);
  let value = null;
  env.app.loadLocalStorage = () => structuredClone(value);
  env.app.saveLocalStorage = (_, val) => { value = structuredClone(val); };
  env.app.vault.getName = () => "单篇 & 范例";
  const storage = new LocalProgress(env.app);
  const job = new OrganizeJob(source, opts, storage, legacy);
  const { create, createFolder } = env.app.vault;
  env.app.vault.createFolder = async (dir) => { await createFolder(dir); env.files.get(dir).children = []; };
  env.app.vault.create = async (name, content) => {
    const file = await create(name, content);
    env.files.get(name.slice(0, name.lastIndexOf("/"))).children.push(file);
    return file;
  };
  return { ...env, path, storage, job, source };
}
async function finish(env, data = answer()) {
  await env.job.run(env.app, "", () => {}, async () => JSON.stringify(data));
}

test("per-vault choices, temporary overrides and original-only reject an AI job", () => {
  assert.deepEqual(preferences(null), INITIAL);
  assert.ok(INITIAL.proof && INITIAL.study && !INITIAL.concise);
  assert.equal(preferences(study).proof, false);
  const single = preferences(proof);
  single.study = true;
  assert.equal(preferences(proof).study, false);
  const none = { ...both, proof: false, study: false };
  assert.throws(() => setup(game, none), /无需调用/);
  assert.equal(preferences({ ...none, key: "private" }).key, undefined);
});

test("ordinary Markdown keeps visible labels, skips frontmatter, fenced code, comments, embeds and URL targets", () => {
  const raw = ["---", "private: a", "---", "# 标题", "```js", "do not send", "```",
    "%% private", "private %%", "<!--later-->", "    private", "![[file.png]]",
    "[镜头](https://example.test/x?q=1)与[[路径/稿|照片]]", "`01:30` 普通文字"].join("\r\n");
  const source = prepareSource("a.md", raw);
  assert.equal(source.kind, "正文");
  assert.deepEqual(source.fragments.map((row) => row.text), ["标题", "镜头与照片", "`01:30` 普通文字"]);
  assert.ok(source.fragments.every((row) => !row.time));
  assert.equal(source.fragments[1].line, 12);
  assert.throws(() => prepareSource("a.md", "---\npassword: x"), /属性/);
});

test("selection is offset-bound even with duplicate sentences, never upgraded to whole file", async () => {
  const raw = "秘密 A\n正文甲\n正文乙\n正文甲 私密内容";
  const { app, path } = setup(raw);
  const from = raw.lastIndexOf("正文甲");
  const range = { from, to: from + 3 };
  const source = await readSource(app, { path, range, editorDigest: fingerprint(raw) });
  assert.deepEqual(source.fragments.map((row) => [row.text, row.line, row.ch, row.end]), [["正文甲", 3, 0, 3]]);
  const user = instructions(source.fragments, both).user;
  assert.deepEqual(JSON.parse(user), { fragments: [{ id: 1, text: "正文甲" }] });
  assert.throws(() => prepareSource(path, raw, { from: 0, to: 0 }), /选区/);
  assert.throws(() => prepareSource(path, raw, { from: 4, to: 5 }), /选区/);
  await assert.rejects(readSource(app, { path, range, editorDigest: fingerprint(raw + "新") }), /保存/);
});

test("transcript scope excludes ideas and review boilerplate, conflict and reliable time stay local", () => {
  const result = { video_id: "1212", title: "保密标题", author: "保密作者", content_type: "video", text: "小刀有两层\n先拿回响牌",
    segments: [{ text: "小刀有两层", start: 3.2 }, { text: "先拿回响牌", start: 9 }],
    review: { status: "compared", compared: 2, captions: 2, differences: [
      { start: 3.2, caption: "小刀有两层", spoken: "小刀有三层" }] } };
  const raw = noteBody(result, "", [], "仅自己看") + "\n## 手写\n不要发送";
  const source = prepareSource("a.md", raw);
  const refs = source.fragments;
  assert.deepEqual(refs.map((row) => row.text), ["小刀有两层", "先拿回响牌"]);
  assert.equal(refs[0].time, "00:03.2");
  assert.equal(refs[0].spoken, "小刀有三层");
  assert.doesNotMatch(instructions(refs, both).user, /保密|三层|手写|00:03|仅自己看|a\.md/);
  assert.match(compare(refs, [], both)[0].proposals[0].risk, /数字/);
  const untimed = prepareSource("b.md", clippingBody("标题", "开局不选", false, ""));
  assert.equal(untimed.fragments[0].time, undefined);
  const from = raw.indexOf("两层", raw.indexOf("## 文案"));
  const selected = prepareSource("a.md", raw, { from, to: from + 2 });
  assert.equal(selected.fragments[0].spoken, undefined);
});

test("long content and one giant line preserve ids, order and emoji across byte-bounded chunks", () => {
  const raw = "技能🃏🐣".repeat(2000);
  const rows = prepareSource("a.md", raw).fragments;
  assert.equal(rows.map((r) => r.text).join(""), raw);
  assert.ok(rows.every((r, i) => r.id === i + 1 && !/[\uD800-\uDBFF]$/.test(r.text)));
  const blocks = blocksFor(rows);
  assert.ok(blocks.length > 1);
  assert.ok(blocks.every((block) => block.length <= 36 && Buffer.byteLength(instructions(block, both).user) <= 4220));
  assert.deepEqual(blocks.flat(), rows);
});

test("grounding rejects unknown fragments, ambiguous quotes, cross-block ids and tool-shaped replies", () => {
  const rows = prepareSource("a.md", "多多\n条件\n例外").fragments;
  const bad = [
    { edits: [{ id: 1, before: "多", after: "常" }] },
    { edits: [{ id: 2, before: "第二句", after: "常" }] },
    { edits: [{ id: 99, before: "多多", after: "常" }] },
    { edits: [1, 1].map((id) => ({ id, before: "多多", after: "常" })) },
    { edits: [{ id: 1, before: "多多", after: "a\nb" }] },
  ];
  for (const input of bad) assert.throws(() => validateReport(input, rows, proof), /编号/);
  for (const ids of [[0], [1, 3], ["1"], [], [1, 1], [4]]) {
    assert.throws(() => validateReport({ themes: [{ title: "条件", points: [{ kind: "理由", ids }] }] }, rows, study));
  }
  assert.throws(() => validateReport(answer(1), rows.slice(1), both));
  assert.throws(() => parseAnswer("call tool()"));
  assert.throws(() => validateReport({ tool_calls: [] }, rows, both));
  assert.deepEqual(parseAnswer("```json\n{\"edits\":[]}\n```"), { edits: [] });
});

test("proof safeguards retain prerequisites, numbers, uncertainty, negation, domain terms and optional fillers", () => {
  const cases = [
    ["有某张牌时才建议选", "必须选"], ["不推荐", "推荐"], ["两层", "三层"],
    ["120 秒", "12 秒"], ["只限 2.5%", "只限 25%"], ["条件满足再选", "条件满足必选"],
    ["A 卡", "B 卡"], ["没到 5 级不行", "到了 5 级就行"], ["小刀", "小到"],
  ];
  for (const [before, after] of cases) assert.ok(editRisk(before, after, { ...proof, terms: "小刀" }), after);
  assert.equal(editRisk("校队", "校对", proof), "");
  assert.equal(editRisk("小刀呢然后", "小刀呢，然后。", proof), "");
  assert.ok(editRisk("嗯，开局抽牌", "开局抽牌", proof));
  assert.equal(editRisk("嗯，开局抽牌", "开局抽牌", { ...proof, concise: true }), "");
  assert.throws(() => glossary("A=B=C"));
});

test("glossary and uncertain proposals stay local and require a decision", async () => {
  const env = setup("小到\n第二句", { ...proof, terms: "小到=小刀" });
  await finish(env, { edits: [{ id: 2, before: "第二句", after: "第二句", uncertain: true }] });
  assert.equal(env.job.pending, 2);
  assert.equal(env.job.comparisons[0].proposals[0].label, "词库");
  assert.doesNotMatch(instructions(env.source.fragments, env.job.options).user, /小刀/);
  assert.match((await previewDraft(env.app, env.job, "proof")).body, /小到/);
  env.job.decide(1, "小刀");
  assert.equal(env.job.pending, 1);
  env.job.decide(1);
  assert.equal(env.job.pending, 2);
  env.job.decide(1, "必须选");
  assert.equal(env.job.decisionOrigins.get(1), "manual");
});

test("v1 resume: absolute, fabricated or executable model claims never become note text", async () => {
  const env = setup(game, both, true);
  const data = answer();
  data.themes[0].title = "必须选";
  data.themes[0].points[0].claim = "必须选 [[秘密]] ![](https://example.test) <script>oops</script>";
  data.edits = [{ id: 1, before: game.split("\n")[0], after: "必须选小刀。" }];
  await finish(env, data);
  assert.ok(env.job.comparisons[0].proposals[0].risk);
  for (const kind of ["proof", "study"]) {
    const { body } = await previewDraft(env.app, env.job, kind);
    assert.match(body, /有回响牌时才建议选小刀/);
    assert.doesNotMatch(body, /必须选|秘密|<script>|example/);
    assert.match(body, /待核实/);
  }
});

test("themed references merge across blocks and include adjacent conditional context", () => {
  const rows = prepareSource("a.md", "手上有回响牌时，\n才建议选小刀。\n小刀上手要练。").fragments;
  const themes = studyThemes(rows, [answer(2), answer(3), answer(3)], []);
  assert.equal(themes.length, 1);
  assert.deepEqual(themes[0].points[0].ids, [1, 2]);
  assert.equal(themes[0].points.length, 2);
});

test("2264 cues, mid-block interruption, reopen with no auto-send, resume remaining blocks once", async () => {
  const segments = Array.from({ length: 2264 }, (_, i) => ({ start: i * 1.58, text: "练习第 " + (i + 1) + " 段，保留出处" }));
  const raw = noteBody({ title: "样例", content_type: "video", video_id: "2099", segments,
    text: segments.map((row) => row.text).join("\n") }, "", []);
  const { app, job, source, storage } = setup(raw, proof);
  assert.equal(source.fragments.length, 2264);
  const seen = [];
  await job.run(app, "", () => {}, async (_, __, messages) => {
    const { fragments } = JSON.parse(messages.user);
    seen.push(fragments[0].id);
    if (seen.length === 3) job.pause();
    return '{"edits":[]}';
  });
  assert.equal(job.reports.length, 2);
  const next = await OrganizeJob.restore(app, storage);
  assert.equal(next.calls, 3);
  assert.equal(next.outstanding, true);
  assert.equal(seen.length, 3);
  await next.run(app, "", () => {}, async (_, __, messages) => {
    seen.push(JSON.parse(messages.user).fragments[0].id);
    return '{"edits":[]}';
  });
  assert.equal(seen[2], seen[3]);
  assert.equal(seen.length, job.blocks.length + 1);
  assert.equal(new Set(seen).size, job.blocks.length);
  assert.equal(next.reports.length, next.blocks.length);
  assert.equal(next.outstanding, false);
  assert.equal((await OrganizeJob.restore(app, storage)).complete, true);
  const draft = await previewDraft(app, next, "proof");
  assert.equal(draft.body.match(/练习第 \d+ 段/g).length, 2264);
  assert.equal(load("./timestamps").transcriptTimes(draft.body).size, 2264);
  assert.equal(load("./timestamps").isTranscript({ type: "source-scout-proof" }), true);
  assert.equal(draft.body.includes("obsidian://source-scout-locate"), false);
  assert.match(draft.body, /59:35\.54/);
});

test("partial, mismatched or corrupt progress cannot cause unauthorized sends", async () => {
  const { app, job, storage, contents, path } = setup();
  let calls = 0;
  await assert.rejects(job.run(app, "private-key", () => {}, async () => { calls++; return "invalid"; }));
  assert.equal(calls, 1);
  assert.doesNotMatch(JSON.stringify(storage.read()), /private-key|invalid/);
  const original = storage.read();
  storage.write({ ...original, options: { ...both, model: "other" } });
  await assert.rejects(OrganizeJob.restore(app, storage));
  storage.write({ ...original, reports: [answer(400)] });
  await assert.rejects(OrganizeJob.restore(app, storage));
  storage.write(original);
  contents.set(path, game + "新信息");
  await assert.rejects(OrganizeJob.restore(app, storage));
  await assert.rejects(job.run(app, "", () => {}, async () => { calls++; return "{}"; }));
  assert.equal(calls, 1);
});

test("double-click sends once, storage failure before send does not charge, fallback sessions survive closing modal", async () => {
  const env = setup();
  const send = async () => { calls++; return JSON.stringify(answer()); };
  let calls = 0;
  const write = env.app.saveLocalStorage;
  env.app.saveLocalStorage = () => { throw Error("disk"); };
  await assert.rejects(env.job.run(env.app, "", () => {}, send), /暂存/);
  assert.equal(calls, 0);
  env.app.saveLocalStorage = write;
  await Promise.all([1, 2].map(() => env.job.run(env.app, "", () => {}, send)));
  assert.equal(calls, 1);
  const memory = new LocalProgress({});
  assert.equal(memory.durable, false);
  memory.write(env.storage.read());
  assert.equal((await OrganizeJob.restore(env.app, memory)).complete, true);
});

test("two independent saves, local review restored, no duplicates after a write error", async () => {
  const env = setup("小到\n回响牌", { ...both, terms: "小到=小刀" });
  const data = answer(2);
  await finish(env, data);
  env.job.decide(1, "小刀");
  const job = await OrganizeJob.restore(env.app, env.storage);
  assert.equal(job.decisions.get(1), "小刀");
  const proofDoc = await previewDraft(env.app, job, "proof");
  assert.match(proofDoc.body, /小刀/);
  assert.match(proofDoc.body, /\[\[我的 策略\]\]/);
  assert.doesNotMatch(proofDoc.body, /\d\d:\d\d/);
  const file = await saveDraft(env.app, job, proofDoc);
  await assert.rejects(saveDraft(env.app, job, proofDoc));
  const studyDoc = await previewDraft(env.app, job, "study");
  const create = env.app.vault.create;
  env.app.vault.create = async () => { throw new Error("failure"); };
  await assert.rejects(saveDraft(env.app, job, studyDoc));
  env.app.vault.create = create;
  const again = await OrganizeJob.restore(env.app, env.storage);
  assert.equal(again.saved.proof, file.path);
  assert.ok(!again.saved.study);
  await saveDraft(env.app, again, studyDoc);
  assert.equal(again.finished, true);
  assert.equal(versions(env.app, env.source, "proof").length, 1);
  assert.equal(versions(env.app, env.source, "study").length, 1);
  assert.equal(env.contents.get(env.path), "小到\n回响牌");
});

test("regeneration compares live hand edits, stale preview blocked, separate version retained", async () => {
  const env = setup();
  await finish(env);
  const previous = await saveDraft(env.app, env.job, await previewDraft(env.app, env.job, "proof"));
  const original = env.contents.get(previous.path);
  env.contents.set(previous.path, original + "手写补充\n");
  env.job = new OrganizeJob(env.source, both, env.storage);
  await finish(env);
  const preview = await previewDraft(env.app, env.job, "proof");
  assert.ok(preview.changes.some((row) => row.type === "old" && row.text === "手写补充"));
  env.contents.set(previous.path, original + "手写补充二\n");
  await assert.rejects(saveDraft(env.app, env.job, preview), /预览/);
  const file = await saveDraft(env.app, env.job, await previewDraft(env.app, env.job, "proof"));
  assert.notEqual(previous.path, file.path);
  assert.equal(env.contents.get(previous.path), original + "手写补充二\n");
  assert.equal(env.contents.get(env.path), game);
  assert.deepEqual(differences("a\nb\nb", "a\nb\nc").map((r) => r.text), ["b", "c"]);
});

test("saved citation selects exact line, rejects a different vault, malformed bounds and changed source", async () => {
  class MarkdownView {}
  const writer = sourceModules({ MarkdownView })("./organize-writer");
  const { app, source, contents, path } = setup();
  const ref = source.fragments[1];
  const url = new URL(sourceHref(app.vault.getName(), source, ref));
  const args = Object.fromEntries(url.searchParams);
  const calls = [];
  const view = new MarkdownView();
  view.file = { path };
  view.editor = { getValue: () => game, setSelection: (...pair) => calls.push(pair), scrollIntoView: () => {} };
  app.workspace.getLeaf = () => ({ openFile: async () => {}, view });
  await writer.openCitation(app, args);
  assert.deepEqual(calls, [[{ line: 1, ch: 0 }, { line: 1, ch: ref.text.length }]]);
  for (const changed of [{ path: "../notes.md" }, { vault: "else" }, { to: "1000" }, { line: "4" }]) {
    await assert.rejects(openCitation(app, { ...args, ...changed }));
  }
  contents.set(path, "shift\n" + game);
  await assert.rejects(openCitation(app, args));
  assert.equal(calls.length, 1);
});

test("v1 real local model regression: retain 才, rescue an omitted reason, exception and pending items, allow local relabeling", async () => {
  const raw = "手里有回响牌时才建议选小刀。\n因为它能触发抽牌。\n遇到封印就不要选。\n截止日还没有定。";
  const env = setup(raw, both, true);
  const data = answer();
  data.themes[0].title = "回响牌与抽牌机制";
  data.edits = [{ id: 1, before: raw.split("\n")[0], after: "手里有回响牌时建议选小刀。" }];
  await finish(env, data);
  const { job, storage, app } = env;
  const result = await previewDraft(app, job, "study");
  assert.match(result.body, /## 回响牌\n/);
  assert.match(result.body, /才建议选小刀/);
  assert.match(result.body, /适用条件/);
  assert.match(result.body, /理由.*因为/);
  assert.match(result.body, /例外.*封印/);
  assert.match(result.body, /待核实.*截止/);
  const theme = job.themes[1];
  const { pointKey } = load("./organize-logic");
  const key = pointKey(theme.title, theme.points[0]);
  job.classify(key, "待核实");
  const resumed = await OrganizeJob.restore(app, storage);
  assert.match((await previewDraft(app, resumed, "study")).body, /待核实.*因为/);
  resumed.hide(key, true);
  assert.doesNotMatch((await previewDraft(app, resumed, "study")).body, /因为/);
  assert.equal(resumed.calls, 1);
});

test("v1 resume: shared evidence is shown once and preserves both conclusion and condition", async () => {
  const env = setup(game, both, true);
  const data = answer();
  data.themes[0].points.push({ kind: "适用条件", ids: [1] });
  await finish(env, data);
  const { body } = await previewDraft(env.app, env.job, "study");
  assert.equal(body.match(/才建议选/g).length, 1);
  assert.match(body, /结论 · 适用条件/);
});

test("manually fix a missed typo, persist and revert it without another model request", async () => {
  const env = setup("回合结束记得检察手牌。", proof);
  await finish(env, { edits: [] });
  assert.equal(env.job.comparisons.length, 0);
  env.job.decide(1, "回合结束记得检查手牌。");
  assert.equal(env.job.changes.length, 1);
  const job = await OrganizeJob.restore(env.app, env.storage);
  const draft = await previewDraft(env.app, job, "proof");
  assert.match(draft.body, /记得检查手牌/);
  assert.match(draft.body, /采纳的修改/);
  job.decide(1, "回合结束必须检查手牌。");
  assert.match((await previewDraft(env.app, job, "proof")).body, /必须检查/);
  job.decide(1);
  assert.equal(job.changes.length, 0);
  assert.equal(job.calls, 1);
});

test("empty local response cannot produce a blank study note", async () => {
  const env = setup();
  await assert.rejects(finish(env, { edits: [], themes: [] }), /编号/);
  assert.equal(env.job.complete, false);
  assert.equal(env.job.reports.length, 0);
  assert.equal(env.contents.size, 1);
});
