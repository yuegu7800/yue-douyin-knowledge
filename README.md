<picture><source media="(prefers-color-scheme: dark)" srcset="./docs/images/yue-night.jpg"><img src="./docs/images/yue-day.jpg" width="100%" alt="月 · 抖音知识库｜把视频里的话，和旧笔记放在一起读。"></picture>

<p align="center"><strong><a href="https://community.obsidian.md/plugins/yue-douyin-knowledge">社区安装</a> · <a href="https://yuegu7800.github.io/yue-douyin-knowledge/">在线试写</a> · <a href="https://github.com/yuegu7800/yue-douyin-knowledge/releases/tag/1.1.0">下载 1.1.0</a></strong> · <a href="./docs/GUIDE.md">指南</a> · <a href="./docs/EN.md">English</a></p>

**Yue Douyin Knowledge** 是一款 Obsidian 桌面插件。把抖音视频、图文和手边的字幕存成 Markdown。下次想写点什么，从一句还记得的话出发，找回另一篇相关的摘录。

## 两篇笔记，怎么写成一场戏？

一篇聊写作，一篇聊倾听。两篇都提到了「沉默」。打开 **回看**，搜这个词，点 **试试对读**。两条原句、作者和出处会并排出现。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="./docs/images/reading.png"><img src="./docs/images/reading.gif" alt="在 Obsidian 回看里找到两篇谈沉默的摘录，写下联想，在白板展开"></picture>

点 **写场戏**，试着把“沉默”从台词里删掉。你会用什么动作，让读者先猜出来？

> 她把钥匙放回门边，没说再见。他等了三秒，把走廊的灯拧亮了一格。

**[接着写这三秒](https://yuegu7800.github.io/yue-douyin-knowledge/)** · [换个写法](./docs/try.md) · [对读截图](./docs/images/reading.png) · [完整白板](./docs/images/canvas.png) · [体验库 ZIP](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-demo-1.1.0.zip)

## 从哪里开始

| 你手里有 | 怎么用 | 需要安装 |
| --- | --- | --- |
| 一段文字或字幕文件 | 在 **收集 → 文字摘录** 粘贴文字，或打开 SRT、VTT、TXT | [插件](https://community.obsidian.md/plugins/yue-douyin-knowledge) |
| 以前存下的抖音笔记 | 在 **回看** 里搜原句、作者或想法。挑两篇，写成带出处的笔记或白板 | 插件 |
| 视频或图文分享链接 | 粘贴到 **收集**，写一句为什么想留下它，点 **提取入库** | 插件与[配套服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/tag/1.1.0) |

在当前库的 **设置 → 第三方插件** 里搜索并启用 **Yue Douyin Knowledge**。看不到图标时，先确认启用的是当前库，再重新加载。服务离线时，三个入口都能用。

![左侧点月牙，右下角点月 · 抖音，或按 Ctrl + P 搜抖音](./docs/images/entrances.png)

[在浏览器试写](https://yuegu7800.github.io/yue-douyin-knowledge/)，把答案保存为笔记或白板。要在 Obsidian 里继续写，[下载体验库](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-demo-1.1.0.zip)，解压后在 Obsidian 单独打开「留三秒给对方」，从 **00 先读我** 开始。里面有六篇原创摘录、一张可改写的白板、校对练习和答案。把网页导出的文件放进这个库，两条引文就能点回原文。阅读示例无需第三方插件。

## 字幕和声音差一个字，听谁的？

视频提取选择 **字幕与语音对照**。在下面的自制短片里，画面和声音只差一个字。跳到提示的时间听原片，点选一句或手动改字，保存为带修改记录的校对稿。原笔记保留。

![00:04.5 的画面字幕是日记，语音是笔记，点击可选择或手改](./docs/images/one-word.png)

[先听第二句](https://yuegu7800.github.io/yue-douyin-knowledge/#sound) · [短片 MP4](https://github.com/yuegu7800/yue-douyin-knowledge/raw/1.1.0/examples/three-seconds/%E6%A0%A1%E5%AF%B9%E7%BB%83%E4%B9%A0/%E6%9C%88%E5%85%89%E5%92%8C%E6%97%A5%E5%87%BA.mp4) · [校对面板](./docs/images/review.png) · [配置提取服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend#readme)

## 收集之后，东西放在哪里？

- **作品和想法** 默认保存在库内的 `抖音知识库/`。图片、摘录、校对稿和对读结果分别归入子目录。重复作品按 `douyin_id` 识别，新想法可以另存并链接到旧笔记。
- **链接** 可以先存到待处理。重启后手动继续，每轮最多 10 条，失败的可以单独重试。
- **回看** 只检索带作品编号的笔记和「月」的摘录。对读依据原文里出现的词配对，提供写作提示。你写下的联想和两条引文分别保存。

<details>
<summary><strong>从 1.0.3 升级，或手动安装</strong></summary>

1. 桌面端最低版本为 Obsidian 1.4.0，已在 Windows 的 Obsidian 1.15.1 和 1.16.2 验证。先备份插件目录，保留个人 `data.json`。
2. 在社区插件里检查更新。也可[下载插件 ZIP](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-douyin-knowledge-1.1.0.zip)，将解压出的 `yue-douyin-knowledge` 文件夹放进目标库的 `.obsidian/plugins/`。已有版本只替换 `main.js`、`manifest.json` 和 `styles.css`。
3. 重新加载库并确认已启用。旧版服务曾使用 `5050`。新版默认地址是 `http://127.0.0.1:5051`，请核对插件设置与服务实际端口。使用对照模式还需更新[配套服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend/releases/tag/1.1.0)。
4. 需要回退时，请先备份新设置和待处理，再按[回退说明](./CHANGELOG.md)恢复。

</details>

<details>
<summary><strong>网络、隐私与平台限制 · Network disclosure</strong></summary>

插件在启动和打开面板时检查配置的服务地址。提取与发现会把链接、选项或搜索词发送到该地址。语音提示词只发往本机回环地址。本库搜索、对读和校对不需要云端模型。未提交的草稿请在退出前另存。待处理和部分想法保存在插件的 `data.json` 中，请留意同步范围。

配套服务会联系抖音和媒体主机，首次使用语音模型时可能需要下载。临时音视频默认在提取后清理，元数据、文字、图文图片、日志和可选的登录资料会保留在本机。搜索或推荐可能需要本人验证，也可能没有结果。请只处理有权使用的内容。

The plugin checks the configured service and sends links or search terms for actions you initiate. The service contacts Douyin and media hosts and may download models. Local pairing and writing do not send vault notes to a cloud model. No analytics or paid AI API is required. [Read the English guide](./docs/EN.md).

</details>

---

[使用指南](./docs/GUIDE.md) · [版本记录](./CHANGELOG.md) · [配套服务](https://github.com/yuegu7800/yue-douyin-knowledge-backend) · [问题反馈](https://github.com/yuegu7800/yue-douyin-knowledge/issues) · [MIT](./LICENSE)
