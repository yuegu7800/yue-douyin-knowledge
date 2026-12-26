import { Notice, PluginSettingTab, Setting, type App, type SettingDefinition, type SettingDefinitionItem } from "obsidian";
import { DEFAULT_SETTINGS, TRANSCRIPT_MODES, WHISPER_MODELS, type YueSettings } from "./contracts";
import { describeError } from "./errors";
import type YueDouyinKnowledgePlugin from "./main";
import { normalizeServerUrl, readSettings, safeFolder } from "./utils";

type Key = keyof YueSettings;
type Row = SettingDefinition<Key>;

function validation(check: (value: string) => string): (value: string) => string | undefined {
  return (value) => {
    try { check(value); return; }
    catch (error) { return describeError(error); }
  };
}

export class YueSettingsTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: YueDouyinKnowledgePlugin) {
    super(app, plugin);
  }

  private controls(): { heading: string; items: Row[] }[] {
    const defaults = DEFAULT_SETTINGS;
    return [
      { heading: "入口与连接", items: [
        {
          name: "打开探知 · Source Scout",
          desc: "左侧找月牙播放图标，或点击底部「探知」。服务离线时也可摘录和回看。",
          action: () => this.plugin.openStudio(),
        },
        {
          name: "提取服务地址",
          desc: "Windows 启动器使用 5051 端口。仅在你信任的服务上处理作品链接和搜索词。",
          control: {
            type: "text", key: "serverUrl", defaultValue: defaults.serverUrl,
            placeholder: defaults.serverUrl, validate: validation(normalizeServerUrl),
          },
        },
        {
          name: "检查连接", desc: "检查字幕识别、语音转写和浏览器依赖。",
          action: () => this.plugin.openStudio("service"),
        },
      ] },
      { heading: "提取与校对", items: [
        {
          name: "默认提取方式", desc: "自动模式优先读字幕。对照模式会额外转写语音，只标出差异，不替你改字。",
          control: { type: "dropdown", key: "transcriptMode", defaultValue: defaults.transcriptMode, options: TRANSCRIPT_MODES },
        },
        {
          name: "语音模型", desc: "模型越大通常越慢，首次使用可能需要下载。",
          control: { type: "dropdown", key: "whisperModel", defaultValue: defaults.whisperModel,
            options: WHISPER_MODELS.reduce<Record<string, string>>((all, value) => ({ ...all, [value]: value }), {}) },
        },
        {
          name: "本库语音提示词",
          desc: "可选。用逗号分隔人名、书名或术语，最多 160 字。仅在本机提取时给语音模型作参考，不会直接替换文字。",
          control: { type: "text", key: "whisperHints", defaultValue: "",
            placeholder: "例如，海马体，工作记忆",
            validate: (value) => Array.from(value).length > 160 ? "提示词最多 160 字。" : undefined },
        },
        {
          name: "阅读视图显示时间戳", desc: "只切换本库探知文案的行首时间。原稿、图片序号和校对定位都保留，导出副本时单独选择。",
          control: { type: "toggle", key: "timestamps", defaultValue: defaults.timestamps },
        },
      ] },
      { heading: "整理单篇笔记", items: [
        {
          name: "校订与学习笔记",
          desc: "在整理页选择原稿、设置模型和本库默认成稿。只在确认范围和调用上限后发送。",
          action: () => this.plugin.openStudio("organize"),
        },
      ] },
      { heading: "保存到本库", items: [
        {
          name: "笔记文件夹", desc: "新摘录和对读笔记分别保存在此目录下的子文件夹。",
          control: { type: "text", key: "noteFolder", defaultValue: defaults.noteFolder, validate: validation(safeFolder) },
        },
        {
          name: "保存图文图片", desc: "关闭后仅写入文案。视频和音频由提取服务临时处理。",
          control: { type: "toggle", key: "saveImages", defaultValue: defaults.saveImages },
        },
        {
          name: "图片附件文件夹",
          control: { type: "text", key: "attachmentFolder", defaultValue: defaults.attachmentFolder, validate: validation(safeFolder) },
        },
        {
          name: "导入后打开笔记", desc: "一批作品处理结束后打开最后创建的一篇。",
          control: { type: "toggle", key: "openAfterCreate", defaultValue: defaults.openAfterCreate },
        },
      ] },
    ];
  }

  override getSettingDefinitions(): SettingDefinitionItem<Key>[] {
    return this.controls().map(({ heading, items }) => ({ type: "group", heading, items }));
  }

  override getControlValue(key: string): unknown {
    if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) return this.plugin.settings[key as Key];
    return undefined;
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) return;
    try {
      if (key === "timestamps" && typeof value === "boolean") {
        await this.plugin.setReadingTimes(value);
        return;
      }
      if (key === "serverUrl") value = normalizeServerUrl(String(value));
      if (key === "whisperHints" && Array.from(String(value)).length > 160) throw new Error("提示词最多 160 字。");
      if (key === "noteFolder" || key === "attachmentFolder") value = safeFolder(String(value));
      this.plugin.settings = readSettings({ ...this.plugin.settings, [key]: value });
      await this.plugin.saveSettings();
      if (key === "serverUrl") this.plugin.refresh();
    } catch (error) {
      new Notice(describeError(error));
    }
  }

  // Pre-1.13 clients use the same definitions through the imperative API.
  override display(): void {
    this.containerEl.empty();
    for (const section of this.controls()) {
      new Setting(this.containerEl).setName(section.heading).setHeading();
      for (const definition of section.items) {
        const row = new Setting(this.containerEl).setName(definition.name);
        if (definition.desc) row.setDesc(definition.desc);
        if ("action" in definition && definition.action) {
          const action = definition.action;
          row.addButton((button) => button.setButtonText("打开").onClick(() => action(0)));
        }
        if (!("control" in definition) || !definition.control) continue;
        const control = definition.control;
        const key = control.key;
        const value = this.getControlValue(key);
        if (control.type === "text") row.addText((text) => {
          text.setValue(String(value));
          text.inputEl.addEventListener("change", () => void this.setControlValue(key, text.getValue()));
        });
        if (control.type === "toggle") row.addToggle((toggle) => toggle.setValue(Boolean(value))
          .onChange((next) => this.setControlValue(key, next)));
        if (control.type === "dropdown") row.addDropdown((menu) => {
          menu.addOptions(control.options).setValue(String(value)).onChange((next) => this.setControlValue(key, next));
        });
      }
    }
  }
}
