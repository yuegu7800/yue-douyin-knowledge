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
const { readQueue, noteFilename } = load("./utils");
const { jobDisplay, followJob } = load("./background");
const settings = { ...DEFAULT_SETTINGS, whisperHints: "布光", requestTimeoutSeconds: 10 };
const address = settings.serverUrl;
const id = "d".repeat(32);
const input = "https://www.douyin.com/video/7612345678901234567";
const row = () => ({ input, knownId: input.split("/").at(-1), mode: "auto", thought: "画面练习" });
const saved = () => ({ ...row(), job: { id, server: address } });
const result = { success: true, text: "开场\n结尾", title: "一小时", video_id: row().knownId, source_url: input,
  author: "示例", content_type: "video", transcript_source: "asr",
  segments: [{ start: 1, text: "开场" }, { start: 3598, text: "结尾" }] };
const done = { state: "completed", job_id: id, result };
const running = { state: "running", stage: "transcribe", elapsed_seconds: 3200,
  progress: { current: 2150, total: 3600, unit: "seconds" } };
const timeout = () => new YueError("请求超时", { code: "REQUEST_TIMEOUT", retryable: true });
function scenario(rows = [row()]) {
  const env = vault(), events = [], snapshots = [];
  const library = new Library(env.app);
  const client = {
    address, isLocal: true,
    startJob: async (key) => { events.push(["submit", key]); return done; },
    jobStatus: async (key) => { events.push(["poll", key]); return done; },
    extract: async () => { events.push(["legacy"]); return result; },
  };
  const hooks = {
    save: async () => { snapshots.push(structuredClone(rows)); events.push(["save"]); },
    check: async () => ({ success: true, extraction_jobs: true }),
    changed() {}, report() {}, wait: async () => {},
  };
  const queue = new ImportQueue(env.app, library, rows, hooks);
  const run = () => queue.run(rows, settings, client);
  const abort = new AbortController();
  const tracking = { save: hooks.save, signal: abort.signal, wait: async () => {}, show: (detail) => events.push(["show", detail]) };
  return { ...env, rows, queue, client, hooks, events, snapshots, run, abort, tracking };
}

test("current stage, elapsed time and position are distinct even beyond the old 600s deadline", () => {
  assert.deepEqual(jobDisplay(running), {
    label: "语音转写", elapsed: "53:20", position: "35:50 / 1:00:00", percent: 59,
  });
  assert.deepEqual(jobDisplay({ stage:"download", progress:{ current: 2097152, unit:"bytes" } }),
    { label:"下载素材", position:"2.0 MB" });
  assert.equal(jobDisplay({ ...running, progress:{ current:1, total:0, unit:"seconds" } }).percent, undefined);
  assert.equal(jobDisplay({ ...running, progress:{ current:50, total:40, unit:"pages" } }).percent, 100);
  assert.equal(jobDisplay({ ...running, progress:{} }).position, undefined);
});

test("save before submit, then a lost acknowledgement only causes status checks", async () => {
  const { tracking, rows, snapshots, client, events } = scenario();
  let attempts = 0, polls = 0;
  client.startJob = async (key, url, model, mode, hints) => {
    attempts++;
    assert.equal(snapshots[0][0].job.id, key);
    assert.deepEqual([url, model, mode, hints], [input, "small", "auto", "布光"]);
    throw timeout();
  };
  client.jobStatus = async key => {
    assert.equal(key, snapshots[0][0].job.id);
    if (++polls === 1) throw timeout();
    return polls === 2 ? running : done;
  };
  assert.equal(await followJob(rows[0], settings, client, tracking), result);
  assert.equal(attempts, 1);
  assert.equal(polls, 3);
  assert.ok(events.some(([, info]) => info?.label === "确认是否已受理"));
  assert.ok(events.some(([, info]) => info?.percent === 59));
});

test("when the first checkpoint cannot be saved no worker ever starts", async () => {
  const t = scenario();
  t.tracking.save = async () => { throw new Error("磁盘已满"); };
  await assert.rejects(followJob(t.rows[0], settings, t.client, t.tracking), /磁盘已满/);
  assert.equal(t.rows[0].job, undefined);
  assert.equal(t.events.length, 0);
});

test("temporary outages keep the job and further retries use only that ID", async () => {
  const t = scenario([saved()]);
  let tries = 0;
  t.client.jobStatus = async () => { tries++; throw timeout(); };
  await assert.rejects(followJob(t.rows[0], settings, t.client, t.tracking), { code:"JOB_OFFLINE" });
  assert.equal(tries, 6);
  assert.equal(t.rows[0].job.id, id);
  const reopened = scenario(readQueue(t.rows));
  await reopened.run();
  assert.deepEqual(reopened.events, [["poll",id],["save"]]);
  assert.equal(reopened.contents.size,1);
  assert.match([...reopened.contents.values()][0], /59:58/);
});

test("never send a persisted ID to a replacement server", async () => {
  const t = scenario([saved()]);
  t.client.address = "http://127.0.0.1:9091";
  await t.run();
  assert.equal(t.rows[0].job.id,id);
  assert.match(t.rows[0].error,/提交任务/);
  assert.deepEqual(t.events,[["save"]]);
});

