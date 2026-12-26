import { createHash } from "node:crypto";
import { plain, singleLine } from "./markdown";
import { prepareReview } from "./proofread";
import { transcriptTimes } from "./timestamps";

export interface Range { from: number; to: number }
export interface Fragment {
  id: number;
  line: number;
  ch: number;
  end: number;
  text: string;
  heading?: boolean;
  time?: string;
  spoken?: string;
}
export interface Source {
  path: string;
  digest: string;
  range?: Range;
  kind: "转写" | "正文" | "选区";
  fragments: Fragment[];
  unmatched: number;
  evidence?: "captions" | "speech";
}

export function fingerprint(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

export function normalized(raw: string): string { return raw.replace(/\r\n?/g, "\n"); }

export function locate(row: Fragment): string {
  return (row.time ? row.time + " · " : "") + "第 " + (row.line + 1) + " 行";
}

export function spans(rows: Fragment[], ids: number[]): { first: Fragment; last: Fragment }[] {
  const groups: { first: Fragment; last: Fragment }[] = [];
  for (const id of ids) {
    const row = rows[id - 1]!;
    const prev = groups[groups.length - 1];
    if (prev && prev.last.id + 1 === id && row.line - prev.last.line <= 1) prev.last = row;
    else groups.push({ first: row, last: row });
  }
  return groups;
}

export function spanLabel(first: Fragment, last: Fragment): string {
  if (first.line === last.line) return locate(first);
  const time = first.time ? first.time + (last.time && last.time !== first.time ? "–" + last.time : "") + " · " : "";
  return time + "第 " + (first.line + 1) + "–" + (last.line + 1) + " 行";
}

export function describeScope(source: Source): string {
  const rows = source.fragments;
  const size = rows.reduce((total, row) => total + Array.from(row.text).length, 0);
  return source.kind + " · 第 " + (rows[0]!.line + 1) + "–" + (rows[rows.length - 1]!.line + 1) +
    " 行 · " + size + " 字 · " + rows.length + " 段";
}

function readable(line: string, transcript: boolean): string {
  // Keep labels, never resolve a link or fetch an embed.
  const text = transcript ? plain(line) : line
    .replace(/!\[\[[^\]\n]*\]\]/g, "")
    .replace(/\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g, (_m, name: string, alias?: string) =>
      alias || name.split("/").pop() || "")
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/^#{1,6}\s+/, "");
  return text.replace(/\b(?:https?|file|obsidian):\/\/[^\s<>\u3000，。！？]+/gi, "").trim();
}

const MAX_LINE = 460;
function addFragments(rows: Fragment[], raw: string, transcript: boolean, line: number,
  start: number, time?: string): void {
  const content = raw.trim();
  const base = start + raw.length - raw.trimStart().length;
  const cleaned = readable(content, transcript);
  let pos = 0;
  while (pos < cleaned.length) {
    let size = Math.min(cleaned.length - pos, MAX_LINE);
    if (pos + size < cleaned.length) {
      const part = cleaned.slice(pos, pos + size);
      const cut = Math.max(...["。", "！", "？", "；", ". ", "，", " "].map((sep) => part.lastIndexOf(sep)));
      if (cut >= MAX_LINE / 2) size = cut + 1;
      if (/[\uD800-\uDBFF]/.test(part.charAt(size - 1))) size--;
    }
    const text = cleaned.slice(pos, pos + size);
    // If Markdown syntax changed offsets, highlight the exact selected span on this line.
    const ch = base + (content === cleaned ? pos : 0);
    const end = content === cleaned ? ch + size : base + content.length;
    if (text.trim()) rows.push({ id: rows.length + 1, line, ch, end, text, time });
    pos += size;
  }
}

