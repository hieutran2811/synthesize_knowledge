"""Unit tests for docs/springboot/labs/run_lab.py (no Docker needed): parsers, registration, and checks replayed on recorded runs."""

import importlib.util
import json
import re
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
        self.assertEqual(list(lab.EXPERIMENTS), [f"B{i}" for i in range(1, 22)])
        scripts = lab.build_script() + lab.web_script() + lab.async_script() + lab.test_script() + lab.prod_script() + lab.cloud_script()
        for k in lab.EXPERIMENTS:
            self.assertRegex(lab.__doc__, rf"\n  {k}\s+\S")
            self.assertIn(f"echo @@{k};", scripts)

    def test_asyncapp_and_testapp_programs_exist(self):
        labs = ROOT / "docs" / "springboot" / "labs"
        for p in ["Lab", "b14/MessagingLab", "b15/TaskLab", "b16/BatchLab"]:
            self.assertTrue((labs / "asyncapp" / "src" / "main" / "java" / "lab" / f"{p}.java").is_file(), p)
        tests = sorted(f.stem for f in (labs / "testapp" / "src" / "test" / "java" / "app").glob("*Test.java"))
        self.assertEqual(len(tests), 15)
        self.assertIn("E2SqlServerCaseTest", tests)

    def test_prodapp_and_cloudapp_programs_exist(self):
        labs = ROOT / "docs" / "springboot" / "labs"
        for p in ["prodapp/src/main/java/lab/b18/ActuatorLab", "prodapp/src/main/java/lab/b19/GracefulLab",
                  "prodapp/src/main/java/lab/b20/StartApp", "cloudapp/src/main/java/lab/b21/CloudLab"]:
            self.assertTrue((labs / f"{p}.java").is_file(), p)
        self.assertIn("<spring-cloud.version>2026.0.1</spring-cloud.version>", (labs / "cloudapp" / "pom.xml").read_text(encoding="utf-8"))

    def test_b17_is_opt_in(self):
        self.assertEqual(lab.SOCKET_EXPERIMENTS, {"B17"})
        import subprocess, sys
        r = subprocess.run([sys.executable, str(ROOT / "docs" / "springboot" / "labs" / "run_lab.py"), "--run", "--output",
                            str(ROOT / "artifacts" / "runs" / "never-created-by-test"), "--only", "B17"], capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--allow-docker-socket", r.stderr)
        self.assertFalse((ROOT / "artifacts" / "runs" / "never-created-by-test").exists())
        dry = subprocess.run([sys.executable, str(ROOT / "docs" / "springboot" / "labs" / "run_lab.py")], capture_output=True, text=True)
        self.assertNotIn("B17:", dry.stdout)

    def test_only_testapp_mounts_the_docker_socket(self):
        self.assertEqual(set(lab.EXTRA_ARGS), {"testapp"})
        self.assertIn("/var/run/docker.sock:/var/run/docker.sock", lab.EXTRA_ARGS["testapp"])

    def test_programs_exist(self):
        src = ROOT / "docs" / "springboot" / "labs" / "bootapp" / "src" / "main" / "java" / "lab"
        for p in ["b1/LifecycleLab", "b2/ProxyLab", "b2fin/FinalApp", "b3/TxSelfLab", "b4/CycleLab", "b5/ScopeLab",
                  "b6/AutoConfigLab", "b7/ConfigLab", "b8/InjectLab"]:
            self.assertTrue((src / f"{p}.java").exists(), p)
            self.assertIn(p.replace("/", "."), lab.build_script() + "lab.b2fin.FinalApp")

    def test_webapp_programs_exist(self):
        src = ROOT / "docs" / "springboot" / "labs" / "webapp" / "src" / "main" / "java" / "lab"
        for p in ["b9/WebLab", "b10/SecurityLab", "b11/TxLab", "b12/CacheLab", "b13/OsivLab"]:
            self.assertTrue((src / f"{p}.java").exists(), p)
            self.assertIn(p.replace("/", "."), lab.web_script())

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
        # r4 predates the @Priority/@Fallback cases added after review r1 (they are in r9)
        self.assertEqual(failed, ["B8.parameter_name_beats_priority", "B8.priority_decides_without_name", "B8.fallback_bean_loses",
                                  "B8.fallback_loses_even_with_matching_name"])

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


class ReplayWebTests(unittest.TestCase):
    """B9-B13 (labs/webapp): the checks pass on r5, the run the S2 docs cite, and catch the failures they claim to detect."""

    def checks(self, r):
        return {"B9": lab.b9_checks(r["B9"])[1], "B10": lab.b10_checks(r["B10"])[1], "B11": lab.b11_checks(r["B11"])[1],
                "B12": lab.b12_checks(r["B12"])[1], "B13": lab.b13_checks(r["B13"], r["B13WARN"])[1]}

    def test_all_checks_pass_on_r5(self):
        r = raw("t12-lab-2026-12-28-r5")
        failed = [f"{k}.{c}" for k, v in self.checks(r).items() for c, ok in v.items() if not ok]
        self.assertEqual(failed, [])
        # r5 also reran B1-B8 with the same results as r4
        old = {"B1": lab.b1_checks(r["B1"])[1], "B4": lab.b4_checks(r["B4"])[1], "B7": lab.b7_checks(r["B7"])[1]}
        self.assertEqual([f"{k}.{c}" for k, v in old.items() for c, ok in v.items() if not ok], [])

    def test_b9_detects_validated_class_returning_400(self):
        r = raw("t12-lab-2026-12-28-r5")["B9"].replace("case=param_constraint_validated_class status=500", "case=param_constraint_validated_class status=400")
        self.assertFalse(lab.b9_checks(r)[1]["parameter_constraint_is_400_but_500_with_validated_class"])

    def test_b9_detects_threads_max_applied_with_virtual_threads(self):
        r = raw("t12-lab-2026-12-28-r5")["B9"]
        line = next(l for l in r.splitlines() if "case=max4_virtual" in l)
        r = r.replace(line, re.sub(r"elapsed_ms=\d+", "elapsed_ms=1210", line))
        self.assertFalse(lab.b9_checks(r)[1]["virtual_threads_ignore_threads_max"])

    def test_b10_detects_csrf_as_403(self):
        r = raw("t12-lab-2026-12-28-r5")["B10"].replace("basic_post_without_csrf=401", "basic_post_without_csrf=403")
        self.assertFalse(lab.b10_checks(r)[1]["csrf_rejects_post_as_401_when_error_dispatch_is_secured"])

    def test_b11_detects_after_commit_write_kept(self):
        r = raw("t12-lab-2026-12-28-r5")["B11"].replace("audit_plain_rows=0", "audit_plain_rows=1")
        self.assertFalse(lab.b11_checks(r)[1]["after_commit_write_lost_without_requires_new"])

    def test_b12_detects_bounded_cache(self):
        r = raw("t12-lab-2026-12-28-r5")["B12"].replace("entries_after_100000_keys=100000", "entries_after_100000_keys=10000")
        self.assertFalse(lab.b12_checks(r)[1]["default_manager_is_unbounded_concurrent_map"])

    def test_b13_detects_no_connection_held(self):
        r = raw("t12-lab-2026-12-28-r5")["B13"].replace("peak_active_connections=8", "peak_active_connections=1")
        self.assertFalse(lab.b13_checks(r, raw("t12-lab-2026-12-28-r5")["B13WARN"])[1]["open_in_view_holds_a_connection_per_request"])

    def test_r5_has_no_local_paths(self):
        text = (RUNS / "t12-lab-2026-12-28-r5" / "result.json").read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"[A-Za-z]:[/\\\\]+Users[/\\\\]", text))   # no Windows home directory


