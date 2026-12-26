import { isRecord, validId } from "./utils";

export function isTranscript(front: unknown): boolean {
  return isRecord(front) && front.source_scout_export !== true &&
    (!!validId(front.douyin_id) || front.type === "yue-excerpt" || front.type === "source-scout-proof");
}

// 1.2.1 writes a code span, one space, the cue and a Markdown hard break.
// Do not treat arbitrary clock-like text, inline code or headings as metadata.
const PREFIX = /^`((?:\d+:)?[0-5]\d:[0-5]\d(?:\.\d{1,3})?)` (?=\S)/;
const BODY = /^##[ \t]+(?:文案|正文|原文|转写文本|字幕)[ \t]*$/;

/** Source line -> exact timestamp. Both reading and export use this same map. */
export function transcriptTimes(markdown: string): Map<number, string> {
  const lines = markdown.split("\n");
  const times = new Map<number, string>();
  let front = /^\uFEFF?---[ \t]*\r?$/.test(lines[0] || "");
  let body = false;
  let fence: RegExp | undefined;
  let end = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\r$/, "");
    if (front) {
      if (i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line)) front = false;
      continue;
    }
    if (fence) {
      if (fence.test(line)) fence = undefined;
      continue;
    }
    if (end) {
      if (line.includes(end)) end = "";
      continue;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      fence = new RegExp("^ {0,3}" + marker[0] + "{" + marker.length + ",}[ \\t]*$");
      continue;
    }
    const block = /^ {0,3}(<!--|%%|\$\$|<pre\b|<code\b)/.exec(line)?.[1];
    if (block) {
      const close = block === "<!--" ? "-->" : block.startsWith("<") ? "</" + block.slice(1) + ">" : block;
      if (!line.slice(line.indexOf(block) + block.length).includes(close)) end = close;
      continue;
    }
    if (!body) {
      if (BODY.test(line)) body = true;
      continue;
    }
    if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(line) && !/^### 第 \d+ 张[ \t]*$/.test(line)) break;
    if (!line.endsWith("  ")) continue;
    const stamp = PREFIX.exec(line)?.[1];
    if (stamp) times.set(i, stamp);
  }
  return times;
}

export function exportTranscript(markdown: string, withTimes: boolean): string {
  const header = /^\uFEFF?---[ \t]*(\r?\n)/.exec(markdown);
  if (!header || !/^---[ \t]*\r?$/m.test(markdown.slice(header[0].length))) {
    throw new Error("找不到笔记属性，请检查原稿后再导出。");
  }
  const lines = markdown.split("\n");
  if (!withTimes) {
    for (const [line, time] of transcriptTimes(markdown)) {
      lines[line] = lines[line]!.slice(time.length + 3);
    }
  }
  // Keep provenance, but exclude copies from deduplication and library results.
  lines.splice(1, 0, "source_scout_export: true" + (header[1] === "\r\n" ? "\r" : ""));
  return lines.join("\n");
}
