#!/usr/bin/env python3
"""Java lab for the Java topic: measures JVM behaviour the docs talk about, on pinned JDK images.

Each experiment runs in a fresh container (removed when it exits) with fixed CPU and memory
limits, compiles the programs in labs/java/ with javac, runs them, and records the raw output,
the parsed numbers and `checks` (True = what the docs state was observed).

  J0  ergonomics: GC, heap and compiler threads chosen for 1-4 CPUs and 1-8 GB (JDK 21 and 11)
  J1  HashMap: when a colliding bin becomes a tree; lookup cost Comparable vs not
  J2  memory model: a non-volatile flag that never becomes visible; lost updates on int++
  J3  GC: one allocation workload under Serial, Parallel, G1 and generational ZGC
  J4  JIT: tiered compilation of a hot method; escape analysis removing allocations
  J5  virtual threads: blocking tasks vs a 200-thread pool; pinning by synchronized (JDK 21)
  J6  exceptions: cost with and without a stack trace; OmitStackTraceInFastThrow
  J7  class loading: identity per loader, forName vs loadClass initialization, unloading, CDS
  J8  thread pools: ThreadPoolExecutor grows past core only when the queue refuses; common pool size (4 CPUs)
  J9  contention: AtomicLong vs LongAdder vs synchronized; computeIfAbsent vs get-then-put; deadlock detection (4 CPUs)
  J10 collections: ArrayList growth, HashMap resize points, fail-fast iterators, ArrayList vs LinkedList (4 CPUs)
  J13 JFR: record a workload, read top allocating classes and hottest methods, overhead of the default profile
  J14 async defaults: where CompletableFuture.runAsync (no executor) and parallelStream run on 1, 2, 4 CPUs (JDK 21) and 2 CPUs (JDK 11)
  J15 generics: erasure, heap pollution failing at the read site, bridge methods, covariant arrays
  J16 lambdas: shared non-capturing instance, allocation of capturing lambdas with and without escape analysis
  J17 streams: laziness and the sorted() barrier, boxing cost, collector contracts, parallel side effects and speed (4 CPUs)
  J18 records, sealed types, pattern matching: generated members, validation, serialization through the canonical constructor
  J19 compile-time checks: javac errors for non-exhaustive switch, dominated patterns, record fields, invariance,
      effectively final captures, and features missing with --release 11 / 17
  J20 strings: compact strings, += in a loop, identity, UTF-16 length and NFC/NFD, locale case mapping, split,
      regex backtracking that JDK 21 does and does not prevent, Pattern reuse, G1 string deduplication
  J21 equals/hashCode/compareTo contracts: duplicates, lost keys, asymmetry, comparator overflow, BigDecimal, entity ids
  J22 collection API contracts: fixed-size and immutable lists, views, subList, nulls, Map.of order, sequenced collections
  J23 java.time: DST gap/overlap, Period vs Duration, YYYY, shared SimpleDateFormat, default zone, historical offsets
  J24 I/O: buffering, unflushed writers, leaked file handles under a 128-file limit, direct memory limit,
      deserialization filter; default charset and file-name encoding on JDK 11 vs 21 (java11/CharsetLab.java)
  J25 errors: OOM kinds and messages, G1 humongous waste, the JVM after OOM, ExitOnOutOfMemoryError, heap dump,
      failed static initializers, errors swallowed by executors, StackOverflowError depth, NoSuchMethodError (linkage/)
  J26 logging (libapp/, Maven): default config, cost of disabled statements, stack traces, AsyncAppender drops, MDC
  J27 testing (libapp/, Maven): order-dependent tests, test instances, strict stubs, mock defaults, final classes, messages
  J29 dispatch: overload resolution, field shadowing, static hiding, constructor calling an override, bridge methods;
      cost and C2 inlining of a call site with 1-4 receiver classes (interface and abstract class)
  J30 inheritance: a counting HashSet subclass vs composition, Stack/Properties, Rectangle/Square, default-method rules,
      javac errors for unrelated defaults, weaker access and a mistaken @Override; an interface gaining an abstract and a
      default method while an old implementation is not recompiled (iface_evolution/)
  J31 encapsulation: leaking getters, views vs copies, kept Date, reflection on private/final/record fields,
      deep reflection into the JDK on 11 vs 21 (java11/JdkReflectLab.java)
  J32 enums: generated members, values() allocation, EnumSet/EnumMap, serialization, reflection, identity hash,
      adding constants without recompiling a switch (enum_evolution/, on 21 and with --release 17)
  J33 nested classes: hidden this$0/val$ fields and retained outer objects with javac 11 vs 21 (java11/InnerLeakLab.java),
      access$ methods with --release 8 vs nestmates (nest/)
  J34 reflection: annotation retention, parameter names with/without -parameters, generic signatures and type tokens,
      dynamic proxies, cost of Method.invoke vs MethodHandle vs a direct call
  J35 serialization: transient/static fields, constructors skipped, a forged stream breaking an invariant, readObject checks,
      serialVersionUID when a field is added (serial_evolution/), size vs JSON
  J36 Jackson 2.21.9 vs 3.1.9 (dataapp/, Maven): unknown properties, nulls, java.time, numbers, polymorphic ids,
      read constraints, cost of a new mapper per call
  J37 Bean Validation 3.1 / Hibernate Validator 9.1.6 (dataapp/): NotNull/NotEmpty/NotBlank, nulls, cascading, groups,
      class-level and method constraints, user input in a message template, locales, cost
  J38 modules (modules/): exports, services, reflection into a non-exported package, split packages, jdeps, jlink size
  J39 GraalVM native image (native/, ghcr.io/graalvm/native-image-community:21): the default build (fallback image) and
      --no-fallback builds with and without reflect-config.json; build time and size, startup and peak RSS vs the JVM
  J40 Maven dependency mediation (mediation/): nearest wins, NoSuchMethodError, dependencyManagement vs a direct version,
      the dependencyConvergence rule
  J41 java.net.http.HttpClient on JDK 21 and 11 (java/HttpLab.java): connection reuse, no per-host cap, h2c upgrade on
      plain http, redirects, request and connect timeouts; Nagle + delayed ACK on the JDK test server
  J42 gRPC 1.84.1 / Protobuf 4.36.2 (c3app/, Maven): unknown fields, presence, a reused field number, JSON mapping;
      deadlines and their propagation, errors, retry policy, the 4 MiB limit, channel reuse
  J43 Kafka 4.4 client / Spring Kafka 4.2.1 / Spring AMQP 4.2.1 against apache/kafka:4.4.0 and rabbitmq:4.4.2 (c3app/):
      client defaults, ordering, auto.offset.reset, commits and crashes, max.poll.interval, transactions and isolation,
      DefaultErrorHandler and dead letters; RabbitMQ requeue loops, unacked redelivery, unroutable messages
  J44 Micrometer 1.18.1 / OpenTelemetry SDK 1.68.0 (c3app/): Prometheus names, tag cardinality, averaging percentiles,
      context across executors, traceparent, parent-based sampling
  J45 Reactor 3.9.1 (c3app/): laziness, retry resubscribing, threads, block(), blocking on parallel, flatMap order and
      concurrency, requests and overflow, errors, virtual time; 10,000 waits reactive vs virtual threads vs a pool
  J46 creational patterns (java/CreationalLab.java): holder laziness, singleton vs reflection and serialization (holder,
      guarded, enum), clone() sharing state, instances cached by static factories
  J47 structural patterns on JDK 21 and 11 (java/StructuralLab.java): JDK proxy self-invocation, proxying a class,
      Integer cache as a flyweight in allocated bytes, order of composed decorators
  J48 behavioral patterns (java/BehavioralLab.java): observer leaks and lost weak listeners, a throwing listener, sealed
      pattern switch (typeSwitch) vs a virtual call by case position
  J49 Spring events and Resilience4j 2.4.0 (c3app/PatternsLab.java): synchronous listeners and exceptions; circuit
      breaker, retry, bulkhead and time limiter defaults
  J50 anti-patterns (java/AntiLab.java): locking on a new object, a boxed field or `this`; an exception swallowed into null

Timings are single-machine wall-clock numbers without JMH: read them as ratios and orders of
magnitude, not as benchmarks. Counts (bytes allocated, lost updates, bins, pauses) are the
reliable part.

Usage:
  python docs/java/labs/run_lab.py                       # dry run: print the plan
  python docs/java/labs/run_lab.py --run --output artifacts/runs/t11-lab-<date>-r1 [--only J1,J3]
"""
import argparse
import datetime
import json
import os
import re
import secrets
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
JAVA_DIR = HERE / "java"
COMPILE_FAIL_DIR = HERE / "compile_fail"   # each file must fail to compile (J19); compiled one by one
JAVA11_DIR = HERE / "java11"      # programs that must also compile on JDK 11
JDK21 = "eclipse-temurin:21-jdk"
JDK11 = "eclipse-temurin:11-jdk"
LIMITS = ["--cpus=2", "--memory=2g"]
LIBAPP_DIR = HERE / "libapp"       # J26 logging, J27 testing: a Maven project (versions managed by Spring Boot 4.2.1)
BUILD_IMAGE = "maven:3.9-eclipse-temurin-21"
M2_VOLUME = "sk-java-lab-m2"       # shared with run_db_lab.py


def docker(args, timeout=900):
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    # containers print UTF-8; the Windows default code page would garble non-ASCII output
    p = subprocess.run(["docker"] + args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env)
    return p.returncode, p.stdout, p.stderr


def run_java(image, script, limits=None, timeout=900, compile=True):
    """Compile labs/java into /tmp/c inside a fresh container (JDK 21 syntax), then run `script` (sh).
    compile=False runs the script alone (J0 also runs on JDK 11, which cannot compile the programs)."""
    mount = f"{JAVA_DIR.as_posix()}:/lab:ro"
    prefix = "mkdir -p /tmp/c && javac -nowarn -d /tmp/c *.java && " if compile else ""
    cmd = ["run", "--rm", *(limits or LIMITS), "-v", mount, "-w", "/lab", image, "sh", "-c", prefix + script]
    code, out, err = docker(cmd, timeout)
    return {"command": "docker " + " ".join(cmd), "exit": code, "stdout": out, "stderr": err[-4000:]}


def kv_lines(text, prefix):
    """'prefix|a=1|b=x' lines -> list of dicts (numbers converted)."""
    rows = []
    for line in text.splitlines():
        if not line.startswith(prefix + "|"):
            continue
        row = {}
        for part in line.split("|")[1:]:
            if "=" in part:
                k, v = part.split("=", 1)
                row[k] = int(v) if re.fullmatch(r"-?\d+", v) else v
        rows.append(row)
    return rows


def flags(text):
    out = {}
    for line in text.splitlines():
        m = re.match(r"\s*\S+\s+(\w+)\s+:?=\s+(\S+)", line)
        if m:
            out[m.group(1)] = m.group(2)
    return out


PAUSE = re.compile(r"\bPause\b.*?(\d+\.\d+)ms\s*$")
STALL = re.compile(r"\bAllocation Stall\b.*?(\d+\.\d+)ms\s*$")
FULL_AFTER = re.compile(r"Pause Full.*?->(\d+)M\(")


def pauses(log):
    """Stop-the-world pause times (ms) from -Xlog:gc,gc+phases output."""
    vals = []
    for line in log.splitlines():
        if "gc,stats" in line:
            continue
        m = PAUSE.search(line)
        if m:
            vals.append(float(m.group(1)))
    return vals


def stalls(log):
    """ZGC 'Allocation Stall' times (ms): a Java thread blocked because the collector could not free memory fast enough.
    Not a safepoint pause, but the thread waits all the same."""
    return [float(m.group(1)) for line in log.splitlines() for m in [STALL.search(line)] if m and "gc,stats" not in line]


def pct(vals, p):
    if not vals:
        return None
    s = sorted(vals)
    return s[min(len(s) - 1, int(round(p / 100 * (len(s) - 1))))]


# ---------------------------------------------------------------- experiments

def j0():
    """Ergonomics. HotSpot picks G1 only on a 'server-class machine' (>= 2 CPUs and >= ~1792 MB);
    otherwise Serial. MaxHeapSize defaults to MaxRAMPercentage = 25 % of the container limit."""
    keys = ["UseSerialGC", "UseParallelGC", "UseG1GC", "UseZGC", "MaxHeapSize", "InitialHeapSize", "MaxRAMPercentage",
            "G1HeapRegionSize", "CICompilerCount", "ParallelGCThreads", "ThreadStackSize", "ReservedCodeCacheSize",
            "TieredCompilation", "Tier3InvocationThreshold", "Tier4InvocationThreshold", "MaxMetaspaceSize", "DoEscapeAnalysis",
            "UseCompressedOops", "OmitStackTraceInFastThrow", "MaxTenuringThreshold", "InitiatingHeapOccupancyPercent", "MaxGCPauseMillis",
            "ZGenerational", "Tier3BackEdgeThreshold", "Tier4BackEdgeThreshold", "MaxInlineSize", "FreqInlineSize", "MaxInlineLevel",
            "SegmentedCodeCache", "ShowCodeDetailsInExceptionMessages", "G1UseAdaptiveIHOP", "UseShenandoahGC"]
    cases = [("1", "1g"), ("1", "2g"), ("2", "1g"), ("2", "2g"), ("4", "8g")]
    res = {"cases": {}}
    for image, tag in [(JDK21, "21"), (JDK11, "11")]:
        for cpus, mem in cases:
            r = run_java(image, "java -version 2>&1 | grep -m1 version; echo ---FLAGS---; java -XX:+PrintFlagsFinal -version 2>/dev/null; "
                                "echo ---NPE---; printf 'public class N{public static void main(String[] a){String s=null;s.length();}}' > /tmp/N.java; "
                                "cd /tmp && javac N.java && java N 2>&1 | head -1; echo ---BUILD---; java -XshowSettings:properties -version 2>&1 | grep -E 'java.runtime.version|java.vm.version'",
                         limits=[f"--cpus={cpus}", f"--memory={mem}"], timeout=300, compile=False)
            f = flags(r["stdout"])
            gc = next((g for g in ["UseSerialGC", "UseParallelGC", "UseG1GC", "UseZGC"] if f.get(g) == "true"), None)
            npe = r["stdout"].partition("---NPE---")[2].partition("---BUILD---")[0].strip()
            build = r["stdout"].partition("---BUILD---")[2].strip()
            res["cases"][f"jdk{tag}_{cpus}cpu_{mem}"] = {"version": r["stdout"].partition("---FLAGS---")[0].strip(), "npe_message": npe, "build": build,
                                                         "gc": gc, "flags": {k: f.get(k) for k in keys}, "exit": r["exit"]}
    c = res["cases"]
    mb = lambda k: int(c[k]["flags"]["MaxHeapSize"]) / 1048576
    res["checks"] = {
        "jdk21_1cpu_picks_serial": c["jdk21_1cpu_1g"]["gc"] == "UseSerialGC" and c["jdk21_1cpu_2g"]["gc"] == "UseSerialGC",
        "jdk21_2cpu_1g_picks_serial": c["jdk21_2cpu_1g"]["gc"] == "UseSerialGC",
        "jdk21_2cpu_2g_picks_g1": c["jdk21_2cpu_2g"]["gc"] == "UseG1GC",
        "jdk11_same_choice": all(c[k.replace("jdk21", "jdk11")]["gc"] == c[k]["gc"] for k in c if k.startswith("jdk21")),
        "jdk21_helpful_npe_names_the_variable": "because" in c["jdk21_2cpu_2g"]["npe_message"],
        "jdk11_npe_message_is_bare": c["jdk11_2cpu_2g"]["npe_message"].strip() == 'Exception in thread "main" java.lang.NullPointerException',
        "max_heap_is_quarter_of_limit": all(abs(mb(k) - {"1g": 256, "2g": 512, "8g": 2048}[k.split("_")[2]]) < 2 for k in c),
    }
    res["claim"] = "HotSpot chooses Serial below server-class (2 CPUs and ~1792 MB) and G1 above; default max heap = 25 % of the memory limit"
    return res


def j1():
    r = run_java(JDK21, "java --add-opens java.base/java.util=ALL-UNNAMED -cp /tmp/c TreeifyLab")
    grow, pre, look = kv_lines(r["stdout"], "grow"), kv_lines(r["stdout"], "presized"), kv_lines(r["stdout"], "lookup")
    first_tree = next((x for x in grow if x["bin"] == "TreeNode"), None)
    first_tree_pre = next((x for x in pre if x["bin"] == "TreeNode"), None)
    warm = [x for x in look if x["round"] > 0]
    res = {"run": r, "grow": grow, "presized": pre, "lookup": look,
           "checks": {
               "default_map_resizes_before_treeify": [x["table"] for x in grow if x["size"] in (8, 9, 10)] == [16, 32, 64],
               "default_map_treeifies_at_size_11_table_64": bool(first_tree) and first_tree["size"] == 11 and first_tree["table"] == 64,
               "presized_64_treeifies_at_9th_key": bool(first_tree_pre) and first_tree_pre["size"] == 9,
               "comparable_keys_much_faster": bool(warm) and all(x["not_comparable_us"] > 50 * x["comparable_us"] for x in warm)},
           "claim": "A bin becomes a tree when it holds more than 8 nodes AND the table has >= 64 slots; otherwise the table resizes"}
    return res


def j2():
    r = run_java(JDK21, "for i in 1 2 3; do java -cp /tmp/c JmmLab spin; done; java -Xint -cp /tmp/c JmmLab spin; java -cp /tmp/c JmmLab count")
    lines = r["stdout"].splitlines()
    spins = kv_lines(r["stdout"], "spin")
    jit_plain = [s["result"] for s in spins[:6] if s["volatile"] == "false"]
    jit_vol = [s["result"] for s in spins[:6] if s["volatile"] == "true"]
    xint = spins[6:8]
    counts = kv_lines(r["stdout"], "count")
    res = {"run": r, "spin": spins, "count": counts,
           "checks": {
               "plain_flag_never_seen_with_jit": bool(jit_plain) and all(x == "still_running_after_3s" for x in jit_plain),
               "volatile_flag_seen": bool(jit_vol) and all(x == "stopped" for x in jit_vol),
               "interpreter_only_sees_plain_flag": bool(xint) and all(x["result"] == "stopped" for x in xint),
               "plain_int_loses_updates": bool(counts) and all(x["plain"] < x["expected"] for x in counts),
               "synchronized_and_atomic_exact": bool(counts) and all(x["synchronized"] == x["expected"] == x["atomic"] for x in counts)},
           "claim": "Without happens-before, a write may never become visible (JIT hoists the read); int++ is not atomic"}
    return res


def j3():
    """Two heap pressures: roomy (live set ~50k x 1 KB) and tight (~200k x 1 KB) in a 768 MB heap."""
    gcs = [("serial", "-XX:+UseSerialGC"), ("parallel", "-XX:+UseParallelGC"), ("g1", "-XX:+UseG1GC"), ("zgc_generational", "-XX:+UseZGC -XX:+ZGenerational")]
    res = {"heap": "-Xms768m -Xmx768m", "limits": LIMITS, "seconds": 10, "runs": {}}
    for scenario, live in [("roomy", 50_000), ("tight", 200_000)]:
      for name, flag in gcs:
        runs = []
        for rep in range(2):
            r = run_java(JDK21, f"java -cp /tmp/c {flag} -Xms768m -Xmx768m -Xlog:gc,gc+phases:file=/tmp/gc.log GcLab 10 {live} && echo '---GCLOG---' && cat /tmp/gc.log")
            out, _, log = r["stdout"].partition("---GCLOG---")
            p = pauses(log)
            st = stalls(log)
            full_after = [int(x) for x in FULL_AFTER.findall(log)]
            ops = kv_lines(out, "gc")
            runs.append({"exit": r["exit"], "ops_per_s": ops[0]["ops_per_s"] if ops else None, "pause_count": len(p),
                         "pause_total_ms": round(sum(p), 3), "pause_p50_ms": pct(p, 50), "pause_p99_ms": pct(p, 99),
                         "pause_max_ms": max(p) if p else None, "full_gc_lines": log.count("Pause Full"),
                         "stall_count": len(st), "stall_total_ms": round(sum(st), 3), "stall_max_ms": max(st) if st else None,
                         "heap_after_full_gc_mb_min": min(full_after) if full_after else None,
                         "log_tail": log.splitlines()[-5:], "command": r["command"]})
        res["runs"][f"{scenario}/{name}"] = runs
    m = {k: max(x["pause_max_ms"] or 0 for x in v) for k, v in res["runs"].items()}
    st = {k: sum(x["stall_count"] for x in v) for k, v in res["runs"].items()}
    res["checks"] = {"zgc_safepoint_pauses_below_1ms": all(m[f"{s}/zgc_generational"] < 1.0 for s in ("roomy", "tight")),
                     "zgc_tight_heap_stalls_allocating_threads": st["tight/zgc_generational"] > 0,
                     "zgc_roomy_heap_has_no_allocation_stalls": st["roomy/zgc_generational"] == 0,
                     "stw_collectors_pause_over_5ms": all(m[f"{s}/{k}"] > 5 for s in ("roomy", "tight") for k in ("serial", "parallel", "g1"))}
    res["claim"] = "Generational ZGC keeps pauses sub-millisecond; Serial/Parallel/G1 pause for milliseconds; throughput differs"
    return res


