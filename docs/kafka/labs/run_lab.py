#!/usr/bin/env python3
"""Kafka lab for the Kafka topic: measures what the docs claim, on apache/kafka:4.4.0 and kafka-clients 4.4.0.

One run starts a single-node KRaft broker on a private Docker network, builds labs/kafkaapp with Maven
(maven:3.9-eclipse-temurin-21, dependency cache in the sk-java-lab-m2 volume), runs the client
experiments, then reads broker-side evidence with kafka-dump-log. Every container and the network are
removed afterwards. The result file keeps the raw output, the parsed numbers and `checks`
(True = what the docs state was observed).

  K1  batching: linger.ms 0 / 5 / 50 for a burst and for a steady 1 record/ms, batch.size 16 KB vs 128 KB, latency of one send().get()
  K2  idempotence: which producer settings switch it off silently and which are rejected
  K3  partitioning: same key -> same partition, keys that move when partitions grow 6 -> 12, null-key sticky runs
  K4  send() blocks for max.block.ms when the topic is missing (auto-create off)
  K5  compression: none / gzip / snappy / lz4 / zstd, bytes stored on the broker for 50,000 JSON records
  K6  transactions: aborted records, control markers in offsets, an open transaction holding back read_committed
  K7  commit placement: auto-commit, commit-before-processing and process-then-commit when the consumer dies
  K8  processing longer than max.poll.interval.ms under the classic and the consumer group protocol
  K9  a member joins a 6-partition group: eager vs cooperative vs consumer protocol (KIP-848)
  K10 five consumers on three partitions
  K11 auto.offset.reset=latest for a new group
  K12 a member restarts within the session timeout: dynamic vs static membership (classic protocol)
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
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
EXPERIMENTS = [f"K{i}" for i in range(1, 13)]
BROKER_ENV = {
    "KAFKA_NODE_ID": "1", "KAFKA_PROCESS_ROLES": "broker,controller",
    "KAFKA_LISTENERS": "PLAINTEXT://:9092,CONTROLLER://:9093", "KAFKA_ADVERTISED_LISTENERS": "PLAINTEXT://kafka:9092",
    "KAFKA_CONTROLLER_LISTENER_NAMES": "CONTROLLER", "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP": "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT",
    "KAFKA_CONTROLLER_QUORUM_VOTERS": "1@localhost:9093", "KAFKA_LOG_DIRS": "/tmp/kraft-combined-logs",
    # a single broker cannot hold the internal topics at their production replication factor of 3
    "KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR": "1", "KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR": "1",
    "KAFKA_TRANSACTION_STATE_LOG_MIN_ISR": "1", "KAFKA_SHARE_COORDINATOR_STATE_TOPIC_REPLICATION_FACTOR": "1",
    "KAFKA_SHARE_COORDINATOR_STATE_TOPIC_MIN_ISR": "1",
    # lab-only: K4 needs a missing topic to stay missing; the classic join delay would add 3 s to every group start
    "KAFKA_AUTO_CREATE_TOPICS_ENABLE": "false", "KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS": "0",
}
BROKER_LIMITS = ["--cpus=2", "--memory=2g"]
CLIENT_LIMITS = ["--cpus=2", "--memory=3g"]


def docker(args, timeout=900):
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    p = subprocess.run(["docker"] + args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env)
    return p.returncode, p.stdout, p.stderr


def sections(text):
    parts, cur = {}, None
    for line in text.splitlines():
        if line.startswith("@@"):
            cur = line[2:].strip()
            parts[cur] = []
        elif cur:
            parts[cur].append(line)
    return {k: "\n".join(v) for k, v in parts.items()}


def kv(text):
    out = {}
    for line in text.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = int(v) if re.fullmatch(r"-?\d+", v.strip()) else v.strip()
    return out


def image_digests(images):
    listing = docker(["images", "--digests", "--format", "{{.Repository}}:{{.Tag}} {{.Digest}}"])[1]
    found = dict(line.split(" ", 1) for line in listing.splitlines() if " " in line)
    return {img: found.get(img, "").strip() for img in images}


def free_gb(path):
    try:
        return shutil.disk_usage(path).free / 1e9
    except OSError:
        return None


def num(s):
    m = re.search(r"-?\d+(?:\.\d+)?", str(s))
    return float(m.group()) if m else None


# ---------------- broker-side evidence ----------------
def dump_batches(container, topic):
    """kafka-dump-log over partition 0 of `topic`: one dict per batch (count, producerId, isTransactional, isControl, compresscodec)."""
    code, out, err = docker(["exec", container, "sh", "-c",
                             f"/opt/kafka/bin/kafka-dump-log.sh --files $(ls /tmp/kraft-combined-logs/{topic}-0/*.log | head -1)"], 300)
    batches = []
    for line in out.splitlines():
        if not line.startswith("baseOffset:"):
            continue
        b = {}
        for k in ("baseOffset", "lastOffset", "count", "producerId", "baseSequence", "isTransactional", "isControl", "compresscodec", "size"):
            m = re.search(rf"\b{k}: (\S+)", line)
            if m:
                v = m.group(1)
                b[k] = int(v) if re.fullmatch(r"-?\d+", v) else v
        batches.append(b)
    return {"exit": code, "batches": batches, "stderr": err[-300:]}


# ---------------- checks ----------------
def checks(p, broker):
    c = {}

    def put(name, fn):
        try:
            c[name] = bool(fn())
        except Exception:   # a value that was not printed counts as not observed
            c[name] = False
    k1 = kv(p.get("K1", ""))
    if k1:
        put("K1.default_linger_is_5", lambda: k1.get("default_linger_ms") == 5)
        put("K1.burst_fills_batch_size_whatever_linger", lambda: all(num(k1.get(f"linger{l}.batch_size_avg_bytes")) > 12000 for l in (0, 5, 50)))
        put("K1.steady_linger50_many_records_per_request", lambda: num(k1.get("steady_l50.records_per_request_avg")) >= 20 * num(k1.get("steady_l0.records_per_request_avg")))
        put("K1.bigger_batch_size_fewer_requests", lambda: num(k1.get("burst_batch128k_linger50.request_total")) < num(k1.get("linger50.request_total")) / 3)
        put("K1.single_send_waits_about_linger", lambda: num(k1.get("linger50.single_send_get_p50_ms")) >= 40 > num(k1.get("linger0.single_send_get_p50_ms")))
    k2 = kv(p.get("K2", ""))
    if k2:
        put("K2.default_idempotent_acks_all", lambda: "enable.idempotence=true" in str(k2.get("defaults")) and "acks=-1" in str(k2.get("defaults")))
        put("K2.acks1_silently_disables", lambda: str(k2.get("acks_1_only", "")).startswith("created, enable.idempotence=false"))
        put("K2.retries0_silently_disables", lambda: str(k2.get("retries_0_only", "")).startswith("created, enable.idempotence=false"))
        put("K2.max_in_flight_10_rejected", lambda: str(k2.get("max_in_flight_10_only", "")).startswith("rejected"))
        put("K2.acks1_with_explicit_idempotence_rejected", lambda: str(k2.get("acks_1_with_idempotence_true", "")).startswith("rejected"))
        d, a = broker.get("k2-default", {}).get("batches", []), broker.get("k2-acks1", {}).get("batches", [])
        if d and a:
            put("K2.log_producerId_set_by_default", lambda: d[0].get("producerId", -1) >= 0)
            put("K2.log_producerId_missing_with_acks1", lambda: a[0].get("producerId") == -1)
    k3 = kv(p.get("K3", ""))
    if k3:
        put("K3.same_key_one_partition", lambda: k3.get("same_key_20_sends_distinct_partitions") == 1)
        moved = num(str(k3.get("keys_moved_after_6_to_12_partitions", "")).split("/")[0])
        put("K3.about_half_the_keys_move", lambda: moved is not None and 350 <= moved <= 650)
        put("K3.null_key_sticky_runs", lambda: num(k3.get("null_key_avg_run_length")) >= 50)
    k4 = kv(p.get("K4", ""))
    if k4:
        put("K4.send_blocked_about_max_block_ms", lambda: 2800 <= num(k4.get("send_call_returned_after_wall_ms")) <= 4500)
        put("K4.failed_with_timeout", lambda: "TimeoutException" in str(k4.get("future_failed_with")))
    k5 = kv(p.get("K5", ""))
    if k5:
        none = num(k5.get("none.log_bytes"))
        put("K5.every_codec_smaller_than_none", lambda: all(num(k5.get(f"{x}.log_bytes")) < none for x in ("gzip", "snappy", "lz4", "zstd")))
    k6 = kv(p.get("K6", ""))
    if k6:
        put("K6.uncommitted_sees_aborted", lambda: k6.get("read_uncommitted_records") == 30)
        put("K6.committed_hides_aborted", lambda: k6.get("read_committed_records") == 20)
        put("K6.markers_take_offsets", lambda: k6.get("end_offset") == 33)
        put("K6.open_tx_blocks_later_plain_records", lambda: k6.get("open_tx.read_committed_records") == 0 and k6.get("open_tx.read_uncommitted_records") == 10)
        put("K6.after_abort_plain_records_visible", lambda: k6.get("after_abort.read_committed_records") == 5)
        ctrl = [b for b in broker.get("k6", {}).get("batches", []) if b.get("isControl") == "true"]
        if broker.get("k6"):
            put("K6.log_has_3_control_batches", lambda: len(ctrl) == 3)
    k7 = kv(p.get("K7", ""))
    if k7:
        put("K7.auto_commit_crash_duplicates", lambda: num(k7.get("auto.processed_twice")) > 0 and k7.get("auto.never_processed") == 0)
        put("K7.commit_first_crash_loses", lambda: num(k7.get("commitfirst.never_processed")) > 0)
        put("K7.process_then_commit_duplicates_one_batch_only", lambda: k7.get("processfirst.never_processed") == 0 and 0 < num(k7.get("processfirst.processed_twice")) <= 100)
    k8 = kv(p.get("K8", ""))
    if k8:
        put("K8.classic_commit_fails", lambda: "commit_failed_with" in " ".join(k for k in k8 if k.startswith("classic")))
        put("K8.classic_records_redelivered_after_rejoin", lambda: k8.get("classic.next_poll_first_offset") == 0)
        put("K8.classic_partitions_lost_not_revoked", lambda: k8.get("classic.onPartitionsLost_calls") == 1 and k8.get("classic.onPartitionsRevoked_calls") == 0)
        put("K8.consumer_protocol_single_member_commit_succeeds_after_rejoin", lambda: k8.get("consumer.commit") == "succeeded")
    k9 = kv(p.get("K9", ""))
    if k9:
        put("K9.eager_gives_up_all_6", lambda: k9.get("eager.partitions_A_gave_up") == 6)
        put("K9.cooperative_gives_up_3", lambda: k9.get("cooperative.partitions_A_gave_up") == 3)
        put("K9.consumer_protocol_gives_up_3", lambda: k9.get("consumer.partitions_A_gave_up") == 3)
    k10 = kv(p.get("K10", ""))
    if k10:
        put("K10.two_idle_consumers", lambda: str(k10.get("partitions_per_consumer")) == "[1, 1, 1, 0, 0]")
    k11 = kv(p.get("K11", ""))
    if k11:
        put("K11.latest_skips_old_records", lambda: k11.get("read_of_those") == 0 and k11.get("read_of_10_written_after") == 10)
    k12 = kv(p.get("K12", ""))
    if k12:
        put("K12.dynamic_restart_rebalances", lambda: num(k12.get("dynamic.A_revocations_during_B_restart")) >= 1)
        put("K12.static_restart_no_rebalance", lambda: k12.get("static.A_revocations_during_B_restart") == 0)
    return c


def run(only, partial):
    tag = uuid.uuid4().hex[:8]
    net, broker = f"sk-kafka-net-{tag}", f"sk-kafka-{tag}"
    log = []

    def step(args, timeout=600):
        code, out, err = docker(args, timeout)
        log.append({"command": "docker " + " ".join(args), "exit": code, "err": err[-500:]})
        return code, out, err

    result = partial
    try:
        step(["network", "create", net])
        env = [x for k, v in BROKER_ENV.items() for x in ("-e", f"{k}={v}")]
        step(["run", "-d", "--name", broker, "--network", net, "--network-alias", "kafka", *BROKER_LIMITS, *env, KAFKA_IMAGE])
        ready = False
        for _ in range(90):
            if docker(["exec", broker, "/opt/kafka/bin/kafka-topics.sh", "--bootstrap-server", "localhost:9092", "--list"], 60)[0] == 0:
                ready = True
                break
            time.sleep(2)
        result["broker_ready"] = ready
        result["broker_version"] = docker(["exec", broker, "/opt/kafka/bin/kafka-topics.sh", "--version"])[1].strip()
        script = ("cp -r /src /tmp/app && cd /tmp/app && mvn -q -B -DskipTests package dependency:build-classpath -Dmdep.outputFile=cp.txt >/tmp/build.log 2>&1 "
                  "|| { tail -40 /tmp/build.log; exit 3; }; "
                  "java -version 2>&1 | head -1; "
                  f"java -Dorg.slf4j.simpleLogger.defaultLogLevel=warn -cp target/classes:$(cat cp.txt) lab.KafkaLab {' '.join(only)} 2>/tmp/err.log; "
                  "echo @@STDERR; grep -vE '^\\s+at ' /tmp/err.log | tail -25")
        code, out, err = step(["run", "--rm", "--network", net, "-e", "KAFKA=kafka:9092", *CLIENT_LIMITS,
                               "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{APP_DIR.as_posix()}:/src:ro", BUILD_IMAGE, "sh", "-c", script], 3600)
        result.update({"client_exit": code, "stdout": out, "client_stderr_tail": err[-2000:]})
        evidence = {}
        topics = {"K1": ["k1-l0", "k1-l50", "k1-steady-l0", "k1-steady-l50"], "K2": ["k2-default", "k2-acks1"], "K5": ["k5-none", "k5-zstd"], "K6": ["k6", "k6b"]}
        for k, ts in topics.items():
            if k in only:
                for t in ts:
                    evidence[t] = dump_batches(broker, t)
        result["broker_evidence"] = evidence
    finally:
        docker(["rm", "-f", broker])
        docker(["network", "rm", net])
    result["steps"] = log
    parts = sections(result.get("stdout", ""))
    result["parsed"] = {k: kv(v) for k, v in parts.items() if k.startswith("K")}
    summary = {}
    for t, d in result.get("broker_evidence", {}).items():
        bs = [b for b in d["batches"] if b.get("isControl") != "true"]
        if bs:
            summary[t] = {"batches": len(bs), "records": sum(b.get("count", 0) for b in bs),
                          "avg_records_per_batch": round(sum(b.get("count", 0) for b in bs) / len(bs), 1),
                          "first_producerId": bs[0].get("producerId"), "codec": bs[-1].get("compresscodec"),
                          "control_batches": len(d["batches"]) - len(bs)}
    result["broker_summary"] = summary
    try:
        result["checks"] = checks(parts, result.get("broker_evidence", {}))
    except Exception as e:      # a missing value must not throw away the raw output
        result["checks"], result["checks_error"] = {}, repr(e)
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
        print("Images:", KAFKA_IMAGE, BUILD_IMAGE, "| broker:", " ".join(BROKER_LIMITS), "| client:", " ".join(CLIENT_LIMITS))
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
                              "broker_env": BROKER_ENV, "experiments": only}}
    partial = {}
    try:
        result.update(run(only, partial))
    except Exception as e:
        result.update(partial)
        result["error"] = repr(e)
    # host paths are replaced by "<repo>" so a public repository does not record the local checkout location
    text = json.dumps(result, ensure_ascii=False, indent=1).replace(REPO.as_posix(), "<repo>").replace(str(REPO), "<repo>")
    (out / "result.json").write_text(text, encoding="utf-8", newline="\n")
    failed = [k for k, ok in result.get("checks", {}).items() if not ok]
    print("checks failed:", failed or "none", "| error:", result.get("error", "none"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
