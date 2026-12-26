import type { Report } from "./organize-logic";
import { isLocal, type Preferences } from "./organize-model";
import { blocksFor, type Fragment, type Source } from "./organize-source";

// ids never leave this device. Only the compact passage number and text go to the model.
export interface Passage { id: number; text: string; ids: number[] }
export interface Step {
  kind: "legacy" | "both" | "proof" | "study" | "chapter" | "merge";
  rows: Fragment[];
  input: Passage[];
  children: number[];
  final: boolean;
}
export interface Plan {
  contextK: number;
  budget: number;
  fanIn: number;
  steps: Step[];
}

export function capacity(options: Preferences): number {
  return options.contextK || (isLocal(options.endpoint) ? 8 : 64);
}

// Estimate only. Unknown providers may use different tokenizers, output limits or context windows.
// Charge two units per CJK code unit and one per two ASCII characters, including JSON structure.
export function weight(text: string): number {
  let half = 0;
  for (let i = 0; i < text.length; i++) half += text.charCodeAt(i) < 128 ? 1 : 4;
  return Math.ceil(half / 2);
}

export function payload(input: Passage[]): string {
  return JSON.stringify({ fragments: input.map(({ id, text }) => ({ id, text })) });
}

function seconds(time?: string): number | undefined {
  return time ? time.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) : undefined;
}

function boundary(a: Fragment, b: Fragment): boolean {
  if (b.line > a.line + 1 || b.heading || a.heading) return true;
  const prev = seconds(a.time), next = seconds(b.time);
  return prev !== undefined && next !== undefined && (next < prev || next - prev > 5);
}

function single(row: Fragment): Passage {
  return { id: row.id, text: row.text, ids: [row.id] };
}

/** Rejoin consecutive caption fragments for reading. Never bridge a section, gap or removed content. */
export function passages(rows: Fragment[]): Passage[] {
  if (rows.length <= 12) return rows.map(single);
  const result: Passage[] = [];
  for (const row of rows) {
    const item = result[result.length - 1];
    const prev = rows[row.id - 2];
    if (item && prev && !boundary(prev, row) && item.text.length + row.text.length <= 94 &&
      item.ids.length < 14 && (item.text.length < 40 || !/[。！？；.!?]$/.test(item.text)) &&
      !/^(?:第[一二三四五六七八九十\d]+[章节部分]|接下来|最后我们|下面讲|另外一个)/.test(row.text)) {
      const space = prev.line !== row.line && (/[a-z\d]$/i.test(item.text) && /^[a-z\d]/i.test(row.text) ||
        !/[，、：。！？；,.!?]$/.test(item.text) && /^(?:但是|如果|注意|因为|另外|所以|不过)/.test(row.text));
      item.text += (space ? " " : "") + row.text;
      item.ids.push(row.id);
    } else {
      result.push({ id: result.length + 1, text: row.text, ids: [row.id] });
    }
  }
  return result;
}

// Balance the final two groups and prefer real section/sentence breaks near the target.
function split(rows: Fragment[], units: Passage[], limit: number, maxCount: number): Passage[][] {
  const costs = units.map(({ id, text }) => weight(JSON.stringify({ id, text })) + 1);
  let remaining = costs.reduce((a, b) => a + b, 0);
  const groups: Passage[][] = [];
  let start = 0;
  while (start < units.length) {
    const count = Math.max(Math.ceil(remaining / limit), Math.ceil((units.length - start) / maxCount));
    const target = Math.ceil(remaining / Math.max(1, count));
    let size = 0, end = start, best = -1, score = -Infinity;
    while (end < units.length && end - start < maxCount && size + costs[end]! <= limit) {
      const unit = units[end]!;
      size += costs[end++]!;
      if (end === units.length || count === 1 || size < target * 0.83) continue;
      const next = units[end]!;
      const lastRow = rows[unit.ids[unit.ids.length - 1]! - 1]!;
      const nextRow = rows[next.ids[0]! - 1]!;
      const bonus = boundary(lastRow, nextRow) ? 0.17 : /[。！？.!?]$/.test(unit.text) ? 0.05 : 0;
      const quality = bonus - Math.abs(size - target) / target;
      if (quality > score && remaining - size <= (count - 1) * limit &&
        units.length - end <= (count - 1) * maxCount) {
        score = quality;
        best = end;
      }
      if (size >= target * 1.16 && best > 0) break;
    }
    if (end === start) throw new Error("单段超过可用上下文，请调整模型上下文或缩小选区。");
    if (best > 0 && end < units.length) end = best;
    groups.push(units.slice(start, end));
    while (start < end) remaining -= costs[start++]!;
  }
  return groups;
}

