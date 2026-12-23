"use strict";
const q = (s) => document.querySelector(s),
  els = (s) => Array.from(document.querySelectorAll(s));
const notes = [
  {
    title: "水面下的故事",
    author: "顾小满",
    excerpts: [
      "写一个秘密，别急着说明它。",
      "人物说完最后一句话，给他留三秒钟的沉默。",
      "读者会听见那句没有说出口的告别。",
    ],
  },
  {
    title: "给对话留白",
    author: "林岸",
    excerpts: [
      "当你不知道怎样接话时，可以停一停。",
      "沉默也能给对方一个把话说完的机会。",
      "别抢着替别人讲完他的故事。",
    ],
  },
  {
    title: "地铁上的观察练习",
    author: "钟遇",
    excerpts: ["挑一个车站，观察有人上车时谁会抬头。", "把你注意到的三个动作记下来，先别解释原因。"],
  },
  {
    title: "让动作代替台词",
    author: "陶然",
    excerpts: ["把那句我舍不得你删掉。", "只留一个动作，让人物走出门时又把灯打开。"],
  },
  {
    title: "窗边的光",
    author: "路遥川",
    excerpts: ["同一个窗户，清晨和傍晚各拍一次。", "观察背景里最暗的那块地方，它也在讲故事。"],
  },
  {
    title: "记忆折页",
    author: "顾小满",
    excerpts: ["把今天最想记下的一个瞬间折进书页。", "第二天再翻开，试试能不能想起那时的声音。"],
  },
];
const topics = [
  {
    name: "沉默",
    order: [1, 1],
    lens: [
      [
        "写一场关于“沉默”的戏。把这个词从台词里删掉，谁的动作会让读者先猜出来？",
        "她把钥匙放回门边，没说再见。他等了三秒，把走廊的灯拧亮了一格。",
      ],
      [
        "同样是等三秒，什么时候是在倾听，什么时候是在回避？",
        "她问：“明天你还来吗？”他低头剥完了半个橘子。",
      ],
      [
        "下次想插话时等三秒。你会观察什么，又会在什么时候开口？",
        "我想听听他是不是还有半句。如果他说“喂，你在吗”，我就先答一声。",
      ],
    ],
  },
  {
    name: "动作",
    order: [1, 1],
    lens: [
      [
        "在地铁门关闭以前，写一个谁也没说出口的告别。",
        "车门快合上时，他用袖口擦了擦玻璃，好让里面的人再看见他一次。",
      ],
      [
        "哪个动作看起来像挽留，也可能只是习惯？用一个细节改变读者的判断。",
        "他又把门边的灯打开了。她回过头，猫正蹲在食盆旁。",
      ],
      [
        "下一站，记住一个动作。先写看见的，再写你猜的。",
        "她把纸袋换到左手。也许是为了空出右手，牵住那个刚上车的小孩。",
      ],
    ],
  },
  {
    name: "光与声音",
    order: [1, 1],
    lens: [
      [
        "让一个人只记得画面，另一个人只记得声音。他们回想的是哪一天？",
        "他说，那天窗帘是橙色的。她只记得两只行李箱滚过门槛，响了四下。",
      ],
      ["照片里最安静的地方，可能藏着什么声音？", "窗台上那块暗影是一台旧收音机。照片拍完，球赛刚好扳平。"],
      [
        "今天挑一个角落，明天先不看照片，能想起哪些声音？",
        "拍下窗边那张空椅子。明早回想一下，当时窗外有没有自行车铃。",
      ],
    ],
  },
];
let group = 0,
  lens = 0,
  slips = topics.map((t) => t.order.slice());
const inputs = new Map(),
  noteFor = (i) => notes[group * 2 + i],
  source = (i) => noteFor(i).excerpts[slips[group][i]],
  id = () => [group, lens, ...slips[group]].join("/");
const topic = () => topics[group],
  both = () => [0, 1].every((k) => source(k).includes(topic().name));
const meaning = () => (both() ? topic().name : ["告别与倾听", "车站与告别", "光与声音"][group]);
const prompts = () =>
  both() || group === 2
    ? topic().lens[lens]
    : [
        [
          "让两句话分别出自两个角色。一人想留下，另一人正准备走。他们最后做了什么？",
          "她把他叫住，把手里的伞递过去。伞柄上还贴着他们借书时写的号码。",
        ],
        [
          "把两段话放在同一件小事里。哪个细节会让你改变第一印象？",
          "他没追出去，却把玄关的那双旧鞋挪回门口。",
        ],
        [
          "明天遇到相似的片刻，试着多留意一个细节。你会选什么？",
          "先记下一个人做了什么，隔一天再写我觉得他为什么这样做。",
        ],
      ][lens];
const palettes = els(".tabs button"),
  editor = q("#thought");
