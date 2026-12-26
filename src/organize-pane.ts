import { FuzzySuggestModal, Notice, type App, type TFile } from "obsidian";
import { recoveryText } from "./errors";
import { OrganizeJob, PRODUCTS, readSource, type SourceRequest } from "./organize-job";
import { checkKey, cleanConnection, CONTEXT_K, isLocal, modelUrl, type Preferences } from "./organize-model";
import { breakdown, planFor, stepName } from "./organize-plan";
import { describeScope, type Source } from "./organize-source";
import { pointKey } from "./organize-logic";
import { OrganizeView, originalList } from "./organize-view";
import { versions } from "./organize-writer";
import { button, hint, icon, warn, type Studio } from "./ui";
import { isRecord } from "./utils";

function duration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return seconds + " 秒";
  return Math.floor(seconds / 60) + " 分 " + seconds % 60 + " 秒";
}

class ChooseNote extends FuzzySuggestModal<TFile> {
  constructor(app: App, private chosen: (file: TFile) => void) {
    super(app);
    this.setPlaceholder("按文件名查找一篇 Markdown 笔记");
  }
  override getItems(): TFile[] { return this.app.vault.getMarkdownFiles(); }
  override getItemText(item: TFile): string { return item.path; }
  override onChooseItem(item: TFile): void { this.chosen(item); }
}

function toggle(root: HTMLElement, label: string, checked: boolean): HTMLInputElement {
  const row = root.createEl("label", { cls: "yue-row yue-tight yue-o-check" });
  const input = row.createEl("input", { type: "checkbox", attr: { "aria-label": label } });
  row.createSpan({ text: label });
  input.checked = checked;
  return input;
}

function field(root: HTMLElement, name: string, value: string, placeholder: string, secret = false): HTMLInputElement {
  const group = root.createEl("label", { cls: "yue-o-field" });
  group.createSpan({ text: name });
  const item = group.createEl("input", { type: secret ? "password" : "text", attr: {
    "aria-label": name, placeholder, autocomplete: "off", spellcheck: "false", maxlength: secret ? 4096 : 500,
  } });
  item.value = value;
  return item;
}

export class OrganizePane {
  private job?: OrganizeJob;
  private sequence = 0;
  private initialized = false;
  private get app(): App { return this.host.plugin.app; }
  private get storage() { return this.host.plugin.organizeProgress; }

  constructor(private host: Studio, private root: HTMLElement) {
    root.addClass("yue-organize");
  }

  show(): void {
    if (!this.initialized) {
      this.initialized = true;
      try { this.home(); } catch (error) { warn(error); }
    }
  }

  close(): void {
    this.sequence++;
    this.job?.pause();
    this.root.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((field) => { field.value = ""; });
  }

  private reset(): void {
    this.root.empty();
    if (this.root.parentElement && !this.root.hidden) this.root.parentElement.scrollTop = 0;
  }

  private home(): void {
    this.sequence++;
    this.reset();
    this.job = undefined;
    const stored = this.storage.read();
    if (stored) {
      const name = isRecord(stored) && typeof stored.path === "string" ? stored.path : "待核对的原稿";
      const title = this.root.createDiv({ cls: "yue-o-heading" });
      title.createEl("strong", { text: "上次整理" });
      hint(title, name);
      const bar = this.root.createDiv({ cls: "yue-row yue-o-bar" });
      button(bar, "查看进度", "history", async () => {
        const n = ++this.sequence;
        const job = await OrganizeJob.restore(this.app, this.storage);
        if (n !== this.sequence || !this.host.active()) return;
        this.job = job;
        if (job.complete) this.review(job);
        else this.confirm(job, true);
      }, "yue-primary");
      this.discard(bar, () => this.home());
      hint(this.root, "只在本机暂存一篇。查看进度不会向模型发送资料。开始新稿前请先保存或清除上次进度。");
      return;
    }
    const title = this.root.createDiv({ cls: "yue-o-heading" });
    title.createEl("strong", { text: "整理一篇笔记" });
    hint(title, "从转写或普通笔记开始。原稿始终保留，整理后分别另存。");
    const active = this.app.workspace.getActiveFile();
    if (active && /\.md$/i.test(active.path)) {
      const here = this.root.createDiv({ cls: "yue-row yue-o-current" });
      icon(here, "file-text");
      const name = here.createDiv({ cls: "yue-fill" });
      name.createEl("strong", { text: active.basename });
      hint(name, "当前笔记");
      button(here, "选用当前笔记", "", () => this.choose({ path: active.path }), "yue-primary");
    }
    const actions = this.root.createDiv({ cls: "yue-row yue-o-bar" });
    button(actions, active ? "选择其他笔记" : "选择一篇笔记", "folder-open", () => {
      new ChooseNote(this.app, (file) => { void this.choose({ path: file.path }).catch(warn); }).open();
    }, active ? "yue-link" : "yue-primary");
    hint(this.root, "只想处理几句话？在编辑器中选中文字，右键选择「用探知整理选中文字」。");
    const list = this.root.createDiv({ cls: "yue-o-intro" });
    for (const [label, copy] of [["忠实校订稿", "逐条核对错字、断句和字幕冲突。"],
      ["学习笔记", "通读全文，写成分节笔记。每段都能回查依据。"]] as const) {
      const item = list.createDiv();
      item.createEl("strong", { text: label });
      hint(item, copy);
    }
    hint(this.root, "选稿后可配置本地或兼容模型。每次调用前都会先核对发送范围。");
  }

