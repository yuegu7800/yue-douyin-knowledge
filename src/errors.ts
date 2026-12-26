import type { ApiFailure } from "./contracts";

export class YueError extends Error {
  readonly code?: string;
  readonly stage?: string;
  readonly requestId?: string;
  readonly retryable?: boolean;
  readonly status?: number;

  constructor(
    message: string,
    details: {
      code?: string;
      stage?: string;
      requestId?: string;
      retryable?: boolean;
      status?: number;
    } = {}
  ) {
    super(message);
    this.name = "YueError";
    this.code = details.code;
    this.stage = details.stage;
    this.requestId = details.requestId;
    this.retryable = details.retryable;
    this.status = details.status;
  }
}

export function apiFailureToError(payload: unknown, status: number): YueError {
  const failure: ApiFailure =
    payload !== null && typeof payload === "object" ? payload : {};
  return new YueError(typeof failure.error === "string" && failure.error || `本地服务返回异常结果（HTTP ${status}）`, {
    code: failure.error_code,
    stage: failure.stage,
    requestId: failure.request_id,
    retryable: failure.retryable,
    status,
  });
}

export function describeError(error: unknown): string {
  if (!(error instanceof YueError)) {
    return error instanceof Error ? error.message : String(error);
  }

  const lines = [error.message];
  if (error.stage) lines.push(`阶段：${error.stage}`);
  if (error.code) lines.push(`错误码：${error.code}`);
  if (error.requestId) lines.push(`请求编号：${error.requestId}`);
  if (error.retryable) lines.push("此错误可以稍后重试。");
  return lines.join("\n");
}

export function recoveryText(error: unknown): string {
  const detail = describeError(error).replace(/https?:\/\/[^\s；]+/gi, "（链接已省略）");
  if (!(error instanceof YueError)) return detail.slice(0, 600);
  const hint = error.code?.includes("LOGIN") ? "请运行配套服务的 run-browser-login.bat，在抖音页面完成登录后再试。" :
    error.code === "JOB_OFFLINE" ? "任务编号已保留。服务恢复后点「接收结果」，无需再次提交。" :
    error.code === "REQUEST_TIMEOUT" ? "服务可能仍在处理，稍后可重试。" :
    error.code === "BACKEND_UNREACHABLE" ? "请在配套服务目录运行 run-web.bat，再点「重新检查」。" :
    error.code === "OCR_NO_TEXT" ? "可以改用语音转写。" : "";
  const lines = detail.split("\n");
  const headline = lines.shift() || "提取未完成";
  return [headline.slice(0, 210), hint, ...lines.slice(-4)].filter(Boolean).join("\n").slice(0, 600);
}
