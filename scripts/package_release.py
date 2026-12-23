"""Build the two user downloads from an explicit list of files. No third-party dependencies."""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ("main.js", "manifest.json", "styles.css")
SAMPLES = (
    "00 先读我.md", "水面下的故事.md", "给对话留白.md", "地铁上的观察练习.md",
    "让动作代替台词.md", "窗边的光.md", "记忆折页.md", "对读 · 沉默.canvas",
    "对读 · 沉默.md", "校对练习/月光和日出.md", "校对练习/月光和日出.mp4",
    "校对练习/月光和日出.srt", "校对练习/校对 · 月光和日出.md",
)


def parse_json(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def package(target, prefix, source, filenames):
    with ZipFile(target, "w") as out:
        for name in sorted(filenames):
            path = source / name
            if not path.is_file() or path.is_symlink() or not path.stat().st_size:
                raise ValueError(f"Missing or invalid file: {path}")
            info = ZipInfo(f"{prefix}/{name}")
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            out.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(target) as check:
        if check.testzip() or len(check.namelist()) != len(filenames):
            raise ValueError(f"Failed archive integrity check: {target}")


def main(tag):
    manifest = parse_json("manifest.json")
    plugin = manifest["id"]
    versions = parse_json("versions.json")
    if not re.fullmatch(r"\d+\.\d+\.\d+", tag) or tag != manifest["version"]:
        raise ValueError("The release tag must exactly match manifest.version")
    if plugin != "yue-douyin-knowledge" or versions.get(tag) != manifest["minAppVersion"]:
        raise ValueError("Invalid plugin ID or missing Obsidian version mapping")
    if any(parse_json(name)["version"] != tag for name in ("package.json", "package-lock.json")):
        raise ValueError("Version mismatch in npm metadata")

    output = ROOT / "dist"
    output.mkdir(exist_ok=True)
    title, notes = (ROOT / "docs/releases" / f"{tag}.md").read_text(encoding="utf-8").split("\n", 1)
    if not title.startswith(f"# {tag} ") or not notes.strip():
        raise ValueError("Provide a release title and notes in docs/releases/<tag>.md")
    (output / "title.txt").write_text(title[2:].strip(), encoding="utf-8")
    (output / "notes.md").write_text(notes.strip() + "\n", encoding="utf-8", newline="\n")

    manual = output / f"{plugin}-{tag}.zip"
    demo = output / f"yue-demo-{tag}.zip"
    package(manual, plugin, ROOT, (*ASSETS, "LICENSE"))
    package(demo, "留三秒给对方", ROOT / "examples/three-seconds", SAMPLES)
    files = [ROOT / asset for asset in ASSETS] + [manual, demo]
    sums = "".join(f"{sha256(path.read_bytes()).hexdigest()}  {path.name}\n" for path in files)
    (output / "SHA256SUMS.txt").write_text(sums, encoding="utf-8", newline="\n")
    print(sums, end="")


if __name__ == "__main__":
    main(sys.argv[1])
