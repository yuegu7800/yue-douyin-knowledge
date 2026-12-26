# Source Scout desktop plugin

This document specifies observable behavior for the desktop plugin. The implementation started from a product and HTTP specification, independent of other plugin source trees.

## Entry and lifecycle

The community ID is `yue-douyin-knowledge`. The plugin registers the ribbon, status bar, settings, editor menu, protocol handler and commands without waiting for an extraction server. Legacy command IDs `import-douyin-knowledge`, `discover-douyin-knowledge` and `check-local-service` are retained. An explicit URI such as `obsidian://yue-douyin-knowledge?vault=<vault-id>&view=library` opens a view. A supplied `url` is a prefill only. A URI cannot start a batch or change settings.

The settings file holds service and folder preferences, an inbox and unfiled thoughts associated with duplicates. Settings writes are ordered. If loading fails, the plugin does not replace the unreadable file. The companion installer can repair known PowerShell JSON encodings. It refuses unrecognized formats. Loading a vault never starts queued imports.

## Capture and identity

- Accept pasted text with Douyin share links. Canonicalize known paths and exact decimal IDs. Never round a long work ID through a JavaScript number.
- Save unique inbox items. Only explicit actions authorize up to ten items each for a session-local FIFO. A refusal with HTTP 409, `success=false`, `SERVICE_BUSY`, `stage=request` and `retryable=true` from a loopback submission allows retries after 3, 6, 12, 24 and then 30 seconds. A pause or withdrawal interrupts this timer. Closing the vault clears unsent requests.
- Write the job ID and server before submission. After a refusal remove the pending receipt before waiting. After an uncertain acknowledgement query the same ID. Never use a status error as permission to submit. Verification, prolonged outages and interrupted jobs stop the batch.
- Check IDs in the current vault before extraction and again before writing. Resolve unknown short links first. If an existing note has no transcript, prefer another copy containing a recognized body section. Never overwrite a user note or silently reuse an unrelated attachment.
- Local text, SRT and WebVTT require no HTTP call. Unrecognized blocks cause a lossless fallback to text. Imported caption files have a 2 MB limit. Images are downloaded through the configured origin before writing, with a combined 96 MB cap per group.

## Service contract

The default URL is `http://127.0.0.1:5051`. Successful envelopes have `success: true`. Failures include an error message and optional `stage`, `error_code`, `request_id` and `retryable`.

| Route | Fields and behavior |
| --- | --- |
| `GET /api/health` | Expect `service_id=yue-douyin-knowledge-backend`. Read optional version, modes, readiness and checks. Dependency availability is separate from login state. |
| `POST /api/video/info` | Send `url`. Accept a stable string `video_id`, title, author, content type and source URL. |
| `POST /api/video/extract` | Send `url`, `model`, `transcript_mode` and `keep_media=false`. Optional `hotwords` are sent only to loopback hosts on modes that may use speech. Read identity, text, source, image paths, optional `segments` and `review`. Ignore local server paths. |
| `POST /api/video/jobs` | Use the local companion when health advertises `extraction_jobs`. Send the extraction parameters and client-generated `job_id`, with `X-Source-Scout-Job: 1`. |
| `POST /api/video/jobs/status` | Send only `job_id` in the body with the same header to the original loopback address. Reuse completed results after a vault write failure. |
| `POST /api/video/search` | Send `query` and `limit`. Expect `items` with work identity and title, source, author and type. |
| `POST /api/video/related` | Send `url` and `limit`. Use the same item shape as search. |

Modes are `auto`, `ocr`, `asr` and `compare`. The last requires an explicit capability in the health response. Timestamp and page markers are rendered only when the returned segments agree with the source text. In compare mode, display similar but different aligned phrases. Missing or unrelated evidence does not imply a correction.

## Durable notes and reading

- The vault setting `timestamps` controls Reading view only. Write available, text-aligned time positions and image numbers to the original. Mark matching hard-break-prefixed transcript lines in rendered paragraphs. Keep editor text, review anchors and pair-reading references intact.
- Each explicit export creates a new Markdown copy in the vault with `source_scout_export: true`. Exclude these copies from reading and deduplication. The independent export choice affects only the recognized time prefixes in the copy.

- New works have quoted `douyin_id`, `source_url`, `author`, `content_type`, `transcript_source` and `imported_at`. They may also have `review_count`. Legacy `source`, `captured_at` and body headings 文案, 正文, 原文, 转写文本 and 字幕 are recognized. Local clippings have `type: yue-excerpt`. Files over 2 MB are listed using metadata only.
- A reviewed copy has its own path, a backlink, a change log and optional `source_douyin_id`. It does not occupy a second import ID. Only uniquely located cues can be edited in the comparison view. If the source changes before saving, stop and ask the reader to reopen it.
- Search covers titles, authors, transcripts, thoughts and IDs. Multiple terms use AND. Pair suggestions use local word segmentation and the rarity of candidate terms among the indexed texts. A highlighted term must occur in both quoted passages. If none is shared, show the passages without claiming a connection.
- Save a separate `type: yue-dialogue` Markdown note, or a JSON Canvas with two source files, two quoted passages, one prompt and one writing node. Preserve source subpaths. Generated writing prompts are separate from user writing and verbatim quotes.

## Organizing one note

- Accept one saved Markdown note or one continuous editor selection. Display the destination, text, model and request ceiling before explicit confirmation. Send only to the selected loopback or HTTPS Chat Completions endpoint. Each remaining step makes at most one request per confirmation. A merge sends generated chapter points to the same endpoint.
- Link study paragraphs to their source ranges. Compare proof suggestions against the original. A large change is a cue for human review. Users may accept the proposal or supply different wording. Invalid structure and missing citations still stop the affected batch.
- A confirmed manual edit takes priority until explicitly withdrawn. Editing the proof can reopen a related approval in an unsaved study note. Preserve hand-written study paragraphs. Keep unconfirmed typing in the current review only. On a failed local write retain the prior decision and the input for retry.
- Save each product as a separate version under `探知整理/`. Compare an existing version before saving. Never overwrite the source or a saved note. One job can be resumed per device and vault on Obsidian 1.8.7 or newer. Older hosts keep the job in memory only.

## Data boundaries

The plugin makes health checks to the configured service. Explicit user operations supply work links and discovery terms. Optional speech hints are local to each vault and go only to a loopback service. No telemetry or hosted inference is required. Clipboard reads are user-triggered. The companion performs network requests to Douyin and media hosts, may obtain local models and may use a dedicated browser profile. Its runtime data is excluded from release artifacts.
