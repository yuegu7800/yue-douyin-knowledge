import { Notice, setIcon } from "obsidian";
import { recoveryText } from "./errors";
import type YueDouyinKnowledgePlugin from "./main";
import type { Section } from "./contracts";

export interface Studio {
  plugin: YueDouyinKnowledgePlugin;
  navigate: (section: Section, text?: string) => void;
  openNote: (path: string) => Promise<void>;
  findRelated: (url: string) => void;
  readPair: (path?: string) => void;
  searchLocal: (text: string) => void;
  organize: (path: string) => void;
  proofread: (path: string) => Promise<void>;
  backFromReview: () => void;
  close: () => void;
  active: () => boolean;
}

export function icon(parent: HTMLElement, name: string): HTMLElement {
  const node = parent.createSpan({ cls: "yue-icon", attr: { "aria-hidden": "true" } });
  setIcon(node, name);
  return node;
}

export function warn(error: unknown): void { new Notice(recoveryText(error), 7000); }

export function button(parent: HTMLElement, label: string, symbol: string, run: () => void | Promise<void>,
  cls = "yue-button"): HTMLButtonElement {
  const node = parent.createEl("button", { cls, attr: { type: "button" } });
  if (symbol) icon(node, symbol);
  if (label) node.createSpan({ text: label });
  node.addEventListener("click", () => {
    try {
      const result = run();
      if (result) void result.catch(warn);
    } catch (error) { warn(error); }
  });
  return node;
}

export function tool(parent: HTMLElement, label: string, symbol: string, run: () => void | Promise<void>): HTMLButtonElement {
  const node = button(parent, "", symbol, run, "yue-tool");
  node.setAttr("aria-label", label);
  node.title = label;
  return node;
}

export function switcher<T extends string>(parent: HTMLElement, choices: Record<T, string>,
  selected: T, onSelect: (choice: T) => void): (choice: T) => void {
  const group = parent.createDiv({ cls: "yue-switcher" });
  const controls = new Map<T, HTMLElement>();
  const show = (choice: T): void => {
    controls.forEach((node, key) => node.setAttr("aria-pressed", String(choice === key)));
  };
  for (const key of Object.keys(choices) as T[]) {
    controls.set(key, button(group, choices[key], "", () => { show(key); onSelect(key); }, "yue-toggle"));
  }
  show(selected);
  return show;
}

export function hint(parent: HTMLElement, text = ""): HTMLElement {
  return parent.createDiv({ cls: "yue-hint", text });
}

export function message(parent: HTMLElement, title: string, body: string, symbol: string): HTMLElement {
  const box = parent.createDiv({ cls: "yue-message" });
  icon(box, symbol);
  const copy = box.createDiv({ cls: "yue-fill" });
  copy.createEl("strong", { text: title });
  hint(copy, body);
  return box;
}

export function art(parent: HTMLElement): void {
  const svg = parent.createSvg("svg", { cls: "yue-landscape", attr: {
    viewBox: "0 0 260 98", fill: "none", "aria-hidden": "true", focusable: "false",
  } });
  svg.createSvg("circle", { attr: { cx: 176, cy: 38, r: 22, fill: "currentColor", opacity: 0.13 } });
  svg.createSvg("path", { attr: { d: "M158 51a22 22 0 1 1 39-5", stroke: "currentColor", opacity: 0.8 } });
  for (let n = 0; n < 10; n++) {
    const y = n * 2.6;
    svg.createSvg("path", { attr: {
      d: `M4 ${90 + y} Q50 ${38 + y} 92 ${58 + y} T176 ${60 + y * 0.7} Q225 ${30 + y} 267 ${37 + y}`,
      stroke: "currentColor", opacity: 0.46 - n * 0.03,
    } });
  }
  for (let n = 0; n < 7; n++) {
    svg.createSvg("path", { attr: {
      d: `M33 ${86 + 3*n} C85 ${88 + 3*n} 93 ${25 + 3*n} 154 ${52 + 3*n} S229 ${82 + 3*n} 270 ${55 + 3*n}`,
      stroke: "currentColor", opacity: 0.52 - n * 0.045,
    } });
  }
  svg.createSvg("path", { attr: { d: "M82 29q5-1 7 3q1-6 8-7M108 19q4 0 6 3q2-4 6-4", stroke: "currentColor" } });
}
