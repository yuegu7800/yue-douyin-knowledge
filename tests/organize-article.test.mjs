import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import { sourceModules, vault } from "./helpers.mjs";

const load = sourceModules();
const { OrganizeJob, LocalProgress } = load("./organize-job");
const { prepareSource, blocksFor, fingerprint, spans, spanLabel } = load("./organize-source");
const { planFor, payload, weight, passages, breakdown } = load("./organize-plan");
const { messagesFor, proseRisk } = load("./organize-compose");
const { INITIAL, preferences, cleanConnection } = load("./organize-model");
const { sourceHref, saveDraft, previewDraft } = load("./organize-writer");
const { pointKey } = load("./organize-logic");
const { noteBody } = load("./markdown");

const sourceText = "手里有回响牌时才建议选小刀。\n因为它能触发抽牌。\n遇到封印就不要选。\n回合结束记得检察手牌。";
const target = "手里有回响牌时才建议选小刀，利用小刀触发抽牌。遇到封印就不要选。";
const p = (text, ids, kind = "结论") => ({ text, ids, kind });
const theme = (title, ...points) => ({ title, points });
const article = () => ({ themes: [theme("小刀的选择时机", p(target, [1, 2, 3], "适用条件")),
  theme("回合结束", p("回合结束时，记得检查手牌。", [4]))],
  edits: [{ id: 4, before: "检察", after: "检查", uncertain: false }] });
const both = { ...INITIAL, endpoint: "https://provider.invalid/v1", model: "org/demo-test" };
const study = { ...both, proof: false };
const longCues = Array.from({ length: 2264 }, (_, i) => i < 816 ? "持有回响牌再选刀" : "封印时不要出刀");
const rawLong = noteBody({ title: "不发的标题", content_type: "video", video_id: "2099", text: longCues.join("\n"),
  segments: longCues.map((text, i) => ({ text, start: i * 1.58 })) }, "", [], "仅自己看");

function env(raw = sourceText, options = both, range) {
  const appEnv = vault();
  const { app, create, files } = appEnv;
  const path = "资料/私有路径.md";
  const source = prepareSource(path, raw, range);
  create(path, raw);
  app.vault.getName = () => "示例";
  let saved = null;
  app.loadLocalStorage = () => structuredClone(saved);
  app.saveLocalStorage = (_, value) => { saved = structuredClone(value); };
  app.vault.create = async (path, text) => {
    const file = create(path, text);
    files.get(path.slice(0, path.lastIndexOf("/"))).children.push(file);
    return file;
  };
  const storage = new LocalProgress(app);
  const job = new OrganizeJob(source, options, storage);
  return { ...appEnv, path, source, storage, job };
}
const run = (e, fn = article) => e.job.run(e.app, "", () => {}, async (_, __, m) => JSON.stringify(fn(m)));

test("article default, local size, provider-controlled context and URL-in-model errors", () => {
  const { source, job } = env();
  assert.equal(job.plan.contextK, 64);
  assert.equal(env(sourceText, { ...INITIAL, model: "test" }).job.plan.contextK, 8);
  assert.equal(preferences({ ...study, contextK: 256 }).contextK, 256);
  for (const contextK of [1, 999, "64", null, -1]) assert.equal(preferences({ ...study, contextK }).contextK, 0);
  assert.throws(() => cleanConnection({ ...both, model: both.endpoint }), /网址/);
  assert.throws(() => cleanConnection({ ...both, endpoint: both.endpoint + "/responses" }), /Chat Completions/);
  assert.equal(cleanConnection({ ...both, model: "qwen3:4b" }).model, "qwen3:4b");
  const step = job.plan.steps[0];
  assert.equal(step.kind, "both");
  const { system, user } = messagesFor(step, step.input, both, job.plan);
  assert.match(system, /不看原文也能读懂/);
  assert.doesNotMatch(system, /按原句恢复|只返回分类/);
  assert.match(system, /忠实校订/);
  const format = JSON.parse(system.split("格式 ").at(-1));
  assert.ok(format.themes[0].points[0].text && format.edits);
  assert.deepEqual(JSON.parse(user).fragments, source.fragments.map(({ id, text }) => ({ id, text })));
});

