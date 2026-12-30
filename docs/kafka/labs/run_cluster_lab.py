#!/usr/bin/env python3
"""Cluster lab for the Kafka topic (storage, replication, operations) on apache/kafka:4.4.0 and kafka-clients 4.4.0.

One run starts a KRaft cluster on a private Docker network: one dedicated controller (node 100, so stopping
brokers never loses the metadata quorum) and three brokers b1, b2 (rack az1) and b3 (rack az2), plus a
tools container for the CLI and a Maven container that builds labs/kafkaapp once and runs lab.ClusterClient
step by step. Between steps the runner stops, kills, pauses and restarts brokers. Every container, the
network and the data are removed afterwards. The result file keeps the raw output of every step, the parsed
numbers and `checks` (True = what the docs state was observed).

  K13 segments and indexes: files of a partition with segment.bytes = 1 MB, index entries, preallocated index size
  K14 retention: retention.ms on a partition whose only segment is the active one; retention.bytes granularity
  K15 compaction: last value per key, tombstones kept for delete.retention.ms, offsets never renumbered
  K16 min.insync.replicas = 2, RF 3: acks=all and acks=1 as brokers stop; strict min ISR holds the high watermark
  K17 a follower freezes (docker pause) under a steady acks=all producer: how long writes stall, when the ISR shrinks
  K18 the leader dies (docker kill) vs shuts down (docker stop) under a steady producer
  K19 unclean leader election: which records are lost, and how long enabling it takes to act
  K20 leaders after a broker restart, then a preferred leader election
  K21 partition reassignment with and without a throttle; the throttle stays until --verify
  K22 a producer byte-rate quota is per broker; a throttled client is acknowledged in bursts, rated burst to burst
  K23 rack-aware placement with uneven racks; a consumer with client.rack fetching from a follower
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
APP_DIR = HERE / "kafkaapp"

def code_version():
    """Which code produced a run: git commit, whether the tree had local changes, and file hashes."""
    import hashlib
    import platform

    def git(*args):
        try:
            return subprocess.run(["git", "-C", str(REPO), *args], capture_output=True, text=True, timeout=30).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return ""

    def sha(p):
        return hashlib.sha256(p.read_bytes()).hexdigest()

    app = sorted(p for p in APP_DIR.rglob("*") if p.is_file() and "target" not in p.relative_to(APP_DIR).parts)
    app_hash = hashlib.sha256("".join(f"{p.relative_to(APP_DIR).as_posix()}:{sha(p)}\n" for p in app).encode()).hexdigest()
    return {"git_commit": git("rev-parse", "HEAD"),
            "git_dirty": bool(git("status", "--porcelain", "--", str(HERE.relative_to(REPO)))),
            "runner_sha256": sha(Path(__file__).resolve()), "kafkaapp_sha256": app_hash,
            "python": platform.python_version()}

KAFKA_IMAGE = "apache/kafka:4.4.0"
BUILD_IMAGE = "maven:3.9-eclipse-temurin-21"
M2_VOLUME = "sk-java-lab-m2"
EXPERIMENTS = [f"K{i}" for i in range(13, 24)]
CLUSTER_ID = "4L6g3nShT-eMCtK--X86sw"
BROKERS = {1: "az1", 2: "az1", 3: "az2"}
BOOT = "b1:9092,b2:9092,b3:9092"
DATA = "/tmp/kafka-data"
COMMON = {
    "CLUSTER_ID": CLUSTER_ID, "KAFKA_CONTROLLER_QUORUM_VOTERS": "100@c1:9093", "KAFKA_CONTROLLER_LISTENER_NAMES": "CONTROLLER",
    "KAFKA_LOG_DIRS": DATA, "KAFKA_HEAP_OPTS": "-Xms512m -Xmx512m",
}
CONTROLLER_ENV = {**COMMON, "KAFKA_NODE_ID": "100", "KAFKA_PROCESS_ROLES": "controller",
                  "KAFKA_LISTENERS": "CONTROLLER://:9093", "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP": "CONTROLLER:PLAINTEXT"}


def broker_env(i):
    return {**COMMON, "KAFKA_NODE_ID": str(i), "KAFKA_PROCESS_ROLES": "broker",
            "KAFKA_LISTENERS": "PLAINTEXT://:9092", "KAFKA_ADVERTISED_LISTENERS": f"PLAINTEXT://b{i}:9092",
            "KAFKA_INTER_BROKER_LISTENER_NAME": "PLAINTEXT", "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP": "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT",
            "KAFKA_BROKER_RACK": BROKERS[i],
            "KAFKA_REPLICA_SELECTOR_CLASS": "org.apache.kafka.common.replica.RackAwareReplicaSelector",
            # lab-only: the default checks retention every 5 minutes; topics are created explicitly
            "KAFKA_LOG_RETENTION_CHECK_INTERVAL_MS": "5000", "KAFKA_AUTO_CREATE_TOPICS_ENABLE": "false"}


BROKER_LIMITS = ["--cpus=1.5", "--memory=1g"]
CLIENT_LIMITS = ["--cpus=2", "--memory=2g"]


def docker(args, timeout=900):
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    p = subprocess.run(["docker"] + args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env)
    return p.returncode, p.stdout, p.stderr


def kv(text):
    out = {}
    for line in text.splitlines():
        if "=" in line and not line.startswith(" "):
            k, v = line.split("=", 1)
            out[k.strip()] = int(v) if re.fullmatch(r"-?\d+", v.strip()) else v.strip()
    return out


def parse_describe(text):
    """kafka-topics --describe partition lines -> list of dicts (Partition, Leader, Replicas, Isr, Elr, LastKnownElr)."""
    rows = []
    for line in text.splitlines():
        if "Partition:" not in line:
            continue
        d = {}
        for part in line.strip().split("\t"):
            if ": " in part or part.endswith(":"):
                k, _, v = part.partition(":")
                d[k.strip()] = v.strip()
        rows.append(d)
    return rows


def parse_ls(text):
    """`ls -l` of a partition directory -> {name: size}."""
    files = {}
    for line in text.splitlines():
        f = line.split()
        if len(f) >= 9 and f[0].startswith("-"):
            files[f[-1]] = int(f[4])
    return files


def parse_timeline(text):
    """steady output t<s>=ok/fail/maxLatency -> list of [s, ok, fail, max]."""
    rows = []
    for m in re.finditer(r"^t(\d+)=(\d+)/(\d+)/(\d+)$", text, re.M):
        rows.append([int(x) for x in m.groups()])
    return rows


def parse_watch(text):
    """watch output w<ms>=state -> list of [ms, state]."""
    return [[int(m.group(1)), m.group(2)] for m in re.finditer(r"^w(\d+)=(.*)$", text, re.M)]


def image_digests(images):
    listing = docker(["images", "--digests", "--format", "{{.Repository}}:{{.Tag}} {{.Digest}}"])[1]
    found = dict(line.split(" ", 1) for line in listing.splitlines() if " " in line)
    return {img: found.get(img, "").strip() for img in images}


def free_gb(path):
    try:
        return shutil.disk_usage(path).free / 1e9
    except OSError:
        return None


class Cluster:
    def __init__(self, tag, log):
        self.tag, self.log = tag, log
        self.net = f"sk-kcl-net-{tag}"
        self.names = {"c1": f"sk-kcl-c1-{tag}", "tools": f"sk-kcl-tools-{tag}", "client": f"sk-kcl-client-{tag}",
                      **{f"b{i}": f"sk-kcl-b{i}-{tag}" for i in BROKERS}}

    def step(self, args, timeout=600, record=True):
        t = time.monotonic()
        code, out, err = docker(args, timeout)
        if record:
            self.log.append({"command": "docker " + " ".join(args)[:400], "exit": code, "seconds": round(time.monotonic() - t, 2),
                             "out": out[-1500:], "err": err[-600:]})
        return code, out, err

    def sh(self, who, cmd, timeout=600):
        return self.step(["exec", self.names[who], "sh", "-c", cmd], timeout)

    def tool(self, name, args, timeout=300):
        return self.sh("tools", f"/opt/kafka/bin/{name}.sh --bootstrap-server {BOOT} {args}", timeout)

    def java(self, args, timeout=900):
        return self.sh("client", "cd /tmp/app && java -Dorg.slf4j.simpleLogger.defaultLogLevel=error "
                                 f"-cp target/classes:$(cat cp.txt) lab.ClusterClient {args}", timeout)

    def java_popen(self, args):
        env = dict(os.environ, MSYS_NO_PATHCONV="1")
        cmd = ["docker", "exec", self.names["client"], "sh", "-c",
               f"cd /tmp/app && java -Dorg.slf4j.simpleLogger.defaultLogLevel=error -cp target/classes:$(cat cp.txt) lab.ClusterClient {args}"]
        return subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", env=env)

    def start(self):
        self.step(["network", "create", self.net])
        env = [x for k, v in CONTROLLER_ENV.items() for x in ("-e", f"{k}={v}")]
        self.step(["run", "-d", "--name", self.names["c1"], "--network", self.net, "--network-alias", "c1", "--cpus=1", "--memory=768m", *env, KAFKA_IMAGE])
        for i in BROKERS:
            self.run_broker(i)
        self.step(["run", "-d", "--name", self.names["tools"], "--network", self.net, "--cpus=1", "--memory=1g",
                   "-e", "KAFKA_HEAP_OPTS=-Xmx384m", "--entrypoint", "sleep", KAFKA_IMAGE, "infinity"])
        self.step(["run", "-d", "--name", self.names["client"], "--network", self.net, *CLIENT_LIMITS, "-e", f"KAFKA={BOOT}",
                   "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{APP_DIR.as_posix()}:/src:ro", "--entrypoint", "sleep", BUILD_IMAGE, "infinity"])

    def run_broker(self, i):
        env = [x for k, v in broker_env(i).items() for x in ("-e", f"{k}={v}")]
        self.step(["run", "-d", "--name", self.names[f"b{i}"], "--network", self.net, "--network-alias", f"b{i}", *BROKER_LIMITS, *env, KAFKA_IMAGE])

    def registered(self):
        code, out, _ = self.step(["exec", self.names["tools"], "/opt/kafka/bin/kafka-broker-api-versions.sh", "--bootstrap-server", BOOT], 120, record=False)
        return sorted(int(m) for m in re.findall(r"\(id: (\d+) rack", out)) if code == 0 else []

    def wait_brokers(self, want, seconds=180):
        t = time.monotonic()
        while time.monotonic() - t < seconds:
            if self.registered() == sorted(want):
                return round(time.monotonic() - t, 1)
            time.sleep(2)
        return None

    def build(self):
        return self.sh("client", "cp -r /src /tmp/app && cd /tmp/app && mvn -q -B -DskipTests package dependency:build-classpath "
                                 "-Dmdep.outputFile=cp.txt >/tmp/build.log 2>&1 || { tail -40 /tmp/build.log; exit 3; }; java -version 2>&1 | head -1", 1800)

    def create(self, topic, partitions=1, rf=None, assignment=None, configs=None):
        args = f"--create --topic {topic}"
        args += f" --replica-assignment {assignment}" if assignment else f" --partitions {partitions} --replication-factor {rf}"
        for k, v in (configs or {}).items():
            args += f" --config {k}={v}"
        code, out, err = self.tool("kafka-topics", args)
        time.sleep(1)
        return code

    def describe(self, topic):
        return parse_describe(self.tool("kafka-topics", f"--describe --topic {topic}")[1])

    def wait_isr(self, topic, want, seconds=90):
        t = time.monotonic()
        while time.monotonic() - t < seconds:
            d = self.describe(topic)
            if d and all(sorted(r.get("Isr", "").split(",")) == sorted(want.split(",")) for r in d):
                return round(time.monotonic() - t, 1)
            time.sleep(1)
        return None

    def offsets(self, topic, which):
        out = self.tool("kafka-get-offsets", f"--topic {topic} --time {which}")[1]
        return sum(int(x) for x in re.findall(r":\d+:(\d+)$", out, re.M))

    def ls(self, broker, topic, partition=0):
        return parse_ls(self.sh(broker, f"ls -l {DATA}/{topic}-{partition}")[1])

    def cleanup(self):
        for n in self.names.values():
            docker(["rm", "-f", n])
        docker(["network", "rm", self.net])


def parse_marks(text):
    """scenario output m<ms>=label -> {label: ms}."""
    return {m.group(2): int(m.group(1)) for m in re.finditer(r"^m(\d+)=(.*)$", text, re.M)}


def timed_events(cl, scenario_args, events):
    """Runs `scenario` (producer + watch + markers on one JVM clock). Before each event [(at_s, label, fn)] the runner
    writes the label to the JVM's stdin, so event times, ISR changes and send latencies share one time base."""
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    cmd = ["docker", "exec", "-i", cl.names["client"], "sh", "-c",
           f"cd /tmp/app && java -Dorg.slf4j.simpleLogger.defaultLogLevel=error -cp target/classes:$(cat cp.txt) lab.ClusterClient scenario {scenario_args}"]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            encoding="utf-8", errors="replace", env=env)
    lines, ready = [], threading.Event()

    def reader():
        for line in proc.stdout:
            line = line.rstrip("\n")
            if line == "ready":
                ready.set()
            lines.append(line)

    th = threading.Thread(target=reader, daemon=True)
    th.start()
    ready.wait(120)
    t0 = time.monotonic()
    done = []
    for at, label, fn in events:
        delay = t0 + at - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        proc.stdin.write(label + "\n")
        proc.stdin.flush()
        start = time.monotonic()
        extra = fn()
        done.append({"label": label, "runner_at_ms": int((start - t0) * 1000), "took_ms": int((time.monotonic() - start) * 1000), "extra": extra})
    proc.stdin.close()
    proc.wait(timeout=900)
    th.join(timeout=10)
    text = "\n".join(lines)
    return {"out": text, "events": done, "marks": parse_marks(text), "steady": kv(text), "timeline": parse_timeline(text),
            "watch": parse_watch(text)}


