import { MarkdownRenderChild, MarkdownView, Notice, TFile, TFolder, type App, type MarkdownPostProcessorContext } from "obsidian";
import { literal } from "./markdown";
import { createDocument } from "./note-writer";
import { pointKey, roles } from "./organize-logic";
import { PRODUCTS, verifySource, type OrganizeJob, type Product } from "./organize-job";
import { describeScope, fingerprint, locate, normalized, spanLabel, spans, type Fragment, type Source } from "./organize-source";
import { isRecord, safePathSegment } from "./utils";

export const LOCATE = "source-scout-locate";
function safeText(s: string): string {
  return literal(s).replace(/&/g, "&amp;").replace(/([:%=])/g, "\\$1").replace(/^-{3,}$/, "\\$&");
}

function nameOf(path: string): string {
  return path.split("/").pop()!.replace(/\.md$/i, "");
}

function destination(source: Source): string {
  const key = fingerprint(JSON.stringify([source.path, source.range])).slice(0, 10);
  return "探知整理/" + safePathSegment(nameOf(source.path), "原稿", 40) + " · " + key;
}

function titleOf(source: Source, product: Product): string {
  return PRODUCTS[product] + " · " + safePathSegment(nameOf(source.path), "原稿", 50);
}

// Only inspect names in this source's own folder, never a full-vault search.
export function versions(app: App, source: Source, kind: Product): TFile[] {
  const folder = app.vault.getAbstractFileByPath(destination(source));
  if (!(folder instanceof TFolder)) return [];
  const prefix = PRODUCTS[kind] + " · ";
  return folder.children.filter((entry): entry is TFile =>
    entry instanceof TFile && entry.path.endsWith(".md") && entry.basename.startsWith(prefix))
    .sort((a, b) => b.stat.mtime - a.stat.mtime || b.path.localeCompare(a.path, undefined, { numeric: true }));
}

export function sourceHref(vault: string, source: Source, row: Fragment, last = row): string {
  const params = new URLSearchParams({ vault, path: source.path, digest: source.digest,
    line: String(row.line), from: String(row.ch), to: String(last.end) });
  if (last.line !== row.line) params.set("through", String(last.line));
  return "obsidian://" + LOCATE + "?" + params.toString().replace(/\+/g, "%20");
}

export async function openCitation(app: App, params: Record<string, string>): Promise<void> {
  const path = params.path;
  const invalid = new Error("出处不匹配或原稿已有变化。请通过稿首的原稿链接核对。");
  if (!path || !path.endsWith(".md") || path.includes("\\") || path.split("/").some((p) => !p || p.startsWith(".")) ||
    app.vault.getName() !== params.vault || !/^[a-f0-9]{64}$/.test(params.digest || "")) throw invalid;
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile) || file.path !== path) throw invalid;
  const raw = normalized(await app.vault.read(file));
  if (fingerprint(raw) !== params.digest) throw invalid;
  const line = Number(params.line), from = Number(params.from), to = Number(params.to);
  const through = params.through === undefined ? line : Number(params.through);
  const lines = raw.split("\n");
  if (![line, from, to, through].every(Number.isSafeInteger) || line < 0 || through < line || through >= lines.length ||
    from < 0 || from >= lines[line]!.length || to < 1 || to > lines[through]!.length || (line === through && from >= to)) throw invalid;
  const leaf = app.workspace.getLeaf(false);
  await leaf.openFile(file, { active: true, state: { mode: "source" }, eState: { line } });
  if (!(leaf.view instanceof MarkdownView) || leaf.view.file?.path !== path) return;
  const editor = leaf.view.editor;
  if (normalized(editor.getValue()) !== raw) throw invalid;
  const range = { from: { line, ch: from }, to: { line: through, ch: to } };
  editor.setSelection(range.from, range.to);
  editor.scrollIntoView(range, true);
}