test("unloading the plugin while waiting stops polling and preserves the original task", async () => {
  const t = scenario();
  t.client.startJob = async () => running;
  t.tracking.wait = async () => t.abort.abort();
  assert.equal(await followJob(t.rows[0], settings, t.client, t.tracking), undefined);
  const persisted = readQueue(t.snapshots.at(-1));
  assert.match(persisted[0].job.id,/^[a-f0-9]{32}$/);
  assert.equal(persisted[0].thought, row().thought);
  assert.equal(t.events.some(([op]) => op === "poll"),false);
  assert.equal(readQueue([{...row(), job:{id:"../anything",server:address}}])[0].job,undefined);
});

test("a failed vault write can re-use the completed result without retranscribing", async () => {
  const t = scenario();
  t.app.vault.create = async () => { throw new Error("磁盘已满"); };
  await t.run();
  assert.match(t.rows[0].error,/磁盘已满/);
  const key=t.rows[0].job.id;
  const resumed = scenario(readQueue(t.snapshots.at(-1)));
  await resumed.run();
  assert.deepEqual(resumed.events,[["poll",key],["save"]]);
  assert.equal(resumed.rows.length,0);
  assert.equal(resumed.contents.size,1);
  assert.ok([...resumed.contents.values()][0].includes("画面练习"));
});

test("cold-cache resume after a crash does not duplicate a committed note", async () => {
  const t = scenario([saved()]);
  const path=settings.noteFolder+"/"+noteFilename(result.title,result.video_id);
  t.create(path,'---\ndouyin_id: "' + result.video_id + '"\n---\n## 文案\n旧笔记');
  await t.run();
  assert.equal(t.contents.size,1);
  assert.equal(t.queue.receipts[0].type,"duplicate");
  assert.deepEqual(t.events,[["save"]]);
  assert.ok(t.contents.get(path).includes("旧笔记"));
});

test("interruption and expiration require explicit retry and leave later items untouched", async () => {
  for (const code of ["JOB_INTERRUPTED","JOB_NOT_FOUND"]) {
    const t=scenario([saved(), {input:"https://www.douyin.com/video/2",knownId:"2"}]);
    t.client.jobStatus=async()=>{throw new YueError("无法取得结果",{code});};
    await t.run();
    assert.ok(t.rows[0].error.includes(code));
    assert.equal(t.rows[0].job,undefined);
    assert.equal(t.rows[1].error,undefined);
    assert.equal(t.contents.size,0);
  }
});

test("even a full busy response to a status check must keep the receipt and leave later items untouched", async () => {
  const t = scenario([saved(), { input: "https://www.douyin.com/video/2", knownId: "2" }]);
  let polls = 0;
  t.client.jobStatus = async () => {
    polls++;
    throw new YueError("忙", { code: "SERVICE_BUSY", status: 409, stage: "request", retryable: true });
  };
  await t.run();
  assert.equal(polls, 1);
  assert.match(t.rows[0].error, /SERVICE_BUSY/);
  assert.equal(t.rows[0].job.id, id);
  assert.equal(t.rows[1].error, undefined);
  assert.equal(t.contents.size, 0);
  assert.deepEqual(t.events, [["save"]]);
  t.client.jobStatus = async (key) => { assert.equal(key, id); return done; };
  await t.queue.run([t.rows[0]], settings, t.client);
  assert.equal(t.contents.size, 1);
  assert.equal(t.rows[0].knownId, "2");
  assert.equal(t.events.some(([op]) => op === "submit"), false);
});

test("a terminal task error keeps the original code and the next explicit retry starts a new job", async () => {
  const t=scenario([saved()]);
  t.client.jobStatus=async()=>({state:"failed",failure:{error_code:"NO_SPEECH",error:"语音为空",request_id:"test-35"}});
  await t.run();
  assert.match(t.rows[0].error, /NO_SPEECH/);
  assert.match(t.rows[0].error, /test-35/);
  assert.equal(t.rows[0].job,undefined);
  await t.run();
  assert.equal(t.events.filter(([op])=>op==="submit").length,1);
  assert.equal(t.contents.size,1);
});

test("older services keep the original contract without downgrading an existing job", async () => {
  for (const rows of [[row()],[saved()]]) {
    const t=scenario(rows);
    const hadJob=!!rows[0].job;
    t.hooks.check=async()=>({success:true});
    await t.run();
    assert.equal(t.contents.size,hadJob?0:1);
    assert.equal(t.events.some(([op])=>op==="legacy"),!hadJob);
    if(hadJob)assert.equal(t.rows[0].job.id,id);
  }
});

test("client queries use only the job ID, reject mismatched IDs and never use a remote service", async () => {
  const requests=[];
  const {BackendClient}=sourceModules({
    requestUrl:async options=>{
      requests.push(options);
      return {status:200,json:{success:true,job_id:requests.length<3?id:"b".repeat(32),...running}};
    },
  })("./backend");
  const client=new BackendClient({serverUrl:address,timeoutSeconds:600});
  await client.startJob(id,input,"small","auto","布光");
  await client.jobStatus(id);
  assert.equal(requests[0].headers["X-Source-Scout-Job"],"1");
  assert.equal(JSON.parse(requests[0].body).hotwords,"布光");
  assert.equal(requests[1].url,address+"/api/video/jobs/status");
  assert.deepEqual(JSON.parse(requests[1].body),{job_id:id});
  await assert.rejects(client.jobStatus(id),{code:"INVALID_JOB"});
  await assert.rejects(new BackendClient({serverUrl:"https://example.org",timeoutSeconds:60}).jobStatus(id));
  assert.equal(requests.length,3);
});
