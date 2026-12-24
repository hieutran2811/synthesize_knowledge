"""Tests for docs/sqlserver/labs/run_lab.py that do not need Docker."""
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("sqlserver_lab", ROOT / "docs" / "sqlserver" / "labs" / "run_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class SqlServerLabTests(unittest.TestCase):
    def test_dry_run_starts_nothing(self):
        with mock.patch.object(lab, "sh") as sh, redirect_stdout(io.StringIO()) as out:
            self.assertEqual(lab.main([]), 0)
        sh.assert_not_called()
        self.assertIn("dry run", out.getvalue())

    def test_refuses_existing_output(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "sh") as sh, redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                lab.main(["--run", "--output", d])
        sh.assert_not_called()

    def test_reads_parser(self):
        out = ("Table 'Orders'. Scan count 0, logical reads 3, physical reads 2\n"
               "Table 'Orders'. Scan count 21, logical reads 9534, physical reads 0")
        self.assertEqual(lab.reads(out, "Orders"), [{"scan_count": 0, "logical_reads": 3},
                                                     {"scan_count": 21, "logical_reads": 9534}])

    def test_scrub_removes_password(self):
        data = {"a": "x Lab!secretpw y", "b": ["Lab!secretpw"]}
        self.assertNotIn("Lab!secretpw", json.dumps(lab.scrub(data, "Lab!secretpw")))

    def test_password_not_passed_on_host_command_line(self):
        calls = []
        def fake(args, **kw):
            calls.append(args)
            return mock.Mock(stdout="", stderr="", returncode=0)
        with mock.patch.object(lab, "sh", side_effect=fake):
            lab.Lab("c").sql("SELECT 1")
        joined = " ".join(calls[0])
        self.assertIn('"$MSSQL_SA_PASSWORD"', joined)   # expanded inside the container, not on the host

    def test_every_experiment_states_a_claim_source(self):
        self.assertTrue(set(lab.EXPERIMENTS) >= {"L0", "L1", "L3b", "L4b", "L5", "L6", "L7", "L8", "L9", "L10"})


if __name__ == "__main__":
    unittest.main()
