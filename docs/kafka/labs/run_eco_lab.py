#!/usr/bin/env python3
"""Ecosystem lab for the Kafka topic (Connect, Debezium, Kafka Streams, Schema Registry, ksqlDB) on Kafka 4.4.

One run starts a single KRaft node (apache/kafka:4.4.0, broker + controller) on a private Docker network, a tools
container for the CLI and a Maven container that builds labs/kafkaapp once (kafka-clients and kafka-streams 4.4.0)
and also sends REST calls with curl. Each group of experiments starts the services it needs and removes them
afterwards: Connect workers (the Kafka image), Postgres 17.12 with the Debezium 3.8.0 plugin (downloaded into a
Docker volume and checked against its Maven Central SHA-1), Confluent Schema Registry 8.4.1 and ksqlDB 8.4.1
(Confluent Platform 8.4 is built on Kafka 4.4). Every container, the network and the data volume are removed at the
end. The result file keeps the raw output of every step, the parsed numbers and `checks` (True = what the docs
state was observed).

  K24 Connect internals: default internal-topic RF on one broker, internal topics, source offsets keyed by connector name
  K25 a Connect worker killed mid-stream: duplicates with the default offset flush, with 1 s, and with exactly-once source
  K26 sink errors: errors.tolerance none / all, a DLQ with its default RF 3, a DLQ with context headers
  K27 Debezium on Postgres: snapshot and change events, replica identity, WAL held by a stopped connector's slot
  K28 Kafka Streams internal topics; generated names shift when a step is added; explicit names keep the state
  K29 Kafka Streams killed mid-stream: at-least-once (30 s and 2 s commits) vs exactly_once_v2
  K30 event time: grace, late records dropped, suppress waits for stream time, the record cache collapses updates
  K31 state restore from the changelog: local checkpoint kept vs wiped
  K32 stream-table join: what the join sees and when; co-partitioning is checked at startup
  K33 Schema Registry wire format: magic byte and schema ID, the same schema in two subjects
  K34 compatibility: BACKWARD / FORWARD / FULL on common Avro changes; a chain that only *_TRANSITIVE rejects
  K35 auto-registration, soft delete and hard delete, and what a consumer of old records sees
  K36 ksqlDB: push queries and persistent queries start at latest; repartition topics; pull queries
  K37 ksqlDB: a join on topics with different partition counts; persistent queries survive a server restart
"""
import argparse
import datetime
import json
import os
import re
import secrets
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
SR_IMAGE = "confluentinc/cp-schema-registry:8.4.1"
KSQL_IMAGE = "confluentinc/cp-ksqldb-server:8.4.1"
PG_IMAGE = "postgres:17.12"
M2_VOLUME = "sk-java-lab-m2"
DEBEZIUM_VERSION = "3.8.0.Final"
DEBEZIUM_URL = ("https://repo1.maven.org/maven2/io/debezium/debezium-connector-postgres/"
                f"{DEBEZIUM_VERSION}/debezium-connector-postgres-{DEBEZIUM_VERSION}-plugin.tar.gz")
DEBEZIUM_SHA1 = "e41edc6ec59da1c181326c8072e4343d5b58672f"
EXPERIMENTS = [f"K{i}" for i in range(24, 38)]
BOOT = "k1:9092"
BROKER_ENV = {
    "KAFKA_NODE_ID": "1", "KAFKA_PROCESS_ROLES": "broker,controller",
    "KAFKA_LISTENERS": "PLAINTEXT://:9092,CONTROLLER://:9093", "KAFKA_ADVERTISED_LISTENERS": "PLAINTEXT://k1:9092",
    "KAFKA_CONTROLLER_LISTENER_NAMES": "CONTROLLER", "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP": "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT",
    "KAFKA_CONTROLLER_QUORUM_VOTERS": "1@localhost:9093", "KAFKA_LOG_DIRS": "/tmp/kraft-combined-logs",
    "KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR": "1", "KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR": "1",
    "KAFKA_TRANSACTION_STATE_LOG_MIN_ISR": "1", "KAFKA_SHARE_COORDINATOR_STATE_TOPIC_REPLICATION_FACTOR": "1",
    "KAFKA_SHARE_COORDINATOR_STATE_TOPIC_MIN_ISR": "1", "KAFKA_HEAP_OPTS": "-Xms1g -Xmx1g",
    # lab-only: topics are created explicitly (or by Connect, Streams, Schema Registry, ksqlDB through the admin API)
    "KAFKA_AUTO_CREATE_TOPICS_ENABLE": "false", "KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS": "0",
}
CONNECT_JAR = "/opt/kafka/libs/connect-file-4.4.0.jar"


def docker(args, timeout=900, stdin=None):
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    p = subprocess.run(["docker"] + args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                       env=env, input=stdin)
    return p.returncode, p.stdout, p.stderr


def kv(text):
    out = {}
    for line in text.splitlines():
        if "=" in line and not line.startswith(" "):
            k, v = line.split("=", 1)
            out[k.strip()] = int(v) if re.fullmatch(r"-?\d+", v.strip()) else v.strip()
    return out


def parse_http(text):
    """curl output with the status code on the last line -> (code, parsed body or text)."""
    body, _, code = text.rstrip("\n").rpartition("\n")
    try:
        code = int(code)
    except ValueError:
        return None, text
    try:
        return code, json.loads(body) if body.strip() else None
    except ValueError:
        return code, body


def parse_describe(text):
    """kafka-topics --describe -> {"partitions": n, "rf": n, "configs": {k: v}}."""
    head = next((l for l in text.splitlines() if "PartitionCount:" in l), "")
    d = {}
    m = re.search(r"PartitionCount:\s*(\d+)", head)
    d["partitions"] = int(m.group(1)) if m else None
    m = re.search(r"ReplicationFactor:\s*(\d+)", head)
    d["rf"] = int(m.group(1)) if m else None
    m = re.search(r"Configs:\s*(.*)$", head)
    d["configs"] = dict(x.split("=", 1) for x in m.group(1).split(",") if "=" in x) if m and m.group(1).strip() else {}
    return d


def parse_dump(text):
    """EcoLab dump output r<offset>=key\\tvalue -> list of [offset, key, value-or-None, parsed-json-or-None]."""
    rows = []
    for m in re.finditer(r"^r(\d+)=(.*?)\t(.*)$", text, re.M):
        v = None if m.group(3) == "null" else m.group(3)
        try:
            j = json.loads(v) if v else None
        except ValueError:
            j = None
        rows.append([int(m.group(1)), m.group(2), v, j])
    return rows


def parse_rows(text):
    """ksqlDB /query output -> list of row lists. ksqlDB 8.4 answers with a header object on the first line and one
    JSON array per row; the older {"row": {"columns": [...]}} form is also accepted. A stream cut by --max-time keeps
    its complete lines."""
    rows = []
    for line in text.splitlines():
        line = line.strip().rstrip(",")
        if not line or line in ("[", "]"):
            continue
        try:
            d = json.loads(line)
        except ValueError:
            try:
                d = json.loads(line.lstrip("[").rstrip("]"))
            except ValueError:
                continue
        if isinstance(d, list):
            rows.append(d)
        elif isinstance(d, dict) and isinstance(d.get("row"), dict):
            rows.append(d["row"].get("columns"))
    return rows


def avro_v1():
    return {"type": "record", "name": "Order", "namespace": "lab", "fields": [{"name": "id", "type": "long"}, {"name": "amount", "type": "double"}]}


def with_fields(fields, name="Order"):
    return {"type": "record", "name": name, "namespace": "lab", "fields": fields}


def image_digests(images):
    listing = docker(["images", "--digests", "--format", "{{.Repository}}:{{.Tag}} {{.Digest}}"])[1]
    found = dict(line.split(" ", 1) for line in listing.splitlines() if " " in line)
    return {img: found.get(img, "").strip() for img in images}


def free_gb(path):
    try:
        return shutil.disk_usage(path).free / 1e9
    except OSError:
        return None


