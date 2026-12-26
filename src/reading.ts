import { literal, plain, singleLine } from "./markdown";
import { douyinUrl, validId, yamlString } from "./utils";

export interface Entry {
  path: string;
  id?: string;
  title: string;
  author: string;
  url?: string;
  date: number;
  kind: "video" | "image" | "manual";
  reviewCount: number;
  text: string;
  thought: string;
  section?: string;
  cues?: Passage[];
}

export interface Passage {
  text: string;
  time?: string;
}

export interface Pair {
  left: Entry;
  right: Entry;
  bridge?: string;
}

export const LENSES = {
  story: "写场戏",
  question: "找分歧",
  try: "试一次",
} as const;
export type Lens = keyof typeof LENSES;

export function promptFor(lens: Lens, bridge?: string): string {
  const topic = bridge ? `“${bridge}”` : "这两段话";
  if (lens === "story") return bridge
    ? `写一场关于${topic}的戏。把这个词从台词里删掉，谁的动作会让读者先猜出来？`
    : "让两句话分别出自两个角色。一人想留下，另一人正准备走。他们最后做了什么？";
  if (lens === "question") return `把${topic}放进同一个情境。各自在什么条件下成立？哪个反例会改变你的判断？`;
  return `围绕${topic}，明天可以试哪一个小动作？写下你会观察的变化和停止条件。`;
}

const field = (value: unknown): string => typeof value === "string" ? value.trim() : "";

export function entryFromMetadata(path: string, front: Record<string, unknown>, modified: number): Entry | undefined {
  if (front.source_scout_export === true) return;
  const id = validId(front.douyin_id);
  if (!id && front.type !== "yue-excerpt") return;
  const url = douyinUrl(field(front.source_url) || field(front.source));
  const kind = !id ? "manual" : front.content_type === "image" || front.content_type === "note" ? "image" : "video";
  const date = Date.parse(field(front.imported_at) || field(front.captured_at));
  const filename = path.split("/").pop()?.replace(/\.md$/i, "") || "";
  return {
    path, id: id || validId(front.source_douyin_id), kind, url, date: Number.isFinite(date) ? date : modified,
    title: field(front.title) || filename, author: field(front.author) || (id ? "未知作者" : "我的摘录"),
    reviewCount: typeof front.review_count === "number" ? front.review_count : 0, text: "", thought: "",
  };
}