function headerInfo(lines: string[]): { first: number; transcript: boolean } {
  if (!/^\uFEFF?---[ \t]*$/.test(lines[0] || "")) return { first: 0, transcript: false };
  const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)[ \t]*$/.test(line));
  if (end < 0) throw new Error("笔记属性区尚未闭合，请先检查开头的分隔线。");
  const header = lines.slice(1, end).join("\n");
  const transcript = /^(?:douyin_id:[ \t]*["']?\d{1,30}["']?|type:[ \t]*["']?(?:yue-excerpt|source-scout-proof)["']?)[ \t]*$/m.test(header);
  return { first: end + 1, transcript };
}

export function prepareSource(path: string, raw: string, range?: Range): Source {
  const body = normalized(raw);
  if (range && (!Number.isSafeInteger(range.from) || !Number.isSafeInteger(range.to) ||
    range.from < 0 || range.from >= range.to || range.to > body.length)) {
    throw new Error("选区失效，请重新选中要整理的文字。");
  }
  const lines = body.split("\n");
  const { first, transcript } = headerInfo(lines);
  const times = transcript ? transcriptTimes(body) : new Map<number, string>();
  const fragments: Fragment[] = [];
  let start = 0;
  let inside = !transcript || !!range;
  let fence: RegExp | undefined;
  let close = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const offset = start;
    start += line.length + 1;
    if (i < first) continue;
    const check = line.replace(/^(?: {0,3}>[ \t]?)+/, "");
    if (fence) {
      if (fence.test(check)) fence = undefined;
      continue;
    }
    if (close) {
      if (line.toLowerCase().includes(close)) close = "";
      continue;
    }
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(check)?.[1];
    if (delimiter) {
      fence = new RegExp("^\\s*" + delimiter[0] + "{" + delimiter.length + ",}\\s*$");
      continue;
    }
    const block = /(<!--|%%|<pre\b|<script\b|<style\b|<code\b)/i.exec(line);
    if (block) {
      const mark = block[0].toLowerCase();
      const end = mark === "<!--" ? "-->" : mark === "%%" ? "%%" : "</" + mark.slice(1) + ">";
      if (!line.toLowerCase().slice(block.index + mark.length).includes(end)) close = end;
      continue;
    }
    if (!inside) {
      if (/^##[ \t]+(?:文案|正文|原文|转写文本|字幕)[ \t]*$/.test(line)) inside = true;
      continue;
    }
    if (transcript && !range && /^ {0,3}#{1,6}(?:[ \t]|$)/.test(line) && !/^### 第 \d+ 张[ \t]*$/.test(line)) break;
    if (!line.trim() || /^(\t| {4})/.test(line) || /^ {0,3}\[[^\]]+\]:/.test(line)) continue;
    const time = times.get(i);
    const left = Math.max(time ? time.length + 3 : 0, range ? range.from - offset : 0);
    const right = Math.min(line.length, range ? range.to - offset : line.length);
    if (left >= right) continue;
    const begin = fragments.length;
    addFragments(fragments, line.slice(left, right), transcript, i, left, time);
    if (fragments[begin] && /^#{1,6}\s+/.test(line.slice(left, right))) fragments[begin].heading = true;
  }
  if (!fragments.length) throw new Error(range ? "选区里没有可整理的正文。没有扩大选区。" :
    "没有可整理的正文。可以在笔记中选中文字后再试。");
  let unmatched = 0;
  if (transcript && !range && body.includes("## 校对线索")) {
    const review = prepareReview(path, body);
    unmatched = review.skipped;
    for (const row of review.rows) {
      const found = fragments.filter((f) => (!f.time || row.time === f.time) && singleLine(f.text) === row.caption);
      if (found.length === 1) found[0]!.spoken = row.spoken;
      else unmatched++;
    }
  }
  const origin = transcript ? /^transcript_source:[ \t]*["']?([\w-]+)["']?[ \t]*$/m.exec(lines.slice(1, first).join("\n"))?.[1] : "";
  const captions = origin === "video_ocr" || fragments.some((f) => f.spoken) ||
    (origin === "manual" && fragments.some((f) => f.time));
  return { path, digest: fingerprint(body), range: range && { from: range.from, to: range.to },
    kind: range ? "选区" : transcript ? "转写" : "正文", fragments, unmatched,
    evidence: origin === "asr" ? "speech" : captions ? "captions" : undefined };
}

// Kept only to reopen pre-composition jobs with their original boundaries and consent scope.
export function blocksFor(rows: Fragment[]): Fragment[][] {
  const blocks: Fragment[][] = [];
  let current: Fragment[] = [];
  let size = 0;
  for (const row of rows) {
    const bytes = Buffer.byteLength(JSON.stringify({ id: row.id, text: row.text }), "utf8") + 1;
    if (current.length && (current.length >= 36 || size + bytes > 4200)) {
      blocks.push(current);
      current = [];
      size = 0;
    }
    current.push(row);
    size += bytes;
  }
  if (current.length) blocks.push(current);
  return blocks;
}
