import { Modal, Notice, Setting, TFile, type App } from "obsidian";
import { createDocument } from "./note-writer";
import { exportTranscript, isTranscript, transcriptTimes } from "./timestamps";
import { warn } from "./ui";
import { safeFolder } from "./utils";

export async function openTranscriptExport(app: App, path: string, noteFolder: string): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile) || !isTranscript(app.metadataCache.getFileCache(file)?.frontmatter)) {
    throw new Error("来源笔记已变化，请刷新回看列表。");
  }
  const original = await app.vault.read(file);
  const count = transcriptTimes(original).size;
  const folder = safeFolder(noteFolder) + "/导出";
  const modal = new Modal(app);
  modal.modalEl.addClass("yue-export");
  modal.titleEl.setText("导出 Markdown 副本");
  const root = modal.contentEl;
  root.createEl("p", { text: file.basename });
  let includeTimes = count > 0;
  new Setting(root).setName("副本带文案时间戳")
    .setDesc(count ? "识别到 " + count + " 个时间点。关闭只移除文案行首的时间，保留图片序号和校对线索。" :
      "未识别到文案时间戳。按原文导出，不补造时间。")
    .addToggle((toggle) => toggle.setValue(includeTimes).setDisabled(!count)
      .onChange((value) => { includeTimes = value; }));
  root.createEl("p", { text: "保存到本库的「" + folder + "」。原稿和阅读设置不变，重名时自动编号。" });
  new Setting(root)
    .addButton((button) => button.setButtonText("取消").onClick(() => modal.close()))
    .addButton((button) => button.setButtonText("导出副本").setCta().onClick(async () => {
      button.setDisabled(true);
      const withTimes = includeTimes;
      try {
        if (file !== app.vault.getAbstractFileByPath(path) || await app.vault.read(file) !== original) {
          throw new Error("原稿有变动，请重新打开导出窗口。");
        }
        const label = !count ? "副本" : withTimes ? "带时间" : "无文案时间";
        const copy = exportTranscript(original, withTimes);
        const saved = await createDocument(app, folder, label + " · " + file.basename, () => copy);
        modal.close();
        new Notice("副本已保存到 " + saved.path, 6000);
      } catch (error) {
        button.setDisabled(false);
        warn(error);
      }
    }));
  modal.open();
}
