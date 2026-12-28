#!/usr/bin/env python3
"""Spring Boot lab for the Spring Boot topic: measures container, proxy and startup behaviour the docs talk about.

One fresh container per Maven project (maven:3.9-eclipse-temurin-21, removed when it exits) builds it and runs each
program: labs/bootapp (B1-B8: Spring Boot 4.2.1, Spring Framework 7.1.1, H2 in memory) and labs/webapp (B9-B13: the
same plus Spring MVC on Tomcat 11, Spring Security 7.2, Spring Data JPA with Hibernate 7.4 and HikariCP 7.1, the cache
abstraction). The result records the raw output, the parsed values and `checks` (True = what the docs state was observed).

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
  B9  web layer: Tomcat's worker pool (16 concurrent slow requests, default pool, threads.max=4, virtual threads),
      error responses with Boot's default body and with ProblemDetail, @Validated on a controller, and the order in
      which a Filter, a HandlerInterceptor and a @RestControllerAdvice see an exception
  B10 Spring Security: Boot's defaults (generated password, 401, CSRF on POST, the filter chain), rule order,
      hasRole versus a bare authority, @PreAuthorize with and without @EnableMethodSecurity and through this,
      the SecurityContext in other threads, the default PasswordEncoder and BCrypt's 72-byte limit
  B11 transactions with JPA: rollback rules, a caught inner failure (REQUIRED, REQUIRES_NEW), REQUIRES_NEW running out
      of pool connections, @TransactionalEventListener after rollback and commit, HikariCP defaults
  B12 cache abstraction: Boot's default CacheManager (no size or time limit), self-invocation, cached null, a mutable
      cached value, two methods sharing a cache, @CacheEvict on a failing method, no @EnableCaching
  B13 open-in-view: a lazy collection read in a controller, connections held during slow requests, Boot's warning

Usage:
  python docs/springboot/labs/run_lab.py                       # dry run: print the plan
  python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<date>-r1 [--only B1,B9] [--docker-data D:/]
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
WEB_DIR = HERE / "webapp"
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


def web_script():
    return ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -40 /tmp/mvn.log; exit 3; }; "
            f"CP='{CP}'; echo @@WJAVA; java -version 2>&1 | head -1; "
            "echo @@WBOOT; ls target/dependency | grep -E '^(spring-boot|spring-webmvc|spring-security-web|spring-data-jpa|hibernate-core|HikariCP|tomcat-embed-core)-[0-9]' ; "
            "echo @@B9; java -cp \"$CP\" lab.b9.WebLab; "
            "echo @@B10; java -cp \"$CP\" lab.b10.SecurityLab; "
            "echo @@B11; java -cp \"$CP\" lab.b11.TxLab; "
            "echo @@B12; java -cp \"$CP\" lab.b12.CacheLab; "
            "echo @@B13; java -cp \"$CP\" lab.b13.OsivLab; "
            # Boot's own WARN lines at startup, with logging on for org.springframework.boot only
            "echo @@B13WARN; java -cp \"$CP\" lab.b13.OsivLab warn 2>&1 | grep -E ' WARN ' | cut -c1-400")


PROJECTS = {"bootapp": (APP_DIR, build_script, "JAVA", "BOOT"), "webapp": (WEB_DIR, web_script, "WJAVA", "WBOOT")}


def output(project="bootapp"):
    """Build one Maven project once per runner invocation and run every program in it (sections @@B1 ...)."""
    if project in _OUTPUT:
        return _OUTPUT[project]
    src, script, jtag, btag = PROJECTS[project]
    cmd = ["run", "--rm", *LIMITS, "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{src.as_posix()}:/src:ro", BUILD_IMAGE, "sh", "-c", script()]
    code, out, err = docker(cmd, 2400)
    parts = sections(out)
    _OUTPUT[project] = {"command": "docker " + " ".join(cmd), "exit": code, "parts": parts, "stderr": err[-3000:],
                        "java_version": parts.get(jtag, "").strip(), "artifacts": parts.get(btag, "").split(),
                        "image": image_digests((BUILD_IMAGE,)).get(BUILD_IMAGE, "")}
    return _OUTPUT[project]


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


def b9_checks(text):
    t, e, o = cases(text, "B9 threads"), {}, cases(text, "B9 order")
    for row in kv_space(text, "B9 errors"):
        e[f"{row.get('mode')}/{row.get('case')}"] = row
    st = lambda k: e.get(k, {}).get("status")
    boot_body = "error,path,status,timestamp"
    d, m4, v = t.get("default", {}), t.get("max4", {}), t.get("max4_virtual", {})
    return {"threads": t, "errors": e, "order": o}, {
        "tomcat_defaults_200_threads_100_queue_8192_connections": d.get("maxThreads") == 200 and d.get("acceptCount") == 100
                                                                   and d.get("maxConnections") == 8192 and d.get("minSpareThreads") == 10,
        "default_pool_serves_16_slow_requests_in_parallel": d.get("distinct_threads") == 16 and 0 < d.get("elapsed_ms", 0) < 900,
        "four_threads_queue_requests_in_waves": m4.get("distinct_threads") == 4 and m4.get("elapsed_ms", 0) >= 1100,
        "virtual_threads_ignore_threads_max": v.get("virtual") == "true" and v.get("executor") == "VirtualThreadExecutor" and 0 < v.get("elapsed_ms", 0) < 900,
        "default_error_body_has_no_detail": all(e.get(f"default/{c}", {}).get("keys") == boot_body for c in
                                                ("missing_param", "type_mismatch", "exception", "invalid_body", "malformed_json", "not_found"))
                                            and not any(r.get("leaks_message") == "true" for r in e.values()),
        "problemdetails_for_mvc_exceptions_only": e.get("problemdetails/missing_param", {}).get("type") == "application/problem+json"
                                                  and e.get("problemdetails/missing_param", {}).get("names_param") == "true"
                                                  and e.get("problemdetails/exception", {}).get("keys") == boot_body,
        "parameter_constraint_is_400_but_500_with_validated_class": st("default/param_constraint") == 400
                                                                    and st("default/param_constraint_validated_class") == 500
                                                                    and st("problemdetails/param_constraint_validated_class") == 500,
        "status_codes_400_500_404_409": st("default/missing_param") == 400 and st("default/invalid_body") == 400 and st("default/exception") == 500
                                        and st("default/not_found") == 404 and st("default/advice_handled") == 409,
        "handled_exception_invisible_to_interceptor_and_filter": o.get("conflict", {}).get("trace") ==
            "filter.before>interceptor.preHandle>controller>advice>interceptor.afterCompletion:ex=null>filter.after:status=409",
        "unhandled_exception_reaches_interceptor_then_filter": o.get("unhandled", {}).get("trace") ==
            "filter.before>interceptor.preHandle>controller>interceptor.afterCompletion:ex=UnhandledEx>filter.exception:ServletException/UnhandledEx"}


def b9():
    """Web layer: Tomcat pool, error responses, filter/interceptor/advice order."""
    d = output("webapp")
    c, checks = b9_checks(d["parts"].get("B9", ""))
    return {"cases": c, "checks": checks, "claim": "Tomcat serves at most threads.max requests at once (ignored with virtual threads); Boot's default "
            "error body hides the cause; @Validated on a controller turns a 400 into a 500", "build": meta(d)}


def b10_checks(text):
    d = (kv_space(text, "B10 defaults") or [{}])[0]
    f = (kv_space(text, "B10 filters") or [{}])[0]
    r, m = cases(text, "B10 rules"), cases(text, "B10 method")
    th = (kv_space(text, "B10 threads") or [{}])[0]
    pw = (kv_space(text, "B10 passwords") or [{}])[0]
    order = str(f.get("order", "")).split(",")
    idx = lambda n: order.index(n) if n in order else -1
    return {"defaults": d, "filters": f, "rules": r, "method": m, "threads": th, "passwords": pw}, {
        "default_generated_password_and_401_challenge": d.get("password_generated") == "true" and d.get("anonymous_get") == 401
                                                        and str(d.get("challenge", "")).startswith("Basic") and d.get("basic_get") == 200,
        "csrf_rejects_post_as_401_when_error_dispatch_is_secured": d.get("basic_post_without_csrf") == 401
                                                                   and r.get("SpecificFirst", {}).get("post_carol_without_csrf") == 401
                                                                   and r.get("ErrorOpen", {}).get("post_carol_without_csrf") == 403,
        "default_chain_16_filters_csrf_before_basic_authorization_last": f.get("count") == 16 and 0 <= idx("CsrfFilter") < idx("BasicAuthenticationFilter")
                                                                         and order[-1:] == ["AuthorizationFilter"],
        "first_matching_rule_wins": r.get("BroadFirst", {}).get("admin_public_anonymous") == 401 and r.get("SpecificFirst", {}).get("admin_public_anonymous") == 200,
        "rule_after_anyrequest_fails_startup": "after_anyRequest" in str(r.get("AnyRequestFirst", {}).get("message", "")),
        "hasrole_needs_role_prefix_403_vs_401": r.get("SpecificFirst", {}).get("admin_alice_role") == 200
                                                and r.get("SpecificFirst", {}).get("admin_bob_bare_authority") == 403
                                                and r.get("SpecificFirst", {}).get("admin_anonymous") == 401,
        "preauthorize_ignored_without_enable_method_security": m.get("NoMethodSecurity", {}).get("user_direct") == "secret",
        "preauthorize_enforced_but_not_through_this": m.get("WithMethodSecurity", {}).get("user_direct") == "AuthorizationDeniedException"
                                                      and m.get("WithMethodSecurity", {}).get("user_via_this") == "secret",
        "context_lost_in_other_threads_unless_delegating": th.get("caller") == "alice" and th.get("new_thread") == "null" and th.get("pool") == "null"
                                                           and th.get("delegating_executor") == "alice",
        "delegating_encoder_bcrypt_10_and_72_byte_limit": pw.get("prefix") == "{bcrypt}" and pw.get("bcrypt_header") == "$2a$10$"
                                                          and pw.get("same_input_same_hash") == "false" and pw.get("stored_without_prefix") == "IllegalArgumentException"
                                                          and str(pw.get("encode_73_bytes", "")).startswith("IllegalArgumentException")}


def b10():
    """Spring Security defaults, rules, method security, threads, passwords."""
    d = output("webapp")
    c, checks = b10_checks(d["parts"].get("B10", ""))
    return {"cases": c, "checks": checks, "claim": "the first matching rule wins; hasRole needs ROLE_; @PreAuthorize needs @EnableMethodSecurity and a call "
            "through the proxy; a missing CSRF token shows up as 401 while /error is secured", "build": meta(d)}


def b11_checks(text):
    h = (kv_space(text, "B11 hikari") or [{}])[0]
    rb, ns = cases(text, "B11 rollback"), cases(text, "B11 nested")
    ev = (kv_space(text, "B11 events") or [{}])[0]
    pool = {str(r.get("size")): r for r in kv_space(text, "B11 pool")}
    rl = (kv_space(text, "B11 required_listener") or [{}])[0]
    p2, p3 = pool.get("2", {}), pool.get("3", {})
    return {"hikari": h, "rollback": rb, "nested": ns, "events": ev, "pool": pool, "required_listener": rl}, {
        "hikari_defaults_10_connections_30s_timeout": h.get("maximumPoolSize") == 10 and h.get("minimumIdle") == 10 and h.get("connectionTimeout") == 30000
                                                      and h.get("maxLifetime") == 1800000,
        "unchecked_rolls_back_checked_commits": rb.get("unchecked", {}).get("rows_kept") == 0 and rb.get("checked", {}).get("rows_kept") == 1
                                                and rb.get("checked-rollbackfor", {}).get("rows_kept") == 0,
        "caught_inner_required_failure_rolls_back_everything": ns.get("inner_required_caught", {}).get("thrown") == "UnexpectedRollbackException"
                                                               and ns.get("inner_required_caught", {}).get("outer_rows") == 0,
        "caught_inner_requires_new_failure_keeps_outer": ns.get("inner_requires_new_caught", {}).get("thrown") == "ok"
                                                         and ns.get("inner_requires_new_caught", {}).get("outer_rows") == 1
                                                         and ns.get("inner_requires_new_caught", {}).get("inner_rows") == 0,
        "requires_new_exhausts_small_pool": p2.get("results") == ",".join(["CannotCreateTransactionException/SQLTransientConnectionException"] * 2) and p2.get("elapsed_ms", 0) >= 1000
                                            and p3.get("results") == "ok,ok",
        "after_commit_listener_skipped_on_rollback": ev.get("listener_calls_after_rollback") == 0 and ev.get("listener_calls_after_commit") == 1,
        "after_commit_write_lost_without_requires_new": ev.get("order_rows") == 1 and ev.get("audit_plain_rows") == 0 and ev.get("audit_requires_new_rows") == 1,
        "transactional_required_listener_fails_startup": rl.get("failed") == "IllegalStateException" and "REQUIRES_NEW" in str(rl.get("message", ""))}


def b11():
    """Transactions: rollback rules, propagation, pool, transactional events."""
    d = output("webapp")
    c, checks = b11_checks(d["parts"].get("B11", ""))
    return {"cases": c, "checks": checks, "claim": "a checked exception commits; a caught REQUIRED failure still rolls back the caller; REQUIRES_NEW "
            "needs a second connection; a write in an AFTER_COMMIT listener is lost without REQUIRES_NEW", "build": meta(d)}


def b12_checks(text):
    g = lambda pfx: (kv_space(text, pfx) or [{}])[0]
    mgr, bound, slf, nul, mut, shr, ev, no = (g("B12 manager"), g("B12 bound"), g("B12 self"), g("B12 null"), g("B12 mutable"),
                                              g("B12 shared_name"), g("B12 evict"), g("B12 no_enable"))
    return {"manager": mgr, "bound": bound, "self": slf, "null": nul, "mutable": mut, "shared_name": shr, "evict": ev, "no_enable": no}, {
        "default_manager_is_unbounded_concurrent_map": mgr.get("class") == "ConcurrentMapCacheManager" and bound.get("entries_after_100000_keys") == 100000,
        "self_invocation_bypasses_cache": slf.get("via_proxy_twice") == 1 and slf.get("via_this_twice") == 2,
        "null_is_cached_unless_excluded": nul.get("cached_null_twice") == 1 and nul.get("unless_null_twice") == 2,
        "cached_object_is_shared_and_mutable": mut.get("same_instance") == "true" and "added-by-caller" in str(mut.get("second_call", "")),
        "same_cache_and_key_collide_across_methods": shr.get("second_method") == "ClassCastException",
        "failed_method_does_not_evict_unless_before_invocation": ev.get("recomputed_after_failed_evict") == 0
                                                                 and ev.get("recomputed_after_before_invocation_evict") == 1,
        "no_enable_caching_no_cache": no.get("proxy") == "plain" and no.get("calls_twice") == 2}


def b12():
    """Cache abstraction with Boot's default provider."""
    d = output("webapp")
    c, checks = b12_checks(d["parts"].get("B12", ""))
    return {"cases": c, "checks": checks, "claim": "Boot's default cache has no size or time limit; self-invocation bypasses it; null and mutable values "
            "are cached as they are", "build": meta(d)}


