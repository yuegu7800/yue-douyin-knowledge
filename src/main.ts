import { addIcon, Notice, Plugin, removeIcon, setIcon, TFile, type Editor } from "obsidian";
import { LocalProgress, type SourceRequest } from "./organize-job";
import { INITIAL, ModelKeys, preferences, type Preferences } from "./organize-model";
import { fingerprint, normalized } from "./organize-source";
import { bindCitations, LOCATE, openCitation } from "./organize-writer";
import { BackendClient } from "./backend";
import { DEFAULT_SETTINGS, ICON, type HealthResponse, type Section, type YueSettings } from "./contracts";
import { recoveryText } from "./errors";
import { Library } from "./library";
import { StudioModal } from "./modals";
import { ImportQueue } from "./queue";
import type { ReviewDraft } from "./proofread";
import { entryFromMetadata } from "./reading";
import { YueSettingsTab } from "./settings-tab";
import { TimeDisplay } from "./time-display";
import { parseShareInputs, readQueue, readSettings } from "./utils";

const CRESCENT = '<path d="M46 8A42 42 0 1 0 91 64C61 76 30 45 46 8Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="7.4"/><path d="M61 13L91 32L61 51Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>';

export default class YueDouyinKnowledgePlugin extends Plugin {
  override settings: YueSettings = { ...DEFAULT_SETTINGS };
  queue!: ImportQueue;
  library!: Library;
  organizePreferences = { ...INITIAL };
  organizeProgress!: LocalProgress;
  modelKeys!: ModelKeys;
  readonly reviews = new Map<string, ReviewDraft>();
  readonly ideas = new Map<string, string>();
  readonly scratch = { share: "", thought: "", manual: "", heading: "" };
  health?: HealthResponse;
  serviceError = "";
  checking = false;
  private saved: Record<string, unknown> = {};
  private writeChain: Promise<void> = Promise.resolve();
  private status?: HTMLElement;
  private studio?: StudioModal;
  private healthRun = 0;
  private disposed = false;
  private storing = true;
  private ready = false;
  private timeDisplay!: TimeDisplay;

