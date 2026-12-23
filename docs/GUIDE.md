# 探知 · 从搜索到第一篇笔记

[返回主页](../README.md) · [操作演示](https://yuegu7800.github.io/yue-douyin-knowledge/#tour) · [更新与回退](../CHANGELOG.md) · [English](EN.md)

探知（Source Scout，原 Yue Douyin Knowledge）目前支持抖音视频和图文。插件运行在 Obsidian 桌面端。想先看看笔记长什么样，可以在[网页演示](https://yuegu7800.github.io/yue-douyin-knowledge/#note)下载示例 Markdown。演示不处理真实链接。

## 安装与升级

1. 在要使用的库里，打开 **设置 → 第三方插件 → 浏览**，搜索 **Source Scout**。如果显示旧名，搜索 Yue Douyin Knowledge。安装后点一次**启用**。旧版用户直接检查更新，不需要卸载。插件名称变了，ID 和文件夹名仍是 `yue-douyin-knowledge`。清单要求最低 Obsidian 1.4.0。
2. 手动安装可以[下载插件 ZIP](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.2.0/yue-douyin-knowledge-1.2.0.zip)，解压后将包含 `main.js`、`styles.css` 和 `manifest.json` 的目录放入 `<库>/.obsidian/plugins/`。升级前备份该插件目录，只替换上述三个文件，保留个人 `data.json`。重新加载库。
3. **从链接提取、按关键词查找或看相关推荐**需要另装[本地服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend)。Windows 准备 64 位 Python 3.11+、FFmpeg 和 Chrome。[下载服务 ZIP](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/download/1.2.0/yue-douyin-knowledge-backend-1.2.0.zip) 并解压到新目录。首次运行 `setup-windows.bat`，成功后双击 `run-web.bat`，保持窗口运行。老用户先停止自己启动的旧服务，保留原目录以备回退。
4. 左侧月牙、右下角「探知」和 Ctrl / Cmd + P 搜「抖音」都能打开面板。点面板右上角的连接状态，核对服务版本与依赖。默认地址 `http://127.0.0.1:5051`，老用户可能保留了 5050，请按实际服务端口配置。

## 入口一　已有作品链接

在抖音点「分享 → 复制链接」。打开 **收集 → 分享链接**，粘贴分享文案。可以写一句收藏理由，确认识别数量，点 **提取入库** 或按 Ctrl / Cmd + Enter。也可以在 Obsidian 编辑器选中含链接的文字，右键选择「用探知收集抖音链接」。

| 作品情况 | 怎么选 |
| --- | --- |
| 一般视频 | 自动提取。优先读取画面字幕，字幕不足时尝试语音转写 |
| 只要屏幕上的文字 | 只读字幕。识别不到时可换为语音转写 |
| 没有字幕的口播 | 语音转写。模型首次使用可能需要下载 |
| 想核对两种识别结果 | 字幕与语音对照。耗时更长，另存校对稿保留原文 |
| 图文 | 识别每页图片的文字，默认把原图保存到库里。可以在设置关闭 |

## 入口二　只有关键词

1. 点 **发现 → 关键词**。输入「逆光人像」，点 **查找**。在查找期间可以切换到面板的其他页面。
2. 按视频、图文筛选。输入标题或作者，多个词用空格隔开。点「原作」核对内容。「只看未收集」会隐藏已入库和待处理的作品。封面默认关闭，勾选「加载封面」后直接向抖音媒体主机请求图片。
3. 勾选想提取的作品，填写可选的收藏理由。切换筛选会保留勾选，留意下方「含筛选外」数量。点「取消选择」可全部清空。点 **导入所选** 回到「收集」看进度，或 **先存待处理**。
4. 想找某一条的相关内容，切换到 **相关推荐** 并粘贴作品分享链接。只想搜自己的旧笔记，请点「回看」。

**平台要求验证、登录或找不到结果时**，1.2.0 本地服务可在提示出现后点「在专用浏览器查找」。自行完成验证，等待约两分钟，结果会返回面板。关闭该窗口可结束本次查找。登录状态保存在服务的专用浏览器目录。也可以点「在抖音网页搜索」，复制作品链接后点「粘贴链接到收集」。点击粘贴才会读取剪贴板，仍需手动点「提取入库」。需要登录时也可运行服务目录里的 `run-browser-login.bat`，在专用浏览器内自行完成官方登录，关闭后再试。不要把账号信息发到插件、网页演示或反馈区。服务连接成功不代表能获得平台结果。

## 批量与查重

可以一次粘贴多条，每轮最多提取 10 条。没有启动服务时可以「先存待处理」。批次进行中可「暂停后续」，当前作品完成后暂停。出错展开条目查看原因，点重试图标只处理这一条。失败项和未处理项同时存在时可点「只重试失败项」。如平台要求验证或服务正忙，会自动暂停后续。重启应用后手动继续。按作品编号查重，已有内容保留，可把新想法另存为链接原文的摘录。

## 找到结果

默认打开最后保存的笔记。也可以进入「抖音知识库」目录，或在「回看」搜作者、原句、作品编号和收藏理由。笔记开头有原作链接，正文按时间点或图文页排列。只检索有作品编号的笔记及探知摘录。

**无需本地服务**也可以用「收集 → 文字摘录」粘贴文字或打开 [SRT 样例](https://yuegu7800.github.io/yue-douyin-knowledge/sample.srt)。支持不超过 2 MB 的 UTF-8 SRT、VTT、TXT。导入后点「保存摘录」。

## 进阶

- 对照提取后，在「回看」点「校对 N 处」。选一句或手改，再点「另存校对稿」。原笔记仍保留。可在「本库语音提示词」输入最多 160 字的专名，提示词只随转写请求发到本机地址。
- 选择两篇旧笔记对读，保存为带来源的笔记或原生白板。白板需启用 Obsidian 自带的 Canvas。[进阶练习](try.md)

## 常见故障

| 看到的情况 | 先检查 |
| --- | --- |
| 已安装，找不到月牙 | 当前库是否已启用。重新加载后按 Ctrl / Cmd + P 搜「抖音」，或在插件设置里打开 |
| 服务离线 | 保持 `run-web.bat` 窗口开启。核对服务地址，在右上角点「重新检查」 |
| 已连接，没有搜索结果 | Chrome 是否安装，抖音是否在等待本人操作。打开官方网页核对 |
| 服务部分可用 | 双击服务目录中的 `check-setup.bat` 查看依赖，按[服务指南](https://github.com/yuegu7800/yue-douyin-knowledge-backend)操作 |
| 重复链接没有生成第二份 | 检查本库原笔记。查重依据作品编号，不会覆盖原文 |

## 保存位置与隐私

新作品默认写到 `抖音知识库/`。图片、手动摘录、校对稿、对读结果分别写入「附件」「摘录」「校对」「对读」。文件重名时另起文件名。旧笔记不需要搬动或重写。取消启用不会删除生成的文件。

- 待处理链接、每条想法、错误提示和未另存的重读想法保存在当前库插件的 `data.json`。输入框中尚未提交的文字、对读联想和校对改动只在本次插件运行期间暂存。退出前请另存需要的内容。若使用同步工具，请检查是否同步这些目录。
- 插件在启动和打开面板时向配置地址发送健康检查。执行提取或查找时发送作品链接、提取选项或查询词。正文检索、配对、想法与校对内容在库内处理。剪贴板只在你点击「粘贴」或「粘贴链接到收集」时由插件读取。勾选「加载封面」后会直接请求抖音媒体主机。
- 服务会连接抖音和媒体主机，首次使用语音模型可能联网下载。服务目录会留有日志、作品信息、文案、图文原图及可选的专用浏览器资料。默认提取临时使用视频与音频。不要将这些目录公开。仅处理有权访问和使用的内容。

**Network disclosure.** The plugin checks the configured endpoint and sends requested links or keywords for online operations. Optional cover previews contact Douyin media hosts directly. The companion connects to Douyin and media hosts, with optional model downloads and a dedicated browser profile. There is no analytics or telemetry, no paid AI API and no background upload of vault notes. Use only a trusted service. Local writing and reading do not require a running service.

## 开发与兼容性

建议使用 Node.js 24。

```sh
npm ci
npm run check
```

构建生成根目录的 `main.js`。类型检查、打包与测试均包含在 `check` 中。项目保留原插件 ID、早期命令 ID、作品编号和接口路径。根据行为及 HTTP 接口说明独立实现，保留[早期基线](LEGACY_BASELINE.md)、[行为说明](PRODUCT_SPEC.md)和[版本记录](../CHANGELOG.md)。

构建发布包时，另需 Python 3.10 或更新版本。为新版本准备对应的 `docs/releases/<版本>.md`，第一行是 `# 版本号 · 标题`。运行 `python scripts/package_release.py 1.2.0` 可在本机检查当前版本的文件清单、两个 ZIP 和校验值。发布工作流只处理与清单完全一致的版本标签。

[MIT License](../LICENSE)
