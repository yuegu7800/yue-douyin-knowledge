import { Notice } from "obsidian";
import { BATCH_SIZE, type DiscoveryItem } from "./contracts";
import { recoveryText, YueError } from "./errors";
import { button, hint, icon, message, switcher, type Studio } from "./ui";
import { candidateKey, douyinUrl, idFromUrl, parseShareInputs, validId } from "./utils";

type SearchMode = "search" | "related";

export class DiscoveryPane {
  private mode: SearchMode = "search";
  private choose: (mode: SearchMode) => void;
  private query: HTMLInputElement;
  private submit: HTMLButtonElement;
  private results: HTMLElement;
  private request = 0;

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
    this.results = root.createDiv({ cls: "yue-discovery", attr: { "aria-live": "polite" } });
    this.configure("search");
  }

  private configure(mode: SearchMode, value = ""): void {
    this.request++;
    this.mode = mode;
    this.choose(mode);
    this.query.value = value;
    this.query.placeholder = mode === "search" ? "输入想在抖音查找的主题…" : "粘贴一条视频或图文链接…";
    this.reset();
    this.focus();
  }

  focus(): void { this.query.focus(); }

  related(url: string): void { this.configure("related", url); }

  private reset(): void {
    this.results.empty();
    this.submit.disabled = !this.query.value.trim();
    hint(this.results, this.mode === "search" ?
      "查找抖音上的公开作品，选择后再提取。只搜本库请用「回看」。" :
      "从一条作品出发找相似内容。查找由配套服务在本机浏览器中完成。");
    if (this.query.value.trim()) this.webAccess(this.query.value.trim());
  }

  private webAccess(value: string): void {
    const url = this.mode === "search" ? `https://www.douyin.com/search/${encodeURIComponent(value)}?type=video` :
      parseShareInputs(value, 1)[0];
    if (!url) return;
    const actions = this.results.createDiv({ cls: "yue-row yue-web" });
    button(actions, this.mode === "search" ? "在抖音网页搜索" : "在抖音打开原作", "external-link",
      () => { window.open(url, "_blank", "noopener,noreferrer"); }, "yue-link");
    if (this.mode === "search") {
      button(actions, "用这个词搜本库", "book-open", () => this.host.searchLocal(value), "yue-link");
    } else {
      const source = this.host.plugin.library.lookup(idFromUrl(url));
      if (source) button(actions, "找本库相关原句", "book-open", () => this.host.readPair(source.path), "yue-link");
    }
    button(actions, "回收集页粘贴链接", "clipboard-paste", () => this.host.navigate("capture"), "yue-link");
  }

  private async search(): Promise<void> {
    const text = this.query.value.trim();
    const mode = this.mode;
    const target = mode === "related" ? parseShareInputs(text, 1)[0] : text;
    if (!target) { new Notice("请输入关键词或有效的抖音链接。"); return; }
    const seq = ++this.request;
    this.submit.disabled = true;
    this.results.empty();
    message(this.results, "正在查找公开作品", "可以先切换到其他页面，结果会留在这里。", "search");
    try {
      const client = this.host.plugin.client();
      await this.host.plugin.checkService(client);
      if (seq !== this.request || !this.host.active()) return;
      const found = mode === "search" ? await client.search(target) : await client.related(target);
      if (seq !== this.request || !this.host.active()) return;
      const items = new Map<string, DiscoveryItem>();
      for (const row of found.items || []) {
        const id = validId(row.video_id);
        const url = douyinUrl(row.source_url);
        if (id && url) items.set(id, { ...row, video_id: id, source_url: url });
      }
      this.render([...items.values()], text);
    } catch (error) {
      if (seq !== this.request || !this.host.active()) return;
      this.results.empty();
      const needsVerification = error instanceof YueError && error.code === "DOUYIN_VERIFICATION_REQUIRED";
      message(this.results, needsVerification ? "抖音需要本人验证" : "本次查找未完成",
        recoveryText(error), needsVerification ? "user-check" : "alert-circle");
      this.webAccess(text);
    } finally {
      if (seq === this.request) this.submit.disabled = false;
    }
  }

  private render(items: DiscoveryItem[], value: string): void {
    this.results.empty();
    if (!items.length) {
      message(this.results, "没有收到可导入的作品",
        "可能是没有匹配项，或页面暂时未返回结果。可以在抖音上打开作品，把分享链接带回「收集」。", "search");
      this.webAccess(value);
      return;
    }
    const plugin = this.host.plugin;
    const selected = new Map<string, DiscoveryItem>();
    const options: HTMLInputElement[] = [];
    const controls = this.results.createDiv({ cls: "yue-row yue-section-heading" });
    hint(controls, `${items.length} 条作品`).addClass("yue-fill");
    const selectAll = button(controls, "选前 10 条新作品", "", () => {
      const checked = selected.size > 0;
      for (const option of options) {
        if (option.checked === checked && (checked || selected.size < BATCH_SIZE)) option.click();
      }
      update();
    }, "yue-link");
    const more = this.results.createDiv({ cls: "yue-list yue-discovery-list" });
    const queue = plugin.queue;
    for (const item of items) {
      const file = plugin.library.lookup(item.video_id);
      const queued = queue.items.some((row) => candidateKey(row) === item.video_id);
      const row = more.createDiv({ cls: "yue-row yue-item" });
      const label = row.createEl("label", { cls: "yue-fill yue-row" });
      const checkbox = label.createEl("input", { type: "checkbox" });
      const copy = label.createDiv({ cls: "yue-fill" });
      copy.createDiv({ text: item.title || item.video_id, cls: "yue-ellipsis" });
      hint(copy, `${item.author || "未知作者"} · ${item.content_type === "image" ? "图文" : "视频"}`);
      if (file || queued) {
        checkbox.disabled = true;
        if (file) button(row, "已入库 · 打开", "", () => this.host.openNote(file.path), "yue-link");
        else hint(row, "已在队列");
      } else {
        options.push(checkbox);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked && selected.size === BATCH_SIZE) {
            checkbox.checked = false;
            new Notice("每批最多选择 10 条。");
          } else if (checkbox.checked) selected.set(item.video_id, item);
          else selected.delete(item.video_id);
          update();
        });
      }
    }
    const action = button(controls, "导入所选", "", async () => {
      action.disabled = true;
      try {
        const result = await queue.add([...selected.values()].map((item) => ({
          knownId: item.video_id, title: item.title, input: item.source_url, mode: plugin.settings.transcriptMode,
        })));
        this.render(items, value);
        this.host.navigate("capture");
        if (!queue.progress && result.selected.length) await queue.run(result.selected, plugin.settings, plugin.client());
      } finally { update(); }
    }, "yue-primary");
    const update = (): void => {
      action.setText(`导入所选 · ${selected.size}`);
      action.disabled = !selected.size;
      selectAll.setText(selected.size ? "取消选择" : `选择前 ${Math.min(options.length, BATCH_SIZE)} 条新作品`);
      selectAll.hidden = !options.length;
    };
    update();
  }
}
