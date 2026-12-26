import { requireApiVersion, TFile, type App } from "obsidian";
import { compare, glossary, KINDS, parseAnswer, pointKey, studyThemes, validLine,
  type Comparison, type Kind, type Point, type Report, type Theme } from "./organize-logic";
import { composeThemes, messagesFor, omittedCues, readReport } from "./organize-compose";
import { inputsFor, planFor, type Passage, type Plan } from "./organize-plan";
import { checkKey, cleanConnection, postModel, preferences, type Preferences } from "./organize-model";
import { fingerprint, normalized, prepareSource, type Fragment, type Range, type Source } from "./organize-source";
import { isRecord } from "./utils";

export type Product = "proof" | "study";
export const PRODUCTS: Record<Product, string> = { proof: "忠实校订稿", study: "学习笔记" };
export type DecisionOrigin = "manual" | "choice";
export const MAX_PARAGRAPH = 2000;
const STORAGE = "source-scout:single-note:v1";
export interface Progress {
  version?: 2 | 3;
  durations?: number[];
  path: string;
  range?: Range;
  digest: string;
  options: Preferences;
  reports: Report[];
  decisions: [number, string, DecisionOrigin][];
  paragraphs?: [string, string | null][];
  heldAtSave?: string[];
  hidden: string[];
  labels: [string, Kind][];
  saved: Partial<Record<Product, string>>;
  outstanding: boolean;
  calls: number;
}
export interface SourceRequest {
  path: string;
  range?: Range;
  editorDigest?: string;
}

export async function readSource(app: App, request: SourceRequest): Promise<Source> {
  const file = app.vault.getAbstractFileByPath(request.path);
  if (!(file instanceof TFile) || !/\.md$/i.test(file.path)) throw new Error("原稿已移动或不是 Markdown，请重新选择。");
  const content = await app.vault.read(file);
  if (request.editorDigest && fingerprint(normalized(content)) !== request.editorDigest) {
    throw new Error("编辑内容还没有保存或已经变化，请保存后重新选择。没有改用整篇。");
  }
  return prepareSource(file.path, content, request.range);
}

export async function verifySource(app: App, source: Source): Promise<TFile> {
  const file = app.vault.getAbstractFileByPath(source.path);
  if (!(file instanceof TFile) || fingerprint(normalized(await app.vault.read(file))) !== source.digest) {
    throw new Error("原稿已移动或变化，已停止。请重新选稿并核对范围。");
  }
  return file;
}

// This slot is local to this device and vault. No API key, raw reply, or consent flag is serialized.
export class LocalProgress {
  private fallback: unknown = null;
  constructor(private readonly app: App) {}
  get durable(): boolean {
    return typeof this.app.saveLocalStorage === "function" && typeof this.app.loadLocalStorage === "function";
  }
  read(): unknown {
    if (!requireApiVersion("1.8.7") || !this.durable) return this.fallback;
    try { return this.app.loadLocalStorage(STORAGE); }
    catch { throw new Error("无法读取本机整理进度。"); }
  }
  write(value: Progress | null): void {
    if (!requireApiVersion("1.8.7") || !this.durable) { this.fallback = value; return; }
    try { this.app.saveLocalStorage(STORAGE, value); }
    catch { throw new Error("本机暂存空间不足或不可写，已暂停。请保留当前窗口。"); }
  }
}

export class OrganizeJob {
  readonly blocks;
  readonly plan: Plan;
  private readonly inputs: Passage[][] = [];
  private readonly durations: number[] = [];
  private started?: number;
  private readonly studyIndex: number;
  readonly options: Preferences;
  readonly reports: Report[] = [];
  readonly decisions = new Map<number, string>();
  /** Manual corrections always win over a later model proposal. */
  readonly decisionOrigins = new Map<number, DecisionOrigin>();
  /** A string is the user's wording. null is an explicit acceptance of the cited suggestion. */
  readonly paragraphs = new Map<string, string | null>();
  /** Keep the saved view stable even when a proof is changed or undone later. */
  private readonly heldAtSave = new Set<string>();
  readonly hidden = new Set<string>();
  readonly labels = new Map<string, Kind>();
  readonly saved: Partial<Record<Product, string>> = {};
  comparisons: Comparison[] = [];
  themes: Theme[] = [];
  gaps: Fragment[] = [];
  outstanding = false;
  calls = 0;
  private controller?: AbortController;
  private readonly digest: string;