class ReplayAsyncAndTestTests(unittest.TestCase):
    """B14, B16, B17 on r6; B15 on r7 (r6 kept: the runner cut the cron line, one B15 check failed)."""

    def test_all_checks_pass(self):
        for run, keys in (("t12-lab-2026-12-29-r6", ("B14", "B16", "B17")), ("t12-lab-2026-12-29-r9", ("B15",))):
            r = raw(run)
            for k in keys:
                checks = getattr(lab, f"{k.lower()}_checks")(r[k])[1]
                self.assertTrue(checks and all(checks.values()), (run, k, [c for c, ok in checks.items() if not ok]))

    def test_r6_b15_failed_only_because_the_line_was_cut(self):
        checks = lab.b15_checks(raw("t12-lab-2026-12-29-r6")["B15"])[1]
        self.assertEqual([c for c, ok in checks.items() if not ok],
                         ["virtual_fixed_rate_overlaps_itself", "virtual_fixed_delay_still_starves", "cron_day31_skips_short_months"])

    def test_r7_b15_lacks_only_the_virtual_thread_cases(self):
        checks = lab.b15_checks(raw("t12-lab-2026-12-29-r7")["B15"])[1]
        self.assertEqual([c for c, ok in checks.items() if not ok], ["virtual_fixed_rate_overlaps_itself", "virtual_fixed_delay_still_starves"])

    def test_b14_detects_message_not_sent_after_rollback(self):
        r = raw("t12-lab-2026-12-29-r6")["B14"].replace("order_rows=0 messages_received=1", "order_rows=0 messages_received=0")
        self.assertFalse(lab.b14_checks(r)[1]["rolled_back_transaction_still_sent_message"])

    def test_b14_detects_broker_error_thrown_synchronously(self):
        r = raw("t12-lab-2026-12-29-r6")["B14"]
        r = re.sub(r"(B14 send_future \S+ \S+ returned_ms=\d+) thrown=none", r"\1 thrown=KafkaException/RecordTooLargeException", r)
        self.assertFalse(lab.b14_checks(r)[1]["broker_side_error_only_in_future"])

    def test_b15_detects_max_size_taking_effect(self):
        r = raw("t12-lab-2026-12-29-r7")["B15"].replace("mode=max16 tasks=40 task_ms=200 elapsed_ms=1001 rejected=0 max_concurrent=8",
                                                         "mode=max16 tasks=40 task_ms=200 elapsed_ms=501 rejected=0 max_concurrent=16")
        self.assertFalse(lab.b15_checks(r)[1]["max_size_alone_changes_nothing"])

    def test_b15_detects_shutdown_interrupting_by_default(self):
        r = raw("t12-lab-2026-12-29-r7")["B15"].replace("mode=default job_ms=3000 close_called_after_ms=500 close_ms=2500 job_outcome=completed",
                                                         "mode=default job_ms=3000 close_called_after_ms=500 close_ms=3 job_outcome=interrupted_after_ms_500")
        self.assertFalse(lab.b15_checks(r)[1]["close_waits_for_running_job"])

    def test_b16_detects_memory_repository_resuming(self):
        r = raw("t12-lab-2026-12-29-r6")["B16"].replace("run2_same_params_after_restart=COMPLETED_processed_100 rows_after_run2=150",
                                                         "run2_same_params_after_restart=COMPLETED_processed_50 rows_after_run2=100")
        self.assertFalse(lab.b16_checks(r)[1]["memory_repository_reprocesses_after_restart"])

    def test_b17_detects_random_port_rollback(self):
        r = raw("t12-lab-2026-12-29-r6")["B17"].replace("mode=random_port rows_in_next_test=1", "mode=random_port rows_in_next_test=0")
        self.assertFalse(lab.b17_checks(r)[1]["random_port_test_does_not_roll_back"])

    def test_b17_detects_same_answer_on_h2_and_sqlserver(self):
        r = raw("t12-lab-2026-12-29-r6")["B17"].replace("db=sqlserver upper_ALICE_found=1", "db=sqlserver upper_ALICE_found=0")
        self.assertFalse(lab.b17_checks(r)[1]["h2_and_sqlserver_answer_differently"])

    def test_r6_r7_have_no_local_paths(self):
        for run in ("t12-lab-2026-12-29-r6", "t12-lab-2026-12-29-r7"):
            text = (RUNS / run / "result.json").read_text(encoding="utf-8")
            self.assertIsNone(re.search(r"[A-Za-z]:[/\\]+Users[/\\]", text), run)