  private discard(bar: HTMLElement, back: () => void): void {
    const clear = button(bar, "清除本机进度", "", () => {
      if (clear.dataset.ready === "yes") {
        this.storage.write(null);
        this.home();
        return;
      }
      clear.dataset.ready = "yes";
      clear.setText("确认清除未保存的整理结果");
      button(bar, "取消", "", back, "yue-link");
    }, "yue-link");
    clear.title = "不会删除原稿或已保存的成稿";
  }

  async choose(request: SourceRequest): Promise<void> {
    if (this.job?.running) { new Notice("请先暂停当前整理。"); return; }
    if (this.storage.read() && !this.job?.finished) {
      this.home();
      new Notice("已有一篇暂存的整理进度，请先查看或清除。");
      return;
    }
    const next = ++this.sequence;
    const source = await readSource(this.app, request);
    if (!this.host.active() || this.sequence !== next) return;
    this.job = undefined;
    this.prepare(source, { ...this.host.plugin.organizePreferences });
  }

  private heading(source: Source, back?: () => void): void {
    const row = this.root.createDiv({ cls: "yue-row yue-o-heading" });
    const title = row.createDiv({ cls: "yue-fill" });
    title.createEl("strong", { text: source.path.split("/").pop()!.replace(/\.md$/i, "") }).title = source.path;
    hint(title, describeScope(source));
    if (back) button(row, "换一篇", "arrow-left-right", back, "yue-link");
  }

  private previous(source: Source): void {
    const all = [...versions(this.app, source, "proof"), ...versions(this.app, source, "study")];
    if (!all.length) return;
    const group = this.root.createEl("details", { cls: "yue-o-details" });
    group.createEl("summary", { text: "已保存 " + all.length + " 份 · 再次生成会先比较差异" });
    for (const file of all) {
      const row = group.createDiv({ cls: "yue-row yue-o-bar" });
      button(row, file.basename, "file-text", () => this.host.openNote(file.path), "yue-link");
    }
  }