  constructor(readonly source: Source, options: Preferences, private storage: LocalProgress, readonly legacy = false) {
    if (!options.proof && !options.study) throw new Error("只留原稿时无需调用模型。");
    glossary(options.terms);
    checkKey("", options);
    this.options = Object.freeze({ ...preferences(options), ...cleanConnection(options) });
    this.plan = planFor(source, this.options, legacy);
    this.blocks = this.plan.steps.map((step) => step.rows);
    this.studyIndex = this.plan.steps.findIndex((s) => s.final);
    const { contextK: _contextK, ...previous } = this.options;
    const shape = legacy ? this.blocks.map((block) => [block[0]!.id, block.length]) :
      this.plan.steps.map((s) => [s.kind, s.input.map((u) => [u.id, u.ids.length]), s.children, s.final]);
    this.digest = fingerprint(JSON.stringify([source.digest, source.path, source.range, legacy ? previous : this.options,
      shape, legacy ? "single-v1" : "article-v2"]));
  }

  get complete(): boolean { return this.reports.length === this.blocks.length; }
  get remaining(): number { return this.blocks.length - this.reports.length; }
  get running(): boolean { return !!this.controller; }
  get studyReady(): boolean {
    return this.options.study && (this.complete || (this.studyIndex >= 0 && this.reports.length > this.studyIndex));
  }
  ready(product: Product): boolean { return product === "study" ? this.studyReady : this.options.proof && this.complete; }
  get remainingRows(): Fragment[] {
    const ids = new Set(this.blocks.slice(this.reports.length).flat().map((row) => row.id));
    return this.source.fragments.filter((row) => ids.has(row.id));
  }
  get nextMerge(): Passage[] {
    const step = this.plan.steps[this.reports.length];
    return step?.kind === "merge" ? inputsFor(step, this.reports, this.inputs) : [];
  }
  timing(now = Date.now()): { elapsed: number; estimate?: number } {
    const current = this.started === undefined ? 0 : Math.max(0, now - this.started);
    const valid = this.durations.filter((t) => t > 0);
    const spent = valid.reduce((a, b) => a + b, 0);
    const elapsed = spent + current;
    if (this.complete) return { elapsed, estimate: 0 };
    if (!valid.length) return { elapsed };
    const history = new Map<string, { total: number; count: number }>();
    this.durations.forEach((t, i) => {
      if (t <= 0) return;
      const kind = this.plan.steps[i]!.kind;
      const measured = history.get(kind) ?? { total: 0, count: 0 };
      measured.total += t;
      measured.count++;
      history.set(kind, measured);
    });
    let estimate = 0;
    for (let index = this.reports.length; index < this.plan.steps.length; index++) {
      const kind = this.plan.steps[index]!.kind;
      const same = history.get(kind);
      const mean = same ? same.total / same.count : spent / valid.length;
      estimate += index === this.reports.length ? Math.max(0, mean - current) : mean;
    }
    return { elapsed, estimate };
  }
  get finished(): boolean {
    return !!((!this.options.proof || this.saved.proof) && (!this.options.study || this.saved.study));
  }
  get pending(): number { return this.comparisons.filter(({ row }) => !this.decisions.has(row.id)).length; }

