# Yue Douyin Knowledge

[中文主页](../README.md) · [Install in Obsidian](https://community.obsidian.md/plugins/yue-douyin-knowledge) · [Download the plugin](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-douyin-knowledge-1.1.0.zip) · [Download the sample vault](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-demo-1.1.0.zip)

Save Douyin captions and image posts as Markdown in Obsidian. Bring two excerpts together, follow the links back to their sources and write your own response. The interface and writing prompts are in Chinese. Desktop only.

[Try the Chinese writing exercise](https://yuegu7800.github.io/yue-douyin-knowledge/) in a browser. Pick two excerpts, write a response and export Markdown or a Canvas. Put the file in the sample vault to follow both source links. The page keeps drafts in memory and sends no writing to a server. Save your work before closing the tab.

![Two excerpts in the reading view](images/reading.png)

## Try it offline

1. Unzip the sample vault and open **留三秒给对方** as a separate vault. Start with **00 先读我**. You can open the prepared notes without installing the plugin. The board uses the built-in Canvas plugin.
2. For interactive use, install **Yue Douyin Knowledge** from Community plugins and enable it in that vault. Click the crescent in the left ribbon, click **月 · 抖音** in the status bar or search the command palette for the plugin name.
3. Open **回看** (library), search for **沉默** (silence) and select **试试对读** (pair excerpts). Try the prompt about writing a scene without using the word “silence”. Type your own ending, then select **在画布展开** (open on Canvas) or **生成对读笔记** (create a linked note).

Pairing uses words from the original passages. It does not call an online language model. The library indexes work notes with a `douyin_id` and local clippings marked `type: yue-excerpt`. Markdown and Canvas files remain usable after disabling the plugin.

![An editable board with the two source notes, two quotations, one prompt and a response](images/canvas.png)

## Import and proofread

- **收集 → 文字摘录** accepts pasted text or UTF-8 SRT, VTT and TXT files up to 2 MB each. No service is needed.
- For a Douyin link, use **收集 → 分享链接**. You can queue links offline. Resume manually after restarting. Each batch processes up to ten items. Duplicate work IDs do not overwrite existing notes.
- To extract media, install the [companion service 1.1.0](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/tag/1.1.0). On Windows, install 64-bit Python 3.11 or newer and FFmpeg, extract the service ZIP, run `setup-windows.bat` and start `run-web.bat`. Keep its terminal open. Check the status in the top right of the plugin.
- Choose **字幕与语音对照** to compare visible captions with local speech recognition. Review highlighted differences against the original and save a separate corrected copy. In the [12.6-second sample](https://github.com/yuegu7800/yue-douyin-knowledge/raw/1.1.0/examples/three-seconds/%E6%A0%A1%E5%AF%B9%E7%BB%83%E4%B9%A0/%E6%9C%88%E5%85%89%E5%92%8C%E6%97%A5%E5%87%BA.mp4) the subtitle says “diary” at 4.5 seconds and the audio says “notebook”. The sample vault already contains these results.
- **发现** (discovery) depends on the platform. It may require sign-in or verification and can return an empty list. Use only material you have the right to access and process.

## Install or upgrade

The manifest requires Obsidian desktop 1.4.0 or later. Tested on Windows with Obsidian 1.15.1 and 1.16.2. For a manual installation, extract the plugin ZIP under `<vault>/.obsidian/plugins/`. Check that the directory `yue-douyin-knowledge` directly contains `main.js`, `manifest.json` and `styles.css`. Reload the vault and enable the plugin.

When upgrading, back up the folder and keep `data.json`. Replace only the three plugin files. The companion now defaults to `http://127.0.0.1:5051`. Check older settings that use port 5050. Upgrade both components to use comparison mode. To roll back, save a copy of the current queue and settings before restoring the matching files from your backup.

## Data and network use

The plugin sends health checks to the configured endpoint on startup and when you open the panel. Explicit lookups and extraction send the link, options or query. Optional vocabulary hints are sent only to loopback addresses. Clipboard reads require pressing Paste. Use a trusted endpoint.

The companion contacts Douyin and media hosts, may download speech models and may keep a dedicated browser profile. By default it removes temporary video and audio after extraction, but keeps metadata, transcripts, image posts and logs locally. There is no analytics, telemetry or paid AI API. Queue entries and some thoughts are stored in the vault's plugin settings. Save unfinished writing before exiting. Check which folders your sync software includes.

[Release 1.1.0](https://github.com/yuegu7800/yue-douyin-knowledge/releases/tag/1.1.0) · [Technical specification](PRODUCT_SPEC.md) · [Report an issue](https://github.com/yuegu7800/yue-douyin-knowledge/issues) · [MIT license](../LICENSE)
