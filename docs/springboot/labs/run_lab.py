#!/usr/bin/env python3
"""Spring Boot lab for the Spring Boot topic: measures container, proxy and startup behaviour the docs talk about.

One fresh container per Maven project (maven:3.9-eclipse-temurin-21, removed when it exits) builds it and runs each
program: labs/bootapp (B1-B8: Spring Boot 4.2.1, Spring Framework 7.1.1, H2 in memory), labs/webapp (B9-B13: the
same plus Spring MVC on Tomcat 11, Spring Security 7.2, Spring Data JPA with Hibernate 7.4 and HikariCP 7.1, the cache
abstraction), labs/asyncapp (B14-B16: Spring Kafka 4.2 on an embedded Kafka 4.4 KRaft broker inside the lab JVM,
scheduling and @Async, ShedLock 7.13, Spring Batch 6.1), labs/testapp (B17: `mvn test` with JUnit 6.1, Mockito 5.24
and Testcontainers 2.0.5), labs/prodapp (B18-B20: Actuator, Micrometer 1.18 with Prometheus, graceful shutdown, the
repackaged jar) and labs/cloudapp (B21: Spring Cloud 2026.0.1). B17 mounts the Docker socket into its build container so that Testcontainers can start a
SQL Server 2022 container next to it (and Testcontainers' own Ryuk container, which removes it afterwards): that
container can control the local Docker engine, so B17 is opt-in: it is left out of the default list and runs only with
--allow-docker-socket. The result
records the raw output, the parsed values and `checks` (True = what the docs state was observed).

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
      @Qualifier, List and Map order, @Priority against the parameter name, @Priority alone, @Fallback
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
  B14 Spring Kafka: what Boot configures, KafkaTemplate.send() failing synchronously (producer-side checks, no broker:
      blocks for max.block.ms) or only in the future (broker-side), a DB transaction that rolls back after send(),
      an outbox with a poller (and a poller that fails after sending), retries repeating a committed side effect and
      an idempotent consumer, listener concurrency above the partition count
  B15 scheduling and @Async: Boot's scheduler (1 thread) and executor (8 threads, unbounded queue), a slow job delaying
      the others (1 and 2 threads, and virtual threads with fixedRate and with fixedDelay), fixedRate overlap with and
      without @Async, a job that throws, max-size without a bounded queue,
      rejection, virtual threads, exceptions from @Async methods, cron parsing and time zones, context close during a
      run, two instances on one database without a lock, with ShedLock and with a too short lockAtMostFor
  B16 Spring Batch: a CSV import failing on line 57, restarted after a "process restart" with the JDBC and with the
      in-memory job repository, a completed job started again, Boot running the job on startup
  B17 tests (Maven Surefire): context cache hits and misses, @Transactional with MockMvc and with RANDOM_PORT, lazy
      loading inside @DataJpaTest and outside a transaction, @WebMvcTest without and with @MockitoBean, the database
      @DataJpaTest really uses, the same repository query on H2 and on SQL Server (Testcontainers, @ServiceConnection)
  B18 Actuator: what is exposed by default, health components, a failing custom check versus the liveness and readiness
      groups, /actuator/env masking, Prometheus output (URI template tag, histogram buckets, a high-cardinality tag)
  B19 graceful shutdown: a 2-second request in flight when the context closes (graceful default, immediate, graceful
      with a 1-second phase), a new request during shutdown, readiness state changes
  B20 the executable jar: layers and their sizes, startup time of the fat jar, the extracted jar and the extracted jar
      with a CDS archive (Java 21), classes loaded from the shared archive
  B21 Spring Cloud: /actuator/refresh and @Value, @RefreshScope, @ConfigurationProperties (JavaBean and record);
      a @LoadBalanced RestClient over two instances when one stops

Usage:
  python docs/springboot/labs/run_lab.py                       # dry run: print the plan
  python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<date>-r1 [--only B1,B9] [--docker-data D:/]
  python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<date>-r2 --only B17 --allow-docker-socket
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
ASYNC_DIR = HERE / "asyncapp"
TEST_DIR = HERE / "testapp"
PROD_DIR = HERE / "prodapp"
CLOUD_DIR = HERE / "cloudapp"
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


def async_script():
    return ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -40 /tmp/mvn.log; exit 3; }; "
            f"CP='{CP}'; echo @@AJAVA; java -version 2>&1 | head -1; "
            "echo @@ABOOT; ls target/dependency | grep -E '^(spring-boot|spring-kafka|kafka-clients|kafka_2.13|spring-batch-core|shedlock-spring|spring-context)-[0-9]' ; "
            # B14 prints the producer listener's ERROR lines too (only that logger is switched on)
            "echo @@B14; java -cp \"$CP\" lab.b14.MessagingLab 2>&1 | grep -E '^B14 |LoggingProducerListener|RecordTooLargeException' | cut -c1-400; "
            "echo @@B15; java -cp \"$CP\" lab.b15.TaskLab 2>&1 | grep -E '^B15 |SimpleAsyncUncaughtExceptionHandler|IllegalStateException: void' | cut -c1-900; "
            "echo @@B16; java -cp \"$CP\" lab.b16.BatchLab 2>&1 | grep -E '^B16 ' | cut -c1-600")


def test_script():
    return ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B dependency:list -DincludeScope=test -DoutputFile=/tmp/deps.txt >/tmp/deps.log 2>&1; "
            "start=$(date +%s); mvn -B test >/tmp/mvn.log 2>&1; code=$?; "
            "echo @@TJAVA; java -version 2>&1 | head -1; "
            "echo @@TBOOT; grep -oE '(spring-boot-test|spring-test|junit-jupiter-api|mockito-core|testcontainers|testcontainers-mssqlserver|mssql-jdbc|spring-boot):jar:[^:]+' /tmp/deps.txt | sort -u; "
            "echo @@B17; echo \"B17RUN mvn_exit=$code seconds=$(( $(date +%s) - start ))\"; "
            "cat target/surefire-reports/*-output.txt 2>/dev/null | grep -E '^B17'; "
            "for f in target/surefire-reports/TEST-*.xml; do "
            "  n=$(grep -oE '<testsuite [^>]*' $f | grep -oE ' name=\"[^\"]+' | head -1 | sed 's/.*\"app\\.//'); "
            "  a=$(grep -oE '<testsuite [^>]*' $f | grep -oE '(tests|errors|failures|time)=\"[^\"]+' | tr -d '\"' | tr '\\n' ' '); "
            "  echo \"B17XML class=$n $a\"; done; "
            "for f in target/surefire-reports/app.*.txt; do grep -h 'Caused by' $f | tail -1 | cut -c1-220 | sed \"s|^|B17CAUSE $(basename $f .txt | sed 's/app.//') |\"; done; "
            "grep -E 'Tests run:.*Fail' /tmp/mvn.log | tail -1")


def prod_script():
    # spring.context.exit=onRefresh stops the JVM right after the context refresh (before "Started ..." is logged):
    # wall time of the whole process, and whether the web context finished initializing
    start = ("st(){ s=$(date +%s%N); java $2 -Dspring.context.exit=onRefresh -jar $1 --server.port=0 >/tmp/st.log 2>&1; c=$?; e=$(date +%s%N); "
             "echo \"wall_ms=$(( (e - s) / 1000000 )) exit=$c context_ready=$(grep -c 'initialization completed' /tmp/st.log) "
             "archive_unusable=$(grep -c 'Unable to use shared archive' /tmp/st.log)\"; }; ")
    shared = ("sh_count(){ java $2 -Xlog:class+load:file=/tmp/cl.txt -Dspring.context.exit=onRefresh -jar $1 --server.port=0 >/dev/null 2>&1; "
              "echo \"loaded=$(grep -c 'source:' /tmp/cl.txt) shared=$(grep -c 'shared objects file' /tmp/cl.txt)\"; }; ")
    return ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -40 /tmp/mvn.log; exit 3; }; "
            f"CP='{CP}'; echo @@PJAVA; java -version 2>&1 | head -1; "
            "echo @@PBOOT; ls target/dependency | grep -E '^(spring-boot|spring-boot-actuator|spring-boot-health|micrometer-core|micrometer-registry-prometheus|tomcat-embed-core)-[0-9]' ; "
            "echo @@B18; java -cp \"$CP\" lab.b18.ActuatorLab 2>&1 | grep -E '^B18 ' | cut -c1-600; "
            "echo @@B19; java -cp \"$CP\" lab.b19.GracefulLab 2>&1 | grep -E '^B19 ' | cut -c1-900; "
            "echo @@B20; J=/tmp/app/target/prodapp-1.jar; echo \"B20 jar bytes=$(stat -c %s $J)\"; "
            "echo \"B20 layers names=$(java -Djarmode=tools -jar $J list-layers | tr '\\n' ',' | sed 's/,$//')\"; "
            "java -Djarmode=tools -jar $J extract --layers --launcher --destination /tmp/layers >/dev/null 2>&1; "
            "for d in /tmp/layers/*; do echo \"B20 layer name=$(basename $d) kb=$(du -sk $d | cut -f1)\"; done; "
            "java -Djarmode=tools -jar $J extract --destination /tmp/ex >/dev/null 2>&1; "
            + start + shared +
            "for i in 1 2 3 4 5; do echo \"B20 startup mode=fat_jar run=$i $(st $J)\"; done; "
            "cd /tmp/ex; for i in 1 2 3 4 5; do echo \"B20 startup mode=extracted run=$i $(st prodapp-1.jar)\"; done; "
            "java -XX:ArchiveClassesAtExit=app.jsa -Dspring.context.exit=onRefresh -jar prodapp-1.jar --server.port=0 >/dev/null 2>&1; "
            "echo \"B20 cds archive_bytes=$(stat -c %s app.jsa)\"; "
            "for i in 1 2 3 4 5; do echo \"B20 startup mode=extracted_cds run=$i $(st prodapp-1.jar -XX:SharedArchiveFile=app.jsa)\"; done; "
            "echo \"B20 classes mode=extracted $(sh_count prodapp-1.jar)\"; "
            "echo \"B20 classes mode=extracted_cds $(sh_count prodapp-1.jar -XX:SharedArchiveFile=app.jsa)\"; "
            "cd /tmp/app; echo \"B20 startup mode=fat_jar_with_archive run=1 $(st $J -XX:SharedArchiveFile=/tmp/ex/app.jsa)\"; "
            "echo \"B20 classes mode=fat_jar_with_archive $(sh_count $J -XX:SharedArchiveFile=/tmp/ex/app.jsa)\"")


def cloud_script():
    return ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -40 /tmp/mvn.log; exit 3; }; "
            f"CP='{CP}'; echo @@CJAVA; java -version 2>&1 | head -1; "
            "echo @@CBOOT; ls target/dependency | grep -E '^(spring-boot|spring-cloud-context|spring-cloud-commons|spring-cloud-loadbalancer)-[0-9]' ; "
            "echo @@B21; java -cp \"$CP\" lab.b21.CloudLab 2>&1 | grep -E '^B21 ' | cut -c1-700")


PROJECTS = {"bootapp": (APP_DIR, build_script, "JAVA", "BOOT"), "webapp": (WEB_DIR, web_script, "WJAVA", "WBOOT"),
            "asyncapp": (ASYNC_DIR, async_script, "AJAVA", "ABOOT"), "testapp": (TEST_DIR, test_script, "TJAVA", "TBOOT"),
            "prodapp": (PROD_DIR, prod_script, "PJAVA", "PBOOT"), "cloudapp": (CLOUD_DIR, cloud_script, "CJAVA", "CBOOT")}
# B17: Testcontainers starts sibling containers through the host's Docker engine and reaches their ports via the host
EXTRA_ARGS = {"testapp": ["-v", "/var/run/docker.sock:/var/run/docker.sock", "-e", "TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal",
                          "--add-host=host.docker.internal:host-gateway"]}


def output(project="bootapp"):
    """Build one Maven project once per runner invocation and run every program in it (sections @@B1 ...)."""
    if project in _OUTPUT:
        return _OUTPUT[project]
    src, script, jtag, btag = PROJECTS[project]
    cmd = ["run", "--rm", *LIMITS, *EXTRA_ARGS.get(project, []), "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{src.as_posix()}:/src:ro",
           BUILD_IMAGE, "sh", "-c", script()]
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
        "list_follows_order_map_keys_are_names": c.get("collections", {}).get("got") == "list:sms,email;map_keys:emailNotifier,smsNotifier",
        # Spring 6.2+: the parameter name is checked before @Priority; without parameter names @Priority decides
        "parameter_name_beats_priority": c.get("priority_vs_parameter_name", {}).get("got") == "sms_priority5"
                                         and n.get("priority_vs_parameter_name", {}).get("got") == "email_priority1",
        "priority_decides_without_name": c.get("priority_only", {}).get("got") == "email_priority1",
        "fallback_bean_loses": c.get("fallback", {}).get("got") == "sms",
        # the single non-@Fallback candidate is chosen before the parameter name (determinePrimaryCandidate, second pass)
        "fallback_loses_even_with_matching_name": c.get("fallback_vs_parameter_name", {}).get("got") == "email"
                                                  and n.get("fallback_vs_parameter_name", {}).get("got") == "email"}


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


def one(text, prefix):
    rows = kv_space(text, prefix)
    return rows[0] if rows else {}


def by(text, prefix, key):
    return {str(r.get(key)): r for r in kv_space(text, prefix)}


def b14_checks(text):
    d = one(text, "B14 defaults")
    sa, sb, sf = one(text, "B14 send_async"), one(text, "B14 send_blocks"), one(text, "B14 send_future")
    dw, ob = one(text, "B14 dual_write"), one(text, "B14 outbox")
    rt, cc = by(text, "B14 retry", "mode"), by(text, "B14 concurrency", "configured")
    emb = one(text, "B14 embedded")
    return {"embedded": emb, "defaults": d, "send_async": sa, "send_blocks": sb, "send_future": sf, "dual_write": dw, "outbox": ob,
            "retry": rt, "concurrency": cc, "producer_listener_logged": "LoggingProducerListener" in text}, {
        "boot_listener_defaults_batch_ack_concurrency_1": d.get("ack_mode") == "BATCH" and d.get("concurrency") == 1,
        "boot_leaves_auto_offset_reset_to_kafka": d.get("consumer_auto_offset_reset") == "absent",
        "kafka_max_block_default_60s": d.get("kafka_default_max_block_ms") == 60000,
        "embedded_broker_sets_spring_kafka_bootstrap_servers": emb.get("sysprop_spring_kafka_bootstrap_servers") == "true",
        "producer_side_error_thrown_by_send": sa.get("caught_by_try") == "true" and "RecordTooLargeException" in str(sa.get("thrown")),
        "no_broker_send_blocks_for_max_block_ms": "TimeoutException" in str(sb.get("thrown")) and sb.get("returned_ms", 0) >= 2900,
        "broker_side_error_only_in_future": sf.get("thrown") == "none" and sf.get("future") == "RecordTooLargeException"
                                            and sf.get("returned_ms", 9999) < 1000,
        "failures_logged_by_default_producer_listener": "LoggingProducerListener" in text,
        "rolled_back_transaction_still_sent_message": dw.get("order_rows") == 0 and dw.get("messages_received") == 1,
        "outbox_sends_only_committed": ob.get("failed_tx_outbox_rows") == 0 and ob.get("failed_tx_received") == 0
                                       and ob.get("committed_received") == 1,
        "outbox_crash_after_send_duplicates": ob.get("crash_after_send_received") == 2 and ob.get("outbox_unsent") == 0,
        "retries_repeat_committed_side_effect": rt.get("naive", {}).get("attempts") == 3 and rt.get("naive", {}).get("ledger_rows") == 3,
        "idempotent_consumer_records_once": rt.get("idem", {}).get("attempts") == 3 and rt.get("idem", {}).get("ledger_rows") == 1,
        "consumers_beyond_partitions_idle": cc.get("6", {}).get("assigned") == "1,1,1,0,0,0" and cc.get("3", {}).get("assigned") == "1,1,1"}


def b14():
    """Spring Kafka: defaults, how send() fails, dual write, outbox, retries and idempotency, concurrency."""
    d = output("asyncapp")
    c, checks = b14_checks(d["parts"].get("B14", ""))
    return {"cases": c, "checks": checks, "claim": "send() can throw, block or fail later; a rolled-back DB transaction does not unsend a message; "
            "retries repeat committed side effects", "build": meta(d)}


def b15_checks(text):
    df = by(text, "B15 defaults", "virtual")
    # runs before r9 have no trigger key: they only had fixedRate with 1 and 2 threads
    bl = {f"{r.get('trigger', 'fixedRate')}/{r.get('pool')}": r for r in kv_space(text, "B15 blocking")}
    ov = by(text, "B15 overlap", "async")
    fl, ae, cr = one(text, "B15 failing"), one(text, "B15 async_errors"), one(text, "B15 cron")
    ap, sd, rp = by(text, "B15 async", "mode"), by(text, "B15 shutdown", "mode"), by(text, "B15 replicas", "mode")
    off, on = df.get("false", {}), df.get("true", {})
    none, lock, short = rp.get("none", {}), rp.get("shedlock", {}), rp.get("shedlock_short_lock", {})
    return {"defaults": df, "blocking": bl, "overlap": ov, "failing": fl, "async": ap, "async_errors": ae, "cron": cr, "shutdown": sd,
            "replicas": rp, "uncaught_logged": "SimpleAsyncUncaughtExceptionHandler" in text}, {
        "scheduler_one_thread_executor_8_unbounded": off.get("scheduler_pool") == 1 and off.get("core") == 8
                                                     and off.get("max") == 2147483647 and off.get("queue") == 2147483647,
        "virtual_threads_switch_to_simple_async": on.get("scheduler") == "SimpleAsyncTaskScheduler" and on.get("executor") == "SimpleAsyncTaskExecutor",
        "slow_job_starves_others_on_one_thread": bl.get("fixedRate/1", {}).get("heartbeat_runs", 99) <= 6
                                                 and bl.get("fixedRate/2", {}).get("heartbeat_runs", 0) >= 20,
        # virtual threads (SimpleAsyncTaskScheduler): fixedRate hands each firing to a new thread without waiting for the
        # previous one, so the job overlaps itself; fixedDelay stays on the single scheduler thread
        "virtual_fixed_rate_overlaps_itself": bl.get("fixedRate/virtual", {}).get("scheduler") == "SimpleAsyncTaskScheduler"
                                              and bl.get("fixedRate/virtual", {}).get("slow_max_concurrent", 0) >= 3
                                              and bl.get("fixedRate/virtual", {}).get("heartbeat_runs", 0) >= 20,
        "virtual_fixed_delay_still_starves": bl.get("fixedDelay/virtual", {}).get("heartbeat_runs", 99) <= 6
                                             and bl.get("fixedDelay/virtual", {}).get("slow_max_concurrent") == 1,
        "fixed_rate_never_overlaps_itself": ov.get("false", {}).get("max_concurrent") == 1,
        "async_scheduled_method_overlaps": ov.get("true", {}).get("max_concurrent", 0) >= 2,
        "failing_job_keeps_running": fl.get("runs", 0) >= 10,
        "max_size_alone_changes_nothing": ap.get("default", {}).get("max_concurrent") == 8 and ap.get("max16", {}).get("max_concurrent") == 8
                                          and ap.get("max16", {}).get("elapsed_ms", 0) >= 900,
        "bounded_queue_grows_then_rejects": ap.get("max16_queue10", {}).get("max_concurrent") == 16
                                            and ap.get("max16_queue10", {}).get("rejected") == 14,
        "virtual_threads_run_all_at_once": ap.get("virtual", {}).get("max_concurrent") == 40 and ap.get("virtual", {}).get("elapsed_ms", 9999) < 600,
        "void_async_exception_never_reaches_caller": ae.get("void_caller") == "returned" and "SimpleAsyncUncaughtExceptionHandler" in text,
        "future_async_exception_in_future": ae.get("future_caller") == "returned" and ae.get("future") == "IllegalStateException",
        "async_self_invocation_runs_on_caller": ae.get("self_invocation_thread") == ae.get("caller_thread") == "main",
        "cron_needs_six_fields": cr.get("five_fields_0_2_*_*_*") == "IllegalArgumentException" and cr.get("six_fields_0_0_2_*_*_*") == "ok",
        "cron_zone_changes_instant": cr.get("next_0200_from_2026-12-29T00:00Z_zone_UTC") == "2026-12-29T02:00:00Z"
                                     and cr.get("next_0200_zone_Asia/Ho_Chi_Minh") == "2026-12-29T19:00:00Z" and cr.get("jvm_zone") == "Etc/UTC",
        "cron_day31_skips_short_months": cr.get("next_day31_after_jan31") == "2027-03-31" and cr.get("next_L_after_jan31") == "2027-02-28",
        "close_waits_for_running_job": sd.get("default", {}).get("job_outcome") == "completed" and sd.get("default", {}).get("close_ms", 0) >= 2000,
        "shutdown_phase_timeout_interrupts": str(sd.get("phase_timeout_1s", {}).get("job_outcome", "")).startswith("interrupted")
                                             and sd.get("phase_timeout_1s", {}).get("close_ms", 9999) < 1500,
        "two_instances_run_every_tick_twice": none.get("runs", 0) >= 2 * none.get("distinct_seconds", 99) - 1 and none.get("by_A", 0) > 0 and none.get("by_B", 0) > 0,
        "shedlock_one_run_per_tick": lock.get("runs", -1) == lock.get("distinct_seconds", -2),
        "short_lock_at_most_for_overlaps": short.get("max_concurrent_across_instances") == 2}


def b15():
    """Scheduling and @Async: defaults, starvation, overlap, failures, executor sizing, errors, cron, shutdown, ShedLock."""
    d = output("asyncapp")
    c, checks = b15_checks(d["parts"].get("B15", ""))
    return {"cases": c, "checks": checks, "claim": "one scheduler thread, an executor that never grows, jobs that run on every instance",
            "build": meta(d)}


def b16_checks(text):
    r = by(text, "B16 restart", "repository")
    j, m, st = r.get("jdbc", {}), r.get("memory", {}), one(text, "B16 startup")
    return {"restart": r, "startup": st}, {
        "jdbc_repository_restarts_from_failed_chunk": j.get("run1") == "FAILED_processed_57" and j.get("rows_after_run1") == 50
                                                      and j.get("run2_same_params_after_restart") == "COMPLETED_processed_50" and j.get("rows_after_run2") == 100,
        "jdbc_repository_refuses_completed_instance": j.get("run3_same_params") == "JobInstanceAlreadyCompleteException" and j.get("distinct_ids") == 100,
        "memory_repository_is_resourceless": m.get("job_repository") == "ResourcelessJobRepository",
        "memory_repository_reprocesses_after_restart": m.get("run2_same_params_after_restart") == "COMPLETED_processed_100" and m.get("rows_after_run2") == 150,
        "boot_runs_job_on_startup": st.get("rows_right_after_startup") == 100}


def b16():
    """Spring Batch: restart after failure with the JDBC and the in-memory job repository; job on startup."""
    d = output("asyncapp")
    c, checks = b16_checks(d["parts"].get("B16", ""))
    return {"cases": c, "checks": checks, "claim": "restart resumes only when job metadata survives the process", "build": meta(d)}


def b17_checks(text):
    ctx = {r.get("class"): r for r in kv_space(text, "B17CTX") if "class" in r}
    starts = [r.get("total") for r in kv_space(text, "B17CTX") if "total" in r]
    tx = {f"{r.get('mode')}:{'inside' if 'rows_inside_test' in r else 'next'}": r for r in kv_space(text, "B17TX")}
    lazy, sl = by(text, "B17LAZY", "where"), by(text, "B17SLICE", "class")
    db, case = one(text, "B17DB"), by(text, "B17CASE", "db")
    xml = by(text, "B17XML", "class")
    causes = {m.group(1): m.group(2) for m in re.finditer(r"^B17CAUSE (\S+) (.*)$", text, re.M)}
    run = one(text, "B17RUN")
    ctx_id = lambda k: ctx.get(k, {}).get("context")
    d1 = causes.get("D1SliceMissingBeanTest", "")
    return {"run": run, "contexts": ctx, "context_starts": starts, "tx": tx, "lazy": lazy, "slice": sl, "db": db, "case": case,
            "surefire": xml, "causes": causes}, {
        "same_config_reuses_context": ctx_id("A1CtxSameTest") == ctx_id("A2CtxSameTest") == ctx_id("A5CtxDirtyTest") is not None,
        "mockitobean_and_property_make_new_contexts": len({ctx_id("A1CtxSameTest"), ctx_id("A3CtxMockTest"), ctx_id("A4CtxPropTest")}) == 3,
        "dirties_context_forces_rebuild": ctx_id("A6CtxSameAgainTest") not in (None, ctx_id("A1CtxSameTest")),
        "full_context_starts_counted": max(starts or [0]) == 6,
        "mockmvc_test_rolls_back": tx.get("mockmvc:inside", {}).get("rows_inside_test") == 1 and tx.get("mockmvc:next", {}).get("rows_in_next_test") == 0,
        "random_port_test_does_not_roll_back": tx.get("random_port:inside", {}).get("status") == 200
                                               and tx.get("random_port:next", {}).get("rows_in_next_test") == 1,
        "lazy_works_inside_datajpatest": lazy.get("datajpatest", {}).get("books") == 2,
        "lazy_fails_outside_transaction": lazy.get("service_without_transaction", {}).get("outcome") == "LazyInitializationException",
        "slice_without_mock_fails_on_missing_service": xml.get("D1SliceMissingBeanTest", {}).get("errors") == 1
                                                       and "NoSuchBeanDefinitionException" in d1 and "app.CustomerService" in d1,
        "slice_has_no_jpa_beans": sl.get("D2SliceMockTest", {}).get("body") == '{"count":42}' and sl.get("D2SliceMockTest", {}).get("has_repository") == "false"
                                  and sl.get("D2SliceMockTest", {}).get("has_datasource") == "false"
                                  and sl.get("D2SliceMockTest", {}).get("beans", 999) < ctx.get("A1CtxSameTest", {}).get("beans", 0),
        "datajpatest_replaces_configured_database": db.get("actual_is_appdb") == "false",
        "h2_and_sqlserver_answer_differently": case.get("h2", {}).get("upper_ALICE_found") == 0 and case.get("h2", {}).get("trailing_space_found") == 0
                                               and case.get("sqlserver", {}).get("upper_ALICE_found") == 1 and case.get("sqlserver", {}).get("trailing_space_found") == 1,
        "testcontainers_test_passed": xml.get("E2SqlServerCaseTest", {}).get("errors") == 0 and xml.get("E2SqlServerCaseTest", {}).get("tests") == 1}


def b17():
    """Spring Boot tests run by Maven Surefire, including Testcontainers with SQL Server 2022."""
    d = output("testapp")
    c, checks = b17_checks(d["parts"].get("B17", ""))
    leftover = docker(["ps", "-a", "--filter", "label=org.testcontainers=true", "--format", "{{.Image}} {{.Status}}"])[1].strip().splitlines()
    return {"cases": c, "checks": checks, "claim": "what the context cache, test transactions, slices and an embedded database hide",
            "testcontainers_left_running_right_after": leftover, "build": meta(d)}


def median(xs):
    xs = sorted(xs)
    return xs[len(xs) // 2] if xs else None


def b18_checks(text):
    c = {r.get("case"): r for r in kv_space(text, "B18") if r.get("case") != "metrics"}
    m = by(text, "B18 case=metrics", "histogram")
    d, up, down, rg, env = c.get("defaults", {}), c.get("health_up", {}), c.get("payment_down", {}), c.get("readiness_includes_payment", {}), c.get("env", {})
    off, on = m.get("false", {}), m.get("true", {})
    return {"cases": c, "metrics": m}, {
        "only_health_exposed_by_default": d.get("actuator_links") == "health,health-path,self" and d.get("env") == 404
                                          and d.get("metrics") == 404 and d.get("prometheus") == 404,
        "probes_on_by_default_outside_kubernetes": d.get("liveness") == 200,
        "default_health_has_no_details": d.get("health_body") == '{"groups":["liveness","readiness"],"status":"UP"}',
        "boot_adds_db_disk_ping_ssl_checks": all(k in str(up.get("components", "")).split(",") for k in ("db", "diskSpace", "ping", "ssl", "paymentHealth")),
        "failing_check_makes_health_503": down.get("health") == "503:DOWN",
        "liveness_and_readiness_ignore_other_checks": down.get("liveness") == "200:UP" and down.get("readiness") == "200:UP",
        "readiness_group_can_include_a_check": rg.get("readiness") == "503:DOWN" and rg.get("liveness") == "200:UP",
        "env_masks_every_value": env.get("password_visible") == "false" and env.get("plain_value_visible") == "false"
                                 and env.get("plain_value_masked") == "true",
        "uri_tag_is_the_template": off.get("orders_count_series") == 1 and off.get("orders_series_use_template") == "true",
        "no_histogram_buckets_by_default": off.get("orders_bucket_lines") == 0 and on.get("orders_bucket_lines", 0) > 10,
        "id_tag_creates_one_series_per_id": off.get("viewed_series") == 1000}


def b18():
    """Actuator: exposure, health and probes, env masking, Prometheus output."""
    d = output("prodapp")
    c, checks = b18_checks(d["parts"].get("B18", ""))
    return {"cases": c, "checks": checks, "claim": "only health is exposed; probes ignore other checks; every env value is masked; tags decide series",
            "build": meta(d)}


def b19_checks(text):
    r = by(text, "B19", "mode")
    g, i, p = r.get("graceful_default", {}), r.get("immediate", {}), r.get("graceful_phase_1s", {})
    return {"modes": r}, {
        "graceful_completes_inflight_request": g.get("inflight_request") == "200:done" and 1200 <= g.get("close_ms", 0) <= 2500,
        "new_requests_refused_during_shutdown": all(str(x.get("new_request_during_shutdown", "")).startswith("ConnectException") for x in (g, i, p)),
        "immediate_cuts_inflight_request": not str(i.get("inflight_request", "")).startswith("200") and i.get("close_ms", 9999) < 500,
        "phase_timeout_cuts_inflight_request": not str(p.get("inflight_request", "")).startswith("200") and 900 <= p.get("close_ms", 0) <= 1500
                                               # runs from r9 on record when the in-flight request ended (about 1 s after close())
                                               and 900 <= p.get("inflight_ended_ms_after_close_start", 1000) <= 1500,
        "readiness_refusing_traffic_at_close": all("REFUSING_TRAFFIC@0ms" in str(x.get("readiness", "")) for x in (g, i, p))}


def b19():
    """Graceful shutdown with a request in flight."""
    d = output("prodapp")
    c, checks = b19_checks(d["parts"].get("B19", ""))
    return {"cases": c, "checks": checks, "claim": "graceful shutdown (default) lets in-flight requests finish within the shutdown phase", "build": meta(d)}


def b20_checks(text):
    layers = {r.get("name"): r.get("kb") for r in kv_space(text, "B20 layer")}
    names = one(text, "B20 layers").get("names", "")
    runs = {}
    for r in kv_space(text, "B20 startup"):
        runs.setdefault(r.get("mode"), []).append(r)
    med = {k: median([x.get("wall_ms") for x in v if x.get("exit") == 0 and x.get("context_ready") == 1]) for k, v in runs.items()}
    cls = by(text, "B20 classes", "mode")
    ex, cds, fat = cls.get("extracted", {}), cls.get("extracted_cds", {}), cls.get("fat_jar_with_archive", {})
    return {"jar_bytes": one(text, "B20 jar").get("bytes"), "layer_names": names, "layers_kb": layers, "startup": runs, "median_wall_ms": med,
            "archive_bytes": one(text, "B20 cds").get("archive_bytes"), "classes": cls}, {
        "four_layers_in_order": names == "dependencies,spring-boot-loader,snapshot-dependencies,application",
        "application_layer_is_tiny": layers.get("application", 10**9) * 100 < layers.get("dependencies", 0),
        "all_startups_reached_ready_context": all(x.get("exit") == 0 and x.get("context_ready") == 1 for v in runs.values() for x in v),
        "cds_loads_most_classes_from_archive": cds.get("shared", 0) > 0.9 * cds.get("loaded", 1) and ex.get("shared", 10**9) < 0.2 * ex.get("loaded", 1),
        "cds_starts_faster_than_extracted": (med.get("extracted_cds") or 10**9) < 0.8 * (med.get("extracted") or 0),
        "archive_unusable_with_fat_jar": runs.get("fat_jar_with_archive", [{}])[0].get("archive_unusable", 0) >= 1
                                         and fat.get("shared", 10**9) < 0.2 * fat.get("loaded", 1)}


def b20():
    """The repackaged jar: layers, startup time with and without CDS."""
    d = output("prodapp")
    c, checks = b20_checks(d["parts"].get("B20", ""))
    return {"cases": c, "checks": checks, "claim": "the application layer is tiny; a CDS archive cuts startup only for the extracted jar", "build": meta(d)}


def b21_checks(text):
    r = by(text, "B21 refresh", "phase")
    lb = one(text, "B21 lb")
    before, nochg, after = r.get("before", {}), r.get("file_changed_no_refresh", {}), r.get("after_refresh", {})
    return {"refresh": r, "load_balancer": lb}, {
        "nothing_changes_without_refresh": nochg.get("environment") == "hello" and nochg.get("refresh_scope") == "hello",
        "refresh_reports_changed_keys": after.get("refresh_status") == 200 and after.get("changed_keys") == '["app.greeting"]',
        "value_singleton_stays_stale": after.get("value_singleton") == "hello",
        "refresh_scope_and_javabean_properties_update": after.get("refresh_scope") == "bonjour" and after.get("properties_javabean") == "bonjour",
        "record_properties_stay_stale": after.get("properties_record") == "hello" and after.get("environment") == "bonjour",
        "round_robin_by_default": lb.get("balancer") == "RoundRobinLoadBalancer" and lb.get("two_up_6_calls") == "A:3,B:3",
        "stopped_instance_still_gets_traffic": str(lb.get("instance_B_stopped_6_calls", "")).startswith("A:3,error_")}


def b21():
    """Spring Cloud: runtime refresh and client-side load balancing."""
    d = output("cloudapp")
    c, checks = b21_checks(d["parts"].get("B21", ""))
    return {"cases": c, "checks": checks, "claim": "refresh reaches @RefreshScope and JavaBean properties only; a static instance list keeps a dead instance",
            "build": meta(d)}


def meta(d):
    return {"exit": d["exit"], "java_version": d["java_version"], "artifacts": d["artifacts"], "image": d["image"], "stderr": d["stderr"][-1500:],
            "command": d["command"]}


SOCKET_EXPERIMENTS = {"B17"}      # need --allow-docker-socket
EXPERIMENTS = {"B1": b1, "B2": b2, "B3": b3, "B4": b4, "B5": b5, "B6": b6, "B7": b7, "B8": b8,
               "B9": b9, "B10": b10, "B11": b11, "B12": b12, "B13": b13,
               "B14": b14, "B15": b15, "B16": b16, "B17": b17,
               "B18": b18, "B19": b19, "B20": b20, "B21": b21}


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
    ap.add_argument("--only", default=",".join(k for k in EXPERIMENTS if k not in SOCKET_EXPERIMENTS))
    ap.add_argument("--allow-docker-socket", action="store_true",
                    help="allow B17, which mounts the Docker socket into its build container for Testcontainers")
    ap.add_argument("--docker-data", action="append", default=[], help="extra path to check for free space (Docker data disk)")
    a = ap.parse_args()
    only = [x.strip() for x in a.only.split(",") if x.strip()]
    if a.run and not a.allow_docker_socket and SOCKET_EXPERIMENTS & set(only):
        ap.error("B17 mounts the Docker socket into its build container; add --allow-docker-socket to run it")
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