function add(parent, tag, s) {
  const el = document.createElement(tag);
  el.textContent = s;
  parent.appendChild(el);
  return el;
}
function quote(i) {
  const art = document.createElement("article"),
    head = add(art, "header", ""),
    auth = noteFor(i);
  art.className = "source";
  add(head, "span", "《" + auth.title + "》");
  add(head, "span", auth.author);
  const line = add(art, "blockquote", ""),
    word = topic().name,
    pos = source(i).indexOf(word);
  if (pos === -1 || !both()) line.textContent = source(i);
  else {
    line.append(source(i).slice(0, pos));
    add(line, "mark", word);
    line.append(source(i).slice(pos + word.length));
  }
  const meta = add(art, "div", "");
  meta.className = "meta";
  add(meta, "span", "原句 " + (slips[group][i] + 1) + " / " + auth.excerpts.length);
  const change = add(meta, "button", "换一句 ↻");
  change.setAttribute("aria-label", "换一句《" + auth.title + "》里的原文");
  change.onclick = () => {
    slips[group][i] = (slips[group][i] + 1) % auth.excerpts.length;
    render();
    els(".meta button")[i].focus({ preventScroll: true });
  };
  return art;
}
function update() {
  q("#status").textContent = "把导出文件放进「留三秒给对方」体验库，就能点回两篇原文。";
  q("#fallback").hidden = true;
  palettes.forEach((e, i) => e.setAttribute("aria-pressed", String(i === lens)));
  q("#prompt").textContent = prompts()[0];
  editor.value = inputs.get(id()) || "";
  q("#example p").textContent = prompts()[1];
  toggleSample(false);
}
function render() {
  q("#topicName").textContent = both() ? "两篇里的「" + topic().name + "」" : meaning();
  q("#pair").replaceChildren(quote(0), quote(1));
  update();
}
function toggleSample(open) {
  q("#example").hidden = !open;
  q("#openExample").textContent = open ? "收起示例" : "读一条示例";
  q("#openExample").setAttribute("aria-expanded", String(open));
}
editor.oninput = () => {
  inputs.set(id(), editor.value);
  q("#status").textContent = "把导出文件放进「留三秒给对方」体验库，就能点回两篇原文。";
  q("#fallback").hidden = true;
};
q("#next").onclick = () => {
  group = (group + 1) % topics.length;
  render();
};
palettes.forEach(
  (e, i) =>
    (e.onclick = () => {
      lens = i;
      update();
    }),
);
q("#openExample").onclick = () => toggleSample(q("#example").hidden);
function markdown() {
  const lines = [
    "# 对读 · " + meaning(),
    "",
    "## " + palettes[lens].textContent,
    "",
    prompts()[0],
    "",
    editor.value.trim() || "（在这里续写）",
    "",
  ];
  for (const i of [0, 1]) {
    const n = noteFor(i);
    lines.push("## " + n.title, "", "> " + source(i), "", "[[" + n.title + "#文案]] · " + n.author, "");
  }
  lines.push(
    "---",
    "",
    "[月 · 原创体验库](https://github.com/yuegu7800/yue-douyin-knowledge/releases/download/1.1.0/yue-demo-1.1.0.zip)",
    "",
  );
  return lines.join("\n");
}
q("#copy").onclick = async () => {
  const s = markdown();
  const current = id();
  try {
    await navigator.clipboard.writeText(s);
    if (current === id()) q("#status").textContent = "已复制，带有两篇来源。可以粘贴到体验库。";
  } catch {
    if (current !== id()) return;
    q("#fallback").hidden = false;
    q("#fallbackText").value = s;
    q("#fallbackText").focus();
    q("#fallbackText").select();
    q("#status").textContent = "浏览器限制自动复制，文字已选中。请用系统的复制命令。";
  }
};
function whiteboard() {
  const board = {
    nodes: [
      {
        id: "0000000000000001",
        type: "file",
        x: -655,
        y: 320,
        width: 360,
        height: 275,
        color: "#258272",
        file: "水面下的故事.md",
        subpath: "#文案",
      },
      {
        id: "0000000000000002",
        type: "file",
        x: 295,
        y: 320,
        width: 360,
        height: 275,
        color: "#bd773c",
        file: "给对话留白.md",
        subpath: "#文案",
      },
      {
        id: "0000000000000003",
        type: "text",
        x: -655,
        y: 0,
        width: 360,
        height: 220,
        color: "#258272",
        text: "",
      },
      {
        id: "0000000000000004",
        type: "text",
        x: 295,
        y: 0,
        width: 360,
        height: 220,
        color: "#bd773c",
        text: "",
      },
      {
        id: "0000000000000005",
        type: "text",
        x: -207,
        y: 0,
        width: 414,
        height: 220,
        color: "#7961ae",
        text: "",
      },
      { id: "0000000000000006", type: "text", x: -207, y: 320, width: 414, height: 275, text: "" },
    ],
    edges: [
      {
        id: "0000000000000007",
        fromNode: "0000000000000001",
        fromSide: "top",
        toNode: "0000000000000003",
        toSide: "bottom",
        color: "#258272",
        toEnd: "arrow",
      },
      {
        id: "0000000000000008",
        fromNode: "0000000000000002",
        fromSide: "top",
        toNode: "0000000000000004",
        toSide: "bottom",
        color: "#bd773c",
        toEnd: "arrow",
      },
      {
        id: "0000000000000009",
        fromNode: "0000000000000003",
        fromSide: "right",
        toNode: "0000000000000005",
        toSide: "left",
        color: "#258272",
        toEnd: "arrow",
      },
      {
        id: "000000000000000a",
        fromNode: "0000000000000004",
        fromSide: "left",
        toNode: "0000000000000005",
        toSide: "right",
        color: "#bd773c",
        toEnd: "arrow",
      },
      {
        id: "000000000000000b",
        fromNode: "0000000000000005",
        fromSide: "bottom",
        toNode: "0000000000000006",
        toSide: "top",
        color: "#7961ae",
        toEnd: "arrow",
      },
    ],
  };
  const nodes = board.nodes;
  for (const index of [0, 1]) {
    const entry = noteFor(index);
    nodes[index].file = entry.title + ".md";
    nodes[index + 2].text = "**" + entry.author + "**\n\n" + source(index);
  }
  nodes[4].text =
    "## 对读 · " + meaning() + "\n\n**" + palettes[lens].textContent + "**\n\n" + prompts()[0];
  nodes[5].text = "### 我的联想\n\n" + (editor.value.trim() || "双击这里，写下你想到的第一句话。");
  const lines = nodes[5].text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil([...line].length / 22)), 0);
  nodes[5].height = Math.min(700, Math.max(275, 36 + 25 * lines));
  return JSON.stringify(board, null, 2);
}
function download(canvas) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([canvas ? whiteboard() : markdown()], {
      type: canvas ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8",
    }),
  );
  link.download =
    "我的对读 · " + meaning() + " · " + palettes[lens].textContent + (canvas ? ".canvas" : ".md");
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4500);
  q("#status").textContent = canvas
    ? "已请求下载。把白板放进体验库，用 Obsidian 打开后按 Shift + 1 看全图。"
    : "已请求下载。放入体验库后，就能沿文末的链接回到两篇原文。";
}
q("#save").onclick = () => download(false);
q("#canvas").onclick = () => download(true);
const audio = q("#soundbite"),
  play = q("#play"),
  wave = q("#wave");
