"""Unit tests for docs/springboot/labs/run_lab.py (no Docker needed): parsers, registration, and checks replayed on recorded runs."""

import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("springboot_lab", ROOT / "docs" / "springboot" / "labs" / "run_lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
RUNS = ROOT / "artifacts" / "runs"


def raw(run_id):
    return json.loads((RUNS / run_id / "result.json").read_text(encoding="utf-8"))["raw_output"]


class ParserTests(unittest.TestCase):
    def test_kv_space_numbers_and_repeated_keys(self):
        rows = lab.kv_space("B6 case=x n=3 n=4 msg=a_b\nB7 case=y\n", "B6")
        self.assertEqual(rows, [{"case": "x", "n": 3, "n_2": 4, "msg": "a_b"}])

    def test_cases_keys_include_allow_circular(self):
        c = lab.cases("B4 case=field_cycle allow_circular=true started=true\nB4 case=field_cycle allow_circular=false failed=X\n", "B4")
        self.assertEqual(set(c), {"field_cycle/true", "field_cycle/false"})

    def test_sections_split_on_markers(self):
        self.assertEqual(lab.sections("noise\n@@B1\na\nb\n@@B2\nc\n"), {"B1": "a\nb\n", "B2": "c\n"})

    def test_every_experiment_is_registered_and_documented(self):
        self.assertEqual(list(lab.EXPERIMENTS), ["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"])
        for k in lab.EXPERIMENTS:
            self.assertRegex(lab.__doc__, rf"\n  {k}\s+\S")
            self.assertIn(f"echo @@{k};", lab.build_script())

    def test_programs_exist(self):
        src = ROOT / "docs" / "springboot" / "labs" / "bootapp" / "src" / "main" / "java" / "lab"
        for p in ["b1/LifecycleLab", "b2/ProxyLab", "b2fin/FinalApp", "b3/TxSelfLab", "b4/CycleLab", "b5/ScopeLab",
                  "b6/AutoConfigLab", "b7/ConfigLab", "b8/InjectLab"]:
            self.assertTrue((src / f"{p}.java").exists(), p)
            self.assertIn(p.replace("/", "."), lab.build_script() + "lab.b2fin.FinalApp")

    def test_b7_cases_cover_every_layer(self):
        labels = [c[0] for c in lab.B7_CASES]
        for want in ("defaults", "layers:classpath", "layers:file_vs_classpath_profile", "layers:env", "layers:sysprop", "layers:cli",
                     "relaxed:no_dash", "relaxed:dash_as_underscore", "invalid", "missing_value"):
            self.assertIn(want, labels)


class ReplayTests(unittest.TestCase):
    """The checks must pass on the recorded run the docs cite (r4) and catch the failures of earlier runs."""

    def test_all_checks_pass_on_r4(self):
        r = raw("t12-lab-2026-12-28-r4")
        results = {
            "B1": lab.b1_checks(r["B1"])[1], "B2": lab.b2_checks(r["B2"])[1], "B3": lab.b3_checks(r["B3"])[1],
            "B4": lab.b4_checks(r["B4"])[1], "B5": lab.b5_checks(r["B5"])[1], "B6": lab.b6_checks(r["B6"])[1],
            "B7": lab.b7_checks(r["B7"])[1], "B8": lab.b8_checks(r["B8"], r["B8NP"])[1]}
        failed = [f"{k}.{c}" for k, v in results.items() for c, ok in v.items() if not ok]
        self.assertEqual(failed, [])

    def test_r1_kept_with_invalid_value_set_in_the_lowest_layer(self):
        self.assertFalse(lab.b7_checks(raw("t12-lab-2026-12-28-r1")["B7"])[1]["invalid_value_fails_startup"])

    def test_b1_detects_postconstruct_before_custom_bpp(self):
        text = raw("t12-lab-2026-12-28-r4")["B1"]
        lines = text.splitlines()
        i = next(n for n, l in enumerate(lines) if "plainBpp.before" in l)
        j = next(n for n, l in enumerate(lines) if "engine.@PostConstruct" in l)
        lines[i], lines[j] = lines[j], lines[i]
        self.assertFalse(lab.b1_checks("\n".join(lines))[1]["custom_bpp_before_runs_before_postconstruct"])

    def test_b2_detects_final_method_being_intercepted(self):
        text = raw("t12-lab-2026-12-28-r4")["B2"].replace("final_method=active:false,helper_null:true", "final_method=active:true,helper_null:false")
        self.assertFalse(lab.b2_checks(text)[1]["final_method_not_intercepted_and_fields_null"])

    def test_b4_detects_single_creation_in_plain_spring(self):
        text = raw("t12-lab-2026-12-28-r4")["B4"].replace("aa_instances=2", "aa_instances=1")
        self.assertFalse(lab.b4_checks(text)[1]["plain_spring_async_cycle_starts_after_creating_the_bean_twice"])

    def test_b6_r4_names_the_failing_condition(self):
        c = lab.b6_checks(raw("t12-lab-2026-12-28-r4")["B6"])[0]
        self.assertIn("@ConditionalOnMissingBean", c["user_datasource"]["pooled_config"])

    def test_results_replace_the_repository_path(self):
        for run in ("t12-lab-2026-12-28-r1", "t12-lab-2026-12-28-r2", "t12-lab-2026-12-28-r3", "t12-lab-2026-12-28-r4"):
            text = (RUNS / run / "result.json").read_text(encoding="utf-8")
            self.assertNotIn(ROOT.as_posix(), text)


if __name__ == "__main__":
    unittest.main()