export function withBody(entry: Entry, markdown: string): Entry {
  const content = markdown.replace(/\r\n?/g, "\n").replace(/^\uFEFF?---\n[\s\S]*?\n---(?:\n|$)/, "");
  const title = content.match(/^#\s+(.+)$/m)?.[1];
  const thought = content.match(/^> \[!note\] 收下它的原因\n((?:>[^\n]*\n?)+)/m)?.[1];
  const [, sectionTitle, body] = content.split(/^##[ \t]+(文案|正文|原文|转写文本|字幕)[ \t]*$/m);
  const section = body?.split(/^##[ \t]+/m)[0] || "";
  const text = section.split("\n")
    .filter((line) => !/^(?:### |!\[\[|!\[.*\]\(|> \[!)/.test(line))
    .map((line) => plain(line.trim()))
    .join("\n").trim();
  return {
    ...entry, title: title ? plain(title.trim()) : entry.title,
    thought: plain(thought?.replace(/^> ?/gm, "").trim() || ""), text, section: sectionTitle, cues: undefined,
  };
}

function cleanTime(text: string): string {
  return text.replace(/^`(?:\d+:)?\d{2}:\d{2}(?:\.\d{1,3})?`[ \t]*/gm, "");
}

/** Keep only the exact selected words and the timestamp of the containing cue. */
export function selectionAnchor(entry: Entry, selection: string): Entry | undefined {
  const text = plain(cleanTime(selection.replace(/\r\n?/g, "\n").trim())).trim();
  if (!text || text.length > 300 || !cleanTime(entry.text).includes(text)) return;
  const containing = passages(entry).filter((cue) => cue.text.includes(text));
  const time = containing.length === 1 ? containing[0]!.time : undefined;
  return { ...entry, text, cues: [{ text, time }] };
}

export function passages(entry: Entry): Passage[] {
  if (entry.cues) return entry.cues;
  const parts: Passage[] = [];
  for (const line of entry.text.split("\n")) {
    const time = line.match(/^`((?:\d+:)?\d{2}:\d{2}(?:\.\d{1,3})?)`/u)?.[1];
    const text = cleanTime(line).trim();
    if (!text) continue;
    for (const sentence of text.match(/[^。！？!?]+[。！？!?]*/gu) || [text]) {
      const trimmed = sentence.trim();
      for (let i = 0; i < trimmed.length;) {
        let end = Math.min(i + 175, trimmed.length);
        if (end < trimmed.length && /[\uD800-\uDBFF]/.test(trimmed[end - 1] || "")) end--;
        parts.push({ text: trimmed.slice(i, end), time });
        i = end;
      }
    }
  }
  // Legacy caption notes often split a sentence into very short lines.
  // Group only consecutive verbatim spans. Never attach a neighbour from a
  // different timestamp or present an invented sentence as a quote.
  const grouped: Passage[] = [];
  for (const part of parts) {
    const prior = grouped[grouped.length - 1];
    if (prior && prior.time == null && part.time == null && prior.text.length + part.text.length < 62 &&
        (prior.text.length < 10 || (part.text.length < 8 && !/[。！？!?]$/.test(prior.text)))) {
      const quote = prior.text + "\n" + part.text;
      if (entry.text.includes(quote)) { prior.text = quote; continue; }
    }
    grouped.push(part);
  }
  entry.cues = grouped;
  return grouped;
}

export function searchEntries(entries: Entry[], query: string): Entry[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((entry) => {
    const text = [entry.title, entry.author, entry.text, entry.thought, entry.id].join("\n").toLocaleLowerCase();
    return words.every((term) => text.includes(term));
  });
}

export function bestPassage(entry: Entry, keyword = ""): Passage {
  const list = passages(entry);
  const terms = keyword.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const hit = list.find((row) => row.text.includes(keyword)) ||
      list.find((row) => terms.some((term) => row.text.toLocaleLowerCase().includes(term)));
    if (hit) return hit;
  }
  return list.find((row) => row.text.length >= 12 && row.text !== entry.title && !row.text.startsWith("#"))
    || list[0] || { text: "" };
}

const OMIT = new Set(("一个 一种 我们 你们 他们 但是 因为 所以 如果 自己 这个 那个 怎么 什么 不是 可以 已经 没有 一定 " +
  "时候 真的 就是 还是 一些 需要 大家 别人 这样 可能 知道 今天 视频 抖音 一下 东西 为什么 其实 有人 这里 还有 " +
  "现在 然后 之前 不是 对于 问题 觉得 永远 看到 事情 关注 点赞 一直 不要 这么 这些 不会 应该 不用 有些 这样 那么 " +
  "之后 之前 原来 起来 一样 根本 还有 所有 的话 然而 什么样 那些 那种 这样子 肯定 东西 如何 然后 " +
  "the from have your this with that you they and are http https com www douyin image video file").split(" "));

function termsIn(text: string): Map<string, number> {
  const terms = new Map<string, number>();
  const add = (word: string): void => {
    if (word.length < 2 || word.length > 12 || OMIT.has(word.toLowerCase()) || !/[\p{L}]/u.test(word)) return;
    terms.set(word, Math.min(3, (terms.get(word) || 0) + 1));
  };
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
    for (const part of segmenter.segment(text)) if (part.isWordLike) add(part.segment);
  } else {
    for (const match of text.match(/[a-zA-Z]{3,}|[\u3400-\u9fff]{2,}/g) || []) {
      if (/^[a-z]/i.test(match)) add(match);
      else for (let i = 1; i < match.length; i++) add(match.slice(i - 1, i + 1));
    }
  }
  return terms;
}

/** A bridge must literally occur in both cited passages. No generated claims. */
export function choosePair(entries: Entry[], anchor?: Entry, offset = 0): Pair | undefined {
  const readable = entries.filter((entry) => entry.text && passages(entry).length);
  const left = anchor?.text ? anchor : readable[0];
  if (!left) return;
  const others = readable.filter((entry) => entry.path !== left.path &&
    (!left.id || left.id !== entry.id) && entry.text !== left.text);
  if (!others.length) return;
  // Segment just the anchor. Score literal matches in the other notes by
  // rarity in this vault instead of tokenizing the whole vault on every click.
  const terms = termsIn(cleanTime(left.text).slice(0, 3800));
  const scored = others.map((entry) => ({ entry, score: 0, strength: 0, bridge: "" }));
  for (const [term, count] of [...terms].slice(0, 130)) {
    if (!passages(left).some((cue) => cue.text.includes(term))) continue;
    const matches = scored.filter(({ entry }) => entry.text.includes(term)
      && passages(entry).some((cue) => cue.text.includes(term)));
    if (!matches.length) continue;
    const rarity = Math.log(1 + (others.length + 1) / (matches.length + 1));
    const weight = rarity * (1 + Math.min(1, (term.length - 2) * 0.28)) * (1 + count * 0.18);
    for (const item of matches) {
      item.score += weight;
      if (weight > item.strength) { item.strength = weight; item.bridge = term; }
    }
  }
  const rank = (item: typeof scored[number]): number =>
    (item.strength + Math.min(8, item.score) / 4) * (item.entry.author === left.author ? 0.88 : 1);
  scored.sort((a, b) => rank(b) - rank(a));
  const choice = scored[Math.abs(offset) % scored.length]!;
  return { left, right: choice.entry, bridge: choice.bridge || undefined };
}

export interface Dialogue {
  pair: Pair;
  first: Passage;
  second: Passage;
  lens: Lens;
  idea: string;
}

export function dialogueBody(draft: Dialogue, link: (entry: Entry) => string, title: string, now: string): string {
  const { pair, first, second, lens, idea } = draft;
  const source = (entry: Entry, passage: Passage): string[] => [
    `## ${literal(singleLine(entry.title))}`, "",
    `> ${literal(passage.text).replace(/\n/g, "  \n> ")}`, "",
    `${link(entry)} · ${literal(singleLine(entry.author))}${passage.time ? " · " + passage.time : ""}`, "",
  ];
  return [
    "---", "type: yue-dialogue", `created_at: ${yamlString(now)}`, "tags: [对读]", "---", "",
    "# " + literal(title), "", "## " + LENSES[lens], "", promptFor(lens, pair.bridge), "",
    ...(idea.trim() ? [idea.trim(), ""] : []),
    ...source(pair.left, first), ...source(pair.right, second),
  ].join("\n");
}