test("16664 characters and 2264 captions: one article call at 64K, three at 32K, proof is optional", () => {
  const { source, job } = env(rawLong);
  const rows = source.fragments;
  assert.equal(rows.length, 2264);
  assert.equal(rows.reduce((n, r) => n + r.text.length, 0), 16664);
  assert.equal(blocksFor(rows).length, 63);
  assert.deepEqual(job.plan.steps.map((s) => s.kind), ["study", "proof", "proof", "proof", "proof", "proof"]);
  assert.match(breakdown(job.plan.steps), /全文成稿 1 次.*校订 5 次/);
  for (const contextK of [4, 8, 16, 32, 64, 128, 256]) {
    const plan = planFor(source, { ...study, contextK });
    if (contextK === 32) assert.deepEqual(plan.steps.map((s) => s.kind), ["chapter", "chapter", "merge"]);
    if (contextK >= 64) assert.equal(plan.steps.length, 1);
    const input = plan.steps.flatMap((s) => s.input);
    assert.ok(input.length < 340);
    assert.deepEqual(input.flatMap((u) => u.ids), rows.map((r) => r.id));
    assert.equal(input.map((u) => u.text).join(""), longCues.join(""));
    assert.ok(plan.steps.every((s) => weight(payload(s.input)) <= plan.budget));
    assert.equal(plan.steps.filter((s) => s.final).length, 1);
    assert.equal(plan.steps.at(-1).final, true);
  }
  assert.deepEqual(job.plan.steps.slice(1).flatMap((s) => s.rows), rows);
  const onlyProof = planFor(source, { ...both, study: false });
  assert.deepEqual(onlyProof.steps.map((s) => s.kind), Array(5).fill("proof"));
});

test("paragraph reconstruction respects skipped material, time gaps, titles, selection and emoji", () => {
  const raw = "隐私开头\n" + Array(14).fill("字幕🃏").join("\n") + "\n\n# 下一章\n新段\n%%隐藏%%\n后文\n末尾私人";
  const source = prepareSource("a.md", raw, { from: raw.indexOf("字幕"), to: raw.indexOf("末尾") });
  const units = passages(source.fragments);
  assert.deepEqual(units.slice(-3).map((u) => u.text), ["下一章", "新段", "后文"]);
  assert.doesNotMatch(payload(units), /隐私|末尾|隐藏/);
  const cues = source.fragments.map((r, i) => ({ ...r, time: i < 2 ? "00:02" : "00:12" }));
  assert.deepEqual(passages(cues)[0].ids, [1, 2]);
  assert.equal(units.map((u) => u.text).join("").match(/🃏/gu).length, 14);
});