class Lab:
    def __init__(self, tag, log):
        self.tag, self.log = tag, log
        self.net = f"sk-keco-net-{tag}"
        self.data = f"sk-keco-data-{tag}"
        self.names = {"k1": f"sk-keco-k1-{tag}", "tools": f"sk-keco-tools-{tag}", "client": f"sk-keco-client-{tag}"}
        self.extra = []                 # containers started by experiments
        self.pg_password = secrets.token_hex(12)

    # -------- docker helpers --------
    def step(self, args, timeout=600, record=True, stdin=None):
        t = time.monotonic()
        code, out, err = docker(args, timeout, stdin)
        if record:
            self.log.append({"command": ("docker " + " ".join(args)).replace(self.pg_password, "<pw>")[:400], "exit": code,
                             "seconds": round(time.monotonic() - t, 2), "out": out[-1500:].replace(self.pg_password, "<pw>"),
                             "err": err[-600:].replace(self.pg_password, "<pw>")})
        return code, out, err

    def sh(self, who, cmd, timeout=600, record=True):
        name = self.names.get(who, who)
        return self.step(["exec", name, "sh", "-c", cmd], timeout, record)

    def tool(self, name, args, timeout=300):
        return self.sh("tools", f"/opt/kafka/bin/{name}.sh --bootstrap-server {BOOT} {args}", timeout)

    def java(self, args, timeout=900):
        return self.sh("client", "cd /tmp/app && java -Dorg.slf4j.simpleLogger.defaultLogLevel=error "
                                 f"-cp target/classes:$(cat cp.txt) lab.EcoLab {args}", timeout)

    def http(self, method, url, body=None, timeout=60, record=True):
        args = ["exec", "-i", self.names["client"], "curl", "-s", "--max-time", str(timeout), "-w", "\n%{http_code}", "-X", method,
                "-H", "Content-Type: application/json", url]
        stdin = None
        if body is not None:
            args += ["--data-binary", "@-"]
            stdin = body if isinstance(body, str) else json.dumps(body)
        code, out, err = self.step(args, timeout + 30, record, stdin)
        return parse_http(out)

    def create(self, topic, partitions=1, configs=None):
        args = f"--create --topic {topic} --partitions {partitions} --replication-factor 1"
        for k, v in (configs or {}).items():
            args += f" --config {k}={v}"
        return self.tool("kafka-topics", args)[0]

    def describe(self, topic):
        return parse_describe(self.tool("kafka-topics", f"--describe --topic {topic}")[1])

    def offsets(self, topic):
        out = self.tool("kafka-get-offsets", f"--topic {topic} --time latest")[1]
        return sum(int(x) for x in re.findall(r":\d+:(\d+)$", out, re.M))

    def topics(self):
        return sorted(self.tool("kafka-topics", "--list")[1].split())

    def run(self, key, args):
        """docker run -d with a tracked name and a network alias equal to `key`."""
        name = f"sk-keco-{key}-{self.tag}"
        self.names[key] = name
        self.extra.append(name)
        self.step(["run", "-d", "--name", name, "--network", self.net, "--network-alias", key, *args])
        return name

    def rm(self, key):
        if key in self.names:
            docker(["rm", "-f", self.names[key]])

    # -------- lifecycle --------
    def start(self):
        self.step(["network", "create", self.net])
        self.step(["volume", "create", self.data])
        # the Kafka image runs as a non-root user: make the shared data volume writable for it
        self.step(["run", "--rm", "-u", "0", "-v", f"{self.data}:/data", "--entrypoint", "sh", KAFKA_IMAGE, "-c", "chmod 777 /data"])
        env = [x for k, v in BROKER_ENV.items() for x in ("-e", f"{k}={v}")]
        self.step(["run", "-d", "--name", self.names["k1"], "--network", self.net, "--network-alias", "k1", "--cpus=2", "--memory=2g", *env, KAFKA_IMAGE])
        self.step(["run", "-d", "--name", self.names["tools"], "--network", self.net, "--cpus=1", "--memory=1g",
                   "-e", "KAFKA_HEAP_OPTS=-Xmx384m", "--entrypoint", "sleep", KAFKA_IMAGE, "infinity"])
        self.step(["run", "-d", "--name", self.names["client"], "--network", self.net, "--cpus=2", "--memory=3g", "-e", f"KAFKA={BOOT}",
                   "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{APP_DIR.as_posix()}:/src:ro", "--entrypoint", "sleep", BUILD_IMAGE, "infinity"])

    def wait_broker(self, seconds=120):
        t = time.monotonic()
        while time.monotonic() - t < seconds:
            if self.tool("kafka-topics", "--list")[0] == 0:
                return round(time.monotonic() - t, 1)
            time.sleep(2)
        return None

    def build(self):
        return self.sh("client", "cp -r /src /tmp/app && cd /tmp/app && mvn -q -B -DskipTests package dependency:build-classpath "
                                 "-Dmdep.outputFile=cp.txt >/tmp/build.log 2>&1 || { tail -40 /tmp/build.log; exit 3; }; java -version 2>&1 | head -1", 1800)

    def cleanup(self):
        for n in list(self.names.values()) + self.extra:
            docker(["rm", "-f", n])
        docker(["network", "rm", self.net])
        docker(["volume", "rm", self.data])

    # -------- Connect --------
    def worker(self, key, group, extra=None, rf1=True, plugins=False):
        props = {"bootstrap.servers": BOOT, "group.id": group, "config.storage.topic": f"{group}-configs",
                 "offset.storage.topic": f"{group}-offsets", "status.storage.topic": f"{group}-status",
                 "key.converter": "org.apache.kafka.connect.storage.StringConverter",
                 "value.converter": "org.apache.kafka.connect.storage.StringConverter",
                 "listeners": "http://:8083", "rest.advertised.host.name": key,
                 "plugin.path": CONNECT_JAR + (",/plugins" if plugins else "")}
        if rf1:
            props.update({"config.storage.replication.factor": "1", "offset.storage.replication.factor": "1", "status.storage.replication.factor": "1"})
        props.update(extra or {})
        text = "\n".join(f"{k}={v}" for k, v in props.items())
        vols = ["-v", f"{self.data}:/data"] + (["-v", f"sk-debezium-{DEBEZIUM_VERSION}:/plugins:ro"] if plugins else [])
        self.rm(key)
        self.run(key, ["--cpus=2", "--memory=1536m", *vols, "-e", "KAFKA_HEAP_OPTS=-Xms768m -Xmx768m", "-e", f"WORKER_PROPS={text}",
                       "--entrypoint", "sh", KAFKA_IMAGE, "-c",
                       'printf "%s\\n" "$WORKER_PROPS" > /tmp/w.properties && exec /opt/kafka/bin/connect-distributed.sh /tmp/w.properties'])
        return props

    def wait_rest(self, url, seconds=120):
        t = time.monotonic()
        while time.monotonic() - t < seconds:
            code, _ = self.http("GET", url, timeout=5, record=False)
            if code == 200:
                return round(time.monotonic() - t, 1)
            time.sleep(2)
        return None

    def connector_state(self, worker, name):
        code, body = self.http("GET", f"http://{worker}:8083/connectors/{name}/status", record=False)
        if code != 200 or not isinstance(body, dict):
            return None, [], None
        tasks = body.get("tasks", [])
        trace = next((t.get("trace") for t in tasks if t.get("trace")), None) or body.get("connector", {}).get("trace")
        return body.get("connector", {}).get("state"), [t.get("state") for t in tasks], trace

    def wait_task(self, worker, name, want=("RUNNING",), seconds=90):
        t = time.monotonic()
        while time.monotonic() - t < seconds:
            c, tasks, _ = self.connector_state(worker, name)
            if tasks and all(s in want for s in tasks):
                return round(time.monotonic() - t, 1)
            time.sleep(1)
        return None

    def wait_offset(self, topic, want, seconds=180, stable=None):
        """Waits until the topic's end offset reaches `want` (or, with `stable`, also stops changing for that many seconds)."""
        t, last, since = time.monotonic(), -1, time.monotonic()
        while time.monotonic() - t < seconds:
            n = self.offsets(topic)
            if want is not None and n >= want and stable is None:
                return n, round(time.monotonic() - t, 1)
            if n != last:
                last, since = n, time.monotonic()
            elif stable and time.monotonic() - since >= stable and (want is None or n >= want):
                return n, round(time.monotonic() - t, 1)
            time.sleep(2)
        return last, None

    def logs(self, key, pattern, limit=5):
        out = docker(["logs", self.names[key]])
        text = out[1] + out[2]
        return [l[:300] for l in text.splitlines() if re.search(pattern, l)][:limit]

    def psql(self, sql, timeout=300):
        return self.sh("pg", f"psql -U postgres -d shop -tAc \"{sql}\"", timeout)[1].strip()


