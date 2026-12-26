import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { requireApiVersion, type App } from "obsidian";
import { fingerprint } from "./organize-source";
import { isRecord } from "./utils";

export interface Choices {
  proof: boolean;
  study: boolean;
  concise: boolean;
  terms: string;
}
export interface Connection {
  endpoint: string;
  model: string;
}
export const CONTEXT_K = [0, 4, 8, 16, 32, 64, 128, 256] as const;
export type Preferences = Choices & Connection & { contextK: number };

export const INITIAL: Preferences = {
  proof: true, study: true, concise: false, terms: "",
  endpoint: "http://127.0.0.1:11434/v1", model: "", contextK: 0,
};

export function isLocal(endpoint: string): boolean {
  return ["127.0.0.1", "[::1]", "localhost"].includes(new URL(endpoint).hostname);
}

const token = /\b(?:sk-|Bearer\s|gh[pousr]_|github_pat_|AKIA)[a-zA-Z0-9_-]{8}/i;
export function cleanConnection(value: Connection, allowEmpty = false): Connection {
  const input = value.endpoint.trim();
  const invalid = new Error("请填写模型接口地址，如 http://127.0.0.1:11434/v1。地址中不能包含凭证或查询参数。");
  if (!/^https?:\/\//i.test(input) || /[\s\\?#@%]/.test(input) || input.length > 500 || token.test(input)) throw invalid;
  let url: URL;
  try { url = new URL(input); } catch { throw invalid; }
  if (url.username || url.password || !/^[a-zA-Z0-9._~/-]*$/.test(url.pathname)) throw invalid;
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  if (!isLocal(url.href) && url.protocol !== "https:") throw new Error("外部模型接口只接受 HTTPS。");
  const model = value.model.trim();
  if (/^(?:[a-z][\w+.-]*:)?\/\//i.test(model)) {
    throw new Error("模型名里填了网址。请把网址放在接口地址中，模型名只填服务商列出的型号。");
  }
  if ((!model && !allowEmpty) || model.length > 160 || /[\s\\?#@]/.test(model) || token.test(model)) {
    throw new Error("请填写服务提供的模型名，密钥请单独填写。");
  }
  const endpoint = url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  if (/\/responses$/i.test(endpoint)) throw new Error("当前使用 Chat Completions，请填写支持该协议的基础地址，通常填到 /v1。");
  return { endpoint, model };
}

export function preferences(input: unknown): Preferences {
  const saved = isRecord(input) ? input : {};
  const result = { ...INITIAL };
  result.contextK = CONTEXT_K.find((k) => k === saved.contextK) ?? 0;
  for (const key of ["proof", "study", "concise"] as const) {
    if (typeof saved[key] === "boolean") result[key] = saved[key];
  }
  if (typeof saved.terms === "string" && saved.terms.length <= 2000 && !token.test(saved.terms)) result.terms = saved.terms;
  if (typeof saved.endpoint === "string" && typeof saved.model === "string") {
    try { Object.assign(result, cleanConnection({ endpoint: saved.endpoint, model: saved.model }, true)); }
    catch { /* Keep model blank. An invalid destination never triggers a fallback call. */ }
  }
  return result;
}

export function checkKey(key: string, options: Preferences): void {
  if (key && (!/^[\x21-\x7E]{1,4096}$/.test(key) ||
    [options.endpoint, options.model, options.terms].some((field) => field.includes(key)))) {
    throw new Error("请检查密钥。密钥只能填写在专用密码框。");
  }
  if (token.test(options.terms)) throw new Error("请从词库移除疑似凭证。");
}

// Only a dedicated endpoint-specific entry can be selected. Never enumerate the user's other secrets.
export class ModelKeys {
  private entry?: { endpoint: string; key: string };
  constructor(private app: App) {}
  get supported(): boolean { return !!this.app.secretStorage?.setSecret && !!this.app.secretStorage?.getSecret; }
  private id(endpoint: string): string { return "source-scout-" + fingerprint(endpoint).slice(0, 20); }
  session(endpoint: string): string {
    return endpoint === this.entry?.endpoint ? this.entry.key : "";
  }
  use(endpoint: string, key: string, store: boolean): void {
    if (store) {
      if (!requireApiVersion("1.11.4") || !this.supported) throw new Error("此版本不支持密钥存储，请仅在本次开库使用。");
      try { this.app.secretStorage.setSecret(this.id(endpoint), key); }
      catch { throw new Error("Obsidian 未能保存密钥。请取消记住密钥再试。"); }
    }
    this.entry = key ? { endpoint, key } : undefined;
  }
  load(endpoint: string): void {
    if (!requireApiVersion("1.11.4") || !this.supported) throw new Error("当前版本不支持密钥存储。");
    let key: string | null;
    try { key = this.app.secretStorage.getSecret(this.id(endpoint)); }
    catch { throw new Error("无法读取密钥，请在密码框填写。"); }
    if (!key) throw new Error("这个地址没有由探知保存的密钥。");
    this.entry = { endpoint, key };
  }
  clear(): void { this.entry = undefined; }
}

export function modelUrl(connection: Connection): string {
  return cleanConnection(connection).endpoint + "/chat/completions";
}

export interface Messages { system: string; user: string }

export function responseText(data: unknown): string {
  const choice: unknown = isRecord(data) && Array.isArray(data.choices) && data.choices.length === 1
    ? data.choices[0] : undefined;
  if (!isRecord(choice) || !isRecord(choice.message)) throw new Error("模型未返回单个回答，请检查接口兼容性。");
  const reply = choice.message;
  if (reply.tool_calls || reply.function_call || reply.refusal ||
    (choice.finish_reason != null && choice.finish_reason !== "stop") || typeof reply.content !== "string" ||
    !reply.content.trim()) throw new Error("回答被截断、拒绝或包含工具调用，未采纳这一批。");
  return reply.content.trim();
}

// Desktop only. A single direct POST, with no cookie jar, redirect, retry, stream or tools.
export function postModel(conn: Connection, key: string, messages: Messages,
  signal: AbortSignal, timeout = 180000): Promise<string> {
  const url = new URL(modelUrl(conn));
  const body = JSON.stringify({ model: conn.model, stream: false,
    messages: [{ role: "system", content: messages.system }, { role: "user", content: messages.user }] });
  if (key && (body.includes(key) || !/^[\x21-\x7E]{1,4096}$/.test(key))) {
    throw new Error("密钥格式有误或出现在待发内容中，已阻止发送。");
  }
  return new Promise<string>((resolve, reject) => {
    if (signal.aborted) { reject(new Error("整理已暂停。")); return; }
    const send = url.protocol === "http:" ? httpRequest : httpsRequest;
    let finished = false;
    const request = send(url, {
      method: "POST", agent: false,
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body),
        ...(key ? { Authorization: "Bearer " + key } : {}) },
    });
    const stop = (reason: string, result?: string): void => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      request.destroy();
      if (result !== undefined) resolve(result);
      else reject(new Error(reason));
    };
    const cancel = (): void => stop("整理已暂停。");
    const timer = window.setTimeout(() => stop("模型响应超时。已停止等待，服务端可能仍在处理。"), timeout);
    signal.addEventListener("abort", cancel, { once: true });
    request.on("error", () => stop("无法连接模型，请检查接口、模型名称和网络。"));
    request.on("response", (response) => {
      response.on("error", () => stop("模型连接中断，未收到完整回答。"));
      const status = response.statusCode || 0;
      if (status !== 200) {
        stop("模型接口返回 HTTP " + status + (status >= 300 && status < 400 ?
          "，已拒绝转发。" : status === 401 || status === 403 ? "，请检查授权。" : "，没有自动重试。"));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (part: Buffer) => {
        size += part.length;
        if (size > 512 * 1024) { stop("回答超过 512 KiB，未采纳这一批。"); return; }
        chunks.push(part);
      });
      response.on("end", () => {
        let result: unknown;
        try { result = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
        catch { stop("未收到完整的 JSON 回答。"); return; }
        try {
          const answer = responseText(result);
          if (key && answer.includes(key)) stop("回答中出现凭证，已丢弃。");
          else stop("", answer);
        } catch { stop("模型回答不完整或包含工具调用。请确认接口支持普通对话。"); }
      });
    });
    request.end(body);
  });
}
