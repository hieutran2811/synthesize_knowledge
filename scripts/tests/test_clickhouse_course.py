"""Guard tests for the interactive ClickHouse course (interactive/clickhouse).

They do not run a browser. They check that the bundled documents are an up-to-date build of
docs/clickhouse/*.md, and that every reference the course makes points at a real document.
"""

import importlib.util
import json
from pathlib import Path
import re
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
COURSE = ROOT / "interactive" / "clickhouse"
spec = importlib.util.spec_from_file_location("clickhouse_course_build", COURSE / "build_docs.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)

# Mirrors NAMES in interactive/clickhouse/app.js: names the course may cite in "Đọc thêm".
NAMES = {"Cluster internals", "Source walkthrough", "Storage internals", "Query execution", "Reasoning cases",
         "Write path", "Fundamentals", "Engines", "Functions", "Performance", "Lifecycle", "SQL/types",
         "Ingestion", "Operations", "Security", "Production", "Số đo", "Lab", "Glossary"}


class CourseDocsTests(unittest.TestCase):
    def test_bundled_docs_match_a_fresh_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            build.main(tmp)
            fresh = {p.name: p.read_bytes() for p in Path(tmp).iterdir()}
        bundled = {p.name: p.read_bytes() for p in (COURSE / "docs").iterdir()}
        self.assertEqual(sorted(fresh), sorted(bundled), "document set differs: run build_docs.py")
        stale = [n for n in fresh if fresh[n] != bundled[n]]
        self.assertEqual(stale, [], "bundled docs are stale, run: python interactive/clickhouse/build_docs.py")

    def test_every_markdown_doc_is_bundled(self):
        index = json.loads((COURSE / "docs" / "index.json").read_text(encoding="utf-8"))
        keys = {d["key"] for d in index["docs"]}
        expected = {build.key_of(p.name) for p in (ROOT / "docs" / "clickhouse").glob("*.md")}
        self.assertEqual(keys, expected)

    def test_glossary_links_point_at_existing_anchors(self):
        index = json.loads((COURSE / "docs" / "index.json").read_text(encoding="utf-8"))
        self.assertGreater(len(index["glossary"]), 50)
        for g in index["glossary"]:
            self.assertTrue(g["link"], g["term"])
            m = re.match(r"^#doc-([a-z0-9-]+?)(?:--(.+))?$", g["link"])
            self.assertIsNotNone(m, g["link"])
            html = (COURSE / "docs" / f"{m.group(1)}.html").read_text(encoding="utf-8")
            if m.group(2):
                self.assertIn(f'id="{m.group(2)}"', html, g["link"])

    def test_chapter_references_name_known_documents(self):
        chapters = sorted((COURSE / "chapters").glob("*.js"))
        self.assertEqual(len(chapters), 7)
        for f in chapters:
            text = f.read_text(encoding="utf-8")
            srcs = re.findall(r"^\s+src: '([^']*)'", text, re.M) + re.findall(r'"src": "([^"]*)"', text)
            srcs += re.findall(r'nextSrc: "([^"]*)"', text)
            self.assertTrue(srcs, f.name)
            for src in srcs:
                for piece in (x.strip() for x in src.split("·")):
                    if re.fullmatch(r"Chương [1-7]", piece):
                        continue
                    self.assertTrue(any(piece.startswith(n) for n in NAMES), f"{f.name}: unknown reference '{piece}'")


if __name__ == "__main__":
    unittest.main()
