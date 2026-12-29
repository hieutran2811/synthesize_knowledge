#!/usr/bin/env python3
"""Render a topic's Markdown documents into HTML fragments for its interactive course.

The Markdown files stay the single source of truth. This script uses the same Markdown
extensions as mkdocs.yml, so heading ids (section anchors) match the documentation site.

Each course folder has a course.json:
  {"src": "docs/<topic>", "prefix": "<topic>_"}
src     folder of the topic's Markdown, read recursively (sub-folders such as fundamentals/)
prefix  file-name prefix dropped from document keys ("clickhouse_engines.md" -> "engines")
include optional list of paths relative to src: only these documents are bundled (a topic
        whose rewrite is partial bundles its reviewed documents only); links to the others
        become plain text, like links that leave the topic
glossary_until  optional line prefix in glossary.md where glossary parsing stops (rows below
        it, such as terms of documents that are not bundled, are not used)
glossary_bundled_only  optional, true: keep only glossary rows whose link points into a bundled
        document (terms of documents written but not yet reviewed stay out of the popovers)

Output (interactive/<topic>/docs/):
  <key>.html   one HTML fragment per document (no front matter, links rewritten)
  index.json   documents, their sections (id, number, text) and glossary entries

Links between the topic's documents become in-page routes "#doc-<key>" / "#doc-<key>--<anchor>".
Links to files outside the topic (labs, other topics) become plain text with their repository path.

Usage:  python interactive/engine/build_docs.py <topic> [output-dir]
"""
import html
import json
import posixpath
import re
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parents[2]
INTERACTIVE = ROOT / "interactive"
EXT = ["admonition", "attr_list", "tables", "toc", "pymdownx.details", "pymdownx.superfences", "pymdownx.highlight"]
EXT_CFG = {"pymdownx.highlight": {"use_pygments": False}}


class Topic:
    def __init__(self, name):
        self.name = name
        cfg = json.loads((INTERACTIVE / name / "course.json").read_text(encoding="utf-8"))
        self.src_rel = cfg["src"].strip("/")
        self.src = ROOT / self.src_rel
        self.prefix = cfg.get("prefix", "")
        self.include = cfg.get("include")
        self.glossary_until = cfg.get("glossary_until")
        self.glossary_bundled_only = bool(cfg.get("glossary_bundled_only", False))
        self.out = INTERACTIVE / name / "docs"

    def files(self):
        found = sorted(self.src.rglob("*.md"), key=lambda p: p.relative_to(self.src).as_posix())
        if self.include is None:
            return found
        wanted = set(self.include)
        missing = wanted - {self.rel(f) for f in found}
        if missing:
            raise SystemExit("course.json include lists missing documents: " + ", ".join(sorted(missing)))
        return [f for f in found if self.rel(f) in wanted]

    def key_of(self, name):
        stem = Path(name).stem
        return stem.removeprefix(self.prefix).replace("_", "-")

    def rel(self, f):
        return f.relative_to(self.src).as_posix()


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


def resolve(topic, doc_rel, path):
    """Target of a relative link written in doc_rel, as a path relative to the topic folder
    (None when it leaves the folder) and as a repository path."""
    joined = posixpath.normpath(posixpath.join(posixpath.dirname(doc_rel), path))
    inside = None if joined.startswith("..") else joined
    return inside, posixpath.normpath(posixpath.join(topic.src_rel, joined))


def rewrite_links(fragment, key, doc_rel, topic, known):
    def sub(m):
        href, label = m.group(1), m.group(2)
        if href.startswith(("http://", "https://")):
            return f'<a href="{href}" target="_blank" rel="noopener">{label}</a>'
        if href.startswith("#"):
            return f'<a href="#doc-{key}--{href[1:]}">{label}</a>'
        path, _, anchor = href.partition("#")
        inside, repo_path = resolve(topic, doc_rel, path)
        if inside and inside.endswith(".md") and inside in known:
            target = f"#doc-{known[inside]}" + (f"--{anchor}" if anchor else "")
            return f'<a href="{target}">{label}</a>'
        # outside the topic: show the label and the repository path, no link
        return f'<span class="ext" title="Có trong repository: {html.escape(repo_path)}">{label}</span>'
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


