export const WHISPER_MODELS = ["tiny", "base", "small", "medium", "large-v3"] as const;
export type WhisperModel = (typeof WHISPER_MODELS)[number];
export const TRANSCRIPT_MODES = {
  auto: "自动提取",
  ocr: "只读字幕",
  asr: "语音转写",
  compare: "字幕与语音对照",
} as const;
export type TranscriptMode = keyof typeof TRANSCRIPT_MODES;
export type ContentType = "video" | "image";
export const BATCH_SIZE = 10;
export const SERVICE_ID = "yue-douyin-knowledge-backend";
export const ICON = "yue-douyin-crescent";

export interface YueSettings {
  serverUrl: string;
  noteFolder: string;
  attachmentFolder: string;
  whisperModel: WhisperModel;
  whisperHints: string;
  transcriptMode: TranscriptMode;
  saveImages: boolean;
  openAfterCreate: boolean;
  requestTimeoutSeconds: number;
  timestamps: boolean;
}

export const DEFAULT_SETTINGS: YueSettings = {
  serverUrl: "http://127.0.0.1:5051",
  noteFolder: "抖音知识库",
  attachmentFolder: "抖音知识库/附件",
  whisperModel: "small",
  whisperHints: "",
  transcriptMode: "auto",
  saveImages: true,
  openAfterCreate: true,
  requestTimeoutSeconds: 600,
  timestamps: true,
};

export interface ApiFailure {
  success?: false;
  error?: string;
  error_code?: string;
  stage?: string;
  request_id?: string;
  retryable?: boolean;
}

export interface DependencyStatus {
  available?: boolean;
  enabled?: boolean;
  login_initialized?: boolean;
  channel?: string;
  installed?: boolean;
  playwright?: boolean;
}

export interface HealthResponse {
  success: boolean;
  service_id?: string;
  service_version?: string;
  pipeline_ready?: boolean;
  interactive_search?: boolean;
  extraction_jobs?: boolean;
  transcription_modes?: string[];
  checks?: {
    ffmpeg?: DependencyStatus;
    faster_whisper?: DependencyStatus;
    rapidocr?: DependencyStatus;
    douyin_browser?: DependencyStatus;
  };
}

export interface DiscoveryItem {
  video_id: string;
  title: string;
  author: string;
  content_type: ContentType;
  source_url: string;
  cover_url?: string;
  duration_seconds?: number;
}

export interface ContentInfo extends DiscoveryItem {
  success: boolean;
}

export interface Segment {
  text: string;
  start?: number;
  end?: number;
  image_index?: number;
  score?: number;
}

export interface Review {
  status: "compared" | "asr_failed" | "no_captions" | "no_speech" | "not_aligned";
  compared: number;
  captions: number;
  differences: Array<{ start: number; caption: string; spoken: string }>;
}

export interface ExtractResult extends ContentInfo {
  text: string;
  transcript_source?: string;
  images?: string[];
  segments?: Segment[];
  review?: Review | null;
}

export interface JobUpdate {
  success: true;
  job_id: string;
  state: "running" | "completed" | "failed";
  stage?: string;
  elapsed_seconds?: number;
  progress?: { current: number; total?: number; unit: "bytes" | "seconds" | "pages" };
  result?: ExtractResult;
  failure?: ApiFailure;
}

export interface DiscoveryResponse {
  success: boolean;
  items: DiscoveryItem[];
}

export interface Candidate {
  input: string;
  knownId?: string;
  title?: string;
  thought?: string;
  mode?: TranscriptMode;
}

export interface QueueItem extends Candidate {
  error?: string;
  job?: { id: string; server: string; state?: "running" | "completed" };
}

export interface Receipt {
  path: string;
  title: string;
  type: "created" | "duplicate";
  differences?: number;
}

export interface HeldThought {
  path: string;
  text: string;
  id: string;
}

export type Section = "capture" | "discover" | "library" | "organize" | "service" | "review";
