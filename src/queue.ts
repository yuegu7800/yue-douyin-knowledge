import type { App, TFile } from "obsidian";
import type { BackendClient } from "./backend";
import { backoffSeconds, delay, followJob, isBusyRejection, type JobDisplay } from "./background";
import { BATCH_SIZE, type Candidate, type HealthResponse, type HeldThought, type QueueItem, type Receipt, type YueSettings } from "./contracts";
import { recoveryText, YueError } from "./errors";
import type { Library } from "./library";
import { createDocument, writeKnowledgeNote } from "./note-writer";
import { clippingBody } from "./markdown";
import { candidateKey, douyinUrl, idFromUrl, isRecord, safeFolder, validId } from "./utils";

interface Hooks {
  save: () => Promise<void>;
  changed: (progressOnly?: boolean) => void;
  check: (client: BackendClient) => Promise<HealthResponse>;
  report: (message: string) => void;
  wait?: typeof delay;
}

export interface Progress {
  total: number;
  index: number;
  item: QueueItem;
  stage: string;
  stopping: boolean;
  background?: JobDisplay;
}

interface Request {
  item: QueueItem;
  settings: YueSettings;
  client: BackendClient;
}

const UNSENT = Symbol("unsent");

export class ImportQueue {
  // Only explicit requests enter this FIFO. The inbox and its saved drafts are separate.
  private readonly planned: Request[] = [];
  private slotWait?: AbortController;
  private paused: QueueItem[] = [];
  readonly receipts: Receipt[] = [];
  readonly held: HeldThought[] = [];
  private readonly releasing = new Set<HeldThought>();
  progress?: Progress;
  private disposed = false;
  private readonly shutdownSignal = new AbortController();

  constructor(
    private readonly app: App,
    private readonly library: Library,
    readonly items: QueueItem[],
    private readonly hooks: Hooks,
    savedThoughts?: unknown
  ) {
    if (Array.isArray(savedThoughts)) for (const item of savedThoughts) {
      if (!isRecord(item)) continue;
      const id = validId(item.id);
      if (id && typeof item.path === "string" && typeof item.text === "string" && item.text.trim()) {
        this.held.push({ id, path: item.path, text: item.text });
      }
    }
  }

  private hold(file: TFile, id: string, thought?: string): void {
    const text = thought?.trim();
    if (text && !this.held.some((item) => item.text === text && item.id === id)) {
      this.held.push({ id, path: file.path, text });
    }
  }

  async release(item: HeldThought, folder?: string): Promise<TFile | undefined> {
    const index = this.held.indexOf(item);
    if (index < 0 || this.progress || this.releasing.has(item)) return;
    this.releasing.add(item);
    try { return await this.releaseHeld(item, index, folder); }
    finally { this.releasing.delete(item); }
  }

  private async releaseHeld(item: HeldThought, index: number, folder?: string): Promise<TFile | undefined> {
    let file: TFile | undefined;
    if (folder) {
      const source = this.library.lookup(item.id);
      const title = "重读 · " + (source?.basename || item.id);
      file = await createDocument(this.app, folder + "/摘录", title, (path) =>
        clippingBody(title, item.text, true, new Date().toISOString()) +
        "\n## 来源\n\n" + (source ? this.app.fileManager.generateMarkdownLink(source, path) :
          "作品编号 " + item.id) + "\n");
    }
    const at = this.held.indexOf(item);
    if (at < 0) return file;
    this.held.splice(at, 1);
    try { await this.hooks.save(); }
    catch (error) {
      this.held.splice(index, 0, item);
      if (file) throw new Error("摘录已创建，待处理列表未能保存。请检查磁盘后移除该想法。");
      throw error;
    }
    this.hooks.changed();
    return file;
  }

  shutdown(): void { this.disposed = true; this.shutdownSignal.abort(); this.stop(); }

  get resumable(): QueueItem[] {
    return this.paused.filter((item) => this.items.includes(item));
  }

  position(item: QueueItem): number {
    return this.planned.findIndex((request) => request.item === item);
  }

  inProgressOrder(): QueueItem[] {
    const first = new Set(this.planned.map(({ item }) => item));
    return [...first, ...this.items.filter((item) => !first.has(item))];
  }

  stop(): void {
    if (!this.progress) return;
    this.progress.stopping = true;
    this.slotWait?.abort();
    this.hooks.changed();
  }

  /** Withdraw only unsubmitted work. Never abort an accepted or uncertain request. */
  cancelWaiting(item: QueueItem): void {
    const at = this.position(item);
    if (!this.progress || at === -1 || this.progress.stopping) return;
    if (at === 0) {
      this.slotWait?.abort();
    } else {
      this.planned.splice(at, 1);
      this.progress.total--;
      this.hooks.changed();
    }
  }

