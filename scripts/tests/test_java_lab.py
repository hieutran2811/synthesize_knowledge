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

    def test_stalls_reads_zgc_allocation_stalls_only(self):
        log = "\n".join([
            "[0.432s][info][gc          ] Allocation Stall (main) 16.917ms",
            "[0.490s][info][gc,phases] GC(3) Y: Pause Mark Start 0.010ms",
            "[6.037s][info][gc,stats    ]       Allocation Stall   1.0 / 2.0 ms",
        ])
        self.assertEqual(lab.stalls(log), [16.917])
        self.assertEqual(lab.pauses(log), [0.010])

    def test_pct(self):
        self.assertIsNone(lab.pct([], 50))
        self.assertEqual(lab.pct([3, 1, 2], 50), 2)
        self.assertEqual(lab.pct([1, 2, 3, 4, 100], 99), 100)

    def test_every_experiment_is_registered_and_documented(self):
        self.assertEqual(list(lab.EXPERIMENTS), ["J0", "J1", "J2", "J3", "J4", "J5", "J6", "J7", "J8", "J9", "J10", "J13", "J14",
                                                 "J15", "J16", "J17", "J18", "J19", "J20", "J21", "J22", "J23", "J24", "J25", "J26", "J27",
                                                 "J29", "J30", "J31", "J32", "J33", "J34", "J35", "J36", "J37", "J38", "J39", "J40",
                                                 "J41", "J42", "J43", "J44", "J45", "J46", "J47", "J48", "J49", "J50"])
        doc = lab.__doc__
        for k in lab.EXPERIMENTS:
            self.assertRegex(doc, rf"\n  {k}\s+\S")

    def test_java_sources_exist_for_each_program(self):
        java = ROOT / "docs" / "java" / "labs" / "java"
        for name in ["TreeifyLab", "JmmLab", "GcLab", "JitLab", "VthreadLab", "ExceptionLab", "ClassLoaderLab", "PoolLab", "ContentionLab", "CollectionsLab",
                     "GenericsLab", "LambdaLab", "StreamLab", "ModernLab", "StringLab", "DedupLab", "ObjectLab", "CollectionApiLab",
                     "TimeLab", "IoLab", "ErrorLab", "DispatchLab", "InheritLab", "EncapLab", "EnumLab", "ReflectLab", "SerialLab", "HttpLab",
                     "CreationalLab", "StructuralLab", "BehavioralLab", "AntiLab"]:
            self.assertTrue((java / f"{name}.java").exists(), name)
        for rel in ["linkage/v1/Greeter.java", "linkage/v2/Greeter.java", "linkage/app/App.java", "libapp/pom.xml",
                    "libapp/src/main/java/lab/LogLab.java", "libapp/src/main/java/lab/TestLab.java",
                    "libapp/src/main/java/lab/PriceService.java", "libapp/src/main/java/lab/PriceClient.java",
                    "libapp/src/main/java/lab/tests/StrictStubsTests.java",
                    "springapp/pom.xml", "springapp/src/main/java/lab/SpringDataLab.java",
                    "enum_evolution/v1/Status.java", "enum_evolution/v2/Status.java", "enum_evolution/app/App.java",
                    "iface_evolution/v1/Plugin.java", "iface_evolution/v2/Plugin.java", "iface_evolution/impl/OldPlugin.java",
                    "iface_evolution/app/App.java", "nest/NestAccess.java",
                    "serial_evolution/v1/Account.java", "serial_evolution/v2/Account.java", "serial_evolution/v1uid/Account.java",
                    "serial_evolution/v2uid/Account.java", "serial_evolution/io/Write.java", "serial_evolution/io/Read.java",
                    "dataapp/pom.xml", "dataapp/src/main/java/lab/JsonLab.java", "dataapp/src/main/java/lab/ValidationLab.java",
                    "modules/src/lab.api/module-info.java", "modules/src/lab.impl/module-info.java", "modules/src/lab.app/module-info.java",
                    "modules/src/lab.app/lab/app/Main.java", "modules/fail/lab.peek/module-info.java", "modules/dup/lab.both/module-info.java",
                    "modules/plain/Uses.java", "native/NativeLab.java", "native/config/META-INF/native-image/lab/native/reflect-config.json",
                    "mediation/app/pom.xml", "mediation/lib-a/pom.xml", "mediation/util-1.0/pom.xml", "mediation/util-2.0/pom.xml",
                    "c3app/pom.xml", "c3app/src/main/proto/order.proto", "c3app/src/main/java/lab/GrpcLab.java",
                    "c3app/src/main/java/lab/MqLab.java", "c3app/src/main/java/lab/ObsLab.java", "c3app/src/main/java/lab/ReactiveLab.java",
                    "c3app/src/main/java/lab/PatternsLab.java"]:
            self.assertTrue((lab.HERE / rel).exists(), rel)
        self.assertFalse((java / "Greeter.java").exists(), "linkage sources must stay out of labs/java (compiled as one unit)")
        for name in ["Status", "Plugin", "OldPlugin", "NestAccess", "App", "Account", "NativeLab"]:   # fixtures compiled separately
            self.assertFalse((java / f"{name}.java").exists(), name)
        for name in ["AsyncLab", "CharsetLab", "JdkReflectLab", "InnerLeakLab"]:          # must compile on JDK 11 too
            self.assertTrue((lab.JAVA11_DIR / f"{name}.java").exists(), name)


    def _libapp_from_r17(self, j27_stdout=None):
        import json
        r = json.loads((ROOT / "artifacts" / "runs" / "t11-lab-2026-12-25-r17" / "result.json").read_text(encoding="utf-8"))["experiments"]
        parts = {"J26": r["J26"]["stdout"], "J27": j27_stdout if j27_stdout is not None else r["J27"]["stdout"], "J27ERR": r["J27"]["stderr"]}
        lab._LIBAPP["result"] = {"command": "", "exit": 0, "parts": parts, "stderr": "", "java_version": "", "image": ""}

    def tearDown(self):
        lab._LIBAPP.clear()

    def test_j26_j27_checks_pass_on_measured_r17_output(self):
        self._libapp_from_r17()
        for name, fn in (("J26", lab.j26), ("J27", lab.j27)):
            failed = [k for k, ok in fn()["checks"].items() if not ok]
            self.assertEqual(failed, [], name)

    def test_j27_detects_mismatch_reported_only_as_unnecessary_stubbing(self):
        import json
        r = json.loads((ROOT / "artifacts" / "runs" / "t11-lab-2026-12-25-r17" / "result.json").read_text(encoding="utf-8"))["experiments"]
        self._libapp_from_r17(r["J27"]["stdout"].replace("PotentialStubbingProblem", "UnnecessaryStubbingException"))
        self.assertFalse(lab.j27()["checks"]["other_argument_from_production_code_is_potential_stubbing_problem"])

    def test_results_replace_the_repository_path(self):
        self.assertEqual(lab.REPO, ROOT)

    def _replay(self, run_id, key, fn, stdout=None):
        """Re-run an experiment's parsing and checks on the stdout recorded in a run (run_sh/run_java patched)."""
        import json
        r = json.loads((ROOT / "artifacts" / "runs" / run_id / "result.json").read_text(encoding="utf-8"))["experiments"][key]
        rec = dict(r["run"], stdout=stdout if stdout is not None else r["run"]["stdout"])
        saved = lab.run_sh, lab.run_java, lab.type_profile_flags
        lab.run_sh = lambda *a, **k: rec
        lab.run_java = lambda *a, **k: rec
        lab.type_profile_flags = lambda: r.get("type_profile_flags", {})
        try:
            return fn()
        finally:
            lab.run_sh, lab.run_java, lab.type_profile_flags = saved

    def test_j29_j30_j32_checks_pass_on_measured_output(self):
        for run_id, key, fn in [("t11-lab-2026-12-26-r31", "J29", lab.j29), ("t11-lab-2026-12-26-r21", "J30", lab.j30),
                                ("t11-lab-2026-12-26-r19", "J32", lab.j32)]:
            res = self._replay(run_id, key, fn)
            self.assertEqual([c for c, ok in res["checks"].items() if not ok], [], key)

    def test_j34_j38_checks_pass_on_measured_output(self):
        for run_id, key, fn in [("t11-lab-2026-12-26-r24", "J34", lab.j34), ("t11-lab-2026-12-26-r31", "J38", lab.j38)]:
            res = self._replay(run_id, key, fn)
            self.assertEqual([c for c, ok in res["checks"].items() if not ok], [], key)

    def _dataapp_from_r24(self, j36=None, j37=None):
        import json
        e = json.loads((ROOT / "artifacts" / "runs" / "t11-lab-2026-12-26-r24" / "result.json").read_text(encoding="utf-8"))["experiments"]
        e["J36"] = json.loads((ROOT / "artifacts" / "runs" / "t11-lab-2026-12-26-r32" / "result.json").read_text(encoding="utf-8"))["experiments"]["J36"]
        lab._DATAAPP["result"] = {"command": "", "exit": 0, "stderr": "", "java_version": "", "image": "",
                                  "parts": {"J36": j36 if j36 is not None else e["J36"]["stdout"], "J37": j37 if j37 is not None else e["J37"]["stdout"], "J37ERR": ""}}
        return e

    def test_j36_j37_checks_pass_on_measured_output(self):
        try:
            self._dataapp_from_r24()
            for key, fn in [("J36", lab.j36), ("J37", lab.j37)]:
                self.assertEqual([c for c, ok in fn()["checks"].items() if not ok], [], key)
        finally:
            lab._DATAAPP.clear()

    def test_j36_detects_jackson3_failing_on_unknown_property(self):
        try:
            e = self._dataapp_from_r24()
            lab._DATAAPP["result"]["parts"]["J36"] = e["J36"]["stdout"].replace("unknown_property|j2=UnrecognizedPropertyException|j3=Item[id:1, name:a]",
                                                                                "unknown_property|j2=UnrecognizedPropertyException|j3=UnrecognizedPropertyException")
            self.assertFalse(lab.j36()["checks"]["j2_fails_on_unknown_property_j3_ignores"])
        finally:
            lab._DATAAPP.clear()

    def test_kv_space_joins_lists_and_numbers_repeated_keys(self):
        rows = lab.kv_space("x a=1 b=[1, 2] c=0.5 a=2 note\ny a=9\nx_other a=3", "x")
        self.assertEqual(rows, [{"a": 1, "b": "[1,2]", "c": 0.5, "a_2": 2}])

    def _r(self, run_id):
        import json
        return json.loads((ROOT / "artifacts" / "runs" / run_id / "result.json").read_text(encoding="utf-8"))["experiments"]

    def _j41(self, jdk21_stdout=None):
        e = self._r("t11-lab-2026-12-26-r31")["J41"]
        r21 = dict(e["jdk21"], stdout=jdk21_stdout if jdk21_stdout is not None else e["jdk21"]["stdout"])
        saved = lab.run_sh, lab.run_java
        lab.run_java = lambda *a, **k: r21
        lab.run_sh = lambda *a, **k: e["jdk11"]
        try:
            return lab.j41()
        finally:
            lab.run_sh, lab.run_java = saved

    def test_j41_checks_pass_on_measured_output(self):
        self.assertEqual([c for c, ok in self._j41()["checks"].items() if not ok], [])

    def test_j41_detects_a_per_host_connection_cap(self):
        out = self._r("t11-lab-2026-12-26-r31")["J41"]["jdk21"]["stdout"].replace("concurrent_50 connections=50", "concurrent_50 connections=6", 1)
        self.assertFalse(self._j41(out)["checks"]["jdk21_defaults_as_documented"])

    def _c3app_from_r27(self, **override):
        e = self._r("t11-lab-2026-12-26-r27")
        parts = {"J42": e["J42"]["stdout"], "J42ERR": e["J42"]["server_log"], "J44": e["J44"]["stdout"], "J45": e["J45"]["stdout"],
                 "J49": self._r("t11-lab-2026-12-26-r30")["J49"]["stdout"]}
        parts.update(override)
        lab._C3APP["result"] = {"command": "", "exit": 0, "stderr": "", "java_version": "", "image": "", "parts": parts}

    def test_j42_j44_j45_checks_pass_on_measured_output(self):
        try:
            self._c3app_from_r27()
            for key, fn in [("J42", lab.j42), ("J44", lab.j44), ("J45", lab.j45)]:
                self.assertEqual([c for c, ok in fn()["checks"].items() if not ok], [], key)
        finally:
            lab._C3APP.clear()

    def test_j42_detects_a_leaked_exception_message(self):
        try:
            out = self._r("t11-lab-2026-12-26-r27")["J42"]["stdout"].replace("desc=Application_error_processing_RPC", "desc=db_password=hunter2_rejected")
            self._c3app_from_r27(J42=out)
            self.assertFalse(lab.j42()["checks"]["uncaught_exception_is_UNKNOWN_without_message"])
        finally:
            lab._C3APP.clear()

    def test_j44_detects_context_kept_without_wrapping(self):
        try:
            out = self._r("t11-lab-2026-12-26-r27")["J44"]["stdout"].replace("plain_executor=new_trace", "plain_executor=same_trace")
            self._c3app_from_r27(J44=out)
            self.assertFalse(lab.j44()["checks"]["context_lost_across_plain_executor"])
        finally:
            lab._C3APP.clear()

    def test_j45_detects_flatmap_keeping_order(self):
        try:
            out = self._r("t11-lab-2026-12-26-r27")["J45"]["stdout"].replace("flatMap=[6, 5, 4, 3, 2, 1]", "flatMap=[1, 2, 3, 4, 5, 6]")
            self._c3app_from_r27(J45=out)
            self.assertFalse(lab.j45()["checks"]["flatMap_interleaves_concatMap_orders"])
        finally:
            lab._C3APP.clear()

    def test_j43_checks_pass_on_measured_output_and_catch_a_bounded_requeue(self):
        out = self._r("t11-lab-2026-12-26-r29")["J43"]["stdout"]
        body = lab.sections(out).get("J43", "")
        self.assertEqual([c for c, ok in lab.j43_checks(body).items() if not ok], [])
        self.assertFalse(lab.j43_checks(body.replace("deliveries_in_3s=18805", "deliveries_in_3s=1"))["rabbit_poison_requeues_in_a_loop"])

    def test_j43_run_keeps_no_temp_paths_or_broker_password(self):
        e = self._r("t11-lab-2026-12-26-r29")["J43"]
        text = str(e["steps"])
        self.assertIn("<tmp>", text)
        self.assertNotIn("RABBITMQ_DEFAULT_PASS", str(e))
        self.assertNotIn("RABBIT_PASS=", str(e))

    def _replay_run(self, run_id, key, fn, stdout=None):
        """Replay an experiment whose record keeps its docker result under "run"."""
        e = self._r(run_id)[key]
        rec = dict(e["run"], stdout=stdout if stdout is not None else e["run"]["stdout"])
        saved = lab.run_sh, lab.run_java
        lab.run_sh = lab.run_java = lambda *a, **k: rec
        try:
            return fn()
        finally:
            lab.run_sh, lab.run_java = saved

    def test_j46_j48_j50_checks_pass_on_measured_output(self):
        for run_id, key, fn in [("t11-lab-2026-12-26-r30", "J46", lab.j46), ("t11-lab-2026-12-26-r30", "J48", lab.j48), ("t11-lab-2026-12-26-r31", "J50", lab.j50)]:
            self.assertEqual([c for c, ok in self._replay_run(run_id, key, fn)["checks"].items() if not ok], [], key)

    def test_j47_checks_pass_on_measured_output_for_both_jdks(self):
        e = self._r("t11-lab-2026-12-26-r31")["J47"]
        saved = lab.run_sh, lab.run_java
        lab.run_java = lambda *a, **k: e["jdk21"]
        lab.run_sh = lambda *a, **k: e["jdk11"]
        try:
            self.assertEqual([c for c, ok in lab.j47()["checks"].items() if not ok], [])
        finally:
            lab.run_sh, lab.run_java = saved

    def test_j49_checks_pass_and_catch_a_breaker_that_opens_early(self):
        try:
            self._c3app_from_r27()
            self.assertEqual([c for c, ok in lab.j49()["checks"].items() if not ok], [])
            out = self._r("t11-lab-2026-12-26-r30")["J49"]["stdout"].replace("state_after_10_failures=CLOSED", "state_after_10_failures=OPEN")
            self._c3app_from_r27(J49=out)
            self.assertFalse(lab.j49()["checks"]["cb_stays_closed_after_10_failures"])
        finally:
            lab._C3APP.clear()

    def test_j50_detects_a_wrong_lock_that_happens_to_be_exact(self):
        out = self._r("t11-lab-2026-12-26-r31")["J50"]["stdout"].replace("boxed_integer_field=2678910", "boxed_integer_field=4000000")
        self.assertFalse(self._replay_run("t11-lab-2026-12-26-r31", "J50", lab.j50, out)["checks"]["boxed_field_lock_loses_updates"])

    def test_j32_detects_a_switch_expression_that_does_not_throw(self):
        import json
        r = json.loads((ROOT / "artifacts" / "runs" / "t11-lab-2026-12-26-r19" / "result.json").read_text(encoding="utf-8"))["experiments"]["J32"]
        res = self._replay("t11-lab-2026-12-26-r19", "J32", lab.j32, r["run"]["stdout"].replace("expression_switch=MatchException", "expression_switch=default"))
        self.assertFalse(res["checks"]["new_constant_throws_MatchException_in_switch_expression_21"])

    def test_j29_detects_megamorphic_site_reported_as_inlined(self):
        import json
        r = json.loads((ROOT / "artifacts" / "runs" / "t11-lab-2026-12-26-r31" / "result.json").read_text(encoding="utf-8"))["experiments"]["J29"]
        res = self._replay("t11-lab-2026-12-26-r31", "J29", lab.j29, r["run"]["stdout"].replace("virtual call", "inline (hot)"))
        self.assertFalse(res["checks"]["three_or_more_receivers_virtual_call"])

    def test_compile_fail_fixtures_exist_and_stay_out_of_the_compiled_folder(self):
        """J19 compiles each fixture alone; one inside labs/java would break the javac step of every experiment."""
        java = ROOT / "docs" / "java" / "labs" / "java"
        names = [f for f, _, _ in lab.COMPILE_CASES] + [f for f, _ in lab.COMPILE_CASES_C1]
        self.assertEqual(len(names), len(set(names)))
        for f, expected in lab.COMPILE_CASES_C1:
            self.assertTrue((lab.COMPILE_FAIL_DIR / f).exists(), f)
            self.assertTrue(expected)
        for f, release, expected in lab.COMPILE_CASES:
            self.assertTrue((lab.COMPILE_FAIL_DIR / f).exists(), f)
            self.assertFalse((java / f).exists(), f)
            self.assertIn(release, (None, 11, 17))
            self.assertTrue(expected)
        self.assertEqual(sorted(p.name for p in lab.COMPILE_FAIL_DIR.glob("*.java")), sorted(names))