def first_change(watch, after_ms, pred):
    for ms, state in watch:
        if ms >= after_ms and pred(state):
            return ms - after_ms
    return None


def stall_window(timeline, from_s):
    """Seconds (bucketed by send time) from `from_s` whose sends failed or took over 1 s."""
    return [r[0] for r in timeline if r[0] >= from_s and (r[2] > 0 or r[3] > 1000)]


# ---------------- experiments ----------------
def k13(cl, r):
    cl.create("k13", assignment="1", configs={"segment.bytes": 1048576})
    r["produce"] = kv(cl.java("produce k13 5000 1 60000 a 1000")[1])
    files = cl.ls("b1", "k13")
    r["files"] = files
    logs = sorted(f for f in files if f.endswith(".log"))
    r["segments"] = len(logs)
    r["segment_names"] = logs
    first = logs[0][:-4]
    r["first_index_bytes"] = files.get(first + ".index")
    r["active_index_bytes"] = files.get(logs[-1][:-4] + ".index")
    r["first_log_bytes"] = files.get(logs[0])
    out = cl.sh("b1", f"/opt/kafka/bin/kafka-dump-log.sh --files {DATA}/k13-0/{first}.index")[1]
    r["first_index_entries"] = len(re.findall(r"^offset: \d+ position: \d+", out, re.M))
    out = cl.sh("b1", f"/opt/kafka/bin/kafka-dump-log.sh --files {DATA}/k13-0/{first}.timeindex")[1]
    r["first_timeindex_entries"] = len(re.findall(r"^timestamp: \d+ offset: \d+", out, re.M))
    out = cl.sh("b1", f"/opt/kafka/bin/kafka-dump-log.sh --files {DATA}/k13-0/{first}.log")[1]
    r["first_log_batches"] = len(re.findall(r"^baseOffset: ", out, re.M))
    r["first_log_records"] = sum(int(x) for x in re.findall(r"^baseOffset: .*? count: (\d+)", out, re.M))