test("generated article is readable prose and never a list of original transcript fragments", async () => {
  const e = env();
  await run(e);
  assert.ok(e.job.studyReady && e.job.complete);
  const draft = await previewDraft(e.app, e.job, "study");
  assert.match(draft.body, /## 小刀的选择时机\n\n手里有回响牌时才建议选小刀，利用小刀触发抽牌。遇到封印就不要选。/);
  assert.match(draft.body, /第 1–3 行/);
  assert.doesNotMatch(draft.body, /观点取自原句|^- \*\*结论|因为它能|检察手牌|必须选/m);
  assert.match(draft.body, /检查手牌/);
  assert.equal(e.job.pending, 1);
  assert.match((await previewDraft(e.app, e.job, "proof")).body, /检察手牌/);
  e.job.decide(4, "回合结束记得检查手牌。");
  const proof = await previewDraft(e.app, e.job, "proof");
  assert.match(proof.body, /正文|文案/);
  assert.match(proof.body, /回合结束记得检查手牌/);
  const reopened = await OrganizeJob.restore(e.app, e.storage);
  assert.equal((await previewDraft(e.app, reopened, "study")).body, draft.body);
  assert.equal(e.contents.get(e.path), sourceText);
});

test("bad citations, out-of-batch ids, old extract-only replies, links and tools cannot become a new article", async () => {
  for (const point of [
    { kind: "结论", ids: [1] }, p("错误", []), p("错误", [1,1]), p("错误", [0]), p("错误", ["1"]),
    p("错误", [1,99]), p("错误", [1], "警报"), p("用小刀 [[内部]]", [1]), p("小刀 <script>bad</script>", [1]),
    p("小刀 ![](https://example.invalid)", [1]), p("小刀\n# 新标题", [1]), p("回响牌\u202e", [1]),
  ]) {
    const e = env(sourceText, study);
    await assert.rejects(run(e, () => ({ themes: [theme("小刀", point)] })), /正文|编号/);
    assert.equal(e.job.reports.length, 0);
    assert.equal(e.job.calls, 1);
    assert.ok(e.job.outstanding);
    assert.equal(e.contents.size, 1);
  }
  const e = env();
  await assert.rejects(run(e, () => ({ ...article(), tool_calls: [{}] })));
  await assert.rejects(previewDraft(e.app, e.job, "study"));
});

test("semantic warnings keep suggestions visible but never print unconfirmed claims", async () => {
  for (const [candidate, evidence] of [
    ["必须选小刀", "手中有回响牌时才建议选小刀"], ["建议选小刀", "手里有回响牌时才建议选小刀"],
    ["回响牌会触发 10 次", "回响牌会触发 1 次"], ["抽三张牌", "抽两张牌"],
    ["遇到封印就选小刀", "遇到封印就不要选小刀"], ["回响牌能抽牌", "回响牌能否抽牌还不确定"],
    ["今天天气晴朗", "回响牌能抽牌"],
  ]) assert.ok(proseRisk(candidate, evidence), candidate);
  const e = env(sourceText, study);
  await run(e, () => ({ themes: [theme("必须选小刀", p("必须选小刀。", [1]), p("回合结束记得检查手牌。", [4]))] }));
  const { body } = await previewDraft(e.app, e.job, "study");
  assert.doesNotMatch(body, /必须/);
  assert.match(body, /待核实/);
  assert.match(body, /有回响牌时才建议选/);
  assert.ok(e.job.gaps.some((f) => f.id === 3));
  const allBad = env(sourceText, study);
  await run(allBad, () => ({ themes: [theme("小刀", p("必须选小刀", [1]))] }));
  await assert.rejects(previewDraft(allBad.app, allBad.job, "study"), /正文/);
  const section = allBad.job.themes[0];
  const point = section.points[0];
  assert.equal(point.text, "必须选小刀");
  assert.ok(point.issue);
  const key = pointKey(section.title, point);
  allBad.job.reviewParagraph(key, null);
  const recovered = await OrganizeJob.restore(allBad.app, allBad.storage);
  assert.match((await previewDraft(allBad.app, recovered, "study")).body, /必须选小刀/);
  recovered.reviewParagraph(key, "我只在有回响牌时选小刀。");
  assert.throws(() => recovered.reviewParagraph(key, null), /手改/);
  const hand = await OrganizeJob.restore(allBad.app, allBad.storage);
  const final = await previewDraft(allBad.app, hand, "study");
  assert.match(final.body, /我只在有回响牌时选小刀。/);
  assert.doesNotMatch(final.body, /必须|待核实/);
  assert.equal(hand.calls, 1);
  hand.reviewParagraph(key);
  await assert.rejects(saveDraft(allBad.app, hand, final));
});

test("large corrections from the comparison and the entire proof remain editable and take priority across reloads", async () => {
  const wrong = "今天来聊期待已久的纸张工意";
  const proposal = "今天来谈期待已久的纸张工艺。";
  const fixed = "这次我们从造纸的选材讲起。";
  const e = env(wrong + "\n另一行", { ...both, study: false });
  await run(e, () => ({ edits: [{ id: 1, before: wrong, after: proposal }] }));
  assert.match(e.job.comparisons[0].proposals[0].risk, /改动/);
  assert.equal(e.job.pending, 1);
  e.job.decide(1, proposal, "choice");
  const review = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(review.decisions.get(1), proposal);
  assert.equal(review.decisionOrigins.get(1), "choice");
  review.decide(1, fixed);
  review.decide(2, "纸浆需要额外搅拌 1 次。");
  const job = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(job.pending, 0);
  assert.throws(() => job.decide(1, proposal, "choice"), /撤回/);
  for (const unsafe of ["", " ", "一\n二", "一\u2028二", "一\u202e二", "字".repeat(621)]) {
    assert.throws(() => job.decide(1, unsafe), /单行/);
  }
  assert.equal(job.decisions.get(1), fixed);
  const proof = await previewDraft(e.app, job, "proof");
  assert.ok(proof.body.includes(fixed) && proof.body.includes("额外搅拌 1 次"));
  assert.ok(!proof.body.includes(proposal));
  assert.ok(proof.body.includes("手改"));
  job.decide(1);
  assert.equal(job.pending, 1);
  job.decide(1, proposal, "choice");
  assert.equal(job.calls, 1);
  assert.equal(e.contents.get(e.path), wrong + "\n另一行");
});

test("caption, voice and model may all be wrong, manual proof changes flag the related unsaved paragraph only", async () => {
  const result = { video_id: "1212", title: "演示", content_type: "video", transcript_source: "video_ocr",
    text: "雾蓝色纸有三曾\n接着涂上底色",
    segments: [{ text: "雾蓝色纸有三曾", start: 3.2 }, { text: "接着涂上底色", start: 9 }],
    review: { status: "compared", compared: 2, captions: 2, differences: [
      { start: 3.2, caption: "雾蓝色纸有三曾", spoken: "雾蓝色纸有四层" }] } };
  const e = env(noteBody(result, "", [], ""));
  assert.equal(e.source.evidence, "captions");
  assert.equal(prepareSource("a.md", noteBody({ ...result, transcript_source: "asr", review: undefined }, "", [], "")).evidence, "speech");
  await run(e, (m) => {
    assert.doesNotMatch(m.user, /雾蓝色纸有四层|语音/);
    return { themes: [theme("操作顺序", p("雾蓝色纸有四层", [1]), p("接着涂上底色", [2]))], edits: [] };
  });
  const t = e.job.themes[0];
  const key = pointKey(t.title, t.points[0]);
  assert.match(t.points[0].issue, /字幕与语音/);
  e.job.reviewParagraph(key, null);
  e.job.decide(1, "雾蓝色纸叠3层");
  const job = await OrganizeJob.restore(e.app, e.storage);
  const before = await previewDraft(e.app, job, "study");
  assert.match(before.body, /手动校订.*雾蓝色纸叠3层/);
  assert.doesNotMatch(before.body, /雾蓝色纸有四层|雾蓝色纸有三曾/);
  assert.match(before.body, /接着涂上底色/);
  job.reviewParagraph(key, "先裁出外形，再叠上三层雾蓝色纸。");
  const studyDoc = await previewDraft(e.app, job, "study");
  const saved = await saveDraft(e.app, job, studyDoc);
  assert.throws(() => job.reviewParagraph(key, "试图覆盖"));
  job.decide(1, "新一轮校订。");
  assert.equal(e.contents.get(saved.path), studyDoc.body);
  assert.match(studyDoc.body, /先裁出外形/);
  assert.match(studyDoc.body, /00:03.2/);
});

test("saving a partially corrected article freezes its held paragraphs even after undo and restart", async () => {
  const e = env("先打蜃景。\n最后检查手牌。");
  await run(e, () => ({ themes: [theme("操作顺序", p("先打蜃景。", [1]), p("最后检查手牌。", [2]))], edits: [] }));
  const t = e.job.themes[0];
  const [first, second] = t.points;
  const key = pointKey(t.title, first);
  assert.equal(e.job.articleText(key, first).warning, "");
  e.job.decide(1, "先上毒，再打蜃景。");
  assert.match(e.job.articleText(key, first).warning, /手动校订/);
  const preview = await previewDraft(e.app, e.job, "study");
  const file = await saveDraft(e.app, e.job, preview);
  assert.doesNotMatch(preview.body, /先打蜃景/);
  assert.match(preview.body, /先上毒，再打蜃景/);
  assert.match(e.job.articleText(key, first).warning, /手动校订/);
  e.job.decide(1);
  e.job.decide(2, "先检查手牌。");
  const job = await OrganizeJob.restore(e.app, e.storage);
  assert.match(job.articleText(key, first).warning, /手动校订/);
  assert.equal(job.articleText(pointKey(t.title, second), second).warning, "");
  assert.equal(e.contents.get(file.path), preview.body);
  assert.equal(job.calls, 1);
  e.storage.write({ ...e.storage.read(), heldAtSave: ["missing"] });
  await assert.rejects(OrganizeJob.restore(e.app, e.storage));
});

test("repeating the same manual decision or undoing a non-manual choice preserves article confirmation", async () => {
  const e = env("原句\n另一行");
  await run(e, () => ({ themes: [theme("操作顺序", p("必须选小刀。", [1, 2]))], edits: [] }));
  const t = e.job.themes[0];
  const key = pointKey(t.title, t.points[0]);
  e.job.decide(1, "核对原文");
  e.job.reviewParagraph(key, null);
  e.job.decide(1, "核对原文");
  e.job.decide(2, "另一行", "choice");
  e.job.decide(2);
  assert.equal(e.job.paragraphs.get(key), null);
  e.job.decide(1, "再次修改");
  assert.equal(e.job.paragraphs.has(key), false);
});

test("numeric aliases are quiet, distinct quantities and polarity still prompt for review", () => {
  for (const [a,b] of [["1 张", "一张"], ["2费", "两费"], ["十二层","12层"], ["十点","10点"]]) {
    assert.equal(proseRisk("带毒刺击" + a, "带毒刺击" + b), "");
  }
  assert.match(proseRisk("施加12层中毒","施加二层中毒"), /数值/);
  assert.ok(proseRisk("触媒必选", "触媒可选"));
  assert.match(proseRisk("触媒会触发", "触媒不会触发"), /否定/);
});

test("old article decisions and hidden warning extracts survive an upgrade", async () => {
  const e = env();
  await run(e, () => ({ ...article(), themes: [theme("小刀", p("必须选小刀。", [1]), p("回合结束记得检查手牌。", [4]))] }));
  const progress = e.storage.read();
  progress.version = 2;
  progress.decisions = [[4, "回合结束记得检查手牌。"]];
  progress.hidden = [JSON.stringify(["待核实", "待核实", [1]])];
  delete progress.paragraphs;
  e.storage.write(progress);
  const job = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(job.hidden.size, 1);
  assert.equal(job.decisionOrigins.get(4), "manual");
  assert.doesNotMatch((await previewDraft(e.app, job, "study")).body, /必须选小刀|待核实/);
  job.checkpoint();
  const upgraded = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(upgraded.hidden.size, 1);
  assert.equal(upgraded.calls, 1);
  for (const paragraphs of [[["fake", "text"]], [[...job.hidden][0], "bad"], "bad"]) {
    e.storage.write({ ...progress, paragraphs });
    await assert.rejects(OrganizeJob.restore(e.app, e.storage));
  }
});

test("composed passages retain author order, hidden paragraphs and uncertainty across restart", async () => {
  const e = env(sourceText, study);
  await run(e, () => ({ themes: [theme("小刀", p("小刀在手里有回响牌时才建议选。", [1], "适用条件"),
    p("小刀可以触发抽牌。", [2], "理由"), p("遇到封印就不要选小刀。", [3], "例外"))] }));
  const t = e.job.themes[0];
  assert.deepEqual(e.job.ordered(t, false).map((x) => x.kind), ["适用条件","理由","例外"]);
  e.job.hide(pointKey(t.title, t.points[1]), true);
  e.job.classify(pointKey(t.title, t.points[2]), "待核实");
  const reopened = await OrganizeJob.restore(e.app, e.storage);
  const body = (await previewDraft(e.app, reopened, "study")).body;
  assert.match(body, /待核实.*封印/);
  assert.doesNotMatch(body, /触发抽牌/);
  assert.equal(reopened.calls, 1);
});

test("multi-level composition uses local indices at every step and resolves disjoint citations to raw cues", async () => {
  for (const contextK of [8, 32]) {
    const e = env(rawLong, { ...study, contextK, terms: "不要附带的词库" });
    let steps = 0;
    await run(e, (m) => {
      const step = e.job.plan.steps[steps++];
      const { fragments } = JSON.parse(m.user);
      assert.ok(weight(m.user) <= e.job.plan.budget);
      assert.doesNotMatch(m.user, /私有路径|标题|词库|仅自己看|00:|资料\/|start|spoken|\.md/);
      assert.ok(fragments.every((item) => Object.keys(item).join(",") === "id,text"));
      const first = fragments[0], last = fragments.at(-1);
      if (step.kind === "merge") {
        assert.match(m.system, /合稿|统筹|不同章节/);
        assert.deepEqual(fragments.map((u) => u.id), fragments.map((_, i) => i + 1));
        assert.ok(fragments.every((u) => u.text.includes("章节")));
      }
      return { themes: [theme("章节选择", p(first.text.includes("回响牌") ? "持有回响牌再选刀。" : "遇到封印时不要出刀。", [first.id]),
        p(last.text.includes("封印") ? "遇到封印时不要出刀。" : "持有回响牌再选刀。", [last.id]))] };
    });
    assert.equal(steps, e.job.plan.steps.length);
    const reopened = await OrganizeJob.restore(e.app, e.storage);
    assert.equal(reopened.complete, true);
    const ids = reopened.themes.flatMap((t) => t.points.flatMap((x) => x.ids));
    assert.ok(ids.includes(1) && ids.includes(2264));
    const draft = await previewDraft(e.app, reopened, "study");
    assert.match(draft.body, /持有回响牌再选刀/);
    assert.match(draft.body, /封印时不要出刀/);
    assert.match(draft.body, /59:35\.54/);
    assert.equal(reopened.calls, steps);
  }
});

test("three real loopback POSTs, no provider calls, merge cites chapter points and keeps sources private", async (t) => {
  globalThis.window = { setTimeout, clearTimeout };
  const bodies = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    bodies.push({ path: req.url, method: req.method, data });
    const { fragments } = JSON.parse(data.messages[1].content);
    const first = fragments[0], last = fragments.at(-1);
    const output = bodies.length === 3 ? p("持有回响牌再选刀，遇到封印时不要出刀。", [1, 2]) :
      bodies.length === 1 ? p("持有回响牌再选刀。", [first.id]) : p("遇到封印时不要出刀。", [last.id]);
    const content = JSON.stringify({ themes: [theme("用刀时机", output)] });
    res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content } }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const e = env(rawLong, { ...study, contextK: 32, endpoint: "http://127.0.0.1:" + server.address().port + "/v1" });
  assert.equal(bodies.length, 0);
  await e.job.run(e.app, "local-fixture-only", () => {});
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every((b) => b.path === "/v1/chat/completions" && b.method === "POST" &&
    !b.data.stream && !b.data.tools && !b.data.tool_choice));
  assert.doesNotMatch(JSON.stringify([bodies,e.storage.read()]), /local-fixture-only/);
  assert.doesNotMatch(JSON.stringify(bodies), /仅自己看|不发的标题|私有路径|\.md|59:35/);
  const joined = JSON.parse(bodies[2].data.messages[1].content).fragments;
  assert.equal(joined.length, 2);
  assert.match(joined[0].text, /用刀时机.*回响/);
  const point = e.job.themes[0].points[0];
  assert.ok(point.ids.includes(1) && point.ids.includes(2264));
  assert.equal(spans(e.source.fragments, point.ids).length, 2);
  const draft = await previewDraft(e.app, e.job, "study");
  assert.equal(draft.body.match(/obsidian:\/\/source-scout-locate/g).length, 2);
  assert.match(draft.body, /持有回响牌再选刀，遇到封印时不要出刀/);
});