  private async waitForSlot(seconds: number): Promise<boolean> {
    if (this.disposed || this.progress?.stopping) return false;
    const timer = this.slotWait = new AbortController();
    const label = "等待服务空闲";
    this.step(label, { label, retrySeconds: seconds });
    try {
      await (this.hooks.wait ?? delay)(seconds * 1000, timer.signal);
      if (timer.signal.aborted || this.disposed || this.progress?.stopping) return false;
      // Remove the cancel control before the next checkpoint or network request.
      this.step("准备提交");
      return true;
    } finally {
      this.slotWait = undefined;
    }
  }

  async add(candidates: Candidate[]): Promise<{ added: number; existing: number; selected: QueueItem[] }> {
    if (candidates.some((item) => !douyinUrl(item.input))) throw new Error("请检查作品链接。");
    const selected = new Set<QueueItem>();
    const added: QueueItem[] = [];
    const heldBefore = this.held.length;
    let existing = 0;
    for (const candidate of candidates) {
      const input = douyinUrl(candidate.input);
      if (!input) throw new Error("请检查作品链接。");
      const knownId = validId(candidate.knownId) || idFromUrl(input);
      const file = this.library.lookup(knownId);
      if (file && knownId) {
        this.hold(file, knownId, candidate.thought);
        this.record(file, "duplicate", candidate.title);
        existing++;
        continue;
      }
      const key = candidateKey({ input, knownId });
      const pending = [...this.items, ...added].find((row) =>
        row.input === input || candidateKey(row) === key);
      if (pending) {
        selected.add(pending);
        existing++;
        continue;
      }
      const item = { ...candidate, input, knownId };
      added.push(item);
      selected.add(item);
    }
    if (added.length || heldBefore !== this.held.length) {
      this.items.push(...added);
      const changes = this.held.slice(heldBefore);
      try { await this.hooks.save(); }
      catch (error) {
        for (const item of added) this.forget(item);
        for (const item of changes) {
          const pos = this.held.indexOf(item);
          if (pos !== -1) this.held.splice(pos, 1);
        }
        throw error;
      }
    }
    this.hooks.changed();
    return { added: added.length, existing, selected: [...selected] };
  }

  private forget(item: QueueItem): void {
    const index = this.items.indexOf(item);
    if (index !== -1) this.items.splice(index, 1);
  }

  async remove(item: QueueItem): Promise<void> {
    if (this.progress || !this.items.includes(item)) return;
    const index = this.items.indexOf(item);
    this.forget(item);
    try { await this.hooks.save(); }
    catch (error) { this.items.splice(index, 0, item); throw error; }
    this.hooks.changed();
  }

  private record(file: TFile, type: Receipt["type"], title?: string, differences?: number): void {
    const index = this.receipts.findIndex((row) => row.path === file.path);
    if (index >= 0) this.receipts.splice(index, 1);
    this.receipts.unshift({ path: file.path, type, title: title || file.basename, differences });
    this.receipts.splice(20);
  }

  private step(label: string, background?: JobDisplay): void {
    const progressOnly = !!(this.progress?.background && background) &&
      !this.progress.background.retrySeconds && !background?.retrySeconds;
    if (this.progress) {
      this.progress.stage = label;
      this.progress.background = background;
    }
    this.hooks.changed(progressOnly);
  }