  private prepare(source: Source, options: Preferences, previous?: OrganizeJob): void {
    this.reset();
    this.heading(source, () => this.home());
    if (previous) hint(this.root, "正在重新规划。原进度保留到下一次确认发送，可从「查看进度」返回。").addClass("yue-o-warning");
    this.previous(source);
    const preview = this.root.createEl("details", { cls: "yue-o-details" });
    preview.createEl("summary", { text: "查看原文范围" });
    preview.addEventListener("toggle", () => {
      if (preview.open && preview.childElementCount === 1) originalList(preview, source.fragments);
    });
    const section = this.root.createDiv({ cls: "yue-o-options" });
    const products = section.createDiv({ cls: "yue-row yue-o-bar" });
    const proof = toggle(products, PRODUCTS.proof, options.proof);
    const study = toggle(products, PRODUCTS.study, options.study);
    const choice = hint(section);
    const evidence = hint(section, source.evidence === "captions" ?
      "原稿来自字幕。字幕和语音都可能有误，遇到分歧请核对画面。手动校订优先。" :
      "原稿来自语音转写，未使用画面字幕。专名和数字请对照原片。");
    const optional = this.root.createEl("details", { cls: "yue-o-details" });
    optional.createEl("summary", { text: "口语与领域词库" });
    const concise = toggle(optional, "精简重复的语气词", options.concise);
    const words = optional.createEl("textarea", { attr: { "aria-label": "领域词库", rows: 3, maxlength: 2000,
      placeholder: "每行一个术语，也可以写成「小到=小刀」" } });
    words.value = options.terms;
    hint(optional, "词库在本机比对，只提出建议。已知术语会受到保护。");
    const model = this.root.createEl("details", { cls: "yue-o-details" });
    const summary = model.createEl("summary", { text: options.model ? "模型 · " + options.model : "配置整理模型" });
    model.open = !options.model || !!previous;
    const endpoint = field(model, "接口地址", options.endpoint, "本机或外部 HTTPS，填写到 /v1");
    const modelName = field(model, "模型名", options.model, "服务商列出的型号，请勿填写网址");
    const size = model.createEl("label", { cls: "yue-o-field" });
    size.createSpan({ text: "上下文" });
    const context = size.createEl("select", { cls: "dropdown", attr: { "aria-label": "模型上下文" } });
    for (const k of CONTEXT_K) context.createEl("option", { value: String(k), text: k ? k + "K tokens" : "估算 · 本机 8K / 外部 64K" });
    context.value = String(options.contextK);
    hint(model, "按服务商实际可用的上下文选择。探知会预留回答空间，不会自动查询服务商。");
    const keySetup = this.keys(model, () => ({ ...options, endpoint: endpoint.value, model: modelName.value, terms: words.value }));
    hint(model, "兼容 OpenAI Chat Completions。接口会追加 /chat/completions，地址中请勿放入密钥。");
    modelName.addEventListener("change", () => summary.setText("模型 · " + (modelName.value.trim() || "未填写")));
    endpoint.addEventListener("input", keySetup.reset);
    const estimate = hint(section);
    estimate.addClass("yue-o-estimate");
    const actions = this.root.createDiv({ cls: "yue-row yue-actions" });
    const values = (allowEmpty: boolean): Preferences => {
      const value = { proof: proof.checked, study: study.checked, concise: concise.checked, terms: words.value.trim(),
        contextK: Number(context.value),
        ...cleanConnection({ endpoint: endpoint.value, model: modelName.value }, allowEmpty) };
      checkKey(keySetup.value() || this.host.plugin.modelKeys.session(value.endpoint), value);
      return value;
    };
    button(actions, "记为本库默认", "bookmark", async () => {
      const value = values(true);
      await this.host.plugin.saveOrganizePreferences(value);
      new Notice("已记住本库选项和接口配置。密钥和发送授权不在其中。");
    }, "yue-link");
    actions.createSpan({ cls: "yue-fill" });
    const proceed = button(actions, "核对发送范围", "arrow-right", () => {
      if (!proof.checked && !study.checked) { this.home(); new Notice("保留原稿，未调用模型。"); return; }
      const value = values(false);
      const job = new OrganizeJob(source, value, this.storage);
      keySetup.apply(value);
      this.confirm(job, false, "", previous);
    }, "yue-primary");
    const refresh = (): void => {
      const only = !proof.checked && !study.checked;
      model.hidden = only;
      evidence.hidden = only || !source.evidence;
      optional.hidden = !proof.checked;
      choice.setText(only ? "只保留原稿，不调用 AI。" : study.checked ?
        "学习笔记会写成可直接阅读的正文，每段附出处。原稿保留。" : "逐句检查错字和断句，原稿保留。");
      estimate.hidden = only;
      if (!only) {
        try {
          const plan = planFor(source, { ...options, endpoint: endpoint.value, proof: proof.checked, study: study.checked,
            contextK: Number(context.value) });
          estimate.setText(plan.steps.length === 1 ? breakdown(plan.steps) : breakdown(plan.steps) + "　·　最多 " + plan.steps.length + " 次");
        } catch { estimate.setText("填写接口地址后估算调用次数。"); }
      }
      proceed.setText(only ? "只保留原稿" : "核对发送范围");
    };
    proof.addEventListener("change", refresh);
    study.addEventListener("change", refresh);
    context.addEventListener("change", refresh);
    endpoint.addEventListener("change", refresh);
    endpoint.addEventListener("input", refresh);
    refresh();
  }

  private keys(root: HTMLElement, current: () => Preferences) {
    const keys = this.host.plugin.modelKeys;
    const secret = field(root, "密钥", "", "可选，仅用于该地址的授权请求", true);
    const bar = root.createDiv({ cls: "yue-row yue-o-bar" });
    const remember = keys.supported ? toggle(bar, "用 Obsidian 密钥存储记住", false) : undefined;
    const detail = hint(root);
    const status = (): void => {
      const inUse = !!keys.session(current().endpoint);
      detail.setText(inUse ? "本次开库已为该地址设置密钥。留空会沿用。" : "默认只在本次开库使用。");
    };
    if (remember) button(bar, "读取此地址的密钥", "key-round", () => {
      const input = current();
      const conn = cleanConnection(input, true);
      keys.load(conn.endpoint);
      secret.value = "";
      status();
    }, "yue-link");
    button(bar, "不用密钥", "", () => {
      keys.clear();
      secret.value = "";
      if (remember) remember.checked = false;
      status();
    }, "yue-link");
    status();
    return {
      reset: () => { secret.value = ""; if (remember) remember.checked = false; status(); },
      value: () => secret.value.trim(),
      apply: (options: Preferences): void => {
        const key = secret.value.trim();
        checkKey(key || keys.session(options.endpoint), options);
        if (key) keys.use(options.endpoint, key, !!remember?.checked);
        secret.value = "";
      },
    };
  }

