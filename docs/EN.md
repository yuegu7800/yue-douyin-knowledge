# Source Scout

[Home](../README.md) · [Desktop plugin](https://community.obsidian.md/plugins/yue-douyin-knowledge) · [Local companion](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/tag/1.2.1) · [Walkthrough in Chinese](https://yuegu7800.github.io/yue-douyin-knowledge/#tour)

Find Douyin videos by keyword, or paste links to videos and image posts. Review the candidates and save selected works as local Markdown notes. Source Scout was formerly called Yue Douyin Knowledge. The UI is in Chinese. Douyin is the only supported online platform in this release.

## Set up on Windows

1. In the current Obsidian desktop vault, install and enable **Source Scout** in Community plugins. If the listing has not refreshed, search for the former name. Existing users can update in place. The plugin ID and settings folder remain `yue-douyin-knowledge`. Back up this directory before upgrading, keeping `data.json` intact.
2. For online search and extraction, install 64-bit Python 3.11+, FFmpeg and Chrome. Unpack the [service ZIP](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/download/1.2.1/yue-douyin-knowledge-backend-1.2.1.zip) in a new folder. Run `setup-windows.bat` once. Check dependencies with `check-setup.bat`. Start `run-web.bat` and keep it open.
3. Click the crescent, the status bar entry **探知**, or search for **抖音** in the command palette. Click the connection status and check the service address. The default is `http://127.0.0.1:5051`. Older installs may still point to port 5050.

## Collect and search

- **收集 → 分享链接**. Paste share text or multiple links. Select **提取入库** to start or **先存待处理** to queue for later. Process up to ten items per batch. Work IDs prevent duplicate notes.
- **Long videos**. With plugin and local companion 1.2.1, the current extraction continues in the background beyond ten minutes. The percentage tracks the current stage. Leave the service running. Reopening the same vault reconnects to the submitted job. Start any remaining links manually. A service restart interrupts unfinished work. Completed job records are eligible for cleanup after seven days.
- **发现 → 关键词**. Type a topic, choose **查找**, filter by type, title or author. Select works and choose **导入所选**. Douyin may require manual login or verification, or return no results. With the 1.2.1 local companion, **在专用浏览器查找** opens a dedicated browser on request. Complete verification there yourself. You may also open the official website, then paste your chosen links into **收集**.
- **回看**. Search saved notes locally. Notes include the source link and author, with timestamps or page numbers where available. Compare captions and speech and save corrections separately.
- **收集 → 文字摘录**. Paste text or import an SRT, VTT or TXT file offline. [Sample SRT](https://yuegu7800.github.io/yue-douyin-knowledge/sample.srt).

## Privacy

The plugin checks the configured service and sends links, options or keywords when requested. The optional **加载封面** control loads preview images directly from Douyin media hosts. Browser data is stored in the companion’s separate local profile. The service contacts Douyin and media hosts and may download models. Temporary video and audio are cleaned up by default. Notes, metadata, images, logs and optional dedicated browser data remain on the computer. Pending items are stored in plugin settings. Only process works you have permission to use. No paid AI API or analytics is required.