/** Handle generated links inside the current vault. Reading view needs no OS protocol handoff. */
export function bindCitations(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
  const front: unknown = ctx.frontmatter;
  if (!isRecord(front) || (front.type !== "source-scout-proof" && front.type !== "source-scout-study")) return;
  const anchors = el.querySelectorAll<HTMLAnchorElement>('a[href^="obsidian://' + LOCATE + '?"]');
  if (!anchors.length) return;
  const child = new MarkdownRenderChild(el);
  ctx.addChild(child);
  for (const anchor of Array.from(anchors)) {
    child.registerDomEvent(anchor, "click", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const params: Record<string, string> = {};
      new URL(anchor.href).searchParams.forEach((value, key) => { params[key] = value; });
      void openCitation(app, params).catch(() => new Notice("无法精确定位。请从稿首的原稿链接核对。"));
    }, { capture: true });
  }
}

function bodyOf(app: App, file: TFile, target: string, job: OrganizeJob, product: Product): string {
  const { source, decisions, comparisons } = job;
  const rows = source.fragments;
  const label = PRODUCTS[product];
  const title = safeText(nameOf(file.path));
  const link = app.fileManager.generateMarkdownLink(file, target);
  const citation = (row: Fragment): string => "[" + locate(row) + "](" + sourceHref(app.vault.getName(), source, row) + ")";
  const lines = ["---", "type: source-scout-" + product, "---", "",
    "# " + title + " · " + label, "", "原稿　" + link, "", describeScope(source), ""];
  if (product === "proof") {
    const changed = job.changes;
    lines.push("## 文案", "");
    let last = -1;
    for (const row of rows) {
      const text = safeText(decisions.get(row.id) ?? row.text);
      if (last === row.line) {
        lines[lines.length - 1] = lines[lines.length - 1]!.slice(0, -2) + text + "  ";
        continue;
      }
      if (last >= 0 && row.line > last + 1) lines.push("");
      lines.push((row.time ? "`" + row.time + "` " : "") + text + "  ");
      last = row.line;
    }
    if (changed.length) {
      lines.push("", "## 采纳的修改", "");
      for (const row of changed) {
        const byHand = job.decisionOrigins.get(row.id) === "manual";
        lines.push("- " + citation(row) + (byHand ? "　手改　" : "　") + safeText(row.text) + " → " + safeText(decisions.get(row.id)!));
      }
    }
    const open = comparisons.filter(({ row, uncertain }) => uncertain && !decisions.has(row.id));
    if (open.length || source.unmatched) {
      lines.push("", "## 待核实", "");
      for (const { row } of open) {
        lines.push("- " + citation(row) + "　" + safeText(row.text) + (row.spoken ? "　语音　" + safeText(row.spoken) : ""));
      }
      if (source.unmatched) lines.push("- " + source.unmatched + " 处校对线索未能唯一定位，请对照原稿。");
    }
  } else if (!job.legacy) {
    let paragraphs = 0;
    const pending: string[] = [];
    for (const theme of job.themes) {
      const active = job.ordered(theme, false);
      if (!active.length) continue;
      const content: string[] = [];
      for (const point of active) {
        const refs = spans(rows, point.ids).map(({ first, last }) =>
          "[" + spanLabel(first, last) + "](" + sourceHref(app.vault.getName(), source, first, last) + ")");
        const key = pointKey(theme.title, point);
        const label = job.labels.get(key);
        const kind = roles(point, label);
        const { text, warning } = job.articleText(key, point);
        if (warning) {
          const evidence = point.ids.map((id) => job.decisionOrigins.get(id) === "manual" ?
            decisions.get(id)! : rows[id - 1]!.text).join(" ");
          const excerpt = Array.from(evidence);
          pending.push("> - " + warning + " · " + safeText(excerpt.slice(0, 80).join("")) +
            (excerpt.length > 80 ? "…" : "") + "　" + refs.join(" · "));
          continue;
        }
        const lead = kind === "待核实" || label ? "**" + kind + "**　" : "";
        content.push(lead + safeText(text) + "　" + refs.join(" · "), "");
        paragraphs++;
      }
      if (content.length) lines.push("## " + safeText(theme.title), "", ...content);
    }
    if (!paragraphs) throw new Error("请至少保留一段正文。提醒处可选「仍然采纳」或「采用手改」。");
    if (pending.length) lines.push("> [!question]- 待核实 · " + pending.length + " 段未采纳，仅列依据", ...pending, "");
    if (job.gaps.length) lines.push("> 另有 " + job.gaps.length + " 处条件、例外或疑问未被直接引用，请结合原稿核对。", "");
    if (source.unmatched) lines.push("另有 " + source.unmatched + " 处校对线索未能唯一定位，请核对原稿。");
  } else {
    lines.push("> 观点取自原句。未列出的条件或例外需要回看原稿。", "");
    let count = 0;
    for (const theme of job.themes) {
      const active = job.ordered(theme, false);
      if (!active.length) continue;
      count += active.length;
      lines.push("## " + safeText(theme.title), "");
      for (const point of active) {
        const kind = roles(point, job.labels.get(pointKey(theme.title, point)));
        const refs = point.ids.map((id) => rows[id - 1]!);
        lines.push("- **" + kind + "**　" + refs.map((row) => safeText(row.text)).join(" ") +
          "　" + refs.map(citation).join(" · "));
      }
      lines.push("");
    }
    if (!count) throw new Error("请至少保留一条有出处的要点。");
    if (source.unmatched) lines.push("另有 " + source.unmatched + " 处校对线索未能唯一定位，请核对原稿。");
  }
  return lines.join("\n") + "\n";
}

