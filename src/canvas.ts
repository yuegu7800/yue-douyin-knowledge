import { literal, singleLine } from "./markdown";
import { LENSES, promptFor, type Dialogue, type Entry, type Passage } from "./reading";

// JSON Canvas 1.0. Positions and IDs are local to this new file. Source nodes
// reference the actual vault files, while the quoted text stays as captured.
export function dialogueCanvas(draft: Dialogue, title: string): string {
  const { pair, first, second, lens, idea } = draft;
  const left = "#258272";
  const right = "#bd773c";
  const center = "#7961ae";
  const id = (n: number) => n.toString(16).padStart(16, "0");
  const reference = (entry: Entry) =>
    ({ file: entry.path, ...(entry.section ? { subpath: "#" + entry.section } : {}) });
  const quote = (entry: Entry, part: Passage): string =>
    `**${literal(singleLine(entry.author))}**\u3000${part.time || ""}\n\n${literal(part.text).replace(/\n/g, "  \n")}`;
  const q1 = quote(pair.left, first);
  const q2 = quote(pair.right, second);
  const prompt = `## ${literal(title)}\n\n**${LENSES[lens]}**\n\n${promptFor(lens, pair.bridge)}`;
  const estimate = (text: string, cols: number) => text.split("\n")
    .reduce((lines, value) => lines + Math.max(1, Math.ceil([...value].length / cols)), 0);
  const height = Math.max(220, 30 + 25 * Math.max(estimate(q1, 18), estimate(q2, 18), estimate(prompt, 22)));
  const y = height + 100;
  const fileHeight = 275;
  const writing = `### 我的联想\n\n${idea.trim() || "双击这里，写下你想到的第一句话。"}`;
  const nodes = [
    { id: id(1), type: "file", x: -655, y, width: 360, height: fileHeight, color: left, ...reference(pair.left) },
    { id: id(2), type: "file", x: 295, y, width: 360, height: fileHeight, color: right, ...reference(pair.right) },
    { id: id(3), type: "text", x: -655, y: 0, width: 360, height, color: left, text: q1 },
    { id: id(4), type: "text", x: 295, y: 0, width: 360, height, color: right, text: q2 },
    { id: id(5), type: "text", x: -207, y: 0, width: 414, height, color: center, text: prompt },
    { id: id(6), type: "text", x: -207, y, width: 414,
      height: Math.min(700, Math.max(fileHeight, 36 + 25 * estimate(writing, 22))), text: writing },
  ];
  const edges = [
    { fromNode: id(1), fromSide: "top", toNode: id(3), toSide: "bottom", color: left },
    { fromNode: id(2), fromSide: "top", toNode: id(4), toSide: "bottom", color: right },
    { fromNode: id(3), fromSide: "right", toNode: id(5), toSide: "left", color: left },
    { fromNode: id(4), fromSide: "left", toNode: id(5), toSide: "right", color: right },
    { fromNode: id(5), fromSide: "bottom", toNode: id(6), toSide: "top", color: center },
  ].map((edge, index) => ({ id: id(index + 7), ...edge, toEnd: "arrow" }));
  return JSON.stringify({ nodes, edges }, null, 2);
}