const bars = [
  15, 21, 20, 12, 34, 47, 24, 14, 13, 26, 32, 12, 14, 17, 21, 13, 8, 52, 53, 36, 17, 13, 20, 17, 20, 16, 8,
  14, 23, 20, 13, 8, 17, 12, 8, 15, 15, 17, 12, 5, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
];
for (const n of bars) {
  const bar = add(wave, "i", "");
  bar.style.height = n + "px";
}
function playing(on) {
  play.setAttribute("aria-label", on ? "暂停语音" : "播放三秒语音");
  q("#play path").setAttribute("d", on ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M6 3 21 12 6 21z");
}
function meter() {
  const t = audio.ended ? 0 : audio.currentTime;
  q("#hear").textContent = "0:0" + Math.max(0, Math.ceil(3 - t));
  Array.from(wave.children).forEach((el, i) => el.classList.toggle("done", (i * 3) / bars.length < t));
}
audio.ontimeupdate = meter;
audio.onended = () => {
  playing(false);
  meter();
};
audio.onpause = () => playing(false);
audio.onplay = () => playing(true);
play.onclick = async () => {
  if (!audio.paused) {
    audio.pause();
    return;
  }
  try {
    if (audio.ended) audio.currentTime = 0;
    await audio.play();
  } catch {
    reveal("语音暂时无法播放，下面是文字对照。");
  }
};
function reveal(heading) {
  const out = q("#reveal");
  out.hidden = false;
  out.replaceChildren();
  add(out, "b", heading);
  add(
    out,
    "span",
    "字幕写着「日记」，声音说的是「笔记」。在桌面插件里，可以选其中一句或手改，另存一份校对稿。",
  );
  q("#answer").setAttribute("aria-expanded", "true");
  q("#answer").textContent = "收起文字对照";
  if (out.getBoundingClientRect().top < 0) out.scrollIntoView({ block: "nearest" });
}
const choices = els(".choices button");
choices.forEach(
  (c, i) =>
    (c.onclick = () => {
      choices.forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
      reveal(i === 1 ? "你听出了那个「笔」字。" : "你选的是画面上写的词。");
    }),
);
q("#answer").onclick = () => {
  if (q("#reveal").hidden) reveal("两条记录只差一个字。");
  else {
    q("#reveal").hidden = true;
    q("#answer").setAttribute("aria-expanded", "false");
    q("#answer").textContent = "查看文字对照";
    choices.forEach((b) => b.setAttribute("aria-pressed", "false"));
  }
};
function theme(night) {
  document.documentElement.dataset.theme = night ? "night" : "day";
  const label = night ? "切换日色" : "切换夜色";
  q("#theme").title = label;
  q("#theme").setAttribute("aria-label", label);
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  p.setAttribute(
    "d",
    night
      ? "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"
      : "M21 14A9 9 0 1 1 10 3a8 8 0 0 0 11 11Z",
  );
  icon.append(p);
  q("#theme").replaceChildren(icon);
}
q("#theme").onclick = () => theme(document.documentElement.dataset.theme !== "night");
theme(matchMedia("(prefers-color-scheme:dark)").matches);
render();