  private confirm(job: OrganizeJob, resume: boolean, problem = "", previous?: OrganizeJob): void {
    this.reset();
    this.heading(job.source);
    const options = job.options;
    const local = isLocal(options.endpoint);
    const keys = this.host.plugin.modelKeys;
    const actions = this.root.createDiv({ cls: "yue-o-summary" });
    actions.createEl("strong", { text: (resume ? "继续整理" : "本次整理") + " · " +
      [options.proof ? PRODUCTS.proof : "", options.study ? PRODUCTS.study : ""].filter(Boolean).join("、") });
    const dl = actions.createEl("dl");
    const row = (name: string, value: string): void => {
      dl.createEl("dt", { text: name });
      dl.createEl("dd", { text: value });
    };
    row(local ? "本机接口" : "外部接口", modelUrl(options));
    row("模型", options.model);
    if (job.source.evidence) row("原稿来源", job.source.evidence === "speech" ? "语音转写" : "字幕文本");
    const remaining = job.plan.steps.slice(job.reports.length);
    const rows = job.remainingRows;
    const merging = remaining.some((s) => s.kind === "merge");
    const repeat = remaining.some((s) => s.kind === "proof") && remaining.some((s) => s.kind === "study" || s.kind === "chapter");
    row("处理计划", breakdown(remaining));
    if (!job.legacy) row("上下文", job.plan.contextK + "K" + (options.contextK ? " · 手动指定" : " · 预估，请核对服务限制"));
    const content = [rows.length ? rows.length + " 段原文与编号" : "", merging ? "分章生成的要点与编号" : ""].filter(Boolean);
    row("发送内容", content.join("、") + "。" + (repeat ? "校订会再次发送对应原文。" : "") +
      "不附文件名、路径、词库及语音对照。");
    row("调用上限", "最多 " + job.remaining + " 次 · 价格未知，可能产生费用");
    if (resume) row("已验证", job.reports.length + " / " + job.blocks.length + " 步 · 已尝试 " + job.calls + " 次");
    if (rows.length) {
      const preview = this.root.createEl("details", { cls: "yue-o-details" });
      preview.createEl("summary", { text: "逐段核对待发原文" });
      preview.addEventListener("toggle", () => {
        if (preview.open && preview.childElementCount === 1) originalList(preview, rows, true);
      });
    }
    if (merging) hint(this.root, "合稿只使用前几步提炼出的要点，发到同一模型。所有引用由本机映射回原稿。");
    if (resume && job.nextMerge.length) {
      const pending = this.root.createEl("details", { cls: "yue-o-details" });
      pending.createEl("summary", { text: "核对本次待合并的要点" });
      const list = pending.createDiv({ cls: "yue-o-list" });
      for (const item of job.nextMerge) list.createDiv({ text: item.id + "　" + item.text, cls: "yue-o-plain" });
    }
    if (job.legacy) hint(this.root, "旧任务可以继续按原句摘录。想生成全文笔记，请点「按新版重新规划」。").addClass("yue-o-warning");
    if (previous) hint(this.root, "确认发送后将从头开始，替换旧任务未保存的进度和核对结果。已存稿件与原稿不变。").addClass("yue-o-warning");
    if (problem) hint(this.root, problem).addClass("yue-o-warning");
    if (job.outstanding) hint(this.root, "上次请求缺少可用结果，可能已经计费。继续会重发该批。").addClass("yue-o-warning");
    let setup: ReturnType<OrganizePane["keys"]> | undefined;
    if (resume) {
      const group = this.root.createEl("details", { cls: "yue-o-details" });
      group.createEl("summary", { text: keys.session(options.endpoint) ? "密钥 · 本次开库已设置" : "密钥 · 未设置，可在这里补充" });
      setup = this.keys(group, () => options);
    } else hint(this.root, keys.session(options.endpoint) ? "随请求使用此地址的密钥。" : "本次不使用密钥。");
    hint(this.root, this.storage.durable ?
      "进度和待审文字暂存在本机。关闭面板会暂停，重新打开后需再次确认。" :
      "当前版本仅能在本次开库内暂存。退出库会丢失未保存的整理结果。");
    hint(this.root, local ? "请确认本机服务的处理方式。本机端口也可能转发请求。" :
      "内容将发送到上方外部服务，请检查隐私和计费规则。").addClass("yue-o-warning");
    const bar = this.root.createDiv({ cls: "yue-row yue-actions" });
    if (resume) {
      this.discard(bar, () => this.confirm(job, true));
      button(bar, job.legacy ? "按新版重新规划" : "调整后重新规划", "", () =>
        this.prepare(job.source, { ...options }, job), "yue-link");
      if (job.studyReady) button(bar, "查看学习笔记", "book-open", () => this.review(job), "yue-link");
    } else button(bar, "返回调整", "arrow-left", () => this.prepare(job.source, { ...options }, previous), "yue-link");
    bar.createSpan({ cls: "yue-fill" });
    const send = button(bar, (previous ? "替换进度并" : "") + (local ? "确认调用本机模型" : "确认发送至外部服务"), "", async () => {
      if (job.running || !send.isConnected || !this.host.active()) return;
      setup?.apply(options);
      send.disabled = true;
      this.job = job;
      await this.execute(job);
    }, "yue-primary");
  }

