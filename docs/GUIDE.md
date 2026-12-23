# 月 · 使用指南

[返回主页](../README.md)　·　[一分钟体验](try.md)　·　[更新记录](../CHANGELOG.md)　·　[English](EN.md)

**[在浏览器里试写](https://yuegu7800.github.io/yue-douyin-knowledge/)**　网页使用六篇原创摘录，不读取本地库。把导出的笔记或白板放进解压后的[体验库](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-demo-1.1.0.zip)，双链会指向对应原文。

## 从哪里打开

![左侧月牙、右下角状态栏和命令面板](images/entrances.png)

在当前库的 **设置 → 第三方插件** 里确认已启用 **Yue Douyin Knowledge**。各库独立管理插件。第一次点「安装」后，请在同一页面再点一次「启用」。然后任选一个入口。

- 左侧功能区的青绿色月牙播放图标。
- 右下角状态栏的 **月 · 抖音**。这里也显示连接状态和批次进度。
- 按 **Ctrl + P** 搜「抖音」，选择「导入抖音知识 · 打开月」或「回看与对读抖音笔记」。
- 在编辑器选中分享文字，右键 **收集到月 · 抖音知识库**。
- Windows 启动器可按库打开「开始收集」或「回看笔记」。后者不会启动提取进程。

如果隐藏了功能区或主题遮住状态栏，仍可从命令面板或插件设置打开。刚安装或升级时如命令没有出现，请重新加载该库。插件不会修改 Obsidian 的安全模式。

## 三种使用方式

### 收集

把分享文字粘进来，写一句「为什么想留下它」，按 Ctrl + Enter。长链接先按作品编号查重，短链接解析后再查。每轮最多提取 10 条，其余留在待处理。可以暂停后续、分条重试，或者先离线保存。关闭面板不会中断本批。重开应用后请手动继续。

- 默认「自动提取」优先读画面字幕。字幕不足时尝试本地语音转写。图文按原图顺序识别，可在设置里关闭保存原图。
- 「字幕与语音对照」会额外跑语音识别。点「校对 N 处」逐句选择或手改，另存校对稿。已修改、重复而无法唯一定位的句子不会被自动替换。两边都可能有错，请对照原作判断。
- 如果经常收集特定领域的内容，可以在设置的「本库语音提示词」里填几个专名。提示词保存在该库配置中，只随可能涉及转写的提取请求传给本机地址（localhost、127.0.0.1、::1），供模型参考。
- 重复作品不会覆盖旧笔记。有新想法时可以另存为一篇链接原文的摘录。
- 「文字摘录」支持粘贴文字及打开 UTF-8 的 SRT、VTT、TXT 文件，单个文件至多 2 MB。无法完整识别的字幕按原文保存。

![自制校对片段，第 4.5 秒的字幕与语音相差一个字](images/review.png)

### 回看

只读取当前库中含 `douyin_id` 的作品笔记和 `type: yue-excerpt` 的摘录。搜索原句、作者、想法、作品编号，用空格组合关键词。点「试试对读」或自己选两篇。也可在编辑器选中「文案」里的一句话，右键「从这句话开始对读」。

对读会标出两段引文里都出现的词。你可以换原句、换右篇，选「写场戏」「找分歧」或「试一次」，再记录自己的联想。生成的 Markdown 和 Canvas 会保留来源。白板需启用 Obsidian 核心插件 Canvas。对读不调用在线大模型。

![写作提示、引文和我的联想](images/reading.png)

![两条来源和我的回答在白板上的位置](images/canvas.png)

[打开三种对读练习](try.md)

### 发现

按关键词查找公开作品，或用作品链接查相关推荐。只导入你选中的项目。抖音有时要求本人登录、验证，或不提供推荐。可以到官方页面核实，再把分享链接粘回「收集」。也可以点「用这个词搜本库」。连接正常不代表平台会返回内容。

## 版本和安装

- 插件 ID 为 `yue-douyin-knowledge`，支持 Obsidian 桌面版，清单最低版本 1.4.0。已在 Windows 的 Obsidian 1.15.1 和 1.16.2 验证。
- 在[社区插件市场](https://community.obsidian.md/plugins/yue-douyin-knowledge)安装或检查更新。也可以[下载 1.1.0 手动安装包](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-douyin-knowledge-1.1.0.zip)。手动安装时将同一版本的 `main.js`、`manifest.json`、`styles.css` 放入 `<库>/.obsidian/plugins/yue-douyin-knowledge/`。升级前备份此目录，保留 `data.json`。
- 在线解析、提取和发现需要另装 [月的配套服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend)。Windows 先运行其 `setup-windows.bat`，准备好 FFmpeg，再用启动器或 `run-web.bat`。逐句对照需要支持 `compare` 的 1.1.0 服务。
- 默认服务为 `http://127.0.0.1:5051`。启动器保留自定义地址。旧版曾使用 5050，升级时请确认插件和服务指向同一端口。点面板右上角的连接状态可看依赖、版本并重新检查。

## 保存位置与隐私

新作品默认写到 `抖音知识库/`。图片、手动摘录、校对稿、对读结果分别写入「附件」「摘录」「校对」「对读」。文件重名时另起文件名。旧笔记不需要搬动或重写。取消启用不会删除生成的文件。

- 待处理链接、每条想法、错误提示和未另存的重读想法保存在当前库插件的 `data.json`。输入框中尚未提交的文字、对读联想和校对改动只在本次插件运行期间暂存。退出前请另存需要的内容。若使用同步工具，请检查是否同步这些目录。
- 插件在启动和打开面板时向配置地址发送健康检查。执行提取或查找时发送作品链接、提取选项或查询词。正文检索、配对、想法与校对内容在库内处理。剪贴板只在你按「粘贴」时由插件读取。
- 服务会连接抖音和媒体主机，首次使用语音模型可能联网下载。服务目录会留有日志、作品信息、文案、图文原图及可选的专用浏览器资料。默认提取临时使用视频与音频。不要将这些目录公开。仅处理有权访问和使用的内容。

**Network disclosure.** The plugin checks the configured endpoint and sends requested links or keywords for online operations. The companion connects to Douyin and media hosts, with optional model downloads and a dedicated browser profile. There is no analytics or telemetry, no paid AI API and no background upload of vault notes. Use only a trusted service. Local writing and reading do not require a running service.

## 开发与兼容性

建议使用 Node.js 24。

```sh
npm ci
npm run check
```

构建生成根目录的 `main.js`。类型检查、打包与测试均包含在 `check` 中。项目保留原插件 ID、早期命令 ID、作品编号和接口路径。根据行为及 HTTP 接口说明独立实现，保留[早期基线](LEGACY_BASELINE.md)、[行为说明](PRODUCT_SPEC.md)和[版本记录](../CHANGELOG.md)。

构建发布包时，另需 Python 3.10 或更新版本。为新版本准备对应的 `docs/releases/<版本>.md`，第一行是 `# 版本号 · 标题`。运行 `python scripts/package_release.py 1.1.0` 可在本机检查当前版本的文件清单、两个 ZIP 和校验值。发布工作流只处理与清单完全一致的版本标签。

[MIT License](../LICENSE)
