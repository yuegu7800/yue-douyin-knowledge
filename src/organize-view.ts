import { Notice } from "obsidian";
import { MAX_PARAGRAPH, PRODUCTS, type DecisionOrigin, type OrganizeJob, type Product } from "./organize-job";
import { proseRisk } from "./organize-compose";
import { editRisk, KINDS, pointKey, roles, validLine, type Comparison } from "./organize-logic";
import { describeScope, locate, spanLabel, spans, type Fragment } from "./organize-source";
import { openCitation, previewDraft, saveDraft, sourceHref, type Draft } from "./organize-writer";
import { emphasize } from "./review-pane";
import { button, hint, switcher, type Studio } from "./ui";

function pageList<T>(root: HTMLElement, items: T[], render: (parent: HTMLElement, row: T, i: number) => void,
  active = 0, size = 60): void {
  const list = root.createDiv({ cls: "yue-o-list" });
  const nav = root.createDiv({ cls: "yue-row yue-o-pages" });
  const page = (at: number): void => {
    const start = Math.floor(at / size) * size;
    const end = Math.min(items.length, start + size);
    list.empty();
    nav.empty();
    for (let i = start; i < end; i++) render(list, items[i]!, i);
    list.scrollTop = 0;
    if (items.length <= size) return;
    button(nav, "上一页", "chevron-left", () => page(start - size), "yue-link").disabled = start === 0;
    hint(nav, (start + 1) + "–" + end + " / " + items.length);
    button(nav, "下一页", "chevron-right", () => page(end), "yue-link").disabled = end === items.length;
  };
  page(active);
}

export function originalList(root: HTMLElement, rows: Fragment[], sending = false, anchor?: number,
  visit?: (row: Fragment) => Promise<void>, content?: (row: Fragment) => string,
  manual?: (row: Fragment, line: HTMLElement, value: HTMLElement) => void, through = anchor): void {
  pageList(root, rows, (list, row) => {
    const line = list.createDiv({ cls: "yue-o-line" });
    if (anchor && through && row.id > anchor && row.id <= through) line.addClass("is-current");
    if (anchor === row.id) {
      line.addClass("is-current");
      line.setAttr("aria-current", "true");
      line.ownerDocument.defaultView?.requestAnimationFrame(() => {
        if (line.isConnected) list.scrollTop = Math.max(0, line.offsetTop - list.clientHeight / 3);
      });
    }
    if (visit) button(line, locate(row), "", () => visit(row), "yue-link");
    else hint(line, sending ? "编号 " + row.id : locate(row));
    const text = content?.(row) ?? row.text;
    const value = line.createSpan({ text });
    if (text !== row.text) value.addClass("yue-o-changed");
    manual?.(row, line, value);
  }, Math.max(0, rows.findIndex((row) => row.id === anchor)));
}

type Tab = "source" | Product;

export class OrganizeView {
  private tab: Tab;
  private anchor?: number;
  private through?: number;
  private backTo?: Product;
  private proofFull = false;
  private saving = false;
  // Keep unconfirmed typing in this review only, never send it or silently promote it.
  private readonly pending = new Map<number | string, string>();
  private focusEdit?: number | string;
  private get app() { return this.host.plugin.app; }

  constructor(private host: Studio, private root: HTMLElement, private job: OrganizeJob,
    private home: () => void, private discard: (bar: HTMLElement) => void, private resume: () => void) {
    this.tab = !job.legacy && job.studyReady && (!job.saved.study || !job.ready("proof")) ? "study" :
      job.ready("proof") && !job.saved.proof ? "proof" : job.studyReady ? "study" : "proof";
  }

  private checkTyping(key?: number | string): boolean {
    const first = this.pending.keys().next();
    const next = key ?? (first.done ? undefined : first.value);
    if (next === undefined || !this.pending.has(next)) return true;
    new Notice("还有未采用的手改。请先点「采用手改」或「放弃输入」。");
    this.focusEdit = next;
    if (typeof next === "number") {
      this.tab = "proof";
      this.proofFull = true;
      this.anchor = next;
    } else this.tab = "study";
    this.open();
    this.focusEdit = undefined;
    return false;
  }

