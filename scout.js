"use strict";
// Local teaching examples only. No user URLs, clipboard access or live search.
const catalog = [
  {
    title: "逆光人像，脸太暗怎么办？",
    author: "小满学摄影",
    kind: "视频",
    image: "backlight.jpg",
    text: [
      ["00:00", "让太阳落在人物的肩膀后面。"],
      ["00:04", "先点一下屏幕上的人脸。"],
      ["00:08", "慢慢调高曝光，留意天空的细节。"],
      ["00:12", "如果天空发白，试试用白纸反光。"],
    ],
  },
  {
    title: "用一张白纸给人像补光",
    author: "光圈练习室",
    kind: "图文",
    text: [
      ["第 1 张", "把白纸举到人物斜前方。"],
      ["第 2 张", "缓慢转动纸面，观察脸上阴影的变化。"],
      ["第 3 张", "让补光弱于主光，保留脸部的明暗层次。"],
    ],
  },
  {
    title: "拍出海边剪影的三个步骤",
    author: "小满学摄影",
    kind: "视频",
    text: [
      ["00:00", "让人物在明亮的天空前站定。"],
      ["00:05", "对着人物旁边的天空测光。"],
      ["00:09", "稍微侧身，检查轮廓有没有重叠。"],
    ],
  },
];
const buttons = [...document.querySelectorAll(".chapters button")];
const panel = document.querySelector("#content");
const selected = new Set([0]);
let started = false,
  filter = "全部",
  active = 0,
  page = 0;
function add(parent, tag, text, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}
function action(parent, label, handler, cls = "primary") {
  const btn = add(parent, "button", label, cls);
  btn.onclick = handler;
  return btn;
}
function row(cls = "actions") {
  return add(panel, "div", "", cls);
}
function show(n, focus = true) {
  page = n;
  buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === page)));
  panel.replaceChildren();
  [capture, discover, batch, result][page]();
  if (focus) {
    const h = panel.querySelector("h3");
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
    const bounds = panel.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight)
      document.querySelector("#demo").scrollIntoView({ block: "nearest" });
  }
}
function capture() {
  add(panel, "h3", "收集 · 分享链接");
  add(panel, "p", "复制整段分享文案。插件会从中识别作品链接，去掉重复项。");
  const area = row("share");
  add(area, "div", catalog[0].title);
  add(area, "span", "https://v.douyin.com/…");
  const stats = row("line");
  add(stats, "span", "已识别 1 条视频链接", "tag");
  add(stats, "span", "提取方式　自动提取");
  const actions = row();
  action(actions, "没有链接？按关键词找", () => show(1), "text-link");
  action(actions, "提取入库 →", () => {
    active = 0;
    show(3);
  });
}
function discover() {
  add(panel, "h3", "发现 · 关键词");
  add(panel, "p", "在插件中输入主题。这里用「逆光人像」演示，点击查找试试。");
  const search = row("line");
  add(search, "div", "逆光人像", "input");
  action(search, "查找", () => {
    started = true;
    filter = "全部";
    show(1);
  });
  if (!started) {
    add(panel, "p", "实际搜索需要 Chrome 和配套服务。搜索后先核对作品，再选择导入。", "explain");
    action(row(), "改用分享链接", () => show(0), "text-link");
    return;
  }
  const tools = row("toolbar");
  for (const kind of ["全部", "视频", "图文"]) {
    const b = action(
      tools,
      kind,
      () => {
        filter = kind;
        show(1, false);
        panel.querySelector(".toolbar [aria-pressed=true]").focus({ preventScroll: true });
      },
      "",
    );
    b.setAttribute("aria-pressed", String(filter === kind));
  }
  catalog.forEach((item, i) => {
    if (filter !== "全部" && item.kind !== filter) return;
    const label = add(panel, "label", "", "pick");
    const check = add(label, "input");
    check.type = "checkbox";
    check.checked = selected.has(i);
    if (item.image) {
      const img = add(label, "img");
      img.src = item.image;
      img.alt = "";
    }
    const line = add(label, "span", item.title);
    add(line, "small", item.author + " · " + item.kind);
    check.onchange = () => {
      if (check.checked) selected.add(i);
      else selected.delete(i);
      refresh();
    };
  });
  const controls = row();
  const reset = action(
    controls,
    "取消选择",
    () => {
      selected.clear();
      show(1);
    },
    "text-link",
  );
  const submit = action(controls, "", () => show(2));
  const info = add(panel, "p", "", "info");
  function refresh() {
    const hidden = [...selected].filter((i) => filter !== "全部" && catalog[i].kind !== filter).length;
    info.textContent = hidden ? "已选中 " + hidden + " 条当前筛选外的作品，切回「全部」可核对。" : "";
    submit.disabled = reset.disabled = !selected.size;
    submit.textContent = "导入所选 · " + selected.size;
  }
  refresh();
}
function batch() {
  add(panel, "h3", "收集 · 批量处理");
  add(panel, "p", "这里演示一批作品的处理结果。在插件里可以先存待处理、暂停后续或重试失败项。");
  const ids = started && selected.size ? [...selected] : [0, 1];
  for (const id of ids) {
    const line = row("pick");
    const label = add(line, "span", catalog[id].title);
    add(label, "small", catalog[id].author + " · " + catalog[id].kind);
    action(
      line,
      "查看笔记",
      () => {
        active = id;
        show(3);
      },
      "text-link",
    );
  }
  const repeat = row("pick");
  const label = add(repeat, "span", catalog[ids[0]].title);
  add(label, "small", "同一作品的另一条链接");
  add(repeat, "b", "跳过重复", "tag");
  const controls = row();
  action(
    controls,
    "重新选择",
    () => {
      started = true;
      show(1);
    },
    "text-link",
  );
  action(controls, "查看第一篇 →", () => {
    active = ids[0];
    show(3);
  });
}
function result() {
  const item = catalog[active];
  add(panel, "h3", item.title);
  add(
    panel,
    "p",
    item.author + "　·　" + (item.kind === "视频" ? "画面字幕" : "图文识别") + "　·　示例笔记",
    "by",
  );
  const article = row("transcript");
  for (const [pos, sentence] of item.text) {
    const p = add(article, "p");
    add(p, "time", pos);
    add(p, "span", sentence);
  }
  add(panel, "p", "实际笔记还包含原作链接、作者、作品编号和入库时间。示例来自原创素材，没有对应的抖音作品。");
  const controls = row();
  action(controls, "换个入口试试", () => show(1), "text-link");
  action(controls, "下载示例笔记 ↓", () => {
    const lines = [
      "# " + item.title,
      "",
      "作者 · " + item.author + "　|　原创" + item.kind + "示例",
      "",
      "## 文案",
      "",
    ];
    for (const [pos, sentence] of item.text) lines.push("**" + pos + "**　" + sentence, "");
    lines.push(
      "---",
      "",
      "[探知 · Source Scout](https://yuegu7800.github.io/yue-douyin-knowledge/) · 此样例没有对应的抖音作品。",
      "",
    );
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }));
    const a = add(panel, "a");
    a.href = url;
    a.download = "示例 - " + item.title + ".md";
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}
buttons.forEach((b, i) => (b.onclick = () => show(i)));
const hash = location.hash;
if (hash === "#search" || hash === "#link" || hash === "#note" || hash === "#batch") {
  show({ "#search": 1, "#link": 0, "#note": 3, "#batch": 2 }[hash], false);
  document.getElementById("tour").scrollIntoView();
} else show(0, false);