db_spec = importlib.util.spec_from_file_location("java_db_lab", ROOT / "docs" / "java" / "labs" / "run_db_lab.py")
dblab = importlib.util.module_from_spec(db_spec)
db_spec.loader.exec_module(dblab)

J11_SAMPLE = """insert|round=0|mode=autocommit_row_by_row|rows=10000|ms=6254
insert|round=0|mode=one_transaction_row_by_row|rows=10000|ms=1127
insert|round=0|mode=batch_1000|rows=10000|ms=66
insert|round=0|mode=bulkcopy_batch_1000|rows=10000|ms=129
pool|size=10|connection_timeout_ms=30000|tasks=100|ok=100|timed_out=0|max_wait_ms=2031|total_ms=2238
pool|size=10|connection_timeout_ms=500|tasks=100|ok=24|timed_out=76|max_wait_ms=497|total_ms=698
"""
J12_SAMPLE = """proxy|field_access_name=null|getter_name=Khach 1|proxy_class_is_subclass=true
nplus1|variant=lazy_default|orders=100|distinct_customers=100|statements=101
nplus1|variant=join_fetch|orders=100|distinct_customers=100|statements=1
nplus1|variant=batch_fetch_size_25|orders=100|distinct_customers=100|statements=5
param|unicode=true|mapping=plain_String|declared=(@P0 nvarchar(4000))select pp1_0.id
param|unicode=true|mapping=JdbcTypeCode_VARCHAR|declared=(@P0 nvarchar(4000))select pt1_0.id
param|unicode=false|mapping=plain_String|declared=(@P0 varchar(8000))select pp1_0.id
batch|id=identity|round=1|rows=2000|batch_size=50|statements=2000|ms=410
batch|id=sequence|round=1|rows=2000|batch_size=50|statements=41|ms=37
roundtrip|unicode=false|nationalized_equal=true|unmarked_nvarchar_equal=false|unmarked_question_marks=3
"""
J28_SAMPLE = """save|entities=100|assigned_id_statements=200|assigned_id_entity_loads=0|persistable_statements=100|identity_statements=100|assigned_id_first_sql=select p1_0.sku,p1_0.name from product p1_0 where p1_0.sku eq ?
page_vs_slice|page_statements=2|slice_statements=1|page_has_count_query=true
paging_depth|first_page_slice_us=1379|last_page_slice_us=10581|last_page_page_us=19695|keyset_us=1275|same_rows=true
n_plus_1|orders=50|lazy_statements=51|entity_graph_statements=1
projection|selects_status_column=false|selects_customer_id=false
delete_all|rows=100|deleteAll_statements=101|deleteAllInBatch_statements=1
modifying|seen_after_update_same_tx=NEW|seen_after_update_clear_automatically=SHIPPED|in_database=SHIPPED
dirty_checking|after_rw_tx_without_save=changed-in-rw|after_readonly_tx=changed-in-rw
"""