test("pause during proof, save the completed article, restart and send only proof with explicit resumption", async () => {
  const e = env(rawLong, both);
  const seen = [];
  assert.equal(e.job.remaining, 6);
  await e.job.run(e.app, "", () => {}, async (_, __, m) => {
    seen.push(JSON.parse(m.user).fragments[0].id);
    if (seen.length === 2) {
      e.job.pause();
      return '{"edits":[]}';
    }
    return JSON.stringify({ themes: [theme("回响牌的用法", p("持有回响牌再选刀。", [1]))] });
  });
  assert.equal(e.job.reports.length, 1);
  assert.equal(e.job.studyReady, true);
  assert.equal(e.job.complete, false);
  assert.equal(e.job.outstanding, true);
  await assert.rejects(previewDraft(e.app, e.job, "proof"));
  const studyDraft = await previewDraft(e.app, e.job, "study");
  const saved = await saveDraft(e.app, e.job, studyDraft);
  assert.equal(e.job.finished, false);
  const next = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(next.studyReady, true);
  assert.equal(next.saved.study, saved.path);
  assert.equal(next.remaining, 5);
  assert.deepEqual(seen, [1,1]);
  assert.equal(next.remainingRows.length, 2264);
  assert.throws(() => next.hide("bad", true));
  await next.run(e.app, "", () => {}, async (_, __, m) => {
    assert.doesNotMatch(m.system, /起草|笔记正文|themes/);
    seen.push(JSON.parse(m.user).fragments[0].id);
    return '{"edits":[]}';
  });
  assert.equal(seen.length, 7);
  assert.equal(next.outstanding, false);
  assert.equal(next.saved.study, saved.path);
  const proof = await saveDraft(e.app, next, await previewDraft(e.app, next, "proof"));
  assert.equal(e.contents.get(proof.path).match(/持有回响牌再选刀|封印时不要出刀/g).length, 2264);
  assert.equal(e.contents.get(saved.path), studyDraft.body);
  assert.equal(e.contents.get(e.path), rawLong);
  assert.equal(next.finished, true);
});

