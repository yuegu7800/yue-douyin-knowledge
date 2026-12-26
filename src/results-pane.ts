import { Notice } from "obsidian";
import { BATCH_SIZE, type DiscoveryItem } from "./contracts";
import { DiscoverySelection, type Kind } from "./discovery-model";
import { recoveryText } from "./errors";
import { button, hint, switcher, type Studio } from "./ui";
import { candidateKey, clockLabel } from "./utils";

export class ResultsPane {
  private model: DiscoverySelection;
  private list: HTMLElement;
  private summary: HTMLElement;
  private selected: HTMLElement;
  private add: HTMLButtonElement;
  private save: HTMLButtonElement;
  private all: HTMLButtonElement;
  private clear: HTMLButtonElement;
  private input: HTMLInputElement;
  private thought: HTMLInputElement;
  private fresh: HTMLInputElement;
  private covers?: HTMLInputElement;
  private busy = false;
  private status: HTMLElement;
  private filter: (kind: Kind) => void;

  constructor(private host: Studio, root: HTMLElement, items: DiscoveryItem[]) {
    const plugin = host.plugin;
    this.model = new DiscoverySelection(items, (item) =>
      plugin.library.lookup(item.video_id) ? "saved" :
        plugin.queue.items.some((row) => candidateKey(row) === item.video_id) ? "queued" : "new");
    const options = root.createDiv({ cls: "yue-row yue-filter" });
    this.filter = switcher<Kind>(options, { all: "全部", video: "视频", image: "图文" }, "all",
      (kind) => { this.model.kind = kind; this.refresh(); });
    this.input = options.createEl("input", { type: "search", cls: "yue-fill",
      attr: { "aria-label": "在结果中筛选标题或作者", placeholder: "筛选标题或作者…" } });
    this.input.addEventListener("input", () => { this.model.terms = this.input.value; this.refresh(); });
    this.fresh = this.option(options, "只看未收集", (flag) => { this.model.onlyNew = flag; });
    if (items.some((row) => row.cover_url)) {
      this.covers = this.option(options, "加载封面", () => {});
      this.covers.title = "勾选后会直接向抖音媒体主机请求缩略图";
      this.covers.setAttr("aria-description", this.covers.title);
    }
    const top = root.createDiv({ cls: "yue-row yue-filter-summary" });
    this.summary = hint(top);
    this.summary.addClass("yue-fill");
    this.summary.setAttr("role", "status");
    this.all = button(top, "选择新作品", "", () => { this.model.selectVisible(); this.refresh(); }, "yue-link");
    this.clear = button(top, "取消选择", "", () => { this.model.chosen.clear(); this.refresh(); }, "yue-link");
    this.list = root.createDiv({ cls: "yue-list yue-discovery-list" });
    const bottom = root.createDiv({ cls: "yue-result-footer" });
    this.thought = bottom.createEl("input", { type: "text", attr: {
      "aria-label": "本批收藏理由", placeholder: "收藏理由（可选，写入本批新笔记）", maxlength: 600,
    } });
    const actions = bottom.createDiv({ cls: "yue-row yue-filter" });
    this.selected = hint(actions);
    this.selected.addClass("yue-fill");
    this.selected.setAttr("role", "status");
    this.save = button(actions, "先存待处理", "", () => this.enqueue(false));
    this.add = button(actions, "导入所选", "", () => this.enqueue(true), "yue-primary");
    this.status = bottom.createDiv({ cls: "yue-feedback", attr: { role: "status" } });
    this.refresh();
  }

  private option(parent: HTMLElement, name: string, change: (value: boolean) => void): HTMLInputElement {
    const label = parent.createEl("label", { cls: "yue-row yue-tight" });
    const box = label.createEl("input", { type: "checkbox" });
    label.createSpan({ text: name });
    box.addEventListener("change", () => { change(box.checked); this.refresh(); });
    return box;
  }

