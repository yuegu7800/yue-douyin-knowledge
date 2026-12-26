import { DEFAULT_SETTINGS, TRANSCRIPT_MODES, WHISPER_MODELS, type Candidate, type QueueItem, type YueSettings, type TranscriptMode } from "./contracts";

const DOUYIN_HOSTS = new Set([
  "douyin.com", "www.douyin.com", "v.douyin.com", "m.douyin.com",
  "iesdouyin.com", "www.iesdouyin.com",
]);

export function normalizeServerUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("请填写完整的服务地址。");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("服务地址只能使用 HTTP 或 HTTPS。");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("服务地址不能包含账号、密码、查询参数或片段。");
  }
  return parsed.href.replace(/\/+$/, "");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validId(value: unknown): string | undefined {
  // Treat work IDs as strings throughout. Most IDs exceed Number.MAX_SAFE_INTEGER.
  if (typeof value !== "string" && !(typeof value === "number" && Number.isSafeInteger(value))) return;
  const id = String(value).trim();
  return /^\d{1,30}$/.test(id) ? id : undefined;
}

export function douyinUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || !DOUYIN_HOSTS.has(url.hostname) ||
      url.port || url.username || url.password || value.includes("\\")) return;
    const modal = validId(url.searchParams.get("modal_id"));
    if (modal) return `https://www.douyin.com/video/${modal}`;
    const direct = url.pathname.match(/^\/(?:share\/)?(video|note)\/(\d{1,30})(?:\/|$)/);
    if (direct) return `https://www.douyin.com/${direct[1]}/${direct[2]}`;
    if (!url.pathname.replace(/\//g, "") || /^\/(?:search|user|tag|music|hashtag|live)(?:\/|$)/i.test(url.pathname)) return;
    url.hash = "";
    return url.href;
  } catch {
    return;
  }
}

export function idFromUrl(value: string): string | undefined {
  const link = douyinUrl(value);
  return link?.match(/^https:\/\/www\.douyin\.com\/(?:video|note)\/(\d+)$/)?.[1];
}

export function candidateKey(item: Candidate): string {
  return validId(item.knownId) || idFromUrl(item.input) || item.input.replace(/\/$/, "");
}

export function scanLinks(raw: string): { links: string[]; repeated: number; skipped: number } {
  const matches = raw.replace(/[\u200b\ufeff]/g, "").match(/https?:\/\/[^\s<>"'，。！？、；：【】（）《》“”‘’]+/gi) ?? [];
  const accepted = new Map<string, string>();
  let repeated = 0;
  let skipped = 0;
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[.,!?)\]}…;]+$/g, "");
    const link = cleaned.length < 4096 ? douyinUrl(cleaned) : undefined;
    if (!link) { skipped++; continue; }
    const key = candidateKey({ input: link });
    if (accepted.has(key)) repeated++;
    else accepted.set(key, link);
  }
  return { links: [...accepted.values()], repeated, skipped };
}

export function parseShareInputs(raw: string, maximum = 10): string[] {
  return scanLinks(raw).links.slice(0, maximum);
}

export function safePathSegment(value: string, fallback: string, size = 80): string {
  const cleaned = value.normalize("NFKC")
    .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ").trim()
    .slice(0, size).replace(/[\uD800-\uDBFF]$/, "").replace(/[. ]+$/g, "");
  return cleaned || fallback;
}

export function safeFolder(value: string): string {
  const name = value.trim().replace(/\\/g, "/");
  if (!name || name.startsWith("/") || name.split("/").some((part) =>
    !part.trim() || part.trim().startsWith(".") || /[. ]$/.test(part) ||
    /[<>:"|?*\p{Cc}#^[\]]/u.test(part) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)
  )) throw new Error("请使用库内普通文件夹，如 抖音知识库/摘录。");
  return name;
}

export function noteFilename(title: string, id: string): string {
  // Truncating the whole name used to remove the distinguishing ID.
  return `${safePathSegment(title, "抖音作品", 78 - id.length)}-${id}.md`;
}

export function yamlString(value: string): string {
  return JSON.stringify(value.split("\u0000").join(""));
}

export function joinUrl(baseUrl: string, pathOrUrl: string): string {
  const base = new URL(`${normalizeServerUrl(baseUrl)}/`);
  const target = new URL(pathOrUrl, base);
  if (target.origin !== base.origin || target.username || target.password) {
    throw new Error("图片地址不属于当前服务。");
  }
  return target.href;
}

export function fileExtensionFromUrl(value: string): string {
  const extension = new URL(value).pathname.match(/\.(jpe?g|png|webp|gif)$/i)?.[1]?.toLowerCase();
  return !extension || extension === "jpeg" ? "jpg" : extension;
}

export function isMode(value: unknown): value is TranscriptMode {
  return typeof value === "string" && Object.keys(TRANSCRIPT_MODES).includes(value);
}

export function readSettings(stored: Record<string, unknown>): YueSettings {
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of ["noteFolder", "attachmentFolder", "serverUrl"] as const) {
    const value = stored[key];
    if (typeof value === "string" && value.trim()) settings[key] = value.trim();
  }
  for (const key of ["timestamps", "saveImages", "openAfterCreate"] as const) {
    if (typeof stored[key] === "boolean") settings[key] = stored[key];
  }
  if (isMode(stored.transcriptMode)) settings.transcriptMode = stored.transcriptMode;
  if (typeof stored.whisperHints === "string") {
    settings.whisperHints = Array.from(stored.whisperHints.trim()).slice(0, 160).join("");
  }
  const model = WHISPER_MODELS.find((item) => item === stored.whisperModel);
  if (model) settings.whisperModel = model;
  const timeout = stored.requestTimeoutSeconds;
  if (typeof timeout === "number" && Number.isFinite(timeout)) {
    settings.requestTimeoutSeconds = Math.max(10, Math.min(3600, Math.round(timeout)));
  }
  return settings;
}

export function readQueue(value: unknown): QueueItem[] {
  if (!Array.isArray(value)) return [];
  const items: QueueItem[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.input !== "string") continue;
    const input = douyinUrl(item.input);
    if (!input) continue;
    items.push({
      input, knownId: validId(item.knownId) ?? idFromUrl(input),
      title: typeof item.title === "string" ? item.title : undefined,
      thought: typeof item.thought === "string" ? item.thought : undefined,
      mode: isMode(item.mode) ? item.mode : undefined,
      error: typeof item.error === "string" ? item.error : undefined,
      job: isRecord(item.job) && typeof item.job.id === "string" && /^[a-f0-9]{32}$/.test(item.job.id) &&
        typeof item.job.server === "string" && validId(item.knownId)
        ? { id: item.job.id, server: item.job.server,
          state: item.job.state === "running" || item.job.state === "completed" ? item.job.state : undefined }
        : undefined,
    });
  }
  return items;
}

export function clockLabel(seconds: number): string {
  const n = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(n / 3600000);
  const m = Math.floor(n / 60000) % 60;
  const s = Math.floor(n / 1000) % 60;
  const fraction = String(n % 1000).padStart(3, "0").replace(/0+$/, "");
  return (h ? `${h}:` : "") + `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` +
    (fraction ? `.${fraction}` : "");
}