  private manualField(group: HTMLDetailsElement, key: number | string, label: string,
    current: () => string, risk: (value: string) => string, apply: (value: string) => void): () => void {
    const paragraph = typeof key === "string";
    const limit = paragraph ? MAX_PARAGRAPH : 620;
    const input = group.createEl("textarea", { attr: { "aria-label": label, rows: paragraph ? 3 : 2 } });
    const reminder = hint(group);
    reminder.setAttr("aria-live", "polite");
    reminder.addClass("yue-o-warning");
    const submit = button(group, "采用手改", "", () => {
      // Keep the typed text available to retry if local progress cannot be written.
      apply(input.value.trim());
      this.pending.delete(key);
      group.open = false;
      refresh();
    }, "yue-link");
    const cancel = button(group, "放弃输入", "", () => {
      this.pending.delete(key);
      refresh();
    }, "yue-link");
    const update = (): void => {
      const text = input.value.trim();
      const dirty = this.pending.has(key);
      const valid = validLine(text, limit);
      submit.disabled = !valid;
      cancel.hidden = !dirty;
      const reason = !text ? "请填写正文" : text.length > limit ? "已输入 " + text.length + " 字，上限 " + limit + " 字，内容未截断" :
        !valid ? "请去掉换行或控制字符" : risk(text);
      const status = dirty ? "未采用，关闭面板前请确认" : "";
      reminder.setText([reason, status].filter(Boolean).join(" · "));
    };
    const refresh = (): void => {
      input.value = this.pending.get(key) ?? current();
      if (this.pending.has(key)) group.open = true;
      update();
    };
    input.addEventListener("input", () => {
      if (input.value === current()) this.pending.delete(key);
      else this.pending.set(key, input.value);
      update();
    });
    refresh();
    if (this.focusEdit === key) input.ownerDocument.defaultView?.requestAnimationFrame(() => {
      if (input.isConnected) { input.scrollIntoView({ block: "center" }); input.focus(); }
    });
    return refresh;
  }

  private header(): void {
    this.root.empty();
    if (this.root.parentElement && !this.root.hidden) this.root.parentElement.scrollTop = 0;
    const { source, options } = this.job;
    const title = this.root.createDiv({ cls: "yue-row yue-o-heading" });
    const group = title.createDiv({ cls: "yue-fill" });
    group.createEl("strong", { text: source.path.split("/").pop()!.replace(/\.md$/i, "") }).title = source.path;
    hint(group, describeScope(source));
    button(title, "打开原稿", "arrow-up-right", async () => {
      if (this.checkTyping()) await this.host.openNote(source.path);
    }, "yue-link");
    const tabs = this.root.createDiv({ cls: "yue-row yue-o-bar" });
    const choices: Partial<Record<Tab, string>> = { source: source.kind === "转写" ? "原始转写" : "原文" };
    if (options.proof && this.job.ready("proof")) choices.proof = PRODUCTS.proof;
    if (options.study && this.job.studyReady) choices.study = PRODUCTS.study;
    switcher<Tab>(tabs, choices as Record<Tab, string>, this.tab, (tab) => {
      this.anchor = undefined;
      this.through = undefined;
      this.backTo = undefined;
      this.tab = tab;
      this.open();
    });
  }

  open(): void {
    this.header();
    const { job, root } = this;
    if (this.tab === "source") {
      const bar = root.createDiv({ cls: "yue-row yue-o-bar" });
      const last = this.backTo;
      if (last) button(bar, "返回" + PRODUCTS[last], "arrow-left", () => {
        this.tab = last;
        this.backTo = undefined;
        this.open();
      }, "yue-link");
      hint(bar, "点行号在原笔记中定位。");
      originalList(root, job.source.fragments, false, this.anchor, (row) => this.visit(row), undefined, undefined, this.through);
    } else {
      const product = this.tab;
      const info = root.createDiv({ cls: "yue-row yue-o-info" });
      const detail = hint(info);
      detail.addClass("yue-fill");
      const file = job.saved[product];
      if (file) {
        detail.setText("已另存 · " + file.split("/").pop());
        button(info, "打开成稿", "arrow-up-right", async () => {
          if (this.checkTyping()) await this.host.openNote(file);
        }, "yue-link");
      } else {
        button(info, "预览并另存", "file-plus", async () => {
          if (!this.checkTyping()) return;
          const draft = await previewDraft(this.app, job, product);
          if (info.isConnected && this.host.active() && this.checkTyping()) this.preview(draft);
        }, "yue-primary");
      }
      if (product === "proof") this.proof(detail);
      else if (job.legacy) this.study(detail);
      else this.article(detail);
    }
    const bar = root.createDiv({ cls: "yue-row yue-o-foot" });
    if (!job.complete) {
      hint(bar, "学习笔记已完成，校订已暂停。").addClass("yue-fill");
      button(bar, "回到校订进度", "arrow-right", () => { if (this.checkTyping()) this.resume(); }, "yue-link");
    } else if (job.finished) {
      hint(bar, "成稿已保存，原稿未修改。").addClass("yue-fill");
      button(bar, "整理下一篇", "arrow-right", () => {
        this.host.plugin.organizeProgress.write(null);
        this.home();
      }, "yue-link");
    } else {
      hint(bar, "采用手改后才会暂存。提醒供核对，最终用词由你决定。").addClass("yue-fill");
      this.discard(bar);
    }
  }

