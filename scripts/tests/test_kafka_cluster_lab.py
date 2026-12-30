"""Tests for docs/kafka/labs/run_cluster_lab.py that do not need Docker."""
import importlib.util
import io
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("kafka_cluster_lab", ROOT / "docs" / "kafka" / "labs" / "run_cluster_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class KafkaClusterLabTests(unittest.TestCase):
    def test_dry_run_starts_nothing(self):
        with mock.patch.object(lab, "docker") as docker, redirect_stdout(io.StringIO()) as out:
            self.assertEqual(lab.main([]), 0)
        docker.assert_not_called()
        self.assertIn("dry run", out.getvalue())
        self.assertIn("K23", out.getvalue())

    def test_refuses_existing_output_and_unknown_experiment(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "docker") as docker, redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                lab.main(["--run", "--output", d])
            with self.assertRaises(SystemExit):
                lab.main(["--only", "K12"])          # K1-K12 belong to run_lab.py
        docker.assert_not_called()

    def test_every_experiment_has_a_runner(self):
        self.assertEqual(sorted(lab.RUNNERS), sorted(lab.EXPERIMENTS))

    def test_parse_describe_keeps_empty_elr(self):
        text = ("Topic: k16\tTopicId: x\tPartitionCount: 1\tReplicationFactor: 3\tConfigs: min.insync.replicas=2\n"
                "\tTopic: k16\tPartition: 0\tLeader: 1\tReplicas: 1,2,3\tIsr: 1\tElr: 2\tLastKnownElr: \n")
        rows = lab.parse_describe(text)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["Leader"], "1")
        self.assertEqual(rows[0]["Isr"], "1")
        self.assertEqual(rows[0]["Elr"], "2")
        self.assertEqual(rows[0]["LastKnownElr"], "")

    def test_parse_ls_timeline_watch(self):
        ls = ("total 8\n-rw-r--r-- 1 appuser appuser 1042154 Dec 30 01:35 00000000000000000000.log\n"
              "-rw-r--r-- 1 appuser appuser 504 Dec 30 01:35 00000000000000000000.index\ndrwxr-xr-x 2 a a 40 Dec 30 x sub\n")
        self.assertEqual(lab.parse_ls(ls), {"00000000000000000000.log": 1042154, "00000000000000000000.index": 504})
        self.assertEqual(lab.parse_timeline("ready\nt0=50/0/12\nt1=0/0/0\nok=50"), [[0, 50, 0, 12], [1, 0, 0, 0]])
        self.assertEqual(lab.parse_watch("ready\nw0=leader:1 isr:1,2,3 elr: lastKnownElr:\nw9100=leader:1 isr:1,2 elr: lastKnownElr:"),
                         [[0, "leader:1 isr:1,2,3 elr: lastKnownElr:"], [9100, "leader:1 isr:1,2 elr: lastKnownElr:"]])

    def test_first_change_and_stall_window(self):
        watch = [[0, "leader:1 isr:1,2,3"], [9100, "leader:1 isr:1,2"], [20000, "leader:1 isr:1,2,3"]]
        self.assertEqual(lab.first_change(watch, 5000, lambda s: s.endswith("isr:1,2")), 4100)
        self.assertIsNone(lab.first_change(watch, 25000, lambda s: True))
        self.assertEqual(lab.stall_window([[8, 50, 0, 5], [10, 50, 0, 8000], [11, 40, 2, 30], [12, 50, 0, 4]], 9), [10, 11])

    def test_burst_to_burst_rate(self):
        per = [11_000_000, 64_000, 0, 10_000_000, 64_000, 64_000, 10_000_000, 64_000, 9_000_000]
        # from the burst at second 3 up to the one at second 8: 20,192,000 bytes over 5 s
        self.assertEqual(lab.burst_to_burst_mb_s(per), 4.04)
        self.assertIsNone(lab.burst_to_burst_mb_s([1_000_000] * 10))

    def test_missing_values_count_as_false(self):
        c = lab.checks({"K13": {}, "K16": {"all_up_acks_all": {"ok": 100}}})
        self.assertTrue(c)
        self.assertFalse(any(c.values()))

    def test_checks_on_expected_shape(self):
        k13 = {"segments": 5, "segment_names": [f"{i * 1024:020d}.log" for i in range(5)], "active_index_bytes": 10485760,
               "first_index_bytes": 504, "first_index_entries": 63, "first_log_records": 1024}
        c = lab.checks({"K13": k13})
        self.assertTrue(all(v for k, v in c.items() if k.startswith("K13")))

    def test_broker_env_racks_and_selector(self):
        self.assertEqual(lab.broker_env(3)["KAFKA_BROKER_RACK"], "az2")
        self.assertIn("RackAwareReplicaSelector", lab.broker_env(1)["KAFKA_REPLICA_SELECTOR_CLASS"])
        self.assertEqual(lab.CONTROLLER_ENV["KAFKA_PROCESS_ROLES"], "controller")


if __name__ == "__main__":
    unittest.main()