  override async onload(): Promise<void> {
    this.disposed = false;
    this.storing = true;
    try {
      const value: unknown = await this.loadData();
      if (value != null && (typeof value !== "object" || Array.isArray(value))) throw new Error("设置格式不正确");
      this.saved = (value as Record<string, unknown> | null) ?? {};
      this.settings = readSettings(this.saved);
    } catch {
      this.storing = false;
      new Notice("探知 · 无法读取设置。仍可回看旧笔记，请用启动器修复设置。", 8000);
    }
    this.organizeProgress = new LocalProgress(this.app);
    this.modelKeys = new ModelKeys(this.app);
    this.organizePreferences = preferences(this.saved.organize);
    this.timeDisplay = new TimeDisplay(this.settings.timestamps);
    this.registerMarkdownPostProcessor((el, ctx) => this.timeDisplay.render(el, ctx));
    this.registerMarkdownPostProcessor((el, ctx) => bindCitations(this.app, el, ctx));
    this.register(() => this.timeDisplay.dispose());
    this.addCommand({
      id: "toggle-reading-times", name: "切换探知笔记的阅读视图时间戳",
      callback: () => {
        const next = !this.settings.timestamps;
        void this.setReadingTimes(next).then(() => {
          new Notice(next ? "阅读视图已显示文案时间戳。" : "阅读视图已隐藏文案时间戳，原稿保留时间。");
        }).catch((error) => new Notice(recoveryText(error)));
      },
    });
    this.library = new Library(this.app);
    this.queue = new ImportQueue(this.app, this.library, readQueue(this.saved.inbox), {
      save: () => this.saveSettings(),
      changed: (progressOnly) => this.changed(progressOnly),
      check: (client) => this.checkService(client),
      report: (message) => { new Notice(message, 5000); },
    }, this.saved.heldThoughts);
    this.registerEvent(this.app.metadataCache.on("changed", (file) => this.library.invalidate(file)));
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.library.invalidate()));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      if (file instanceof TFile) this.library.invalidate(file);
    }));
    this.registerEvent(this.app.vault.on("rename", () => this.library.invalidate()));

    addIcon(ICON, CRESCENT);
    this.register(() => removeIcon(ICON));
    const ribbon = this.addRibbonIcon(ICON, "探知 · Source Scout", () => this.openStudio());
    ribbon.addClass("yue-ribbon");
    this.addCommand({
      id: "import-douyin-knowledge", name: "探知 · 收集抖音链接",
      callback: () => this.openStudio(),
    });
    this.addCommand({
      id: "discover-douyin-knowledge", name: "探知 · 按关键词搜索抖音作品",
      callback: () => this.openStudio("discover"),
    });
    this.addCommand({
      id: "read-library", name: "回看与对读抖音笔记",
      callback: () => this.openStudio("library"),
    });
    this.addCommand({
      id: "check-local-service", name: "检查本地服务连接",
      callback: () => this.openStudio("service"),
    });
    this.addCommand({
      id: "collect-selection", name: "收集选中的抖音链接",
      editorCheckCallback: (checking, editor) => {
        const text = editor.getSelection();
        const links = parseShareInputs(text, Number.MAX_SAFE_INTEGER);
        if (!links.length) return false;
        if (!checking) this.openStudio("capture", links.join("\n"));
        return true;
      },
    });
    this.addCommand({
      id: "organize-note", name: "整理单篇笔记",
      callback: () => this.openStudio("organize"),
    });
    this.addCommand({
      id: "organize-current", name: "整理当前笔记或选中文字",
      editorCheckCallback: (checking, editor, ctx) => {
        if (!ctx.file || !/\.md$/i.test(ctx.file.path)) return false;
        if (!checking) this.organizeEditor(ctx.file, editor);
        return true;
      },
    });
    this.registerObsidianProtocolHandler(LOCATE, async (params) => {
      try { await openCitation(this.app, params); }
      catch { new Notice("未能定位原句。请检查原稿是否变化或移动，使用稿首的原稿链接核对。"); }
    });
    const canRead = (file: TFile | null): file is TFile => {
      if (!file) return false;
      const front = this.app.metadataCache.getFileCache(file)?.frontmatter;
      return !!front && !!entryFromMetadata(file.path, front, file.stat.mtime);
    };
    const match = (file: TFile, selection: string): void => {
      this.openStudio("library");
      this.studio?.readPair(file.path, selection.trim());
    };
    this.addCommand({
      id: "pair-active-note", name: "给这篇抖音笔记或摘录找一篇对读",
      editorCheckCallback: (checking, editor, ctx) => {
        if (!canRead(ctx.file)) return false;
        if (!checking) match(ctx.file, editor.getSelection());
        return true;
      },
    });
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, ctx) => {
      const links = parseShareInputs(editor.getSelection(), Number.MAX_SAFE_INTEGER);
      if (links.length) menu.addItem((item) => item.setIcon(ICON).setTitle("用探知收集抖音链接")
        .onClick(() => this.openStudio("capture", links.join("\n"))));
      const file = ctx.file;
      if (file && /\.md$/i.test(file.path)) {
        const selected = editor.somethingSelected();
        const from = editor.getCursor("from"), to = editor.getCursor("to");
        menu.addItem((item) => item.setIcon("notebook-pen")
          .setTitle(selected ? "用探知整理选中文字" : "用探知整理这篇笔记")
          .onClick(() => {
            const start = editor.getCursor("from"), end = editor.getCursor("to");
            if (ctx.file !== file || selected !== editor.somethingSelected() || (selected &&
              (start.line !== from.line || start.ch !== from.ch || end.line !== to.line || end.ch !== to.ch))) {
              new Notice("选区已变化，请重新选择。");
              return;
            }
            this.organizeEditor(file, editor);
          }));
      }
      if (canRead(file)) {
        const selection = editor.getSelection().trim();
        menu.addItem((item) => item.setIcon("book-open")
          .setTitle(selection ? "从这句话开始对读" : "给这篇找一篇对读")
          .onClick(() => match(file, selection)));
      }
    }));
    this.registerObsidianProtocolHandler("yue-douyin-knowledge", (params) => {
      const link = parseShareInputs(params.url || "", 1)[0];
      this.openStudio(params.view === "library" ? "library" : "capture", link);
    });
    const container = this.addStatusBarItem();
    container.addClass("yue-status");
    const button = container.createEl("button", {
      attr: { "aria-label": "打开探知 · Source Scout", title: "探知 · Source Scout" },
    });
    setIcon(button.createSpan(), ICON);
    this.status = button.createSpan();
    this.registerDomEvent(button, "click", () => this.openStudio());
    this.changed();
    this.addSettingTab(new YueSettingsTab(this.app, this));
    this.app.workspace.onLayoutReady(() => {
      if (this.disposed) return;
      this.ready = true;
      if (this.queue.items.some((row) => row.job)) this.refresh();
    });
    const handle = window.setTimeout(() => {
      if (!this.health && !this.checking && !this.serviceError) this.refresh();
    }, 1200);
    this.register(() => window.clearTimeout(handle));
  }

  override onunload(): void {
    this.disposed = true;
    this.queue?.shutdown();
    this.studio?.close();
    this.modelKeys?.clear();
    this.status = undefined;
    this.healthRun++;
  }

  openStudio(section: Section = "capture", text?: string): void {
    if (this.studio) { this.studio.navigate(section, text); return; }
    const modal = new StudioModal(this.app, this, section, text, () => {
      if (this.studio === modal) this.studio = undefined;
    });
    this.studio = modal;
    modal.open();
  }

  private organizeEditor(file: TFile, editor: Editor): void {
    const input: SourceRequest = { path: file.path, editorDigest: fingerprint(normalized(editor.getValue())) };
    if (editor.somethingSelected()) {
      if (editor.listSelections().length !== 1) { new Notice("请只选择一段连续文字。"); return; }
      input.range = { from: editor.posToOffset(editor.getCursor("from")), to: editor.posToOffset(editor.getCursor("to")) };
    }
    this.openStudio("organize");
    this.studio?.chooseSource(input);
  }

  async saveOrganizePreferences(value: Preferences): Promise<void> {
    const previous = this.organizePreferences;
    this.organizePreferences = preferences(value);
    try { await this.saveSettings(); }
    catch (error) { this.organizePreferences = previous; throw error; }
  }

  client(): BackendClient {
    return new BackendClient({ serverUrl: this.settings.serverUrl, timeoutSeconds: this.settings.requestTimeoutSeconds });
  }

  async setReadingTimes(visible: boolean): Promise<void> {
    const previous = this.settings.timestamps;
    if (visible === previous) return;
    this.settings.timestamps = visible;
    this.timeDisplay.setVisible(visible);
    try { await this.saveSettings(); }
    catch (error) {
      if (this.settings.timestamps === visible) {
        this.settings.timestamps = previous;
        this.timeDisplay.setVisible(previous);
      }
      throw error;
    } finally { this.changed(); }
  }

  saveSettings(): Promise<void> {
    if (!this.storing) return Promise.reject(new Error("设置读取失败，为保留原文件已暂停写入。"));
    const snapshot = { ...this.saved, ...this.settings, inbox: this.queue.items.map((item) => ({ ...item })),
      organize: { ...this.organizePreferences },
      heldThoughts: this.queue.held.map((item) => ({ ...item })) };
    const write = this.writeChain.then(() => this.saveData(snapshot));
    this.writeChain = write.catch(() => undefined);
    return write;
  }

  get serviceLabel(): string {
    if (this.checking) return "检查中";
    if (!this.health) return this.serviceError ? "服务离线" : "待检查";
    return this.partial ? "部分可用" : "已连接";
  }

  get partial(): boolean {
    const checks = this.health?.checks;
    return this.health?.pipeline_ready === false || checks?.rapidocr?.available === false ||
      checks?.douyin_browser?.available === false || checks?.douyin_browser?.enabled === false;
  }

  private changed(progressOnly = false): void {
    if (this.disposed) return;
    const running = this.queue.progress;
    const total = this.queue.items.length;
    const percent = running?.background?.percent;
    const suffix = running ? `${running.index}/${running.total} ${running.stage}${percent == null ? "" : " " + percent + "%"}` :
      total ? `${total} 条待处理` : this.queue.held.length ? `${this.queue.held.length} 条新想法` : this.serviceLabel;
    this.status?.setText(`探知 · ${suffix}`);
    this.studio?.updateStatus(progressOnly);
  }

  refresh(): void {
    if (!this.checking && !this.disposed) void this.checkService().catch(() => undefined);
  }

  private resumeSubmitted(): void {
    if (!this.ready || this.disposed || this.queue.progress || !this.health?.extraction_jobs) return;
    const client = this.client();
    if (!client.isLocal) return;
    const submitted = this.queue.items.filter((item) =>
      item.job?.server === client.address && (!item.error || item.error.includes("JOB_OFFLINE")));
    if (!submitted.length) return;
    // Never start an unsubmitted link or switch the user's editor on startup.
    void this.queue.run(submitted, { ...this.settings, openAfterCreate: false }, client)
      .catch((error) => { if (!this.disposed) new Notice(recoveryText(error), 6000); });
  }

  async checkService(client?: BackendClient): Promise<HealthResponse> {
    const seq = ++this.healthRun;
    this.checking = true;
    this.changed();
    try {
      const health = await (client || this.client()).health();
      if (seq === this.healthRun) { this.health = health; this.serviceError = ""; }
      return health;
    } catch (error) {
      if (seq === this.healthRun) { this.health = undefined; this.serviceError = recoveryText(error); }
      throw error;
    } finally {
      if (seq === this.healthRun) { this.checking = false; this.changed(); this.resumeSubmitted(); }
    }
  }
}