  private async visit(row: Fragment): Promise<void> {
    if (!this.checkTyping()) return;
    const href = sourceHref(this.app.vault.getName(), this.job.source, row);
    const params: Record<string, string> = {};
    new URL(href).searchParams.forEach((value, key) => { params[key] = value; });
    await openCitation(this.app, params);
    this.host.close();
  }

  private link(parent: HTMLElement, row: Fragment, last = row): void {
    button(parent, spanLabel(row, last), "", () => {
      this.anchor = row.id;
      this.through = last.id;
      this.backTo = this.tab === "source" ? undefined : this.tab;
      this.tab = "source";
      this.open();
    }, "yue-link").title = "查看原句 · " + row.text.slice(0, 75);
  }

  private proof(detail: HTMLElement): void {
    const { job, root } = this;
    const readOnly = !!job.saved.proof;
    const count = (): void => {
      if (readOnly) return;
      const edits = job.changes.length;
      detail.setText(job.comparisons.length ? "待核对 " + job.pending + " 处 · 已改 " + edits + " 处 · 未选的保留原文" :
        "没有模型建议 · 已手改 " + edits + " 处 · 可逐句核对");
    };
    count();
    if (job.source.unmatched) hint(root, job.source.unmatched + " 条线索无法唯一定位，请在原稿中核对。").addClass("yue-o-warning");
    if (job.comparisons.length) {
      button(root, this.proofFull ? "逐项核对" : "查看校订全文", "align-left", () => {
        this.proofFull = !this.proofFull;
        this.open();
      }, "yue-link");
    }
    if (this.proofFull || !job.comparisons.length) {
      originalList(root, job.source.fragments, false, this.anchor, (row) => this.visit(row),
        (row) => job.decisions.get(row.id) ?? row.text, readOnly ? undefined : (row, line, value) => {
          const edit = line.createEl("details", { cls: "yue-o-manual" });
          const summary = edit.createEl("summary");
          const current = (): string => job.decisions.get(row.id) ?? row.text;
          const update = (): void => {
            const byHand = job.decisionOrigins.get(row.id) === "manual";
            summary.setText(byHand ? "手改优先 · 编辑" : "手改");
            reset.setText(byHand ? "撤回手改" : "恢复原句");
            reset.hidden = !job.decisions.has(row.id);
            value.setText(current());
            value.toggleClass("yue-o-changed", current() !== row.text);
          };
          const refresh = this.manualField(edit, row.id, "调整全文 " + locate(row), current,
            (text) => editRisk(row.text, text, job.options), (text) => {
              job.decide(row.id, text);
              update();
              count();
            });
          const reset = button(edit, "", "", () => {
            if (!this.checkTyping(row.id)) return;
            job.decide(row.id);
            update();
            refresh();
            edit.open = false;
            count();
          }, "yue-link");
          update();
        });
      return;
    }
    const active = Math.max(0, job.comparisons.findIndex(({ row }) => row.id === this.anchor));
    pageList(root, job.comparisons, (list, item) => this.comparison(list, item, count), active, 15);
  }

