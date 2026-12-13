"""Runner guard tests. They do not execute or emulate a ClickHouse server."""

import argparse
import importlib.util
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

RUNNER = Path(__file__).resolve().parents[2] / "docs/clickhouse/labs/run_lab.py"
spec = importlib.util.spec_from_file_location("clickhouse_t01_runner", RUNNER)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class LabGuardTests(unittest.TestCase):
    def lab(self):
        return runner.Lab(SimpleNamespace(project="knowledge-clickhouse-t01", run=False,
                                          only=None, cluster=False))

    def test_non_lab_project_is_rejected(self):
        for value in ("production", "knowledge-clickhouse-t01;echo", "../t01"):
            with self.assertRaises(argparse.ArgumentTypeError):
                runner.project_name(value)

    def test_no_docker_is_pending_without_starting_services(self):
        lab = self.lab()
        with patch.object(runner.shutil, "which", return_value=None), \
                patch.object(runner.subprocess, "run") as process:
            self.assertEqual(lab.run(), 2)
            self.assertEqual(lab.result["status"], "runtime_pending")
            process.assert_not_called()

    def test_failed_daemon_preflight_is_not_a_sql_pass(self):
        lab = self.lab()
        failed = subprocess.CompletedProcess([], 1, "", "daemon missing")
        with patch.object(runner.shutil, "which", return_value="docker"), \
                patch.object(runner.subprocess, "run", return_value=failed) as process:
            self.assertEqual(lab.run(), 2)
            self.assertEqual(lab.result["status"], "runtime_pending")
            self.assertEqual(process.call_count, 1)
            self.assertIsNone(lab.result["server_version"])

    def test_successful_preflight_does_not_start_sql_without_run(self):
        lab = self.lab()
        ok = subprocess.CompletedProcess([], 0, '{"Version":"fixture"}', "")
        with patch.object(runner.shutil, "which", return_value="docker"), \
                patch.object(runner.subprocess, "run", return_value=ok) as process:
            self.assertEqual(lab.run(), 0)
            self.assertEqual(lab.result["status"], "preflight_only")
            self.assertEqual(process.call_count, 1)

    def test_negative_test_rejects_a_connection_error(self):
        lab = self.lab()
        wrong = subprocess.CompletedProcess([], 1, "", "CONNECTION_REFUSED")
        with patch.object(runner.subprocess, "run", return_value=wrong):
            with self.assertRaises(RuntimeError):
                lab.command("deny", ["fixture"], expect_token="ACCESS_DENIED")

    def test_negative_test_rejects_a_success_even_if_text_contains_token(self):
        lab = self.lab()
        wrong = subprocess.CompletedProcess([], 0, "ACCESS_DENIED", "")
        with patch.object(runner.subprocess, "run", return_value=wrong):
            with self.assertRaises(RuntimeError):
                lab.command("deny", ["fixture"], expect_token="ACCESS_DENIED")

    def test_negative_test_requires_the_expected_error(self):
        lab = self.lab()
        denied = subprocess.CompletedProcess([], 241, "", "Code: 497 ACCESS_DENIED")
        with patch.object(runner.subprocess, "run", return_value=denied):
            lab.command("deny", ["fixture"], expect_token="ACCESS_DENIED")

    def test_timeout_is_unknown_outcome_not_a_successful_deny(self):
        lab = self.lab()
        timeout = subprocess.TimeoutExpired(["fixture"], 1, output=b"partial", stderr=b"waiting")
        with patch.object(runner.subprocess, "run", side_effect=timeout):
            with self.assertRaises(RuntimeError):
                lab.command("deny", ["fixture"], expect_token="ACCESS_DENIED")
        self.assertEqual(lab.result["events"][0]["outcome"], "timeout_unknown")
        self.assertEqual(lab.result["events"][0]["stdout"], "partial")

    def test_reports_redact_admin_secret(self):
        with patch.dict(runner.os.environ, {"CH_LAB_PASSWORD": "private-fixture-value"}):
            lab = self.lab()
        message = subprocess.CompletedProcess([], 0, "private-fixture-value", "private-fixture-value")
        with patch.object(runner.subprocess, "run", return_value=message):
            lab.command("capture", ["fixture"])
        event = lab.result["events"][0]
        self.assertEqual(event["stdout"], "[REDACTED]")
        self.assertEqual(event["stderr"], "[REDACTED]")

    def test_stop_with_unknown_outcome_still_attempts_start_fetches(self):
        lab = self.lab()
        labels = []

        def query(label, *_args, **_kwargs):
            labels.append(label)
            if label == "stop lab replica fetches":
                raise RuntimeError("response lost after possible STOP")

        with patch.object(lab, "query", side_effect=query):
            with self.assertRaises(RuntimeError):
                lab.cluster_checks()
        self.assertIn("restore lab replica fetches", labels)

    def test_existing_evidence_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "evidence"
            path.mkdir()
            result = path / "result.json"
            result.write_text("original", encoding="utf-8")
            with patch.object(runner.sys, "argv", [str(RUNNER), "--output", str(path)]):
                with self.assertRaises(FileExistsError):
                    runner.main()
            self.assertEqual(result.read_text(encoding="utf-8"), "original")

    def test_effective_topology_accepts_the_two_distinct_local_identities(self):
        lab = self.lab()

        def query(_label, _sql, *, node):
            import json
            return "\n".join(json.dumps(dict(cluster="t01", host_name=host, is_local=int(node == host)))
                             for host in ("ch1", "ch2"))

        with patch.object(lab, "query", side_effect=query):
            lab.topology_checks()

    def test_effective_topology_rejects_inherited_localhost_cluster(self):
        lab = self.lab()
        rows = ('{"cluster":"t01","host_name":"ch1","is_local":1}\n'
                '{"cluster":"t01","host_name":"ch2","is_local":0}\n'
                '{"cluster":"default","host_name":"localhost","is_local":1}')
        with patch.object(lab, "query", return_value=rows):
            with self.assertRaisesRegex(RuntimeError, "effective topology"):
                lab.topology_checks()

    def test_effective_topology_rejects_wrong_local_replica_identity(self):
        lab = self.lab()
        rows = ('{"cluster":"t01","host_name":"ch1","is_local":0}\n'
                '{"cluster":"t01","host_name":"ch2","is_local":1}')
        with patch.object(lab, "query", return_value=rows):
            with self.assertRaisesRegex(RuntimeError, "effective topology"):
                lab.topology_checks()


if __name__ == "__main__":
    unittest.main()
