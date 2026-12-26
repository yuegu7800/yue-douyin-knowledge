import { Modal, TFile, type App } from "obsidian";
import { Bookshelf } from "./bookshelf";
import { CapturePane } from "./capture";
import { ICON, type Section } from "./contracts";
import { DiscoveryPane } from "./discovery";
import { ReviewPane } from "./review-pane";
import { OrganizePane } from "./organize-pane";
import type { SourceRequest } from "./organize-job";
import type YueDouyinKnowledgePlugin from "./main";
import { button, hint, icon, message, warn, type Studio } from "./ui";

const SECTIONS: [Section, string, string][] = [
  ["capture", "收集", "inbox"],
  ["discover", "发现", "compass"],
  ["library", "回看", "book-open"],
  ["organize", "整理", "notebook-pen"],
];

export class StudioModal extends Modal implements Studio {
  private visible = false;
  private importing = false;
  private status!: HTMLButtonElement;
  private tabs = new Map<Section, HTMLButtonElement>();
  private pages = new Map<Section, HTMLElement>();
  private capture!: CapturePane;
  private discover!: DiscoveryPane;
  private library!: Bookshelf;
  private organizePage!: OrganizePane;
  private review!: ReviewPane;
  private reviewSource: Section = "library";
  private previous: Section = "capture";

  constructor(app: App, readonly plugin: YueDouyinKnowledgePlugin, private section: Section,
    private initial: string | undefined, private closed: () => void) { super(app); }

  override onOpen(): void {
    this.modalEl.addClass("yue-studio");
    this.modalEl.setAttr("aria-label", "探知 · Source Scout");
    this.contentEl.addClass("yue-body");
    this.titleEl.addClass("yue-brand");
    icon(this.titleEl, ICON);
    this.titleEl.createSpan({ text: "探知 · Source Scout" });
    const nav = this.contentEl.createEl("nav", { cls: "yue-row yue-nav", attr: { "aria-label": "探知" } });
    for (const [key, label, symbol] of SECTIONS) {
      this.tabs.set(key, button(nav, label, symbol, () => this.navigate(key), "yue-tab"));
    }
    nav.createSpan({ cls: "yue-fill" });
    this.status = button(nav, "连接", "", () => this.navigate(this.section === "service" ? this.previous : "service"), "yue-service");
    this.status.title = "查看提取服务状态与帮助";
    for (const key of ["capture", "discover", "library", "organize", "service", "review"] as const) {
      this.pages.set(key, this.contentEl.createEl("section", { cls: "yue-page" }));
    }
    this.capture = new CapturePane(this, this.pages.get("capture")!);
    this.discover = new DiscoveryPane(this, this.pages.get("discover")!);
    this.library = new Bookshelf(this, this.pages.get("library")!);
    this.review = new ReviewPane(this, this.pages.get("review")!);
    this.organizePage = new OrganizePane(this, this.pages.get("organize")!);
    this.visible = true;
    this.navigate(this.section, this.initial);
    if (this.section !== "organize") this.plugin.refresh();
    const frame = this.contentEl.ownerDocument.defaultView;
    frame?.requestAnimationFrame(() => {
      if (!this.visible) return;
      if (this.section === "capture") this.capture.focus();
      if (this.section === "discover") this.discover.focus();
      if (this.section === "service") this.status.focus();
    });
  }

  active(): boolean { return this.visible; }

  navigate(section: Section, text?: string): void {
    if (!this.visible) return;
    if (this.section !== "service") this.previous = this.section;
    this.section = section;
    for (const [key, btn] of this.tabs) btn.setAttr("aria-pressed", String(key === section));
    for (const [key, page] of this.pages) page.hidden = key !== section;
    this.status.setAttr("aria-pressed", String(section === "service"));
    this.status.hidden = section === "organize";
    this.contentEl.scrollTop = 0;
    if (section === "capture") {
      if (text !== undefined) this.capture.prefill(text);
      this.capture.focus();
    } else if (section === "discover") {
      this.discover.refresh();
      this.discover.focus();
    } else if (section === "organize") {
      this.organizePage.show();
    } else if (section === "library") {
      void this.library.load().then(() => { if (this.section === "library") this.library.focus(); }).catch(warn);
    }
    this.updateStatus();
  }

  organize(path: string): void { this.chooseSource({ path }); }

  chooseSource(request: SourceRequest): void {
    this.navigate("organize");
    void this.organizePage.choose(request).catch(warn);
  }

  proofread(path: string): Promise<void> {
    this.reviewSource = this.section === "capture" ? "capture" : "library";
    return this.review.open(path);
  }

  backFromReview(): void {
    this.library.invalidate();
    this.navigate(this.reviewSource);
  }

  readPair(path?: string, selection?: string): void {
    this.navigate("library");
    void this.library.startPair(path, selection).catch(warn);
  }

  findRelated(url: string): void {
    this.navigate("discover");
    this.discover.related(url);
  }

  searchLocal(text: string): void {
    this.navigate("library");
    void this.library.searchLocal(text).catch(warn);
  }

  async openNote(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error("笔记已移动，请刷新后重试。");
    await this.app.workspace.getLeaf(false).openFile(file);
    this.close();
  }