def b13_checks(text, warn):
    c = cases(text, "B13 osiv")
    on, off = c.get("default", {}), c.get("open_in_view_false", {})
    return {"cases": c, "warnings": warn.strip().splitlines()}, {
        "open_in_view_default_lets_controller_read_lazy": on.get("lazy_status") == 200 and on.get("lazy_body") == "books=2",
        "without_open_in_view_lazy_read_fails": off.get("lazy_status") == 500,
        "open_in_view_holds_a_connection_per_request": on.get("peak_active_connections", 0) >= 6 and off.get("peak_active_connections", 99) <= 2,
        "boot_warns_about_the_default": "spring.jpa.open-in-view is enabled by default" in warn}


def b13():
    """Open-in-view."""
    d = output("webapp")
    c, checks = b13_checks(d["parts"].get("B13", ""), d["parts"].get("B13WARN", ""))
    return {"cases": c, "checks": checks, "claim": "open-in-view (on by default) keeps a connection for the whole request so a controller can read lazy data",
            "build": meta(d)}


def meta(d):
    return {"exit": d["exit"], "java_version": d["java_version"], "artifacts": d["artifacts"], "image": d["image"], "stderr": d["stderr"][-1500:],
            "command": d["command"]}


EXPERIMENTS = {"B1": b1, "B2": b2, "B3": b3, "B4": b4, "B5": b5, "B6": b6, "B7": b7, "B8": b8,
               "B9": b9, "B10": b10, "B11": b11, "B12": b12, "B13": b13}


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
    if _OUTPUT:
        result["raw_output"] = {k: v for d in _OUTPUT.values() for k, v in d["parts"].items()}
    # host paths are replaced by "<repo>" so a public repository does not record the local checkout location
    text = json.dumps(result, ensure_ascii=False, indent=1).replace(REPO.as_posix(), "<repo>").replace(str(REPO), "<repo>")
    (out / "result.json").write_text(text, encoding="utf-8", newline="\n")
    failed = [f"{k}.{c}" for k, v in result["experiments"].items() for c, ok in (v.get("checks") or {}).items() if not ok]
    errors = [k for k, v in result["experiments"].items() if "error" in v]
    print("checks failed:", failed or "none", "| errors:", errors or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