# ---------------- Connect ----------------
def k24(lab, r):
    # 1) defaults on a one-broker cluster: the internal topics want replication factor 3
    lab.worker("w0", "g24d", rf1=False)
    time.sleep(45)
    r["default_rf_rest_connectors"] = lab.http("GET", "http://w0:8083/connectors", timeout=5)[0]
    r["default_rf_running"] = docker(["inspect", "-f", "{{.State.Running}}", lab.names["w0"]])[1].strip()
    r["default_rf_errors"] = lab.logs("w0", r"(?i)replication factor|InvalidReplicationFactor", 4)
    r["default_rf_topics"] = [t for t in lab.topics() if t.startswith("g24d-")]
    code, body = lab.http("POST", "http://w0:8083/connectors", {"name": "probe", "config": {"connector.class": "FileStreamSource",
                                                                 "file": "/data/none.txt", "topic": "k24"}}, timeout=90)
    r["default_rf_create_connector"] = [code, (body.get("message") if isinstance(body, dict) else str(body))[:300] if body else None]
    lab.rm("w0")
    # 2) a working worker
    lab.worker("w1", "g24")
    r["rest_ready_s"] = lab.wait_rest("http://w1:8083/connectors")
    for t in ("configs", "offsets", "status"):
        r[f"topic_{t}"] = lab.describe(f"g24-{t}")
    lab.create("k24")
    lab.sh("w1", "seq 1 1000 > /data/k24.txt")
    body = {"name": "k24src", "config": {"connector.class": "FileStreamSource", "file": "/data/k24.txt", "topic": "k24", "tasks.max": "4"}}
    r["create"] = lab.http("POST", "http://w1:8083/connectors", body)[0]
    r["first_load"] = lab.wait_offset("k24", 1000, 90)
    t0 = time.monotonic()
    code, tasks = lab.http("GET", "http://w1:8083/connectors/k24src/tasks")
    r["tasks_created_with_tasks_max_4"] = len(tasks) if isinstance(tasks, list) else None
    # the source offset reaches the offsets topic only when the worker flushes (offset.flush.interval.ms, 60 s)
    r["offsets_immediately"] = lab.http("GET", "http://w1:8083/connectors/k24src/offsets")[1]
    flushed = None
    while time.monotonic() - t0 < 90:
        _, body2 = lab.http("GET", "http://w1:8083/connectors/k24src/offsets", record=False)
        if isinstance(body2, dict) and body2.get("offsets"):
            flushed = round(time.monotonic() - t0, 1)
            r["offsets_after_flush"] = body2
            break
        time.sleep(2)
    r["offset_visible_after_s"] = flushed
    # 3) delete and re-create under the same name, then under a new name
    r["delete"] = lab.http("DELETE", "http://w1:8083/connectors/k24src")[0]
    time.sleep(5)
    r["offsets_topic_after_delete"] = lab.sh("tools", f"/opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server {BOOT} --topic g24-offsets "
                                                     "--from-beginning --formatter-property print.key=true --timeout-ms 8000 2>/dev/null")[1].strip()[-600:]
    r["recreate_same_name"] = lab.http("POST", "http://w1:8083/connectors", body)[0]
    lab.wait_task("w1", "k24src")
    time.sleep(20)
    r["after_same_name"] = lab.offsets("k24")
    body["name"] = "k24src2"
    r["create_new_name"] = lab.http("POST", "http://w1:8083/connectors", body)[0]
    r["after_new_name"] = lab.wait_offset("k24", 2000, 60)
    lab.rm("w1")


def k25(lab, r):
    lines = 10_000_000          # r1 used 1,000,000: the file was read completely within 3 s, before the kill
    r["file_lines"] = lab.step(["run", "--rm", "-v", f"{lab.data}:/data", "--entrypoint", "sh", KAFKA_IMAGE, "-c",
                                f"seq 1 {lines} > /data/k25.txt && wc -l < /data/k25.txt"])[1].strip()
    scenarios = {
        "default": ({}, {}),
        "flush1s": ({"offset.flush.interval.ms": "1000"}, {}),
        "eos": ({"exactly.once.source.support": "enabled"}, {"exactly.once.support": "required", "transaction.boundary": "poll"}),
    }
    for name, (wextra, cextra) in scenarios.items():
        s = r.setdefault(name, {})
        group, topic, key = f"g25{name}", f"k25{name}", f"w25{name}"
        lab.create(topic)
        lab.worker(key, group, wextra)
        s["rest_ready_s"] = lab.wait_rest(f"http://{key}:8083/connectors")
        cfg = {"connector.class": "FileStreamSource", "file": "/data/k25.txt", "topic": topic, **cextra}
        s["create"] = lab.http("POST", f"http://{key}:8083/connectors", {"name": f"src{name}", "config": cfg})
        s["running_after_s"] = lab.wait_task(key, f"src{name}")
        time.sleep(2)
        lab.step(["kill", lab.names[key]])
        s["end_offset_at_kill"] = lab.offsets(topic)
        lab.worker(key, group, wextra)          # same group, same internal topics: a replacement worker
        s["restart_rest_ready_s"] = lab.wait_rest(f"http://{key}:8083/connectors")
        s["final"] = lab.wait_offset(topic, lines, 600, stable=12)
        s["committed"] = kv(lab.java(f"countints {topic} read_committed", 1200)[1])
        s["uncommitted"] = kv(lab.java(f"countints {topic} read_uncommitted", 1200)[1])
        s["duplicates_read_committed"] = s["committed"].get("total", 0) - s["committed"].get("distinct", 0)
        lab.rm(key)


def k26(lab, r):
    lab.create("k26")
    rows = [json.dumps({"n": i}) if i != 5 else "not-json{" for i in range(1, 11)]
    lab.step(["exec", "-i", lab.names["tools"], "/opt/kafka/bin/kafka-console-producer.sh", "--bootstrap-server", BOOT, "--topic", "k26"],
             stdin="\n".join(rows) + "\n")
    r["input"] = lab.offsets("k26")
    lab.worker("w26", "g26")
    lab.wait_rest("http://w26:8083/connectors")
    base = {"connector.class": "FileStreamSink", "topics": "k26", "value.converter": "org.apache.kafka.connect.json.JsonConverter",
            "value.converter.schemas.enable": "false"}
    cases = {
        "a_default": {},
        "b_tolerate_all": {"errors.tolerance": "all"},
        "c_dlq_default_rf": {"errors.tolerance": "all", "errors.deadletterqueue.topic.name": "k26-dlq3"},
        "d_dlq_rf1_headers": {"errors.tolerance": "all", "errors.deadletterqueue.topic.name": "k26-dlq",
                              "errors.deadletterqueue.topic.replication.factor": "1", "errors.deadletterqueue.context.headers.enable": "true"},
    }
    for case, extra in cases.items():
        s = r.setdefault(case, {})
        name = f"sink{case[0]}"
        cfg = {**base, "file": f"/data/{name}.txt", **extra}
        s["create"] = lab.http("POST", "http://w26:8083/connectors", {"name": name, "config": cfg})[0]
        time.sleep(25)
        conn, tasks, trace = lab.connector_state("w26", name)
        s["connector_state"], s["task_states"] = conn, tasks
        s["trace_first_line"] = trace.splitlines()[0][:300] if trace else None
        s["trace_causes"] = [l.strip()[:200] for l in (trace or "").splitlines() if l.strip().startswith("Caused by")][:3]
        s["file_lines"] = int(lab.sh("w26", f"test -f /data/{name}.txt && wc -l < /data/{name}.txt || echo -1")[1].strip() or -1)
        s["group"] = lab.tool("kafka-consumer-groups", f"--describe --group connect-{name}")[1][-600:]
        m = re.search(r"k26\s+0\s+(\d+|-)\s+(\d+)\s+(\d+|-)", s["group"])
        s["committed_offset"] = int(m.group(1)) if m and m.group(1) != "-" else None
    r["dlq3_exists"] = "k26-dlq3" in lab.topics()
    r["dlq_count"] = lab.offsets("k26-dlq") if "k26-dlq" in lab.topics() else None
    r["dlq_record"] = lab.sh("tools", f"/opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server {BOOT} --topic k26-dlq --from-beginning "
                                      "--max-messages 1 --property print.headers=true --timeout-ms 10000 2>/dev/null")[1].strip()[:1500]
    r["dlq_header_names"] = sorted(set(re.findall(r"(__connect\.errors\.[a-z.]+):", r["dlq_record"])))
    lab.rm("w26")