  private comparison(list: HTMLElement, item: Comparison, count: () => void): void {
    const { job } = this;
    const { row, proposals, uncertain } = item;
    const article = list.createEl("article", { cls: "yue-o-comparison" });
    const header = article.createDiv({ cls: "yue-row yue-o-bar" });
    this.link(header, row);
    if (uncertain) hint(header, row.spoken ? "字幕与语音不同" : "待核实").addClass("yue-o-warning");
    const state = hint(header);
    state.addClass("yue-o-state");
    const buttons = new Map<HTMLButtonElement, string>();
    const change = (text?: string, origin: DecisionOrigin = "manual"): void => {
      if ((origin === "choice" || text === undefined) && !this.checkTyping(row.id)) return;
      job.decide(row.id, text, origin);
      manual.open = false;
      reflect();
      count();
    };
    const show = (label: string, value: string, risk: string): void => {
      const line = article.createDiv({ cls: "yue-o-proposal" });
      hint(line, label);
      const text = line.createDiv();
      if (value === row.text) text.setText(value);
      else emphasize(text, value, row.text);
      if (!job.saved.proof && validLine(value)) {
        const pick = button(line, value === row.text ? "保留原句" : risk ? "仍然采纳" : "采纳",
          "", () => change(value, "choice"), "yue-link");
        buttons.set(pick, value);
      }
      if (risk) hint(line, "提醒 · " + risk).addClass("yue-o-warning");
    };
    show(row.spoken ? "字幕" : "原句", row.text, "");
    for (const proposal of proposals) show(proposal.label, proposal.text, proposal.risk);
    const manual = article.createEl("details");
    manual.createEl("summary", { text: "手动校订" });
    const refresh = this.manualField(manual, row.id, "手动校订 " + locate(row),
      () => job.decisions.get(row.id) ?? row.text, (text) => editRisk(row.text, text, job.options),
      (text) => change(text));
    manual.hidden = !!job.saved.proof;
    const reset = button(header, "撤回", "undo", () => change(), "yue-link");
    const final = article.createDiv({ cls: "yue-o-selected" });
    const reflect = (): void => {
      const text = job.decisions.get(row.id);
      const byHand = job.decisionOrigins.get(row.id) === "manual";
      buttons.forEach((value, btn) => {
        btn.setAttr("aria-pressed", String(!byHand && value === text));
        btn.disabled = byHand;
        btn.title = byHand ? "手改优先，先撤回手改才能换用建议" : "";
      });
      const badge = header.querySelector<HTMLElement>(".yue-o-warning");
      if (badge) badge.hidden = text !== undefined;
      state.setText(text === undefined ? (job.saved.proof ? "沿用原文" : "未选择") :
        byHand ? "手改优先" : text === row.text ? "已保留" : "已采纳");
      reset.setText(byHand ? "撤回手改" : "撤回");
      reset.hidden = !!job.saved.proof || text === undefined;
      refresh();
      final.hidden = !text || text === row.text;
      final.setText("校订后　" + (text || ""));
    };
    reflect();
  }

