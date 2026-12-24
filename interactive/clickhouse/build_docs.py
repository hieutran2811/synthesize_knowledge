#!/usr/bin/env python3
"""Render docs/clickhouse/*.md into HTML fragments for the interactive course.

The Markdown files stay the single source of truth. This script uses the same Markdown
extensions as mkdocs.yml, so heading ids (section anchors) match the documentation site.

Output (interactive/clickhouse/docs/):
  <key>.html   one HTML fragment per document (no front matter, links rewritten)
  index.json   documents, their sections (id, number, text) and glossary entries

Links between ClickHouse docs become in-page routes "#doc-<key>" / "#doc-<key>--<anchor>".
Links to files outside the topic (labs, other topics) become plain text with their path.

Usage:  python interactive/clickhouse/build_docs.py [output-dir]
"""
import html
import json
import re
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "clickhouse"
OUT = Path(__file__).resolve().parent / "docs"
EXT = ["admonition", "attr_list", "tables", "toc", "pymdownx.details", "pymdownx.superfences", "pymdownx.highlight"]
EXT_CFG = {"pymdownx.highlight": {"use_pygments": False}}


def key_of(name):
    stem = Path(name).stem
    return stem.removeprefix("clickhouse_").replace("_", "-")


def strip_front_matter(text):
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            return text[end + 4:].lstrip("\n")
    return text


def front_title(text):
    m = re.search(r'^title:\s*"?(.*?)"?\s*$', text, re.M)
    return m.group(1) if m else None


LINK = re.compile(r'<a href="([^"]*)">(.*?)</a>', re.S)


def rewrite_links(fragment, key, known):
    def sub(m):
        href, label = m.group(1), m.group(2)
        if href.startswith(("http://", "https://")):
            return f'<a href="{href}" target="_blank" rel="noopener">{label}</a>'
        if href.startswith("#"):
            return f'<a href="#doc-{key}--{href[1:]}">{label}</a>'
        path, _, anchor = href.partition("#")
        if "/" not in path and path.endswith(".md") and key_of(path) in known:
            target = f"#doc-{key_of(path)}" + (f"--{anchor}" if anchor else "")
            return f'<a href="{target}">{label}</a>'
        # outside the topic: show the label and the repository path, no link
        shown = html.escape(str((Path("docs/clickhouse") / path).as_posix()))
        return f'<span class="ext" title="Có trong repository: {shown}">{label}</span>'
    return LINK.sub(sub, fragment)


HEAD = re.compile(r'<h([23]) id="([^"]+)">(.*?)</h\1>', re.S)
NUM = re.compile(r'^(\d+(?:\.\d+)*|E\d+b?)[.\s]')


def sections(fragment):
    out = []
    for level, hid, inner in HEAD.findall(fragment):
        text = html.unescape(re.sub(r"<[^>]+>", "", inner)).strip()
        m = NUM.match(text)
        out.append({"id": hid, "level": int(level), "num": m.group(1) if m else None, "text": text})
    return out


def cell_links(md_cell, known):
    m = re.search(r"\]\(([^)]+)\)", md_cell)
    if not m:
        return None
    path, _, anchor = m.group(1).partition("#")
    if path.endswith(".md") and key_of(path) in known:
        return f"#doc-{key_of(path)}" + (f"--{anchor}" if anchor else "")
    return None


def plain(md_cell):
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", md_cell)
    return s.replace("`", "").replace("**", "").strip()


def glossary(known):
    rows = []
    for line in (SRC / "glossary.md").read_text(encoding="utf-8").splitlines():
        if not line.startswith("| ") or line.startswith("| Thuật ngữ") or set(line) <= set("|- "):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 4:
            continue
        term = plain(cells[0])
        aliases = [a.strip() for a in re.split(r"\s/\s", re.sub(r"\(.*?\)", "", term)) if len(a.strip()) >= 3]
        rows.append({"term": term, "aliases": aliases, "meaning": plain(cells[1]),
                     "confuse": plain(cells[2]), "link": cell_links(cells[3], known)})
    return rows


def main(out=OUT):
    out = Path(out)
    files = sorted(SRC.glob("*.md"))
    known = {key_of(f.name) for f in files}
    out.mkdir(exist_ok=True)
    docs = []
    for f in files:
        raw = f.read_text(encoding="utf-8")
        md = markdown.Markdown(extensions=EXT, extension_configs=EXT_CFG)
        body = md.convert(strip_front_matter(raw))
        body = re.sub(r"<!-- AUTO-GENERATED-DOC-INDEX:START -->.*?<!-- AUTO-GENERATED-DOC-INDEX:END -->", "", body, flags=re.S)
        key = key_of(f.name)
        body = rewrite_links(body, key, known)
        (out / f"{key}.html").write_text(body, encoding="utf-8", newline="\n")
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S)
        docs.append({"key": key, "file": f"docs/clickhouse/{f.name}",
                     "title": html.unescape(re.sub(r"<[^>]+>", "", h1.group(1))).strip() if h1 else front_title(raw),
                     "sections": sections(body)})
    index = {"source": "docs/clickhouse/*.md", "docs": docs, "glossary": glossary(known)}
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    print(f"{len(docs)} docs, {sum(len(d['sections']) for d in docs)} sections, {len(index['glossary'])} glossary terms")


if __name__ == "__main__":
    import sys
    main(sys.argv[1] if len(sys.argv) > 1 else OUT)