def k14(cl, r):
    cl.create("k14a", assignment="1", configs={"retention.ms": 15000})
    r["a_produce"] = kv(cl.java("produce k14a 100 1 60000 a 100")[1])
    r["a_files_before"] = cl.ls("b1", "k14a")
    r["a_earliest_before"], r["a_latest_before"] = cl.offsets("k14a", "earliest"), cl.offsets("k14a", "latest")
    time.sleep(40)
    r["a_files_after"] = cl.ls("b1", "k14a")
    r["a_earliest_after"], r["a_latest_after"] = cl.offsets("k14a", "earliest"), cl.offsets("k14a", "latest")
    cl.create("k14b", assignment="1", configs={"retention.bytes": 1048576, "segment.bytes": 1048576})
    r["b_produce"] = kv(cl.java("produce k14b 5000 1 60000 a 1000")[1])
    r["b_files_before"] = cl.ls("b1", "k14b")
    time.sleep(20)
    files = cl.ls("b1", "k14b")
    r["b_files_after"] = files
    r["b_log_bytes_after"] = sum(v for f, v in files.items() if f.endswith(".log"))
    r["b_segments_after"] = len([f for f in files if f.endswith(".log")])
    r["b_deleted_files"] = len([f for f in files if f.endswith(".deleted")])
    r["b_earliest_after"], r["b_latest_after"] = cl.offsets("k14b", "earliest"), cl.offsets("k14b", "latest")