class DbLabTests(unittest.TestCase):
    def test_j11_checks_pass_on_measured_output(self):
        r = dblab.checks_j11(J11_SAMPLE)
        self.assertTrue(all(r["checks"].values()), r["checks"])

    def test_j11_checks_fail_when_batch_is_not_faster(self):
        bad = J11_SAMPLE.replace("mode=batch_1000|rows=10000|ms=66", "mode=batch_1000|rows=10000|ms=5000")
        self.assertFalse(dblab.checks_j11(bad)["checks"]["batch_faster_than_row_by_row_transaction"])

    def test_j12_checks_pass_on_measured_output(self):
        r = dblab.checks_j12(J12_SAMPLE)
        self.assertTrue(all(r["checks"].values()), r["checks"])

    def test_j12_detects_jdbctypecode_changing_the_type(self):
        bad = J12_SAMPLE.replace("mapping=JdbcTypeCode_VARCHAR|declared=(@P0 nvarchar(4000))", "mapping=JdbcTypeCode_VARCHAR|declared=(@P0 varchar(8000))")
        self.assertFalse(dblab.checks_j12(bad)["checks"]["jdbctypecode_varchar_still_sends_nvarchar"])

    def test_j28_checks_pass_on_measured_output(self):
        r = dblab.checks_j28(J28_SAMPLE)
        self.assertTrue(all(r["checks"].values()), r["checks"])

    def test_j28_detects_save_without_extra_select(self):
        bad = J28_SAMPLE.replace("assigned_id_statements=200", "assigned_id_statements=100")
        self.assertFalse(dblab.checks_j28(bad)["checks"]["assigned_id_save_selects_before_insert"])

    def test_j28_only_option_selects_experiments(self):
        import inspect
        src = inspect.getsource(dblab.main)
        self.assertIn('ap.add_argument("--only", default="J11,J12,J28")', src)

    def test_scrub_removes_the_password_everywhere(self):
        pw = "Lab!abc123"
        out = dblab.scrub({"a": ["x " + pw, {"b": pw}], "c": 1}, pw)
        self.assertNotIn(pw, repr(out))


if __name__ == "__main__":
    unittest.main()