def ensure_debezium(lab, r):
    vol = f"sk-debezium-{DEBEZIUM_VERSION}"
    code, out, _ = lab.step(["run", "--rm", "-u", "0", "-v", f"{vol}:/plugins", "--entrypoint", "sh", KAFKA_IMAGE, "-c",
                             f"ls /plugins/debezium-connector-postgres >/dev/null 2>&1 && echo present || "
                             f"(cd /tmp && wget -q {DEBEZIUM_URL} -O p.tgz && echo \"{DEBEZIUM_SHA1}  p.tgz\" | sha1sum -c - "
                             f"&& tar xzf p.tgz -C /plugins && echo downloaded)"], 600)
    r["debezium_plugin"] = out.strip().splitlines()[-1:] if out.strip() else [f"exit {code}"]
    return code == 0


def k27(lab, r):
    if not ensure_debezium(lab, r):
        r["error"] = "debezium plugin download or checksum failed"
        return
    lab.run("pg", ["--cpus=2", "--memory=1g", "-e", f"POSTGRES_PASSWORD={lab.pg_password}", "-e", "POSTGRES_DB=shop", PG_IMAGE,
                   "-c", "wal_level=logical", "-c", "max_wal_size=4GB"])
    t = time.monotonic()
    while time.monotonic() - t < 90 and lab.sh("pg", "pg_isready -U postgres -d shop", record=False)[0] != 0:
        time.sleep(2)
    time.sleep(3)
    r["pg_version"] = lab.psql("SHOW server_version")
    lab.psql("CREATE TABLE orders(id serial PRIMARY KEY, status text NOT NULL, amount numeric(10,2) NOT NULL)")
    lab.psql("INSERT INTO orders(status, amount) SELECT 'new', (g % 100) + 0.5 FROM generate_series(1,100) g")
    lab.worker("w27", "g27", plugins=True)
    r["rest_ready_s"] = lab.wait_rest("http://w27:8083/connectors")
    plugins = lab.http("GET", "http://w27:8083/connector-plugins")[1]
    r["plugin_versions"] = [p.get("version") for p in plugins if "Postgres" in p.get("class", "")] if isinstance(plugins, list) else plugins
    cfg = {"connector.class": "io.debezium.connector.postgresql.PostgresConnector", "database.hostname": "pg", "database.port": "5432",
           "database.user": "postgres", "database.password": lab.pg_password, "database.dbname": "shop", "topic.prefix": "pg",
           "table.include.list": "public.orders", "plugin.name": "pgoutput", "slot.name": "k27_slot",
           "publication.autocreate.mode": "filtered",
           "key.converter": "org.apache.kafka.connect.json.JsonConverter", "key.converter.schemas.enable": "false",
           "value.converter": "org.apache.kafka.connect.json.JsonConverter", "value.converter.schemas.enable": "false",
           "topic.creation.default.replication.factor": "1", "topic.creation.default.partitions": "1"}
    r["create"] = lab.http("POST", "http://w27:8083/connectors", {"name": "pg27", "config": cfg})[0]
    r["running_after_s"] = lab.wait_task("w27", "pg27", seconds=120)
    r["snapshot"] = lab.wait_offset("pg.public.orders", 100, 120)
    first = parse_dump(lab.java("dump pg.public.orders 0 1")[1])
    r["snapshot_first"] = first[0][1:3] if first else None
    r["snapshot_first_op"] = first[0][3].get("op") if first and first[0][3] else None
    r["snapshot_amount_repr"] = first[0][3].get("after", {}).get("amount") if first and first[0][3] else None
    lab.psql("INSERT INTO orders(status, amount) VALUES ('new', 12.34)")
    lab.psql("UPDATE orders SET status='paid' WHERE id=1")
    lab.psql("DELETE FROM orders WHERE id=2")
    lab.psql("ALTER TABLE orders REPLICA IDENTITY FULL")
    lab.psql("UPDATE orders SET status='paid' WHERE id=3")
    lab.wait_offset("pg.public.orders", 105, 60)
    rows = parse_dump(lab.java("dump pg.public.orders 100 6")[1])
    r["changes"] = [{"offset": o, "key": k, "op": (j or {}).get("op"), "before": (j or {}).get("before"),
                     "after": (j or {}).get("after"), "tombstone": v is None} for o, k, v, j in rows]
    # a stopped connector keeps its replication slot: Postgres must keep the WAL behind it
    slot_sql = ("SELECT active, pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn), pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn) "
                "FROM pg_replication_slots WHERE slot_name='k27_slot'")
    wal_sql = "SELECT sum(size) FROM pg_ls_waldir()"
    time.sleep(65)                              # one offset flush: the slot catches up first
    r["slot_before_stop"], r["waldir_before_stop"] = lab.psql(slot_sql), lab.psql(wal_sql)
    r["stop"] = lab.http("PUT", "http://w27:8083/connectors/pg27/stop")[0]
    time.sleep(10)
    r["state_after_stop"] = lab.connector_state("w27", "pg27")[0]
    lab.psql("INSERT INTO orders(status, amount) SELECT repeat('x', 200), 1.0 FROM generate_series(1,300000)")
    lab.psql("CHECKPOINT")
    r["slot_while_stopped"], r["waldir_while_stopped"] = lab.psql(slot_sql), lab.psql(wal_sql)
    r["resume"] = lab.http("PUT", "http://w27:8083/connectors/pg27/resume")[0]
    t = time.monotonic()
    r["caught_up"] = lab.wait_offset("pg.public.orders", 300105, 240)
    r["slot_after_catch_up"] = lab.psql(slot_sql)
    r["slot_after_catch_up_s"] = round(time.monotonic() - t, 1)
    # r1 saw no movement 81 s after resume: follow the slot every 10 s, then write one row into the captured table
    series = []
    while time.monotonic() - t < 160:
        time.sleep(10)
        series.append([round(time.monotonic() - t, 1), lab.psql(slot_sql)])
    lab.psql("INSERT INTO orders(status, amount) VALUES ('nudge', 1.0)")
    r["one_row_inserted_at_s"] = round(time.monotonic() - t, 1)
    while time.monotonic() - t < 240:
        time.sleep(10)
        series.append([round(time.monotonic() - t, 1), lab.psql(slot_sql)])
    r["slot_series"] = series
    lab.psql("CHECKPOINT")
    r["slot_after_flush"], r["waldir_after_flush"] = lab.psql(slot_sql), lab.psql(wal_sql)
    r["slot_after_flush_s"] = round(time.monotonic() - t, 1)
    lab.rm("w27")
    lab.psql("SELECT pg_drop_replication_slot('k27_slot')")
    lab.rm("pg")


# ---------------- Kafka Streams ----------------
def k28(lab, r):
    for kind in ("u", "n", "s"):
        lab.create(f"k28{kind}-in", 3)
        lab.create(f"k28{kind}-out", 3)
    for kind, named in (("u", "false"), ("n", "true")):
        s = r.setdefault("named" if named == "true" else "generated", {})
        lab.java(f"produce k28{kind}-in 1000 1000 x region")
        s["run1"] = kv(lab.java(f"topo app28{kind} {named} a k28{kind}-in k28{kind}-out 1000 false")[1])
        lab.java(f"produce k28{kind}-in 1000 1000 y region")
        s["run2_with_filter"] = kv(lab.java(f"topo app28{kind} {named} b k28{kind}-in k28{kind}-out 1000 false")[1])
    lab.java("produce k28s-in 10 10 z region")
    # the flag set only in the KafkaStreams properties, then also handed to the StreamsBuilder (TopologyConfig)
    r["strict_props_only_generated"] = kv(lab.java("topo app28p false a k28s-in k28s-out 10 props")[1])
    r["strict_generated"] = kv(lab.java("topo app28s false a k28s-in k28s-out 10 builder")[1])
    r["strict_named"] = kv(lab.java("topo app28t true a k28s-in k28s-out 10 builder")[1])
    for t in ("app28n-by-region-repartition", "app28n-counts-by-region-changelog"):
        r[f"describe_{t}"] = lab.describe(t)


