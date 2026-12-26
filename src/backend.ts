import { requestUrl, type RequestUrlParam, type RequestUrlResponse } from "obsidian";
import type {
  ContentInfo,
  DiscoveryResponse,
  ExtractResult,
  HealthResponse,
  JobUpdate,
  TranscriptMode,
  WhisperModel,
} from "./contracts";
import { apiFailureToError, YueError } from "./errors";
import { SERVICE_ID } from "./contracts";
import { joinUrl, normalizeServerUrl } from "./utils";

interface ClientOptions {
  serverUrl: string;
  timeoutSeconds: number;
}

export class BackendClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(options: ClientOptions) {
    this.baseUrl = normalizeServerUrl(options.serverUrl);
    this.timeoutMs = Math.max(10, options.timeoutSeconds) * 1000;
  }

  async health(): Promise<HealthResponse> {
    const health = await this.json<HealthResponse>("/api/health", { method: "GET" }, 4500);
    if (health.service_id !== SERVICE_ID) {
      throw new YueError("这个地址不是探知的提取服务，请检查地址和端口。", {
        stage: "health", code: "SERVICE_MISMATCH",
      });
    }
    return health;
  }

  info(input: string): Promise<ContentInfo> {
    return this.post<ContentInfo>("/api/video/info", { url: input });
  }

  extract(
    input: string,
    model: WhisperModel,
    transcriptMode: TranscriptMode,
    hints = ""
  ): Promise<ExtractResult> {
    const local = this.isLocal;
    return this.post<ExtractResult>("/api/video/extract", {
      url: input,
      model,
      transcript_mode: transcriptMode,
      ...(local && transcriptMode !== "ocr" && hints.trim() ? { hotwords: hints.trim() } : {}),
      keep_media: false,
    });
  }

  get address(): string { return this.baseUrl; }

  startJob(id: string, input: string, model: WhisperModel, mode: TranscriptMode, hints: string): Promise<JobUpdate> {
    return this.jobRequest(id, {
      url: input, model, transcript_mode: mode,
      ...(mode !== "ocr" && hints.trim() ? { hotwords: hints.trim() } : {}),
    });
  }

  jobStatus(id: string): Promise<JobUpdate> {
    return this.jobRequest(id);
  }

  private async jobRequest(id: string, data?: Record<string, unknown>): Promise<JobUpdate> {
    if (!this.isLocal || !/^[a-f0-9]{32}$/.test(id)) throw new Error("请连接提交任务时的本机服务。");
    const reply = await this.json<JobUpdate>(data ? "/api/video/jobs" : "/api/video/jobs/status", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Source-Scout-Job": "1" },
      body: JSON.stringify({ ...data, job_id: id }),
    }, Math.min(this.timeoutMs, 15000));
    if (reply.job_id !== id || !["running", "completed", "failed"].includes(reply.state)) {
      throw new YueError("任务编号或状态不匹配，未写入笔记。", { code: "INVALID_JOB", stage: "request" });
    }
    return reply;
  }

  get isLocal(): boolean {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(this.baseUrl).hostname);
  }

  search(query: string, limit = 20, interactive = false): Promise<DiscoveryResponse> {
    if (!interactive) return this.post<DiscoveryResponse>("/api/video/search", { query, limit });
    if (!this.isLocal) throw new Error("只能在本机打开查找窗口。");
    return this.json<DiscoveryResponse>("/api/video/search", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Source-Scout-Window": "open" },
      body: JSON.stringify({ query, limit, interactive: true }),
    }, Math.max(this.timeoutMs, 200000));
  }

  related(input: string, limit = 20): Promise<DiscoveryResponse> {
    return this.post<DiscoveryResponse>("/api/video/related", {
      url: input,
      limit,
    });
  }

  mediaUrl(pathOrUrl: string): string {
    return joinUrl(this.baseUrl, pathOrUrl);
  }

  async download(pathOrUrl: string): Promise<ArrayBuffer> {
    const response = await this.requestWithTimeout({
      url: this.mediaUrl(pathOrUrl),
      method: "GET",
      throw: false,
    });
    if (response.status < 200 || response.status >= 300 || !response.arrayBuffer.byteLength) {
      throw new YueError(`媒体下载失败（HTTP ${response.status}）`, {
        code: "MEDIA_DOWNLOAD_FAILED",
        stage: "download",
        status: response.status,
        retryable: true,
      });
    }
    return response.arrayBuffer;
  }

  private post<T>(path: string, payload: Record<string, unknown>): Promise<T> {
    return this.json<T>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  private async json<T>(
    path: string,
    options: Omit<RequestUrlParam, "url" | "throw">,
    timeoutMs?: number
  ): Promise<T> {
    const response = await this.requestWithTimeout({
      ...options,
      url: `${this.baseUrl}${path}`,
      throw: false,
    }, timeoutMs);
    let payload: unknown;
    try {
      payload = response.json;
    } catch {
      throw new YueError(`本地服务返回了无法读取的数据（HTTP ${response.status}）`, {
        code: "INVALID_RESPONSE",
        stage: "response",
        status: response.status,
      });
    }
    if (response.status < 200 || response.status >= 300) {
      // An incomplete envelope must never be treated as proof of non-acceptance.
      if (response.status === 409 && (!payload || typeof payload !== "object" ||
          !("success" in payload) || payload.success !== false)) {
        throw new YueError("未收到明确的任务回执。", {
          code: "INVALID_RESPONSE", stage: "response", status: response.status,
        });
      }
      throw apiFailureToError(payload, response.status);
    }
    if (!payload || typeof payload !== "object" || !("success" in payload)) {
      throw new YueError("本地服务返回的数据格式不正确。", {
        code: "INVALID_RESPONSE",
        stage: "response",
      });
    }
    if (payload.success !== true) throw apiFailureToError(payload, response.status);
    return payload as T;
  }

  private async requestWithTimeout(
    options: RequestUrlParam,
    timeoutMs = this.timeoutMs
  ): Promise<RequestUrlResponse> {
    let timeoutHandle: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timeoutHandle = window.setTimeout(
        () =>
          reject(
            new YueError("等待本地服务超时。", {
              code: "REQUEST_TIMEOUT",
              stage: "request",
              retryable: true,
            })
          ),
        timeoutMs
      );
    });
    try {
      return await Promise.race([requestUrl(options), timeout]);
    } catch (error) {
      if (error instanceof YueError) throw error;
      throw new YueError("无法连接本地服务，请确认后端已启动。", {
        code: "BACKEND_UNREACHABLE",
        stage: "request",
        retryable: true,
      });
    } finally {
      if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
    }
  }
}
