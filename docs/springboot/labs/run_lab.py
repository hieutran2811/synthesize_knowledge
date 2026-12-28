#!/usr/bin/env python3
"""Spring Boot lab for the Spring Boot topic: measures container, proxy and startup behaviour the docs talk about.

One fresh container (maven:3.9-eclipse-temurin-21, removed when it exits) builds labs/bootapp, a Maven project on
Spring Boot 4.2.1 (Spring Framework 7.1.1, H2 in memory), and runs each program. The result records the raw output,
the parsed values and `checks` (True = what the docs state was observed).

  B1  bean lifecycle: callback order for one bean (injection, Aware, BeanPostProcessors, init), application events,
      runners, SmartLifecycle and shutdown order (destroy callbacks, inferred close(), dependencies last)
  B2  proxies: CGLIB by default, JDK proxy with spring.aop.proxy-target-class=false, which methods @Transactional
      really intercepts (public, protected, package-private, final, self-call), a final class
  B3  self-invocation with a real transaction manager: REQUIRES_NEW through this, a self proxy, another bean, AopContext
  B4  circular dependencies: constructor and field cycles with allow-circular-references false/true, @Lazy,
      a proxied (@Transactional) and an @Async bean in a cycle
  B5  scopes: a prototype injected into a singleton, ObjectProvider, a prototype scoped proxy, destroy of prototypes
  B6  auto-configuration: candidates on the classpath, condition report, backing off for a user DataSource,
      exclusion, lazy initialization (beans created, where a failing bean fails)
  B7  externalized configuration: which layer wins (classpath, profile, file next to the app, env, -D, --arg),
      relaxed binding from environment variables, Duration units, failing validation and a missing @Value
  B8  injection by type: two candidates, parameter name (with and without javac -parameters), @Primary,
      @Qualifier, List and Map order

Usage:
  python docs/springboot/labs/run_lab.py                       # dry run: print the plan
  python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<date>-r1 [--only B1,B2] [--docker-data D:/]
"""

import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
APP_DIR = HERE / "bootapp"
BUILD_IMAGE = "maven:3.9-eclipse-temurin-21"
M2_VOLUME = "sk-java-lab-m2"        # shared with the Java topic labs (same Spring Boot 4.2.1 artifacts)
LIMITS = ["--cpus=4", "--memory=4g"]
CP = "/tmp/app/target/classes:/tmp/app/target/dependency/*"
_OUTPUT = {}

# B7 layers: (label, env assignments, JVM flags, program args, run in /tmp/w where a file application.properties exists)
B7_CASES = [
    ("defaults", "", "", "", False),
    ("layers:classpath", "", "", "", False),
    ("layers:classpath_profile", "", "", "--spring.profiles.active=prod", False),
    ("layers:file", "", "", "", True),
    ("layers:file_vs_classpath_profile", "", "", "--spring.profiles.active=prod", True),
    ("layers:env", "LAB_SOURCE=env", "", "", True),
    ("layers:sysprop", "LAB_SOURCE=env", "-Dlab.source=sysprop", "", True),
    ("layers:cli", "LAB_SOURCE=env", "-Dlab.source=sysprop", "--lab.source=cli", True),
    ("relaxed:no_dash", "LAB_RETRY_MAXATTEMPTS=7", "", "", False),
    ("relaxed:dash_as_underscore", "LAB_RETRY_MAX_ATTEMPTS=9", "", "", False),
    ("invalid", "", "", "--lab.retry.max-attempts=0", False),
    ("missing_value", "", "", "", False),
]


def docker(args, timeout=900):
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    p = subprocess.run(["docker"] + args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env)
    return p.returncode, p.stdout, p.stderr


def kv_space(text, prefix):
    """'prefix a=1 b=x ...' lines -> list of dicts; a repeated key gets _2, _3."""
    rows = []
    for line in text.splitlines():
        if not line.startswith(prefix + " "):
            continue
        row = {}
        for tok in line[len(prefix) + 1:].split():
            if "=" not in tok:
                continue
            k, v = tok.split("=", 1)
            n, key = 2, k
            while key in row:
                key, n = f"{k}_{n}", n + 1
            row[key] = int(v) if re.fullmatch(r"-?\d+", v) else v
        rows.append(row)
    return rows


def cases(text, prefix):
    """Rows keyed by case (plus allow_circular when present)."""
    out = {}
    for row in kv_space(text, prefix):
        key = row.get("case", "")
        if "allow_circular" in row:
            key += f"/{row['allow_circular']}"
        out[key] = row
    return out