export interface Change { type: "old" | "new"; line: number; text: string }

// Anchor identical lines in order. A moved line is shown on both sides, never silently dropped.
export function differences(old: string, next: string): Change[] {
  const before = normalized(old).split("\n"), after = normalized(next).split("\n");
  const changes: Change[] = [];
  const indexes = new Map<string, number[]>();
  for (let i = after.length - 1; i >= 0; i--) {
    const row = after[i]!;
    if (!indexes.has(row)) indexes.set(row, []);
    indexes.get(row)!.push(i);
  }
  let cursor = 0;
  const advance = (position: number): void => {
    while (cursor < position) changes.push({ type: "new", line: cursor + 1, text: after[cursor++]! });
  };
  for (let i = 0; i < before.length; i++) {
    const row = before[i]!;
    const matches = indexes.get(row) || [];
    while (matches.length && matches[matches.length - 1]! < cursor) matches.pop();
    const match = matches.pop();
    if (match == null) changes.push({ type: "old", line: i + 1, text: row });
    else { advance(match); cursor++; }
  }
  advance(after.length);
  return changes;
}

export interface Draft {
  product: Product;
  body: string;
  previous?: string;
  digest?: string;
  changes: Change[];
}

export async function previewDraft(app: App, job: OrganizeJob, product: Product): Promise<Draft> {
  if (!job.ready(product) || job.saved[product]) throw new Error("请检查此稿是否已生成或已保存。");
  const file = await verifySource(app, job.source);
  const previous = versions(app, job.source, product)[0];
  const target = destination(job.source) + "/" + titleOf(job.source, product) + ".md";
  const body = bodyOf(app, file, target, job, product);
  if (!previous) return { product, body, changes: [] };
  const current = await app.vault.read(previous);
  return { product, body, previous: previous.path, digest: fingerprint(current), changes: differences(current, body) };
}

export async function saveDraft(app: App, job: OrganizeJob, preview: Draft): Promise<TFile> {
  const { product } = preview;
  const fresh = await previewDraft(app, job, product);
  if (fresh.previous !== preview.previous || fresh.digest !== preview.digest || fresh.body !== preview.body) {
    throw new Error("原稿、改动或旧稿已经变化。请重新预览差异。");
  }
  const folder = destination(job.source);
  const title = titleOf(job.source, product);
  const result = await createDocument(app, folder, title, () => fresh.body);
  job.markSaved(product, result.path);
  return result;
}
