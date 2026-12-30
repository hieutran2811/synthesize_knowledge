"""Tests for docs/kafka/labs/run_eco_lab.py that do not need Docker."""
import importlib.util
import io
import re
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("kafka_eco_lab", ROOT / "docs" / "kafka" / "labs" / "run_eco_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class KafkaEcoLabTests(unittest.TestCase):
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
                lab.main(["--only", "K23"])          # K13-K23 belong to run_cluster_lab.py
        docker.assert_not_called()

    def test_every_experiment_has_a_runner(self):
        self.assertEqual(sorted(lab.RUNNERS), sorted(lab.EXPERIMENTS))
        self.assertEqual(lab.EXPERIMENTS[0], "K24")
        self.assertEqual(lab.EXPERIMENTS[-1], "K37")

    def test_pinned_versions(self):
        self.assertIn("/" + lab.DEBEZIUM_VERSION + "/", lab.DEBEZIUM_URL)
        self.assertRegex(lab.DEBEZIUM_SHA1, r"^[0-9a-f]{40}$")
        self.assertTrue(lab.KAFKA_IMAGE.endswith(":4.4.0"))
        self.assertTrue(lab.SR_IMAGE.endswith(":8.4.1") and lab.KSQL_IMAGE.endswith(":8.4.1"))
        self.assertEqual(lab.BROKER_ENV["KAFKA_AUTO_CREATE_TOPICS_ENABLE"], "false")

    def test_parse_http(self):
        self.assertEqual(lab.parse_http('{"a": 1}\n200'), (200, {"a": 1}))
        self.assertEqual(lab.parse_http("\n204"), (204, None))
        self.assertEqual(lab.parse_http("not json\n500"), (500, "not json"))
        self.assertEqual(lab.parse_http("garbage"), (None, "garbage"))

    def test_parse_describe(self):
        text = ("Topic: g24-offsets\tTopicId: x\tPartitionCount: 25\tReplicationFactor: 1\tConfigs: cleanup.policy=compact,segment.bytes=1073741824\n"
                "\tTopic: g24-offsets\tPartition: 0\tLeader: 1\tReplicas: 1\tIsr: 1\n")
        d = lab.parse_describe(text)
        self.assertEqual((d["partitions"], d["rf"]), (25, 1))
        self.assertEqual(d["configs"]["cleanup.policy"], "compact")
        self.assertEqual(lab.parse_describe("")["partitions"], None)

    def test_parse_dump_keeps_tombstones(self):
        text = 'r100={"id":101}\t{"op":"c","before":null}\nr103={"id":2}\tnull\nnoise\n'
        rows = lab.parse_dump(text)
        self.assertEqual([r[0] for r in rows], [100, 103])
        self.assertEqual(rows[0][3]["op"], "c")
        self.assertIsNone(rows[1][2])

    def test_parse_rows_ksqldb_84_and_older_form(self):
        # ksqlDB 8.4 (measured in the smoke run): a header object, then one JSON array per row
        new = '{"queryId":"q","columnNames":["REGION","CNT"],"columnTypes":["STRING","BIGINT"]}\n["r1",250]\n'
        self.assertEqual(lab.parse_rows(new), [["r1", 250]])
        cut = '{"queryId":"q","columnNames":["U"]}\n["k2","r2",2]\n["k3","r3'
        self.assertEqual(lab.parse_rows(cut), [["k2", "r2", 2]])
        old = '[{"header":{"queryId":"q"}},\n{"row":{"columns":["r1",250]}}\n]'
        self.assertEqual(lab.parse_rows(old), [["r1", 250]])
        self.assertEqual(lab.parse_rows(""), [])

    def test_slot_bytes_and_row_value(self):
        self.assertEqual(lab.slot_bytes("f|104857600|104857000"), ("f", 104857600, 104857000))
        self.assertEqual(lab.slot_bytes(""), (None, None, None))
        self.assertEqual(lab.row_value({"rows": [["r1", 250]]}), 250)
        self.assertIsNone(lab.row_value({"rows": []}))

    def test_missing_values_count_as_failed_checks(self):
        c = lab.checks({})
        self.assertTrue(c)
        self.assertFalse(any(c.values()))
        self.assertEqual({k.split()[0] for k in c}, set(lab.EXPERIMENTS))

    def test_password_is_redacted_from_the_step_log(self):
        log = []
        l = lab.Lab("t", log)
        with mock.patch.object(lab, "docker", return_value=(0, f"pw={l.pg_password}", "")):
            l.step(["run", "-e", f"POSTGRES_PASSWORD={l.pg_password}", "postgres"])
        text = str(log)
        self.assertNotIn(l.pg_password, text)
        self.assertIn("<pw>", text)

    def test_k28_checks_on_the_expected_shape(self):
        e = {"K28": {"generated": {"run1": {"internal_topic_count": 2}, "run2_with_filter": {"internal_topic_count": 4, "output_latest_sum": 1000}},
                     "named": {"run1": {"internal_topic_count": 2}, "run2_with_filter": {"internal_topic_count": 2, "output_latest_sum": 2000}},
                     "strict_props_only_generated": {"running_after_ms": 1100},
                     "strict_generated": {"build_error": "TopologyException: ..."}, "strict_named": {"running_after_ms": 900}}}
        c = {k: v for k, v in lab.checks(e).items() if k.startswith("K28")}
        self.assertTrue(all(c.values()), c)


if __name__ == "__main__":
    unittest.main()
