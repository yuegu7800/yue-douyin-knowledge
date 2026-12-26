import type { BackendClient } from "./backend";
import type { ExtractResult, JobUpdate, QueueItem, YueSettings } from "./contracts";
import { apiFailureToError, YueError } from "./errors";
import { clockLabel } from "./utils";

const labels = new Map([
  ["resolve", "解析作品"], ["download", "下载素材"], ["ocr", "识别字幕"],
  ["image_ocr", "识别图文"], ["audio_extract", "提取音频"],
  ["transcribe", "语音转写"], ["save", "整理结果"],
]);

export interface JobDisplay {
  label: string;
  elapsed?: string;
  position?: string;
  percent?: number;
}

export function jobDisplay(update: JobUpdate): JobDisplay {
  const display: JobDisplay = { label: labels.get(update.stage ?? "") ?? "后台提取" };
  const elapsed = update.elapsed_seconds;
  if (typeof elapsed === "number" && Number.isFinite(elapsed) && elapsed >= 0) {
    display.elapsed = clockLabel(Math.floor(elapsed));
  }
  const progress = update.progress;
  if (!progress || !Number.isFinite(progress.current) || progress.current < 0) return display;
  const { current, total, unit } = progress;
  if (unit !== "seconds" && unit !== "bytes" && unit !== "pages") return display;
  const format = (n: number): string => unit === "seconds" ? clockLabel(Math.floor(n)) :
    unit === "pages" ? String(Math.floor(n)) + " 页" : (n / 1048576).toFixed(1) + " MB";
  display.position = format(current);
  if (typeof total === "number" && Number.isFinite(total) && total > 0) {
    display.percent = Math.min(100, Math.floor(current * 100 / total));
    display.position += " / " + format(total);
  }
  return display;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const finish = (): void => {
      window.clearTimeout(handle);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const handle = window.setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

function transient(error: unknown): boolean {
  return error instanceof YueError &&
    (["BACKEND_UNREACHABLE", "REQUEST_TIMEOUT"].includes(error.code || "") ||
      [502, 503, 504].includes(error.status || 0));
}

export interface Tracking {
  save: () => Promise<void>;
  show: (detail: JobDisplay) => void;
  signal: AbortSignal;
  wait?: typeof delay;
}

/** Persist the identity before sending anything. A lost response can only trigger lookups. */
export async function followJob(
  row: QueueItem, settings: YueSettings, client: BackendClient, tracking: Tracking
): Promise<ExtractResult | undefined> {
  const { signal, show, wait = delay } = tracking;
  const fresh = !row.job;
  if (!row.job) {
    const id = window.crypto.randomUUID().replace(/-/g, "");
    row.job = { id, server: client.address };
    try { await tracking.save(); }
    catch (error) { row.job = undefined; throw error; }
  }
  if (signal.aborted) return;
  const { id, server } = row.job;
  if (server !== client.address || !client.isLocal) {
    throw new Error("请切回提交任务时使用的本机服务，再接收结果。");
  }
  let submit = fresh;
  let failures = 0;
  show({ label: fresh ? "提交任务" : "接收进度" });
  while (!signal.aborted) {
    let reply: JobUpdate;
    try {
      reply = submit
        ? await client.startJob(id, row.input, settings.whisperModel, row.mode ?? settings.transcriptMode, settings.whisperHints)
        : await client.jobStatus(id);
    } catch (error) {
      if (signal.aborted) return;
      if (!transient(error)) {
        if (error instanceof YueError && ["SERVICE_BUSY", "INVALID_INPUT", "JOB_CONFLICT",
          "JOB_INTERRUPTED", "JOB_NOT_FOUND"].includes(error.code ?? "")) row.job = undefined;
        throw error;
      }
      if (++failures > 5) {
        throw new YueError("暂时无法取得后台进度。", { code: "JOB_OFFLINE", stage: "request", retryable: true });
      }
      // Do not replay a start request even when its acknowledgement was lost.
      submit = false;
      show({ label: "正在重连" });
      await wait(Math.min(10000, 1000 * 2 ** failures), signal);
      continue;
    }
    if (signal.aborted) return;
    failures = 0;
    submit = false;
    if (reply.state === "failed") {
      row.job = undefined;
      throw apiFailureToError(reply.failure, 500);
    }
    if (reply.state === "completed") {
      if (!reply.result?.success) throw new Error("后台结果不完整，未写入笔记。");
      return reply.result;
    }
    show(jobDisplay(reply));
    await wait((reply.elapsed_seconds ?? 0) < 60 ? 1800 : 4000, signal);
  }
  return;
}