def cell_link(md_cell, topic, doc_rel, known):
    for target in re.findall(r"\]\(([^)]+)\)", md_cell):
        path, _, anchor = target.partition("#")
        inside, _ = resolve(topic, doc_rel, path)
        if inside in known:
            return f"#doc-{known[inside]}" + (f"--{anchor}" if anchor else "")
    return None


def plain(md_cell):
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", md_cell)
    return s.replace("`", "").replace("**", "").strip()


def glossary(topic, known):
    """Rows of every table whose header starts with "Thuật ngữ".
    Four columns: term | meaning | confused with | where to read.
    Three columns: term | meaning | what to remember (may contain the link)."""
    rows, width = [], 0
    lines = (topic.src / "glossary.md").read_text(encoding="utf-8").splitlines()
    if topic.glossary_until:
        stop = next((i for i, line in enumerate(lines) if line.startswith(topic.glossary_until)), None)
        if stop is None:   # a renamed heading must not let the rows below leak into the popovers
            raise SystemExit(f"glossary_until line not found in glossary.md: {topic.glossary_until!r}")
        lines = lines[:stop]
    for line in lines:
        if line.startswith("| Thuật ngữ"):
            width = len(line.strip().strip("|").split("|"))
            continue
        if not line.startswith("|"):
            width = 0
            continue
        if not width or set(line.strip()) <= set("|- :"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 3:
            continue
        term = plain(cells[0])
        aliases = [a.strip() for a in re.split(r"\s/\s", re.sub(r"\(.*?\)", "", term)) if len(a.strip()) >= 3]
        row = {"term": term, "aliases": aliases, "meaning": plain(cells[1])}
        if width >= 4:
            row.update(confuse=plain(cells[2]), link=cell_link(cells[3], topic, "glossary.md", known))
        else:
            note = re.sub(r"\s*\(\[[^\]]+\]\([^)]+\)\)\s*$", "", cells[2])
            row.update(note=plain(note), link=cell_link(cells[2], topic, "glossary.md", known))
        if topic.glossary_bundled_only and not row["link"]:
            continue
        rows.append(row)
    return rows


def main(topic_name, out=None):
    topic = Topic(topic_name)
    out = Path(out) if out else topic.out
    files = topic.files()
    known = {topic.rel(f): topic.key_of(f.name) for f in files}
    if len(set(known.values())) != len(known):
        raise SystemExit("two documents map to the same key: " + ", ".join(sorted(known)))
    out.mkdir(exist_ok=True)
    docs = []
    for f in files:
        raw = f.read_text(encoding="utf-8")
        md = markdown.Markdown(extensions=EXT, extension_configs=EXT_CFG)
        body = md.convert(strip_front_matter(raw))
        body = re.sub(r"<!-- AUTO-GENERATED-DOC-INDEX:START -->.*?<!-- AUTO-GENERATED-DOC-INDEX:END -->", "", body, flags=re.S)
        key = known[topic.rel(f)]
        body = rewrite_links(body, key, topic.rel(f), topic, known)
        (out / f"{key}.html").write_text(body, encoding="utf-8", newline="\n")
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S)
        docs.append({"key": key, "file": f"{topic.src_rel}/{topic.rel(f)}",
                     "title": html.unescape(re.sub(r"<[^>]+>", "", h1.group(1))).strip() if h1 else front_title(raw),
                     "sections": sections(body)})
    index = {"source": f"{topic.src_rel}/**/*.md", "docs": docs, "glossary": glossary(topic, known)}
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    print(f"{topic_name}: {len(docs)} docs, {sum(len(d['sections']) for d in docs)} sections, "
          f"{len(index['glossary'])} glossary terms")


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
