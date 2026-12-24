"""Benchmark runner guard tests. They do not start Docker or a ClickHouse server."""

import importlib.util
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

RUNNER = Path(__file__).resolve().parents[2] / "docs/clickhouse/labs/run_bench.py"
spec = importlib.util.spec_from_file_location("clickhouse_bench_runner", RUNNER)
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


def args(output, **kw):
    base = dict(run=True, output=str(output), image=bench.IMAGE, container="knowledge-ch-bench-test",
                cpus=8, memory="8g", only="E0")
    base.update(kw)
    return SimpleNamespace(**base)


class BenchGuardTests(unittest.TestCase):
    def test_dry_run_does_not_touch_docker(self):
        with patch.object(bench.subprocess, "run") as process, \
                patch.object(sys, "argv", ["run_bench.py", "--output", "unused"]):
            self.assertEqual(bench.main(), 0)
            process.assert_not_called()

    def test_existing_output_is_refused_before_any_docker_call(self):
        with tempfile.TemporaryDirectory() as tmp:
            b = bench.Bench(args(tmp))
            with patch.object(bench.subprocess, "run") as process:
                with self.assertRaises(bench.BenchError):
                    b.start()
                process.assert_not_called()

    def test_existing_container_is_not_reused(self):
        with tempfile.TemporaryDirectory() as tmp:
            b = bench.Bench(args(Path(tmp) / "new-output"))
            listing = bench.subprocess.CompletedProcess([], 0, "knowledge-ch-bench-test\nother\n", "")
            with patch.object(bench.subprocess, "run", return_value=listing) as process:
                with self.assertRaises(bench.BenchError):
                    b.start()
                # only the `docker ps -a` listing ran; no `docker run`
                self.assertEqual(process.call_count, 1)
                self.assertIn("ps", process.call_args[0][0])

    def test_exception_line_skips_echoed_query(self):
        stderr = ("Received exception from server (version 25.8.1):\n"
                  "Code: 117. DB::Exception: Unknown field found\n"
                  "(query: INSERT INTO t ...)")
        self.assertIn("Code: 117", bench.exc_line(stderr))

    def test_password_is_not_stored_in_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            b = bench.Bench(args(Path(tmp) / "out"))
            self.assertNotIn("password", str(b.result).lower())

    def test_saved_result_scrubs_the_secret(self):
        with tempfile.TemporaryDirectory() as tmp:
            b = bench.Bench(args(Path(tmp) / "out"))
            b._secret = "s3cr3t-token-value"
            b.result["errors"].append("auth failed for s3cr3t-token-value")
            b.save()
            saved = (Path(tmp) / "out" / "result.json").read_text(encoding="utf-8")
            self.assertNotIn("s3cr3t-token-value", saved)
            self.assertIn("***", saved)

    def test_measured_queries_disable_query_condition_cache(self):
        self.assertEqual(bench.Bench.with_setting("SELECT 1", "use_query_condition_cache = 0"),
                         "SELECT 1 SETTINGS use_query_condition_cache = 0")
        self.assertEqual(bench.Bench.with_setting("SELECT 1 SETTINGS max_threads = 2", "use_query_condition_cache = 0"),
                         "SELECT 1 SETTINGS max_threads = 2, use_query_condition_cache = 0")


if __name__ == "__main__":
    unittest.main()
