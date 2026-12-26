import { normalizePath, TFile, type App } from "obsidian";
import type { ExtractResult, YueSettings } from "./contracts";
import type { BackendClient } from "./backend";
import { fileExtensionFromUrl, noteFilename, safeFolder, safePathSegment, validId } from "./utils";
import { clippingBody, noteBody } from "./markdown";

async function ensureFolder(app: App, folder: string): Promise<void> {
  let current = "";
  for (const segment of safeFolder(folder).split("/")) {
    current = current ? `${current}/${segment}` : segment;
    const existing = app.vault.getAbstractFileByPath(current);
    if (existing instanceof TFile) throw new Error(`同名文件挡住了目录 · ${current}`);
    if (!existing) await app.vault.createFolder(current);
  }
}

function availablePath(app: App, folder: string, filename: string): string {
  const path = normalizePath(`${safeFolder(folder)}/${filename}`);
  if (!app.vault.getAbstractFileByPath(path)) return path;
  const point = path.lastIndexOf(".");
  for (let i = 2; i <= 1000; i++) {
    const proposed = `${path.slice(0, point)} (${i})${path.slice(point)}`;
    if (!app.vault.getAbstractFileByPath(proposed)) return proposed;
  }
  throw new Error("同名文件太多，请更换标题。");
}

async function saveImages(app: App, settings: YueSettings, client: BackendClient, result: ExtractResult): Promise<string[]> {
  if (!settings.saveImages || result.content_type !== "image" || !result.images?.length) return [];
  const folder = safeFolder(`${settings.attachmentFolder}/${result.video_id}`);
  const images: { name: string; bytes: ArrayBuffer }[] = [];
  let size = 0;
  for (const url of result.images) {
    const bytes = await client.download(url);
    size += bytes.byteLength;
    if (size > 96 * 1024 * 1024) throw new Error("这组原图超过 96 MB。可关闭「保存图文图片」后重试。");
    const ext = fileExtensionFromUrl(client.mediaUrl(url));
    images.push({ name: `image-${String(images.length + 1).padStart(2, "0")}.${ext}`, bytes });
  }
  // Finish downloading the whole set before adding any files to the vault.
  await ensureFolder(app, folder);
  const paths: string[] = [];
  for (const image of images) {
    const path = availablePath(app, folder, image.name);
    paths.push((await app.vault.createBinary(path, image.bytes)).path);
  }
  return paths;
}

export async function writeKnowledgeNote(app: App, settings: YueSettings, client: BackendClient,
  result: ExtractResult, sourceUrl: string, thought = ""): Promise<TFile> {
  const id = validId(result.video_id);
  if (!id || typeof result.text !== "string" || (!result.text.trim() && !result.images?.length)) {
    throw new Error("没有可保存的作品编号或内容，请换一种提取方式。");
  }
  const folder = safeFolder(settings.noteFolder);
  await ensureFolder(app, folder);
  const path = availablePath(app, folder, noteFilename(result.title || "", id));
  const images = await saveImages(app, settings, client, result);
  // Reading preferences never discard source positions or image numbers.
  return app.vault.create(path, noteBody(result, sourceUrl, images, thought));
}

export async function createDocument(app: App, folder: string, title: string,
  body: (path: string) => string, extension: "md" | "canvas" = "md"): Promise<TFile> {
  await ensureFolder(app, folder);
  const path = availablePath(app, folder, safePathSegment(title, "摘录") + "." + extension);
  return app.vault.create(path, body(path));
}

export function writeClipping(app: App, settings: YueSettings, title: string, text: string): Promise<TFile> {
  const heading = title.trim() || "文字摘录 " + new Date().toISOString().slice(0, 10);
  return createDocument(app, `${settings.noteFolder}/摘录`, heading,
    () => clippingBody(heading, text, true, new Date().toISOString()));
}