def sections(out):
    parts = {}
    for chunk in out.split("@@")[1:]:
        tag, _, body = chunk.partition("\n")
        parts[tag.strip()] = body
    return parts


def build_script():
    b7 = []
    for label, env, jvm, args, in_w in B7_CASES:
        b7.append(f"(cd {'/tmp/w' if in_w else '/tmp/app'} && {env} java {jvm} -cp \"$CP\" lab.b7.ConfigLab {label} {args})".replace("  ", " "))
    return ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -40 /tmp/mvn.log; exit 3; }; "
            f"CP='{CP}'; echo @@JAVA; java -version 2>&1 | head -1; "
            "echo @@BOOT; ls target/dependency | grep -E '^(spring-boot|spring-core|spring-context|spring-aop|spring-tx)-[0-9]' ; "
            "echo @@B1; java -cp \"$CP\" lab.b1.LifecycleLab; "
            "echo @@B2; java -cp \"$CP\" lab.b2.ProxyLab; "
            "echo @@B3; java -cp \"$CP\" lab.b3.TxSelfLab; "
            "echo @@B4; java -cp \"$CP\" lab.b4.CycleLab; "
            # plain Spring in its own JVM, with Logback's default console output, to keep the INFO line the container logs
            "java -cp \"$CP\" lab.b4.CycleLab plain 2>&1 | grep -E '^B4 |skipping it in mainline thread' | cut -c1-400; "
            "echo @@B5; java -cp \"$CP\" lab.b5.ScopeLab; "
            "echo @@B6; java -cp \"$CP\" lab.b6.AutoConfigLab; "
            "echo @@B7; mkdir -p /tmp/w && echo 'lab.source=file:./application.properties' > /tmp/w/application.properties; "
            + "; ".join(b7) + "; "
            "echo @@B8; java -cp \"$CP\" lab.b8.InjectLab; "
            # the same B8 program compiled by plain javac, without the -parameters flag spring-boot-starter-parent adds
            "echo @@B8NP; mkdir -p /tmp/np && javac -nowarn -cp \"$CP\" -d /tmp/np src/main/java/lab/Lab.java src/main/java/lab/b8/InjectLab.java "
            "&& java -cp \"/tmp/np:$CP\" lab.b8.InjectLab")


def output():
    """Build bootapp once per runner invocation and run every program (sections @@B1 ... @@B8NP)."""
    if "result" in _OUTPUT:
        return _OUTPUT["result"]
    cmd = ["run", "--rm", *LIMITS, "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{APP_DIR.as_posix()}:/src:ro", BUILD_IMAGE, "sh", "-c", build_script()]
    code, out, err = docker(cmd, 2400)
    parts = sections(out)
    _OUTPUT["result"] = {"command": "docker " + " ".join(cmd), "exit": code, "parts": parts, "stderr": err[-3000:],
                         "java_version": parts.get("JAVA", "").strip(), "artifacts": parts.get("BOOT", "").split(),
                         "image": image_digests((BUILD_IMAGE,)).get(BUILD_IMAGE, "")}
    return _OUTPUT["result"]


def steps_b1(text):
    return [r["step"] if "step" in r else "" for r in kv_space(text, "B1")]


def b1_checks(text):
    raw = [line.split(" step=", 1)[1] for line in text.splitlines() if line.startswith("B1 seq=") and " step=" in line]
    pos = {s.split(" ")[0]: i for i, s in enumerate(raw)}
    order = lambda *names: all(n in pos for n in names) and [pos[n] for n in names] == sorted(pos[n] for n in names)
    return raw, {
        "injection_before_aware_before_init": order("engine.constructor", "engine.@Autowired-setter", "engine.setBeanName",
                                                    "engine.setBeanFactory", "engine.setApplicationContext"),
        "custom_bpp_before_runs_before_postconstruct": order("priorityBpp.before", "plainBpp.before", "engine.@PostConstruct"),
        "init_callbacks_postconstruct_then_afterpropertiesset_then_initmethod": order("engine.@PostConstruct", "engine.afterPropertiesSet", "engine.initMethod"),
        "proxy_created_after_init_between_priority_and_plain_bpp": "priorityBpp.after aopProxy=false" in raw and "plainBpp.after aopProxy=true" in raw,
        "refresh_then_started_then_runners_then_ready": order("smartInitializingSingleton", "smartLifecycle.start", "event:ContextRefreshedEvent",
                                                             "event:ApplicationStartedEvent", "applicationRunner(order1)",
                                                             "commandLineRunner(order2)", "event:ApplicationReadyEvent", "main:run-returned"),
        "shutdown_order_lifecycle_stop_then_destroy_dependency_last": order("event:ContextClosedEvent", "smartLifecycle.stop", "engine.@PreDestroy",
                                                                           "engine.DisposableBean.destroy", "engine.destroyMethod", "dep.@PreDestroy"),
        "inferred_close_called": "closer.close(inferred)" in raw}