def k29(lab, r):
    for name, guarantee, commit in (("alos30", "at_least_once", 0), ("alos2", "at_least_once", 2000), ("eos", "exactly_once_v2", 0)):
        s = r.setdefault(name, {})
        lab.create(f"k29{name}-in", 3)
        lab.create(f"k29{name}-out", 3)
        lab.java(f"produce k29{name}-in 20000 100 v")
        s["crash_run"] = kv(lab.java(f"eos app29{name} {guarantee} {commit} 12000 2000 k29{name}-in k29{name}-out", 300)[1])
        s["out_after_crash"] = lab.offsets(f"k29{name}-out")
        s["rerun"] = kv(lab.java(f"eos app29{name} {guarantee} {commit} 0 0 k29{name}-in k29{name}-out", 400)[1])
        s["committed"] = kv(lab.java(f"count k29{name}-out read_committed")[1])
        s["uncommitted"] = kv(lab.java(f"count k29{name}-out read_uncommitted")[1])
        s["duplicates_read_committed"] = s["committed"].get("total", 0) - s["committed"].get("distinct", 0)


def k30(lab, r):
    for name, grace, sup, cache, commit in (("g0", 0, "false", 0, 1000), ("g5", 5000, "false", 0, 1000),
                                            ("g5s", 5000, "true", 0, 1000), ("g5cache", 5000, "false", 10485760, 0)):
        lab.create(f"k30{name}-in")
        lab.create(f"k30{name}-out")
        s = kv(lab.java(f"window app30{name} {grace} {sup} {cache} {commit} k30{name}-in k30{name}-out", 300)[1])
        s["output_lines"] = [s[k] for k in sorted((k for k in s if re.fullmatch(r"o\d+", k)), key=lambda x: int(x[1:]))]
        r[name] = s


def k31(lab, r):
    lab.create("k31-in", 3)
    lab.java("produce k31-in 200000 200000 v")
    for mode in ("build", "keep", "wipe"):
        r[mode] = kv(lab.java(f"restore app31 {mode} k31-in 200000", 600)[1])
    r["changelog"] = lab.describe("app31-restore-counts-changelog")
    r["changelog_end_offsets"] = lab.offsets("app31-restore-counts-changelog")


def k32(lab, r):
    lab.create("k32-orders", 2)
    lab.create("k32-customers", 2)
    lab.create("k32-out", 1)
    lab.create("k32-cust3", 3)
    r["join"] = kv(lab.java("join app32 k32-orders k32-customers k32-out yes", 300)[1])
    # r2: a 2-partition stream joined with a 3-partition table started and ran: Streams 4.4 validates co-partitioning
    # only for topologies with repartition topics. Measure what such a join produces.
    for t, n in (("k32k-orders", 2), ("k32k-cust2", 2), ("k32k-cust3", 3), ("k32k-out2", 1), ("k32k-out3", 1)):
        lab.create(t, n)
    r["keys_copartitioned"] = kv(lab.java("join app32c k32k-orders k32k-cust2 k32k-out2 keys", 300)[1])
    r["keys_2_vs_3"] = kv(lab.java("join app32d k32k-orders k32k-cust3 k32k-out3 keys", 300)[1])


# ---------------- Schema Registry ----------------
def sr_start(lab, rf1=False):
    env = {"SCHEMA_REGISTRY_HOST_NAME": "sr", "SCHEMA_REGISTRY_LISTENERS": "http://0.0.0.0:8081",
           "SCHEMA_REGISTRY_KAFKASTORE_BOOTSTRAP_SERVERS": f"PLAINTEXT://{BOOT}", "SCHEMA_REGISTRY_HEAP_OPTS": "-Xmx512m"}
    if rf1:
        env["SCHEMA_REGISTRY_KAFKASTORE_TOPIC_REPLICATION_FACTOR"] = "1"
    lab.rm("sr")
    lab.run("sr", ["--cpus=2", "--memory=1g", *[x for k, v in env.items() for x in ("-e", f"{k}={v}")], SR_IMAGE])
    return lab.wait_rest("http://sr:8081/subjects", 90)


def sr_ready(lab, r):
    if "sr" in lab.names and lab.http("GET", "http://sr:8081/subjects", timeout=5, record=False)[0] == 200:
        return True
    r["sr_default_ready_s"] = sr_start(lab)
    if r["sr_default_ready_s"] is None:
        r["sr_default_errors"] = lab.logs("sr", r"(?i)replication factor|ERROR", 4)
        r["sr_rf1_ready_s"] = sr_start(lab, rf1=True)
    return lab.http("GET", "http://sr:8081/subjects", timeout=5, record=False)[0] == 200


def register(lab, subject, schema):
    return lab.http("POST", f"http://sr:8081/subjects/{subject}/versions", {"schema": json.dumps(schema)})


def avro_produce(lab, topic, schema, records, extra=""):
    cmd = (f"kafka-avro-console-producer --bootstrap-server {BOOT} --topic {topic} --property schema.registry.url=http://localhost:8081 "
           f"--property value.schema='{json.dumps(schema)}' {extra}")
    return lab.step(["exec", "-i", lab.names["sr"], "sh", "-c", cmd], 120, stdin="\n".join(json.dumps(x) for x in records) + "\n")


def avro_consume(lab, topic, n):
    return lab.sh("sr", f"kafka-avro-console-consumer --bootstrap-server {BOOT} --topic {topic} --from-beginning --max-messages {n} "
                        "--property schema.registry.url=http://localhost:8081 --timeout-ms 15000 2>&1 | grep -v '^\\s*at ' | tail -8", 120)


def k33(lab, r):
    if not sr_ready(lab, r):
        r["error"] = "schema registry not ready"
        return
    r["schemas_topic"] = lab.describe("_schemas")
    r["register_v1"] = register(lab, "k33-value", avro_v1())
    r["register_same_other_subject"] = register(lab, "k33b-value", avro_v1())
    r["register_other_schema"] = register(lab, "k33c-value", with_fields([{"name": "id", "type": "long"}]))
    lab.create("k33")
    code, out, err = avro_produce(lab, "k33", avro_v1(), [{"id": 1, "amount": 9.5}])
    r["produce_exit"] = code
    r["raw"] = kv(lab.java("rawhex k33 1")[1])
    r["decoded"] = avro_consume(lab, "k33", 1)[1].strip()[-300:]
    r["subject_versions"] = lab.http("GET", "http://sr:8081/subjects/k33-value/versions")[1]


def k34(lab, r):
    if not sr_ready(lab, r):
        r["error"] = "schema registry not ready"
        return
    r["global_config"] = lab.http("GET", "http://sr:8081/config")[1]
    id_f, amount_f = {"name": "id", "type": "long"}, {"name": "amount", "type": "double"}
    candidates = {
        "add_field_with_default": [id_f, amount_f, {"name": "currency", "type": "string", "default": "VND"}],
        "add_field_without_default": [id_f, amount_f, {"name": "currency", "type": "string"}],
        "remove_field_without_default": [id_f],
        "rename_field": [id_f, {"name": "total", "type": "double"}],
        "long_to_double_field_type": [{"name": "id", "type": "double"}, amount_f],
        "double_to_long_field_type": [id_f, {"name": "amount", "type": "long"}],
    }
    register(lab, "k34-value", avro_v1())
    matrix = {}
    for mode in ("BACKWARD", "FORWARD", "FULL"):
        lab.http("PUT", "http://sr:8081/config/k34-value", {"compatibility": mode})
        for name, fields in candidates.items():
            code, body = lab.http("POST", "http://sr:8081/compatibility/subjects/k34-value/versions/latest?verbose=true",
                                  {"schema": json.dumps(with_fields(fields))})
            matrix.setdefault(name, {})[mode] = body.get("is_compatible") if isinstance(body, dict) else body
            if mode == "BACKWARD" and isinstance(body, dict) and body.get("messages"):
                matrix[name]["backward_message"] = str(body["messages"][0])[:240]
    r["matrix"] = matrix
    v1 = [id_f]
    v2 = [id_f, {"name": "b", "type": "string", "default": "x"}]
    v3 = [id_f, {"name": "b", "type": "string"}]
    for subject, mode in (("k34t-value", "BACKWARD"), ("k34tt-value", "BACKWARD_TRANSITIVE")):
        lab.http("PUT", f"http://sr:8081/config/{subject}", {"compatibility": mode})
        s = r.setdefault(mode, {})
        for i, f in enumerate((v1, v2, v3), 1):
            code, body = register(lab, subject, with_fields(f))
            s[f"v{i}"] = [code, body.get("id") if isinstance(body, dict) and "id" in body else body]


