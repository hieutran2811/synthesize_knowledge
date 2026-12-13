"""Regression tests for the repository's PowerShell documentation checks.

Fixtures live in a temporary directory; the real knowledge files are never edited.
Requires PowerShell (pwsh, or powershell on Windows); no extra Python packages.
"""

from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


VALIDATOR = Path(__file__).resolve().parents[1] / "Test-Docs.ps1"
SYNC = VALIDATOR.with_name("Sync-Docs.ps1")
SHELL = shutil.which("pwsh") or shutil.which("powershell")


@unittest.skipUnless(SHELL, "PowerShell is required")
class DocumentationValidatorTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory()
        self.addCleanup(self.workspace.cleanup)
        self.root = Path(self.workspace.name) / "docs"
        self.topic = self.root / "sample"
        self.topic.mkdir(parents=True)
        self.write("glossary.md", "# Glossary\n")
        self.write("roadmap.md", "# Roadmap\n\n[Glossary](glossary.md)\n\n"
                   "<!-- AUTO-GENERATED-DOC-INDEX:START -->\n"
                   "<!-- AUTO-GENERATED-DOC-INDEX:END -->\n")
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n")

    def write(self, name, body, **overrides):
        metadata = dict(title='"Fixture"', topic="sample", level="mixed",
                        review_status="needs_review", content_updated="2026-12-10",
                        last_verified="null", version_scope='"Not version dependent"',
                        source_count="0")
        metadata.update(overrides)
        text = "---\n" + "\n".join(f"{key}: {value}" for key, value in metadata.items())
        text += "\n---\n\n" + body
        path = self.topic / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def check(self, expected_code, message):
        result = subprocess.run(
            [SHELL, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
             "-File", str(VALIDATOR), "-DocsPath", str(self.root),
             "-Strict", "-MaxWarningOutput", "20"],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=45,
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, expected_code, output)
        self.assertIn(" ".join(message.split()), " ".join(output.split()))

    def test_valid_topic_passes(self):
        self.check(0, "Validation passed")

    def test_invalid_review_status_is_rejected(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n",
                   review_status="complete")
        self.check(1, "invalid review_status")

    def test_verified_requires_date(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n",
                   review_status="verified")
        self.check(1, "verified requires a last_verified date")

    def test_invalid_calendar_date_is_rejected(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n",
                   content_updated="2026-02-30")
        self.check(1, "invalid date")

    def test_stale_source_count_is_rejected(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n"
                   "[Source](https://example.com/reference)\n")
        self.check(1, "source_count is 0, expected 1")

    def test_glossary_filename_in_tree_is_not_a_link(self):
        self.write("lesson.md", "# Lesson\n\n```text\nglossary.md\n```\n")
        self.check(1, "missing link to the canonical topic glossary")

    def test_duplicate_nested_glossary_is_rejected(self):
        self.write("nested/glossary.md", "# Duplicate glossary\n")
        self.check(1, "expected one canonical glossary.md, found 2")

    def test_example_glossary_link_inside_code_is_not_navigation(self):
        self.write("lesson.md", "# Lesson\n\n```markdown\n[Glossary](glossary.md)\n```\n")
        self.check(1, "missing link to the canonical topic glossary")

    def test_wrong_topic_is_rejected(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n", topic="wrong")
        self.check(1, "topic must be 'sample'")

    def test_unspecified_scope_remains_a_visible_warning(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n",
                   version_scope='"unspecified"')
        self.check(0, "version_scope is unspecified")

    def test_sibling_directory_does_not_pass_docs_boundary(self):
        sibling = self.root.parent / "docs_other"
        sibling.mkdir()
        (sibling / "private.md").write_text("# Outside\n", encoding="utf-8")
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n"
                   "[Outside](../../docs_other/private.md)\n")
        self.check(1, "link escapes docs root")

    def test_sync_preserves_explicit_date_over_legacy_footer(self):
        self.write("lesson.md", "# Lesson\n\n[Glossary](glossary.md)\n\n"
                   "*C\u1eadp nh\u1eadt l\u1ea7n cu\u1ed1i: 2026-01-01*\n")
        # Explicit UTF-8 loading also works on Windows PowerShell 5.1, whose
        # default decoding of BOM-less .ps1 files differs from PowerShell 7.
        def quote(value):
            return "'" + str(value).replace("'", "''") + "'"

        command = ("& ([scriptblock]::Create([IO.File]::ReadAllText("
                   + quote(SYNC) + ", [Text.Encoding]::UTF8))) -DocsPath "
                   + quote(self.root))
        result = subprocess.run(
            [SHELL, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
             "-Command", command], capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=45,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("content_updated: 2026-12-10",
                      (self.topic / "lesson.md").read_text(encoding="utf-8"))
        self.check(0, "Validation passed")


if __name__ == "__main__":
    unittest.main()