def b1():
    """Bean lifecycle and application events."""
    d = output()
    text = d["parts"].get("B1", "")
    raw, checks = b1_checks(text)
    return {"steps": raw, "checks": checks, "claim": "injection, then Aware, then BeanPostProcessor before-init (custom ones before @PostConstruct), "
            "init callbacks, after-init (proxy); runners run between ApplicationStartedEvent and ApplicationReadyEvent", "build": meta(d)}


def b2_checks(text):
    c = cases(text, "B2")
    d, j, f = c.get("default", {}), c.get("proxy_target_class_false", {}), c.get("final_class", {})
    return c, {
        "cglib_by_default_even_with_interface": d.get("payment_kind") == "cglib" and d.get("get_payment_by_class") == "ok",
        "jdk_proxy_when_disabled_and_class_lookup_fails": j.get("payment_kind") == "jdk" and j.get("get_payment_by_class") == "NoSuchBeanDefinitionException"
                                                          and j.get("report_kind") == "cglib",
        "public_protected_package_private_intercepted": all(x.get(k) == "active:true" for x in (d, j)
                                                            for k in ("public_tx", "protected_from_other_bean", "package_private_from_other_bean")),
        "final_method_not_intercepted_and_fields_null": d.get("final_method") == "active:false,helper_null:true",
        "self_call_not_intercepted": d.get("self_call_this") == "active:false",
        "final_class_fails_at_startup": f.get("failed") == "IllegalArgumentException" and "final" in str(f.get("message"))}


def b2():
    """Proxy kinds and what @Transactional intercepts."""
    d = output()
    c, checks = b2_checks(d["parts"].get("B2", ""))
    return {"cases": c, "checks": checks, "claim": "Spring Boot proxies with CGLIB by default; a final method or a self-call is not intercepted", "build": meta(d)}


def b3_checks(text):
    c = cases(text, "B3")
    d, e = c.get("default", {}), c.get("expose_proxy", {})
    return c, {
        "this_call_stays_in_outer_transaction": d.get("this_call") == "viaThis->viaThis",
        "self_proxy_and_other_bean_start_new_transaction": d.get("self_proxy") == "viaSelfProxy->inner" and d.get("other_bean") == "viaOtherBean->inner",
        "aop_context_needs_expose_proxy": d.get("aop_context") == "viaAopContext->IllegalStateException" and e.get("aop_context") == "viaAopContext->inner",
        "no_transaction_when_outer_has_none": d.get("outside_tx_this_call_active") == "false"}


def b3():
    """Self-invocation with REQUIRES_NEW."""
    d = output()
    c, checks = b3_checks(d["parts"].get("B3", ""))
    return {"cases": c, "checks": checks, "claim": "a REQUIRES_NEW method called through this joins the caller's transaction", "build": meta(d)}


def b4_checks(text):
    c = cases(text, "B4")
    a_first, b_first = c.get("field_cycle_async_a_first/true", {}), c.get("field_cycle_async_b_first/true", {})
    return c, {
        "constructor_cycle_fails_even_when_allowed": all(c.get(f"constructor_cycle/{x}", {}).get("failed") == "BeanCurrentlyInCreationException"
                                                         for x in ("false", "true")),
        "field_cycle_fails_by_default_works_when_allowed": c.get("field_cycle/false", {}).get("failed") == "BeanCurrentlyInCreationException"
                                                           and c.get("field_cycle/true", {}).get("started") == "true",
        "lazy_parameter_breaks_cycle_with_a_proxy": c.get("constructor_cycle_lazy_param/false", {}).get("injected_kind") == "cglib",
        "transactional_bean_in_cycle_gets_early_proxy": c.get("field_cycle_transactional/true", {}).get("b_sees_kind") == "cglib",
        "async_cycle_result_recorded": bool(a_first) and bool(b_first),
        "plain_spring_async_cycle_starts_after_creating_the_bean_twice": c.get("plain_spring_field_cycle_async/true", {}).get("aa_instances") == 2
                                                                         and c.get("plain_spring_field_cycle_async/true", {}).get("aa_destroyed_at_close") == 1,
        "first_failure_logged_as_other_thread": "skipping it in mainline thread" in text}


