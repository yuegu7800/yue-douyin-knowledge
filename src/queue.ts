import type { App, TFile } from "obsidian";
import type { BackendClient } from "./backend";
import { followJob, type JobDisplay } from "./background";
import { BATCH_SIZE, type Candidate, type HealthResponse, type HeldThought, type QueueItem, type Receipt, type YueSettings } from "./contracts";
import { recoveryText, YueError } from "./errors";
import type { Library } from "./library";
import { createDocument, writeKnowledgeNote } from "./note-writer";
import { clippingBody } from "./markdown";
import { candidateKey, douyinUrl, idFromUrl, safeFolder, validId } from "./utils";

interface Hooks {
  save: () => Promise<void>;
  changed: (progressOnly?: boolean) => void;
  check: (client: BackendClient) => Promise<HealthResponse>;
  report: (message: string) => void;
}

export interface Progress {
  total: number;
  index: number;
  item: QueueItem;
  stage: string;
  stopping: boolean;
  background?: JobDisplay;
}

export class ImportQueue {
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
      const id = validId(item?.id);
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
        clippingBody(title, item.text, false, new Date().toISOString()) +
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
  stop(): void {
    if (this.progress) this.progress.stopping = true;
    this.hooks.changed();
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
    const progressOnly = !!(this.progress?.background && background);
    if (this.progress) {
      this.progress.stage = label;
      this.progress.background = background;
    }
    this.hooks.changed(progressOnly);
  }

  private async handle(item: QueueItem, settings: YueSettings, client: BackendClient, health: HealthResponse): Promise<TFile | undefined> {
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
    if (this.disposed) return;
    const background = client.isLocal && health.extraction_jobs === true;
    if (item.job && !background) throw new Error("请重新连接支持后台提取的本机服务，再接收结果。");
    if (!background) this.step(mode === "compare" ? "对照字幕和语音" : "提取文案");
    const result = background
      ? await followJob(item, settings, client, {
        signal: this.shutdownSignal.signal, save: this.hooks.save,
        show: (info) => this.step(info.label, info),
      })
      : await client.extract(item.input, settings.whisperModel, mode, settings.whisperHints);
    if (this.disposed || !result) return;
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
    this.step("写入笔记");
    const file = await writeKnowledgeNote(
      this.app, settings, client, result, result.source_url || item.input, item.thought
    );
    this.library.remember(id, file);
    this.record(file, "created", result.title, result.review?.differences.length);
    return file;
  }

  async run(selection: QueueItem[], settings: YueSettings, client: BackendClient): Promise<void> {
    if (this.disposed || this.progress) return;
    const selected = [...new Set(selection)].filter((item) => this.items.includes(item)).slice(0, BATCH_SIZE);
    if (!selected.length) return;
    safeFolder(settings.noteFolder);
    const config = { ...settings };
    let last: TFile | undefined;
    let added = 0;
    let skipped = 0;
    let failures = 0;
    this.progress = { total: selected.length, index: 1, item: selected[0]!, stage: "检查连接", stopping: false };
    this.hooks.changed();
    try {
      const health = await this.hooks.check(client);
      for (const [i, item] of selected.entries()) {
        if (this.disposed || this.progress.stopping) break;
        this.progress.item = item;
        this.progress.index = i + 1;
        this.progress.background = undefined;
        item.error = undefined;
        let pause = false;
        try {
          const file = await this.handle(item, config, client, health);
          if (this.disposed) return;
          if (file) { last = file; added++; } else skipped++;
          this.forget(item);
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
        this.hooks.changed();
        if (pause) break;
      }
      if (!this.disposed) {
        const left = selected.length - added - skipped - failures;
        this.hooks.report([`已保存 ${added} 篇`, skipped ? `已有 ${skipped} 篇` : "",
          failures ? `${failures} 条可重试` : "", left ? `${left} 条待处理` : ""].filter(Boolean).join(" · "));
        if (last && config.openAfterCreate) await this.app.workspace.getLeaf(false).openFile(last);
      }
    } finally {
      this.progress = undefined;
      this.hooks.changed();
    }
  }
}