def j4():
    r = run_java(JDK21, "java -cp /tmp/c JitLab; echo '---NOEA---'; java -XX:-DoEscapeAnalysis -cp /tmp/c JitLab; echo '---PC---'; "
                        "java -XX:+PrintCompilation -cp /tmp/c JitLab | grep -E 'JitLab::hot|JitLab\\$Point::dist' | head -12")
    ea_part, _, rest = r["stdout"].partition("---NOEA---")
    noea_part, _, pc = rest.partition("---PC---")
    ea, noea = kv_lines(ea_part, "ea"), kv_lines(noea_part, "ea")
    tiers = sorted({int(m) for m in re.findall(r"^\s*\d+\s+\d+\s+[%sbn! ]*\s(\d)\s+JitLab::hot", pc, re.M)})
    res = {"run": r, "ea_default": ea, "ea_disabled": noea, "print_compilation": pc.strip().splitlines(), "tiers_seen_for_hot": tiers,
           "checks": {
               "default_allocates_nothing_after_warmup": len(ea) > 2 and all(x["allocated_bytes"] < 100_000 for x in ea[2:]),
               "disabled_ea_allocates_per_call": len(noea) > 2 and all(x["allocated_bytes"] > 100_000_000 for x in noea[2:]),
               "hot_method_reaches_tier_4_via_tier_3": 3 in tiers and 4 in tiers},
           "claim": "C1 (tier 3) then C2 (tier 4); escape analysis scalar-replaces a non-escaping object"}
    return res


def j5():
    r = run_java(JDK21, "java -Djdk.virtualThreadScheduler.parallelism=2 -cp /tmp/c VthreadLab; echo '---TRACE---'; "
                        "java -Djdk.virtualThreadScheduler.parallelism=2 -Djdk.tracePinnedThreads=short -cp /tmp/c VthreadLab 2>&1 | grep -c 'reason:MONITOR\\|<== monitors'")
    main, _, trace = r["stdout"].partition("---TRACE---")
    vt = kv_lines(main, "vt")
    get = lambda ex, kind: next((x["ms"] for x in vt if x.get("executor") == ex and x.get("kind") == kind), None)
    res = {"run": r, "vt": vt, "pinned_trace_lines": int(trace.strip() or 0),
           "checks": {
               "virtual_beats_200_thread_pool": (get("virtual", "plain") or 1e9) * 10 < (get("fixed200", "plain") or 0),
               "fixed200_close_to_tasks_x_100ms_over_200": 4500 <= (get("fixed200", "plain") or 0) <= 6500,
               "synchronized_pins_carriers": (get("virtual", "synchronized") or 0) >= 9000,
               "reentrantlock_does_not_pin": (get("virtual", "lock") or 1e9) < 1000,
               "pinning_reported_by_trace": int(trace.strip() or 0) > 0},
           "claim": "JDK 21: blocking inside synchronized pins the carrier; 200 tasks x 100 ms on 2 carriers take ~10 s; ReentrantLock does not pin"}
    return res


def j6():
    r = run_java(JDK21, "java -cp /tmp/c ExceptionLab; echo '---NOOMIT---'; java -XX:-OmitStackTraceInFastThrow -cp /tmp/c ExceptionLab")
    a, _, b = r["stdout"].partition("---NOOMIT---")
    exc = kv_lines(a, "exc")
    npe, npe_off = kv_lines(a, "npe"), kv_lines(b, "npe")
    warm = [x for x in exc if x["round"] > 0]
    ratio = statistics.median([w1["ns_per_throw"] / w2["ns_per_throw"] for w1 in warm for w2 in warm
                               if w1["round"] == w2["round"] and w1["stack_trace"] == "true" and w2["stack_trace"] == "false"]) if warm else None
    res = {"run": r, "exceptions": exc, "npe_default": npe, "npe_omit_disabled": npe_off, "stack_trace_cost_ratio": ratio,
           "checks": {
               "stack_trace_makes_throw_costlier": bool(ratio) and ratio > 1.5,
               "fast_throw_drops_stack_traces": bool(npe) and npe[0]["empty_stack"] > 0,
               "disabling_omit_keeps_all_traces": bool(npe_off) and npe_off[0]["empty_stack"] == 0},
           "claim": "Filling the stack trace dominates exception cost; HotSpot reuses a preallocated NPE without stack trace once the throw site is hot"}
    return res


def j7():
    r = run_java(JDK21, "java -cp /tmp/c -Xlog:class+unload=info:file=/tmp/u.log ClassLoaderLab; echo ---UNLOADLOG---; grep -c Plugin /tmp/u.log; "
                        "echo ---CDS---; java -Xlog:class+load:file=/tmp/l.log -version 2>/dev/null; grep -c 'source: shared' /tmp/l.log; wc -l < /tmp/l.log")
    main, _, rest = r["stdout"].partition("---UNLOADLOG---")
    unload_log, _, cds = rest.partition("---CDS---")
    lines = main.splitlines()
    idx = {k: next((i for i, l in enumerate(lines) if l.startswith(k)), -1) for k in
           ["step|loadClass Lazy", "init|Lazy", "step|forName Lazy"]}
    ident = kv_lines(main, "identity")
    unl = kv_lines(main, "unload")
    cds_n = [int(x) for x in cds.split()]
    res = {"run": r, "identity": ident, "unload": unl, "plugin_unload_log_lines": int(unload_log.strip() or 0),
           "hello_world_classes": {"shared": cds_n[0] if cds_n else None, "total": cds_n[1] if len(cds_n) > 1 else None},
           "checks": {
               "loadClass_does_not_initialize": idx["step|loadClass Lazy"] >= 0 and idx["init|Lazy"] > idx["step|loadClass Lazy"],
               "forName_initializes": idx["step|loadClass Lazy"] < idx["init|Lazy"] < idx["step|forName Lazy"],
               "same_name_two_loaders_two_classes": bool(ident) and ident[0]["same_class"] == "false" and ident[0]["same_name"] == "true",
               "cast_across_loaders_fails": "cast|ClassCastException" in main,
               "classes_unloaded_after_loaders_collected": bool(unl) and unl[0]["unloaded_delta"] >= 2,
               "jdk_classes_come_from_cds": len(cds_n) > 1 and cds_n[0] == cds_n[1] > 0},
           "claim": "A class is identified by (name, defining loader); loadClass links lazily, forName initializes; classes unload with their loader"}
    return res


FOUR = ["--cpus=4", "--memory=2g"]


def j8():
    r = run_java(JDK21, "java -cp /tmp/c PoolLab", limits=FOUR)
    pools = {x["queue"]: x for x in kv_lines(r["stdout"], "pool")}
    common = kv_lines(r["stdout"], "common")
    u, b, sq = pools.get("LinkedBlockingQueue_unbounded", {}), pools.get("ArrayBlockingQueue_10", {}), pools.get("SynchronousQueue", {})
    res = {"run": r, "pools": pools, "common": common, "limits": FOUR,
           "checks": {
               "unbounded_queue_never_exceeds_core": u.get("largest") == 2 and u.get("rejected") == 0,
               "unbounded_queue_runs_50x200ms_on_2_threads_about_5s": 4500 <= (u.get("ms") or 0) <= 6000,
               "bounded_queue_grows_to_max_then_rejects": b.get("largest") == 10 and b.get("rejected") == 30,
               "synchronous_queue_grows_to_max_then_rejects": sq.get("largest") == 10 and sq.get("rejected") == 40,
               "common_pool_is_cpus_minus_1": bool(common) and common[0]["common_pool_parallelism"] == common[0]["available_processors"] - 1},
           "claim": "ThreadPoolExecutor adds threads beyond core only when the queue refuses a task; commonPool parallelism = CPUs - 1"}
    return res


def j9():
    r = run_java(JDK21, "java -cp /tmp/c ContentionLab", limits=FOUR)
    counters, chm, dl = kv_lines(r["stdout"], "counter"), kv_lines(r["stdout"], "chm"), kv_lines(r["stdout"], "deadlock")
    res = {"run": r, "counters": counters, "chm": chm, "deadlock": dl, "limits": FOUR,
           "checks": {
               "all_counters_exact": bool(counters) and all(x["values_ok"] == "true" for x in counters),
               "longadder_faster_than_atomiclong_under_contention": bool(counters) and all(x["longadder_ms"] < x["atomiclong_ms"] for x in counters),
               "computeIfAbsent_creates_once_per_key": bool(chm) and all(x["computeIfAbsent_creations"] == 2000 for x in chm),
               "get_then_put_creates_duplicates": bool(chm) and all(x["get_then_put_creations"] > 2000 for x in chm),
               "deadlock_detected": bool(dl) and dl[0]["detected_threads"] == 2},
           "claim": "LongAdder spreads contention; computeIfAbsent is atomic per key on ConcurrentHashMap, get-then-put is not; ThreadMXBean finds monitor deadlocks"}
    return res


def j10():
    r = run_java(JDK21, "java --add-opens java.base/java.util=ALL-UNNAMED -cp /tmp/c CollectionsLab", limits=FOUR)
    out = r["stdout"]
    al = kv_lines(out, "arraylist"); hm = kv_lines(out, "hashmap"); pre = kv_lines(out, "hashmap_presized")
    cme = kv_lines(out, "cme"); silent = kv_lines(out, "cme_silent"); lists = kv_lines(out, "list")
    warm = [x for x in lists if x["round"] > 0]
    res = {"run": r, "arraylist": al, "hashmap": hm, "hashmap_presized": pre, "cme": cme, "cme_silent": silent, "lists": lists, "limits": FOUR,
           "checks": {
               "arraylist_grows_by_half": bool(al) and al[0]["capacities"].startswith("0,10,15,22,33,49"),
               "hashmap_resizes_after_threshold_075": bool(hm) and hm[0]["resizes"].startswith("size1->table16,size13->table32,size25->table64"),
               "foreach_remove_throws_cme": bool(cme) and cme[0]["thrown"] == "true",
               "remove_second_to_last_skips_last_silently": bool(silent) and silent[0]["list"] == "[1;2;4]",
               "linkedlist_get_middle_much_slower": bool(warm) and all(x["linkedlist_get_middle_x2000_us"] > 100 * max(1, x["arraylist_get_middle_x2000_us"]) for x in warm)},
           "claim": "ArrayList grows by 1.5x; HashMap doubles when size exceeds capacity x 0.75; iterators are fail-fast only on a best-effort basis"}
    return res


def j13():
    """JFR on the GcLab workload (roomy heap): throughput without JFR, with settings=default and settings=profile;
    then the top allocation samples and execution samples from the recording."""
    script = ("for i in 1 2; do java -cp /tmp/c -Xms768m -Xmx768m GcLab 8 50000; done; echo ---DEFAULT---; "
              "for i in 1 2; do java -cp /tmp/c -Xms768m -Xmx768m -XX:StartFlightRecording=filename=/tmp/d$i.jfr,settings=default GcLab 8 50000 2>/dev/null; done; echo ---PROFILE---; "
              "for i in 1 2; do java -cp /tmp/c -Xms768m -Xmx768m -XX:StartFlightRecording=filename=/tmp/p$i.jfr,settings=profile GcLab 8 50000 2>/dev/null; done; echo ---ALLOC---; "
              r"jfr print --events jdk.ObjectAllocationSample /tmp/p1.jfr | grep -E 'objectClass' | sed -E 's/ *objectClass = //; s/ \(classLoader.*//' | sort | uniq -c | sort -rn | head -5; "
              r"echo ---EXEC---; jfr print --events jdk.ExecutionSample --stack-depth 1 /tmp/p1.jfr | grep -A1 'stackTrace = \[' | grep -vE 'stackTrace|--' | sed -E 's/ line:.*//; s/^ +//' | sort | uniq -c | sort -rn | head -5; "
              "echo ---SIZE---; ls -l /tmp/d1.jfr /tmp/p1.jfr | awk '{print $5}'")
    r = run_java(JDK21, script)
    o = r["stdout"]
    base, _, rest = o.partition("---DEFAULT---")
    dflt, _, rest = rest.partition("---PROFILE---")
    prof, _, rest = rest.partition("---ALLOC---")
    alloc, _, rest = rest.partition("---EXEC---")
    execs, _, size = rest.partition("---SIZE---")
    ops = lambda t: [x["ops_per_s"] for x in kv_lines(t, "gc")]
    top = lambda t: [l.strip() for l in t.strip().splitlines() if l.strip()]
    b, d, p = ops(base), ops(dflt), ops(prof)
    res = {"run": r, "ops_per_s": {"no_jfr": b, "jfr_default": d, "jfr_profile": p}, "top_allocation_samples": top(alloc),
           "top_execution_samples": top(execs), "recording_bytes": [int(x) for x in size.split()],
           "checks": {
               "recordings_contain_allocation_samples": bool(top(alloc)) and "byte[]" in top(alloc)[0],
               "recordings_contain_execution_samples": bool(top(execs)) and "GcLab" in " ".join(top(execs)),
               "default_profile_costs_under_10_percent": bool(b) and bool(d) and min(d) >= 0.9 * max(b)},
           "claim": "JFR shows where allocation and CPU go; the default settings are cheap enough to leave on"}
    return res


def j14():
    """Async defaults by CPU count. CompletableFuture uses the common pool only when its parallelism > 1;
    otherwise a new thread per task (ThreadPerTaskExecutor in CompletableFuture.java)."""
    mount = f"{JAVA11_DIR.as_posix()}:/lab11:ro"
    res = {"cases": {}}
    for image, tag, cpus in [(JDK21, "21", 1), (JDK21, "21", 2), (JDK21, "21", 4), (JDK11, "11", 2)]:
        cmd = ["run", "--rm", f"--cpus={cpus}", "--memory=1g", "-v", mount, "-w", "/lab11", image, "sh", "-c",
               "mkdir -p /tmp/c && javac -d /tmp/c AsyncLab.java && java -cp /tmp/c AsyncLab"]
        code, out, err = docker(cmd, 300)
        res["cases"][f"jdk{tag}_{cpus}cpu"] = {"exit": code, "stdout": out, "async": kv_lines(out, "async"), "pstream": kv_lines(out, "pstream")}
    a = lambda k: (res["cases"][k]["async"] or [{}])[0]
    p = lambda k: (res["cases"][k]["pstream"] or [{}])[0]
    res["checks"] = {
        "one_and_two_cpus_new_thread_per_async_task": all(a(k).get("distinct_threads") == 20 and a(k).get("all_common_pool_workers") == "false"
                                                          for k in ("jdk21_1cpu", "jdk21_2cpu", "jdk11_2cpu")),
        "four_cpus_async_runs_on_3_common_pool_workers": a("jdk21_4cpu").get("distinct_threads") == 3 and a("jdk21_4cpu").get("all_common_pool_workers") == "true",
        "parallel_stream_uses_caller_plus_workers": all(p(k).get("includes_main") == "true" for k in res["cases"]),
        "parallel_stream_two_way_on_1_and_2_cpus": all(p(k).get("distinct_threads") == 2 for k in ("jdk21_1cpu", "jdk21_2cpu"))}
    res["claim"] = "On 1-2 CPUs runAsync without an executor starts one thread per task; parallelStream runs on the caller plus the common pool"
    return res


def j15():
    r = run_java(JDK21, "java -cp /tmp/c GenericsLab")
    out = r["stdout"]
    er, pol, br, arr, sig = (kv_lines(out, k) for k in ("erasure", "pollution", "bridge", "array", "signature"))
    cce = next((x for x in pol if "cce_at_read" in x), {})
    res = {"run": r, "erasure": er, "pollution": pol, "bridge": br, "array": arr, "signature": sig,
           "checks": {
               "list_of_string_and_integer_share_one_class": bool(er) and er[0]["same_class"] == "true",
               "raw_add_succeeds_then_cast_fails_at_read": any(x.get("size_after_raw_add") == 1 for x in pol) and cce.get("cce_at_read") == "true",
               "read_as_object_does_not_fail": any(x.get("read_as_object_ok") == "true" for x in pol),
               "compiler_generates_bridge_method": any(x["param"] == "Object" and x["bridge"] == "true" for x in br),
               "arrays_check_stores_at_run_time": bool(arr) and arr[0].get("array_store_exception") == "true",
               "declared_generic_signature_kept": bool(sig) and sig[0]["field_generic_type"] == "java.util.List<java.lang.String>"},
           "claim": "Type arguments are erased; the compiler inserts casts at use sites, so heap pollution fails where the value is read"}
    return res


def j16():
    res = {"cases": {}}
    for tag, opt in [("default", ""), ("no_escape_analysis", "-XX:-DoEscapeAnalysis ")]:
        r = run_java(JDK21, f"java {opt}-cp /tmp/c LambdaLab")
        res["cases"][tag] = {"run": r, "identity": kv_lines(r["stdout"], "identity"), "class": kv_lines(r["stdout"], "class"), "alloc": kv_lines(r["stdout"], "alloc")}
    d, n = res["cases"]["default"], res["cases"]["no_escape_analysis"]
    warm = lambda c: [x for x in c["alloc"] if x["round"] > 0]
    res["checks"] = {
        "noncapturing_lambda_is_one_shared_instance": bool(d["identity"]) and d["identity"][0]["noncapturing_same"] == "true",
        "capturing_lambda_is_new_per_evaluation": bool(d["identity"]) and d["identity"][0]["capturing_same"] == "false",
        "lambda_class_is_hidden": bool(d["class"]) and d["class"][0]["hidden"] == "true",
        "noncapturing_allocates_nothing_after_warmup": bool(warm(d)) and all(x["noncapturing_escaping_bytes"] == 0 for x in warm(d)),
        "escaping_capturing_lambda_16_bytes_per_call": bool(warm(d)) and all(x["capturing_escaping_bytes"] == 16 * x["calls"] for x in warm(d)),
        "escape_analysis_removes_local_capturing_lambda": bool(warm(d)) and all(x["capturing_local_bytes"] == 0 for x in warm(d)),
        "without_escape_analysis_local_lambda_allocates": bool(warm(n)) and all(x["capturing_local_bytes"] >= 16 * x["calls"] for x in warm(n))}
    res["claim"] = "A non-capturing lambda is a cached singleton; a capturing lambda allocates per evaluation unless escape analysis removes it"
    return res