test("pause before final merge and verify saved context and citation integrity on restore", async () => {
  const e = env(rawLong, { ...study, contextK: 32 });
  let i = 0;
  await run(e, (m) => {
    const input = JSON.parse(m.user).fragments;
    if (++i === 3) e.job.pause();
    return { themes: [theme("小刀", p("持有回响牌再选刀。", [input[0].id]))] };
  });
  assert.equal(e.job.reports.length, 2);
  assert.equal(e.job.remainingRows.length, 0);
  assert.equal(e.job.studyReady, false);
  assert.equal(e.job.outstanding, true);
  const ck = e.storage.read();
  const next = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(next.remaining, 1);
  assert.equal(i, 3);
  assert.ok(next.timing().estimate > 0);
  const tampered = structuredClone(ck);
  tampered.reports[0].themes[0].points[0].ids[0] = 999999;
  for (const item of [tampered,{ ...ck, version: 4 }, { ...ck, options: { ...ck.options, contextK: 128 } }]) {
    e.storage.write(item);
    await assert.rejects(OrganizeJob.restore(e.app, e.storage));
  }
  e.storage.write(ck);
  await assert.rejects(next.run(e.app, "", () => {}, async (_, __, m) => {
    assert.equal(JSON.parse(m.user).fragments.length, 2);
    return JSON.stringify({ themes: [theme("小刀", p("回响牌", [3]))] });
  }), /编号/);
  assert.equal(next.reports.length, 2);
  assert.equal(next.calls, 4);
});

