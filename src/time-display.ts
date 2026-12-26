import { MarkdownRenderChild, type MarkdownPostProcessorContext } from "obsidian";
import { isTranscript, transcriptTimes } from "./timestamps";

/** Mark only rendered cues that also match the source line. Never edit the file or the editor. */
export class TimeDisplay {
  private readonly sections = new Set<HTMLElement>();
  private last?: { text: string; times: Map<number, string> };

  constructor(private visible: boolean) {}

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const el of this.sections) el.classList.toggle("yue-hide-times", !visible);
  }

  render(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    if (!isTranscript(ctx.frontmatter) || !el.querySelector("p > code")) return;
    const info = ctx.getSectionInfo(el);
    if (!info) return;
    if (this.last?.text !== info.text) this.last = { text: info.text, times: transcriptTimes(info.text) };
    const { times } = this.last;
    if (!times.size) return;
    const paragraph = el.querySelector("p");
    if (!paragraph || paragraph.closest("blockquote, li, pre, table")) return;
    let line = info.lineStart;
    let start = true;
    let marked = false;
    for (const node of Array.from(paragraph.childNodes)) {
      if (node.nodeName === "BR") { line++; start = true; continue; }
      if (node.nodeType === 3 && !node.textContent?.trim()) continue;
      if (start && node.nodeName === "CODE" && times.get(line) === node.textContent) {
        (node as HTMLElement).classList.add("yue-timecode");
        marked = true;
      }
      start = false;
    }
    if (!marked || this.sections.has(el)) return;
    el.classList.toggle("yue-hide-times", !this.visible);
    this.sections.add(el);
    const child = new MarkdownRenderChild(el);
    child.register(() => this.clear(el));
    ctx.addChild(child);
  }

  private clear(el: HTMLElement): void {
    if (!this.sections.delete(el)) return;
    el.classList.remove("yue-hide-times");
    el.querySelectorAll(".yue-timecode").forEach((node) => node.classList.remove("yue-timecode"));
    if (!this.sections.size) this.last = undefined;
  }

  dispose(): void {
    for (const el of this.sections) this.clear(el);
    this.last = undefined;
  }
}