def b4():
    """Circular dependencies."""
    d = output()
    c, checks = b4_checks(d["parts"].get("B4", ""))
    return {"cases": c, "checks": checks, "claim": "Spring Boot forbids circular references by default; constructor cycles never resolve", "build": meta(d)}


def b5_checks(text):
    r = (kv_space(text, "B5") or [{}])[0]
    return r, {
        "prototype_in_singleton_is_one_instance": r.get("injected_same_each_time") == "true",
        "object_provider_gives_new_instance": r.get("provider_new_each_call") == "true",
        "scoped_proxy_new_instance_per_call": r.get("scoped_proxy_size_after_add") == 0 and r.get("scoped_proxy_instances_for_add") == 1
                                               and r.get("scoped_proxy_instances_for_size") == 1,
        "prototype_destroy_never_called": r.get("prototypes_destroyed_at_close") == 0 and r.get("prototypes_created", 0) > 0}


def b5():
    """Scopes."""
    d = output()
    r, checks = b5_checks(d["parts"].get("B5", ""))
    return {"values": r, "checks": checks, "claim": "a prototype injected into a singleton is created once; the container never destroys prototypes", "build": meta(d)}


def b6_checks(text):
    c = cases(text, "B6")
    boot, user, excl = c.get("boot_datasource", {}), c.get("user_datasource", {}), c.get("excluded", {})
    return c, {
        "boot_creates_hikari": boot.get("datasource_class") == "HikariDataSource" and boot.get("pooled_config") == "matched",
        "user_bean_makes_boot_back_off": user.get("datasource_class") == "DriverManagerDataSource" and str(user.get("pooled_config", "")).startswith("not_matched"),
        "exclusion_removes_datasource": excl.get("datasource_beans") == 0 and excl.get("exclusions") == 1,
        "many_conditions_do_not_match": boot.get("not_matched", 0) > 10,
        "lazy_creates_only_requested_beans": c.get("lazy_false", {}).get("created_at_startup") == 300 and c.get("lazy_true", {}).get("created_at_startup") == 0
                                             and c.get("lazy_true", {}).get("created_after_one_getBean") == 1,
        "lazy_moves_failure_to_first_use": c.get("broken_bean_lazy_false", {}).get("failed") == "IllegalStateException"
                                           and c.get("broken_bean_lazy_true", {}).get("first_use") == "BeanCreationException"}


def b6():
    """Auto-configuration and lazy initialization."""
    d = output()
    c, checks = b6_checks(d["parts"].get("B6", ""))
    return {"cases": c, "checks": checks, "claim": "auto-configuration backs off for a user bean; lazy initialization moves bean failures from startup to first use", "build": meta(d)}


def b7_checks(text):
    c = cases(text, "B7")
    src = lambda k: c.get(k, {}).get("lab.source")
    return c, {
        "default_properties_lose_to_application_properties": src("defaults") == "classpath:application.properties",
        "classpath_then_profile": src("layers:classpath") == "classpath:application.properties"
                                  and src("layers:classpath_profile") == "classpath:application-prod.properties",
        "file_next_to_app_beats_classpath_profile_file": src("layers:file") == "file:./application.properties"
                                                         and src("layers:file_vs_classpath_profile") == "file:./application.properties",
        "env_then_sysprop_then_cli": src("layers:env") == "env" and src("layers:sysprop") == "sysprop" and src("layers:cli") == "cli",
        "duration_without_unit_is_milliseconds": c.get("layers:classpath", {}).get("timeout") == "PT0.01S"
                                                 and c.get("layers:classpath", {}).get("timeout_seconds") == "PT10S",
        "relaxed_binding_env_without_dash": c.get("relaxed:no_dash", {}).get("max_attempts") == 7,
        "relaxed_dash_as_underscore_also_binds": c.get("relaxed:dash_as_underscore", {}).get("max_attempts") == 9,
        "invalid_value_fails_startup": "Bind" in str(c.get("invalid", {}).get("failed", "")) or "Bind" in str(c.get("invalid", {}).get("top", "")),
        "missing_value_fails_startup": "Placeholder" in str(c.get("missing_value", {}).get("failed", ""))}


def b7():
    """Externalized configuration."""
    d = output()
    c, checks = b7_checks(d["parts"].get("B7", ""))
    return {"cases": c, "checks": checks, "claim": "a properties file next to the application beats a profile file inside the jar; "
            "env < -D < --arg; a Duration without a unit is milliseconds", "build": meta(d)}