test("saved range selects multiple exact original rows and refuses forged range ends", async () => {
  class MarkdownView {}
  const open = sourceModules({ MarkdownView })("./organize-writer").openCitation;
  const e = env();
  const rows = e.source.fragments;
  const [{ first, last }] = spans(rows, [1, 2, 3]);
  assert.equal(spanLabel(first, last), "第 1–3 行");
  const params = Object.fromEntries(new URL(sourceHref(e.app.vault.getName(), e.source, first, last)).searchParams);
  const view = new MarkdownView(), selected = [];
  view.file = { path: e.path };
  view.editor = { getValue: () => sourceText, setSelection: (...range) => selected.push(range), scrollIntoView: () => {} };
  e.app.workspace.getLeaf = () => ({ openFile: async () => {}, view });
  await open(e.app, params);
  assert.deepEqual(selected[0], [{ line: 0, ch: 0 }, { line: 2, ch: rows[2].end }]);
  for (const through of ["-1","4","1.5","NaN"]) await assert.rejects(open(e.app, { ...params, through }));
  assert.equal(selected.length, 1);
});

test("v1 digest built from pre-upgrade data resumes without recomputing verified work", async () => {
  const e = env(longCues.slice(0, 80).join("\n"), study);
  const { contextK: _size, ...old } = study;
  const blocks = blocksFor(e.source.fragments);
  const digest = fingerprint(JSON.stringify([e.source.digest, e.source.path, undefined, old,
    blocks.map((b) => [b[0].id, b.length]), "single-v1"]));
  const oldPoint = (id) => ({ themes: [theme("回响牌", { kind: "结论", ids: [id] })], edits: [] });
  e.storage.write({ path: e.path, digest, options: old, reports: [oldPoint(1)], calls: 2, outstanding: true,
    hidden: [], labels: [], decisions: [], saved: {} });
  const legacy = await OrganizeJob.restore(e.app, e.storage);
  assert.ok(legacy.legacy && legacy.outstanding);
  assert.equal(legacy.remaining, 2);
  const ids = [];
  await legacy.run(e.app, "", () => {}, async (_, __, m) => {
    const id = JSON.parse(m.user).fragments[0].id;
    ids.push(id);
    return JSON.stringify(oldPoint(id));
  });
  assert.deepEqual(ids, [37, 73]);
  const restored = await OrganizeJob.restore(e.app, e.storage);
  assert.ok(restored.complete && restored.legacy);
  assert.match((await previewDraft(e.app, restored, "study")).body, /观点取自原句/);
});