class ReplayProductionTests(unittest.TestCase):
    """B18-B21 on r8."""
    RUN = "t12-lab-2026-12-29-r8"

    def test_all_checks_pass_on_r8(self):
        r = raw(self.RUN)
        for k in ("B18", "B19", "B20", "B21"):
            checks = getattr(lab, f"{k.lower()}_checks")(r[k])[1]
            self.assertTrue(checks and all(checks.values()), (k, [c for c, ok in checks.items() if not ok]))

    def test_b18_detects_liveness_following_a_failing_check(self):
        r = raw(self.RUN)["B18"].replace("case=payment_down health=503:DOWN liveness=200:UP", "case=payment_down health=503:DOWN liveness=503:DOWN")
        self.assertFalse(lab.b18_checks(r)[1]["liveness_and_readiness_ignore_other_checks"])

    def test_b18_detects_plain_env_value_shown(self):
        r = raw(self.RUN)["B18"].replace("plain_value_visible=false", "plain_value_visible=true")
        self.assertFalse(lab.b18_checks(r)[1]["env_masks_every_value"])

    def test_b19_detects_inflight_request_cut_by_default(self):
        r = raw(self.RUN)["B19"].replace("mode=graceful_default inflight_request=200:done", "mode=graceful_default inflight_request=IOException(x)")
        self.assertFalse(lab.b19_checks(r)[1]["graceful_completes_inflight_request"])

    def test_b20_detects_cds_without_effect(self):
        r = raw(self.RUN)["B20"]
        r = re.sub(r"(mode=extracted_cds run=\d) wall_ms=\d+", r"\1 wall_ms=1800", r)
        self.assertFalse(lab.b20_checks(r)[1]["cds_starts_faster_than_extracted"])

    def test_b20_median_ignores_one_outlier(self):
        self.assertEqual(lab.median([1000, 1010, 5400, 990, 1005]), 1005)

    def test_b21_detects_record_properties_refreshed(self):
        r = raw(self.RUN)["B21"].replace("properties_javabean=bonjour properties_record=hello", "properties_javabean=bonjour properties_record=bonjour")
        self.assertFalse(lab.b21_checks(r)[1]["record_properties_stay_stale"])

    def test_b21_detects_dead_instance_skipped(self):
        r = raw(self.RUN)["B21"].replace("instance_B_stopped_6_calls=A:3,error_ClosedChannelException:3", "instance_B_stopped_6_calls=A:6")
        self.assertFalse(lab.b21_checks(r)[1]["stopped_instance_still_gets_traffic"])

    def test_r8_has_no_local_paths(self):
        text = (RUNS / self.RUN / "result.json").read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"[A-Za-z]:[/\\]+Users[/\\]", text))


