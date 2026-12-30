"""Guard tests for the interactive courses (interactive/<topic>, engine in interactive/engine).

They do not run a browser. For each course they check that the bundled documents are an
up-to-date build of the topic's Markdown, that every document is bundled, that glossary links
point at real anchors, and that every reference a chapter makes names a known document.
"""

import importlib.util
import json
from pathlib import Path
import re
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
INTERACTIVE = ROOT / "interactive"
spec = importlib.util.spec_from_file_location("course_build", INTERACTIVE / "engine" / "build_docs.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def course_names(topic):
    """Document names a chapter may cite, read from the names list in the topic's course.js."""
    text = (INTERACTIVE / topic / "course.js").read_text(encoding="utf-8")
    block = re.search(r"names:\s*\[(.*?)\n  \],", text, re.S).group(1)
    return {name for name, _ in re.findall(r"\['([^']+)', '([a-z0-9-]+)'\]", block)}


def course_name_map(topic):
    text = (INTERACTIVE / topic / "course.js").read_text(encoding="utf-8")
    block = re.search(r"names:\s*\[(.*?)\n  \],", text, re.S).group(1)
    return re.findall(r"\['([^']+)', '([a-z0-9-]+)'\]", block)


STR = r"'((?:[^'\\]|\\.)*)'"


def chapter_references(text):
    """Every reference string a chapter shows: step "Đọc thêm" (src), "Cần biết trước" (need src),
    the closing nextSrc, and the third element of each self-check entry [question, answer, "Xem lại"]."""
    refs = re.findall(r"^\s+src: '([^']*)'", text, re.M) + re.findall(r'"src": "([^"]*)"', text)
    refs += re.findall(r"\{src: '([^']*)'", text)
    refs += re.findall(r'src: "([^"]*)"', text) + re.findall(r'nextSrc: "([^"]*)"', text)
    refs += [m for m in re.findall(r"\[" + STR + ", " + STR + ", " + STR + r"\]", text) for m in [m[2]]
             if "§" in m or re.match(r"(Bước|Chương) \d", m)]
    return refs


class CourseChecks:
    topic = None
    chapters = None
    min_glossary = 50

    def test_chapter_count(self):
        self.assertEqual(len(list((self.course / "chapters").glob("*.js"))), self.chapters)

    def test_every_section_reference_resolves(self):
        """The engine falls back to the top of a document when a § number is unknown; forbid that."""
        names = sorted(course_name_map(self.topic), key=lambda x: -len(x[0]))
        docs = {d["key"]: d for d in self.index["docs"]}
        tokens = re.search(r"tokens: '([^']*)'", (INTERACTIVE / self.topic / "course.js").read_text(encoding="utf-8"))
        own = tokens.group(1).replace("\\\\", "\\") if tokens else "(?!)"
        tok_re = re.compile(r"§\s?(\d+(?:\.\d+)*)|\b(" + own + r")\b|\b([A-D])\b")
        checked = 0
        for f in sorted((self.course / "chapters").glob("*.js")):
            text = f.read_text(encoding="utf-8")
            for ref in chapter_references(text):
                for piece in (x.strip() for x in ref.split("·")):
                    if re.fullmatch(r"(Chương|Bước) [\d,\s–]+", piece):
                        n = [int(x) for x in re.findall(r"\d+", piece)]
                        # "Bước N" is checked against the real step count by interactive/engine/tests/smoke.js
                        if piece.startswith("Chương"):
                            self.assertTrue(all(1 <= k <= self.chapters for k in n), f"{f.name}: {piece}")
                        continue
                    hit = next(((n, k) for n, k in names if piece.startswith(n)), None)
                    self.assertIsNotNone(hit, f"{f.name}: unknown reference '{piece}'")
                    name, key = hit
                    rest = re.sub(r"\(.*?\)", "", piece[len(name):])
                    for m in tok_re.finditer(rest):
                        sec, own_tok, case = m.groups()
                        secs = docs[key]["sections"]
                        if sec:
                            ok = any(s["num"] == sec or (s["num"] or "").startswith(sec + ".") for s in secs)
                        elif case:
                            ok = any(("Tình huống " + case) in s["text"] for s in secs)
                        else:
                            ok = True   # topic-specific ids (lab observations, measurements) resolve via course.js
                        self.assertTrue(ok, f"{f.name}: '{piece}' has no section {m.group(0)}")
                        checked += 1
        self.assertGreater(checked, 20)

    def setUp(self):
        self.course = INTERACTIVE / self.topic
        self.index = json.loads((self.course / "docs" / "index.json").read_text(encoding="utf-8"))

    def test_bundled_docs_match_a_fresh_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            build.main(self.topic, tmp)
            fresh = {p.name: p.read_bytes() for p in Path(tmp).iterdir()}
        # a Windows checkout with core.autocrlf=true writes the bundled .html files with CRLF; git stores LF
        bundled = {p.name: p.read_bytes().replace(b"\r\n", b"\n") for p in (self.course / "docs").iterdir()}
        self.assertEqual(sorted(fresh), sorted(bundled), "document set differs: run build_docs.py")
        stale = [n for n in fresh if fresh[n] != bundled[n]]
        self.assertEqual(stale, [], f"bundled docs are stale, run: python interactive/engine/build_docs.py {self.topic}")

    def test_every_markdown_doc_is_bundled(self):
        topic = build.Topic(self.topic)
        self.assertEqual({d["key"] for d in self.index["docs"]}, {topic.key_of(f.name) for f in topic.files()})

    def test_in_page_links_name_bundled_documents(self):
        """A link to a document left out of the bundle (course.json include) must not become an in-page route."""
        keys = {d["key"] for d in self.index["docs"]}
        for page in (self.course / "docs").glob("*.html"):
            for key in re.findall(r'href="#doc-([a-z0-9-]+?)(?:--[^"]*)?"', page.read_text(encoding="utf-8")):
                self.assertIn(key, keys, f"{page.name} links to unbundled document '{key}'")

    def test_glossary_links_point_at_existing_anchors(self):
        self.assertGreater(len(self.index["glossary"]), self.min_glossary)
        for g in self.index["glossary"]:
            self.assertTrue(g["link"], f"glossary term without a link to its section: {g['term']}")
            m = re.match(r"^#doc-([a-z0-9-]+?)(?:--(.+))?$", g["link"])
            self.assertIsNotNone(m, g["link"])
            html = (self.course / "docs" / f"{m.group(1)}.html").read_text(encoding="utf-8")
            if m.group(2):
                self.assertIn(f'id="{m.group(2)}"', html, g["link"])

    def test_index_loads_every_chapter_and_the_engine(self):
        page = (self.course / "index.html").read_text(encoding="utf-8")
        loaded = re.findall(r'<script src="(chapters/[^"]+)"></script>', page)
        on_disk = sorted(f"chapters/{p.name}" for p in (self.course / "chapters").glob("*.js"))
        self.assertEqual(sorted(loaded), on_disk)
        for src in ["engine/lib.js", "course.js", "engine/app.js"]:
            self.assertIn(f'<script src="{src}"></script>', page)
        self.assertIn('href="engine/course.css"', page)

    def test_chapter_references_name_known_documents(self):
        names = course_names(self.topic)
        chapters = sorted((self.course / "chapters").glob("*.js"))
        self.assertTrue(chapters)
        for f in chapters:
            text = f.read_text(encoding="utf-8")
            srcs = re.findall(r"^\s+src: '([^']*)'", text, re.M) + re.findall(r'"src": "([^"]*)"', text)
            srcs += re.findall(r'nextSrc: "([^"]*)"', text)
            self.assertTrue(srcs, f.name)
            for src in srcs:
                for piece in (x.strip() for x in src.split("·")):
                    if re.fullmatch(r"Chương \d+", piece):
                        continue
                    self.assertTrue(any(piece.startswith(n) for n in names), f"{f.name}: unknown reference '{piece}'")

    def test_course_names_map_to_bundled_documents(self):
        text = (INTERACTIVE / self.topic / "course.js").read_text(encoding="utf-8")
        block = re.search(r"names:\s*\[(.*?)\n  \],", text, re.S).group(1)
        keys = {d["key"] for d in self.index["docs"]}
        for name, key in re.findall(r"\['([^']+)', '([a-z0-9-]+)'\]", block):
            self.assertIn(key, keys, f"course.js names '{name}' -> unknown document '{key}'")
        order = re.findall(r"'([a-z0-9-]+)'", re.search(r"order:\s*\[(.*?)\]", text, re.S).group(1))
        self.assertEqual(sorted(order), sorted(keys), "course.js order must list every document once")


class ClickHouseCourseTests(CourseChecks, unittest.TestCase):
    topic = "clickhouse"
    chapters = 7


class SqlServerCourseTests(CourseChecks, unittest.TestCase):
    topic = "sqlserver"
    chapters = 8


class JavaCourseTests(CourseChecks, unittest.TestCase):
    """Bundles only the reviewed wave A documents (course.json include)."""
    topic = "java"
    chapters = 8


class SpringBootCourseTests(CourseChecks, unittest.TestCase):
    topic = "springboot"
    chapters = 8


class KafkaCourseTests(CourseChecks, unittest.TestCase):
    topic = "kafka"
    chapters = 8


if __name__ == "__main__":
    unittest.main()