def j17():
    r = run_java(JDK21, "java -cp /tmp/c StreamLab", limits=FOUR)
    out = r["stdout"]
    lazy, lsort, box, tomap, tol, pse, psp = (kv_lines(out, k) for k in ("lazy", "lazy_sorted", "boxing", "tomap", "tolist", "parallel_side_effect", "parallel_speed"))
    warm = [x for x in box if x["round"] > 0]
    small = [x for x in psp if x["size"] == 1000 and x["round"] > 0]
    big = [x for x in psp if x["size"] == 10_000_000 and x["round"] > 0]
    res = {"run": r, "lazy": lazy, "lazy_sorted": lsort, "boxing": box, "tomap": tomap, "tolist": tol,
           "parallel_side_effect": pse, "parallel_speed": psp, "limits": FOUR,
           "checks": {
               "findFirst_stops_after_a_few_elements": bool(lazy) and lazy[0]["map_calls"] < 100,
               "sorted_forces_every_element": bool(lsort) and lsort[0]["map_calls"] == lsort[0]["elements"],
               "boxed_stream_allocates_tens_of_bytes_per_element": bool(warm) and all(x["boxed_bytes"] >= 16 * x["n"] for x in warm),
               "primitive_stream_allocates_almost_nothing": bool(warm) and all(x["primitive_bytes"] < 100_000 for x in warm),
               "same_results": bool(box) and all(x["same"] == "true" for x in box),
               "toMap_duplicate_key_throws": bool(tomap) and tomap[0].get("illegal_state") == "true",
               "stream_toList_is_unmodifiable": bool(tol) and tol[0]["stream_toList_mutable"] == "false",
               "parallel_forEach_add_loses_or_fails": bool(pse) and all(x["foreach_add"] != "size_100000" for x in pse),
               "parallel_collect_is_exact": bool(pse) and all(x["collect"] == 100000 for x in pse),
               "parallel_slower_for_1000_elements": bool(small) and all(x["par_us"] > x["seq_us"] for x in small),
               "parallel_faster_for_10M_elements": bool(big) and all(x["par_us"] * 2 < x["seq_us"] for x in big)},
           "claim": "Streams are lazy except at barriers like sorted(); boxing allocates per element; side effects in parallel streams lose data"}
    return res


def j18():
    r = run_java(JDK21, "java -cp /tmp/c ModernLab")
    out = r["stdout"]
    rec, arr, ser, sea, sw, pat, ref, nn = (kv_lines(out, k) for k in ("record", "record_array", "record_serial", "sealed", "switch", "pattern", "reflect", "nested_null"))
    res = {"run": r, "record": rec, "record_array": arr, "record_serial": ser, "sealed": sea, "switch": sw, "pattern_line": [l for l in out.splitlines() if l.startswith("pattern|")], "reflect": ref, "nested_null": nn,
           "checks": {
               "generated_equals_hashcode_tostring": any(x.get("equals") == "true" and x.get("same_hash") == "true" for x in rec),
               "compact_constructor_validates": any(x.get("compact_ctor_rejects") == "true" for x in rec),
               "array_component_compared_by_reference": any(x.get("equals") == "false" and x.get("arrays_equal") == "true" for x in arr),
               "array_component_mutable_through_accessor": any(x.get("mutated_through_accessor") == "changed" for x in arr),
               "deserialization_calls_canonical_constructor": bool(ser) and ser[0]["ctor_calls_write_then_read"] == 2,
               "sealed_permits_listed": bool(sea) and sea[0]["is_sealed"] == "true",
               "switch_without_case_null_throws_npe": any(x.get("null_without_case_null") == "NullPointerException" for x in sw),
               "record_pattern_guard_and_case_null_work": "pattern|diagonal point 3|point 1,2|string of 3|null|other" in out,
               "record_is_final_and_extends_Record": bool(ref) and ref[0]["is_final"] == "true" and ref[0]["super"] == "Record",
               "nested_pattern_matches_null_component_only_when_unconditional": bool(nn) and nn[0] == {"box_object": "true", "box_var": "true", "box_string": "false", "sbox_charsequence": "true", "sbox_string": "false"}},
           "claim": "Records generate accessors/equals/hashCode/toString and deserialize through the canonical constructor; sealed switches are exhaustive"}
    return res


COMPILE_CASES = [   # file, javac --release (None = 21), text javac must print
    ("SealedMissing.java", None, "does not cover all possible input values"),
    ("Dominated.java", None, "dominated by a preceding case label"),
    ("RecordField.java", None, "field declaration must be static"),
    ("Invariance.java", None, "ArrayList<String> cannot be converted to List<Object>"),
    ("StrictComparable.java", None, "cannot be applied to given types"),
    ("EffectivelyFinal.java", None, "must be final or effectively final"),
    ("RecordOn11.java", 11, "records are not supported in -source 11"),
    ("ToListOn11.java", 11, "cannot find symbol"),
    ("SwitchPatternOn17.java", 17, "patterns in switch statements are not supported in -source 17"),
]


def j19():
    """javac must reject each fixture; SwitchPatternOn17 must compile on 21 (control)."""
    mount = f"{COMPILE_FAIL_DIR.as_posix()}:/cf:ro"
    parts = []
    for f, rel, _ in COMPILE_CASES:
        flag = f"--release {rel} " if rel else ""
        parts.append(f"echo '@@{f}|{rel or 21}'; javac {flag}-d /tmp/o {f} 2>&1; echo \"@@exit=$?\"")
    parts.append("echo '@@control|21'; javac -d /tmp/o SwitchPatternOn17.java 2>&1; echo \"@@exit=$?\"")
    cmd = ["run", "--rm", *LIMITS, "-v", mount, "-w", "/cf", JDK21, "sh", "-c", "mkdir -p /tmp/o && " + " ; ".join(parts)]
    code, out, err = docker(cmd, 300)
    cases, cur = {}, None
    for line in out.splitlines():
        if line.startswith("@@exit="):
            cases[cur]["exit"] = int(line[7:]); continue
        if line.startswith("@@"):
            name, rel = line[2:].split("|"); cur = name if name != "control" else "control_SwitchPatternOn17_on_21"
            cases[cur] = {"release": int(rel), "output": []}; continue
        if cur:
            cases[cur]["output"].append(line)
    checks = {f"{f}_rejected_with_expected_error": cases.get(f, {}).get("exit", 0) != 0 and any(msg in l for l in cases.get(f, {}).get("output", []))
              for f, _, msg in COMPILE_CASES}
    checks["switch_pattern_compiles_on_21"] = cases.get("control_SwitchPatternOn17_on_21", {}).get("exit") == 0
    return {"run": {"command": "docker " + " ".join(cmd[:8]) + " ...", "exit": code, "stderr": err[-2000:]}, "cases": cases, "checks": checks,
            "claim": "javac enforces exhaustiveness, pattern dominance, record shape, generic invariance and effectively-final captures; --release 11/17 lack these features"}


def j20():
    """Strings: compact strings, += in a loop, == vs equals, UTF-16 length and normalization, locale case mapping,
    split, regex backtracking (JDK 21 memoizes only unbounded greedy group loops), Pattern reuse, G1 dedup."""
    r = run_java(JDK21, "java -cp /tmp/c StringLab && echo @@nocompact && java -XX:-CompactStrings -cp /tmp/c StringLab | grep '^compact'"
                        " && echo @@dedup_off && java -XX:+UseG1GC -cp /tmp/c DedupLab"
                        " && echo @@dedup_on && java -XX:+UseG1GC -XX:+UseStringDeduplication -cp /tmp/c DedupLab")
    out = r["stdout"]
    main, rest = (out.split("@@nocompact", 1) + [""])[:2]
    nocomp, rest = (rest.split("@@dedup_off", 1) + [""])[:2]
    doff, don = (rest.split("@@dedup_on", 1) + [""])[:2]
    comp, conc, ident, uni, case, split, bt, pat = (kv_lines(main, k) for k in ("compact", "concat", "identity", "unicode", "case", "split", "backtrack", "pattern"))
    nc = kv_lines(nocomp, "compact")
    off, on = (kv_lines(doff, "dedup") or [{}])[0], (kv_lines(don, "dedup") or [{}])[0]
    one = lambda rows: rows[0] if rows else {}
    bts = sorted(bt, key=lambda x: x["n"])
    res = {"run": r, "compact": comp, "compact_disabled": nc, "concat": conc, "identity": ident, "unicode": uni, "case": case, "split": split,
           "backtrack": bt, "pattern": pat, "dedup_off": off, "dedup_on": on,
           "checks": {
               "latin1_string_one_byte_per_char": bool(comp) and all(1000 <= x["latin1_1000_bytes"] < 1100 for x in comp),
               "one_non_latin1_char_doubles_storage": bool(comp) and all(x["one_vietnamese_char_1000_bytes"] >= 2000 for x in comp),
               "without_compact_strings_latin1_takes_two_bytes": bool(nc) and all(x["latin1_1000_bytes"] >= 2000 for x in nc),
               "plus_in_loop_allocates_quadratically": len(conc) == 3 and conc[2]["plus_bytes"] > 10 * conc[0]["plus_bytes"],
               "builder_allocates_linearly": len(conc) == 3 and conc[2]["builder_bytes"] < 5 * conc[0]["builder_bytes"],
               "constant_folding_shares_literal": one(ident).get("literal_eq_folded_constant") == "true" and one(ident).get("literal_eq_runtime_concat") == "false",
               "emoji_length_2_code_points_1": one(uni).get("emoji_length") == 2 and one(uni).get("emoji_code_points") == 1,
               "nfc_and_nfd_not_equal_until_normalized": one(uni).get("nfc_equals_nfd") == "false" and one(uni).get("equal_after_normalize") == "true",
               "turkish_uppercase_differs": one(case).get("equals_TITLE") == "false",
               "split_dot_is_regex_and_drops_trailing": one(split).get("dot_regex_parts") == 0 and one(split).get("trailing_empties_dropped") == 2 and one(split).get("limit_minus_1_keeps") == 4,
               "classic_nested_plus_is_fast_on_21": bool(bts) and all(x["classic_nested_plus_ms"] < 50 for x in bts),
               "bounded_group_grows_exponentially": len(bts) == 4 and bts[-1]["bounded_group_ms"] > 8 * max(bts[0]["bounded_group_ms"], 1),
               "possessive_rewrite_is_fast_and_equivalent": bool(bts) and all(x["possessive_ms"] < 50 and x["same"] == "true" for x in bts),
               "string_matches_allocates_more_than_precompiled": bool(pat) and all(x["string_matches_bytes"] > 5 * x["precompiled_bytes"] for x in pat),
               "g1_dedup_shrinks_heap": bool(off) and bool(on) and on.get("heap_used_after_6_gcs_kb", 10**9) < 0.6 * off.get("heap_used_after_6_gcs_kb", 0)},
           "claim": "String storage, concatenation, identity, Unicode and regex costs as measured on JDK 21"}
    return res


def j21():
    """equals/hashCode/compareTo contracts: what HashSet, TreeSet and List.contains do when they are broken."""
    r = run_java(JDK21, "java -cp /tmp/c ObjectLab")
    out = r["stdout"]
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    nh, mk, sy, co, bd, en, cl, ih = (g(k) for k in ("no_hashcode", "mutable_key", "symmetry", "comparator_overflow", "bigdecimal", "entity_id_hash", "clone", "identity_hash"))
    res = {"run": r, "no_hashcode": nh, "mutable_key": mk, "symmetry": sy, "comparator_overflow": co, "bigdecimal": bd, "entity_id_hash": en, "clone": cl, "identity_hash": ih,
           "checks": {
               "equals_without_hashcode_duplicates_in_hashset": nh.get("hashset_size") == 2 and nh.get("contains_new_equal") == "false",
               "mutated_key_is_lost_but_still_iterated": mk.get("contains_after_change") == "false" and mk.get("remove_after_change") == "false" and mk.get("still_seen_by_iterator") == "true",
               "subclass_equals_breaks_symmetry": sy.get("p_equals_cp") == "true" and sy.get("cp_equals_p") == "false",
               "subtraction_comparator_sorts_wrongly": co.get("subtract_sorted") != co.get("compare_sorted") and co.get("compare_sorted") == "[-2147483648,-1,0,1,2147483647]",
               "bigdecimal_hashset_2_treeset_1": bd.get("hashset_size") == 2 and bd.get("treeset_size") == 1,
               "id_based_hash_loses_entity_after_save": en.get("contains_after_id_assigned") == "false",
               "clone_is_shallow": cl.get("same_list_object") == "true",
               "integer_cache_ends_at_127": ih.get("integer_cache_127") == "true" and ih.get("integer_cache_128") == "false"},
           "claim": "Broken equals/hashCode/compareTo contracts make collections lose, duplicate or misorder elements without an error"}
    return res


def j22():
    """Collection API contracts: Arrays.asList, List.of, views vs copies, subList, comparator-defined sets, remove overloads,
    nulls, Map.of iteration order across 5 JVM runs, sequenced collections (Java 21)."""
    r = run_java(JDK21, "java -cp /tmp/c CollectionApiLab && for i in 1 2 3 4 5; do java -cp /tmp/c CollectionApiLab order; done")
    out = r["stdout"]
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    keys = ("arrays_aslist", "list_of", "views", "sublist", "treeset_comparator", "remove_overload", "nulls", "get_null_ambiguity", "sequenced")
    rows = {k: g(k) for k in keys}
    orders = [x["keys"] for x in kv_lines(out, "mapof_order")]
    a, lo, v, sl, tc, ro, nu, gn, sq = (rows[k] for k in keys)
    res = {"run": r, **rows, "mapof_orders": orders,
           "checks": {
               "arrays_aslist_fixed_size_writes_through": a.get("set") == "ok" and a.get("array_changed") == "true" and a.get("add") == "UnsupportedOperationException",
               "list_of_rejects_null_even_in_contains": lo.get("null_element") == "NullPointerException" and lo.get("contains_null") == "NullPointerException",
               "unmodifiable_is_view_copyOf_is_copy": v.get("unmodifiable_view_size") == 3 and v.get("copyOf_size") == 2,
               "sublist_invalid_after_parent_change": sl.get("write_through") == "true" and sl.get("use_sub_after_parent_change") == "ConcurrentModificationException",
               "treeset_uniqueness_follows_comparator": tc.get("size") == 2 and tc.get("contains_zz") == "true",
               "remove_int_is_index": ro.get("remove_int_1") == "[10, 30]" and ro.get("remove_Integer_1") == "[10, 20, 30]",
               "null_rules_differ_by_map": nu.get("hashmap_null_key") == "ok" and nu.get("treemap_null_key") == "NullPointerException" and nu.get("chm_null_value") == "NullPointerException",
               "get_returns_null_for_absent_and_null_value": gn.get("get_present_null") == "null" and gn.get("get_absent") == "null" and gn.get("containsKey_present") == "true",
               "mapof_order_changes_between_runs": len(orders) == 5 and len(set(orders)) > 1,
               "reversed_is_live_view": sq.get("reversed_is_view_sees_d") == "true"},
           "claim": "Collection factories and views have contracts (fixed size, no nulls, live views, unspecified order) that fail at run time"}
    return res


