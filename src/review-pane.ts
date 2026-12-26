import { Notice, TFile } from "obsidian";
import { prepareReview, saveReview, type ReviewDraft } from "./proofread";
import { button, hint, type Studio } from "./ui";

export function emphasize(parent: HTMLElement, text: string, other: string): void {
  const a = Array.from(text), b = Array.from(other);
  let start = 0, end = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (a.length - end > start && b.length - end > start &&
    a[a.length - end - 1] === b[b.length - end - 1]) end++;
  parent.appendText(a.slice(0, start).join(""));
  parent.createEl("mark", { text: a.slice(start, a.length - end).join("") });
  parent.appendText(a.slice(a.length - end).join(""));
}

export class ReviewPane {
  private draft?: ReviewDraft;
  private request = 0;

  constructor(private host: Studio, private root: HTMLElement) {}

  async open(path: string): Promise<void> {
    const request = ++this.request;
    const p = this.host.plugin;
    const source = p.app.vault.getAbstractFileByPath(path);
    if (!(source instanceof TFile)) throw new Error("来源已移动，请刷新列表。");
    const original = await p.app.vault.read(source);
    if (request !== this.request || !this.host.active()) return;
    const cached = p.reviews.get(path);
    const draft = cached?.original === original ? cached : prepareReview(path, original);
    if (!draft.rows.length) {
      new Notice("找不到能唯一定位的差异，请在来源笔记中核对。");
      return;
    }
    this.draft = draft;
    this.render(draft);
    this.host.navigate("review");
  }

  private render(draft: ReviewDraft): void {
    const p = this.host.plugin;
    const root = this.root;
    root.empty();
    const back = root.createDiv({ cls: "yue-row yue-section-heading" });
    button(back, "返回", "arrow-left", () => this.host.backFromReview(), "yue-link");
    back.createSpan({ cls: "yue-fill" });
    button(back, "打开原笔记", "arrow-up-right", () => this.host.openNote(draft.path), "yue-link");
    root.createEl("h3", { text: draft.title, cls: "yue-pair-heading" });
    hint(root, "对照画面和声音，点选整句，或在下方直接修改。原文保留在来源笔记里。");
    if (draft.skipped) hint(root, "还有 " + draft.skipped + " 处无法唯一定位，已保留原文。");
    const list = root.createDiv({ cls: "yue-proof-list" });
    const actions = root.createDiv({ cls: "yue-row yue-actions" });
    const status = hint(actions);
    status.addClass("yue-fill");
    let saving = false;
    const save = button(actions, "另存校对稿", "pen-line", async () => {
      if (saving) return;
      saving = save.disabled = true;
      list.setAttr("inert", "");
      try {
        const file = await saveReview(p.app, draft, p.settings.noteFolder);
        p.reviews.delete(draft.path);
        new Notice("校对稿已另存到「校对」，原笔记未修改。");
        if (this.host.active() && this.draft === draft) {
          if (p.settings.openAfterCreate) await this.host.openNote(file.path);
          else this.host.backFromReview();
        }
      } finally {
        saving = false;
        list.removeAttribute("inert");
        update();
      }
    }, "yue-primary");
    const update = (): void => {
      const changed = draft.rows.filter((row) => row.value.trim() !== row.caption).length;
      const empty = draft.rows.some((row) => !row.value.trim());
      save.disabled = saving || empty || !changed;
      status.setText(empty ? "有空行，请补上文字。" : "共 " + draft.rows.length + " 处 · 已改 " + changed + " 处");
    };
    for (const row of draft.rows) {
      const article = list.createEl("article", { cls: "yue-proof" });
      article.createEl("strong", { text: row.time });
      const pick = (label: string, value: string, other: string): HTMLButtonElement => {
        const btn = button(article, "", "", () => {
          input.value = value;
          apply();
        }, "yue-evidence");
        btn.createSpan({ text: label });
        emphasize(btn.createSpan(), value, other);
        return btn;
      };
      const caption = pick("字幕", row.caption, row.spoken);
      const spoken = pick("语音", row.spoken, row.caption);
      const input = article.createEl("input", { cls: "yue-proof-text", type: "text",
        attr: { "aria-label": "校对文字 " + row.time, spellcheck: "false" } });
      input.value = row.value;
      const reflect = (): void => {
        caption.setAttr("aria-pressed", String(row.value === row.caption));
        spoken.setAttr("aria-pressed", String(row.value === row.spoken));
      };
      const apply = (): void => {
        row.value = input.value;
        if (draft.rows.some((item) => item.value !== item.caption)) p.reviews.set(draft.path, draft);
        else p.reviews.delete(draft.path);
        reflect();
        update();
      };
      input.addEventListener("input", apply);
      reflect();
    }
    update();
  }
}