def k35(lab, r):
    if not sr_ready(lab, r):
        r["error"] = "schema registry not ready"
        return
    lab.create("k35")
    # a record name of its own: schema IDs are global by content, and K33/K34 already registered "Order"
    p1 = with_fields([{"name": "id", "type": "long"}, {"name": "amount", "type": "double"}], "Payment")
    v2 = with_fields([{"name": "id", "type": "long"}, {"name": "amount", "type": "double"}, {"name": "note", "type": "string", "default": ""}], "Payment")
    bad = with_fields([{"name": "id", "type": "long"}, {"name": "amount", "type": "double"}, {"name": "currency", "type": "string"}], "Payment")
    code, out, err = avro_produce(lab, "k35", p1, [{"id": 1, "amount": 1.5}])
    r["produce_v1_exit"] = code
    code, out, err = avro_produce(lab, "k35", bad, [{"id": 2, "amount": 2.5, "currency": "VND"}])
    r["produce_incompatible_exit"] = code
    r["produce_incompatible_error"] = [l[:240] for l in (out + err).splitlines() if re.search(r"(?i)incompatib|409|error", l)][:3]
    code, out, err = avro_produce(lab, "k35", v2, [{"id": 3, "amount": 3.5, "note": "n"}])
    r["produce_compatible_exit"] = code
    r["versions_after_producers"] = lab.http("GET", "http://sr:8081/subjects/k35-value/versions")[1]
    v1 = lab.http("GET", "http://sr:8081/subjects/k35-value/versions/1")[1]
    v1_id = v1.get("id") if isinstance(v1, dict) else None
    r["v1_id"] = v1_id
    r["records_in_topic"] = lab.offsets("k35")
    r["hard_delete_without_soft"] = lab.http("DELETE", "http://sr:8081/subjects/k35-value?permanent=true")
    r["soft_delete"] = lab.http("DELETE", "http://sr:8081/subjects/k35-value")
    r["after_soft_versions"] = lab.http("GET", "http://sr:8081/subjects/k35-value/versions")
    r["after_soft_schema_by_id"] = lab.http("GET", f"http://sr:8081/schemas/ids/{v1_id}")[0]
    r["after_soft_consume"] = avro_consume(lab, "k35", 2)[1].strip()[-400:]
    r["reregister_after_soft"] = register(lab, "k35-value", p1)
    lab.http("DELETE", "http://sr:8081/subjects/k35-value")
    r["hard_delete"] = lab.http("DELETE", "http://sr:8081/subjects/k35-value?permanent=true")
    r["after_hard_schema_by_id"] = lab.http("GET", f"http://sr:8081/schemas/ids/{v1_id}")
    r["after_hard_consume"] = avro_consume(lab, "k35", 2)[1].strip()[-600:]


# ---------------- ksqlDB ----------------
def ksql_ready(lab, r):
    if "ksql" in lab.names and lab.http("GET", "http://ksql:8088/info", timeout=5, record=False)[0] == 200:
        return True
    env = {"KSQL_BOOTSTRAP_SERVERS": BOOT, "KSQL_LISTENERS": "http://0.0.0.0:8088", "KSQL_KSQL_SERVICE_ID": "lab_",
           "KSQL_KSQL_INTERNAL_TOPIC_REPLICAS": "1", "KSQL_KSQL_STREAMS_REPLICATION_FACTOR": "1",
           "KSQL_KSQL_LOGGING_PROCESSING_TOPIC_REPLICATION_FACTOR": "1", "KSQL_HEAP_OPTS": "-Xmx1g"}
    lab.run("ksql", ["--cpus=2", "--memory=2g", *[x for k, v in env.items() for x in ("-e", f"{k}={v}")], KSQL_IMAGE])
    r["ksql_ready_s"] = lab.wait_rest("http://ksql:8088/info", 150)
    info = lab.http("GET", "http://ksql:8088/info")[1]
    r["ksql_version"] = info.get("KsqlServerInfo", {}).get("version") if isinstance(info, dict) else info
    return r["ksql_ready_s"] is not None


def ksql(lab, stmt, props=None):
    return lab.http("POST", "http://ksql:8088/ksql", {"ksql": stmt, "streamsProperties": props or {}}, timeout=60)


def query(lab, stmt, props=None, max_time=20):
    code, out, err = lab.step(["exec", "-i", lab.names["client"], "curl", "-s", "--max-time", str(max_time), "-X", "POST",
                               "-H", "Content-Type: application/vnd.ksql.v1+json", "http://ksql:8088/query", "--data-binary", "@-"],
                              max_time + 30, stdin=json.dumps({"ksql": stmt, "streamsProperties": props or {}}))
    return {"curl_exit": code, "rows": parse_rows(out), "tail": out[-300:]}


def ksql_topics(lab):
    return [t for t in lab.topics() if t.startswith("_confluent-ksql-lab_")]


EARLIEST = {"ksql.streams.auto.offset.reset": "earliest"}


def k36(lab, r):
    if not ksql_ready(lab, r):
        r["error"] = "ksqlDB not ready"
        return
    lab.create("k36-clicks", 3)
    lab.java("produce k36-clicks 1000 50 x json")
    r["create_stream"] = ksql(lab, "CREATE STREAM clicks (user_id VARCHAR KEY, region VARCHAR, amount INT) "
                                   "WITH (KAFKA_TOPIC='k36-clicks', VALUE_FORMAT='JSON');")[0]
    r["push_default"] = query(lab, "SELECT * FROM clicks EMIT CHANGES LIMIT 5;", max_time=15)
    r["push_earliest"] = query(lab, "SELECT * FROM clicks EMIT CHANGES LIMIT 5;", EARLIEST, max_time=30)
    before = set(ksql_topics(lab))
    r["ctas_latest"] = ksql(lab, "CREATE TABLE by_region_latest AS SELECT region, COUNT(*) AS cnt FROM clicks GROUP BY region EMIT CHANGES;")[0]
    r["ctas_earliest"] = ksql(lab, "CREATE TABLE by_region AS SELECT region, COUNT(*) AS cnt FROM clicks GROUP BY region EMIT CHANGES;", EARLIEST)[0]
    r["ctas_by_key"] = ksql(lab, "CREATE TABLE by_user AS SELECT user_id, COUNT(*) AS cnt FROM clicks GROUP BY user_id EMIT CHANGES;", EARLIEST)[0]
    time.sleep(25)
    new = sorted(set(ksql_topics(lab)) - before)
    r["internal_topics_new"] = new
    r["repartition_topics"] = [t for t in new if t.endswith("repartition")]
    r["changelog_topics"] = [t for t in new if t.endswith("changelog")]
    r["pull_by_region"] = query(lab, "SELECT * FROM by_region WHERE region='r1';")
    r["pull_by_region_latest"] = query(lab, "SELECT * FROM by_region_latest WHERE region='r1';")
    r["pull_by_user"] = query(lab, "SELECT * FROM by_user WHERE user_id='k1';")
    r["pull_on_stream"] = query(lab, "SELECT * FROM clicks WHERE user_id='k1';", max_time=40)
    code, body = ksql(lab, "SHOW QUERIES;")
    r["queries"] = [{"id": q.get("id"), "state": q.get("state")} for q in body[0].get("queries", [])] if isinstance(body, list) and body else body


