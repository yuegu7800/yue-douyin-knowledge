import { TFile, type App } from "obsidian";
import { literal, plain, singleLine } from "./markdown";
import { createDocument } from "./note-writer";
import { validId, yamlString } from "./utils";

export interface ReviewRow {
  line: number;
  time: string;
  caption: string;
  spoken: string;
  value: string;
}

export interface ReviewDraft {
  original: string;
  path: string;
  title: string;
  lines: { time: string; text: string }[];
  rows: ReviewRow[];
  skipped: number;
}

function unmark(value: string): string {
  // Only strip the single pair of emphasis markers produced by markDifference.
  return plain(value.trim().replace(/^([^=]*)==([^=]+)==([^=]*)$/, "$1$2$3"));
}

/** Link each suggestion to one exact source line. A repeated untimed
 * caption, or text edited after import, is never a safe match. */
export function prepareReview(path: string, original: string): ReviewDraft {
  const content = original.replace(/\r\n?/g, "\n");
  const title = plain(content.match(/^# (.+)$/m)?.[1]?.trim() || "") || "视频文案";
  const notes = content.split(/^## 校对线索[ \t]*$/m)[1]?.split(/^## /m)[0] || "";
  const body = content.split(/^## 文案[ \t]*$/m)[1]?.split(/^## /m)[0]?.trim() || "";
  const lines = body.split("\n").map((line) => {
    const stamp = line.match(/^`((?:\d+:)?\d{2}:\d{2}(?:\.\d{1,3})?)`[ \t]+/);
    return { time: stamp?.[1] || "", text: plain(line.slice(stamp?.[0].length || 0).trim()) };
  });
  const timed = lines.some((line) => line.time);
  const rows: ReviewRow[] = [];
  const used = new Set<number>();
  const blocks = notes.split(/^> \[!question\] /m).slice(1);
  for (const block of blocks) {
    const match = block.match(/^((?:\d+:)?\d{2}:\d{2}(?:\.\d{1,3})?) · 请核对原片\n> 字幕\u3000(.+)\n> 语音\u3000(.+)/);
    if (!match) continue;
    const time = match[1]!;
    const caption = unmark(match[2]!);
    const spoken = unmark(match[3]!);
    const matches = lines.reduce<number[]>((found, row, index) => {
      if ((!timed || row.time === time) && singleLine(row.text) === caption) found.push(index);
      return found;
    }, []);
    const line = matches[0];
    if (line == null || matches.length !== 1 || used.has(line) || !caption || !spoken) continue;
    used.add(line);
    rows.push({ line, time, caption, spoken, value: caption });
  }
  return { path, original, title, lines, rows, skipped: blocks.length - rows.length };
}

export function reviewBody(draft: ReviewDraft, link: string, date: string, id?: string): string {
  const changed = draft.rows.filter((row) => row.value.trim() !== row.caption);
  if (!changed.length) throw new Error("还没有改动，原文仍在来源笔记中。");
  const edits = new Map<number, string>();
  for (const row of changed) {
    const text = singleLine(row.value);
    if (!text || singleLine(draft.lines[row.line]?.text || "") !== row.caption) {
      throw new Error("请检查校对文字，每处须保留内容。");
    }
    edits.set(row.line, text);
  }
  const transcript = draft.lines.map((row, index) => {
    const prefix = row.time ? "`" + row.time + "` " : "";
    const text = edits.get(index) ?? row.text;
    return text ? prefix + literal(text) + "  " : "";
  });
  return [
    "---", "type: yue-excerpt", "transcript_source: reviewed",
    ...(validId(id) ? ["source_douyin_id: " + yamlString(id!)] : []),
    "imported_at: " + yamlString(date), "tags: [knowledge, 校对稿]", "cssclasses: [yue-transcript]", "---", "",
    "# 校对 · " + literal(draft.title), "", "原始记录　" + link, "",
    "## 文案", "", ...transcript, "", "## 修改记录", "",
    ...changed.map((row) => "- `" + row.time + "` " + literal(row.caption) + " → " + literal(singleLine(row.value))), "",
  ].join("\n");
}

export async function saveReview(app: App, draft: ReviewDraft, folder: string): Promise<TFile> {
  const source = app.vault.getAbstractFileByPath(draft.path);
  if (!(source instanceof TFile) || await app.vault.read(source) !== draft.original) {
    throw new Error("原文已变化，请重新打开校对。旧笔记没有被改动。");
  }
  const id = validId(app.metadataCache.getFileCache(source)?.frontmatter?.douyin_id);
  return createDocument(app, folder + "/校对", "校对 · " + draft.title, (target) =>
    reviewBody(draft, app.fileManager.generateMarkdownLink(source, target, "#文案"), new Date().toISOString(), id));
}