class ReplayReviewR1Tests(unittest.TestCase):
    """B8, B15, B19 on r9 (cases added after review r1)."""
    RUN = "t12-lab-2026-12-29-r9"

    def test_all_checks_pass_on_r9(self):
        r = raw(self.RUN)
        results = {"B8": lab.b8_checks(r["B8"], r["B8NP"])[1], "B15": lab.b15_checks(r["B15"])[1], "B19": lab.b19_checks(r["B19"])[1]}
        failed = [f"{k}.{c}" for k, v in results.items() for c, ok in v.items() if not ok]
        # the @Fallback-versus-name case was added after recheck 1 (run r10)
        self.assertEqual(failed, ["B8.fallback_loses_even_with_matching_name"])

    def test_all_b8_checks_pass_on_r10(self):
        r = raw("t12-lab-2026-12-29-r10")
        checks = lab.b8_checks(r["B8"], r["B8NP"])[1]
        self.assertTrue(all(checks.values()), [c for c, ok in checks.items() if not ok])
        bad = r["B8"].replace("case=fallback_vs_parameter_name started=true got=email", "case=fallback_vs_parameter_name started=true got=sms_fallback")
        self.assertFalse(lab.b8_checks(bad, r["B8NP"])[1]["fallback_loses_even_with_matching_name"])
        text = (RUNS / "t12-lab-2026-12-29-r10" / "result.json").read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"[A-Za-z]:[/\\\\]+Users[/\\\\]", text))

    def test_b8_detects_priority_beating_the_name(self):
        r = raw(self.RUN)
        b8 = r["B8"].replace("case=priority_vs_parameter_name started=true got=sms_priority5", "case=priority_vs_parameter_name started=true got=email_priority1")
        self.assertFalse(lab.b8_checks(b8, r["B8NP"])[1]["parameter_name_beats_priority"])

    def test_b15_detects_virtual_fixed_rate_not_overlapping(self):
        r = re.sub(r"(trigger=fixedRate pool=virtual .*?) slow_max_concurrent=\d+", r"\1 slow_max_concurrent=1", raw(self.RUN)["B15"])
        self.assertFalse(lab.b15_checks(r)[1]["virtual_fixed_rate_overlaps_itself"])

    def test_b19_detects_phase_cut_at_the_wrong_time(self):
        r = raw(self.RUN)["B19"].replace("inflight_ended_ms_after_close_start=1002", "inflight_ended_ms_after_close_start=2")
        self.assertFalse(lab.b19_checks(r)[1]["phase_timeout_cuts_inflight_request"])

    def test_r9_has_no_local_paths(self):
        text = (RUNS / self.RUN / "result.json").read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"[A-Za-z]:[/\\]+Users[/\\]", text))
