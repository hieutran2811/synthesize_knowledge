"""Tests for docs/kafka/labs/run_lab.py that do not need Docker."""
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("kafka_lab", ROOT / "docs" / "kafka" / "labs" / "run_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)

# values as printed by the r5 run (abridged to what the checks read)
SAMPLE = {
    "K1": "linger0.batch_size_avg_bytes=15278\nlinger5.batch_size_avg_bytes=16056\nlinger50.batch_size_avg_bytes=16056\n"
          "linger50.request_total=141\nlinger0.single_send_get_p50_ms=1.5\nlinger50.single_send_get_p50_ms=51.4\n"
          "steady_l0.records_per_request_avg=1.0\nsteady_l50.records_per_request_avg=50.0\n"
          "burst_batch128k_linger50.request_total=22\ndefault_linger_ms=5",
    "K2": "defaults=created, enable.idempotence=true, acks=-1\nacks_1_only=created, enable.idempotence=false, acks=1\n"
          "retries_0_only=created, enable.idempotence=false, acks=-1\nmax_in_flight_10_only=rejected: ConfigException: x\n"
          "acks_1_with_idempotence_true=rejected: ConfigException: y",
    "K6": "read_uncommitted_records=30\nread_committed_records=20\nend_offset=33\nopen_tx.read_uncommitted_records=10\n"
          "open_tx.read_committed_records=0\nafter_abort.read_committed_records=5",
    "K10": "partitions_per_consumer=[1, 1, 1, 0, 0]",
}


class KafkaLabTests(unittest.TestCase):
    def test_dry_run_starts_nothing(self):
        with mock.patch.object(lab, "docker") as docker, redirect_stdout(io.StringIO()) as out:
            self.assertEqual(lab.main([]), 0)
        docker.assert_not_called()
        self.assertIn("dry run", out.getvalue())
        self.assertIn("K12", out.getvalue())

    def test_refuses_existing_output(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "docker") as docker, redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                lab.main(["--run", "--output", d])
        docker.assert_not_called()

    def test_rejects_unknown_experiment(self):
        with mock.patch.object(lab, "docker") as docker, redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                lab.main(["--only", "K99"])
        docker.assert_not_called()

    def test_sections_and_kv(self):
        parts = lab.sections("noise\n@@K1\na=1\nb=x=y\n@@K2\nc=-3\n@@END\n")
        self.assertEqual(lab.kv(parts["K1"]), {"a": 1, "b": "x=y"})
        self.assertEqual(lab.kv(parts["K2"]), {"c": -3})

    def test_checks_pass_on_r5_values(self):
        broker = {"k2-default": {"batches": [{"producerId": 10}]}, "k2-acks1": {"batches": [{"producerId": -1}]},
                  "k6": {"batches": [{"isControl": "false"}] * 3 + [{"isControl": "true"}] * 3}}
        c = lab.checks(SAMPLE, broker)
        self.assertTrue(c, "no checks computed")
        self.assertEqual([k for k, ok in c.items() if not ok], [])

    def test_missing_value_is_false_not_an_exception(self):
        c = lab.checks({"K4": "future_failed_with=TimeoutException"}, {})
        self.assertFalse(c["K4.send_blocked_about_max_block_ms"])
        self.assertTrue(c["K4.failed_with_timeout"])

    def test_dump_batches_parser(self):
        out = ("Dumping /tmp/kraft-combined-logs/k6-0/00000000000000000000.log\n"
               "baseOffset: 0 lastOffset: 9 count: 10 baseSequence: 0 lastSequence: 9 producerId: 20 producerEpoch: 0 "
               "partitionLeaderEpoch: 0 isTransactional: true isControl: false deleteHorizonMs: OptionalLong.empty "
               "position: 0 CreateTime: 1 size: 190 magic: 2 compresscodec: none crc: 1 isvalid: true\n"
               "baseOffset: 10 lastOffset: 10 count: 1 baseSequence: -1 lastSequence: -1 producerId: 20 producerEpoch: 0 "
               "partitionLeaderEpoch: 0 isTransactional: true isControl: true deleteHorizonMs: OptionalLong.empty "
               "position: 190 CreateTime: 2 size: 78 magic: 2 compresscodec: none crc: 2 isvalid: true\n")
        with mock.patch.object(lab, "docker", return_value=(0, out, "")):
            d = lab.dump_batches("c", "k6")
        self.assertEqual(len(d["batches"]), 2)
        self.assertEqual(d["batches"][0]["count"], 10)
        self.assertEqual(d["batches"][1]["isControl"], "true")

    def test_result_has_no_local_checkout_path(self):
        fake = {"stdout": f"built from {lab.REPO} and {lab.REPO.as_posix()}", "checks": {}}
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.object(lab, "run", return_value=fake), \
                mock.patch.object(lab, "docker", return_value=(0, "", "")), \
                redirect_stdout(io.StringIO()):
            out = Path(d) / "r"
            lab.main(["--run", "--output", str(out)])
            text = (out / "result.json").read_text(encoding="utf-8")
        self.assertNotIn(str(lab.REPO), text)
        self.assertNotIn(lab.REPO.as_posix(), text)
        self.assertIn("<repo>", text)

    def test_broker_settings_are_lab_only_and_documented(self):
        self.assertEqual(lab.BROKER_ENV["KAFKA_AUTO_CREATE_TOPICS_ENABLE"], "false")
        self.assertEqual(lab.KAFKA_IMAGE, "apache/kafka:4.4.0")



class CodeVersionTest(unittest.TestCase):
    """Every Kafka runner records which code produced a run, without local paths."""

    def test_all_runners_record_code_version(self):
        for name in ("run_lab", "run_cluster_lab", "run_eco_lab", "run_ops_lab"):
            sp = importlib.util.spec_from_file_location("kv_" + name, ROOT / "docs" / "kafka" / "labs" / (name + ".py"))
            mod = importlib.util.module_from_spec(sp)
            sp.loader.exec_module(mod)
            v = mod.code_version()
            self.assertEqual(set(v), {"git_commit", "git_dirty", "runner_sha256", "kafkaapp_sha256", "python"}, name)
            self.assertRegex(v["runner_sha256"], r"^[0-9a-f]{64}$")
            self.assertRegex(v["kafkaapp_sha256"], r"^[0-9a-f]{64}$")
            self.assertNotIn(str(ROOT), json.dumps(v))


if __name__ == "__main__":
    unittest.main()