  private async handle(item: QueueItem, settings: YueSettings, client: BackendClient,
    health: HealthResponse): Promise<TFile | typeof UNSENT | undefined> {
    if (!item.knownId) {
      this.step("识别作品");
      const info = await client.info(item.input);
      item.knownId = validId(info.video_id);
      item.title = info.title || item.title;
    }
    if (!item.knownId) throw new Error("作品缺少有效编号，未写入笔记。");
    const existing = this.library.lookup(item.knownId) ||
      (item.job ? await this.library.findPendingNote(item.knownId) : undefined);
    if (this.disposed) return;
    if (existing) {
      this.hold(existing, item.knownId, item.thought);
      this.record(existing, "duplicate", item.title);
      return;
    }
    const mode = item.mode || settings.transcriptMode;
    if (mode === "compare" && !health.transcription_modes?.includes("compare")) {
      throw new Error("当前服务不支持对照，请更新本地服务或改用自动提取。");
    }
    if (this.disposed || this.progress?.stopping) return UNSENT;
    const background = client.isLocal && health.extraction_jobs === true;
    if (item.job && !background) throw new Error("请重新连接支持后台提取的本机服务，再接收结果。");
    const waitForSlot = async (seconds: number): Promise<boolean> =>
      await this.waitForSlot(seconds) && !this.library.lookup(item.knownId);
    let result;
    if (background) {
      result = await followJob(item, settings, client, {
        signal: this.shutdownSignal.signal, save: this.hooks.save, wait: this.hooks.wait, waitForSlot,
        show: (info) => this.step(info.label, info),
      });
    } else {
      // Legacy requests have no receipt. Only an explicit local refusal can be retried.
      for (let attempt = 0; !this.disposed; attempt++) {
        this.step(mode === "compare" ? "对照字幕和语音" : "提取文案");
        try {
          result = await client.extract(item.input, settings.whisperModel, mode, settings.whisperHints);
          break;
        } catch (error) {
          if (!client.isLocal || !isBusyRejection(error)) throw error;
          if (!await waitForSlot(backoffSeconds(attempt))) break;
        }
      }
    }
    if (this.disposed) return UNSENT;
    if (!result) {
      const saved = this.library.lookup(item.knownId);
      if (!saved) return UNSENT;
      this.hold(saved, item.knownId, item.thought);
      this.record(saved, "duplicate", item.title);
      return;
    }
    const id = validId(result.video_id);
    if (!id || item.knownId !== id) {
      item.job = undefined;
      throw new Error("提取结果与原作品编号不同，已停止写入。");
    }
    const found = this.library.lookup(id);
    if (found) {
      this.hold(found, id, item.thought);
      this.record(found, "duplicate", result.title);
      return;
    }
    this.step(background ? "提取完成，写入笔记" : "写入笔记");
    const file = await writeKnowledgeNote(
      this.app, settings, client, result, result.source_url || item.input, item.thought
    );
    this.library.remember(id, file);
    this.record(file, "created", result.title, result.review?.differences.length);
    return file;
  }

  async run(selection: QueueItem[], settings: YueSettings, client: BackendClient): Promise<void> {
    if (this.disposed || this.progress?.stopping) return;
    const selected = [...new Set(selection)].filter((item) => this.items.includes(item))
      .slice(0, BATCH_SIZE).filter((item) => this.position(item) < 0);
    if (!selected.length) return;
    safeFolder(settings.noteFolder);
    const config = { ...settings };
    this.paused = this.paused.filter((item) => !selected.includes(item));
    for (const item of selected) this.planned.push({ item, settings: config, client });
    if (this.progress) {
      this.progress.total += selected.length;
      this.hooks.changed();
      return;
    }

    let last: TFile | undefined;
    let added = 0;
    let skipped = 0;
    let failures = 0;
    let checked: BackendClient | undefined;
    let health: HealthResponse | undefined;
    this.progress = { total: selected.length, index: 0, item: selected[0]!, stage: "检查连接", stopping: false };
    try {
      while (this.planned.length && !this.disposed && !this.progress.stopping) {
        const request = this.planned[0]!;
        const { item } = request;
        this.progress.item = item;
        this.progress.index++;
        this.step("检查连接");
        if (!health || checked !== request.client) {
          health = await this.hooks.check(request.client);
          checked = request.client;
        }
        if (this.disposed || this.progress.stopping) break;
        item.error = undefined;
        let pause = false;
        try {
          const file = await this.handle(item, request.settings, request.client, health);
          if (this.disposed) return;
          if (file === UNSENT) {
            if (this.progress.stopping) break;
            // Cancel waiting only. The URL and its thought stay in the inbox.
          } else {
            if (file) { last = request.settings.openAfterCreate ? file : undefined; added++; }
            else skipped++;
            this.forget(item);
          }
        } catch (error) {
          if (this.disposed) return;
          failures++;
          item.error = recoveryText(error);
          pause = !!item.job || error instanceof YueError && [
            "BACKEND_UNREACHABLE", "REQUEST_TIMEOUT", "SERVICE_BUSY", "JOB_INTERRUPTED", "JOB_NOT_FOUND",
            "DOUYIN_VERIFICATION_REQUIRED", "DOUYIN_BROWSER_LOGIN_REQUIRED", "DOUYIN_BROWSER_BUSY",
          ].includes(error.code || "");
        }
        await this.hooks.save();
        this.planned.shift();
        if (pause) break;
      }
    } finally {
      if (this.progress.stopping && !this.disposed) {
        this.paused = [...new Set([...this.paused, ...this.planned.map(({ item }) => item)])];
      }
      this.planned.length = 0;
      this.progress = undefined;
      this.hooks.changed();
    }
    if (!this.disposed) {
      const pending = this.items.length;
      this.hooks.report([`已保存 ${added} 篇`, skipped ? `已有 ${skipped} 篇` : "",
        failures ? `${failures} 条需处理` : "", pending ? `待处理 ${pending} 条` : ""].filter(Boolean).join(" · "));
      if (last) await this.app.workspace.getLeaf(false).openFile(last);
    }
  }
}