  private async execute(job: OrganizeJob): Promise<void> {
    this.reset();
    this.heading(job.source);
    const status = this.root.createDiv({ cls: "yue-o-summary", attr: { role: "status" } });
    const heading = status.createEl("strong");
    const progress = status.createEl("progress", { attr: { "aria-label": "整理进度" } });
    progress.max = job.blocks.length;
    const message = hint(status);
    const time = hint(status);
    const reading = this.root.createEl("details", { cls: "yue-o-details" });
    reading.hidden = true;
    reading.createEl("summary", { text: "先读学习笔记 · 校订继续进行" });
    reading.addEventListener("toggle", () => {
      if (!reading.open || reading.childElementCount > 1) return;
      const article = reading.createDiv({ cls: "yue-o-list" });
      for (const theme of job.themes) {
        const active = job.ordered(theme, false).filter((p) => p.text);
        if (!active.length) continue;
        article.createEl("h3", { text: theme.title, cls: "yue-o-section" });
        for (const point of active) {
          const key = pointKey(theme.title, point);
          const result = job.articleText(key, point);
          const label = result.manual ? "手改　" : result.warning || (job.labels.get(key) ?? point.kind) === "待核实" ? "待核实　" : "";
          article.createEl("p", { text: label + result.text });
        }
      }
      hint(article, "核对出处和待核实项后再另存。");
    });
    const clock = (): void => {
      const { elapsed, estimate } = job.timing();
      time.setText("已用 " + duration(elapsed) + (job.complete ? "" : job.blocks.length === 1 ? " · 正在等待本次回复" : estimate === undefined ?
        " · 首次响应后估算剩余时间" : estimate < 1000 ? " · 正在等待模型返回" : " · 按已完成步骤估计还需 " + duration(estimate)));
    };
    const render = (): void => {
      const step = job.plan.steps[job.reports.length];
      heading.setText(step ? stepName(step) : "可以核对成稿了");
      progress.value = job.reports.length;
      reading.hidden = !job.studyReady || job.complete || !job.themes.some((t) => t.points.some((p) => p.text));
      message.setText("已完成 " + job.reports.length + " / " + job.blocks.length + " 步 · " + job.options.model +
        (job.studyReady && !job.complete ? " · 学习笔记" + (job.saved.study ? "已保存" : "已生成") : ""));
      clock();
    };
    render();
    const bar = this.root.createDiv({ cls: "yue-row yue-actions" });
    button(bar, "暂停整理", "pause", () => job.pause());
    hint(this.root, "切换页面会继续。暂停或关闭面板会停止后续发送，已发出的请求可能仍会计费。");
    let problem = "";
    const timer = window.setInterval(clock, 1000);
    try { await job.run(this.app, this.host.plugin.modelKeys.session(job.options.endpoint), render); }
    catch (error) { problem = recoveryText(error); }
    finally { window.clearInterval(timer); }
    if (!this.host.active() || job !== this.job) return;
    if (job.complete) {
      if (problem) new Notice(problem);
      this.review(job);
    } else this.confirm(job, true, problem || "整理已暂停。");
  }

  private review(job: OrganizeJob): void {
    const view = new OrganizeView(this.host, this.root, job, () => this.home(), (bar) => {
      this.discard(bar, () => this.review(job));
    }, () => this.confirm(job, true));
    view.open();
  }
}
