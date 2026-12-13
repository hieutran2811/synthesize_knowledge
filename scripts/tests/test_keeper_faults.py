"""Fault harness recovery guards only; no Docker or ClickHouse emulation."""

import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

SCRIPT = Path(__file__).resolve().parents[2] / "docs/clickhouse/labs/run_keeper_faults.py"
spec = importlib.util.spec_from_file_location("keeper_fault_harness", SCRIPT)
faults = importlib.util.module_from_spec(spec)
with patch.object(sys, "path", [str(SCRIPT.parent)] + sys.path):
    spec.loader.exec_module(faults)


class KeeperFaultGuards(unittest.TestCase):
    def test_both_actual_and_escaped_tab_metrics_are_understood(self):
        for separator in ("\t", "\\t"):
            lab = Mock()
            lab.base = ["fixture"]
            lab.result = {"events": []}
            lab.command.side_effect = [f"zk_server_state{separator}leader",
                                       f"zk_server_state{separator}follower"]
            faults.wait_voters(lab, ["keeper2", "keeper3"])
            self.assertEqual(lab.result["events"][-1]["roles"], ["leader", "follower"])

    def test_fault_failure_always_attempts_to_restore_all_voters(self):
        lab = Mock()
        lab.base = ["fixture"]
        lab.result = {"events": []}
        labels = []

        def query(label, *_args, **_kwargs):
            if label == "server build":
                return "25.8.1.5101"
            if label == "C03 write without Keeper majority":
                raise RuntimeError("Unexpected outcome while voters are stopped")
            return "0"

        def command(label, *_args, **_kwargs):
            labels.append(label)

        lab.query.side_effect = query
        lab.command.side_effect = command
        with patch.object(faults, "wait_voters"), patch.object(faults, "wait_replicas") as replicas:
            with self.assertRaisesRegex(RuntimeError, "Unexpected outcome"):
                faults.execute_faults(lab)
        self.assertIn("finally restore all voters", labels)
        self.assertTrue(lab.result["recovery_complete"])
        self.assertGreaterEqual(replicas.call_count, 4)
        self.assertEqual(lab.result.get("status"), None)

    def test_fixture_name_cannot_escape_lab_namespace(self):
        import argparse
        for value in ("production", "keeper_faults;DROP DATABASE x", "../keeper_faults"):
            with self.assertRaises(argparse.ArgumentTypeError):
                faults.fixture_name(value)

    def test_unknown_write_is_reconciled_after_recovery_without_retry(self):
        lab = Mock()
        lab.base = ["fixture"]
        lab.result = {"events": []}
        labels = []

        def query(label, *_args, **_kwargs):
            labels.append(label)
            if label == "server build":
                return "25.8.1.5101"
            if label == "C03 write without Keeper majority":
                lab.result["events"].append({"label": label, "outcome": "timeout_unknown"})
                raise RuntimeError("timed out")
            return "0"

        lab.query.side_effect = query
        with patch.object(faults, "wait_voters"), patch.object(faults, "wait_replicas"):
            faults.execute_faults(lab)
        self.assertEqual(labels.count("C03 write without Keeper majority"), 1)
        self.assertEqual(lab.result["majority_loss_observation"], "timeout_unknown")
        self.assertTrue(lab.result["recovery_complete"])
        self.assertFalse(lab.result["failed_write_reconciliation"]["retried"])
        self.assertIn("reconcile failed write on second replica", labels)


if __name__ == "__main__":
    unittest.main()
