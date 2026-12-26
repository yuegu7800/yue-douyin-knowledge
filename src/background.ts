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
  retrySeconds?: number;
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

export function delay(ms: number, signal: AbortSignal): Promise<void> {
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
    (["BACKEND_UNREACHABLE", "REQUEST_TIMEOUT", "INVALID_RESPONSE", "INVALID_JOB"].includes(error.code || "") ||
      [502, 503, 504].includes(error.status || 0));
}

export interface Tracking {
  save: () => Promise<void>;
  show: (detail: JobDisplay) => void;
  signal: AbortSignal;
  wait?: typeof delay;
  waitForSlot?: (seconds: number) => Promise<boolean>;
}

/** Only the submit endpoint can positively decline a new request before starting a worker. */
export function isBusyRejection(error: unknown): boolean {
  return error instanceof YueError && error.code === "SERVICE_BUSY" && error.status === 409 &&
    error.stage === "request" && error.retryable === true;
}

export function backoffSeconds(attempt: number): number {
  return Math.min(30, 3 * 2 ** Math.min(attempt, 4));
}

/** Persist the ID before every send. After an uncertain acknowledgement, only look it up. */
export async function followJob(
  row: QueueItem, settings: YueSettings, client: BackendClient, tracking: Tracking
): Promise<ExtractResult | undefined> {
  const { signal, show, wait = delay } = tracking;
  let submit = !row.job;
  const ticket = row.job ?? { id: window.crypto.randomUUID().replace(/-/g, ""), server: client.address };
  const { id, server } = ticket;
  if (server !== client.address || !client.isLocal) {
    throw new Error("请切回提交任务时使用的本机服务，再接收结果。");
  }
  let failures = 0;
  let busy = 0;
  let uncertain = !submit && !ticket.state;
  let missing = 0;
  if (!submit) show({ label: ticket.state === "completed" ? "接收结果" : "查询原任务" });
  while (!signal.aborted) {
    if (submit) {
      row.job = ticket;
      try { await tracking.save(); }
      catch (error) { row.job = undefined; throw error; }
      if (signal.aborted) return;
      show({ label: "提交任务" });
    }
    let reply: JobUpdate;
    try {
      reply = submit
        ? await client.startJob(id, row.input, settings.whisperModel, row.mode ?? settings.transcriptMode, settings.whisperHints)
        : await client.jobStatus(id);
    } catch (error) {
      if (signal.aborted) return;
      if (submit && isBusyRejection(error) && tracking.waitForSlot) {
        // There is no backend receipt. A vault reopen must leave this row idle.
        row.job = undefined;
        await tracking.save();
        if (signal.aborted || !await tracking.waitForSlot(backoffSeconds(busy++))) return;
        continue;
      }
      if (!transient(error)) {
        const code = error instanceof YueError ? error.code : undefined;
        if (!submit && uncertain && code === "JOB_NOT_FOUND" && missing < 3) {
          // A status request can overtake a delayed submit. Never replay it here.
          show({ label: "确认是否已受理" });
          await wait(2000 * 2 ** missing++, signal);
          continue;
        }
        if (code === "JOB_INTERRUPTED" || code === "JOB_NOT_FOUND" ||
            (submit && (code === "INVALID_INPUT" || code === "JOB_CONFLICT" || isBusyRejection(error)))) {
          row.job = undefined;
        }
        throw error;
      }
      if (++failures > 5) {
        throw new YueError("暂时无法取得后台进度。", { code: "JOB_OFFLINE", stage: "request", retryable: true });
      }
      if (submit) uncertain = true;
      submit = false;
      show({ label: uncertain ? "确认是否已受理" : "正在重连" });
      await wait(Math.min(10000, 1000 * 2 ** failures), signal);
      continue;
    }
    if (signal.aborted) return;
    failures = 0;
    uncertain = false;
    submit = false;
    if (reply.state === "failed") {
      row.job = undefined;
      throw apiFailureToError(reply.failure, 500);
    }
    row.job = { id, server, state: reply.state };
    if (reply.state === "completed") {
      if (!reply.result?.success) throw new Error("后台结果不完整，未写入笔记。");
      return reply.result;
    }
    show(jobDisplay(reply));
    await wait((reply.elapsed_seconds ?? 0) < 60 ? 1800 : 4000, signal);
  }
  return;
}