  private counts(): void {
    const visible = this.model.visible();
    const selected = this.model.chosen;
    const outside = selected.size - visible.filter((x) => selected.has(x.video_id)).length;
    const available = visible.filter((x) => !selected.has(x.video_id) && this.model.status(x) === "new").length;
    const more = Math.min(available, BATCH_SIZE - selected.size);
    this.summary.setText("显示 " + visible.length + " / " + this.model.items.length + " 条");
    this.all.setText((selected.size ? "再选 " : "选择前 ") + more + " 条");
    this.all.hidden = more <= 0;
    this.clear.hidden = !selected.size;
    this.all.disabled = this.clear.disabled = this.busy;
    this.selected.setText("已选 " + selected.size + " / " + BATCH_SIZE +
      (outside ? " · 含筛选外 " + outside + " 条" : ""));
    const progress = this.host.plugin.queue.progress;
    this.add.setText((progress ? "排队导入 · " : "导入所选 · ") + selected.size);
    this.add.disabled = this.busy || !selected.size || !!progress?.stopping;
    this.save.disabled = this.busy || !selected.size;
  }

  refresh(): void {
    this.model.refresh();
    this.list.empty();
    this.counts();
    const visible = this.model.visible();
    if (!visible.length) {
      const empty = this.list.createDiv({ cls: "yue-row yue-item" });
      hint(empty, "没有符合当前条件的作品。");
      button(empty, "清除筛选", "", () => {
        this.filter("all"); this.model.kind = "all";
        this.model.onlyNew = this.fresh.checked = false;
        this.model.terms = this.input.value = "";
        this.refresh();
        this.input.focus();
      }, "yue-link");
      return;
    }
    for (const item of visible) this.renderItem(item);
  }

  private renderItem(item: DiscoveryItem): void {
    const id = item.video_id;
    const state = this.model.status(item);
    const row = this.list.createDiv({ cls: "yue-row yue-item" });
    const label = row.createEl("label", { cls: "yue-fill yue-row" });
    const checkbox = label.createEl("input", { type: "checkbox" });
    checkbox.checked = this.model.chosen.has(id);
    checkbox.disabled = state !== "new" || this.busy;
    checkbox.addEventListener("change", () => {
      if (!this.model.select(item, checkbox.checked)) {
        checkbox.checked = false;
        if (this.model.status(item) !== "new") this.refresh();
        else new Notice("每批最多选择 10 条。");
      }
      this.counts();
    });
    if (this.covers?.checked && item.cover_url) {
      const img = label.createEl("img", { cls: "yue-thumb", attr: {
        alt: "", loading: "lazy", referrerpolicy: "no-referrer", decoding: "async",
      } });
      img.addEventListener("error", () => { img.hidden = true; }, { once: true });
      img.src = item.cover_url;
    }
    const copy = label.createDiv({ cls: "yue-fill" });
    copy.createDiv({ text: item.title, cls: "yue-result-title", attr: { title: item.title } });
    const duration = item.duration_seconds ? " · " + clockLabel(item.duration_seconds) : "";
    hint(copy, (item.author || "未知作者") + " · " + (item.content_type === "image" ? "图文" : "视频") + duration)
      .addClass("yue-ellipsis");
    if (state === "saved") {
      const file = this.host.plugin.library.lookup(id);
      if (file) button(row, "已入库", "", () => this.host.openNote(file.path), "yue-link");
    } else if (state === "queued") {
      const queue = this.host.plugin.queue;
      const item = queue.items.find((candidate) => candidateKey(candidate) === id);
      hint(row, item && queue.position(item) >= 0 ? "本批处理中" : "已在待处理");
    }
    const source = button(row, "原作", "external-link",
      () => { window.open(item.source_url, "_blank", "noopener,noreferrer"); }, "yue-link");
    source.setAttr("aria-label", "在抖音打开 " + item.title);
  }

  private async enqueue(run: boolean): Promise<void> {
    if (this.busy) return;
    const { queue, settings } = this.host.plugin;
    const candidates = this.model.candidates(settings.transcriptMode, this.thought.value);
    this.busy = true;
    this.status.empty();
    this.thought.disabled = true;
    this.refresh();
    try {
      if (!candidates.length) { this.status.setText("所选作品已在库里或待处理。"); return; }
      const result = await queue.add(candidates);
      this.thought.value = "";
      this.model.chosen.clear();
      if (this.host.active() && this.list.isConnected && this.list.getClientRects().length) this.host.navigate("capture");
      if (run && result.selected.length) {
        // The queue owns processing. Let users keep searching while it runs.
        void queue.run(result.selected, settings, this.host.plugin.client()).catch((error) =>
          new Notice(recoveryText(error)));
      }
    } catch (error) {
      const text = recoveryText(error);
      this.status.setText(text);
      new Notice(text);
    } finally {
      this.busy = false;
      this.thought.disabled = false;
      if (this.host.active()) this.refresh();
    }
  }
}
