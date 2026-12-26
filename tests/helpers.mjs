import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";

const root = fileURLToPath(new URL("../src/", import.meta.url));
export class TFile {
  constructor(path) {
    this.path = path;
    this.basename = path.split("/").pop().replace(/\.md$/, "");
    this.stat = { mtime: Date.now(), size: 10 };
  }
}
export class TFolder {
  constructor(path) { this.path = path; this.children = []; }
}
export function sourceModules(extra = {}) {
  const modules = new Map();
  const obsidian = { TFile, TFolder, normalizePath: (value) => value, requireApiVersion: () => true, ...extra };
  function load(name) {
    if (name === "obsidian") return obsidian;
    if (["node:crypto", "node:http", "node:https"].includes(name)) return createRequire(import.meta.url)(name);
    if (modules.has(name)) return modules.get(name).exports;
    const filename = path.resolve(root, name + ".ts");
    const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2018 },
    });
    const mod = { exports: {} };
    modules.set(name, mod);
    const factory = runInThisContext(`(function (module,exports,require) {${result.outputText}\n})`, { filename });
    factory(mod, mod.exports, load);
    return mod.exports;
  }
  return load;
}

export function vault() {
  const files = new Map();
  const contents = new Map();
  const opened = [];
  const metadata = new Map();
  function create(path, body) {
    if (files.has(path)) throw new Error("File exists");
    const file = new TFile(path);
    files.set(path, file);
    contents.set(path, body);
    return file;
  }
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()].filter((file) => file.path.endsWith(".md")),
      getAbstractFileByPath: (path) => files.get(path) || null,
      createFolder: async (path) => { files.set(path, new TFolder(path)); },
      createBinary: async (path, body) => create(path, body),
      create: async (path, body) => create(path, body),
      cachedRead: async (file) => contents.get(file.path),
      read: async (file) => contents.get(file.path),
    },
    metadataCache: { getFileCache: (file) => metadata.get(file) },
    workspace: { getLeaf: () => ({ openFile: async (file) => { opened.push(file.path); } }) },
    fileManager: { generateMarkdownLink: (file, _target, subpath) => "[[" + file.basename + (subpath || "") + "]]" },
  };
  return { app, opened, contents, create, files, metadata };
}
