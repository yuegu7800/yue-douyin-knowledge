import { Notice } from "obsidian";
import { openTranscriptExport } from "./export";
import { bestPassage, choosePair, LENSES, passages, promptFor, searchEntries, selectionAnchor,
  type Entry, type Lens, type Pair, type Passage } from "./reading";
import { button, hint, icon, message, switcher, tool, warn, type Studio } from "./ui";

type Filter = "all" | "video" | "image" | "manual" | "review";

function dateText(entry: Entry): string {
  const date = new Date(entry.date);
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

function highlight(parent: HTMLElement, text: string, term: string): void {
  const start = term ? text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase()) : -1;
  if (start < 0) { parent.setText(text); return; }
  parent.appendText(text.slice(0, start));
  parent.createEl("mark", { text: text.slice(start, start + term.length) });
  parent.appendText(text.slice(start + term.length));
}

export class Bookshelf {
  private entries: Entry[] = [];
  private left?: Entry;
  private mode: Filter = "all";
  private query = "";
  private limit = 12;
  private sequence = 0;
  private loading?: Promise<void>;
  private loaded = false;
  private pair?: Pair;
  private offset = 0;
  private lens: Lens = "story";
  private search?: HTMLInputElement;
  private saving = false;

  constructor(private host: Studio, private root: HTMLElement) {}

  async load(refresh = false): Promise<void> {
    if (this.loading) return this.loading;
    if ((this.pair || this.loaded) && !refresh) return;
    const seq = ++this.sequence;
    this.root.empty();
    const state = message(this.root, "正在整理本库的摘录", "只读取标有作品编号的笔记和手动摘录。", "book-open");
    const progress = hint(state);
    this.loading = (async () => {
      try {
        this.entries = await this.host.plugin.library.read(
          () => seq === this.sequence && this.host.active(),
          (done, total) => progress.setText(`${done} / ${total}`)
        );
        if (!this.host.active() || seq !== this.sequence) return;
        this.loaded = true;
        this.left = this.entries.find((row) => row.path === this.left?.path);
        this.showList();
      } finally { this.loading = undefined; }
    })();
    return this.loading;
  }

  invalidate(): void { this.loaded = false; }

  async searchLocal(text: string): Promise<void> {
    this.query = text.trim();
    this.mode = "all";
    this.limit = 12;
    this.left = undefined;
    await this.load();
    if (this.host.active()) { this.showList(); this.focus(); }
  }

  async startPair(path?: string, selection?: string): Promise<void> {
    await this.load();
    if (!this.host.active()) return;
    if (!path) { this.suggest(); return; }
    const entry = this.entries.find((row) => row.path === path);
    if (!entry?.text) {
      new Notice("还读不到这篇的文案，请检查「文案」小节并刷新。");
      return;
    }
    const anchor = selection ? selectionAnchor(entry, selection) : entry;
    if (!anchor) {
      new Notice("请在文案里选取一段原句，最多 300 字。也可以不选文字，从整篇开始。");
      return;
    }
    this.suggest(anchor);
  }

  focus(): void { if (!this.pair) this.search?.focus(); }

  private filtered(): Entry[] {
    return searchEntries(this.entries.filter((row) => this.mode === "all" ||
      (this.mode === "review" ? row.reviewCount > 0 : row.kind === this.mode)), this.query);
  }

