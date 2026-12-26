import { TFile, type App } from "obsidian";
import { dialogueCanvas } from "./canvas";
import { dialogueBody, entryFromMetadata, withBody, type Dialogue, type Entry } from "./reading";
import { createDocument } from "./note-writer";
import { safePathSegment, validId } from "./utils";

export class Library {
  private index?: Map<string, TFile>;
  private readonly recent = new Map<string, TFile>();

  constructor(private readonly app: App) {}

  invalidate(file?: TFile): void {
    this.index = undefined;
    if (file) {
      for (const [id, pending] of this.recent) {
        if (pending === file) this.recent.delete(id);
      }
    }
  }

  remember(id: string, file: TFile): void {
    // Obsidian's metadata cache can lag behind the write by several frames.
    this.recent.set(id, file);
    this.index?.set(id, file);
  }

  lookup(id?: string): TFile | undefined {
    if (!id) return;
    if (!this.index) {
      this.index = new Map();
      for (const file of this.app.vault.getMarkdownFiles()) {
        const front = this.app.metadataCache.getFileCache(file)?.frontmatter;
        if (front?.source_scout_export === true) continue;
        const key = validId(front?.douyin_id);
        if (key) {
          const duplicate = this.index.get(key);
          const hasText = (note: TFile): boolean => this.app.metadataCache.getFileCache(note)
            ?.headings?.some((heading) => heading.level === 2 && /^(文案|正文|原文|转写文本|字幕)$/.test(heading.heading)) ?? false;
          if (!duplicate || (!hasText(duplicate) && hasText(file))) this.index.set(key, file);
        }
      }
    }
    const file = this.recent.get(id) || this.index.get(id);
    if (file && this.app.vault.getAbstractFileByPath(file.path) === file) return file;
    return;
  }

  // A reload can occur between creating the note and removing its job from data.json.
  // Before the metadata index is ready, also check our own filenames and frontmatter.
  async findPendingNote(id: string): Promise<TFile | undefined> {
    if (!validId(id)) return;
    const suffix = new RegExp("-" + id + "(?: \\(\\d+\\))?\\.md$");
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!suffix.test(file.path)) continue;
      const text = await this.app.vault.cachedRead(file);
      if (text.startsWith('---\ndouyin_id: "' + id + '"\n') || text.startsWith('---\r\ndouyin_id: "' + id + '"\r\n')) {
        this.remember(id, file);
        return file;
      }
    }
    return;
  }

  async read(isCurrent: () => boolean, progress: (loaded: number, total: number) => void): Promise<Entry[]> {
    const eligible: { file: TFile; entry: Entry }[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      const front = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!front) continue;
      const entry = entryFromMetadata(file.path, front, file.stat.mtime);
      if (entry) eligible.push({ file, entry });
    }
    eligible.sort((a, b) => b.entry.date - a.entry.date);
    const entries: Entry[] = [];
    for (let i = 0; i < eligible.length && isCurrent(); i += 12) {
      progress(i, eligible.length);
      const batch = await Promise.all(eligible.slice(i, i + 12).map(async ({ file, entry }) => {
        try {
          if (file.stat.size > 2 * 1024 * 1024) return entry;
          return withBody(entry, await this.app.vault.cachedRead(file));
        } catch {
          // A file synced away or renamed during the scan must not hide other notes.
          return entry;
        }
      }));
      entries.push(...batch);
    }
    return entries;
  }

  async writeDialogue(draft: Dialogue, noteFolder: string, format: "md" | "canvas" = "md"): Promise<TFile> {
    const { left, right, bridge } = draft.pair;
    const title = bridge ? `对读 · ${bridge}` :
      `对读 · ${safePathSegment(left.title, "一", 18)} × ${safePathSegment(right.title, "二", 18)}`;
    const source = (entry: Entry): TFile => {
      const file = this.app.vault.getAbstractFileByPath(entry.path);
      if (!(file instanceof TFile)) throw new Error("有一篇来源笔记已移动，请刷新回看列表。");
      return file;
    };
    source(left);
    source(right);
    return createDocument(this.app, `${noteFolder}/对读`, title, (target) =>
      format === "canvas" ? dialogueCanvas(draft, title) :
        dialogueBody(draft, (entry) => this.app.fileManager.generateMarkdownLink(
          source(entry), target, entry.section ? "#" + entry.section : undefined),
          title, new Date().toISOString()), format);
  }
}