export function planFor(source: Source, options: Preferences, legacy = false): Plan {
  const contextK = capacity(options);
  const budget = Math.floor(contextK * 1024 * 0.68) - 1100;
  const fanIn = contextK >= 32 ? 4 : 2;
  const rows = source.fragments;
  const steps: Step[] = [];
  const direct = (kind: Step["kind"], input: Passage[], final: boolean): number => {
    const selected = input.flatMap((p) => p.ids.map((id) => rows[id - 1]!));
    return steps.push({ kind, rows: selected, input, children: [], final }) - 1;
  };
  const plan = { contextK, budget, fanIn, steps };
  if (legacy) {
    for (const group of blocksFor(rows)) direct("legacy", group.map(single), false);
    return plan;
  }
  const limit = budget - 24;
  // A proof response can contain an edit for each individual cue. Leave output headroom.
  const proof = options.proof ? split(rows, rows.map(single), limit, Math.min(512, contextK * 8)) : [];
  if (options.study && proof.length === 1 && rows.length <= Math.min(72, contextK * 4) &&
      weight(payload(proof[0]!)) <= budget * 0.72) {
    direct("both", proof[0]!, true);
    return plan;
  }
  if (options.study) {
    const groups = split(rows, passages(rows), limit, Infinity);
    if (groups.length === 1) direct("study", groups[0]!, true);
    else {
      let level = groups.map((group) => direct("chapter", group, false));
      // A bounded tree fixes the charge ceiling before consent, including very long sources.
      while (level.length > 1) {
        const next: number[] = [];
        for (let i = 0; i < level.length; i += fanIn) {
          const children = level.slice(i, i + fanIn);
          if (children.length === 1) next.push(children[0]!);
          else next.push(steps.push({ kind: "merge", children, rows: [], input: [], final: level.length <= fanIn }) - 1);
        }
        level = next;
      }
    }
  }
  for (const group of proof) direct("proof", group, false);
  return plan;
}

export function digestLimit(plan: Plan): number {
  return Math.floor((plan.budget - 64) / plan.fanIn);
}

// Re-number the grounded chapter points. A merge can only cite these local numbers, never invent
// an original row or access the source path. Each link is expanded back through the earlier steps.
export function material(report: Report, input: Passage[], offset = 0): Passage[] {
  const index = new Map(input.map((item) => [item.id, item.ids]));
  const out: Passage[] = [];
  for (const theme of report.themes) for (const point of theme.points) {
    const ids = [...new Set(point.ids.flatMap((id) => index.get(id) ?? []))].sort((a, b) => a - b);
    if (!ids.length || !point.text) throw new Error("阶段要点缺少原文出处，已停止合稿。");
    out.push({ id: offset + out.length + 1, text: theme.title + " · " + point.kind + "　" + point.text, ids });
  }
  return out;
}

export function inputsFor(step: Step, reports: Report[], inputs: Passage[][]): Passage[] {
  if (step.kind !== "merge") return step.input;
  const items: Passage[] = [];
  for (const child of step.children) items.push(...material(reports[child]!, inputs[child]!, items.length));
  return items;
}

export function stepName(step: Step): string {
  switch (step.kind) {
    case "study": return "通读全文，撰写学习笔记";
    case "chapter": return "按章节提炼要点";
    case "merge": return step.final ? "统筹全文，撰写学习笔记" : "合并章节要点";
    case "proof": return "逐句校订原文";
    case "both": return "撰写学习笔记和校订稿";
    case "legacy": return "按原计划整理";
  }
}

export function breakdown(steps: Step[]): string {
  const tally = (kind: Step["kind"]) => steps.filter((s) => s.kind === kind).length;
  if (tally("legacy")) return "旧版原句摘录与校订 · 沿用原进度";
  if (tally("both")) return "一并生成学习笔记和校订稿 1 次";
  const parts: string[] = [];
  if (tally("study")) parts.push("全文成稿 1 次");
  if (tally("chapter")) parts.push("分章 " + tally("chapter") + " 次");
  if (tally("merge")) parts.push("合稿 " + tally("merge") + " 次");
  if (tally("proof")) parts.push("逐句校订 " + tally("proof") + " 次");
  return parts.join(" · ");
}