  private showList(): void {
    this.root.empty();
    this.pair = undefined;
    const top = this.root.createDiv({ cls: "yue-row yue-shelf-top" });
    const field = top.createDiv({ cls: "yue-row yue-search yue-fill" });
    icon(field, "search");
    const input = field.createEl("input", { type: "search", cls: "yue-fill",
      attr: { placeholder: "搜索原句、作者、收集想法…", "aria-label": "在本库搜索" } });
    this.search = input;
    input.value = this.query;
    const filter = top.createEl("select", { cls: "dropdown", attr: { "aria-label": "筛选笔记" } });
    const labels: Record<Filter, string> = {
      all: "全部类型", video: "视频", image: "图文", manual: "文字摘录", review: "有校对线索",
    };
    for (const [value, text] of Object.entries(labels)) filter.createEl("option", { value, text });
    filter.value = this.mode;
    tool(top, "刷新本库", "refresh-cw", () => this.load(true));
    const bar = this.root.createDiv({ cls: "yue-row yue-section-heading" });
    const list = this.root.createDiv({ cls: "yue-library-list" });
    const render = (): void => {
      list.empty(); bar.empty();
      const matches = this.filtered();
      hint(bar, `${matches.length} / ${this.entries.length} 篇 · 仅本库`);
      if (this.left) {
        const selected = button(bar, `已选 · ${this.left.title}`, "x", () => { this.left = undefined; render(); }, "yue-link yue-selected");
        selected.title = "取消选择";
      }
      if (this.entries.length >= 2) button(bar, this.left ? "给它找一篇" : "试试对读", "book-open",
        () => this.suggest(this.left), "yue-primary");
      if (!this.entries.length) {
        const empty = message(list, "还没有可回看的内容", "收集抖音作品或保存文字摘录后，就能在这里搜索原文。两篇有正文的笔记即可对读。", "book-open");
        button(empty, "去收集", "arrow-right", () => this.host.navigate("capture"), "yue-link");
      } else if (!matches.length) {
        const empty = message(list, "没有找到匹配的笔记", "换个关键词，或清除当前筛选。", "search");
        button(empty, "清除筛选", "", () => { this.mode = "all"; this.query = ""; this.showList(); }, "yue-link");
      }
      const query = this.query.trim().split(/\s+/)[0] || "";
      for (const row of matches.slice(0, this.limit)) {
        const article = list.createEl("article", { cls: "yue-entry" });
        const header = article.createDiv({ cls: "yue-row" });
        const name = button(header, row.title, "", () => this.host.openNote(row.path), "yue-title-link yue-fill");
        name.title = row.title;
        if (row.text) {
          const active = this.left?.path === row.path;
          const pick = button(header, !this.left ? "选作对读" : active ? "取消" : "和它对读", active ? "check" : "plus",
            () => {
              if (this.left && !active) {
                const pair = choosePair([this.left, row], this.left);
                this.openPair(pair || { left: this.left, right: row }); return;
              }
              this.left = active ? undefined : row;
              render();
            }, "yue-link");
          pick.setAttr("aria-pressed", String(active));
        }
        if (row.url) tool(header, "查找抖音相关推荐", "compass", () => this.host.findRelated(row.url!));
        const meta = article.createDiv({ cls: "yue-row yue-meta" });
        meta.createSpan({ text: [row.author, labels[row.kind], dateText(row)].join(" · ") });
        if (row.reviewCount) button(meta, `校对 ${row.reviewCount} 处`, "check-check",
          () => this.host.proofread(row.path), "yue-link yue-review");
        button(meta, "整理", "notebook-pen", () => this.host.organize(row.path), "yue-link");
        button(meta, "导出", "download",
          () => openTranscriptExport(this.host.plugin.app, row.path, this.host.plugin.settings.noteFolder), "yue-link")
          .title = "导出 Markdown 副本，可选择是否带文案时间戳";
        const sample = bestPassage(row, this.query);
        const thoughtMatch = query && row.thought.toLocaleLowerCase().includes(query.toLocaleLowerCase());
        const snippet = thoughtMatch ? "我的想法 · " + row.thought : sample.text;
        if (snippet) highlight(article.createEl("p"), snippet, query);
      }
      if (matches.length > this.limit) {
        button(list, `再看 ${Math.min(12, matches.length - this.limit)} 篇`, "chevron-down",
          () => { this.limit += 12; render(); }, "yue-link");
      }
    };
    input.addEventListener("input", () => { this.query = input.value; this.limit = 12; render(); });
    filter.addEventListener("change", () => { this.mode = filter.value as Filter; this.limit = 12; render(); });
    render();
  }

  private suggest(anchor?: Entry, offset = 0): void {
    const pool = this.filtered().filter((row) => row.text && row.path !== this.pair?.left.path);
    const source = anchor || pool[Math.floor(Math.random() * pool.length)];
    const pairedPool = !offset && this.query.trim() && this.filtered().length > 1 ? this.filtered() : this.entries;
    const pair = choosePair(pairedPool, source, offset) || choosePair(this.entries, source, offset);
    if (!pair) {
      new Notice("需要两篇内容不同、带正文的笔记。可以先保存两段文字摘录。", 5000);
      return;
    }
    this.openPair(pair, offset);
  }