def j23():
    """java.time: DST gap/overlap, Period vs Duration, week-based year (YYYY), shared SimpleDateFormat, default zone in a container,
    historical offsets of Asia/Ho_Chi_Minh, Instant.now() precision."""
    r = run_java(JDK21, "java -cp /tmp/c TimeLab && echo @@tz && TZ=Asia/Ho_Chi_Minh java -cp /tmp/c TimeLab zone-only")
    out = r["stdout"]
    main, tzpart = (out.split("@@tz", 1) + [""])[:2]
    g = lambda k, t=main: (kv_lines(t, k) or [{}])[0]
    z, d, pd, wy, sf, si, pr = (g(k) for k in ("zone", "dst", "period_vs_duration", "week_year", "shared_formatter", "same_instant", "precision"))
    wf = {x["locale"]: x for x in kv_lines(main, "week_fields")}
    ztz = g("zone", tzpart)
    res = {"run": r, "zone": z, "zone_with_tz_env": ztz, "dst": d, "period_vs_duration": pd, "week_year": wy, "shared_formatter": sf,
           "same_instant": si, "precision": pr, "legacy_date": g("legacy_date"), "week_fields": wf,
           "checks": {
               "container_default_zone_is_utc": z.get("system_default") in ("Etc/UTC", "UTC", "GMT"),
               "tz_env_sets_default_zone": ztz.get("system_default") == "Asia/Ho_Chi_Minh",
               "gap_time_moves_forward": d.get("gap_0230_becomes") == "03:30-04:00" and d.get("gap_valid_offsets") == 0,
               "overlap_picks_earlier_offset": d.get("overlap_0130_default") == "-04:00" and d.get("overlap_later") == "-05:00",
               "plusDays_keeps_wall_clock_plusHours_does_not": pd.get("plusDays_1") == "2026-03-08T12:00" and pd.get("plusHours_24") == "2026-03-08T13:00",
               "dst_day_has_23_hours": pd.get("hours_between_noon_and_next_noon") == 23,
               "month_end_is_clamped": pd.get("jan31_plus_1_month") == "2026-02-28",
               "YYYY_gives_next_year_in_late_december": str(wy.get("YYYY_US", "")).startswith("2027") and str(wy.get("yyyy", "")).startswith("2026"),
               "uk_minimal_days_4_us_vi_1": wf.get("en-GB", {}).get("minimal_days") == 4 and wf.get("en-US", {}).get("minimal_days") == 1
                   and wf.get("vi-VN", {}).get("minimal_days") == 1,
               "YYYY_errs_the_other_way_under_uk": str(wf.get("en-GB", {}).get("dec28_2026", "")).startswith("2026")
                   and str(wf.get("en-GB", {}).get("jan01_2027", "")).startswith("2026"),
               "YYYY_matches_yyyy_mid_december": all(str(x.get("dec15_2026", "")).startswith("2026") for x in wf.values()) and len(wf) == 3,
               "shared_simpledateformat_corrupts": sf.get("simpledateformat_wrong", 0) + sf.get("simpledateformat_threw", 0) > 0,
               "shared_datetimeformatter_is_safe": sf.get("datetimeformatter_wrong") == 0,
               "hcm_was_utc_plus_8_in_1970": si.get("hcm_offset_1970") == "+08:00" and si.get("hcm_offset_2026") == "+07:00",
               "instant_now_has_sub_microsecond_digits": pr.get("with_sub_microsecond_digits", 0) > pr.get("samples", 1) // 2},
           "claim": "Correct time handling depends on zone rules, Period vs Duration, pattern letters and thread-safe formatters"}
    return res


def j24():
    """I/O: unbuffered vs buffered byte reads/writes, data left in a BufferedWriter, leaked Files.lines under a 128-file limit,
    direct buffer limit = -Xmx, deserialization filter; default charset and file-name encoding on JDK 11 vs 21 with LC_ALL=C."""
    r = run_java(JDK21, "java -cp /tmp/c IoLab && echo @@direct && java -Xmx64m -cp /tmp/c IoLab direct")
    out = r["stdout"]
    main, dpart = (out.split("@@direct", 1) + [""])[:2]
    g = lambda k, t=main: (kv_lines(t, k) or [{}])[0]
    rd = [x for x in kv_lines(main, "read") if x["round"] > 0]
    wr = kv_lines(main, "write")
    un, fl, sfil = g("unflushed"), g("fd_leak"), g("serial_filter")
    dr = kv_lines(dpart, "direct")
    mount = f"{JAVA_DIR.as_posix()}:/lab:ro"
    cmd = ["run", "--rm", *LIMITS, "--ulimit", "nofile=128:128", "-v", mount, "-w", "/lab", JDK21, "sh", "-c",
           "mkdir -p /tmp/c && javac -nowarn -d /tmp/c IoLab.java && java -cp /tmp/c IoLab fdlimit; java -cp /tmp/c IoLab fdlimit-close"]
    code, fout, ferr = docker(cmd, 300)
    fdl = {("close" if x["close"] == "true" else "leak"): x for x in kv_lines(fout, "fd_limit")}
    m11 = f"{JAVA11_DIR.as_posix()}:/lab11:ro"
    cs = {}
    for image, tag in [(JDK21, "21"), (JDK11, "11")]:
        for loc in ("default", "C"):
            env = [] if loc == "default" else ["-e", "LANG=C", "-e", "LC_ALL=C"]
            c = ["run", "--rm", *LIMITS, *env, "-v", m11, "-w", "/lab11", image, "sh", "-c",
                 # javac without -encoding reads the source in the locale's charset (JDK 11 + LC_ALL=C: US-ASCII); record that, then build with UTF-8
                 "mkdir -p /tmp/e /tmp/d; javac -d /tmp/e CharsetLab.java >/dev/null 2>/tmp/je; X=$?; "
                 "E=$(grep -m1 -o 'unmappable character[^|=]*' /tmp/je | tr -d '|='); "
                 "echo \"javac|default_encoding_exit=$X|first_error=$E\"; "
                 "V=$(java -version 2>&1 | head -1 | tr -d '|=\\\"'); echo \"jver|version=$V\"; "
                 "javac -encoding UTF-8 -d /tmp/d CharsetLab.java && java -cp /tmp/d CharsetLab"]
            cc, co, ce = docker(c, 300)
            cs[f"jdk{tag}_{loc}"] = {"exit": cc, **((kv_lines(co, "javac") or [{}])[0]), **((kv_lines(co, "jver") or [{}])[0]),
                                     **((kv_lines(co, "charset") or [{}])[0]), "stderr": ce[-500:]}
    res = {"run": r, "read": kv_lines(main, "read"), "write": wr, "unflushed": un, "fd_leak": fl, "serial_filter": sfil, "direct": dr,
           "fd_limit": {"command": "docker " + " ".join(cmd), "exit": code, "cases": fdl, "stderr": ferr[-500:]}, "charset": cs,
           "checks": {
               "unbuffered_single_byte_read_at_least_10x_slower": bool(rd) and all(x["unbuffered_read_byte_ms"] > 10 * max(x["buffered_read_byte_ms"], 1) for x in rd),
               "unbuffered_single_byte_write_at_least_10x_slower": bool(wr) and all(x["unbuffered_write_byte_ms"] > 10 * max(x["buffered_write_byte_ms"], 1) for x in wr),
               "same_bytes_read": bool(rd) and all(x["same"] == "true" for x in rd),
               "buffered_writer_holds_data_until_close": un.get("file_size_before_close") == 0 and un.get("file_size_after_close") == 100,
               "try_with_resources_adds_no_fds": fl.get("added_with_try_with_resources") == 0,
               "leaked_lines_hit_128_file_limit": fdl.get("leak", {}).get("completed_calls", 2000) < 2000 and "Too many open files" in str(fdl.get("leak", {}).get("error")),
               "closed_lines_survive_128_file_limit": fdl.get("close", {}).get("completed_calls") == 2000,
               "direct_memory_limit_equals_heap_max": any("limit: 67108864" in str(x.get("error", "")) for x in dr),
               "serial_filter_rejects_unlisted_class": sfil.get("second") == "rejected",
               "jdk11_javac_without_encoding_fails_in_C_locale": cs.get("jdk11_C", {}).get("default_encoding_exit", 0) != 0
                   and "unmappable character" in str(cs.get("jdk11_C", {}).get("first_error", "")),
               "jdk21_javac_reads_utf8_in_C_locale": cs.get("jdk21_C", {}).get("default_encoding_exit") == 0,
               "jdk11_C_locale_default_is_ascii": cs.get("jdk11_C", {}).get("default_charset") == "US-ASCII" and cs["jdk11_C"].get("default_round_trip_equals") == "false",
               "jdk21_default_is_utf8_even_with_C_locale": cs.get("jdk21_C", {}).get("default_charset") == "UTF-8" and cs["jdk21_C"].get("read_back_as_utf8_equals") == "true",
               "C_locale_breaks_vietnamese_file_names_on_both": all(cs.get(k, {}).get("vietnamese_file_name") == "InvalidPathException" for k in ("jdk11_C", "jdk21_C")),
               "utf8_locale_works_on_both": all(cs.get(k, {}).get("default_round_trip_equals") == "true" and cs[k].get("vietnamese_file_name") == "created" for k in ("jdk11_default", "jdk21_default"))},
           "claim": "Buffering, closing and charset choices decide I/O speed, correctness and resource use"}
    return res


LINKAGE_DIR = HERE / "linkage"      # J25: Greeter v1/v2 and an App compiled against v2


def j25():
    """Errors: OOM kinds and their messages (heap with humongous vs small chunks, gc_overhead attempt on Parallel and G1,
    metaspace, array, native threads under a pids limit), the JVM after a worker's OOM, ExitOnOutOfMemoryError,
    heap dump, ExceptionInInitializerError then NoClassDefFoundError, errors swallowed by submit/runAsync,
    StackOverflowError depth, NoSuchMethodError from a library version mismatch."""
    script = ("cd /tmp/c && "
              "java -Xmx32m ErrorLab heap 1024; java -Xmx32m ErrorLab heap 256; java -XX:+UseParallelGC -Xmx32m ErrorLab heap 1024; "
              "java -XX:+UseParallelGC -Xmx64m ErrorLab gc_overhead; java -XX:+UseG1GC -Xmx64m ErrorLab gc_overhead; "
              "java -XX:MaxMetaspaceSize=32m ErrorLab metaspace; java -Xmx256m ErrorLab array; java -Xmx64m ErrorLab survive; "
              "java -Xmx32m -XX:+ExitOnOutOfMemoryError ErrorLab heap 1024 >/dev/null 2>&1; echo \"exit_on_oom|exit=$?\"; "
              "java -Xmx32m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/tmp/d.hprof ErrorLab heap 1024 >/dev/null 2>&1; "
              "echo \"heap_dump|bytes=$(stat -c %s /tmp/d.hprof 2>/dev/null || echo 0)\"; "
              "java ErrorLab init; java ErrorLab executor; java ErrorLab scheduled; "
              "java -Xmx32m -Xlog:gc+init ErrorLab heap 1024 | grep -i 'region size' | head -1 | tr -d '|=' | sed 's/^/g1_init|line=/'; "
              "for i in 1 2; do java ErrorLab soe | sed \"s/^soe|/soe|xss=default|run=$i|/\"; done; "
              "java -Xint ErrorLab soe | sed 's/^soe|/soe|xss=default_xint|/'; "
              "java -Xss256k ErrorLab soe | sed 's/^soe|/soe|xss=256k|/'")
    r = run_java(JDK21, script)
    out = r["stdout"]
    mount = f"{JAVA_DIR.as_posix()}:/lab:ro"
    tcmd = ["run", "--rm", *LIMITS, "--pids-limit=200", "-v", mount, "-w", "/lab", JDK21, "sh", "-c",
            "mkdir -p /tmp/c && javac -nowarn -d /tmp/c ErrorLab.java && java -cp /tmp/c ErrorLab threads"]
    tc, tout, terr = docker(tcmd, 300)
    lmount = f"{LINKAGE_DIR.as_posix()}:/link:ro"
    lcmd = ["run", "--rm", *LIMITS, "-v", lmount, "-w", "/link", JDK21, "sh", "-c",
            "mkdir -p /tmp/v1 /tmp/v2 /tmp/app && javac -d /tmp/v1 v1/Greeter.java && javac -d /tmp/v2 v2/Greeter.java && "
            "javac -cp /tmp/v2 -d /tmp/app app/App.java && "
            "echo @@v2 && java -cp /tmp/app:/tmp/v2 App; echo @@v1 && java -cp /tmp/app:/tmp/v1 App; echo @@none && java -cp /tmp/app App"]
    lc, lout, lerr = docker(lcmd, 300)
    link = {}
    for part in lout.split("@@")[1:]:
        tag, _, body = part.partition("\n")
        link[tag.strip()] = kv_lines(body, "linkage")
    ooms = kv_lines(out, "oom")
    heaps = [x for x in ooms if x.get("kind") == "heap"]
    g1_1m, g1_256k, par_1m = (heaps + [{}, {}, {}])[:3]
    kind = lambda k: [x for x in ooms if x.get("kind") == k]
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    thr = (kv_lines(tout, "oom") or [{}])[0]
    soe = {x.get("xss"): x for x in kv_lines(out, "soe") if "depth" in x}
    sch, g1i = (kv_lines(out, "scheduled") or [{}])[0], (kv_lines(out, "g1_init") or [{}])[0]
    step = lambda tag, st: next((x for x in link.get(tag, []) if x.get("step") == st), {})
    res = {"run": r, "oom": ooms, "survive": g("survive"), "exit_on_oom": g("exit_on_oom"), "heap_dump": g("heap_dump"),
           "init": g("init"), "executor": g("executor"), "scheduled": sch, "g1_init": g1i, "soe": kv_lines(out, "soe"),
           "threads": {"command": "docker " + " ".join(tcmd), "exit": tc, "result": thr, "stderr": terr[-800:]},
           "linkage": {"command": "docker " + " ".join(lcmd), "exit": lc, "cases": link, "stderr": lerr[-800:]},
           "checks": {
               "g1_humongous_1mb_chunks_fill_under_60_percent": g1_1m.get("kb_before_error", 10**9) < 0.6 * g1_1m.get("max_heap_kb", 0),
               "smaller_chunks_fill_more_of_g1_heap": g1_256k.get("kb_before_error", 0) > g1_1m.get("kb_before_error", 10**9),
               "parallel_gc_fills_over_80_percent_with_1mb_chunks": par_1m.get("kb_before_error", 0) > 0.8 * par_1m.get("max_heap_kb", 10**9),
               "gc_overhead_attempts_end_in_java_heap_space": len(kind("gc_overhead")) == 2 and all("Java heap space" in x.get("error", "") for x in kind("gc_overhead")),
               "metaspace_oom_message": any("Metaspace" in x.get("error", "") for x in kind("metaspace")),
               "array_limit_message": any("Requested array size exceeds VM limit" in x.get("error", "") for x in kind("array")),
               "native_thread_oom_under_pids_limit": "unable to create native thread" in thr.get("error", ""),
               "jvm_survives_worker_oom": g("survive").get("worker_alive") == "false" and g("survive").get("main_allocated_8mb_after") == "true",
               "exit_on_oom_exits_with_3": g("exit_on_oom").get("exit") == 3,
               "heap_dump_written": g("heap_dump").get("bytes", 0) > 1_000_000,
               "failed_static_init_then_noclassdeffound": "ExceptionInInitializerError" in g("init").get("first_access", "")
                   and "NoClassDefFoundError:Could not initialize class" in g("init").get("second_access", ""),
               "submit_and_runAsync_swallow_errors_execute_does_not": g("executor").get("uncaught_after_submit") == 0
                   and g("executor").get("uncaught_after_execute") == 1 and g("executor").get("uncaught_after_runAsync") == 0,
               "periodic_task_stops_silently_after_one_throw": sch.get("bare_done") == "true" and sch.get("bare_runs_in_500ms") == 3
                   and sch.get("uncaught") == 0 and sch.get("guarded_runs_in_500ms", 0) > 10,
               "g1_region_size_1m_for_32m_heap": "1M" in str(g1i.get("line", "")),
               "smaller_stack_lower_depth": soe.get("256k", {}).get("depth", 10**9) < soe.get("default", {}).get("depth", 0),
               "nosuchmethod_only_when_the_call_runs": step("v1", "hello").get("value") == "hello_from_v1" and "NoSuchMethodError" in step("v1", "hi").get("error", ""),
               "missing_class_is_noclassdeffound_forname_is_cnfe": "NoClassDefFoundError" in step("none", "hello").get("error", "")
                   and step("none", "forName").get("error") == "ClassNotFoundException",
               "v2_runs_cleanly": step("v2", "hi").get("value") == "hi_from_v2"},
           "claim": "Each Error kind has its own message and cause; the JVM keeps running after OOM unless told to exit; linkage errors appear at first use"}
    return res


_LIBAPP = {}


def libapp_output():
    """Build libapp once per runner invocation (Maven, cached dependencies) and run LogLab and TestLab."""
    if "result" in _LIBAPP:
        return _LIBAPP["result"]
    mount = f"{LIBAPP_DIR.as_posix()}:/src:ro"
    script = ("cp -r /src /tmp/app && cd /tmp/app && "
              "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -30 /tmp/mvn.log; exit 3; }; "
              "CP='target/classes:target/dependency/*'; "
              "echo @@JAVA; java -version 2>&1 | head -1; echo @@J26; java -cp \"$CP\" lab.LogLab; echo @@J27; java -cp \"$CP\" lab.TestLab 2>/tmp/j27.err; echo @@J27ERR; cat /tmp/j27.err")
    cmd = ["run", "--rm", *LIMITS, "-v", f"{M2_VOLUME}:/root/.m2", "-v", mount, BUILD_IMAGE, "sh", "-c", script]
    code, out, err = docker(cmd, 1800)
    parts = {}
    for chunk in out.split("@@")[1:]:
        tag, _, body = chunk.partition("\n")
        parts[tag.strip()] = body
    _LIBAPP["result"] = {"command": "docker " + " ".join(cmd), "exit": code, "parts": parts, "stderr": err[-3000:],
                         "java_version": parts.get("JAVA", "").strip(),
                         "image": image_digests((BUILD_IMAGE,)).get(BUILD_IMAGE, "")}
    return _LIBAPP["result"]


def j26():
    """Logging (SLF4J 2.0.20, Logback 1.6.8): default config without logback.xml, cost of disabled DEBUG statements four ways,
    which calls keep the stack trace, AsyncAppender dropping INFO in front of a slow appender, MDC across pools and virtual threads."""
    lib = libapp_output()
    out = lib["parts"].get("J26", "")
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    dd = [x for x in kv_lines(out, "disabled_debug") if x["round"] > 0]
    asy_rows = kv_lines(out, "async")
    by = lambda cfg: [x for x in asy_rows if x.get("config") == cfg]
    ex, mdc, dc = g("exception_logging"), g("mdc"), g("default_config")
    res = {"build": {k: v for k, v in lib.items() if k != "parts"}, "stdout": out, "default_config": dc, "disabled_debug": kv_lines(out, "disabled_debug"),
           "exception_logging": ex, "async": asy_rows, "mdc": mdc,
           "checks": {
               "no_config_means_debug_to_console": dc.get("root_level") == "DEBUG" and dc.get("appenders") == "ConsoleAppender",
               "concat_allocates_even_when_disabled": bool(dd) and all(x["concat_bytes"] > 10 * x["calls"] for x in dd),
               "guard_allocates_nothing": bool(dd) and all(x["guarded_bytes"] < 10_000 for x in dd),
               "placeholders_allocate_less_than_concat": bool(dd) and all(x["placeholders_bytes"] < x["concat_bytes"] for x in dd),
               "throwable_last_arg_keeps_stack_trace": ex.get("throwable_last_arg_has_stack_trace") == "true" and ex.get("concatenated_has_stack_trace") == "false"
                   and ex.get("message_only_has_stack_trace") == "false",
               "two_rounds_each_config": all(len(by(c)) == 2 for c in ("default", "discardingThreshold0", "neverBlock")),
               "default_async_drops_info_keeps_warn": all(x["info_written"] < 2000 and x["warn_written"] == 20 for x in by("default")),
               "drops_are_counted_by_threshold": all(x["discarded_by_threshold"] == 2000 - x["info_written"] and x["lost_other"] == 0
                   for x in by("default") + by("neverBlock")),
               "threshold_0_keeps_all_but_blocks_caller": all(x["info_written"] == 2000 and x["discarded_by_threshold"] == 0 for x in by("discardingThreshold0"))
                   and min(x["caller_ms"] for x in by("discardingThreshold0")) > 5 * max([x["caller_ms"] for x in by("default")] + [1]),
               "never_block_does_not_block_caller_and_drops_info": all(x["caller_ms"] < 100 and x["info_written"] < 2000 for x in by("neverBlock")),
               "fluent_suppliers_allocate_unlike_guard": bool(dd) and all(x["fluent_supplier_bytes"] > 100_000 and x["guarded_bytes"] < 10_000 for x in dd),
               "mdc_not_in_pool_thread": mdc.get("in_pool_thread") == "null",
               "mdc_leaks_to_next_task_when_not_cleared": mdc.get("leaked_to_next_task") == "alice",
               "mdc_not_inherited_by_virtual_thread": mdc.get("in_virtual_thread") == "null",
               "explicit_copy_propagates": mdc.get("copied_explicitly") == "r-1"},
           "claim": "Disabled log statements still cost what their arguments cost; AsyncAppender trades INFO events for latency; MDC is thread-local"}
    return res


def j27():
    """Testing (JUnit 6.1.3, Mockito 5.24.0, AssertJ 3.27.7) via the JUnit Platform Launcher: order-dependent tests, instance per method,
    strict stubs, parameterized executions, mock defaults, mocking a final class, failure messages, Mockito's self-attach warning."""
    lib = libapp_output()
    out, err = lib["parts"].get("J27", ""), lib["parts"].get("J27ERR", "")
    orders = kv_lines(out, "order")
    byname = next((x for x in orders if "method_name_order" in x), {})
    rev = next((x for x in orders if "reverse_order" in x), {})
    dflt = next((x for x in orders if "default_run1" in x), {})
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    life, ss, par, md, mf, am = (g(k) for k in ("lifecycle", "strict_stubs", "parameterized", "mock_defaults", "mock_final", "assert_messages"))
    msg = lambda tag: next((l.split("@@", 2)[2] for l in out.splitlines() if l.startswith(f"@@{tag}@@")), "")
    res = {"build": {k: v for k, v in lib.items() if k != "parts"}, "stdout": out, "stderr": err[-3000:], "order": orders, "lifecycle": life,
           "strict_stubs": ss, "parameterized": par, "mock_defaults": md, "mock_final": mf, "assert_messages": am,
           "junit_message": msg("junit_message"), "assertj_message": msg("assertj_message"),
           "checks": {
               "order_dependent_test_passes_in_name_order": byname.get("b_seesOneItem", "").startswith("SUCCESSFUL"),
               "order_dependent_test_fails_in_reverse_order": rev.get("b_seesOneItem", "").startswith("FAILED"),
               "default_order_is_repeatable": dflt.get("default_repeatable") == "true",
               "new_instance_per_test_method": life.get("distinct_instances") == life.get("tests") == 3 and life.get("max_counter") == 1,
               "unused_stub_fails": "UnnecessaryStubbingException" in ss.get("unusedStub", ""),
               "other_argument_from_production_code_is_potential_stubbing_problem": ss.get("otherArgumentCalledFromProductionCode", "") == "FAILED:PotentialStubbingProblem",
               "other_argument_in_test_file_reported_as_unnecessary_stubbing": ss.get("otherArgumentCalledInTestFile", "") == "FAILED:UnnecessaryStubbingException"
                   and ss.get("same_file_call_returned") == 0,
               "used_stub_passes": ss.get("stubUsed", "").startswith("SUCCESSFUL"),
               "three_rows_three_executions": par.get("executions") == 3 and par.get("all_successful") == "true",
               "mock_returns_empty_not_null_for_collections": md.get("string") == "null" and md.get("int") == 0 and md.get("list_empty") == "true"
                   and md.get("optional_empty") == "true" and md.get("boxed_integer") == 0,
               "final_class_can_be_mocked": mf.get("final_class_stubbed") == "mocked",
               "assertj_message_names_missing_and_unexpected": am.get("assertj_mentions_not_found") == "true" and am.get("assertj_mentions_unexpected") == "true",
               "soft_assertions_report_all": am.get("soft_reports_all_3") == "true",
               "mockito_warns_about_self_attach": "self-attach" in err or "loaded dynamically" in err},
           "claim": "Test frameworks behave as documented: order is deterministic but not alphabetical, strict stubs fail unused stubs, mocks return empty values"}
    return res



# ---------------------------------------------------------------- wave C, batch 1 (J29-J33)

ENUM_EVOLUTION_DIR = HERE / "enum_evolution"   # J32: Status v1/v2 and an App compiled against v1
NEST_DIR = HERE / "nest"                       # J33: NestAccess compiled with --release 8 and 21
IFACE_EVOLUTION_DIR = HERE / "iface_evolution" # J30: Plugin v1/v2, OldPlugin compiled against v1, App against v2


def run_sh(image, mounts, script, timeout=900, limits=None):
    """Run `script` (sh) in a fresh container with several read-only mounts {host_dir: container_dir}."""
    vols = []
    for host, inside in mounts.items():
        vols += ["-v", f"{Path(host).as_posix()}:{inside}:ro"]
    cmd = ["run", "--rm", *(limits or LIMITS), *vols, image, "sh", "-c", script]
    code, out, err = docker(cmd, timeout)
    return {"command": "docker " + " ".join(cmd), "exit": code, "stdout": out, "stderr": err[-4000:]}


def type_profile_flags():
    """TypeProfileWidth / TypeProfileMajorReceiverPercent as -XX:+PrintFlagsFinal prints them on JDK 21 and 11 (separate so tests can replay it)."""
    flag_cmd = "java -XX:+UnlockDiagnosticVMOptions -XX:+PrintFlagsFinal -version 2>/dev/null | grep -E ' TypeProfile(Width|MajorReceiverPercent) '"
    flags = {}
    for tag, image in (("jdk21", JDK21), ("jdk11", JDK11)):
        fo = docker(["run", "--rm", image, "sh", "-c", flag_cmd])[1]
        flags[tag] = {m.group(1): int(m.group(2)) for m in re.finditer(r"(TypeProfileWidth|TypeProfileMajorReceiverPercent)\s*=\s*(\d+)", fo)}
        flags[tag]["raw"] = fo.strip().splitlines()
    return flags


def j29():
    """Dispatch: what javac binds statically and what the JVM binds per receiver; ns per call and C2 inlining for 1-4 receiver classes."""
    script = ("mkdir -p /tmp/c && cd /lab && javac -nowarn -d /tmp/c DispatchLab.java && java -cp /tmp/c DispatchLab && "
              "for rep in 1 2 3; do for k in 1 2 3 4; do for kind in iface abstract; do java -cp /tmp/c DispatchLab dispatch $k $kind; done; done; done; "
              "for k in 1 2 3 4; do echo \"@@inline|$k\"; java -XX:+UnlockDiagnosticVMOptions -XX:+PrintInlining -cp /tmp/c DispatchLab dispatch $k iface "
              "| grep -F '::area' | sed 's/^ *//' | sort -u; done")
    r = run_sh(JDK21, {JAVA_DIR: "/lab"}, script)
    flags = type_profile_flags()
    out = r["stdout"]
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    ov, fl, st, ct, br = g("overload"), g("fields"), g("static"), g("ctor"), g("bridge")
    rows = kv_lines(out, "dispatch")
    med = {}
    for kind in ("iface", "abstract"):
        for k in (1, 2, 3, 4):
            vals = [x["ns_per_call_x100"] / 100 for x in rows if x["kind"] == kind and x["types"] == k]
            med[f"{kind}_{k}"] = statistics.median(vals) if vals else None
    inline = {}
    cur = None
    for line in out.splitlines():
        if line.startswith("@@inline|"):
            cur = line.split("|")[1]; inline[cur] = []; continue
        if cur and "::area" in line:
            inline[cur].append(line.strip())
    decide = lambda k: sorted({("virtual call" if "virtual call" in l else "inline" if "inline" in l else "other") for l in inline.get(k, []) if "no static binding" not in l})
    return {"run": r, "overload": ov, "fields": fl, "static": st, "ctor": ct, "bridge": br, "dispatch_rows": rows, "median_ns_per_call": med,
            "inline_lines": inline, "type_profile_flags": flags,
            "checks": {
                "type_profile_width_2_major_90_on_21_and_11": all(flags[t].get("TypeProfileWidth") == 2 and flags[t].get("TypeProfileMajorReceiverPercent") == 90 for t in flags),
                "overload_chosen_by_static_type": ov.get("static_type_object") == "Object",
                "null_picks_most_specific_overload": ov.get("null_arg") == "String",
                "widening_beats_boxing_and_boxing_beats_varargs": ov.get("int_to_long_or_Integer") == "long" and ov.get("int_to_Object_or_varargs") == "Object",
                "fields_are_not_overridden": fl.get("field_via_parent_ref") == "parent" and fl.get("field_via_child_ref") == "child" and fl.get("method_via_parent_ref") == "child",
                "static_methods_bound_by_static_type": st.get("who_via_parent_ref") == "Parent.who",
                "private_methods_not_overridden": st.get("private_called_from_parent") == "Parent.secret",
                "override_called_from_super_constructor_sees_unset_fields": ct.get("child_field_seen_in_overridden_init") == "items=null",
                "covariant_return_adds_bridge": br.get("copy_methods_in_child") == 2 and br.get("bridge_returns") == "Parent",
                "one_receiver_inlined": decide("1") == ["inline"],
                "two_receivers_both_inlined": decide("2") == ["inline"] and len(inline.get("2", [])) >= 2,
                "three_or_more_receivers_virtual_call": decide("3") == ["virtual call"] and decide("4") == ["virtual call"],
                "megamorphic_slower_than_monomorphic": all(med.get(f"{t}_3") and med[f"{t}_1"] and med[f"{t}_3"] > 1.5 * med[f"{t}_1"] for t in ("iface", "abstract"))},
            "claim": "Overloads, fields and static methods are chosen by javac; overrides per receiver at run time; C2 inlines 1-2 receiver classes and makes a virtual call beyond that"}


COMPILE_CASES_C1 = [   # J30: file in compile_fail/, text javac 21 must print
    ("DefaultDiamond.java", "inherits unrelated defaults"),
    ("WeakerAccess.java", "attempting to assign weaker access privileges"),
    ("OverrideTypo.java", "method does not override or implement a method from a supertype"),
]


def j30():
    """Inheritance: subclass coupled to HashSet.addAll's implementation, composition, JDK Stack/Properties, Rectangle/Square, default rules, javac errors."""
    parts = [f"echo '@@{f}'; javac -d /tmp/o {f} 2>&1; echo \"@@exit=$?\"" for f, _ in COMPILE_CASES_C1]
    script = ("mkdir -p /tmp/c /tmp/o /tmp/i && cd /ie && javac -d /tmp/i v1/Plugin.java impl/OldPlugin.java && javac -cp /tmp/i -d /tmp/i v2/Plugin.java app/App.java && "
              "java -cp /tmp/i App; echo @@main; cd /lab && javac -nowarn -d /tmp/c InheritLab.java && java -cp /tmp/c InheritLab && echo @@compile && cd /cf && "
              + " ; ".join(parts))
    r = run_sh(JDK21, {JAVA_DIR: "/lab", COMPILE_FAIL_DIR: "/cf", IFACE_EVOLUTION_DIR: "/ie"}, script, 300)
    evo_text, rest = (r["stdout"].split("@@main", 1) + [""])[:2]
    evo = {}
    for x in kv_lines(evo_text, "evolve"):
        evo.update(x)
    main, comp = (rest.split("@@compile", 1) + [""])[:2]
    g = lambda k: (kv_lines(main, k) or [{}])[0]
    cnt, stk, prp, lsk, dft = g("counting"), g("stack"), g("properties"), g("liskov"), g("defaults")
    cases, cur = {}, None
    for line in comp.splitlines():
        if line.startswith("@@exit="):
            cases[cur]["exit"] = int(line[7:]); continue
        if line.startswith("@@"):
            cur = line[2:]; cases[cur] = {"output": []}; continue
        if cur:
            cases[cur]["output"].append(line)
    checks = {
        "subclass_double_counts_addAll": cnt.get("subclass_added") == 6 and cnt.get("subclass_size") == 3,
        "composition_counts_correctly": cnt.get("composition_added") == 3 and cnt.get("composition_size") == 3,
        "stack_inherits_vector_insert": stk.get("pop_order_after_add_at_0") == "2,1,99",
        "properties_put_non_string_invisible_to_getProperty": prp.get("get") == 30 and prp.get("getProperty") == "null",
        "square_breaks_rectangle_expectation": lsk.get("rectangle_area") == 20 and lsk.get("square_area") == 16,
        "class_method_wins_over_default": dft.get("class_method_wins") == "Base.method",
        "old_implementation_gets_new_default_method": evo.get("describe") == "old (default describe)",
        "old_implementation_throws_AbstractMethodError_for_new_abstract_method": evo.get("version") == "AbstractMethodError"}
    for f, msg in COMPILE_CASES_C1:
        c = cases.get(f, {})
        checks[f"{f}_rejected_with_expected_error"] = c.get("exit", 0) != 0 and any(msg in l for l in c.get("output", []))
    return {"run": r, "interface_evolution": evo, "counting": cnt, "stack": stk, "properties": prp, "liskov": lsk, "defaults": dft, "compile_cases": cases, "checks": checks,
            "claim": "A subclass depends on its superclass's self-use; composition does not; javac enforces default-method and override rules"}


def j31():
    """Encapsulation: leaking getter, unmodifiable view vs copy, kept Date, reflection on private/final/record fields; deep reflection into the JDK on 11 vs 21."""
    r = run_java(JDK21, "java -cp /tmp/c EncapLab")
    out = r["stdout"]
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    gt, vw, dt, rp, rf, rr = g("getter"), g("views"), g("date"), g("reflect_private"), g("reflect_final"), g("reflect_record")
    jdk = {}
    for image, tag, opts in [(JDK11, "jdk11", ""), (JDK21, "jdk21", ""), (JDK21, "jdk21_add_opens", "--add-opens java.base/java.util=ALL-UNNAMED ")]:
        x = run_sh(image, {JAVA11_DIR: "/lab11"}, f"mkdir -p /tmp/x && cd /lab11 && javac -d /tmp/x JdkReflectLab.java && java {opts}-cp /tmp/x JdkReflectLab", 300)
        jdk[tag] = {"exit": x["exit"], **((kv_lines(x["stdout"], "jdk_reflect") or [{}])[0]), "stderr": x["stderr"][-800:]}
    return {"run": r, "getter": gt, "views": vw, "date": dt, "reflect_private": rp, "reflect_final": rf, "reflect_record": rr, "jdk_reflect": jdk,
            "checks": {
                "getter_returning_internal_list_lets_caller_change_object": gt.get("count_after_caller_adds_through_getter") == 2,
                "unmodifiable_view_shows_later_changes": vw.get("view_size_after_owner_adds") == 3 and vw.get("view_add") == "UnsupportedOperationException",
                "copyOf_is_snapshot": vw.get("copy_size_after_owner_adds") == 2,
                "copyOf_of_immutable_list_returns_same_instance": vw.get("copyOf_of_immutable_is_same_instance") == "true",
                "kept_date_changed_by_caller": dt.get("booking_start_changed_by_caller") == "true",
                "reflection_opens_own_private_field": rp.get("count_after_reflective_replace") == 3,
                "constant_final_field_inlined_after_reflective_set": rf.get("constant_field_now") == 99 and rf.get("constant_getter_returns") == 10,
                "assigned_final_field_changed_by_reflection": rf.get("assigned_getter_returns") == 99,
                "record_field_not_settable": rr.get("set_record_field") == "IllegalAccessException",
                "jdk11_deep_reflection_allowed_with_warning": str(jdk.get("jdk11", {}).get("arraylist_elementData", "")).startswith("opened")
                    and "illegal reflective access" in jdk.get("jdk11", {}).get("stderr", ""),
                "jdk21_deep_reflection_denied": jdk.get("jdk21", {}).get("arraylist_elementData") == "InaccessibleObjectException",
                "jdk21_add_opens_allows_it": str(jdk.get("jdk21_add_opens", {}).get("arraylist_elementData", "")).startswith("opened")},
            "claim": "private stops the compiler, not a leaking getter or reflection; JDK 17+ denies deep reflection into the JDK unless --add-opens"}


def j32():
    """Enums: generated members, values() allocation, EnumSet/EnumMap, serialization, reflection, identity hash; constants added without recompiling a switch."""
    script = ("mkdir -p /tmp/c && cd /lab && javac -nowarn -d /tmp/c EnumLab.java && java -cp /tmp/c EnumLab && "
              "java -cp /tmp/c EnumLab hash 0 && java -cp /tmp/c EnumLab hash 0 && java -cp /tmp/c EnumLab hash 1000 && "
              "echo '@@javap' && javap -p -cp /tmp/c 'EnumLab$Status' && echo '@@classes' && ls /tmp/c | grep '^EnumLab' && "
              "echo '@@switchmap' && javap -c -p -cp /tmp/c EnumLab | grep -E 'SwitchMap|EnumLab.Status.ordinal'; "
              "echo '@@evolve21'; mkdir -p /tmp/a /tmp/a17 && cd /ev && javac -d /tmp/a v1/Status.java app/App.java && java -cp /tmp/a App && echo \"appmap|app_classes=$(ls /tmp/a | tr '\\n' ',')|switchmap_refs=$(javap -c -p -cp /tmp/a App | grep -cF 'SwitchMap')\" && echo '@@swap21' && "
              "javac -d /tmp/a v2/Status.java && java -cp /tmp/a App; echo '@@evolve17'; javac --release 17 -d /tmp/a17 v1/Status.java app/App.java 2>/dev/null && "
              "javac -d /tmp/a17 v2/Status.java && java -cp /tmp/a17 App")
    r = run_sh(JDK21, {JAVA_DIR: "/lab", ENUM_EVOLUTION_DIR: "/ev"}, script)
    out = r["stdout"]
    sec = lambda a, b: out.split(a, 1)[1].split(b, 1)[0] if a in out and b in out else ""
    main = out.split("@@javap", 1)[0]
    g = lambda k, t=main: (kv_lines(t, k) or [{}])[0]
    bs, vo, bd, es, sr, rf = g("basics"), g("valueof"), g("body"), g("enumset"), g("serial"), g("reflect")
    va, em, hs = kv_lines(main, "values_alloc"), kv_lines(main, "enummap"), kv_lines(main, "hash")
    javap = sec("@@javap", "@@classes")
    switchmap = sec("@@switchmap", "@@evolve21").strip().splitlines()
    ev_before = sec("@@evolve21", "@@swap21")
    ev21 = sec("@@swap21", "@@evolve17")
    ev17 = out.split("@@evolve17", 1)[1] if "@@evolve17" in out else ""
    e = lambda t, k: (kv_lines(t, k) or [{}])[0]
    h0 = [x for x in hs if x.get("before") == 0]
    h1000 = [x for x in hs if x.get("before") == 1000]
    return {"run": r, "basics": bs, "valueof": vo, "body": bd, "values_alloc": va, "enumset": es, "enummap": em, "serial": sr, "reflect": rf,
            "hash": hs, "javap_status": javap.strip().splitlines(), "switchmap_lines": switchmap,
            "evolution": {"v1": [e(ev_before, "evolve"), e(ev_before, "evolve_last"), e(ev_before, "appmap")], "v2_on_21": [e(ev21, "evolve"), e(ev21, "evolve_last")],
                          "v2_release17": [e(ev17, "evolve"), e(ev17, "evolve_last")]},
            "checks": {
                "enum_is_final_subclass_of_Enum": bs.get("is_enum_subclass") == "true" and bs.get("is_final") == "true",
                "javap_shows_VALUES_values_valueOf": all(x in javap for x in ("$VALUES", "values()", "valueOf(java.lang.String)")),
                "values_returns_new_array_each_call": bs.get("values_same_array") == "false",
                "values_allocates_32_bytes_when_escaping": bool(va) and all(x["escaping_bytes_per_call"] == 32 for x in va),
                "values_allocation_removed_when_local_after_warmup": bool(va) and va[-1]["local_bytes_per_call_x1000"] == 0,
                "valueOf_is_case_sensitive": str(vo.get("lowercase", "")).startswith("IllegalArgumentException:No enum constant"),
                "constant_body_is_anonymous_subclass": bd.get("plus_class") == "EnumLab$Op$1" and bd.get("declaring") == "EnumLab$Op",
                "enumset_switches_to_jumbo_above_64": es.get("small_impl") == "RegularEnumSet" and es.get("big_impl") == "JumboEnumSet",
                "switch_on_enum_of_same_top_level_class_uses_ordinal_directly": any("Status.ordinal" in l for l in switchmap) and not any("SwitchMap" in l for l in switchmap),
                "switch_on_enum_from_other_file_uses_switchmap_class": "App$1.class" in str(e(ev_before, "appmap").get("app_classes")) and e(ev_before, "appmap").get("switchmap_refs", 0) >= 1,
                "enum_deserializes_to_same_instance": sr.get("enum_same_instance") == "true",
                "plain_singleton_deserializes_to_new_instance": sr.get("class_singleton_same_instance") == "false" and sr.get("readResolve_singleton_same_instance") == "true",
                "reflection_cannot_create_enum_constant": "Cannot reflectively create enum objects" in str(rf.get("new_enum_constant", "")),
                "identity_hash_repeats_across_identical_runs": len(h0) == 2 and h0[0]["NEW"] == h0[1]["NEW"],
                "identity_hash_changes_after_other_hashes": bool(h0) and bool(h1000) and h0[0]["NEW"] != h1000[0]["NEW"],
                "reordered_enum_keeps_switch_by_name": e(ev21, "evolve").get("paid_via_switch") == "paid",
                "stored_ordinal_points_to_other_constant_after_insert": e(ev21, "evolve").get("stored_ordinal_1_now_means") == "PENDING",
                "new_constant_hits_default_in_statement_switch": e(ev21, "evolve_last").get("statement_switch") == "default",
                "new_constant_throws_MatchException_in_switch_expression_21": e(ev21, "evolve_last").get("expression_switch") == "MatchException",
                "release17_throws_IncompatibleClassChangeError": e(ev17, "evolve_last").get("expression_switch") == "IncompatibleClassChangeError"},
            "claim": "An enum is a final class with one instance per constant; ordinals shift when constants are inserted; switches resolve by name at run time"}


def j33():
    """Nested classes: hidden this$0/val$ fields and retained outer objects under javac 11 vs 21; access$ methods (--release 8) vs nestmates."""
    lab = {}
    for image, tag, rel in [(JDK11, "javac11", ""), (JDK21, "javac21", ""), (JDK21, "javac21_release11", "--release 11 "),
                            (JDK21, "javac21_release17", "--release 17 "), (JDK21, "javac21_release18", "--release 18 ")]:
        x = run_sh(image, {JAVA11_DIR: "/lab11"}, f"mkdir -p /tmp/x && cd /lab11 && javac {rel}-d /tmp/x InnerLeakLab.java && java -Xmx256m -cp /tmp/x InnerLeakLab && "
                   "echo '@@classes' && ls /tmp/x | tr '\\n' ' '", 300)
        o = x["stdout"]
        lab[tag] = {"exit": x["exit"], "fields": (kv_lines(o, "fields") or [{}])[0], "this": (kv_lines(o, "this") or [{}])[0],
                    "leak": (kv_lines(o, "leak") or [{}])[0], "classes": o.split("@@classes", 1)[1].split() if "@@classes" in o else [], "stderr": x["stderr"][-500:]}
    n = run_sh(JDK21, {NEST_DIR: "/nest"}, "mkdir -p /tmp/n8 /tmp/n21 && cd /nest && javac --release 8 -d /tmp/n8 NestAccess.java 2>/dev/null; javac -d /tmp/n21 NestAccess.java && "
               "echo \"access|release8=$(javap -p /tmp/n8/NestAccess.class | grep -cF 'access$')|release21=$(javap -p /tmp/n21/NestAccess.class | grep -cF 'access$')\" && "
               "javap -v /tmp/n21/NestAccess.class | grep -A1 '^NestMembers' && java -cp /tmp/n21 NestAccess", 300)
    acc = (kv_lines(n["stdout"], "access") or [{}])[0]
    f11, f21 = lab["javac11"]["fields"], lab["javac21"]["fields"]
    l11, l21 = lab["javac11"]["leak"], lab["javac21"]["leak"]
    lambdas_have_no_class_file = all(not any("$$Lambda" in c or "lambda" in c.lower() for c in lab[t]["classes"]) for t in lab)
    return {"lab": lab, "nest": {"run": n, "access_methods": acc},
            "checks": {
                "inner_class_using_outer_has_this0": "this$0" in str(f11.get("UsesOuter")) and "this$0" in str(f21.get("UsesOuter")),
                "javac11_adds_unused_this0": "this$0" in str(f11.get("IgnoresOuter")) and "this$0" in str(f11.get("anonymous_ignoring")),
                "javac21_omits_unused_this0": f21.get("IgnoresOuter") == "[]" and f21.get("anonymous_ignoring") == "[]",
                "anonymous_capture_is_val_field": "val$name" in str(f21.get("anonymous_capturing")) and "val$name" in str(f11.get("anonymous_capturing")),
                "using_outer_retains_it_on_both": l11.get("uses_outer") == "retained" and l21.get("uses_outer") == "retained",
                "unused_outer_retained_javac11_collected_javac21": l11.get("ignores_outer") == "retained" and l21.get("ignores_outer") == "collected"
                    and l11.get("anonymous_ignoring") == "retained" and l21.get("anonymous_ignoring") == "collected",
                "serializable_inner_keeps_unused_this0_on_javac21": "this$0" in str(f21.get("SerializableIgnores")) and l21.get("serializable_ignores_outer") == "retained",
                # r22 showed the omission depends on the target release, not on the javac version
                "javac21_release11_keeps_unused_this0": "this$0" in str(lab["javac21_release11"]["fields"].get("IgnoresOuter"))
                    and lab["javac21_release11"]["leak"].get("ignores_outer") == "retained",
                "omission_starts_at_release_18": "this$0" in str(lab["javac21_release17"]["fields"].get("IgnoresOuter"))
                    and lab["javac21_release18"]["fields"].get("IgnoresOuter") == "[]",
                "serializable_with_uid_still_keeps_this0": "this$0" in str(f21.get("SerialWithUid")),
                "static_nested_never_retains": l11.get("static_nested") == "collected" and l21.get("static_nested") == "collected",
                "lambda_retains_only_when_using_this": all(lab[t]["leak"].get("lambda_ignoring") == "collected" and lab[t]["leak"].get("lambda_using") == "retained" for t in lab),
                "this_in_lambda_is_outer": all(lab[t]["this"].get("in_lambda") == "InnerLeakLab" for t in lab),
                "lambdas_have_no_class_file": lambdas_have_no_class_file,
                "release8_has_access_methods_release21_none": acc.get("release8", 0) >= 1 and acc.get("release21") == 0},
            "claim": "Inner classes hold a hidden reference to the outer object when they use it (javac 11: always); nestmates removed access$ methods"}


# ---------------------------------------------------------------- wave C, batch 2 (J34-J40)

SERIAL_EVOLUTION_DIR = HERE / "serial_evolution"   # J35: Account v1/v2 with and without serialVersionUID
DATAAPP_DIR = HERE / "dataapp"                     # J36, J37: Maven project (Jackson 2 and 3, Hibernate Validator)
MODULES_DIR = HERE / "modules"                     # J38
NATIVE_DIR = HERE / "native"                       # J39
MEDIATION_DIR = HERE / "mediation"                 # J40
GRAAL_IMAGE = "ghcr.io/graalvm/native-image-community:21"
_DATAAPP = {}


def j34():
    """Reflection: retention, -parameters, generic signatures, proxies, Method.invoke vs MethodHandle vs direct call."""
    r = run_java(JDK21, "mkdir -p /tmp/p && javac -nowarn -parameters -d /tmp/p ReflectLab.java && java -cp /tmp/c ReflectLab && echo @@params && java -cp /tmp/p ReflectLab | grep '^params|'")
    out = r["stdout"]
    main, withp = (out.split("@@params", 1) + [""])[:2]
    g = lambda k, t=main: (kv_lines(t, k) or [{}])[0]
    ret, par, gen, prx = g("retention"), g("params"), g("generic"), g("proxy")
    par2 = g("params", withp)
    cost = kv_lines(main, "cost")
    last = cost[-1] if cost else {}
    return {"run": r, "retention": ret, "params_without": par, "params_with": par2, "generic": gen, "proxy": prx, "cost": cost,
            "checks": {
                "only_runtime_retention_visible": ret.get("visible_annotations") == 1 and ret.get("has_runtime") == "true",
                "parameter_names_need_dash_parameters": par.get("first") == "arg0" and par2.get("first") == "left",
                "field_keeps_generic_signature_object_does_not": gen.get("field_generic_type") == "java.util.List<java.lang.String>"
                    and gen.get("runtime_class") == "java.util.ArrayList" and gen.get("type_token") == "java.util.List<java.lang.String>",
                "proxy_routes_object_methods_to_handler": prx.get("greet") == "hi An" and prx.get("toString") == "proxy" and prx.get("handler_calls") == 2,
                "proxy_only_for_interfaces": "is not an interface" in str(prx.get("class_proxy")),
                "method_invoke_slower_than_direct": bool(last) and last["method_invoke_ns_x100"] > 3 * max(last["direct_ns_x100"], 1),
                "static_final_method_handle_close_to_direct": bool(last) and last["method_handle_ns_x100"] <= 2 * max(last["direct_ns_x100"], 1),
                "lookup_per_call_slowest": bool(last) and last["lookup_each_call_ns_x100"] > 2 * last["method_invoke_ns_x100"]},
            "claim": "Reflection sees RUNTIME annotations and generic declarations, not erased object types; Method.invoke costs more than a cached MethodHandle"}


def j35():
    """Serialization: skipped constructors, forged streams, readObject checks, serialVersionUID evolution, size vs JSON."""
    r = run_java(JDK21, "java -cp /tmp/c SerialLab")
    out = r["stdout"]
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    fl, ct, fg, fc, sz = g("fields"), g("ctor"), g("forged"), g("forged_checked"), g("size")
    evo_script = ("cd /se && for pair in 'v1 v2' 'v1uid v2uid'; do set -- $pair; rm -rf /tmp/w /tmp/r; mkdir -p /tmp/w /tmp/r; "
                  "echo \"@@$1\"; javac -d /tmp/w $1/Account.java io/Write.java && java -cp /tmp/w Write /tmp/a.ser && "
                  "javac -d /tmp/r $2/Account.java io/Read.java && java -cp /tmp/r Read /tmp/a.ser; done")
    e = run_sh(JDK21, {SERIAL_EVOLUTION_DIR: "/se"}, evo_script, 300)
    parts = {}
    for chunk in e["stdout"].split("@@")[1:]:
        tag, _, body = chunk.partition("\n")
        parts[tag.strip()] = {"write": (kv_lines(body, "write") or [{}])[0], "read": (kv_lines(body, "read") or [{}])[0]}
    no_uid, uid = parts.get("v1", {}), parts.get("v1uid", {})
    return {"run": r, "fields": fl, "ctor": ct, "forged": fg, "forged_checked": fc, "size": sz, "evolution": {"run": e, "cases": parts},
            "checks": {
                "transient_reset_static_not_written": fl.get("transient_after") == "null" and fl.get("static_after") == "changed after write",
                "serializable_constructor_skipped_first_non_serializable_runs": ct.get("range_ctor_calls_during_read") == 0 and ct.get("base_ctor_calls_during_read") == 1,
                "forged_stream_breaks_invariant": fg.get("lo") == 100 and fg.get("invariant_holds") == "false",
                "readObject_check_rejects_forged_stream": str(fc.get("result", "")).startswith("InvalidObjectException"),
                "added_field_without_uid_breaks_reading": no_uid.get("read", {}).get("result") == "InvalidClassException",
                "added_field_with_uid_reads_with_default": uid.get("read", {}).get("result") == "ok" and uid["read"].get("currency") == "null",
                "serialized_form_larger_than_json_and_names_classes": sz.get("java_serialization_bytes", 0) > sz.get("json_bytes", 10**9)
                    and sz.get("stream_mentions_class_names") == "true"},
            "claim": "Deserialization is a hidden constructor that skips validation; serialVersionUID decides whether a changed class can read old streams"}


def dataapp_output():
    """Build dataapp once per runner invocation and run JsonLab and ValidationLab."""
    if "result" in _DATAAPP:
        return _DATAAPP["result"]
    mount = f"{DATAAPP_DIR.as_posix()}:/src:ro"
    script = ("cp -r /src /tmp/app && cd /tmp/app && "
              "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -30 /tmp/mvn.log; exit 3; }; "
              "CP='target/classes:target/dependency/*'; "
              "echo @@JAVA; java -version 2>&1 | head -1; echo @@J36; java -cp \"$CP\" lab.JsonLab; echo @@J37; java -cp \"$CP\" lab.ValidationLab 2>/tmp/j37.err; "
              "echo @@J37ERR; cat /tmp/j37.err")
    cmd = ["run", "--rm", *LIMITS, "-v", f"{M2_VOLUME}:/root/.m2", "-v", mount, BUILD_IMAGE, "sh", "-c", script]
    code, out, err = docker(cmd, 1800)
    parts = {}
    for chunk in out.split("@@")[1:]:
        tag, _, body = chunk.partition("\n")
        parts[tag.strip()] = body
    _DATAAPP["result"] = {"command": "docker " + " ".join(cmd), "exit": code, "parts": parts, "stderr": err[-3000:],
                          "java_version": parts.get("JAVA", "").strip(), "image": image_digests((BUILD_IMAGE,)).get(BUILD_IMAGE, "")}
    return _DATAAPP["result"]


def j36():
    """Jackson 2.21.9 vs 3.1.9 with default settings on the same inputs."""
    d = dataapp_output()
    out = d["parts"].get("J36", "")
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    keys = ["unknown_property", "record_roundtrip", "missing_primitive", "null_primitive", "java_time_plain", "java_time_module", "float_into_object",
            "bigdecimal_scale", "big_long", "poly_known", "poly_unknown", "poly_written", "number_1001_digits", "nesting_1001", "nesting_501",
            "enum_write", "enum_read_name", "property_order", "trailing_tokens", "boot3_like_unknown_property", "boot3_like_dates", "boot3_like_null_primitive"]
    rows = {k: g(k) for k in keys}
    lim, reuse = g("limits"), kv_lines(out, "mapper_reuse")
    last = reuse[-1] if reuse else {}
    return {"build": {k: v for k, v in d.items() if k != "parts"}, "stdout": out, "rows": rows, "limits": lim, "mapper_reuse": reuse,
            "checks": {
                "j2_fails_on_unknown_property_j3_ignores": rows["unknown_property"].get("j2") == "UnrecognizedPropertyException" and str(rows["unknown_property"].get("j3", "")).startswith("Item["),
                "j2_null_into_primitive_is_zero_j3_fails": rows["null_primitive"].get("j2") == 0 and rows["null_primitive"].get("j3") == "MismatchedInputException",
                "missing_primitive_is_zero_on_both": rows["missing_primitive"].get("j2") == 0 and rows["missing_primitive"].get("j3") == 0,
                "j2_needs_module_for_java_time": rows["java_time_plain"].get("j2") == "InvalidDefinitionException",
                "j2_module_writes_arrays_and_numbers_j3_iso": "[2026,12,26]" in str(rows["java_time_module"].get("j2")) and "\"2026-12-26\"" in str(rows["java_time_module"].get("j3")),
                "untyped_floats_become_double": rows["float_into_object"].get("j2") == "Double" and rows["float_into_object"].get("j3") == "Double",
                "bigdecimal_keeps_scale": rows["bigdecimal_scale"].get("j2") == '{"amount":1.10}' and rows["bigdecimal_scale"].get("j3") == '{"amount":1.10}',
                "unknown_type_id_rejected": rows["poly_unknown"].get("j2") == "InvalidTypeIdException" and rows["poly_unknown"].get("j3") == "InvalidTypeIdException",
                "number_length_limit_1000": lim.get("j2_number") == 1000 and lim.get("j3_number") == 1000 and rows["number_1001_digits"].get("j2") == "StreamConstraintsException",
                "j3_lower_depth_higher_string_limit": lim.get("j2_depth") == 1000 and lim.get("j3_depth") == 500 and lim.get("j2_string") == 20000000 and lim.get("j3_string") == 100000000,
                "depth_501_ok_on_j2_rejected_on_j3": rows["nesting_501"].get("j2") == 1 and rows["nesting_501"].get("j3") == "StreamConstraintsException",
                "j3_enums_use_toString": rows["enum_write"].get("j2") == '"PAID"' and rows["enum_write"].get("j3") == '"paid-status"'
                    and str(rows["enum_read_name"].get("j2")) == "PAID" and str(rows["enum_read_name"].get("j3")).endswith("Exception"),
                "j3_sorts_properties": rows["property_order"].get("j2") == '{"zeta":1,"alpha":2}' and rows["property_order"].get("j3") == '{"alpha":2,"zeta":1}',
                "j3_fails_on_trailing_tokens": str(rows["trailing_tokens"].get("j2", "")).startswith("Item[") and str(rows["trailing_tokens"].get("j3", "")).endswith("Exception"),
                "boot3_like_mapper_already_ignores_unknown_and_writes_iso": str(rows["boot3_like_unknown_property"].get("j2", "")).startswith("Item[")
                    and '"2026-12-26"' in str(rows["boot3_like_dates"].get("j2")),
                "boot3_like_null_primitive_still_zero_j3_fails": rows["boot3_like_null_primitive"].get("j2") == 0 and rows["boot3_like_null_primitive"].get("j3") == "MismatchedInputException",
                "new_mapper_per_call_at_least_10x_slower": bool(last) and last["j2_new_each_us_x10"] > 10 * max(last["j2_shared_us_x10"], 1)
                    and last["j3_new_each_us_x10"] > 10 * max(last["j3_shared_us_x10"], 1)},
            "claim": "Jackson 3 changed defaults (unknown properties, null primitives, java.time, limits); mappers must be shared"}


def j37():
    """Bean Validation: what is checked, what is silently not, groups, cascading, method validation, messages, cost."""
    d = dataapp_output()
    out = d["parts"].get("J37", "")
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    text = {x["input"]: x.get("violations", "") for x in kv_lines(out, "text")}
    cost, opt, cas, grp, cls, meth, echo = g("cost"), g("optional"), g("cascade"), g("groups"), g("class_level"), g("method"), g("echo")
    loc = {x["tag"]: x["message"] for x in kv_lines(out, "locale")}
    return {"build": {k: v for k, v in d.items() if k != "parts"}, "stdout": out, "stderr": d["parts"].get("J37ERR", "")[-1500:], "text": text, "cost": cost,
            "optional": opt, "cascade": cas, "groups": grp, "class_level": cls, "method": meth, "echo": echo, "locale": loc,
            "checks": {
                "notnull_notempty_notblank_table": text.get("null") == "notBlank,notEmpty,notNull" and text.get("empty") == "notBlank,notEmpty"
                    and text.get("spaces") == "notBlank" and text.get("text") == "",
                "null_passes_size_and_email": opt.get("null_size_and_email_violations") == 0,
                "no_cascade_without_valid": "plainCustomer" not in str(cas.get("default_group")) and "validCustomer.name" in str(cas.get("default_group")),
                "container_elements_validated": "lines[1].qty" in str(cas.get("default_group")) and "tags[1]" in str(cas.get("default_group")),
                "group_constraint_only_in_its_group": "id" not in str(cas.get("default_group")).split(",") and grp.get("on_create") == "id",
                "class_level_constraint": cls.get("count") == 1,
                "method_parameter_validated": meth.get("violations") == 1,
                "user_input_in_template_not_evaluated": echo.get("expression") == "rejected: ${1+1}",
                "no_vietnamese_bundle_falls_back_to_english": loc.get("vi") == loc.get("en") == "must not be blank" and loc.get("fr") != loc.get("en"),
                "factory_costs_more_than_validate": cost.get("factory_ms", 0) > 10 and cost.get("later_validate_us", 10**6) < 1000},
            "claim": "Constraints ignore null except @NotNull family; nothing cascades without @Valid; build the factory once"}


def j38():
    """Modules: exports, services, reflection into a non-exported package, split packages, jdeps, jlink size."""
    script = ("cd /m && javac -d /tmp/mods --module-source-path src --module lab.api,lab.impl,lab.app && java -p /tmp/mods -m lab.app/lab.app.Main; "
              "echo @@peek; javac -d /tmp/pk -p /tmp/mods --module-source-path fail --module lab.peek 2>&1 | grep -m1 error; "
              "echo @@dup; javac -nowarn -d /tmp/dm --module-source-path dup --module lab.dup1,lab.dup2 >/dev/null 2>&1; "
              "javac -d /tmp/db -p /tmp/dm --module-source-path dup --module lab.both 2>&1 | grep -m1 error; "
              "mkdir -p /tmp/u && javac -d /tmp/u plain/Uses.java && echo @@duprun && java -p /tmp/dm --add-modules lab.dup1,lab.dup2 -cp /tmp/u Uses 2>&1 | head -3; "
              "echo @@jdeps; jdeps --print-module-deps /tmp/u; "
              "echo @@jlink; jlink -p /tmp/mods --add-modules lab.app,lab.impl --output /tmp/img --strip-debug --no-header-files --no-man-pages && "
              "jlink --add-modules java.base --output /tmp/base --strip-debug --no-header-files --no-man-pages && "
              "echo \"sizes|app_image_mb=$(du -sm /tmp/img | cut -f1)|base_image_mb=$(du -sm /tmp/base | cut -f1)|jdk_mb=$(du -sm $JAVA_HOME | cut -f1)|image_modules=$(/tmp/img/bin/java --list-modules | wc -l)|jdk_jmods=$(ls $JAVA_HOME/jmods | wc -l)\" && "
              "echo @@imgrun && /tmp/img/bin/java -m lab.app/lab.app.Main")
    r = run_sh(JDK21, {MODULES_DIR: "/m"}, script, 600)
    out = r["stdout"]
    sec = lambda a, b=None: (out.split(a, 1)[1].split(b, 1)[0] if b and b in out.split(a, 1)[-1] else out.split(a, 1)[-1]) if a in out else ""
    main = out.split("@@peek", 1)[0]
    mod = (kv_lines(main, "module") or [{}])[0]
    peek, dup, duprun, jd = sec("@@peek", "@@dup").strip(), sec("@@dup", "@@duprun").strip(), sec("@@duprun", "@@jdeps").strip(), sec("@@jdeps", "@@jlink").strip()
    sizes = (kv_lines(sec("@@jlink", "@@imgrun"), "sizes") or [{}])[0]
    img = (kv_lines(sec("@@imgrun"), "module") or [{}])[0]
    return {"run": r, "module": mod, "peek_error": peek, "split_package_javac": dup, "split_package_runtime": duprun, "jdeps": jd, "sizes": sizes, "image_run": img,
            "checks": {
                "service_found_without_compile_time_dependency": mod.get("greeting") == "hello An",
                "reflection_into_non_exported_package_denied": mod.get("reflect_internal") == "IllegalAccessException",
                "javac_rejects_non_exported_package": "is not visible" in peek,
                "javac_rejects_split_package": "reads package lab.shared from both" in dup,
                "runtime_rejects_split_package": "lab.shared" in duprun and ("both" in duprun or "Error" in duprun),
                "jdeps_lists_needed_modules": jd == "java.base,java.net.http,java.sql",
                "jlink_image_much_smaller_than_jdk": sizes.get("app_image_mb", 10**6) * 3 < sizes.get("jdk_mb", 0),
                "jlink_image_runs_with_four_modules": img.get("greeting") == "hello An" and sizes.get("image_modules") == 4,
                "jdk_jmods_counted": sizes.get("jdk_jmods", 0) > 50},
            "claim": "Modules turn package visibility and missing/duplicate packages into compile/start-up errors; jlink ships only needed modules"}


def j39():
    """GraalVM native image vs JVM: default build (fallback), --no-fallback with and without reflection config; startup, RSS, size, reflection."""
    script = ("mkdir -p /tmp/n && cd /tmp/n && cp /nl/NativeLab.java . && javac -d . NativeLab.java && "
              "echo \"@@jvm\"; for i in 1 2 3 4 5; do s=$(date +%s%N); java -cp . NativeLab hello >/tmp/o; e=$(date +%s%N); echo \"t|ms=$(( (e-s)/1000000 ))\"; done; cat /tmp/o; "
              "java -cp . NativeLab reflect 'NativeLab$Target'; "
              "echo \"@@build\"; "
              "s=$(date +%s); native-image -cp . NativeLab dflt >/tmp/b0.log 2>&1; echo \"build_default|exit=$?|seconds=$(( $(date +%s)-s ))|size_kb=$(du -k dflt | cut -f1)\"; "
              "grep -m1 -i 'fallback' /tmp/b0.log | tr -d '|=' | sed 's/^/build_default_note|text=/'; "
              "s=$(date +%s); native-image --no-fallback -cp . NativeLab plain >/tmp/b1.log 2>&1; echo \"build_plain|exit=$?|seconds=$(( $(date +%s)-s ))|size_kb=$(du -k plain | cut -f1)\"; "
              "grep -m1 -o 'Peak RSS: [0-9.]*GB' /tmp/b1.log | sed 's/Peak RSS: /build_plain_rss|gb=/; s/GB//'; "
              "s=$(date +%s); native-image --no-fallback -cp .:/nl/config NativeLab withcfg >/tmp/b2.log 2>&1; echo \"build_cfg|exit=$?|seconds=$(( $(date +%s)-s ))|size_kb=$(du -k withcfg | cut -f1)\"; "
              "echo \"@@default\"; ./dflt hello; "
              "echo \"@@native\"; for i in 1 2 3 4 5; do s=$(date +%s%N); ./plain hello >/tmp/o; e=$(date +%s%N); echo \"t|ms=$(( (e-s)/1000000 ))\"; done; cat /tmp/o; "
              "./plain reflect 'NativeLab$Target'; echo \"@@cfg\"; ./withcfg reflect 'NativeLab$Target'")
    vols = ["-v", f"{NATIVE_DIR.as_posix()}:/nl:ro"]
    cmd = ["run", "--rm", "--cpus=4", "--memory=6g", *vols, "--entrypoint", "sh", GRAAL_IMAGE, "-c", script]
    code, out, err = docker(cmd, 3600)
    sec = lambda a, b=None: (out.split(a, 1)[1].split(b, 1)[0] if b else out.split(a, 1)[1]) if a in out else ""
    jvm, build, dflt, nat, cfg = sec("@@jvm", "@@build"), sec("@@build", "@@default"), sec("@@default", "@@native"), sec("@@native", "@@cfg"), sec("@@cfg")
    times = lambda t: [x["ms"] for x in kv_lines(t, "t")]
    rows = lambda t, mode: [x for x in kv_lines(t, "native") if x.get("mode") == mode]
    first = lambda t, k: (kv_lines(t, k) or [{}])[0]
    jvm_hello, nat_hello, dflt_hello = (rows(jvm, "hello") or [{}])[0], (rows(nat, "hello") or [{}])[0], (rows(dflt, "hello") or [{}])[0]
    jvm_ref, nat_ref, cfg_ref = (rows(jvm, "reflect") or [{}])[0], (rows(nat, "reflect") or [{}])[0], (rows(cfg, "reflect") or [{}])[0]
    b0, b1, b2 = first(build, "build_default"), first(build, "build_plain"), first(build, "build_cfg")
    jt, nt = times(jvm), times(nat)
    med = lambda v: statistics.median(v) if v else None
    return {"run": {"command": "docker " + " ".join(cmd), "exit": code, "stdout": out, "stderr": err[-3000:]}, "image": image_digests((GRAAL_IMAGE,)),
            "jvm_ms": jt, "native_ms": nt, "jvm_median_ms": med(jt), "native_median_ms": med(nt), "jvm": jvm_hello, "native": nat_hello, "default_build_run": dflt_hello,
            "build_default": b0, "build_default_note": first(build, "build_default_note"), "build_no_fallback": b1, "build_peak_rss_gb": first(build, "build_plain_rss"),
            "build_with_config": b2, "reflect": {"jvm": jvm_ref, "native": nat_ref, "native_with_config": cfg_ref},
            "checks": {
                "builds_succeed": b0.get("exit") == 0 and b1.get("exit") == 0 and b2.get("exit") == 0,
                "default_build_falls_back_to_a_jvm": dflt_hello.get("vm") == "OpenJDK 64-Bit Server VM",
                "no_fallback_build_is_substrate_vm": nat_hello.get("vm") == "Substrate VM" and cfg_ref.get("vm") == "Substrate VM",
                "native_starts_at_least_5x_faster": bool(jt) and bool(nt) and med(nt) * 5 <= med(jt),
                "native_peak_rss_at_most_half": nat_hello.get("peak_rss_kb", 10**9) * 2 <= jvm_hello.get("peak_rss_kb", 0),
                "jvm_reflection_by_runtime_name_works": jvm_ref.get("reflect") == "created_Target",
                "native_reflection_without_config_fails": nat_ref.get("reflect") == "ClassNotFoundException",
                "native_reflection_with_config_works": cfg_ref.get("reflect") == "created_Target"},
            "claim": "A native image starts faster with less memory, but classes reached only by run-time reflection need metadata; without --no-fallback the build may silently need a JVM"}


def j40():
    """Maven mediation: nearest declaration wins, NoSuchMethodError at run time, dependencyManagement vs a direct version, convergence rule."""
    script = ("cp -r /src /tmp/med && for d in util-1.0 util-2.0 lib-a; do (cd /tmp/med/$d && mvn -q -B install -DskipTests >/tmp/i.log 2>&1 || tail -20 /tmp/i.log); done; "
              "cd /tmp/med/app; echo @@tree; mvn -B dependency:tree -Dverbose 2>&1 | grep -E 'lab.mediation:(util|lib-a)'; "
              "echo @@default; mvn -q -B clean package dependency:copy-dependencies -DoutputDirectory=target/dep >/tmp/p.log 2>&1 || tail -20 /tmp/p.log; "
              "java -cp 'target/classes:target/dep/*' lab.app.App; "
              "echo @@pinned; mvn -q -B -Ppinned clean package dependency:copy-dependencies -DoutputDirectory=target/dep >/tmp/p.log 2>&1 || tail -20 /tmp/p.log; "
              "java -cp 'target/classes:target/dep/*' lab.app.App; "
              "echo @@upgrade; mvn -q -B -Pupgrade clean package dependency:copy-dependencies -DoutputDirectory=target/dep >/tmp/p.log 2>&1 || tail -20 /tmp/p.log; "
              "java -cp 'target/classes:target/dep/*' lab.app.App; "
              "echo @@enforce; mvn -B -Penforce validate 2>&1 | grep -E 'Dependency convergence error|BUILD (SUCCESS|FAILURE)' | head -3")
    cmd = ["run", "--rm", *LIMITS, "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{MEDIATION_DIR.as_posix()}:/src:ro", BUILD_IMAGE, "sh", "-c", script]
    code, out, err = docker(cmd, 1800)
    sec = lambda a, b=None: (out.split(a, 1)[1].split(b, 1)[0] if b else out.split(a, 1)[1]) if a in out else ""
    tree = sec("@@tree", "@@default").strip()
    row = lambda t: (kv_lines(t, "mediation") or [{}])[0]
    default, pinned, upgrade = row(sec("@@default", "@@pinned")), row(sec("@@pinned", "@@upgrade")), row(sec("@@upgrade", "@@enforce"))
    enforce = sec("@@enforce").strip()
    return {"run": {"command": "docker " + " ".join(cmd), "exit": code, "stdout": out, "stderr": err[-2000:]}, "tree": tree.splitlines(),
            "default": default, "pinned": pinned, "upgrade": upgrade, "enforce": enforce.splitlines(),
            "checks": {
                "tree_shows_omitted_for_conflict": "omitted for conflict with 1.0" in tree,
                "nearest_wins_util_1_0": default.get("util_on_classpath") == "util-1.0.jar",
                "older_util_causes_NoSuchMethodError": str(default.get("result", "")).startswith("NoSuchMethodError"),
                "dependencyManagement_does_not_override_direct_version": pinned.get("util_on_classpath") == "util-1.0.jar",
                "upgrading_direct_declaration_fixes_it": upgrade.get("util_on_classpath") == "util-2.0.jar" and upgrade.get("result") == "Hello An",
                "convergence_rule_fails_build": "Dependency convergence error" in enforce and "BUILD FAILURE" in enforce},
            "claim": "Maven keeps the nearest version silently; the conflict surfaces as NoSuchMethodError unless an enforcer rule fails the build"}

C3APP_DIR = HERE / "c3app"                         # J42-J45: Maven project (gRPC, Kafka/AMQP, Micrometer/OTel, Reactor)
KAFKA_IMAGE = "apache/kafka:4.4.0"
RABBIT_IMAGE = "rabbitmq:4.4.2"
_C3APP = {}
C3_BUILD = ("cp -r /src /tmp/app && cd /tmp/app && "
            "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -30 /tmp/mvn.log; exit 3; }; "
            "CP='target/classes:target/dependency/*'; echo @@JAVA; java -version 2>&1 | head -1; ")


def kv_space(text, prefix):
    """'prefix a=1 b=x ...' lines -> list of dicts. ', ' inside [lists] is joined first; a repeated key gets _2, _3."""
    rows = []
    for line in text.splitlines():
        if not line.startswith(prefix + " "):
            continue
        row = {}
        for tok in line[len(prefix) + 1:].replace(", ", ",").split():
            if "=" not in tok:
                continue
            k, v = tok.split("=", 1)
            n, key = 2, k
            while key in row:
                key, n = f"{k}_{n}", n + 1
            row[key] = int(v) if re.fullmatch(r"-?\d+", v) else float(v) if re.fullmatch(r"-?\d+\.\d+", v) else v
        rows.append(row)
    return rows


def first(text, prefix):
    return (kv_space(text, prefix) or [{}])[0]


def sections(out):
    parts = {}
    for chunk in out.split("@@")[1:]:
        tag, _, body = chunk.partition("\n")
        parts[tag.strip()] = body
    return parts


def j41():
    """JDK HttpClient defaults on 21 and 11 against a local server; the same run with Nagle left on in the server."""
    script = ("echo @@nodelay; java -Dsun.net.httpserver.nodelay=true -cp /tmp/c HttpLab; "
              "echo @@nagle; java -cp /tmp/c HttpLab")
    r21 = run_java(JDK21, script, limits=["--cpus=4", "--memory=2g"])
    r11 = run_sh(JDK11, {JAVA_DIR: "/lab"}, "mkdir -p /tmp/c && javac -nowarn -d /tmp/c /lab/HttpLab.java && "
                 "java -Dsun.net.httpserver.nodelay=true -cp /tmp/c HttpLab", limits=["--cpus=4", "--memory=2g"])
    p = sections(r21["stdout"])
    parse = lambda t: {k: first(t, k) for k in ("java_version=", "shared_sequential", "client_per_request", "concurrent_50", "redirect",
                                                 "read_timeout", "connect_timeout", "request_timeout_on_connect", "httpurlconnection")}
    def view(text):
        d = parse(text)
        d["autocloseable"] = "httpclient_autocloseable=true" in text
        return d
    a, nagle, b = view(p.get("nodelay", "")), view(p.get("nagle", "")), view(r11["stdout"])
    ms = lambda d: [int(x) for x in str(d["shared_sequential"].get("first6_ms", "")).split(",") if x.isdigit()]
    def same_defaults(d):
        s = d["shared_sequential"]
        return (s.get("connections") == 1 and d["client_per_request"].get("connections") == 20 and d["concurrent_50"].get("connections") == 50
                and s.get("version") == "HTTP_1_1" and s.get("default_version") == "HTTP_2" and s.get("h2c_upgrade_requests") == 20
                and s.get("connect_timeout_set") == "false" and s.get("redirect") == "NEVER"
                and d["redirect"].get("default_status") == 302 and d["redirect"].get("normal_status") == 200
                and d["read_timeout"].get("none_waited_ms", 0) >= 2900 and d["read_timeout"].get("with_500ms") == "HttpTimeoutException"
                and d["read_timeout"].get("after_ms", 9999) < 1500
                and d["connect_timeout"].get("none") == "still_waiting" and d["connect_timeout"].get("with_1s") == "HttpConnectTimeoutException"
                and d["connect_timeout"].get("after_ms_2", 9999) < 2500
                and "Timeout" in str(d["request_timeout_on_connect"].get("exception")) and d["request_timeout_on_connect"].get("after_ms", 9999) < 2500
                and d["httpurlconnection"].get("connect_timeout_ms") == 0 and d["httpurlconnection"].get("read_timeout_ms") == 0)
    return {"jdk21": r21, "jdk11": r11, "jdk21_nodelay": a, "jdk21_nagle": nagle, "jdk11_nodelay": b,
            "checks": {
                "jdk21_defaults_as_documented": same_defaults(a),
                "jdk11_same_defaults": same_defaults(b),
                "close_only_on_21": a["autocloseable"] and not b["autocloseable"],
                "nagle_on_server_adds_tens_of_ms_per_kept_alive_request": len(ms(nagle)) == 6 and statistics.median(ms(nagle)[1:]) >= 30,
                "with_nodelay_kept_alive_requests_take_a_few_ms": len(ms(a)) == 6 and statistics.median(ms(a)[1:]) <= 5},
            "claim": "HttpClient has no connect or request timeout and no per-host connection cap by default; redirects are not followed"}


def c3app_output():
    """Build c3app once per runner invocation and run GrpcLab, ObsLab and ReactiveLab (no broker needed)."""
    if "result" in _C3APP:
        return _C3APP["result"]
    script = C3_BUILD + ("echo @@J42; java -cp \"$CP\" lab.GrpcLab 2>/tmp/j42.err; echo @@J42ERR; grep -E 'SEVERE|IllegalStateException' /tmp/j42.err | head -4; "
                         "echo @@J44; java -Xmx1g -cp \"$CP\" lab.ObsLab; echo @@J45; java -cp \"$CP\" lab.ReactiveLab; "
                         "echo @@J49; java -Dorg.slf4j.simpleLogger.defaultLogLevel=warn -cp \"$CP\" lab.PatternsLab 2>/dev/null")
    cmd = ["run", "--rm", "--cpus=4", "--memory=4g", "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{C3APP_DIR.as_posix()}:/src:ro", BUILD_IMAGE, "sh", "-c", script]
    code, out, err = docker(cmd, 2400)
    parts = sections(out)
    _C3APP["result"] = {"command": "docker " + " ".join(cmd), "exit": code, "parts": parts, "stderr": err[-3000:],
                        "java_version": parts.get("JAVA", "").strip(), "image": image_digests((BUILD_IMAGE,)).get(BUILD_IMAGE, "")}
    return _C3APP["result"]


def j42():
    """Protobuf compatibility and gRPC defaults over HTTP/2 on localhost."""
    d = c3app_output()
    out = d["parts"].get("J42", "")
    keys = ["unknown_fields", "presence", "reused_number", "json_mapping", "deadline", "deadline_propagation", "errors", "retry", "max_message", "channel"]
    rows = {k: first(out, k) for k in keys}
    json_line = next((l for l in out.splitlines() if l.startswith("json_mapping ")), "")
    server_log = d["parts"].get("J42ERR", "")
    u, pr, rn, dl, dp, er, rt, mm, ch = (rows[k] for k in ("unknown_fields", "presence", "reused_number", "deadline", "deadline_propagation",
                                                          "errors", "retry", "max_message", "channel"))
    return {"build": {k: v for k, v in d.items() if k != "parts"}, "stdout": out, "server_log": server_log, "rows": rows, "json_line": json_line,
            "checks": {
                "old_reader_keeps_unknown_fields": u.get("v1_unknown_field_count") == 2 and u.get("after_v1_roundtrip_qty") == 5 and u.get("coupon") == "SALE",
                "zero_and_unset_scalar_identical": pr.get("qty0_bytes") == pr.get("qty_unset_bytes") and pr.get("equal") == "true",
                "optional_tracks_presence": pr.get("coupon_unset_has") == "false" and pr.get("coupon_empty_has") == "true",
                "reused_number_with_other_type_dropped_silently": rn.get("broken_id") == "''" and rn.get("unknown_field_count") == 1,
                "json_int64_as_string_and_defaults_omitted": '{"id":"9007199254740993"}' in json_line,
                "no_deadline_waits_for_server": dl.get("none_waited_ms", 0) >= 1900,
                "deadline_exceeded_near_300ms": str(dl.get("with_300ms", "")).startswith("DEADLINE_EXCEEDED") and dl.get("after_ms", 9999) < 800,
                "server_kept_working_after_client_gave_up": dl.get("server_finished_work_after_cancel") == 1,
                "deadline_propagates_to_backend": 0 < dp.get("backend_saw_left_ms", -1) <= 1000 and dp.get("without_deadline_backend_saw") == -1,
                "uncaught_exception_is_UNKNOWN_without_message": er.get("uncaught") == "UNKNOWN" and "hunter2" not in out,
                "no_retry_without_policy": rt.get("no_policy") == "UNAVAILABLE" and rt.get("server_attempts") == 1,
                "retry_policy_retries": rt.get("with_policy") == "OK" and rt.get("server_attempts_2") == 3,
                "default_inbound_limit_4MiB": mm.get("reply_3MiB") == "OK" and str(mm.get("reply_5MiB", "")).startswith("RESOURCE_EXHAUSTED")
                                               and mm.get("reply_5MiB_raised") == "OK",
                "new_channel_per_call_slower": ch.get("new_channel_us_per_call", 0) > ch.get("shared_us_per_call", 1)},
            "claim": "proto3 keeps unknown fields but cannot tell 0 from unset; gRPC has no default deadline and no retry without a policy"}


def j43():
    """Kafka and RabbitMQ semantics against real brokers on a private Docker network (removed afterwards)."""
    tag = uuid.uuid4().hex[:8]
    net, kafka_c, rabbit_c = f"sk-mq-{tag}", f"sk-kafka-{tag}", f"sk-rabbit-{tag}"
    password = secrets.token_urlsafe(18)
    tmp = Path(tempfile.mkdtemp(prefix="sk-mq-"))
    (tmp / "rabbit.env").write_text(f"RABBITMQ_DEFAULT_USER=lab\nRABBITMQ_DEFAULT_PASS={password}\n", encoding="utf-8")
    (tmp / "app.env").write_text(f"KAFKA=kafka:9092\nRABBIT=rabbit\nRABBIT_USER=lab\nRABBIT_PASS={password}\n", encoding="utf-8")
    kafka_env = {"KAFKA_NODE_ID": "1", "KAFKA_PROCESS_ROLES": "broker,controller", "KAFKA_LISTENERS": "PLAINTEXT://:9092,CONTROLLER://:9093",
                 "KAFKA_ADVERTISED_LISTENERS": "PLAINTEXT://kafka:9092", "KAFKA_CONTROLLER_LISTENER_NAMES": "CONTROLLER",
                 "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP": "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT", "KAFKA_CONTROLLER_QUORUM_VOTERS": "1@localhost:9093",
                 "KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR": "1", "KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR": "1",
                 "KAFKA_TRANSACTION_STATE_LOG_MIN_ISR": "1", "KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS": "0", "KAFKA_NUM_PARTITIONS": "1"}
    log = []
    def step(args, timeout=600):
        code, out, err = docker(args, timeout)
        log.append({"command": "docker " + " ".join(args), "exit": code, "err": err[-500:]})
        return code, out, err
    def wait(args, seconds=180):
        end = datetime.datetime.now() + datetime.timedelta(seconds=seconds)
        while datetime.datetime.now() < end:
            if docker(args, 60)[0] == 0:
                return True
            time.sleep(2)
        return False
    try:
        step(["network", "create", net])
        kenv = [x for k, v in kafka_env.items() for x in ("-e", f"{k}={v}")]
        step(["run", "-d", "--name", kafka_c, "--network", net, "--network-alias", "kafka", "--cpus=2", "--memory=2g", *kenv, KAFKA_IMAGE])
        step(["run", "-d", "--name", rabbit_c, "--network", net, "--network-alias", "rabbit", "--cpus=1", "--memory=1g",
              "--env-file", str(tmp / "rabbit.env"), RABBIT_IMAGE])
        kafka_ready = wait(["exec", kafka_c, "/opt/kafka/bin/kafka-topics.sh", "--bootstrap-server", "localhost:9092", "--list"])
        rabbit_ready = wait(["exec", rabbit_c, "rabbitmq-diagnostics", "-q", "check_port_connectivity"])
        versions = {"kafka": docker(["exec", kafka_c, "/opt/kafka/bin/kafka-topics.sh", "--version"])[1].strip(),
                    "rabbitmq": docker(["exec", rabbit_c, "rabbitmqctl", "version"])[1].strip()}
        script = C3_BUILD + "echo @@J43; java -Dorg.slf4j.simpleLogger.defaultLogLevel=warn -cp \"$CP\" lab.MqLab 2>/tmp/j43.err; echo @@J43ERR; grep -vE '^\\s+at |^SLF4J|INFO' /tmp/j43.err | tail -15"
        args = ["run", "--rm", "--network", net, "--env-file", str(tmp / "app.env"), "--cpus=2", "--memory=3g", "-v", f"{M2_VOLUME}:/root/.m2",
                "-v", f"{C3APP_DIR.as_posix()}:/src:ro", BUILD_IMAGE, "sh", "-c", script]
        code, out, err = step(args, 2400)
    finally:
        for c in (kafka_c, rabbit_c):
            docker(["rm", "-f", c])
        docker(["network", "rm", net])
        shutil.rmtree(tmp, ignore_errors=True)
    out, err = out.replace(password, "<redacted>"), err.replace(password, "<redacted>")
    for entry in log:
        entry["command"] = entry["command"].replace(str(tmp), "<tmp>")
    parts = sections(out)
    return {"steps": log, "brokers_ready": {"kafka": kafka_ready, "rabbit": rabbit_ready}, "broker_versions": versions,
            "images": image_digests((KAFKA_IMAGE, RABBIT_IMAGE, BUILD_IMAGE)), "exit": code, "stdout": out, "stderr_tail": parts.get("J43ERR", ""),
            "checks": j43_checks(parts.get("J43", "")),
            "claim": "consumer defaults (latest, auto-commit, read_uncommitted) and Spring defaults (skip after 10 tries; requeue forever) lose or repeat messages"}


def j43_checks(o):
    """Checks of J43 computed from MqLab's stdout (separate so they can be replayed on a recorded run)."""
    g = lambda k: first(o, k)
    pd, cd, od, rs, cm, pi, tx = (g(k) for k in ("producer_defaults", "consumer_defaults", "ordering", "offset_reset", "commit", "poll_interval", "transactions"))
    sk = kv_space(o, "spring_kafka")
    s1, s2 = (sk + [{}, {}])[:2]
    rd, rp, ru, rr = g("rabbit_defaults"), kv_space(o, "rabbit_poison"), g("rabbit_unacked"), g("rabbit_unroutable")
    p1, p2 = (rp + [{}, {}])[:2]
    return {
                "producer_defaults_acks_all_idempotent_linger5": pd.get("acks") in ("all", -1) and pd.get("enable_idempotence") == "true" and pd.get("linger_ms") == 5,
                "consumer_defaults_autocommit_latest_uncommitted": cd.get("enable_auto_commit") == "true" and cd.get("auto_offset_reset") == "latest"
                                                                  and cd.get("isolation_level") == "read_uncommitted",
                "order_kept_per_key_not_globally": od.get("received") == 30 and od.get("per_key_in_order") == "true" and od.get("global_in_send_order") == "false",
                "new_group_latest_misses_existing": rs.get("new_group_default_latest_got") == 0 and rs.get("new_group_earliest_got") == 10,
                "uncommitted_records_delivered_again": cm.get("next_consumer_got_again") == 5,
                "autocommit_close_loses_unprocessed": cm.get("next_consumer_got") == 0,
                "slow_processing_commit_fails": pi.get("commit") == "CommitFailedException",
                "default_isolation_reads_aborted": tx.get("default_isolation_read") == 8 and tx.get("read_committed_read") == 3,
                "spring_default_handler_10_attempts_then_skips": s1.get("poison_attempts") == 10 and s1.get("processed") == "a,b" and s1.get("committed_offset") == 3,
                "dead_letter_recoverer_publishes": s2.get("poison_attempts") == 3 and s2.get("dlt_records") == 1,
                "dead_letter_topic_suffix_is_dash_dlt": s2.get("dlt_topic") == "t-poison2-dlt",
                "rabbit_defaults_prefetch250_auto_ack": rd.get("prefetch") == 250 and rd.get("ack_mode") == "AUTO",
                "rabbit_poison_requeues_in_a_loop": p1.get("deliveries_in_3s", 0) >= 20,
                "rabbit_no_requeue_goes_to_dlq": p2.get("deliveries_in_3s") == 1 and p2.get("dlq_messages") == 1,
                "rabbit_unacked_redelivered_flagged": ru.get("came_back") == 3 and ru.get("redelivered_flag") == 3,
                "rabbit_unroutable_silent_unless_mandatory": rr.get("default_send") == "returned_normally" and rr.get("mandatory_returns") == 1}


def j44():
    """Micrometer naming, cardinality and percentiles; OpenTelemetry context and sampling."""
    d = c3app_output()
    out = d["parts"].get("J44", "")
    names = next((l for l in out.splitlines() if l.startswith("prometheus_names ")), "")
    ca, cc, pc, tk, ctx, sm = (first(out, k) for k in ("cardinality", "cardinality_capped", "percentiles", "tag_key_mismatch", "otel_context", "sampling"))
    tp = next((l for l in out.splitlines() if l.startswith("traceparent ")), "")
    sampler = next((l for l in out.splitlines() if l.startswith("otel_default_sampler ")), "")
    m = re.match(r"traceparent (00-([0-9a-f]{32})-[0-9a-f]{16}-0[0-9a-f]) parent_trace=([0-9a-f]{32})", tp)
    return {"build": {k: v for k, v in d.items() if k != "parts"}, "stdout": out,
            "checks": {
                "timer_becomes_seconds_count_sum_max": all(x in names for x in ("http_server_requests_seconds_count", "_seconds_sum", "_seconds_max")),
                "one_meter_per_tag_value": ca.get("meters") == 100000 and cc.get("meters") == 100,
                "average_of_p95_far_from_true_p95": pc.get("average_of_p95_ms", 0) < 0.6 * pc.get("true_combined_p95_ms", 1),
                "summed_buckets_recover_p95": pc.get("buckets", 0) > 0 and 1000 <= pc.get("summed_buckets_p95_upper_ms", 0) <= 1200,   # exact p95 is 1,000 ms by construction
                "different_tag_keys_accepted_in_1_18": tk.get("second_registration") == "registered" and tk.get("meters") == 2,
                "default_sampler_parent_based_always_on": "ParentBased{root:AlwaysOnSampler" in sampler,
                "traceparent_carries_trace_id": bool(m) and m.group(2) == m.group(3),
                "context_lost_across_plain_executor": ctx.get("plain_executor") == "new_trace" and ctx.get("completable_future") == "new_trace"
                                                      and ctx.get("virtual_thread") == "new_trace",
                "context_kept_with_task_wrapping": ctx.get("wrapped_executor") == "same_trace" and ctx.get("same_thread") == "same_trace",
                "ratio_sampler_near_10_percent": 800 <= sm.get("sampled_roots", 0) <= 1200 and sm.get("exported_spans") == 2 * sm.get("sampled_roots", -1),
                "children_follow_unsampled_parent": sm.get("of_which_sampled") == 0},
            "claim": "every tag value is a time series; client-side percentiles cannot be averaged; OTel context does not cross threads unless wrapped"}


def j45():
    """Reactor laziness, resubscription, scheduling, backpressure and errors; 10,000 waits three ways (4 CPUs)."""
    d = c3app_output()
    out = d["parts"].get("J45", "")
    g = lambda k: first(out, k)
    df, lz, rs, bp, bl, od, rq, ov, er, vt, cc = (g(k) for k in ("reactor_defaults", "laziness", "resubscribe", "block_in_parallel", "blocking_100x100ms",
                                                              "ordering", "requests", "overflow", "errors", "virtual_time", "concurrency_10000x100ms"))
    threads = next((l for l in out.splitlines() if l.startswith("threads ")), "")
    return {"build": {k: v for k, v in d.items() if k != "parts"}, "stdout": out,
            "checks": {
                "defaults_parallel_cpus_elastic_10x_flatmap_256": df.get("parallel_threads") == df.get("cpus") and df.get("bounded_elastic_threads") == 10 * df.get("cpus", 0)
                                                                  and df.get("flatmap_concurrency") == 256,
                "just_is_eager_fromCallable_lazy": lz.get("just_calls_before_subscribe") == 1 and lz.get("fromCallable_calls_before_subscribe") == 0
                                                   and lz.get("after_two_subscribes") == 2,
                "retry_repeats_side_effect_cache_does_not": rs.get("charge_calls") == 3 and rs.get("cache_three_subscribers_runs") == 1,
                "subscribeOn_source_publishOn_downstream": "map1@boundedElastic" in threads and "map2@parallel" in threads,
                "block_rejected_only_when_it_would_wait": bp.get("value_ready") == "allowed" and str(bp.get("must_wait", "")).startswith("IllegalStateException"),
                "blocking_on_parallel_serializes": bl.get("parallel_ms", 0) >= 2000 and bl.get("bounded_elastic_ms", 9999) < 600 and bl.get("non_blocking_delay_ms", 9999) < 300,
                "flatMap_interleaves_concatMap_orders": od.get("flatMap") == "[6,5,4,3,2,1]" and od.get("concatMap") == "[1,2,3,4,5,6]",
                "flatMap_caps_inner_at_256": od.get("flatMap_peak_concurrent_inner") == 256,
                "publishOn_prefetch_256_replenish_192": rq.get("plain") == "[9223372036854775807]" and rq.get("publishOn_first4") == "[256,192,192,192]"
                                                        and rq.get("limitRate10_first4") == "[10,8,8,8]",
                "timer_overflows_slow_consumer": str(ov.get("interval_with_slow_consumer", "")).startswith("OverflowException") and ov.get("with_onBackpressureDrop_dropped", 0) > 0,
                "error_terminates_sequence": er.get("onErrorResume") == "[-5,-10]" and er.get("onErrorContinue") == "[-5,-10,10,5]",
                "virtual_time_skips_the_hour": vt.get("one_hour_delay_test_ms", 9999) < 2000,
                "reactive_and_virtual_threads_both_fast_pool_slow": cc.get("reactive_ms", 9999) < 1000 and cc.get("virtual_ms", 9999) < 1000 and cc.get("pool200_ms", 0) >= 4500},
            "claim": "Reactor does nothing until subscribe, retry re-runs the source, blocking on parallel threads stalls everything, and an error ends a Flux"}


def j46():
    """Creational patterns: holder laziness, singletons under reflection and serialization, clone sharing, cached instances."""
    r = run_java(JDK21, "java -cp /tmp/c CreationalLab")
    out = r["stdout"]
    hl, rf, se, pr, sf = (first(out, k) for k in ("holder_lazy", "singleton_reflection", "singleton_serialization", "prototype", "static_factory"))
    return {"run": r, "stdout": out,
            "checks": {
                "holder_created_on_first_get_only": hl.get("log_after_touch") == "Holder.touch" and hl.get("log_after_get") == "Holder.touch,Inner.<clinit>,Holder()",
                "reflection_creates_second_holder": rf.get("holder") == "created_second_instance",
                "constructor_guard_blocks_reflection": rf.get("guarded") == "blocked_by_constructor:IllegalStateException",
                "enum_cannot_be_created_reflectively": str(rf.get("enum", "")).startswith("IllegalArgumentException:Cannot_reflectively_create_enum_objects"),
                "serialization_breaks_holder_not_readResolve_or_enum": se.get("holder_same") == "false" and se.get("guarded_readResolve_same") == "true"
                                                                        and se.get("enum_same") == "true",
                "clone_shares_mutable_list": pr.get("clone_shares_list") == "true" and pr.get("original_after_clone_edit") == "[a,b]" and pr.get("copy_shares_list") == "false",
                "static_factories_return_cached_instances": sf.get("integer_127_same") == "true" and sf.get("integer_128_same") == "false"
                                                           and sf.get("list_of_empty_same") == "true" and sf.get("new_arraylist_same") == "false"},
            "claim": "only an enum singleton survives both reflection and serialization without extra code; clone() copies references"}


def j47():
    """Structural patterns on JDK 21 and 11: proxy self-invocation, class proxies, Integer cache, decorator order."""
    r21 = run_java(JDK21, "java -cp /tmp/c StructuralLab")
    r11 = run_sh(JDK11, {JAVA_DIR: "/lab"}, "mkdir -p /tmp/c && javac -nowarn -d /tmp/c /lab/StructuralLab.java && java -cp /tmp/c StructuralLab")
    def view(out):
        px, pc, fw, do, fl = (first(out, k) for k in ("proxy", "proxy_of_class", "flyweight", "decorator_order", "flyweight_long"))
        return {"proxy": px, "proxy_of_class": pc, "flyweight": fw, "decorator_order": do, "flyweight_long": fl,
                "ok": px.get("intercepted_after_place") == "place" and px.get("intercepted_after_audit") == "place,audit" and px.get("is_impl") == "false"
                      and "is_not_an_interface" in out and fw.get("cached_range_bytes", 10**9) < 10_000 and fw.get("outside_cache_bytes", 0) >= 15_000_000
                      and "trim_then_upper_then_tag='[VAT]'" in out and "tag_then_trim='[  vat ]'" in out
                      and fl.get("cached_range_bytes", 10**9) < 10_000 and 23_000_000 <= fl.get("outside_cache_bytes", 0) <= 25_000_000}
    a, b = view(r21["stdout"]), view(r11["stdout"])
    return {"jdk21": r21, "jdk11": r11, "view21": a, "view11": b,
            "checks": {"jdk21_as_documented": a["ok"], "jdk11_same": b["ok"],
                       "self_invocation_not_intercepted": a["proxy"].get("intercepted_after_place") == "place"},
            "claim": "a proxy only sees calls that go through it; JDK proxies need interfaces; Integer.valueOf caches -128..127"}


def j48():
    """Behavioral patterns: observer leaks, weak listeners, a throwing listener, pattern switch vs virtual call."""
    r = run_java(JDK21, "java -cp /tmp/c BehavioralLab; echo @@javap; javap -c -p -cp /tmp/c BehavioralLab | grep -c 'typeSwitch'")
    out = r["stdout"]
    ol, wl, lf, dp = (first(out, k) for k in ("observer_leak", "weak_listeners", "listener_failure", "dispatch"))
    javap = out.split("@@javap", 1)[1].strip() if "@@javap" in out else ""
    return {"run": r, "stdout": out, "rows": {"observer_leak": ol, "weak_listeners": wl, "listener_failure": lf, "dispatch": dp},
            "checks": {
                "strong_listeners_keep_screens_alive": ol.get("alive_after_dropping_refs") == 50,
                "kept_unsubscribe_handles_still_leak": ol.get("alive_after_unsubscribe_handles_kept") == 50 and ol.get("alive_after_handles_dropped") == 0,
                "weak_method_references_are_collected": wl.get("delivered_after_gc") == 0 and wl.get("screens_still_referenced") == 50,
                "throwing_listener_stops_the_rest": lf.get("ran") == "A,B" and lf.get("publisher_saw") == "IllegalStateException",
                "pattern_switch_uses_typeSwitch_indy": javap.isdigit() and int(javap) >= 1,
                "later_case_costs_more_than_first_when_monomorphic": dp.get("switch_last_ns", 0) > dp.get("switch_first_ns", 99)},
            "claim": "a listener list keeps listeners alive; weakly held lambdas vanish; a sealed switch tests cases in order"}


def j49():
    """Spring application events and Resilience4j 2.4.0 defaults."""
    d = c3app_output()
    out = d["parts"].get("J49", "")
    ev, cd, ca, cs, rt, bh = (first(out, k) for k in ("spring_events", "cb_defaults", "cb_default_all_failing", "cb_small_window", "retry_defaults", "bulkhead_defaults"))
    return {"build": {k: v for k, v in d.items() if k != "parts"}, "stdout": out,
            "checks": {
                "spring_listeners_run_on_publisher_thread": ev.get("publisher_thread") == "main" and str(ev.get("ran", "")).startswith("audit@main"),
                "listener_exception_reaches_publisher_and_stops_later": ev.get("ran") == "audit@main,email" and ev.get("publisher_saw") == "IllegalStateException",
                "cb_defaults_50pct_100_calls": cd.get("failure_rate_threshold") == 50.0 and cd.get("minimum_calls") == 100 and cd.get("sliding_window") == 100,
                "cb_stays_closed_after_10_failures": ca.get("state_after_10_failures") == "CLOSED" and ca.get("calls_until_open") == 100 and ca.get("next_call") == "rejected",
                "cb_small_window_open_half_open_closed": cs.get("states") == "CLOSED_TO_OPEN,OPEN_TO_HALF_OPEN,HALF_OPEN_TO_CLOSED" and cs.get("call_while_open") == "rejected",
                "retry_3_attempts_any_exception_500ms": rt.get("max_attempts") == 3 and rt.get("attempts_for_IllegalArgumentException") == 3
                                                        and 900 <= rt.get("elapsed_ms", 0) < 1600,
                "bulkhead_25_no_wait": bh.get("max_concurrent") == 25 and bh.get("max_wait_ms") == 0 and bh.get("accepted") == 25 and bh.get("rejected") == 5,
                "timelimiter_default_1s": rt.get("timelimiter_default_timeout_ms") == 1000},
            "claim": "Spring events are synchronous by default; Resilience4j needs 100 calls before a breaker can open and retries every exception"}


def j50():
    """Anti-patterns: locking on the wrong object; an exception swallowed into null."""
    r = run_java(JDK21, "java -cp /tmp/c AntiLab", limits=["--cpus=4", "--memory=2g"])
    out = r["stdout"]
    rounds = kv_space(out, "wrong_lock") or [{}]
    sw = next((l for l in out.splitlines() if l.startswith("swallowed ")), "")
    loses = lambda key: all(0 < w.get(key, 0) < w.get("expected", 0) for w in rounds)
    return {"run": r, "stdout": out, "rounds": rounds,
            "checks": {
                "three_rounds_recorded": len(rounds) == 3,
                "new_object_lock_loses_updates": loses("new_object_each_time"),
                "boxed_field_lock_loses_updates": loses("boxed_integer_field"),
                "per_instance_synchronized_loses_updates": loses("synchronized_method_per_instance"),
                "one_shared_lock_is_exact": all(w.get("one_shared_lock") == w.get("expected") == 4_000_000 for w in rounds),
                "swallowed_exception_leaves_npe_without_cause": "NullPointerException cause=null" in sw},
            "claim": "synchronized protects nothing unless every thread locks the same object; swallowing turns an I/O error into a cause-less NPE"}


EXPERIMENTS = {"J0": j0, "J1": j1, "J2": j2, "J3": j3, "J4": j4, "J5": j5, "J6": j6, "J7": j7, "J8": j8, "J9": j9, "J10": j10, "J13": j13, "J14": j14,
               "J15": j15, "J16": j16, "J17": j17, "J18": j18, "J19": j19,
               "J20": j20, "J21": j21, "J22": j22, "J23": j23, "J24": j24, "J25": j25, "J26": j26, "J27": j27,
               "J29": j29, "J30": j30, "J31": j31, "J32": j32, "J33": j33,
               "J34": j34, "J35": j35, "J36": j36, "J37": j37, "J38": j38, "J39": j39, "J40": j40,
               "J41": j41, "J42": j42, "J43": j43, "J44": j44, "J45": j45,
               "J46": j46, "J47": j47, "J48": j48, "J49": j49, "J50": j50}


def image_digests(images):
    """repo:tag -> digest. `docker image inspect <tag>` fails on this Docker Desktop image store, `docker images --digests` does not."""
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
            print(f"  {k}: {EXPERIMENTS[k].__doc__ or EXPERIMENTS[k].__name__}".splitlines()[0])
        print("Images:", JDK21, JDK11, "| limits:", " ".join(LIMITS))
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
           "images": image_digests((JDK21, JDK11, BUILD_IMAGE, GRAAL_IMAGE, KAFKA_IMAGE, RABBIT_IMAGE)),
           "java_version": {img: docker(["run", "--rm", img, "java", "-version"])[2].strip().splitlines()[:3] for img in (JDK21, JDK11, BUILD_IMAGE)},
           "host_cpus": os.cpu_count(), "limits": LIMITS}
    result = {"environment": env, "experiments": {}}
    for k in only:
        print(f"running {k} ...", flush=True)
        try:
            result["experiments"][k] = EXPERIMENTS[k]()
        except Exception as e:      # keep the other experiments
            result["experiments"][k] = {"error": repr(e)}
        # host paths are replaced by "<repo>" so a public repository does not record the local checkout location
        text = json.dumps(result, ensure_ascii=False, indent=1).replace(REPO.as_posix(), "<repo>").replace(str(REPO), "<repo>")
        (out / "result.json").write_text(text, encoding="utf-8", newline="\n")
    failed = [f"{k}.{c}" for k, v in result["experiments"].items() for c, ok in (v.get("checks") or {}).items() if not ok]
    errors = [k for k, v in result["experiments"].items() if "error" in v]
    print("checks failed:", failed or "none", "| errors:", errors or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