  private article(detail: HTMLElement): void {
    const { job, root } = this;
    const points = job.themes.flatMap((theme) => job.ordered(theme, !job.saved.study)
      .map((point) => ({ title: theme.title, point, key: pointKey(theme.title, point) })));
    const count = (): void => {
      if (job.saved.study) return;
      const active = points.filter((p) => !job.hidden.has(p.key));
      const checks = active.filter(({ point, key }) => job.articleText(key, point).warning).length;
      const total = active.length - checks;
      detail.setText("正文 " + total + " 段" + (checks ? " · " + checks + " 段待确认，未选只附出处和摘录" : " · 点出处核对原文"));
      detail.parentElement?.querySelector("button")?.toggleAttribute("disabled", !total);
    };
    count();
    const active = Math.max(0, points.findIndex(({ point, key }) =>
      this.focusEdit !== undefined ? key === this.focusEdit : point.ids.includes(this.anchor || 0)));
    pageList(root, points, (list, item, i) => {
      const { title, point, key } = item;
      if (points[i - 1]?.title !== title || !list.children.length) {
        list.createEl("h3", { text: title, cls: "yue-o-section" });
      }
      const line = list.createEl("article", { cls: "yue-o-paragraph" });
      const note = hint(line);
      const body = line.createEl("p");
      const edits = job.handCorrections(point);
      if (edits.length && !job.saved.study) {
        const evidence = line.createDiv({ cls: "yue-o-selected" });
        for (const row of edits) hint(evidence, "校订稿手改　" + row.text + " → " + job.decisions.get(row.id)!);
      }
      const tools = line.createDiv({ cls: "yue-row yue-o-citations" });
      if (job.saved.study) {
        const value = job.articleText(key, point);
        note.setText(value.warning ? "未采纳 · 成稿只附摘录和出处" : value.manual ? "已手改" : "");
        body.setText(value.warning ? "" : value.text);
        hint(tools, job.labels.get(key) ?? point.kind).toggleClass("yue-o-warning", point.kind === "待核实");
      } else {
        const select = tools.createEl("select", { cls: "dropdown yue-o-classify",
          attr: { "aria-label": "修改要点分类 " + (i + 1) } });
        for (const kind of KINDS) select.createEl("option", { text: kind, value: kind });
        select.value = job.labels.get(key) ?? point.kind;
        const mark = (): void => select.toggleClass("yue-o-warning", select.value === "待核实");
        mark();
        select.addEventListener("change", () => {
          try {
            const next = KINDS.find((k) => k === select.value);
            job.classify(key, next === point.kind ? undefined : next);
            mark();
            count();
          } catch {
            select.value = job.labels.get(key) ?? point.kind;
            mark();
            new Notice("分类未能暂存，请检查本机可用空间。");
          }
        });
      }
      for (const span of spans(job.source.fragments, point.ids)) this.link(tools, span.first, span.last);
      if (!job.saved.study) {
        tools.createSpan({ cls: "yue-fill" });
        const update = (apply: () => void): void => {
          if (!this.checkTyping(key)) return;
          apply();
          reflect();
          count();
        };
        const accept = button(tools, "仍然采纳", "", () => update(() => job.reviewParagraph(key, null)), "yue-link");
        const reset = button(tools, "撤回", "", () => update(() => job.reviewParagraph(key)), "yue-link");
        const skip = button(tools, "", "", () => update(() => job.hide(key, !job.hidden.has(key))), "yue-link");
        const editor = line.createEl("details", { cls: "yue-o-rewrite" });
        editor.createEl("summary", { text: "手动校订此段" });
        const current = (): string => job.articleText(key, point).text;
        const evidence = point.ids.map((id) => job.decisions.get(id) ?? job.source.fragments[id - 1]!.text).join("");
        const refresh = this.manualField(editor, key, "手改段落 " + (i + 1), current,
          (text) => text === current() ? "" : proseRisk(text, evidence), (text) => {
            job.reviewParagraph(key, text);
            reflect();
            count();
          });
        const reflect = (): void => {
          const hidden = job.hidden.has(key);
          const { text, warning, manual } = job.articleText(key, point);
          note.toggleClass("yue-o-warning", !!warning);
          note.setText(warning ? "提醒 · " + warning : manual ? "手改优先" : job.paragraphs.has(key) ? "已采纳" : "");
          note.hidden = !note.textContent;
          body.setText(text);
          refresh();
          accept.hidden = !warning || hidden;
          reset.hidden = !job.paragraphs.has(key) || hidden;
          reset.setText(manual ? "撤回手改" : "撤回采纳");
          editor.hidden = hidden;
          line.toggleClass("is-ignored", hidden);
          skip.setText(hidden ? "恢复" : "略过");
        };
        reflect();
      }
    }, active, 30);
    if (job.gaps.length) {
      const group = root.createEl("details", { cls: "yue-o-details" });
      group.createEl("summary", { text: "核对未引用的条件、例外或疑问 · " + job.gaps.length + " 处" });
      group.addEventListener("toggle", () => {
        if (group.open && group.childElementCount === 1) originalList(group, job.gaps, false, undefined, (row) => this.visit(row));
      });
    }
  }

