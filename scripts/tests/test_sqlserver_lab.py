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

    def test_sql_errors_are_recorded(self):
        def fake(args, **kw):
            return mock.Mock(stdout="ok\nMsg 1222, Level 16, State 51\nLock request time out", stderr="", returncode=0)
        with mock.patch.object(lab, "sh", side_effect=fake):
            l = lab.Lab("c")
            l.sql("SELECT 1")
        self.assertEqual(l.errors, ["Msg 1222, Level 16, State 51"])

    def test_refuses_when_disk_is_low(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "sh") as sh, \
                mock.patch.object(lab.shutil, "disk_usage", return_value=mock.Mock(free=2 * 2**30)), \
                redirect_stderr(io.StringIO()):
            sh.return_value = mock.Mock(stdout="", stderr="", returncode=0)
            with self.assertRaises(SystemExit):
                lab.main(["--run", "--output", str(Path(d) / "new"), "--min-free-gb", "10"])
            self.assertFalse(any(c.args[0][:2] == ["docker", "run"] for c in sh.call_args_list))

    def test_container_removed_by_default(self):
        calls = []
        def fake(args, **kw):
            calls.append(args)
            if args[:2] == ["docker", "exec"]:
                return mock.Mock(stdout="1", stderr="", returncode=0)
            return mock.Mock(stdout="", stderr="", returncode=0)
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "sh", side_effect=fake), \
                mock.patch.object(lab.shutil, "disk_usage", return_value=mock.Mock(free=100 * 2**30)), \
                mock.patch.dict(lab.EXPERIMENTS, {"L0": lambda l: {"output": "x"}}), redirect_stdout(io.StringIO()):
            lab.main(["--run", "--output", str(Path(d) / "new"), "--only", "L0"])
        self.assertTrue(any(c[:3] == ["docker", "rm", "-f"] for c in calls))

    def test_every_experiment_states_a_claim_source(self):
        self.assertTrue(set(lab.EXPERIMENTS) >= {"L0", "L1", "L3b", "L4b", "L5", "L6", "L7", "L8", "L9", "L10", "L17"})

    PLAN = ('<ShowPlanXML><RelOp NodeId="0" PhysicalOp="Stream Aggregate" EstimateRows="1">'
            '<RunTimeInformation><RunTimeCountersPerThread Thread="0" ActualRows="1" /></RunTimeInformation>'
            '<RelOp NodeId="1" PhysicalOp="Index Seek" EstimateRows="15000">'
            '<RunTimeInformation><RunTimeCountersPerThread Thread="0" ActualRows="50000" ActualPartitionCount="1" /></RunTimeInformation>'
            '<IndexScan Ordered="1" ScanDirection="FORWARD"><DefinedValues><DefinedValue><ColumnReference Database="[LabL9]" Column="OrderID" /></DefinedValue></DefinedValues>'
            '<Object Database="[LabL9]" Schema="[dbo]" Table="[Orders]" Index="[IX_Pending]" />'
            '<PartitionsAccessed PartitionCount="1"><PartitionRange Start="7" End="7" /></PartitionsAccessed>'
            '</IndexScan></RelOp></RelOp></ShowPlanXML>')

    def test_plan_parsers(self):
        self.assertEqual(lab.plan_estimates(self.PLAN), ["1", "15000"])
        self.assertEqual(lab.plan_actuals(self.PLAN), ["1", "50000"])
        self.assertEqual(lab.plan_ops(self.PLAN), ["Index Seek", "Stream Aggregate"])
        self.assertTrue(lab.uses_index(self.PLAN, "IX_Pending"))
        self.assertFalse(lab.uses_index(self.PLAN, "IX_Other"))
        self.assertEqual(lab.partition_info(self.PLAN), (["1"], [("7", "7")]))

    def test_uses_index_ignores_other_objects(self):
        plan = '<RelOp PhysicalOp="Clustered Index Scan"><IndexScan Ordered="0"><Object Index="[PK_Orders]" /></IndexScan></RelOp>'
        self.assertFalse(lab.uses_index(plan, "IX_Pending"))

    def test_uses_index_ignores_unmatched_indexes(self):
        # Real shape seen in r11: a parameterized plan scans the clustered index and lists the filtered
        # index under UnmatchedIndexes; that must not count as "used".
        plan = ('<QueryPlan><UnmatchedIndexes><Parameterization><Object Database="[LabL9]" Schema="[dbo]" '
                'Table="[Orders]" Index="[IX_Pending]" /></Parameterization></UnmatchedIndexes>'
                '<RelOp PhysicalOp="Clustered Index Scan"><IndexScan Ordered="0"><Object Index="[PK_Orders]" />'
                '</IndexScan></RelOp></QueryPlan>')
        self.assertFalse(lab.uses_index(plan, "IX_Pending"))

    def test_vlf_sizes(self):
        out = ("phase|vlfs|log_mb\n-----|----|------\nafter|20|263.96\nvlf_size_mb|n\n-----------|-\n"
               "1.9299999999999999|3\n2.1699999999999999|1\n16.0|16\nname|log_reuse_wait_desc\n----|---\nLabL3|LOG_BACKUP")
        self.assertEqual(lab.vlf_sizes(out), {1.9: 3, 2.2: 1, 16.0: 16})

    def test_split_errors(self):
        lines = ["Msg 33504, Level 16", "Msg 230, Level 14", "Msg 3013, Level 16"]
        self.assertEqual(lab.split_errors(lines, [33504, 230]), (lines[:2], lines[2:]))
        self.assertEqual(lab.split_errors(lines, None), ([], lines))

    def test_free_space_checks_every_path(self):
        frees = {"home": 100 * 2**30, "D:/docker": 3 * 2**30}
        with mock.patch.object(lab.shutil, "disk_usage", side_effect=lambda p: mock.Mock(free=frees[str(p)])):
            problems = lab.free_space_problems(["home", "D:/docker"], 10)
        self.assertEqual(len(problems), 1)
        self.assertIn("D:/docker", problems[0])

    def test_container_removed_when_interrupted_while_waiting(self):
        calls = []
        def fake(args, **kw):
            calls.append(args)
            if args[:2] == ["docker", "exec"]:
                raise KeyboardInterrupt
            return mock.Mock(stdout="", stderr="", returncode=0)
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "sh", side_effect=fake), \
                mock.patch.object(lab.shutil, "disk_usage", return_value=mock.Mock(free=100 * 2**30)), redirect_stdout(io.StringIO()):
            with self.assertRaises(KeyboardInterrupt):
                lab.main(["--run", "--output", str(Path(d) / "new"), "--only", "L0"])
        self.assertTrue(any(c[:3] == ["docker", "rm", "-f"] for c in calls))

    def test_unexpected_errors_recorded_per_experiment(self):
        def fake(args, **kw):
            if args[:2] == ["docker", "exec"]:
                return mock.Mock(stdout="1\nMsg 230, Level 14\nMsg 3013, Level 16", stderr="", returncode=0)
            return mock.Mock(stdout="", stderr="", returncode=0)
        def exp(l):
            l.sql("x")
            return {"claim": "c", "expected_errors": [230], "checks": {"ok": True}}
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "sh", side_effect=fake), \
                mock.patch.object(lab.shutil, "disk_usage", return_value=mock.Mock(free=100 * 2**30)), \
                mock.patch.dict(lab.EXPERIMENTS, {"L0": exp}), redirect_stdout(io.StringIO()):
            lab.main(["--run", "--output", str(Path(d) / "new"), "--only", "L0"])
            res = json.loads((Path(d) / "new" / "result.json").read_text(encoding="utf-8"))["experiments"]["L0"]
        self.assertEqual(res["sql_errors_unexpected"], ["Msg 3013, Level 16"])


if __name__ == "__main__":
    unittest.main()