def k15(cl, r):
    for t, dr in (("k15a", None), ("k15b", 0)):
        cfg = {"cleanup.policy": "compact", "segment.bytes": 1048576, "min.cleanable.dirty.ratio": 0.01}
        if dr is not None:
            cfg["delete.retention.ms"] = dr
        cl.create(t, assignment="1", configs=cfg)
        for i in range(3):
            r[f"{t}_round{i}"] = kv(cl.java(f"produce {t} 2000 1 60000 a 500")[1])
        r[f"{t}_tombstones"] = kv(cl.java(f"produce {t} 200 1 60000 a 0 tombstone")[1])
        r[f"{t}_filler_b"] = kv(cl.java(f"produce {t} 2000 1 60000 b 500")[1])
    time.sleep(45)
    for t in ("k15a", "k15b"):
        r[f"{t}_pass1"] = kv(cl.java(f"consume {t} read_uncommitted")[1])
        r[f"{t}_files_pass1"] = cl.ls("b1", t)
        r[f"{t}_filler_c"] = kv(cl.java(f"produce {t} 2000 1 60000 c 500")[1])
    time.sleep(45)
    for t in ("k15a", "k15b"):
        r[f"{t}_pass2"] = kv(cl.java(f"consume {t} read_uncommitted")[1])


def ensure_all_up(cl, r, key):
    for i in BROKERS:
        if docker(["inspect", "-f", "{{.State.Running}}", cl.names[f"b{i}"]])[1].strip() != "true":
            cl.step(["start", cl.names[f"b{i}"]])
    r[key] = cl.wait_brokers(list(BROKERS))


