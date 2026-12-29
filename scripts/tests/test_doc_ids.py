"""Every document renders without duplicate HTML ids.

mkdocs does not warn when a `<span id="x">` repeats an id that a heading also produces (for example a
legacy anchor equal to the H1 slug). Duplicate ids break in-page links. This renders each Markdown file
with the same extensions as mkdocs.yml (shared with interactive/engine/build_docs.py) and checks the ids.
"""

import collections
import importlib.util
from pathlib import Path
import re
import unittest

import markdown

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("course_build_ids", ROOT / "interactive" / "engine" / "build_docs.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


class DocIdTests(unittest.TestCase):
    def test_no_duplicate_ids_in_any_document(self):
        problems = []
        for f in sorted((ROOT / "docs").rglob("*.md")):
            md = markdown.Markdown(extensions=build.EXT, extension_configs=build.EXT_CFG)
            html = md.convert(build.strip_front_matter(f.read_text(encoding="utf-8")))
            counts = collections.Counter(re.findall(r'\bid="([^"]+)"', html))
            dups = sorted(i for i, n in counts.items() if n > 1)
            if dups:
                problems.append(f"{f.relative_to(ROOT).as_posix()}: {dups[:5]}")
        self.assertEqual(problems, [], "duplicate ids:\n" + "\n".join(problems))


if __name__ == "__main__":
    unittest.main()
