# Source Scout

[Home](../README.md) · [Desktop plugin](https://community.obsidian.md/plugins/yue-douyin-knowledge) · [Local companion](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/tag/1.3.0) · [Walkthrough in Chinese](https://yuegu7800.github.io/yue-douyin-knowledge/#tour)

Find Douyin videos by keyword, or paste links to videos and image posts. Review the candidates and save selected works as local Markdown notes. Source Scout was formerly called Yue Douyin Knowledge. The UI is in Chinese. Douyin is the only supported online platform in this release.

## Set up on Windows

1. In the current Obsidian desktop vault, install and enable **Source Scout** in Community plugins. If the listing has not refreshed, search for the former name. Existing users can update in place. The plugin ID and settings folder remain `yue-douyin-knowledge`. Back up this directory before upgrading, keeping `data.json` intact.
2. For online search and extraction, install 64-bit Python 3.11+, FFmpeg and Chrome. Unpack the [service ZIP](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/download/1.3.0/yue-douyin-knowledge-backend-1.3.0.zip) in a new folder. Run `setup-windows.bat` once. Check dependencies with `check-setup.bat`. Start `run-web.bat` and keep it open.
3. Click the crescent, the status bar entry **探知**, or search for **抖音** in the command palette. Click the connection status and check the service address. The default is `http://127.0.0.1:5051`. Older installs may still point to port 5050.

## Collect and search

- **收集 → 分享链接**. Paste share text or multiple links. Select **提取入库** to start or **先存待处理** to queue for later. Process up to ten items per batch. Work IDs prevent duplicate notes.
- **Long videos**. With plugin and local companion 1.3.0, the current extraction continues in the background beyond ten minutes. The percentage tracks the current stage. Leave the service running. Reopening the same vault reconnects to the submitted job. Start any remaining links manually. A service restart interrupts unfinished work. Completed job records are eligible for cleanup after seven days.
- **发现 → 关键词**. Type a topic, choose **查找**, filter by type, title or author. Select works and choose **导入所选**. Douyin may require manual login or verification, or return no results. With the 1.3.0 local companion, **在专用浏览器查找** opens a dedicated browser on request. Complete verification there yourself. You may also open the official website, then paste your chosen links into **收集**.
- **回看**. Search saved notes locally. Notes include the source link and author, with timestamps or page numbers where available. Compare captions and speech and save corrections separately.
- **收集 → 文字摘录**. Paste text or import an SRT, VTT or TXT file offline. [Sample SRT](https://yuegu7800.github.io/yue-douyin-knowledge/sample.srt).

## Queue and timestamps

Select **排队提取** or **排队导入** to request another extraction while one is running. Only an explicit local rejection for a busy slot starts a timed retry. Pause or cancel while waiting. An uncertain acknowledgement triggers status checks using the original job ID. Closing the panel leaves the queue active. Closing the vault stops unsent work. **先存待处理** only saves a draft.

In **收集**, toggle **阅读视图显示时间戳** to change how this vault displays transcript times in Reading view. Source Markdown retains the positions. In **回看**, use **导出** to save a separate Markdown copy with or without transcript timestamps. This leaves image numbers, review clues and source links intact. Images remain linked to the existing attachments.

## Privacy

The plugin checks the configured service and sends links, options or keywords when requested. The optional **加载封面** control loads preview images directly from Douyin media hosts. Browser data is stored in the companion’s separate local profile. The service contacts Douyin and media hosts and may download models. Temporary video and audio are cleaned up by default. Notes, metadata, images, logs and optional dedicated browser data remain on the computer. Pending items are stored in plugin settings. Only process works you have permission to use. Capture and search require no paid AI API. There is no telemetry. The optional model for organizing notes may incur charges.

## Organize one note

Open the fourth tab **整理**. For existing Markdown, all you need is the plugin and a compatible model. The Douyin companion is optional for this task. Choose one Markdown note or a continuous editor selection. Both the faithful edit and study notes are selected by default. Uncheck both to keep only the original. Saving a preference never authorizes a request.

Use a local loopback or HTTPS Chat Completions endpoint. Review the exact text, model and maximum number of calls before confirming. Prices may be unknown. Keys stay in memory for this session unless you explicitly choose Obsidian secret storage (1.11.4+). No other endpoint is tried. Closing the panel pauses future requests. A request already sent can still be charged. On 1.8.7+ one review is kept in local vault-specific storage until saved or dismissed. Older clients retain it in memory only.

Choose **学习笔记** alone for a complete study note with linked source passages. The planner estimates an 8K local or 64K external context unless you set a different limit. Longer notes may require chapter drafts and a synthesis pass, which sends the generated chapter points to the same endpoint. If proofing runs separately, it sends the corresponding source text again. Check the request ceiling before confirming.

A large change prompts a comparison. Choose **仍然采纳** to accept it or **采用手改** to use your own wording. A confirmed manual edit takes priority until you undo it with **撤回手改**. Unconfirmed typing survives switching review tabs, but closing the panel discards it. Check the proof before saving the study note if you want the two to agree.

Review the generated prose and its sources before saving. This version works from your source text without automated web research. The plugin flags some numeric and conditional changes, but omissions and factual errors remain possible. You can read a completed study note while proofing continues, or pause to save it separately. Regeneration compares the latest matching version and never replaces it. See [the Chinese guide](GUIDE.md#整理单篇笔记) for details.
