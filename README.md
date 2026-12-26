<picture><source media="(prefers-color-scheme: dark)" srcset="./docs/images/scout-dark.jpg"><img src="./docs/images/scout-light.jpg" width="100%" alt="探知 Source Scout · 粘贴抖音链接，或按关键词找视频。筛选后批量提取，保存有出处的 Obsidian 笔记。"></picture>

**[安装插件](https://community.obsidian.md/plugins/yue-douyin-knowledge)**　·　**[下载配套服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/download/1.3.0/yue-douyin-knowledge-backend-1.3.0.zip)**　·　[操作演示](https://yuegu7800.github.io/yue-douyin-knowledge/#tour)　·　[使用指南](./docs/GUIDE.md)　·　[English](./docs/EN.md)

**探知 · Source Scout** 是 Obsidian 桌面插件。你可以把抖音视频、图文保存为带出处的 Markdown，也可以从已有笔记或选中的几句话开始，整理出校订稿和学习笔记。

**[1.3.0 新增「整理」](./docs/GUIDE.md#整理单篇笔记)**　打开一篇笔记，进入 **整理 → 选用当前笔记**。核对模型和发送范围后再开始。每段可回查原文，改动较大会提醒，采用的手改优先。原稿与旧稿都保留。[查看本次更新](https://github.com/yuegu7800/yue-douyin-knowledge/releases/tag/1.3.0)

| 你手里有什么 | 需要准备什么 |
| --- | --- |
| 文字、SRT、VTT 或 TXT，想先存入库 | 只需插件 |
| 一篇 Markdown，想校订或生成学习笔记 | 插件和你选择的 Chat Completions 兼容模型。外部接口可能收费，无需安装抖音提取服务 |
| 抖音分享链接或想搜索的关键词 | 插件和[本地提取服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/tag/1.3.0)，无需配置整理模型 |

下方截图来自 Obsidian 桌面端。摄影作品、署名和编号均为原创示例，用于说明操作。

## 1　手里有链接，直接提取

在抖音点 **分享 → 复制链接**。点击 Obsidian 左侧月牙或底部「探知」，进入 **收集 → 分享链接**。粘贴整段分享文案，保留「自动提取」，点 **提取入库**。

- 视频优先识别画面字幕，字幕不足时尝试本地语音转写。也可以手动指定提取方式。
- 图文按图片顺序识别，笔记里会标明页码。可在设置里关闭保存原图。

![收集页粘贴分享文案，确认识别数量，点击提取入库](./docs/images/capture.png)

[演示链接提取 →](https://yuegu7800.github.io/yue-douyin-knowledge/#link)

## 2　只有一个主题，按关键词找视频

例如想学怎么拍逆光人像，在 **发现 → 关键词** 输入「逆光人像」，点 **查找**。

1. 点 **视频** 或 **图文**，在结果中输入标题词或作者名。勾选 **只看未收集** 隐藏已入库和待处理的作品。
2. 点 **原作** 核对内容。勾选一条或多条，可写下一句收藏理由，点 **导入所选**。想以后再处理就点 **先存待处理**。
3. 已有一条作品想找更多相似内容，可在 **相关推荐** 粘贴作品链接。搜自己的旧笔记请用 **回看**。

![发现页搜索逆光人像，筛选并勾选作品。界面使用原创测试数据，非平台实时结果](./docs/images/discover.png)

[试一次关键词筛选 →](https://yuegu7800.github.io/yue-douyin-knowledge/#search)　网页使用原创样例。实际搜索由本机浏览器访问抖音，平台可能要求登录、本人验证或不返回结果。使用 1.3.0 本地服务时，可以点 **在专用浏览器查找**，到抖音自行完成验证。也可以点 **在抖音网页搜索**，复制作品链接后点 **粘贴链接到收集**。

## 3　一次整理多条作品

整批粘贴链接，点 **先存待处理** 或直接提取。按作品编号查重，每次最多选 10 条开始。可暂停后续或单条重试。重复作品不会覆盖原笔记。

> **排队提取**　可以在上一条运行时点「排队提取」。本机服务明确忙碌时会间隔等候，可暂停或取消。仅暂存的链接不会自动开始。[查看等候、退出与恢复说明](./docs/GUIDE.md#批量与查重)

**长视频**　插件和本机服务均为 1.2.1 或更新版本时，收集页会显示当前处理阶段、已用时间和进度。关掉面板后，这一批会继续处理。退出 Obsidian 时请保持本地服务运行，重开原库即可接收已提交的任务。此时剩余链接需手动开始。[长视频使用说明](./docs/GUIDE.md#长视频)

![待处理队列，可分别开始、重试或移除](./docs/images/batch.png)

## 4　保存后能看到什么

打开当前库的 `抖音知识库/`。视频笔记保存作品链接、作者、作品编号和识别文字。图文笔记可展开原图。

**时间戳**　「收集」可以切换阅读视图的文案时间戳。已有时间点保留在原稿里。「回看 → 导出」可单独选择 Markdown 副本是否带文案时间。

![在 Obsidian 打开提取结果，保留作者、原作链接和时间点](./docs/images/note.png)

[查看成品并下载演示笔记](https://yuegu7800.github.io/yue-douyin-knowledge/#note) · [批量处理演示](https://yuegu7800.github.io/yue-douyin-knowledge/#batch)

### 整理一篇笔记

从「收集」的入库记录或「回看」点 **整理**。也可以打开普通 Markdown，选中文字后右键点 **用探知整理选中文字**。在第四页核对范围，选择忠实校订稿、学习笔记或两者。两项都取消就只保留原稿。

例如，转写写了「十五米」，建议写成「1.5 米」。探知会提醒你对照原片，核对后可点 **仍然采纳**。两份稿件都能手改，点 **采用手改** 后其他建议不会覆盖它。需要更换时先撤回手改。

![同一份学习笔记中，第一段已手改，最后一段数值有变，可回查或仍然采纳。使用原创示例和模拟回复。](./docs/images/organize.png)

**只想读整理好的内容，可以单选学习笔记。** 探知会合并短字幕，按主题写成分节正文。点每段的时间或行号即可核对出处。长稿超出模型容量时先分章提炼，再统筹全文。校订稿单独保留原句顺序，逐条核对不同写法。发送前先看处理计划和调用上限，预览后分别另存到本库的「探知整理」。[模型设置、暂停续做和隐私说明](./docs/GUIDE.md#整理单篇笔记)

## 5　安装与第一次使用

整理已有笔记只需完成第 ① 步，再按[模型设置](./docs/GUIDE.md#连接模型)配置自己的接口。以下第 ② 至 ④ 步适用于抖音搜索和链接提取。

| 顺序 | 在 Windows 上操作 |
| --- | --- |
| ① 安装插件 | Obsidian 桌面端 → 设置 → 第三方插件 → 浏览，搜 **Source Scout**。安装后在 **当前库启用**。若目录显示旧名，可搜 Yue Douyin Knowledge。 |
| ② 安装服务 | 准备 64 位 Python 3.11+、FFmpeg 和 Chrome。[下载服务 ZIP](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/download/1.3.0/yue-douyin-knowledge-backend-1.3.0.zip)，解压到新目录，首次运行 `setup-windows.bat`。 |
| ③ 连接 | 双击 `run-web.bat` 并保持窗口打开。点探知右上角的连接状态，检查依赖和端口，默认地址为 `http://127.0.0.1:5051`。 |
| ④ 保存第一篇 | 在「收集」粘贴一条你有权使用的抖音分享链接，点「提取入库」。打开新笔记，确认原作链接和正文。 |

**检查环境。** 双击服务目录中的 `check-setup.bat`。如果缺少浏览器，先安装 Chrome，或者按服务指南配置 Edge。

**暂时不装服务也能试。** 下载[原创字幕](https://yuegu7800.github.io/yue-douyin-knowledge/sample.srt)，在 **收集 → 文字摘录 → 打开字幕文件** 选择 SRT，再点「保存摘录」。文本、VTT 和 TXT 也可以使用。

[手动安装包](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.3.0/yue-douyin-knowledge-1.3.0.zip) · [配套服务说明](https://github.com/yuegu7800/yue-douyin-knowledge-backend) · [完整安装与升级步骤](./docs/GUIDE.md) · [下载校验值](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.3.0/SHA256SUMS.txt)

## 6　常用操作

| 想做什么 | 在哪里操作 |
| --- | --- |
| 存链接，稍后提取 | 收集 → 分享链接 → 先存待处理 |
| 找新作品 | 发现 → 关键词或相关推荐 |
| 找旧笔记 | 回看 → 搜原句、作者或自己的想法 |
| 整理笔记或选区 | 整理 → 选用当前笔记，或选中文字后右键整理 |
| 检查本地服务 | 面板右上角的连接状态 → 重新检查 |

## 7　进阶用法

用「字幕与语音对照」提取后，可在「回看」里核对差异，并另存校对稿。也能从两篇旧笔记摘出原句，写成带双链的笔记或白板。[离线练习](./docs/try.md) · [进阶体验库 ZIP](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.3.0/yue-demo-1.3.0.zip)

## 8　常见问题

**找不到入口？** 确认已在当前库启用，再重新加载。点左侧月牙、右下角「探知」，或按 Ctrl / Cmd + P 搜「抖音」。

**显示离线？** 确认服务窗口仍打开。旧设置可能使用 5050，按服务实际端口修改。升级前先备份插件目录，保留 `data.json`。不要把原目录改名。

**连接正常却没结果？** 连接状态只表示本地服务可用。检查 Chrome，按平台提示本人验证或登录。推荐也可能为空。可在官方页面核对并复制链接。

<details>
<summary>网络、隐私与使用范围 · Network disclosure</summary>

「整理」可选用本机或外部 HTTPS 兼容模型。确认接口、范围与调用上限后，才会把所选正文和编号发送给该模型，可能产生费用。分章合稿还会发送本次生成的章节要点。分开校订时会再次发送对应原文。进度和待审文字暂存在本机。请阅读[整理与隐私说明](./docs/GUIDE.md#整理单篇笔记)。

The optional Organize page can send selected text to a local or HTTPS model only after confirmation. The provider may charge for requests. Review progress and excerpts are temporarily kept on the device.

插件检查配置的服务地址。执行提取或查找时会发送链接、选项或关键词。勾选「加载封面」后，插件会直接向抖音媒体主机请求缩略图，默认关闭。点击粘贴时才读取剪贴板。服务会访问抖音和媒体主机，首次加载模型时可能需要下载。临时音视频默认清理，文字、元数据、图文图片、日志和可选登录资料保留在本机。待处理与设置保存在插件的 `data.json`。仅处理有权使用的内容。请留意笔记与设置的同步范围。

The desktop plugin checks the configured service and sends links or search terms for requested operations. Cover previews are opt-in and contact Douyin media hosts directly. The service contacts Douyin and media hosts and may download models. Capture and search require no paid AI API. The plugin includes no analytics. [English guide](./docs/EN.md).

</details>

[使用指南](./docs/GUIDE.md) · [版本记录与回退](./CHANGELOG.md) · [反馈](https://github.com/yuegu7800/yue-douyin-knowledge/issues) · [MIT](./LICENSE)
