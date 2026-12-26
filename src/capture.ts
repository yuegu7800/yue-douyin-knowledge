import { Notice } from "obsidian";
import { BATCH_SIZE, TRANSCRIPT_MODES, type Candidate, type QueueItem } from "./contracts";
import { recoveryText } from "./errors";
import { parseCaptions } from "./markdown";
import { writeClipping } from "./note-writer";
import { art, button, hint, icon, switcher, tool, type Studio } from "./ui";
import { idFromUrl, isMode, scanLinks } from "./utils";

export class CapturePane {
  private mode: "share" | "text" = "share";
  private choose: (choice: "share" | "text") => void;
  private share: HTMLTextAreaElement;
  private manual: HTMLTextAreaElement;
  private thought: HTMLInputElement;
  private heading: HTMLInputElement;
  private modeSelect: HTMLSelectElement;
  private times: HTMLInputElement;
  private summary: HTMLElement;
  private feedback: HTMLElement;
  private pending: HTMLElement;
  private submit: HTMLButtonElement;
  private save: HTMLButtonElement;
  private chooseFile: HTMLButtonElement;
  private busy = false;
  private expanded = false;
  private jobPanel?: HTMLElement;

  constructor(private host: Studio, root: HTMLElement) {
    const top = root.createDiv({ cls: "yue-row yue-capture-top" });
    this.choose = switcher<"share" | "text">(top, { share: "分享链接", text: "文字摘录" }, "share",
      (mode) => this.toggle(mode));
    const actions = top.createDiv({ cls: "yue-row yue-tight" });
    const fileInput = actions.createEl("input", { type: "file", attr: { accept: ".srt,.vtt,.txt" } });
    fileInput.hidden = true;
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) void this.importFile(file).catch((e) => this.fail(e));
    });
    this.chooseFile = button(actions, "打开字幕文件", "file-text", () => fileInput.click(), "yue-link");
    button(actions, "粘贴", "clipboard-paste", async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) { new Notice("剪贴板里没有文字。"); return; }
        const target = this.current();
        target.value = [target.value.trim(), text.trim()].filter(Boolean).join("\n");
        this.changed();
        target.focus();
      } catch { new Notice("请在输入框里按 Ctrl + V 粘贴。"); }
    }, "yue-link");
    const box = root.createDiv({ cls: "yue-paper" });
    this.heading = box.createEl("input", { type: "text", cls: "yue-heading-input", attr: {
      placeholder: "摘录标题（可选）", "aria-label": "摘录标题", maxlength: 120,
    } });
    this.share = box.createEl("textarea", { attr: { rows: 4,
      placeholder: "把抖音分享文案或链接粘贴到这里，可一次粘贴多条…", "aria-label": "抖音分享文案或链接",
      spellcheck: "false",
    } });
    this.manual = box.createEl("textarea", { attr: { rows: 6, placeholder: "粘贴一段原文、SRT 或 VTT 字幕。内容只保存在这个库里…",
      "aria-label": "摘录正文或字幕", spellcheck: "false" } });
    this.thought = box.createEl("input", { type: "text", cls: "yue-thought", attr: {
      placeholder: "为什么想留下它？（可选，会写入本批新笔记）", "aria-label": "收集想法", maxlength: 600,
    } });
    for (const field of [this.share, this.manual, this.heading, this.thought] as HTMLElement[]) {
      field.addEventListener("input", () => this.changed());
      field.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
          event.preventDefault();
          this.submit.click();
        }
      });
    }
    const bar = root.createDiv({ cls: "yue-row yue-actions" });
    this.modeSelect = bar.createEl("select", { cls: "dropdown", attr: { "aria-label": "本批提取方式" } });
    for (const [value, text] of Object.entries(TRANSCRIPT_MODES)) this.modeSelect.createEl("option", { value, text });
    this.modeSelect.value = this.host.plugin.settings.transcriptMode;
    this.modeSelect.addEventListener("change", () => this.changed());
    this.summary = hint(bar);
    this.summary.addClass("yue-fill");
    this.save = button(bar, "先存待处理", "", () => this.collect(false));
    this.submit = button(bar, "提取入库", "", () => this.collect(true), "yue-primary");
    this.submit.title = "Ctrl + Enter";
    const option = root.createEl("label", { cls: "yue-row yue-time-setting" });
    this.times = option.createEl("input", { type: "checkbox", attr: { "aria-label": "阅读视图显示时间戳" } });
    option.createSpan({ text: "阅读视图显示时间戳" });
    hint(option, "本库生效 · 原稿保留时间，导出时另选");
    this.times.addEventListener("change", () => {
      this.times.disabled = true;
      void this.host.plugin.setReadingTimes(this.times.checked).catch((e) => this.fail(e))
        .finally(() => { this.times.disabled = false; this.sync(); });
    });
    this.feedback = root.createDiv({ cls: "yue-feedback", attr: { role: "status" } });
    this.pending = root.createDiv({ cls: "yue-pending" });
    const scratch = host.plugin.scratch;
    this.share.value = scratch.share;
    this.thought.value = scratch.thought;
    this.manual.value = scratch.manual;
    this.heading.value = scratch.heading;
    this.toggle(!scratch.share && (scratch.manual || scratch.heading) ? "text" : "share", false);
  }

  private current(): HTMLTextAreaElement { return this.mode === "share" ? this.share : this.manual; }

  private async importFile(file: File): Promise<void> {
    if (!/\.(srt|vtt|txt)$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
      throw new Error("请选择不超过 2 MB 的 SRT、VTT 或 TXT 文件。");
    }
    const text = await file.text();
    if (!text.trim()) throw new Error("这个文件里没有文字。");
    if (this.manual.value.trim()) { new Notice("先保存或清空正在编辑的摘录。"); return; }
    if (text.includes("\uFFFD")) throw new Error("文件编码可能有误，请先转换为 UTF-8。");
    this.manual.value = text;
    this.heading.value ||= file.name.replace(/\.[^.]+$/, "");
    this.changed();
  }

  private toggle(mode: "share" | "text", focus = true): void {
    this.mode = mode;
    this.choose(mode);
    const manual = mode === "text";
    for (const element of [this.share, this.thought, this.modeSelect, this.save]) element.hidden = manual;
    for (const element of [this.heading, this.manual, this.chooseFile]) element.hidden = !manual;
    this.submit.setText(manual ? "保存摘录" : "提取入库");
    this.changed();
    this.update();
    if (focus) this.current().focus();
  }

  prefill(value: string): void {
    this.share.value = [this.share.value.trim(), value].filter(Boolean).join("\n");
    this.toggle("share");
  }

  focus(): void { this.current().focus(); }

  private fail(error: unknown): void {
    this.feedback.setText(recoveryText(error));
    this.feedback.addClass("is-error");
  }

  private changed(): void {
    this.feedback.empty();
    this.feedback.removeClass("is-error");
    this.sync();
  }

  private sync(): void {
    if (this.host.active()) this.rememberDraft();
    const text = this.current().value;
    const manual = this.mode === "text";
    const { links, repeated, skipped } = scanLinks(manual ? "" : text);
    const valid = manual ? !!text.trim() : links.length > 0;
    const queue = this.host.plugin.queue;
    this.times.checked = this.host.plugin.settings.timestamps;
    this.submit.disabled = !valid || this.busy || (!manual && !!queue.progress?.stopping);
    this.save.disabled = !valid || this.busy;
    this.submit.setText(manual ? "保存摘录" : queue.progress
      ? (links.length > BATCH_SIZE ? "前 10 条排队" : "排队提取")
      : links.length > BATCH_SIZE ? "提取前 10 条" : "提取入库");
    if (manual) {
      const cues = text.includes("-->") ? parseCaptions(text).segments.length : 0;
      this.summary.setText(cues ? `已识别 ${cues} 条字幕 · 仅本地` : text ? `${text.trim().length} 字 · 仅本地` : "无需启动服务");
      return;
    }
    const info = text.trim() ?
      [links.length ? `${links.length} 条链接` : "未识别到抖音链接", repeated ? `去重 ${repeated} 条` : "",
        skipped ? `忽略 ${skipped} 条` : "", links.length > BATCH_SIZE ? "余下存待处理" : ""].filter(Boolean).join(" · ") :
      this.modeSelect.value === "compare" ? "耗时较长，会标记差异" : "每批最多 10 条 · 自动查重";
    this.summary.setText(info);
  }

  rememberDraft(): void {
    Object.assign(this.host.plugin.scratch, { share: this.share.value, thought: this.thought.value,
      manual: this.manual.value, heading: this.heading.value });
  }

  private async collect(run: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    const manual = this.mode === "text";
    try {
      const plugin = this.host.plugin;
      if (manual) {
        const raw = this.manual.value;
        const title = this.heading.value;
        if (!raw.trim()) return;
        const file = await writeClipping(plugin.app, plugin.settings, title, raw);
        if (this.manual.value === raw && this.heading.value === title) {
          this.manual.value = ""; this.heading.value = "";
        }
        this.feedback.setText("已保存到本库　");
        button(this.feedback, "打开摘录", "arrow-up-right", () => this.host.openNote(file.path), "yue-link");
        button(this.feedback, "整理", "notebook-pen", () => this.host.organize(file.path), "yue-link");
        if (plugin.settings.openAfterCreate) await plugin.app.workspace.getLeaf(false).openFile(file);
        return;
      }
      const raw = this.share.value;
      const { links } = scanLinks(raw);
      if (!links.length) return;
      const thought = this.thought.value.trim();
      const mode = this.modeSelect.value;
      const candidates: Candidate[] = links.map((input) => ({
        input, knownId: idFromUrl(input), thought, mode: isMode(mode) ? mode : plugin.settings.transcriptMode,
      }));
      const result = await plugin.queue.add(candidates);
      if (this.share.value === raw) this.share.value = "";
      const pendingConflict = result.existing && result.selected.some((entry) => entry.thought !== thought);
      if (!pendingConflict && this.thought.value.trim() === thought) this.thought.value = "";
      this.feedback.setText([result.added ? `已暂存 ${result.added} 条` : "",
        result.existing ? `${result.existing} 条已在本库或队列里` : "",
        pendingConflict && thought ? "未改动已有内容，想法保留在上方" : ""].filter(Boolean).join(" · "));
      if (run && result.selected.length) {
        this.feedback.empty();
        // The queue owns the asynchronous work. Keep capture usable during processing.
        void this.run(result.selected);
      }
    } catch (error) { this.fail(error); }
    finally { this.busy = false; this.sync(); }
  }

  private async run(items: QueueItem[]): Promise<void> {
    const p = this.host.plugin;
    try { await p.queue.run(items, p.settings, p.client()); }
    catch (error) {
      if (p.serviceError) {
        this.feedback.removeClass("is-error");
        this.feedback.setText("已保留在待处理。服务恢复后，请选择要继续的作品。");
      } else this.fail(error);
    }
  }

  updateProgress(): void {
    const detail = this.host.plugin.queue.progress?.background;
    if (!this.jobPanel || !detail) return;
    const panel = this.jobPanel;
    panel.empty();
    const line = panel.createDiv({ cls: "yue-row" });
    line.createEl("strong", { text: detail.label });
    line.createSpan({ cls: "yue-fill", text: detail.position ?? "" });
    if (detail.percent !== undefined) line.createSpan({ text: String(detail.percent) + "%" });
    if (detail.retrySeconds) {
      const queue = this.host.plugin.queue;
      const item = queue.progress!.item;
      const stopping = !!queue.progress?.stopping;
      line.createSpan({ text: stopping ? "正在暂停" : "尚未受理" });
      hint(panel, "另一项提取正在运行。约 " + detail.retrySeconds + " 秒后自动再试，无需手动重试。");
      const controls = panel.createDiv({ cls: "yue-row yue-wait-controls" });
      button(controls, "暂停等待", "pause", () => queue.stop(), "yue-button").disabled = stopping;
      button(controls, "取消此条排队", "x", () => queue.cancelWaiting(item), "yue-link").disabled = stopping;
      hint(panel, "暂停会停下整批。取消只撤回这一条，链接和想法仍保留。关闭面板继续等候，退出库会停止等待。");
      return;
    }
    const bar = panel.createEl("progress", { attr: { "aria-label": detail.label + "进度" } });
    bar.max = 100;
    if (detail.percent !== undefined) bar.value = detail.percent;
    const help = detail.label === "确认是否已受理" ? "提交回执未到，只查询原任务，不会重复提交。" :
      detail.label === "正在重连" || detail.label === "查询原任务" ? "已保留任务编号，正在重新获取进度。" :
      "可以关闭面板。请保持本地服务运行，完成后自动入库。";
    hint(panel, (detail.elapsed ? "已用 " + detail.elapsed + "　" : "") + help);
  }

  update(): void {
    this.sync();
    const { queue, serviceError, checking } = this.host.plugin;
    const { items, receipts, progress } = queue;
    const parent = this.pending;
    this.jobPanel = undefined;
    parent.empty();
    if (serviceError && !checking) {
      const alert = parent.createDiv({ cls: "yue-offline yue-row" });
      icon(alert, "cloud-off");
      alert.createSpan({ cls: "yue-fill", text: "提取服务离线。可以先存链接，文字摘录和回看照常使用。" });
      button(alert, "连接帮助", "", () => this.host.navigate("service"), "yue-link");
    }
    if (queue.held.length) {
      parent.createEl("strong", { text: "重读时的新想法", cls: "yue-section-heading" });
      hint(parent, "原作已在库中。可以另存想法并链接原笔记，或移除这条想法。");
      for (const item of queue.held) {
        const row = parent.createDiv({ cls: "yue-row yue-item" });
        const copy = row.createDiv({ cls: "yue-fill" });
        copy.createDiv({ text: item.text });
        hint(copy, item.path).addClass("yue-ellipsis");
        if (progress) continue;
        const save = button(row, "另存想法", "pen-line", async () => {
          save.disabled = remove.disabled = true;
          try {
            const file = await queue.release(item, this.host.plugin.settings.noteFolder);
            if (file) new Notice("想法已另存为摘录。");
          } finally { save.disabled = remove.disabled = false; }
        }, "yue-link");
        const remove = tool(row, "移除这条想法", "x", async () => { await queue.release(item); });
      }
    }
    if (!items.length && !receipts.length && !progress) {
      if (this.mode === "text") return;
      if (queue.held.length) return;
      const banner = parent.createDiv({ cls: "yue-invite" });
      art(banner);
      banner.createEl("strong", { text: "按关键词找视频和图文" });
      banner.createDiv({ text: "输入想了解的主题，先看标题和作者，选好再提取。" });
      button(banner, "去发现", "compass", () => this.host.navigate("discover"), "yue-link");
      return;
    }
    const title = parent.createDiv({ cls: "yue-row yue-section-heading" });
    title.createEl("strong", { text: items.length || progress ? `待处理 · ${items.length}` : "本次入库" });
    const paused = queue.resumable;
    if (progress) {
      title.createSpan({ text: progress.background ? `第 ${progress.index} / ${progress.total} 条` :
        `${progress.index}/${progress.total}  ${progress.stage}`, attr: { role: "status" } });
      if (progress.background) {
        this.jobPanel = parent.createDiv({ cls: "yue-job" });
        this.updateProgress();
      }
      if (progress.total > progress.index && !progress.background?.retrySeconds) {
        button(title, progress.stopping ? "当前完成后暂停" : "暂停后续", "pause", () => queue.stop(), "yue-link").disabled = progress.stopping;
      }
    } else if (items.length) {
      // Receiving a saved job must never implicitly start neighbouring drafts.
      const receipts = items.filter((item) => item.job);
      const drafts = items.filter((item) => !item.job && !item.error);
      const failures = items.filter((item) => !item.job && item.error && !paused.includes(item));
      const start = paused.length ? paused : receipts.length ? receipts : drafts.length ? drafts : failures;
      const action = paused.length ? "继续已暂停" : receipts.length ? "接收已有结果" : drafts.length ? "提取暂存" : "重试";
      button(title, `${action} ${Math.min(BATCH_SIZE, start.length)} 条`, "play",
        () => this.run(start), "yue-link");
      if (failures.length && start !== failures) {
        button(title, "只重试失败项 · " + Math.min(BATCH_SIZE, failures.length), "refresh-cw",
          () => this.run(failures), "yue-link");
      }
    }
    const list = parent.createDiv({ cls: "yue-list" });
    const ordered = progress ? queue.inProgressOrder() : items;
    for (const item of ordered.slice(0, this.expanded ? ordered.length : 6)) {
      const row = list.createDiv({ cls: "yue-row yue-item" });
      const active = item === progress?.item;
      const position = queue.position(item);
      const queued = position > 0;
      const waiting = active && !!progress?.background?.retrySeconds;
      const failed = !!item.error && !queued && !active;
      icon(row, active && !waiting ? "loader" : failed ? "alert-circle" : "clock");
      if (active && !waiting) row.addClass("is-running");
      if (failed) row.addClass("has-error");
      const copy = row.createDiv({ cls: "yue-fill" });
      copy.createDiv({ cls: "yue-ellipsis", text: item.title || item.input });
      if (item.thought) hint(copy, item.thought).addClass("yue-ellipsis");
      if (queued) {
        hint(copy, progress?.stopping ? "即将暂停" : "已排队 · 前方 " + position + " 条");
        button(row, "取消排队", "x", () => queue.cancelWaiting(item), "yue-link").disabled = !!progress?.stopping;
      } else if (progress && !active && !item.error && !item.job) {
        hint(copy, "仅暂存，不会自动开始");
        button(row, "排队提取", "list-plus", () => this.run([item]), "yue-link").disabled = progress.stopping;
      } else if (!progress && paused.includes(item)) {
        hint(copy, "已暂停 · 链接已保留");
      } else if (!progress && !failed && !item.job) {
        hint(copy, "仅暂存，不会自动开始");
      } else if (waiting) {
        hint(copy, "正在等待服务空闲");
      }
      if (failed && item.error) {
        if (item.job?.state === "completed") hint(copy, "提取已完成，可直接接收结果，无需重新计算。");
        const [first, ...more] = item.error.split("\n");
        const detail = copy.createEl("details");
        detail.createEl("summary", { text: first });
        const diagnostic = detail.createDiv({ cls: "yue-diagnostic", text: more.join("\n") });
        button(diagnostic, "复制诊断", "copy", async () => {
          await navigator.clipboard.writeText(item.error || "");
          new Notice("诊断信息已复制。");
        }, "yue-link");
      }
      if (progress && !active && !queued && (item.job || item.error)) {
        button(row, item.job ? "排队接收" : "排队重试", "list-plus", () => this.run([item]), "yue-link").disabled = progress.stopping;
      } else if (!progress && item.job) {
        button(row, "接收结果", "refresh-cw", () => this.run([item]), "yue-link");
        tool(row, "移出待处理，停止接收此任务", "x", () => queue.remove(item));
      } else if (!progress) {
        const modes = row.createEl("select", { cls: "dropdown yue-mode", attr: { "aria-label": "此条提取方式" } });
        for (const [value, text] of Object.entries(TRANSCRIPT_MODES)) modes.createEl("option", { text, value });
        modes.value = item.mode || this.host.plugin.settings.transcriptMode;
        modes.addEventListener("change", () => {
          if (isMode(modes.value)) {
            item.mode = modes.value;
            void this.host.plugin.saveSettings().catch((e) => this.fail(e));
          }
        });
        tool(row, item.error ? "重试此条" : "提取此条", item.error ? "refresh-cw" : "play", () => this.run([item]));
        tool(row, "移出待处理", "x", () => queue.remove(item));
      }
    }
    if (items.length > 6) button(parent, this.expanded ? "收起" : `还有 ${items.length - 6} 条`,
      this.expanded ? "chevron-up" : "chevron-down", () => { this.expanded = !this.expanded; this.update(); }, "yue-link");
    if (receipts.length && items.length) parent.createEl("strong", { text: "处理记录", cls: "yue-section-heading" });
    for (const receipt of receipts) {
      const row = parent.createDiv({ cls: "yue-row yue-item" });
      icon(row, receipt.type === "duplicate" ? "files" : "check-circle");
      row.createSpan({ text: receipt.type === "duplicate" ? "已在库中" : "已保存", cls: "yue-hint" });
      row.createSpan({ cls: "yue-fill yue-ellipsis", text: receipt.title });
      if (receipt.differences) button(row, `校对 ${receipt.differences} 处`, "check-check",
        () => this.host.proofread(receipt.path), "yue-link yue-review");
      button(row, "整理", "notebook-pen", () => this.host.organize(receipt.path), "yue-link");
      button(row, "打开", "arrow-up-right", () => this.host.openNote(receipt.path), "yue-link");
    }
    if (progress && !progress.background) hint(parent, "关闭面板后本批会继续处理。");
    if (progress && !progress.background?.retrySeconds && progress.total > progress.index) {
      hint(parent, "退出库会停止排队。重开后只接收已提交的任务，其余需手动开始。");
    }
  }
}
