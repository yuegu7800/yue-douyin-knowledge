import { BATCH_SIZE, type Candidate, type DiscoveryItem, type TranscriptMode } from "./contracts";
import { douyinUrl, idFromUrl, validId } from "./utils";

export type Kind = "all" | "video" | "image";
export type Availability = "new" | "queued" | "saved";

function field(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, limit) : "";
}

/** Cover previews are optional. Never load an arbitrary URL from a service response. */
export function coverUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return;
    if (!/\.(?:douyinpic|douyincdn|byteimg|douyinstatic|douyinvod)\.com$/i.test(url.hostname)) return;
    return url.href;
  } catch { return; }
}

export function normalizeResults(raw: unknown): DiscoveryItem[] {
  if (!Array.isArray(raw)) return [];
  const works = new Map<string, DiscoveryItem>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = validId(item.video_id);
    const link = typeof item.source_url === "string" && douyinUrl(item.source_url);
    if (!id || !link || idFromUrl(link) !== id || works.has(id)) continue;
    const image = link.includes("/note/") || item.content_type === "image";
    const seconds = item.duration_seconds;
    works.set(id, {
      video_id: id, title: field(item.title, 500) || "抖音作品 " + id, author: field(item.author, 120),
      content_type: image ? "image" : "video",
      source_url: "https://www.douyin.com/" + (image ? "note/" : "video/") + id,
      cover_url: coverUrl(item.cover_url),
      duration_seconds: !image && typeof seconds === "number" && seconds >= 1 && seconds <= 86400 ?
        Math.round(seconds) : undefined,
    });
    if (works.size >= 30) break;
  }
  return [...works.values()];
}

/** One selection persists across local filters. A search never imports by itself. */
export class DiscoverySelection {
  readonly chosen = new Set<string>();
  kind: Kind = "all";
  terms = "";
  onlyNew = false;

  constructor(readonly items: DiscoveryItem[], readonly status: (item: DiscoveryItem) => Availability) {}

  visible(): DiscoveryItem[] {
    const words = this.terms.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return this.items.filter((item) => {
      if (this.kind !== "all" && this.kind !== item.content_type) return false;
      if (this.onlyNew && this.status(item) !== "new") return false;
      const title = (item.title + " " + item.author).toLocaleLowerCase();
      return words.every((word) => title.includes(word));
    });
  }

  select(item: DiscoveryItem, on: boolean): boolean {
    const id = item.video_id;
    if (on) {
      if (!this.items.includes(item) || this.status(item) !== "new" ||
        (!this.chosen.has(id) && this.chosen.size >= BATCH_SIZE)) return false;
      this.chosen.add(id);
    } else this.chosen.delete(id);
    return true;
  }

  selectVisible(): void {
    for (const item of this.visible()) this.select(item, true);
  }

  refresh(): void {
    for (const item of this.items) if (this.status(item) !== "new") this.chosen.delete(item.video_id);
  }

  candidates(mode: TranscriptMode, thought: string): Candidate[] {
    this.refresh();
    return this.items.filter((row) => this.chosen.has(row.video_id)).map((row) => ({
      knownId: row.video_id, title: row.title, input: row.source_url, mode, thought: thought.trim() || undefined,
    }));
  }
}
