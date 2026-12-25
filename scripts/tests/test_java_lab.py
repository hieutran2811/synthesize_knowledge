"""Unit tests for the parsers of docs/java/labs/run_lab.py (no Docker needed)."""

import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("java_lab", ROOT / "docs" / "java" / "labs" / "run_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class ParserTests(unittest.TestCase):
    def test_kv_lines_converts_numbers_and_skips_other_prefixes(self):
        text = "noise\ncount|round=0|expected=4000000|plain=3988993\nspin|volatile=false|result=stopped\n"
        self.assertEqual(lab.kv_lines(text, "count"), [{"round": 0, "expected": 4000000, "plain": 3988993}])
        self.assertEqual(lab.kv_lines(text, "spin"), [{"volatile": "false", "result": "stopped"}])

    def test_flags_reads_print_flags_final(self):
        text = ("[Global flags]\n     bool UseG1GC                                  = true                                      {product} {ergonomic}\n"
                "   size_t MaxHeapSize                              = 536870912                                 {product} {ergonomic}\n"
                "   double MaxRAMPercentage                         = 25.000000                                 {product} {default}\n")
        f = lab.flags(text)
        self.assertEqual(f["UseG1GC"], "true")
        self.assertEqual(f["MaxHeapSize"], "536870912")
        self.assertEqual(f["MaxRAMPercentage"], "25.000000")

    def test_pauses_reads_stw_and_zgc_lines_and_ignores_stats(self):
        log = "\n".join([
            "[6.026s][info][gc] GC(401) Pause Young (Normal) (G1 Evacuation Pause) 723M->720M(757M) 9.712ms",
            "[6.031s][info][gc] GC(397) Pause Remark 721M->721M(768M) 0.442ms",
            "[1.000s][info][gc,phases] GC(3) Y: Pause Mark Start 0.010ms",
            "[6.037s][info][gc,stats    ]       Young Pause: Pause Mark Start   0.010 / 0.041   0.010 / 0.041 ms",
            "[2.000s][info][gc] GC(5) Pause Full (Allocation Failure) 700M->300M(768M) 82.059ms",
            "[2.100s][info][gc] GC(6) Concurrent Mark 12.000ms",
        ])
        self.assertEqual(lab.pauses(log), [9.712, 0.442, 0.010, 82.059])

    def test_pct(self):
        self.assertIsNone(lab.pct([], 50))
        self.assertEqual(lab.pct([3, 1, 2], 50), 2)
        self.assertEqual(lab.pct([1, 2, 3, 4, 100], 99), 100)

    def test_every_experiment_is_registered_and_documented(self):
        self.assertEqual(list(lab.EXPERIMENTS), ["J0", "J1", "J2", "J3", "J4", "J5", "J6", "J7", "J8", "J9", "J10"])
        doc = lab.__doc__
        for k in lab.EXPERIMENTS:
            self.assertRegex(doc, rf"\n  {k}\s+\S")

    def test_java_sources_exist_for_each_program(self):
        java = ROOT / "docs" / "java" / "labs" / "java"
        for name in ["TreeifyLab", "JmmLab", "GcLab", "JitLab", "VthreadLab", "ExceptionLab", "ClassLoaderLab", "PoolLab", "ContentionLab", "CollectionsLab"]:
            self.assertTrue((java / f"{name}.java").exists(), name)


if __name__ == "__main__":
    unittest.main()