def k37(lab, r):
    if not ksql_ready(lab, r):
        r["error"] = "ksqlDB not ready"
        return
    lab.create("k37-users", 2)
    r["create_table"] = ksql(lab, "CREATE TABLE users (user_id VARCHAR PRIMARY KEY, name VARCHAR) WITH (KAFKA_TOPIC='k37-users', VALUE_FORMAT='JSON');")[0]
    code, body = ksql(lab, "CREATE STREAM enriched AS SELECT c.user_id, c.region, u.name FROM clicks c JOIN users u ON c.user_id = u.user_id EMIT CHANGES;", EARLIEST)
    r["join_code"] = code
    r["join_message"] = (body.get("message") if isinstance(body, dict) else str(body))[:400] if body else None
    code, body = ksql(lab, "SHOW QUERIES;")
    r["queries_before_restart"] = sorted((q.get("id"), q.get("state")) for q in body[0].get("queries", [])) if isinstance(body, list) and body else []
    r["pull_before_restart"] = query(lab, "SELECT * FROM by_region WHERE region='r1';")
    lab.step(["restart", lab.names["ksql"]], 180)
    r["ready_after_restart_s"] = lab.wait_rest("http://ksql:8088/info", 150)
    time.sleep(20)
    code, body = ksql(lab, "SHOW QUERIES;")
    r["queries_after_restart"] = sorted((q.get("id"), q.get("state")) for q in body[0].get("queries", [])) if isinstance(body, list) and body else body
    # right after a restart the state may still be restoring (r1: "Materialized data ... is not available yet")
    t, attempts = time.monotonic(), []
    while time.monotonic() - t < 90:
        q = query(lab, "SELECT * FROM by_region WHERE region='r1';")
        attempts.append([round(time.monotonic() - t, 1), q["rows"][:1] or q["tail"][-160:]])
        if q["rows"]:
            break
        time.sleep(3)
    r["pull_after_restart_attempts"] = attempts
    r["pull_after_restart"] = q
    names = [t for t in lab.topics() if t.endswith("command_topic")]
    r["command_topic_name"] = names
    r["command_topic"] = lab.describe(names[0]) if names else None


RUNNERS = {"K24": k24, "K25": k25, "K26": k26, "K27": k27, "K28": k28, "K29": k29, "K30": k30, "K31": k31, "K32": k32,
           "K33": k33, "K34": k34, "K35": k35, "K36": k36, "K37": k37}


def slot_bytes(text):
    """psql row 'active|restart_lag|confirmed_lag' -> (active, restart_lag, confirmed_lag)."""
    p = (text or "").split("|")
    return (p[0], int(p[1]), int(p[2])) if len(p) == 3 else (None, None, None)


def row_value(q, idx=-1):
    rows = q.get("rows") or []
    return rows[0][idx] if rows else None