  static async restore(app: App, storage: LocalProgress): Promise<OrganizeJob> {
    const data = storage.read();
    const error = new Error("进度与原稿或整理规则不匹配。请保留原稿，重新选择。");
    if (!isRecord(data) || typeof data.path !== "string" || !Array.isArray(data.reports) ||
      !Array.isArray(data.decisions) || !Array.isArray(data.hidden) || !isRecord(data.saved) ||
      typeof data.calls !== "number" || !Number.isSafeInteger(data.calls) || data.calls < data.reports.length) throw error;
    const source = await readSource(app, { path: data.path, range: data.range as Range | undefined });
    if (data.version !== undefined && data.version !== 2 && data.version !== 3) throw error;
    const job = new OrganizeJob(source, preferences(data.options), storage, data.version === undefined);
    if (data.digest !== job.digest || data.reports.length > job.blocks.length) throw error;
    for (const report of data.reports as unknown[]) {
      const index = job.reports.length;
      const step = job.plan.steps[index]!;
      const input = inputsFor(step, job.reports, job.inputs);
      const duration: unknown = Array.isArray(data.durations) ? data.durations[index] : 0;
      job.accept(report, input, typeof duration === "number" && Number.isFinite(duration) && duration >= 0 ? duration : 0);
    }
    job.calls = data.calls;
    job.outstanding = data.outstanding === true;
    if (job.complete || job.studyReady) {
      for (const pair of data.decisions as unknown[]) {
        if (!job.ready("proof") || !Array.isArray(pair) || typeof pair[0] !== "number" || typeof pair[1] !== "string") throw error;
        if (pair.length !== 2 && (pair.length !== 3 || (pair[2] !== "manual" && pair[2] !== "choice"))) throw error;
        if (job.decisions.has(pair[0])) throw error;
        // Old progress did not distinguish the user's wording from an accepted suggestion.
        const origin: DecisionOrigin = pair[2] === "choice" ? "choice" : "manual";
        job.checkDecision(pair[0], pair[1]);
        job.decisions.set(pair[0], pair[1]);
        job.decisionOrigins.set(pair[0], origin);
      }
      const keys = new Map<string, Point>();
      const oldKeys = new Map<string, string[]>();
      for (const theme of job.themes) for (const point of theme.points) {
        const key = pointKey(theme.title, point);
        keys.set(key, point);
        if (data.version === 2) {
          // v2 collapsed all warnings on the same evidence into one extract.
          const old = pointKey("待核实", { kind: "待核实", ids: point.ids });
          oldKeys.set(old, [...oldKeys.get(old) ?? [], key]);
        }
      }
      if (data.paragraphs !== undefined) {
        if (!Array.isArray(data.paragraphs)) throw error;
        for (const pair of data.paragraphs as unknown[]) {
          if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" ||
            !keys.get(pair[0])?.text || job.paragraphs.has(pair[0])) throw error;
          const value: unknown = pair[1];
          if (value !== null && (typeof value !== "string" || !validLine(value, MAX_PARAGRAPH))) throw error;
          job.paragraphs.set(pair[0], value);
        }
      }
      for (const key of data.hidden as unknown[]) {
        if (typeof key !== "string") throw error;
        if (keys.has(key)) job.hidden.add(key);
        else if (oldKeys.has(key)) for (const next of oldKeys.get(key)!) job.hidden.add(next);
        else throw error;
      }
      if (Array.isArray(data.labels)) for (const pair of data.labels as unknown[]) {
        if (!Array.isArray(pair) || typeof pair[0] !== "string" || !keys.has(pair[0])) throw error;
        const kind = KINDS.find((name) => name === pair[1]);
        if (!kind) throw error;
        job.labels.set(pair[0], kind);
      }
      for (const kind of ["proof", "study"] as const) {
        const path = data.saved[kind];
        if (job.ready(kind) && typeof path === "string" && path.endsWith(".md") && app.vault.getAbstractFileByPath(path) instanceof TFile) {
          job.saved[kind] = path;
        }
      }
      if (job.saved.study && data.heldAtSave !== undefined) {
        if (!Array.isArray(data.heldAtSave)) throw error;
        for (const key of data.heldAtSave as unknown[]) {
          if (typeof key !== "string" || !keys.get(key)?.text || job.paragraphs.has(key)) throw error;
          job.heldAtSave.add(key);
        }
      }
    }
    return job;
  }

  checkpoint(): void {
    this.storage.write({ version: this.legacy ? undefined : 3, durations: [...this.durations],
      path: this.source.path, range: this.source.range, digest: this.digest,
      options: this.options, reports: [...this.reports],
      decisions: Array.from(this.decisions, ([id, text]) => [id, text, this.decisionOrigins.get(id) ?? "manual"]),
      paragraphs: [...this.paragraphs], heldAtSave: [...this.heldAtSave],
      hidden: [...this.hidden], labels: [...this.labels], saved: { ...this.saved },
      outstanding: this.outstanding, calls: this.calls });
  }

  private accept(data: unknown, input: Passage[], duration: number): void {
    const step = this.plan.steps[this.reports.length]!;
    const report = readReport(data, step, input, this.options, this.plan);
    const rows = this.source.fragments;
    // Model reports stay immutable. User edits and approvals live in separate maps.
    if (step.final) {
      const local = compare(rows, step.kind === "both" ? [report] : [], this.options);
      this.themes = composeThemes(rows, report, input, local);
      this.gaps = omittedCues(rows, this.themes);
    }
    this.inputs.push(input);
    this.reports.push(report);
    this.durations.push(duration);
    if (this.complete) {
      this.comparisons = compare(rows, this.reports, this.options);
      if (this.legacy && this.options.study) this.themes = studyThemes(rows, this.reports, this.comparisons);
    }
  }

  private checkDecision(id: number, text: string): void {
    const row = this.source.fragments[id - 1];
    if (!row || row.id !== id) throw new Error("找不到对应原句。");
    if (!validLine(text)) throw new Error("请填写不超过 620 字的单行正文。");
  }

  get changes(): Fragment[] {
    return this.source.fragments.filter((row) => this.decisions.has(row.id) && this.decisions.get(row.id) !== row.text);
  }

  decide(id: number, text?: string, origin: DecisionOrigin = "manual"): void {
    if (!this.complete || !this.options.proof || this.saved.proof) throw new Error("此稿当前不可改动。");
    const previous = this.decisions.get(id);
    const previousOrigin = this.decisionOrigins.get(id);
    const previousHand = previousOrigin === "manual" ? previous : undefined;
    const approvals: string[] = [];
    if (origin === "choice" && previousHand !== undefined) {
      throw new Error("手改优先。如需换用建议，请先撤回手改。");
    }
    if (text !== undefined) {
      this.checkDecision(id, text);
      this.decisions.set(id, text);
      this.decisionOrigins.set(id, origin);
    } else {
      this.decisions.delete(id);
      this.decisionOrigins.delete(id);
    }
    // Do not silently carry over an approval after its source was hand-corrected.
    if (!this.saved.study && origin === "manual" && previousHand !== text) {
      for (const t of this.themes) for (const p of t.points) {
        if (!p.ids.includes(id)) continue;
        const key = pointKey(t.title, p);
        if (this.paragraphs.get(key) === null) {
          approvals.push(key);
          this.paragraphs.delete(key);
        }
      }
    }
    try { this.checkpoint(); }
    catch (error) {
      // The previous wording, its protection and the related approvals form one decision.
      if (previous === undefined) this.decisions.delete(id);
      else this.decisions.set(id, previous);
      if (previousOrigin === undefined) this.decisionOrigins.delete(id);
      else this.decisionOrigins.set(id, previousOrigin);
      for (const key of approvals) this.paragraphs.set(key, null);
      throw error;
    }
  }

  handCorrections(point: Point): Fragment[] {
    if (!this.decisionOrigins.size) return [];
    // Ignore punctuation, except for numeric separators (1.5 and 15 must stay distinct).
    const clean = (s: string): string => s.replace(/[\s，。！？、,.?!]/g, (mark, pos: number) =>
      /[.,，]/.test(mark) && /\d/.test(s.charAt(pos - 1)) && /\d/.test(s.charAt(pos + 1)) ? mark : "");
    const prose = clean(point.text || "");
    return point.ids.map((id) => this.source.fragments[id - 1]!).filter((row) => {
      if (this.decisionOrigins.get(row.id) !== "manual") return false;
      const corrected = clean(this.decisions.get(row.id)!);
      const before = clean(row.text);
      if (corrected === before || (corrected && prose.includes(corrected) && !prose.includes(before))) return false;
      // A sentence can be rephrased around a corrected term. Match that term
      // with a few neighbours rather than forcing identical punctuation/order.
      let start = 0, end = 0;
      while (start < Math.min(before.length, corrected.length) && before[start] === corrected[start]) start++;
      while (end < Math.min(before.length, corrected.length) - start &&
        before[before.length - 1 - end] === corrected[corrected.length - 1 - end]) end++;
      const phrase = (s: string): string => s.slice(Math.max(0, start - 2), s.length - Math.max(0, end - 2));
      return phrase(corrected).length < 3 || !prose.includes(phrase(corrected)) || prose.includes(phrase(before));
    });
  }

  articleText(key: string, point: Point): { text: string; warning: string; manual: boolean } {
    const choice = this.paragraphs.get(key);
    const manual = typeof choice === "string";
    const check = this.saved.study ? this.heldAtSave.has(key) : this.handCorrections(point).length > 0;
    const warning = choice !== undefined ? "" : check ?
      "所引原句有手动校订，请对照" : point.issue || "";
    return { text: choice ?? point.text!, warning, manual };
  }

  markSaved(product: Product, path: string): void {
    if (product === "study" && !this.legacy) {
      for (const theme of this.themes) for (const point of this.ordered(theme, false)) {
        const key = pointKey(theme.title, point);
        if (!this.paragraphs.has(key) && this.handCorrections(point).length) this.heldAtSave.add(key);
      }
    }
    this.saved[product] = path;
    this.checkpoint();
  }

  reviewParagraph(key: string, text?: string | null): void {
    if (this.legacy || !this.studyReady || this.saved.study ||
      !this.themes.some((t) => t.points.some((p) => p.text && pointKey(t.title, p) === key))) {
      throw new Error("找不到可编辑的段落。");
    }
    if (text === null && typeof this.paragraphs.get(key) === "string") throw new Error("请先撤回手改。");
    if (typeof text === "string" && !validLine(text, MAX_PARAGRAPH)) {
      throw new Error("请填写不超过 " + MAX_PARAGRAPH + " 字的单段正文。");
    }
    const previous = this.paragraphs.get(key);
    if (text === undefined) this.paragraphs.delete(key);
    else this.paragraphs.set(key, text);
    try { this.checkpoint(); }
    catch (error) {
      if (previous === undefined) this.paragraphs.delete(key);
      else this.paragraphs.set(key, previous);
      throw error;
    }
  }

  hide(key: string, hide: boolean): void {
    if (!this.studyReady || this.saved.study) throw new Error("此稿当前不可改动。");
    const previous = this.hidden.has(key);
    if (hide) this.hidden.add(key);
    else this.hidden.delete(key);
    try { this.checkpoint(); }
    catch (error) {
      if (previous) this.hidden.add(key);
      else this.hidden.delete(key);
      throw error;
    }
  }

  classify(key: string, kind?: Kind): void {
    if (!this.studyReady || this.saved.study) throw new Error("此稿当前不可改动。");
    const previous = this.labels.get(key);
    if (kind) this.labels.set(key, kind);
    else this.labels.delete(key);
    try { this.checkpoint(); }
    catch (error) {
      if (previous) this.labels.set(key, previous);
      else this.labels.delete(key);
      throw error;
    }
  }

  ordered(theme: Theme, showSkipped: boolean): Point[] {
    const list = theme.points.filter((p) => showSkipped || !this.hidden.has(pointKey(theme.title, p)));
    if (!this.legacy) return list;
    return KINDS.flatMap((kind) => list.filter((p) => (this.labels.get(pointKey(theme.title, p)) ?? p.kind) === kind));
  }

  pause(): void { this.controller?.abort(); }

  /** One invocation is exactly one user authorization. Each remaining block gets at most one POST. */
  async run(app: App, key: string, changed: () => void, send = postModel): Promise<void> {
    if (this.running || this.complete) return;
    checkKey(key, this.options);
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    try {
      const limit = this.remaining;
      for (let i = 0; i < limit && !signal.aborted; i++) {
        await verifySource(app, this.source);
        if (signal.aborted) break;
        const step = this.plan.steps[this.reports.length]!;
        const input = inputsFor(step, this.reports, this.inputs);
        const messages = messagesFor(step, input, this.options, this.plan);
        this.calls++;
        this.outstanding = true;
        try { this.checkpoint(); }
        catch (error) { this.calls--; this.outstanding = false; throw error; }
        this.started = Date.now();
        changed();
        if (signal.aborted) break;
        const reply = await send(this.options, key, messages, signal);
        if (signal.aborted) break;
        this.accept(parseAnswer(reply), input, Math.max(1, Date.now() - this.started));
        this.started = undefined;
        this.outstanding = false;
        this.checkpoint();
        changed();
      }
    } finally { this.started = undefined; this.controller = undefined; changed(); }
  }
}