test("ETA uses verified response times and excludes paused time", async () => {
  const e = env(rawLong, { ...both, study: false });
  assert.deepEqual(e.job.timing(), { elapsed: 0 });
  const original = Date.now;
  let now = 500;
  try {
    Date.now = () => now;
    await e.job.run(e.app, "", () => {}, async () => {
      if (e.job.calls === 1) now += 3000;
      else {
        now += 500;
        assert.deepEqual(e.job.timing(), { elapsed: 3500, estimate: 11500 });
        e.job.pause();
      }
      return '{"edits":[]}';
    });
    now += 3600000;
    const next = await OrganizeJob.restore(e.app, e.storage);
    assert.deepEqual(next.timing(), { elapsed: 3000, estimate: 12000 });
  } finally { Date.now = original; }
});

test("failed local writes cannot revoke a hand edit, replace a paragraph, or lose an approval", async () => {
  const e = env();
  await run(e);
  const { job, app, storage } = e;
  const [first, last] = job.themes;
  const key = pointKey(first.title, first.points[0]);
  const other = pointKey(last.title, last.points[0]);
  job.decide(1, "手写的第一句。");
  job.reviewParagraph(key, null);
  job.reviewParagraph(other, "手写的结尾。");
  const saved = storage.read();
  const write = app.saveLocalStorage;
  app.saveLocalStorage = () => { throw new Error("read-only"); };
  for (const update of [
    () => job.decide(1), () => job.decide(1, "再改一次。"), () => job.decide(2, "新的修改。"),
    () => job.reviewParagraph(key, "手动重写这一段。"), () => job.reviewParagraph(other),
    () => job.reviewParagraph(other, "下一个结尾。"), () => job.hide(other, true), () => job.classify(other, "例外")
  ]) assert.throws(update, /暂存/);
  assert.equal(job.decisions.get(1), "手写的第一句。");
  assert.equal(job.decisions.has(2), false);
  assert.throws(() => job.decide(1, "新建议", "choice"), /撤回/);
  assert.equal(job.paragraphs.get(key), null);
  assert.equal(job.paragraphs.get(other), "手写的结尾。");
  assert.throws(() => job.reviewParagraph(other, null), /手改/);
  assert.equal(job.labels.size + job.hidden.size, 0);
  assert.match((await previewDraft(app, job, "study")).body, /手写的结尾/);
  assert.deepEqual(storage.read(), saved);
  app.saveLocalStorage = write;
  job.decide(1, "重试后手写。");
  const restored = await OrganizeJob.restore(app, storage);
  assert.equal(restored.decisions.get(1), "重试后手写。");
  assert.equal(restored.paragraphs.has(key), false);
  assert.equal(restored.paragraphs.get(other), "手写的结尾。");
  assert.equal(restored.calls, 1);
});