# ---------------- checks ----------------
def checks(e):
    c = {}

    def put(name, fn):
        try:
            c[name] = bool(fn())
        except Exception:
            c[name] = False

    k = e.get("K24", {})
    put("K24 with default settings a worker on one broker cannot create its internal topics (RF 3), yet its REST port answers",
        lambda: not k["default_rf_topics"] and any("replication factor of 3" in x for x in k["default_rf_errors"]) and k["default_rf_rest_connectors"] == 200)
    put("K24 internal topics: configs 1 partition, offsets 25, status 5, all compacted",
        lambda: (k["topic_configs"]["partitions"], k["topic_offsets"]["partitions"], k["topic_status"]["partitions"]) == (1, 25, 5)
        and all(k[f"topic_{t}"]["configs"].get("cleanup.policy") == "compact" for t in ("configs", "offsets", "status")))
    put("K24 FileStreamSource creates one task whatever tasks.max says", lambda: k["tasks_created_with_tasks_max_4"] == 1)
    put("K24 the source offset appears only after an offset flush (default 60 s)", lambda: k["offset_visible_after_s"] is not None and k["offset_visible_after_s"] > 20)
    put("K24 offsets survive DELETE: the same name resumes, a new name starts over",
        lambda: k["after_same_name"] == 1000 and k["after_new_name"][0] == 2000)
    k = e.get("K25", {})
    put("K25 default offset flush: a killed worker re-sends what it wrote before the kill", lambda: k["default"]["duplicates_read_committed"] > 0)
    put("K25 flush every 1 s: fewer duplicates than the default, not zero",
        lambda: 0 < k["flush1s"]["duplicates_read_committed"] < k["default"]["duplicates_read_committed"])
    put("K25 exactly-once source: no duplicate for read_committed and every line once",
        lambda: k["eos"]["duplicates_read_committed"] == 0 and k["eos"]["committed"]["distinct"] == 10_000_000)
    k = e.get("K26", {})
    put("K26 errors.tolerance=none: the task fails on the bad record", lambda: k["a_default"]["task_states"] == ["FAILED"])
    put("K26 errors.tolerance=all: the task keeps running and the bad record is skipped",
        lambda: k["b_tolerate_all"]["task_states"] == ["RUNNING"] and k["b_tolerate_all"]["file_lines"] == 9)
    put("K26 a DLQ with the default RF 3 cannot be created on one broker", lambda: not k["dlq3_exists"] and k["c_dlq_default_rf"]["task_states"] != ["RUNNING"])
    put("K26 the DLQ gets the bad record with error-context headers",
        lambda: k["dlq_count"] == 1 and "__connect.errors.exception.class.name" in k["dlq_header_names"])
    k = e.get("K27", {})
    put("K27 the snapshot emits one op=r event per row", lambda: k["snapshot"][0] >= 100 and k["snapshot_first_op"] == "r")
    put("K27 numeric(10,2) with the default decimal.handling.mode is not a JSON number", lambda: isinstance(k["snapshot_amount_repr"], str))
    put("K27 insert, update, delete give c, u, d and a tombstone",
        lambda: [x["op"] for x in k["changes"][:3]] == ["c", "u", "d"] and k["changes"][3]["tombstone"])
    put("K27 with REPLICA IDENTITY DEFAULT an update has no before image; with FULL it has one",
        lambda: k["changes"][1]["before"] is None and k["changes"][4]["before"] is not None)
    put("K27 a stopped connector's slot makes Postgres keep the WAL written meanwhile",
        lambda: slot_bytes(k["slot_while_stopped"])[1] > 50 * 1024 * 1024 and slot_bytes(k["slot_while_stopped"])[0] == "f")
    # r2: neither catching up nor the offset flush moved the slot; a new change in the captured table did
    put("K27 after catching up and an offset flush the slot still does not move while the captured table is idle",
        lambda: abs(slot_bytes([v for s, v in k["slot_series"] if s < k["one_row_inserted_at_s"]][-1])[2]
                    - slot_bytes(k["slot_while_stopped"])[2]) < 2 * 1024 * 1024)
    put("K27 one new change in the captured table lets the connector confirm (confirmed_flush_lsn catches up)",
        lambda: slot_bytes(k["slot_after_flush"])[2] < 5 * 1024 * 1024)
    k = e.get("K28", {})
    put("K28 a grouping on a new key creates a repartition and a changelog topic",
        lambda: k["generated"]["run1"]["internal_topic_count"] == 2)
    put("K28 adding a step shifts generated names: new internal topics, state starts over",
        lambda: k["generated"]["run2_with_filter"]["internal_topic_count"] == 4 and k["generated"]["run2_with_filter"]["output_latest_sum"] < 2000)
    put("K28 explicit names keep the store across the same change", lambda: k["named"]["run2_with_filter"]["output_latest_sum"] == 2000
        and k["named"]["run2_with_filter"]["internal_topic_count"] == 2)
    put("K28 the naming flag in the KafkaStreams properties alone does not stop generated names",
        lambda: k["strict_props_only_generated"].get("running_after_ms", -1) >= 0)
    put("K28 ensure.explicit.internal.resource.naming (through the StreamsBuilder) rejects generated names and accepts explicit ones",
        lambda: ("start_error" in k["strict_generated"] or "build_error" in k["strict_generated"] or k["strict_generated"].get("running_after_ms") == -1)
        and k["strict_named"].get("running_after_ms", -1) >= 0)
    k = e.get("K29", {})
    put("K29 at-least-once: a crash before a commit re-processes and duplicates the output", lambda: k["alos30"]["duplicates_read_committed"] > 0)
    put("K29 a 2 s commit interval leaves fewer duplicates than 30 s",
        lambda: k["alos2"]["duplicates_read_committed"] < k["alos30"]["duplicates_read_committed"])
    put("K29 exactly_once_v2: no duplicate for read_committed, counts exact",
        lambda: k["eos"]["duplicates_read_committed"] == 0 and k["eos"]["committed"]["distinct"] == 20000 and k["eos"]["rerun"]["store_sum"] == 20000)
    put("K29 exactly_once_v2 defaults commit.interval.ms to 100", lambda: k["eos"]["rerun"]["commit_interval_ms"] == 100 and k["alos30"]["rerun"]["commit_interval_ms"] == 30000)
    k = e.get("K30", {})
    put("K30 grace 0: the late record for a closed window is dropped", lambda: float(k["g0"]["dropped_records_total"]) == 2)
    put("K30 grace 5 s: the record 8 s late is accepted, the one after the window closed is dropped",
        lambda: float(k["g5"]["dropped_records_total"]) == 1 and any(x.endswith(" a@0=4") for x in k["g5"]["output_lines"]))
    put("K30 suppress emits nothing while stream time does not move, then the final count",
        lambda: k["g5s"]["before_advance_outputs"] == 1 and any(x.endswith(" a@10=2") for x in k["g5s"]["output_lines"]))
    put("K30 the record cache collapses updates: fewer outputs than without cache", lambda: k["g5cache"]["outputs"] < k["g5"]["outputs"])
    k = e.get("K31", {})
    put("K31 with the local checkpoint kept, almost nothing is restored", lambda: k["keep"]["restored_records"] < 1000)
    put("K31 with the state wiped, the whole changelog is replayed", lambda: k["wipe"]["restored_records"] >= 200000)
    k = e.get("K32", {})
    put("K32 an order before its customer: no inner result, a left result with null",
        lambda: "inner:o1" not in k["join"]["join_output"] and "left:o1+null" in k["join"]["join_output"])
    put("K32 a customer update does not re-emit earlier orders; later orders see it",
        lambda: k["join"]["join_output"].count("o1") == 1 and "inner:o3+Alice-2" in k["join"]["join_output"])
    put("K32 after the customer's tombstone the inner join drops the order", lambda: "inner:o4" not in k["join"]["join_output"] and "left:o4+null" in k["join"]["join_output"])
    put("K32 co-partitioned topics: every one of the 20 orders finds its customer", lambda: k["keys_copartitioned"]["inner_matched"] == 20)
    put("K32 a 2-partition stream with a 3-partition table starts without error and silently misses joins",
        lambda: k["keys_2_vs_3"]["running_after_ms"] >= 0 and k["keys_2_vs_3"]["state_after_script"] == "RUNNING" and k["keys_2_vs_3"]["inner_matched"] < 20)
    k = e.get("K33", {})
    put("K33 the same schema in another subject keeps the same ID", lambda: k["register_v1"][1]["id"] == k["register_same_other_subject"][1]["id"])
    put("K33 the wire format: magic byte 0, then the 4-byte schema ID, then the Avro body",
        lambda: k["raw"]["v0"].startswith("00" + format(k["register_v1"][1]["id"], "08x")) and k["raw"]["v0"].endswith("len=14"))
    k = e.get("K34", {})
    put("K34 the default compatibility is BACKWARD", lambda: k["global_config"]["compatibilityLevel"] == "BACKWARD")
    m = k.get("matrix", {})
    put("K34 adding a field with a default is FULL compatible",
        lambda: (m["add_field_with_default"]["BACKWARD"], m["add_field_with_default"]["FORWARD"], m["add_field_with_default"]["FULL"]) == (True, True, True))
    put("K34 adding a field without a default breaks BACKWARD only", lambda: (m["add_field_without_default"]["BACKWARD"], m["add_field_without_default"]["FORWARD"]) == (False, True))
    put("K34 removing a field without a default breaks FORWARD only", lambda: (m["remove_field_without_default"]["BACKWARD"], m["remove_field_without_default"]["FORWARD"]) == (True, False))
    put("K34 renaming a field breaks both", lambda: (m["rename_field"]["BACKWARD"], m["rename_field"]["FORWARD"]) == (False, False))
    put("K34 BACKWARD accepts v3, BACKWARD_TRANSITIVE rejects it",
        lambda: k["BACKWARD"]["v3"][0] == 200 and k["BACKWARD_TRANSITIVE"]["v3"][0] == 409)
    k = e.get("K35", {})
    put("K35 a producer with auto.register.schemas (default) cannot register an incompatible schema", lambda: k["produce_incompatible_exit"] != 0)
    put("K35 a compatible schema is registered silently by the producer", lambda: k["produce_compatible_exit"] == 0 and k["versions_after_producers"] == [1, 2])
    put("K35 hard delete needs a soft delete first", lambda: k["hard_delete_without_soft"][0] == 404)
    put("K35 after a soft delete the schema is still served by ID and old records decode",
        lambda: k["after_soft_schema_by_id"] == 200 and "Processed a total of 2 messages" in k["after_soft_consume"])
    put("K35 re-registering after a soft delete returns the same ID", lambda: k["reregister_after_soft"][1]["id"] == k["v1_id"])
    put("K35 after a hard delete the ID is gone and old records no longer decode",
        lambda: k["after_hard_schema_by_id"][0] == 404 and "Processed a total of 2 messages" not in k["after_hard_consume"])
    k = e.get("K36", {})
    put("K36 a push query starts at latest: no historic rows by default", lambda: len(k["push_default"]["rows"]) == 0 and len(k["push_earliest"]["rows"]) == 5)
    put("K36 a persistent query also starts at latest unless told otherwise",
        lambda: row_value(k["pull_by_region"]) == 250 and not k["pull_by_region_latest"]["rows"])
    put("K36 GROUP BY a non-key column adds a repartition topic; GROUP BY the key does not",
        lambda: len(k["repartition_topics"]) == 2 and len(k["changelog_topics"]) == 3)
    put("K36 a pull query by key on a table answers", lambda: row_value(k["pull_by_user"]) == 20)
    k = e.get("K37", {})
    put("K37 a stream-table join on different partition counts is refused", lambda: k["join_code"] == 400 and "partition" in (k["join_message"] or "").lower())
    put("K37 persistent queries come back after a restart (command topic replay)",
        lambda: k["queries_after_restart"] == k["queries_before_restart"] and row_value(k["pull_after_restart"]) == row_value(k["pull_before_restart"]))
    return c


def run(only, result):
    tag = uuid.uuid4().hex[:8]
    log = []
    lab = Lab(tag, log)
    result["steps"] = log
    e = result.setdefault("experiments", {})
    try:
        lab.start()
        result["broker_ready_s"] = lab.wait_broker()
        result["broker_version"] = lab.sh("tools", "/opt/kafka/bin/kafka-topics.sh --version")[1].strip()
        code, out, _ = lab.build()
        result["build_exit"], result["java_version"] = code, out.strip()[-300:]
        if code != 0:
            raise RuntimeError("build failed")
        for k in only:
            r = e.setdefault(k, {})
            t = time.monotonic()
            try:
                RUNNERS[k](lab, r)
            except Exception as ex:          # keep what the experiment measured before it broke
                r["error"] = repr(ex)
            r["_seconds"] = round(time.monotonic() - t, 1)
    finally:
        lab.cleanup()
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
        print("Images:", KAFKA_IMAGE, BUILD_IMAGE, SR_IMAGE, KSQL_IMAGE, PG_IMAGE, "| Debezium", DEBEZIUM_VERSION)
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
                              "images": image_digests((KAFKA_IMAGE, BUILD_IMAGE, SR_IMAGE, KSQL_IMAGE, PG_IMAGE)),
                              "debezium": {"version": DEBEZIUM_VERSION, "sha1": DEBEZIUM_SHA1}, "host_cpus": os.cpu_count(),
                              "broker_env": BROKER_ENV, "experiments": only}}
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
