import { Notice } from "obsidian";
import { normalizeResults } from "./discovery-model";
import { ResultsPane } from "./results-pane";
import { recoveryText, YueError } from "./errors";
import { button, hint, icon, message, switcher, type Studio } from "./ui";
import { idFromUrl, parseShareInputs } from "./utils";

type SearchMode = "search" | "related";

export class DiscoveryPane {
  private mode: SearchMode = "search";
  private choose: (mode: SearchMode) => void;
  private query: HTMLInputElement;
  private submit: HTMLButtonElement;
  private results: HTMLElement;
  private request = 0;
  private cards?: ResultsPane;

  constructor(private host: Studio, root: HTMLElement) {
    const top = root.createDiv({ cls: "yue-row yue-capture-top" });
    this.choose = switcher<SearchMode>(top, { search: "关键词", related: "相关推荐" }, this.mode, (mode) => {
      if (mode !== this.mode) this.configure(mode);
    });
    const row = root.createDiv({ cls: "yue-row yue-search" });
    icon(row, "search");
    this.query = row.createEl("input", { type: "search", cls: "yue-fill", attr: { "aria-label": "搜索内容" } });
    this.submit = button(row, "查找", "", () => this.search(), "yue-primary");
    this.query.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) this.submit.click();
    });
    this.query.addEventListener("input", () => { this.request++; this.reset(); });
    this.results = root.createDiv({ cls: "yue-discovery" });
    this.configure("search");
  }

  private configure(mode: SearchMode, value = ""): void {
    this.request++;
    this.mode = mode;
    this.choose(mode);
    this.query.value = value;
    this.query.placeholder = mode === "search" ? "输入关键词，例如「逆光人像」…" : "粘贴一条视频或图文链接…";
    this.reset();
    this.focus();
  }

  focus(): void { this.query.focus(); }

  related(url: string): void { this.configure("related", url); }


  refresh(): void { this.cards?.refresh(); }

  private reset(): void {
    this.cards = undefined;
    this.results.empty();
    const value = this.query.value.trim();
    this.submit.disabled = !value;
    hint(this.results, this.mode === "search" ?
      "在抖音查找公开作品。可以按标题、作者和类型筛选，勾选后再提取。" :
      "从一条作品出发，在抖音找相关内容。查找需要配套服务。");
    if (value) this.webAccess(value);
  }

  private async paste(): Promise<void> {
    let links: string[] = [];
    try { links = parseShareInputs(await navigator.clipboard.readText(), Number.MAX_SAFE_INTEGER); }
    catch { /* Focus the shared input for manual paste below. */ }
    if (!this.host.active()) return;
    this.host.navigate("capture", links.join("\n"));
    if (!links.length) new Notice("请复制抖音分享链接，再粘贴到收集框。");
  }

  private webAccess(value: string, offerWindow = false): void {
    const keyword = this.mode === "search";
    const url = keyword ? (Array.from(value).length <= 120 && !/^\.{1,2}$/.test(value) ?
      "https://www.douyin.com/search/" + encodeURIComponent(value) + "?type=video" : undefined) :
      parseShareInputs(value, 1)[0];
    if (!url) return;
    if (keyword && offerWindow) {
      const retry = this.results.createDiv({ cls: "yue-row yue-retry" });
      button(retry, "在专用浏览器查找", "external-link", () => this.search(true), "yue-primary");
      hint(retry, "点击后在本机打开抖音，可在约 2 分钟内验证。登录状态保存在本机专用目录。");
    }
    const actions = this.results.createDiv({ cls: "yue-row yue-web" });
    button(actions, keyword ? "在抖音网页搜索" : "在抖音打开原作", "external-link",
      () => { window.open(url, "_blank", "noopener,noreferrer"); }, "yue-link");
    button(actions, "粘贴链接到收集", "clipboard-paste", () => this.paste(), "yue-link");
    if (keyword) {
      button(actions, "用这个词搜本库", "book-open", () => this.host.searchLocal(value), "yue-link");
    } else {
      const source = this.host.plugin.library.lookup(idFromUrl(url));
      if (source) button(actions, "找本库相关原句", "book-open", () => this.host.readPair(source.path), "yue-link");
    }
  }

  private async search(interactive = false): Promise<void> {
    const text = this.query.value.trim();
    const keyword = this.mode === "search";
    const target = keyword ? text : parseShareInputs(text, 1)[0];
    if (!target) { new Notice("请输入关键词或有效的抖音链接。"); return; }
    if (keyword && (Array.from(target).length > 120 || /^\.{1,2}$/.test(target))) {
      new Notice("请填写不超过 120 字的搜索主题。"); return;
    }
    const seq = ++this.request;
    const current = (): boolean => seq === this.request && this.host.active();
    this.submit.disabled = true;
    this.cards = undefined;
    this.results.empty();
    const waiting = message(this.results, interactive ? "请在专用浏览器中完成验证" : "正在查找公开作品",
      interactive ? "页面就绪后结果会回到这里。关闭专用窗口可结束本次查找。" :
        "可以先切换到其他页面，结果会留在这里。", interactive ? "user-check" : "search");
    waiting.setAttr("role", "status");
    let canOpen = false;
    try {
      const client = this.host.plugin.client();
      const health = await this.host.plugin.checkService(client);
      if (!current()) return;
      const browser = health.checks?.douyin_browser;
      canOpen = keyword && client.isLocal && health.interactive_search === true &&
        browser?.available !== false && browser?.enabled !== false;
      if (interactive && !canOpen) throw new Error("请使用本机 1.2.0 或更新版服务，检查搜索浏览器是否就绪。");
      const found = keyword ? await client.search(target, 20, interactive) : await client.related(target);
      if (!current()) return;
      this.results.empty();
      const items = normalizeResults(found.items);
      if (items.length) {
        this.cards = new ResultsPane(this.host, this.results, items);
        return;
      }
      message(this.results, "没有收到可导入的作品",
        keyword ? "换个关键词，或在抖音网页找到作品，复制分享链接后点「粘贴链接到收集」。" :
          "这条作品暂时没有返回相关推荐。换一条链接或试试关键词搜索。", "search")
        .setAttr("role", "status");
      this.webAccess(text, canOpen);
    } catch (error) {
      if (!current()) return;
      this.results.empty();
      const code = error instanceof YueError ? error.code : "";
      const verification = code === "DOUYIN_VERIFICATION_REQUIRED" || code === "DOUYIN_BROWSER_LOGIN_REQUIRED";
      const detail = recoveryText(error);
      const headline = verification ? "抖音需要本人验证" : "本次查找未完成";
      const advice = verification ? (canOpen ? "打开专用浏览器完成验证，或在抖音网页复制分享链接后收集。" :
        "可在抖音网页找到作品后复制分享链接。使用旧版服务时，请先运行 run-browser-login.bat 完成登录。") :
        detail.split("\n")[0] || "请稍后重试。";
      message(this.results, headline, advice, verification ? "user-check" : "alert-circle").setAttr("role", "alert");
      this.webAccess(text, canOpen && (verification || code === "DOUYIN_DISCOVERY_TIMEOUT"));
      if (!verification) button(this.results, "检查服务连接", "plug", () => this.host.navigate("service"), "yue-link");
      if (detail !== advice) {
        const diagnostic = this.results.createEl("details");
        diagnostic.createEl("summary", { text: "诊断信息" });
        diagnostic.createDiv({ cls: "yue-diagnostic", text: detail });
      }
    } finally {
      if (current()) this.submit.disabled = false;
    }
  }
}
