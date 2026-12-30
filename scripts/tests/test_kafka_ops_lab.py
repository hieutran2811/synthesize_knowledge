"""Tests for docs/kafka/labs/run_ops_lab.py that do not need Docker."""
import importlib.util
import io
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("kafka_ops_lab", ROOT / "docs" / "kafka" / "labs" / "run_ops_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class KafkaOpsLabTests(unittest.TestCase):
    def test_dry_run_starts_nothing(self):
        with mock.patch.object(lab, "docker") as docker, redirect_stdout(io.StringIO()) as out:
            self.assertEqual(lab.main([]), 0)
        docker.assert_not_called()
        for k in lab.EXPERIMENTS:
            self.assertIn(k + " ", out.getvalue())

    def test_refuses_existing_output_and_unknown_experiment(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(lab, "docker") as docker, redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                lab.main(["--run", "--output", d])
            with self.assertRaises(SystemExit):
                lab.main(["--only", "K37"])          # K24-K37 belong to run_eco_lab.py
        docker.assert_not_called()

    def test_every_experiment_has_a_runner(self):
        self.assertEqual(sorted(lab.RUNNERS), sorted(lab.EXPERIMENTS))

    def test_broker_env_for_sasl(self):
        env = lab.BROKER_ENV
        self.assertIn("SASL_PLAINTEXT://:9094", env["KAFKA_LISTENERS"])
        self.assertTrue(env["KAFKA_OPTS"])          # the image's configure script requires it with a SASL listener
        self.assertEqual(env["KAFKA_SUPER_USERS"], "User:ANONYMOUS")
        self.assertIn("KAFKA_LISTENER_NAME_SASL__PLAINTEXT_SCRAM___SHA___512_SASL_JAAS_CONFIG", env)

    def test_parse_config(self):
        line = "  log.cleaner.threads=3 sensitive=false synonyms={DYNAMIC_BROKER_CONFIG:log.cleaner.threads=3, STATIC_BROKER_CONFIG:log.cleaner.threads=4}\n"
        self.assertEqual(lab.parse_config(line, "log.cleaner.threads"), {"value": "3", "source": "DYNAMIC_BROKER_CONFIG"})
        self.assertIsNone(lab.parse_config(line, "num.io.threads"))

    def test_partition_and_time_parsers(self):
        self.assertEqual(lab.per_partition("{0=4991, 6=65257}"), {0: 4991, 6: 65257})
        self.assertEqual(lab.last_ms("partitions=[4, 5] records=79885 last_record_ms=18989"), 18989)
        self.assertIsNone(lab.last_ms(""))

    def test_passwords_are_redacted(self):
        log = []
        l = lab.Lab("t", log)
        pw = l.secrets["alice"]
        with mock.patch.object(lab, "docker", return_value=(0, f"password={pw}", "")):
            l.step(["exec", "x", "sh", "-c", f"probe alice {pw}"])
        self.assertNotIn(pw, str(log))

    def test_missing_values_count_as_failed_checks(self):
        c = lab.checks({})
        self.assertTrue(c)
        self.assertFalse(any(c.values()))


if __name__ == "__main__":
    unittest.main()