def k16(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k16", assignment="1:2:3", configs={"min.insync.replicas": 2})
    r["all_up_acks_all"] = kv(cl.java("produce k16 100 all 15000 a")[1])
    cl.step(["stop", cl.names["b3"]])
    r["b3_stopped_isr_s"] = cl.wait_isr("k16", "1,2")
    r["describe_one_down"] = cl.describe("k16")
    r["one_down_acks_all"] = kv(cl.java("produce k16 100 all 15000 b")[1])
    cl.step(["stop", cl.names["b2"]])
    r["b2_stopped_isr_s"] = cl.wait_isr("k16", "1")
    time.sleep(2)
    r["describe_two_down"] = cl.describe("k16")
    r["two_down_acks_all"] = kv(cl.java("produce k16 20 all 15000 c")[1])
    r["two_down_acks_1"] = kv(cl.java("produce k16 20 1 15000 d")[1])
    r["two_down_consume"] = kv(cl.java("consume k16 read_uncommitted")[1])
    r["two_down_latest"] = cl.offsets("k16", "latest")
    dump = cl.sh("b1", f"/opt/kafka/bin/kafka-dump-log.sh --files $(ls {DATA}/k16-0/*.log | head -1)")[1]
    r["two_down_records_on_leader_disk"] = sum(int(x) for x in re.findall(r"^baseOffset: .*? count: (\d+)", dump, re.M))
    cl.step(["start", cl.names["b2"]])
    t = time.monotonic()
    r["b2_back_isr_s"] = cl.wait_isr("k16", "1,2", 120)
    r["b2_back_consume"] = kv(cl.java("consume k16 read_uncommitted")[1])
    cl.step(["start", cl.names["b3"]])
    r["b3_back_isr_s"] = cl.wait_isr("k16", "1,2,3", 120)


def leader_back(cl, topic, broker):
    d = cl.describe(topic)
    if d and d[0].get("Leader") != str(broker):
        cl.tool("kafka-leader-election", f"--election-type preferred --topic {topic} --partition 0")
        time.sleep(2)
    d = cl.describe(topic)
    return d[0].get("Leader") if d else None


def k17(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k17", assignment="1:2:3", configs={"min.insync.replicas": 2})
    r["wait_isr_s"] = cl.wait_isr("k17", "1,2,3")

    def pause():
        cl.step(["pause", cl.names["b3"]])
        return docker(["inspect", "-f", "{{.State.Status}}", cl.names["b3"]])[1].strip()

    def unpause():
        state = docker(["inspect", "-f", "{{.State.Status}}", cl.names["b3"]])[1].strip()
        cl.step(["unpause", cl.names["b3"]])
        return state

    ev = timed_events(cl, "k17 50 60 all 120000", [(10, "pause b3", pause), (45, "unpause b3", unpause)])
    r.update(ev)
    m = ev["marks"]
    r["isr_shrink_after_pause_ms"] = first_change(ev["watch"], m.get("pause b3", 0), lambda s: re.search(r"isr:([\d,]*)", s) and "3" not in re.search(r"isr:([\d,]*)", s).group(1))
    r["isr_rejoin_after_unpause_ms"] = first_change(ev["watch"], m.get("unpause b3", 0), lambda s: re.search(r"isr:1,2,3\b", s) is not None)
    r["slow_sends_from_pause_ms"] = [ev["steady"].get("slow_first_ms", -1) - m.get("pause b3", 0), ev["steady"].get("slow_last_ms", -1) - m.get("pause b3", 0)]
    r["stall_seconds"] = stall_window(ev["timeline"], 9)


def k18(cl, r):
    for mode in ("kill", "stop"):
        ensure_all_up(cl, r, f"{mode}_brokers_ready_s")
        topic = f"k18{mode}"
        cl.create(topic, assignment="1:2:3", configs={"min.insync.replicas": 2})
        r[f"{mode}_wait_isr_s"] = cl.wait_isr(topic, "1,2,3")
        r[f"{mode}_leader_before"] = leader_back(cl, topic, 1)
        ev = timed_events(cl, f"{topic} 50 45 all 120000", [(10, f"{mode} b1", lambda m=mode: cl.step([m, cl.names["b1"]])[0])])
        at = ev["marks"].get(f"{mode} b1", 0)
        for key in ("events", "timeline", "watch", "steady", "marks"):
            r[f"{mode}_{key}"] = ev[key]
        r[f"{mode}_new_leader_after_ms"] = first_change(ev["watch"], at, lambda s: s.startswith("leader:") and not s.startswith("leader:1 ") and not s.startswith("leader:none"))
        r[f"{mode}_slow_sends_from_event_ms"] = [ev["steady"].get("slow_first_ms", -1) - at, ev["steady"].get("slow_last_ms", -1) - at]
        r[f"{mode}_stall_seconds"] = stall_window(ev["timeline"], 9)
        cl.step(["start", cl.names["b1"]])
        cl.wait_brokers(list(BROKERS))
        cl.wait_isr(topic, "1,2,3", 120)


def k19(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k19", assignment="1:2", configs={"min.insync.replicas": 1})
    r["wait_isr_s"] = cl.wait_isr("k19", "1,2")
    r["write_a_both_up"] = kv(cl.java("produce k19 100 all 15000 a")[1])
    cl.step(["stop", cl.names["b2"]])
    r["b2_stopped_isr_s"] = cl.wait_isr("k19", "1")
    r["write_b_only_b1"] = kv(cl.java("produce k19 50 all 15000 b")[1])
    cl.step(["stop", cl.names["b1"]])
    time.sleep(3)
    r["describe_both_down"] = cl.describe("k19")
    cl.step(["start", cl.names["b2"]])
    cl.wait_brokers([2, 3])
    time.sleep(15)
    r["describe_b2_back"] = cl.describe("k19")
    cl.tool("kafka-configs", "--alter --entity-type topics --entity-name k19 --add-config unclean.leader.election.enable=true")
    time.sleep(20)
    r["describe_20s_after_config"] = cl.describe("k19")
    r["election_output"] = cl.tool("kafka-leader-election", "--election-type unclean --topic k19 --partition 0")[1][-400:]
    time.sleep(3)
    r["describe_after_unclean_election"] = cl.describe("k19")
    r["write_c_after_election"] = kv(cl.java("produce k19 10 all 15000 c")[1])
    cl.step(["start", cl.names["b1"]])
    cl.wait_brokers(list(BROKERS))
    r["b1_rejoin_isr_s"] = cl.wait_isr("k19", "1,2", 120)
    r["consume_after"] = kv(cl.java("consume k19 read_uncommitted")[1])


def leaders(desc):
    out = {}
    for row in desc:
        out[row.get("Leader")] = out.get(row.get("Leader"), 0) + 1
    return dict(sorted(out.items()))


def k20(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k20", partitions=6, rf=3)
    time.sleep(3)
    r["leaders_start"] = leaders(cl.describe("k20"))
    cl.step(["stop", cl.names["b1"]])
    time.sleep(3)
    r["leaders_b1_down"] = leaders(cl.describe("k20"))
    cl.step(["start", cl.names["b1"]])
    cl.wait_brokers(list(BROKERS))
    t = time.monotonic()
    while time.monotonic() - t < 60:
        if all(row.get("Isr", "").count(",") == 2 for row in cl.describe("k20")):
            break
        time.sleep(1)
    time.sleep(5)
    r["leaders_b1_back"] = leaders(cl.describe("k20"))
    r["election_output"] = cl.tool("kafka-leader-election", "--election-type preferred --all-topic-partitions")[1][-600:]
    time.sleep(3)
    r["leaders_after_preferred"] = leaders(cl.describe("k20"))


def throttle_cfg(cl, broker):
    out = cl.tool("kafka-configs", f"--describe --entity-type brokers --entity-name {broker}")[1]
    return re.findall(r"(leader|follower)\.replication\.throttled\.rate=(\d+)", out)


def k21(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k21", assignment="1")
    out = cl.sh("tools", f"/opt/kafka/bin/kafka-producer-perf-test.sh --topic k21 --num-records 60000 --record-size 1000 --throughput -1 "
                          f"--producer-props bootstrap.servers={BOOT} acks=1 linger.ms=20 batch.size=262144 | tail -1", 600)[1]
    r["perf_fill"] = out.strip()[-300:]
    r["log_bytes"] = sum(v for f, v in cl.ls("b1", "k21").items() if f.endswith(".log"))
    for label, target, throttle in (("throttled", 2, 5000000), ("unthrottled", 1, None)):
        plan = json.dumps({"version": 1, "partitions": [{"topic": "k21", "partition": 0, "replicas": [target]}]})
        cl.sh("tools", f"echo '{plan}' > /tmp/plan-{label}.json")
        t = time.monotonic()
        extra = f" --throttle {throttle}" if throttle else ""
        r[f"{label}_execute"] = cl.tool("kafka-reassign-partitions", f"--reassignment-json-file /tmp/plan-{label}.json --execute{extra}")[1][-300:]
        while time.monotonic() - t < 300:
            out = cl.tool("kafka-reassign-partitions", "--list")[1]
            if "No partition reassignments found" in out:
                break
            time.sleep(1)
        r[f"{label}_seconds"] = round(time.monotonic() - t, 1)
        r[f"{label}_throttle_after_completion"] = throttle_cfg(cl, 1) + throttle_cfg(cl, 2)
        r[f"{label}_verify"] = cl.tool("kafka-reassign-partitions", f"--reassignment-json-file /tmp/plan-{label}.json --verify")[1][-500:]
        r[f"{label}_throttle_after_verify"] = throttle_cfg(cl, 1) + throttle_cfg(cl, 2)
        r[f"{label}_describe"] = cl.describe("k21")


def perf_mb_s(text):
    m = re.search(r"\(([\d.]+) MB/sec\)", text)
    return float(m.group(1)) if m else None


def steady_mb_s(per_second, lo, hi):
    vals = [per_second[i] for i in range(lo, min(hi, len(per_second)))]
    return round(sum(vals) / len(vals) / 1e6, 2) if vals else None


def burst_to_burst_mb_s(per_second, threshold=5_000_000):
    """A throttled client is acknowledged in bursts (about one quota window of data) separated by quiet seconds.
    Average from the second burst up to (not including) the last one: whole cycles only, the first free burst excluded."""
    big = [i for i, v in enumerate(per_second) if v > threshold]
    if len(big) < 3:
        return None
    return round(sum(per_second[big[1]:big[-1]]) / (big[-1] - big[1]) / 1e6, 2)


def k22(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k22one", assignment="1")
    cl.create("k22three", assignment="1,2,3")
    cl.tool("kafka-configs", "--alter --entity-type clients --entity-name slow --add-config producer_byte_rate=1048576")
    r["quota_describe"] = cl.tool("kafka-configs", "--describe --entity-type clients --entity-name slow")[1].strip()[-300:]
    time.sleep(3)
    for topic in ("k22one", "k22three"):
        for cid in ("slow", "fast"):
            # the unthrottled client is capped at 20 MB/s: enough to show it is not limited, without filling the disk
            out = cl.java(f"flood {topic} 40 {cid}" + (" 20" if cid == "fast" else ""), 900)[1]
            d = kv(out)
            per = [d.get(f"s{i}", 0) for i in range(40)]
            r[f"{topic}_{cid}_per_second_bytes"] = per
            r[f"{topic}_{cid}_first5s_mb_s"] = steady_mb_s(per, 0, 5)
            r[f"{topic}_{cid}_mb_s"] = steady_mb_s(per, 5, 40)
            r[f"{topic}_{cid}_burst_to_burst_mb_s"] = burst_to_burst_mb_s(per)
            r[f"{topic}_{cid}_throttle_max_ms"] = d.get("produce_throttle_time_max_ms")


def k23(cl, r):
    ensure_all_up(cl, r, "brokers_ready_s")
    cl.create("k23", partitions=6, rf=2)
    time.sleep(2)
    d = cl.describe("k23")
    r["placement"] = [row.get("Replicas") for row in d]
    r["partitions_with_b3"] = sum(1 for row in d if "3" in row.get("Replicas", "").split(","))
    r["partitions_spanning_both_racks"] = sum(1 for row in d if {BROKERS[int(x)] for x in row.get("Replicas", "").split(",") if x} == {"az1", "az2"})
    cl.create("k23f", assignment="1:2:3")
    cl.wait_isr("k23f", "1,2,3")
    r["fill"] = kv(cl.java("produce k23f 5000 all 60000 a 1000")[1])
    for rack in ("-", "az2", "az1"):
        r[f"fetch_rack_{rack}"] = kv(cl.java(f"rackfetch k23f {rack}")[1])


RUNNERS = {"K13": k13, "K14": k14, "K15": k15, "K16": k16, "K17": k17, "K18": k18, "K19": k19, "K20": k20, "K21": k21, "K22": k22, "K23": k23}


# ---------------- checks ----------------
def checks(e):
    c = {}

    def put(name, fn):
        try:
            c[name] = bool(fn())
        except Exception:
            c[name] = False

    k = e.get("K13", {})
    put("K13 several 1 MB segments, named by base offset", lambda: k["segments"] >= 4 and all(re.fullmatch(r"\d{20}\.log", n) for n in k["segment_names"]))
    put("K13 the active index is preallocated to 10 MB, a rolled one is trimmed", lambda: k["active_index_bytes"] == 10485760 and k["first_index_bytes"] < 100000)
    put("K13 the offset index is sparse: far fewer entries than records", lambda: 0 < k["first_index_entries"] < k["first_log_records"] / 3)
    k = e.get("K14", {})
    put("K14 retention.ms also removes an expired active segment", lambda: k["a_earliest_before"] == 0 and k["a_earliest_after"] == 100 and k["a_latest_after"] == 100)
    put("K14 retention.bytes deletes whole segments only", lambda: 1048576 <= k["b_log_bytes_after"] <= 2 * 1048576 + 100000 and k["b_earliest_after"] > 0)
    k = e.get("K15", {})
    put("K15 compaction keeps the last value per key (a: 2000 keys, b: 2000 keys)", lambda: k["k15a_pass1"]["prefix_a"] == 2000 and k["k15a_pass1"]["prefix_b"] == 2000)
    # the cleaner removed every record below offset 4,200: the survivors start there while the log still starts at 0
    put("K15 compaction leaves offset gaps instead of renumbering", lambda: k["k15a_pass1"]["min_offset"] > k["k15a_pass1"]["beginning_offsets"] and k["k15b_pass2"]["offset_gaps"] > 0)
    put("K15 tombstones stay while delete.retention.ms (1 day) has not passed", lambda: k["k15a_pass2"]["tombstones"] == 200)
    put("K15 with delete.retention.ms=0 a later cleaning removes the tombstones", lambda: k["k15b_pass2"]["tombstones"] == 0)
    k = e.get("K16", {})
    put("K16 acks=all works with 3 and with 2 in-sync replicas", lambda: k["all_up_acks_all"]["ok"] == 100 and k["one_down_acks_all"]["ok"] == 100)
    put("K16 acks=all fails with 1 in-sync replica (NotEnoughReplicas until delivery.timeout.ms)", lambda: k["two_down_acks_all"]["ok"] == 0 and k["two_down_acks_all"]["failed"] == 20)
    put("K16 acks=1 is accepted with 1 in-sync replica", lambda: k["two_down_acks_1"]["ok"] == 20)
    put("K16 strict min ISR: the acks=1 records are on disk but not visible", lambda: k["two_down_consume"]["count"] == 200 and k["two_down_records_on_leader_disk"] >= 220)
    put("K16 they become visible once the ISR is back to 2", lambda: k["b2_back_consume"]["count"] == 220)
    k = e.get("K17", {})
    put("K17 a frozen follower stalls acks=all writes for seconds", lambda: k["steady"]["max_ms"] > 3000)
    put("K17 no write fails while the ISR shrinks (delivery.timeout.ms 120 s)", lambda: k["steady"]["failed"] == 0)
    put("K17 the ISR drops the frozen follower, then takes it back", lambda: k["isr_shrink_after_pause_ms"] is not None and k["isr_rejoin_after_unpause_ms"] is not None)
    k = e.get("K18", {})
    put("K18 a killed leader is replaced and writes resume without loss", lambda: k["kill_new_leader_after_ms"] is not None and k["kill_steady"]["failed"] == 0)
    put("K18 a clean shutdown moves leadership faster than a kill", lambda: k["stop_new_leader_after_ms"] < k["kill_new_leader_after_ms"])
    put("K18 after a kill, sends stall longer than the election takes (in-flight requests wait request.timeout.ms)", lambda: k["kill_steady"]["max_ms"] > k["kill_new_leader_after_ms"] + 5000)
    put("K18 a clean shutdown keeps every send under 1 s", lambda: k["stop_steady"]["max_ms"] < 1000)
    k = e.get("K19", {})
    put("K19 with both replicas down and unclean off, b2 back alone has no leader", lambda: k["describe_b2_back"][0]["Leader"] == "none")
    put("K19 the unclean election makes b2 leader", lambda: k["describe_after_unclean_election"][0]["Leader"] == "2")
    put("K19 the 50 records written only to b1 are lost", lambda: k["consume_after"].get("prefix_b", 0) == 0 and k["consume_after"]["prefix_a"] == 100 and k["consume_after"]["prefix_c"] == 10)
    k = e.get("K20", {})
    put("K20 a restarted broker comes back with no leaders", lambda: k["leaders_b1_back"].get("1", 0) == 0 and k["leaders_start"].get("1", 0) > 0)
    put("K20 a preferred election gives them back", lambda: k["leaders_after_preferred"] == k["leaders_start"])
    k = e.get("K21", {})
    put("K21 the throttle slows the move", lambda: k["throttled_seconds"] > 2 * k["unthrottled_seconds"])
    put("K21 the throttle stays after completion until --verify", lambda: len(k["throttled_throttle_after_completion"]) > 0 and len(k["throttled_throttle_after_verify"]) == 0)
    k = e.get("K22", {})
    put("K22 the quota holds a client near 1 MiB/s on one broker (burst to burst)", lambda: 0.8 < k["k22one_slow_burst_to_burst_mb_s"] < 1.4 and k["k22one_fast_mb_s"] > 10)
    put("K22 the quota is per broker: three leaders give about 3x", lambda: 2.2 < k["k22three_slow_burst_to_burst_mb_s"] / k["k22one_slow_burst_to_burst_mb_s"] < 3.8)
    put("K22 the broker delays instead of failing: the slow client reports throttle time", lambda: k["k22one_slow_throttle_max_ms"] > 0)
    k = e.get("K23", {})
    put("K23 rack-aware placement puts the lone az2 broker in every partition", lambda: k["partitions_with_b3"] == 6 and k["partitions_spanning_both_racks"] == 6)
    put("K23 client.rack=az2 fetches from follower b3", lambda: k["fetch_rack_az2"].get("bytes_b3", 0) > 4_000_000 and k["fetch_rack_az2"].get("bytes_b1", 0) < 1_000_000)
    put("K23 without client.rack the consumer fetches from the leader b1", lambda: k["fetch_rack_-"].get("bytes_b1", 0) > 4_000_000)
    return c


def run(only, result):
    tag = uuid.uuid4().hex[:8]
    log = []
    cl = Cluster(tag, log)
    result["steps"] = log
    e = result.setdefault("experiments", {})
    try:
        cl.start()
        result["brokers_ready_s"] = cl.wait_brokers(list(BROKERS))
        result["broker_version"] = cl.sh("tools", "/opt/kafka/bin/kafka-topics.sh --version")[1].strip()
        result["features"] = cl.sh("tools", f"/opt/kafka/bin/kafka-features.sh --bootstrap-server {BOOT} describe")[1][-1500:]
        code, out, _ = cl.build()
        result["build_exit"], result["java_version"] = code, out.strip()[-300:]
        if code != 0:
            raise RuntimeError("build failed")
        for k in only:
            r = e.setdefault(k, {})
            t = time.monotonic()
            try:
                RUNNERS[k](cl, r)
            except Exception as ex:          # keep what the experiment measured before it broke
                r["error"] = repr(ex)
            r["_seconds"] = round(time.monotonic() - t, 1)
    finally:
        cl.cleanup()
    try:
        result["checks"] = {k: v for k, v in checks(e).items() if k.split()[0] in only}
    except Exception as ex:
        result["checks"], result["checks_error"] = {}, repr(ex)
    return result


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", action="store_true")
    ap.add_argument("--output")
    ap.add_argument("--only", default=",".join(EXPERIMENTS))
    ap.add_argument("--docker-data", action="append", default=[], help="extra path to check for free space (Docker data disk)")
    a = ap.parse_args(argv)
    only = [x.strip() for x in a.only.split(",") if x.strip()]
    bad = [x for x in only if x not in EXPERIMENTS]
    if bad:
        ap.error(f"unknown experiments: {bad}")
    if not a.run:
        print("Plan (dry run):")
        for line in __doc__.splitlines():
            if re.match(r"\s+K\d+\s", line) and line.split()[0] in only:
                print(line)
        print("Images:", KAFKA_IMAGE, BUILD_IMAGE, "| controller 1 + brokers", dict(BROKERS), "| broker:", " ".join(BROKER_LIMITS))
        return 0
    if not a.output:
        ap.error("--output is required with --run")
    out = Path(a.output)
    if out.exists():
        ap.error(f"{out} exists: use a new run id (never overwrite a run)")
    low = [p for p in [str(Path.home())] + a.docker_data if (free_gb(p) or 99) < 10]
    if low:
        ap.error("less than 10 GB free on: " + ", ".join(low))
    out.mkdir(parents=True)
    result = {"environment": {"code": code_version(), "date": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                              "docker": docker(["version", "--format", "{{.Server.Version}}"])[1].strip(),
                              "images": image_digests((KAFKA_IMAGE, BUILD_IMAGE)), "host_cpus": os.cpu_count(),
                              "controller_env": CONTROLLER_ENV, "broker_env": {i: broker_env(i) for i in BROKERS}, "experiments": only}}
    try:
        run(only, result)
    except Exception as ex:
        result["error"] = repr(ex)
    # host paths are replaced by "<repo>" so a public repository does not record the local checkout location
    text = json.dumps(result, ensure_ascii=False, indent=1).replace(REPO.as_posix(), "<repo>").replace(str(REPO), "<repo>")
    (out / "result.json").write_text(text, encoding="utf-8", newline="\n")
    failed = [k for k, ok in result.get("checks", {}).items() if not ok]
    print("checks failed:", failed or "none", "| error:", result.get("error", "none"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