def b8_checks(text, text_np):
    c, n = cases(text, "B8"), cases(text_np, "B8")
    return {"with_parameters": c, "without_parameters": n}, {
        "maven_build_keeps_parameter_names": c.get("compiler", {}).get("parameter_names_present") == "true",
        "two_candidates_fail": c.get("by_type_only", {}).get("failed") == "NoUniqueBeanDefinitionException",
        "parameter_name_selects_bean": c.get("by_parameter_name", {}).get("got") == "sms",
        "without_parameters_flag_name_match_fails": n.get("compiler", {}).get("parameter_names_present") == "false"
                                                     and n.get("by_parameter_name", {}).get("failed") == "NoUniqueBeanDefinitionException",
        "primary_and_qualifier": c.get("primary", {}).get("got") == "primary_email" and c.get("qualifier", {}).get("got") == "sms",
        "list_follows_order_map_keys_are_names": c.get("collections", {}).get("got") == "list:sms,email;map_keys:emailNotifier,smsNotifier"}


def b8():
    """Injection by type, name, @Primary, @Qualifier."""
    d = output()
    c, checks = b8_checks(d["parts"].get("B8", ""), d["parts"].get("B8NP", ""))
    return {"cases": c, "checks": checks, "claim": "with two candidates Spring falls back to the parameter name, which exists only when compiled with -parameters",
            "build": meta(d)}


def meta(d):
    return {"exit": d["exit"], "java_version": d["java_version"], "artifacts": d["artifacts"], "image": d["image"], "stderr": d["stderr"][-1500:],
            "command": d["command"]}


EXPERIMENTS = {"B1": b1, "B2": b2, "B3": b3, "B4": b4, "B5": b5, "B6": b6, "B7": b7, "B8": b8}


def image_digests(images):
    """repo:tag -> digest (`docker image inspect <tag>` fails on this Docker Desktop image store)."""
    listing = docker(["images", "--digests", "--format", "{{.Repository}}:{{.Tag}} {{.Digest}}"])[1]
    found = dict(line.split(" ", 1) for line in listing.splitlines() if " " in line)
    return {img: found.get(img, "").strip() for img in images}


def free_gb(path):
    try:
        return shutil.disk_usage(path).free / 1e9
    except OSError:
        return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", action="store_true")
    ap.add_argument("--output")
    ap.add_argument("--only", default=",".join(EXPERIMENTS))
    ap.add_argument("--docker-data", action="append", default=[], help="extra path to check for free space (Docker data disk)")
    a = ap.parse_args()
    only = [x.strip() for x in a.only.split(",") if x.strip()]
    if not a.run:
        print("Plan (dry run):")
        for k in only:
            print(f"  {k}: {EXPERIMENTS[k].__doc__}")
        print("Image:", BUILD_IMAGE, "| limits:", " ".join(LIMITS))
        return 0
    if not a.output:
        ap.error("--output is required with --run")
    out = Path(a.output)
    if out.exists():
        ap.error(f"{out} exists: use a new run id (never overwrite a run)")
    low = [p for p in [str(Path.home())] + a.docker_data if (free_gb(p) or 99) < 5]
    if low:
        ap.error("less than 5 GB free on: " + ", ".join(low))
    out.mkdir(parents=True)
    env = {"date": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
           "docker": docker(["version", "--format", "{{.Server.Version}}"])[1].strip(),
           "host_cpus": os.cpu_count(), "limits": LIMITS}
    result = {"environment": env, "experiments": {}}
    for k in only:
        print(f"running {k} ...", flush=True)
        try:
            result["experiments"][k] = EXPERIMENTS[k]()
        except Exception as e:      # keep the other experiments
            result["experiments"][k] = {"error": repr(e)}
    if "result" in _OUTPUT:
        result["raw_output"] = _OUTPUT["result"]["parts"]
    # host paths are replaced by "<repo>" so a public repository does not record the local checkout location
    text = json.dumps(result, ensure_ascii=False, indent=1).replace(REPO.as_posix(), "<repo>").replace(str(REPO), "<repo>")
    (out / "result.json").write_text(text, encoding="utf-8", newline="\n")
    failed = [f"{k}.{c}" for k, v in result["experiments"].items() for c, ok in (v.get("checks") or {}).items() if not ok]
    errors = [k for k, v in result["experiments"].items() if "error" in v]
    print("checks failed:", failed or "none", "| errors:", errors or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
