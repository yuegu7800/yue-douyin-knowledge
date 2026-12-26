import type { ExtractResult, Review, Segment } from "./contracts";
import { clockLabel, douyinUrl, yamlString } from "./utils";

const ORIGIN: Record<string, string> = {
  video_ocr: "画面字幕", image_ocr: "图文识别", description: "作品描述",
  asr: "语音转写", manual: "手动摘录", unknown: "未标注",
};

export function originLabel(value?: string): string {
  return value && Object.prototype.hasOwnProperty.call(ORIGIN, value) ? ORIGIN[value]! : "未标注";
}

/** External captions are text, never live Markdown embeds, HTML or vault links. */
export function literal(text: string): string {
  return text.normalize("NFC").split("\u0000").join("")
    .replace(/([\\`*_[\]<>|$~#^])/g, "\\$1")
    .replace(/^(\s*)([-+=!]|[0-9]+[.)])(?=\s)/gm, "$1\\$2");
}

export function plain(text: string): string {
  return text.replace(/\\([\\`*_[\]<>|$~#^+!=-])/g, "$1");
}

export function singleLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function quotation(text: string): string {
  return literal(text.trim()).split(/\r?\n/).map((line) => "> " + line).join("\n");
}

function readableText(text: string): string {
  return literal(text).split(/\r?\n/).join("  \n");
}

function cueTime(value: string): number | undefined {
  const match = value.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/);
  if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) return;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 +
    Number(match[3]) + Number("0." + match[4]);
}

export function parseCaptions(value: string): { text: string; segments: Segment[] } {
  const text = value.trim().replace(/\r\n?/g, "\n");
  const segments: Segment[] = [];
  const body = text.replace(/^WEBVTT[^\n]*\n+(?:\s*\n)*/i, "");
  // Fall back to the intact text if even one block contains unrecognised prose.
  for (const block of body.split(/\n\s*\n+/)) {
    const lines = block.split("\n");
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0 || index > 1) return { text, segments: [] };
    const cue = lines[index]?.trim().split(/\s+-->\s+/);
    const start = cueTime(cue?.[0] ?? "");
    const end = cueTime(cue?.[1]?.split(/\s+/)[0] ?? "");
    const phrase = lines.slice(index + 1).join(" ").trim();
    if (start == null || end == null || end < start || !phrase) return { text, segments: [] };
    segments.push({ start, end, text: phrase });
  }
  return { text: segments.map((row) => row.text).join("\n"), segments };
}

function transcriptLines(text: string, segments: Segment[], timed: boolean): string[] {
  const full = text.trim().replace(/\r\n?/g, "\n");
  const rows = segments.filter((row) => row && typeof row.text === "string" && row.text.trim());
  const combined = rows.map((row) => row.text.trim()).join("\n");
  if (!rows.length || !full.endsWith(combined)) return [readableText(full)];
  const lines: string[] = [];
  const description = full.slice(0, -combined.length).trim();
  if (description) lines.push(readableText(description), "");
  let page = 0;
  for (const row of rows) {
    if (row.image_index && Number.isSafeInteger(row.image_index) && page !== row.image_index) {
      page = row.image_index;
      lines.push("", `### 第 ${page} 张`, "");
    }
    const label = timed && row.start != null && Number.isFinite(row.start) && row.start >= 0
      ? "`" + clockLabel(row.start) + "` " : "";
    lines.push(label + readableText(row.text.trim()) + "  ");
  }
  return lines;
}

export function markDifference(first: string, second: string): string {
  const a = Array.from(singleLine(first));
  const b = Array.from(singleLine(second));
  let start = 0;
  let end = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (a.length - end > start && b.length - end > start &&
    a[a.length - end - 1] === b[b.length - end - 1]) end++;
  if (start + end === a.length || first.includes("=")) return literal(singleLine(first));
  const mark = a.slice(start, a.length - end).join("");
  return literal(a.slice(0, start).join("")) + "==" + literal(mark) + "==" +
    literal(a.slice(a.length - end).join(""));
}

function reviewLines(review: Review): string[] {
  const messages: Record<Review["status"], string> = {
    asr_failed: "语音轨未能转写，保留了可用的画面字幕。",
    no_captions: "没有可供比对的字幕，保留了语音转写。",
    no_speech: "没有可供比对的语音，保留了画面字幕。",
    not_aligned: "两条轨道没有足够相近的片段，未作逐句推断。",
    compared: `对齐 ${review.compared} / ${review.captions} 句，${review.differences.length} 处文字不同。比对时忽略了标点和空格。`,
  };
  const lines = ["## 校对线索", "", messages[review.status] || "未完成对照。", ""];
  for (const diff of review.differences) {
    lines.push(`> [!question] ${clockLabel(diff.start)} · 请核对原片`,
      `> 字幕\u3000${markDifference(diff.caption, diff.spoken)}  `,
      `> 语音\u3000${markDifference(diff.spoken, diff.caption)}`, "");
  }
  return lines;
}

export function noteBody(result: ExtractResult, sourceUrl: string, imagePaths: string[],
  thought = "", timestamps = true, importedAt = new Date().toISOString()): string {
  const author = singleLine(result.author || "未知作者");
  const transcriptSource = result.transcript_source || "unknown";
  const title = singleLine(result.title || `抖音内容 ${result.video_id}`);
  const url = douyinUrl(sourceUrl) || `https://www.douyin.com/${result.content_type === "image" ? "note" : "video"}/${result.video_id}`;
  const lines = [
    "---", `douyin_id: ${yamlString(result.video_id)}`, `source_url: ${yamlString(url)}`,
    `author: ${yamlString(author)}`, `content_type: ${yamlString(result.content_type)}`,
    `transcript_source: ${yamlString(transcriptSource)}`, `imported_at: ${yamlString(importedAt)}`,
    ...(result.review ? [`review_count: ${result.review.differences.length}`] : []),
    "tags: [douyin, knowledge]", "cssclasses: [yue-transcript]", "---", "",
    `# ${literal(title)}`, "",
    `[打开原作](<${url}>) · ${literal(author)} · ${originLabel(transcriptSource)}`, "",
  ];
  if (thought.trim()) lines.push("> [!note] 收下它的原因", quotation(thought), "");
  if (result.review) lines.push(...reviewLines(result.review));
  if (imagePaths.length) {
    lines.push("## 图片", "", "> [!example]- 原图 · " + imagePaths.length + " 张");
    for (const path of imagePaths) lines.push(`> ![[${path}]]`);
    lines.push("");
  }
  lines.push("## 文案", "", ...transcriptLines(result.text, result.segments ?? [], timestamps), "");
  return lines.join("\n");
}

export function clippingBody(title: string, content: string, timestamps: boolean, date: string): string {
  const { text, segments } = parseCaptions(content);
  return [
    "---", "type: yue-excerpt", "transcript_source: manual", `imported_at: ${yamlString(date)}`,
    "tags: [knowledge]", "cssclasses: [yue-transcript]", "---", "", "# " + literal(singleLine(title)), "",
    "## 文案", "", ...transcriptLines(text, segments, timestamps), "",
  ].join("\n");
}