  updateStatus(progressOnly = false): void {
    if (!this.visible) return;
    const plugin = this.plugin;
    const running = plugin.queue.progress;
    this.status.setAttr("data-state", plugin.checking ? "checking" : plugin.partial ? "partial" :
      plugin.health ? "ready" : "offline");
    this.status.setText(running ? `${running.index} / ${running.total} · ${running.stage}` : plugin.serviceLabel);
    if (progressOnly) {
      if (this.section === "capture") this.capture.updateProgress();
      return;
    }
    const tab = this.tabs.get("capture");
    if (tab) {
      const count = plugin.queue.items.length;
      tab.setAttr("data-count", count ? String(count) : "");
    }
    if (this.section === "capture") {
      this.capture.update();
      if (!running) this.library.invalidate();
    }
    if (this.section === "discover" && (this.importing !== !!running || running)) this.discover.refresh();
    this.importing = !!running;
    if (this.section === "service") this.service();
  }

  private service(): void {
    const p = this.plugin;
    const root = this.pages.get("service")!;
    root.empty();
    const row = root.createDiv({ cls: "yue-row yue-section-heading" });
    button(row, "返回", "arrow-left", () => this.navigate(this.previous), "yue-link");
    row.createSpan({ cls: "yue-fill" });
    button(row, p.checking ? "检查中…" : "重新检查", "refresh-cw", () => p.refresh()).disabled = p.checking;
    const box = message(root, `提取服务 · ${p.serviceLabel}`, p.settings.serverUrl, p.health ? "server" : "plug");
    if (p.health?.service_version) hint(box, `v${p.health.service_version}`);
    if (p.checking) return;
    if (p.health) {
      const checks = p.health.checks;
      const rows: [string, boolean | undefined][] = [
        ["字幕与图文识别 · RapidOCR", checks?.rapidocr?.available],
        ["音频提取 · FFmpeg", checks?.ffmpeg?.available],
        ["语音转写 · Whisper", checks?.faster_whisper?.available],
        ["字幕与语音对照", p.health.transcription_modes?.includes("compare")],
        ["搜索浏览器 · Playwright", checks?.douyin_browser?.enabled === false ? false : checks?.douyin_browser?.available],
      ];
      for (const [name, value] of rows) {
        const item = root.createDiv({ cls: "yue-row yue-item" });
        item.createSpan({ cls: "yue-fill", text: name });
        item.createSpan({ cls: "yue-hint", text: value == null ? "未报告" : value ? "已就绪" : "未就绪" });
      }
      const browser = checks?.douyin_browser;
      const fixes: string[] = [];
      if (p.health.extraction_jobs && p.client().isLocal) {
        hint(root, "支持后台提取。关闭面板后会继续排队。退出库后仅已受理的任务继续，重开原库会接收结果。");
        hint(root, "处理中停止服务会中断该任务，需要重试。已完成的结果可从原服务接收。");
      } else {
        fixes.push("当前连接使用同步提取，长视频可能超时。后台提取需要 1.2.1 或更新版本的本机服务。");
      }
      if (browser?.enabled === false) fixes.push("当前服务已关闭浏览器搜索，可到抖音网页复制链接。");
      else if (browser?.installed === false) fixes.push("未找到搜索浏览器，请安装 Chrome 或配置 Edge。");
      if (checks?.ffmpeg?.available === false) fixes.push("语音功能需要 FFmpeg，安装后重新打开服务窗口。");
      if (browser?.playwright === false || checks?.rapidocr?.available === false ||
        checks?.faster_whisper?.available === false) fixes.push("依赖不完整，请在服务目录运行 setup-windows.bat。");
      for (const text of fixes) root.createEl("p", { text });
      hint(root, "Windows 可双击 check-setup.bat 自检。依赖就绪不代表已登录抖音。首次使用语音模型可能需要下载。");
    } else {
      root.createEl("p", { text: "在 Windows 的配套服务目录双击 run-web.bat，保持窗口打开。也可以从启动器选择「开始收集」。然后点「重新检查」。" });
      root.createEl("p", { text: "如果刚安装或切换了版本，请重新加载这个库。服务地址可以在插件设置中修改，默认端口为 5051。" });
      if (p.serviceError) {
        const detail = root.createEl("details");
        detail.createEl("summary", { text: "诊断信息" });
        detail.createDiv({ cls: "yue-diagnostic", text: p.serviceError });
      }
    }
    const footer = root.createDiv({ cls: "yue-row yue-web" });
    button(footer, "配套服务与安装说明", "external-link", () => {
      window.open("https://github.com/yuegu7800/yue-douyin-knowledge-backend", "_blank", "noopener,noreferrer");
    }, "yue-link");
    button(footer, "安装与查找教程", "arrow-up-right", () => {
      window.open("https://yuegu7800.github.io/yue-douyin-knowledge/#install", "_blank", "noopener,noreferrer");
    }, "yue-link");
    button(footer, "回看本库笔记", "book-open", () => this.navigate("library"), "yue-link");
  }

  override onClose(): void {
    this.capture?.rememberDraft();
    this.organizePage?.close();
    this.visible = false;
    this.closed();
    this.contentEl.empty();
  }
}