test("a different paraphrase is a review prompt, never a veto on an explicit choice or a manual edit", async () => {
  const e = env("天色渐暗，路灯亮起。", study);
  const wording = "夜幕降临，华灯初上。";
  await run(e, () => ({ themes: [theme("观察", p(wording, [1]))] }));
  const t = e.job.themes[0], point = t.points[0], key = pointKey(t.title, point);
  assert.match(point.issue, /对照出处/);
  e.job.reviewParagraph(key, null);
  assert.ok((await previewDraft(e.app,e.job,"study")).body.includes(wording));
  e.job.reviewParagraph(key, "入夜时分，街上灯火通明。");
  const job = await OrganizeJob.restore(e.app, e.storage);
  assert.equal(job.articleText(key, point).warning, "");
  assert.match((await previewDraft(e.app,job,"study")).body, /入夜时分/);
  assert.throws(() => job.reviewParagraph(key, null), /撤回手改/);
  assert.equal(job.calls, 1);
});

test("shared filler words do not hide a major rewrite, short excerpts remain quiet", () => {
  const evidence = "今天讲窗边的人像构图，侧光能保留面部细节。";
  assert.match(proseRisk("今天聊海边涨潮之后如何寻找贝壳。", evidence), /对照出处/);
  assert.equal(proseRisk("侧光能保留面部细节。", evidence), "");
});

test("a hand-corrected decimal prompts a check of the affected unsaved paragraph", async () => {
  const e = env("曝光时间是15秒。");
  await run(e, () => ({ themes: [theme("曝光时间", p("曝光时间是15秒。", [1]))], edits: [] }));
  const t = e.job.themes[0], point = t.points[0], key = pointKey(t.title, point);
  e.job.decide(1, "曝光时间是1.5秒。");
  assert.match(e.job.articleText(key, point).warning, /手动校订/);
  e.job.reviewParagraph(key, "长曝光设为1.5秒。");
  assert.match((await previewDraft(e.app, e.job, "study")).body, /1\.5秒/);
  e.job.decide(1, "曝光时间设成1.5秒。");
  assert.equal(e.job.articleText(key, point).text, "长曝光设为1.5秒。");
});