  private openPair(pair: Pair, offset = 0): void {
    if (pair.left.id && pair.left.id === pair.right.id) { new Notice("请选择两条不同的作品。"); return; }
    const word = this.query.trim();
    if (word && word.length <= 18 && [pair.left, pair.right].every((entry) =>
      passages(entry).some((cue) => cue.text.includes(word)))) pair.bridge = word;
    this.pair = pair;
    this.offset = offset;
    const root = this.root;
    root.empty();
    root.scrollTop = 0;
    const top = root.createDiv({ cls: "yue-row yue-pair-top" });
    button(top, "回到列表", "arrow-left", () => this.loaded ? this.showList() : this.load(true), "yue-link");
    top.createSpan({ cls: "yue-fill" });
    button(top, "换右篇", "repeat", () => this.suggest(pair.left, this.offset + 1), "yue-link").disabled = this.entries.length < 3;
    button(top, "换一组", "shuffle", () => this.suggest(), "yue-link");
    const heading = root.createDiv({ cls: "yue-pair-heading" });
    const containers = root.createDiv({ cls: "yue-columns" });
    const selected: Passage[] = [bestPassage(pair.left, pair.bridge), bestPassage(pair.right, pair.bridge)];
    const quoted = [pair.left, pair.right].map((entry, i) => {
      const column = containers.createEl("article", { cls: "yue-column" });
      const meta = column.createDiv({ cls: "yue-row yue-meta" });
      meta.createSpan({ cls: "yue-fill yue-ellipsis", text: entry.author });
      const place = meta.createSpan();
      const quote = column.createEl("blockquote");
      const footer = column.createDiv({ cls: "yue-row yue-pair-foot" });
      const link = button(footer, entry.title, "arrow-up-right", () => this.host.openNote(entry.path), "yue-link yue-fill");
      link.title = entry.title;
      const list = passages(entry);
      let index = Math.max(0, list.findIndex((part) => part.text === selected[i]!.text));
      const next = tool(footer, i === 0 ? "换左侧原句" : "换右侧原句", "quote", () => {
        index = (index + 1) % list.length;
        selected[i] = list[index]!;
        update();
      });
      next.disabled = list.length < 2;
      return { quote, place };
    });
    const form = root.createDiv({ cls: "yue-idea" });
    const options = form.createDiv({ cls: "yue-row" });
    switcher<Lens>(options, LENSES, this.lens, (lens) => { this.lens = lens; update(); });
    const prompt = form.createEl("p");
    const key = pair.left.path + "\n" + pair.right.path;
    const idea = form.createEl("textarea", { attr: {
      rows: 3, placeholder: "写下你的联想，或先生成一篇带来源的写作笔记…", "aria-label": "对读联想",
    } });
    const ideas = this.host.plugin.ideas;
    idea.value = ideas.get(key) || "";
    idea.addEventListener("input", () => {
      if (idea.value) ideas.set(key, idea.value);
      else ideas.delete(key);
    });
    const actions = root.createDiv({ cls: "yue-row yue-actions" });
    hint(actions, "另存到「对读」，保留两条来源。").addClass("yue-fill");
    let bridge: string | undefined;
    const update = (): void => {
      const term = pair.bridge;
      bridge = term && selected.every((part) => part.text.includes(term)) ? term : undefined;
      heading.setText(bridge ? `两篇都提到了「${bridge}」` : "两段原文，一次对读");
      quoted.forEach(({ quote, place }, i) => {
        const sample = selected[i]!;
        quote.empty(); highlight(quote, sample.text, bridge || "");
        place.setText(sample.time || dateText(i ? pair.right : pair.left));
      });
      prompt.setText(promptFor(this.lens, bridge));
    };
    const create = async (format: "canvas" | "md"): Promise<void> => {
      if (this.saving) return;
      this.saving = save.disabled = canvas.disabled = true;
      try {
        const p = this.host.plugin;
        const file = await p.library.writeDialogue({
          pair: { ...pair, bridge }, first: selected[0]!, second: selected[1]!, lens: this.lens, idea: idea.value,
        }, p.settings.noteFolder, format);
        ideas.delete(key);
        new Notice(format === "canvas" ? "对读画布已保存。" : "对读笔记已保存。");
        if (p.settings.openAfterCreate || format === "canvas") await this.host.openNote(file.path);
        else this.showList();
      } catch (error) { warn(error); }
      finally { this.saving = save.disabled = canvas.disabled = false; }
    };
    const canvas = button(actions, "在画布展开", "layout-dashboard", () => create("canvas"));
    const save = button(actions, "生成对读笔记", "pen-line", () => create("md"), "yue-primary");
    update();
  }
}