  private study(detail: HTMLElement): void {
    const { job, root } = this;
    const points = job.themes.flatMap((theme) => job.ordered(theme, !job.saved.study)
      .map((point) => ({ title: theme.title, point })));
    const count = (): void => {
      if (job.saved.study) return;
      detail.setText(job.themes.length + " 个主题 · 保留 " + (points.length - job.hidden.size) + " 条 · 点击出处核对原句");
    };
    count();
    const active = Math.max(0, points.findIndex(({ point }) => point.ids.includes(this.anchor || 0)));
    pageList(root, points, (list, item, i) => {
      const { title, point } = item;
      if (points[i - 1]?.title !== title || !list.children.length) {
        list.createEl("h3", { text: title, cls: "yue-o-theme" });
      }
      const line = list.createEl("article", { cls: "yue-o-point" });
      const key = pointKey(title, point);
      const label = roles(point, job.labels.get(key));
      if (job.saved.study) line.createEl("strong", { text: label });
      else {
        const select = line.createEl("select", { cls: "dropdown yue-o-classify",
          attr: { "aria-label": "修改要点分类 " + (i + 1) } });
        select.createEl("option", { value: "", text: roles(point) });
        for (const kind of KINDS) {
          if (kind !== roles(point)) select.createEl("option", { text: kind, value: kind });
        }
        select.value = job.labels.get(key) ?? "";
        const mark = (): void => select.toggleClass("yue-o-warning", (select.value || point.kind) === "待核实");
        mark();
        select.addEventListener("change", () => {
          try { job.classify(key, KINDS.find((kind) => kind === select.value)); mark(); }
          catch {
            select.value = job.labels.get(key) ?? "";
            mark();
            new Notice("分类未能暂存，请检查本机可用空间。");
          }
        });
      }
      const body = line.createDiv();
      const rows = point.ids.map((id) => job.source.fragments[id - 1]!);
      body.createDiv({ text: rows.map((row) => row.text).join(" ") });
      const refs = body.createDiv({ cls: "yue-row yue-o-bar" });
      for (const row of rows) this.link(refs, row);
      if (point.local) hint(refs, "本机提示");
      if (job.saved.study) { line.hidden = job.hidden.has(key); return; }
      const toggle = button(line, "", "", () => {
        job.hide(key, !job.hidden.has(key));
        reflect();
        count();
      }, "yue-link");
      const reflect = (): void => {
        const hidden = job.hidden.has(key);
        line.toggleClass("is-ignored", hidden);
        toggle.setText(hidden ? "恢复" : "略过");
      };
      reflect();
    }, active, 35);
    hint(root, "按原句摘录。本机会提示可能遗漏的条件或例外。分类可调整，保存前请核对。");
  }

  private preview(draft: Draft): void {
    const { root, job } = this;
    root.empty();
    const top = root.createDiv({ cls: "yue-row yue-o-heading" });
    button(top, "返回核对", "arrow-left", () => { if (!this.saving) this.open(); }, "yue-link");
    top.createEl("strong", { text: PRODUCTS[draft.product] + (draft.previous ? " · 比较版本" : " · 保存预览") });
    if (draft.previous) {
      hint(root, "对照　" + draft.previous);
      if (!draft.changes.length) hint(root, "与旧稿内容相同，无需重复保存。");
      else {
        hint(root, "旧稿中的手写补充不会自动并入新稿。旧文件会完整保留。").addClass("yue-o-warning");
        pageList(root, draft.changes, (list, change) => {
          const line = list.createDiv({ cls: "yue-o-line is-" + change.type });
          hint(line, (change.type === "old" ? "旧稿 " : "新稿 ") + change.line + " 行");
          line.createSpan({ text: compact(change.text) || "（空行）" });
        });
      }
    }
    if (draft.product === "study" && job.options.proof && !job.saved.proof) {
      hint(root, "之后的校订不会改写这份笔记。要对照手改，请先核对忠实校订稿。");
    }
    const group = root.createEl("details", { cls: "yue-o-details" });
    group.createEl("summary", { text: "新稿全文" });
    group.open = !draft.previous;
    const body = draft.body.split("\n").slice(4).filter((line) => line.trim());
    pageList(group, body, (list, text) => list.createDiv({ text: compact(text), cls: "yue-o-plain" }));
    const bar = root.createDiv({ cls: "yue-row yue-actions" });
    const remain = draft.product === "proof" && job.pending ? job.pending + " 处沿用原句。 " : "";
    hint(bar, remain + "保存至「探知整理」，原稿不变。").addClass("yue-fill");
    const save = button(bar, draft.previous ? "另存新版本" : "保存" + PRODUCTS[draft.product], "", async () => {
      if (this.saving) return;
      this.saving = save.disabled = true;
      try {
        const file = await saveDraft(this.app, job, draft);
        new Notice("已另存到「探知整理」 · " + file.basename, 2400);
        if (job.finished) this.host.plugin.organizeProgress.write(null);
        if (this.host.active()) {
          if (job.ready("proof") && !job.saved.proof) this.tab = "proof";
          else if (job.options.study && !job.saved.study) this.tab = "study";
          this.open();
        }
      } finally { this.saving = save.disabled = false; }
    }, "yue-primary");
    save.disabled = !!draft.previous && !draft.changes.length;
  }
}

function compact(line: string): string {
  return line.replace(/\[([^\]]+)\]\(obsidian:\/\/source-scout-locate\?[^)]*\)/g, "〔$1〕");
}
