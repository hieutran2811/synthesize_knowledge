#!/usr/bin/env python3
"""Operations lab for the Kafka topic (security, dynamic config, size limits, key skew) on apache/kafka:4.4.0.

One run starts a single KRaft node with two client listeners: PLAINTEXT on 9092 (admin tools; its principal
User:ANONYMOUS is a super user, like an internal ops listener) and SASL_PLAINTEXT with SCRAM-SHA-512 on 9094 (the
"client" listener the experiments authenticate against), with the StandardAuthorizer enabled and no ACLs at first.
A tools container runs the CLI, a Maven container builds labs/kafkaapp and runs lab.OpsLab. Everything is removed
at the end. The result file keeps the raw output of every step, the parsed numbers and `checks`.

  K38 SCRAM authentication and ACL authorization: wrong password, no ACL, topic without group ACL, idempotent and
      transactional producers, prefixed ACLs
  K39 dynamic broker config: static vs cluster-wide default vs per-broker override, and a read-only config
  K40 record size limits: producer max.request.size, broker/topic max.message.bytes, consumer max.partition.fetch.bytes
  K41 a hot key: records per partition, and how long a 3-consumer group takes to drain when one key carries 50 %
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
M2_VOLUME = "sk-java-lab-m2"
EXPERIMENTS = ["K38", "K39", "K40", "K41"]
ADMIN_BOOT = "k1:9092"
SASL_BOOT = "k1:9094"
# the apache/kafka image maps KAFKA_X env vars to x properties: "_" -> ".", "__" -> "_", "___" -> "-"
BROKER_ENV = {
    "KAFKA_NODE_ID": "1", "KAFKA_PROCESS_ROLES": "broker,controller",
    "KAFKA_LISTENERS": "PLAINTEXT://:9092,SASL_PLAINTEXT://:9094,CONTROLLER://:9093",
    "KAFKA_ADVERTISED_LISTENERS": "PLAINTEXT://k1:9092,SASL_PLAINTEXT://k1:9094",
    "KAFKA_LISTENER_SECURITY_PROTOCOL_MAP": "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT,SASL_PLAINTEXT:SASL_PLAINTEXT",
    "KAFKA_CONTROLLER_LISTENER_NAMES": "CONTROLLER", "KAFKA_INTER_BROKER_LISTENER_NAME": "PLAINTEXT",
    "KAFKA_CONTROLLER_QUORUM_VOTERS": "1@localhost:9093", "KAFKA_LOG_DIRS": "/tmp/kraft-combined-logs",
    "KAFKA_SASL_ENABLED_MECHANISMS": "SCRAM-SHA-512",
    # the image's configure script refuses to start with a SASL listener unless KAFKA_OPTS is set; the JAAS config
    # is given per listener below, so a harmless system property is enough (the script only warns)
    "KAFKA_OPTS": "-Dlab.jaas=per-listener",
    "KAFKA_LISTENER_NAME_SASL__PLAINTEXT_SCRAM___SHA___512_SASL_JAAS_CONFIG":
        "org.apache.kafka.common.security.scram.ScramLoginModule required;",
    "KAFKA_AUTHORIZER_CLASS_NAME": "org.apache.kafka.metadata.authorizer.StandardAuthorizer",
    "KAFKA_SUPER_USERS": "User:ANONYMOUS",
    "KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR": "1", "KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR": "1",
    "KAFKA_TRANSACTION_STATE_LOG_MIN_ISR": "1", "KAFKA_SHARE_COORDINATOR_STATE_TOPIC_REPLICATION_FACTOR": "1",
    "KAFKA_SHARE_COORDINATOR_STATE_TOPIC_MIN_ISR": "1", "KAFKA_HEAP_OPTS": "-Xms1g -Xmx1g",
    "KAFKA_AUTO_CREATE_TOPICS_ENABLE": "false", "KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS": "0",
    # K39: a static value, so the precedence chain has all four levels
    "KAFKA_LOG_CLEANER_THREADS": "4",
}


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


def parse_config(text, name):
    """kafka-configs --describe --all line for `name` -> {"value": v, "source": s, "sensitive": ...}."""
    for line in text.splitlines():
        m = re.match(r"\s*" + re.escape(name) + r"=(\S*) .*?synonyms=\{(\w+?):", line)
        if m:
            return {"value": m.group(1), "source": m.group(2)}
    return None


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
        self.net = f"sk-kops-net-{tag}"
        self.names = {"k1": f"sk-kops-k1-{tag}", "tools": f"sk-kops-tools-{tag}", "client": f"sk-kops-client-{tag}"}
        self.secrets = {u: secrets.token_hex(10) for u in ("alice", "bob", "carol")}

    def redact(self, text):
        for v in self.secrets.values():
            text = text.replace(v, "<pw>")
        return text

    def step(self, args, timeout=600, record=True):
        t = time.monotonic()
        code, out, err = docker(args, timeout)
        if record:
            self.log.append({"command": self.redact("docker " + " ".join(args))[:400], "exit": code,
                             "seconds": round(time.monotonic() - t, 2), "out": self.redact(out[-1500:]), "err": self.redact(err[-600:])})
        return code, out, err

    def sh(self, who, cmd, timeout=600):
        return self.step(["exec", self.names[who], "sh", "-c", cmd], timeout)

    def tool(self, name, args, timeout=300):
        return self.sh("tools", f"/opt/kafka/bin/{name}.sh --bootstrap-server {ADMIN_BOOT} {args}", timeout)

    def java(self, args, timeout=600):
        return self.sh("client", "cd /tmp/app && java -Dorg.slf4j.simpleLogger.defaultLogLevel=off "
                                 f"-cp target/classes:$(cat cp.txt) lab.OpsLab {args}", timeout)

    def create(self, topic, partitions=1, configs=None):
        args = f"--create --topic {topic} --partitions {partitions} --replication-factor 1"
        for k, v in (configs or {}).items():
            args += f" --config {k}={v}"
        return self.tool("kafka-topics", args)[0]

    def acl(self, args):
        code, out, err = self.tool("kafka-acls", args)
        return code

    def start(self):
        self.step(["network", "create", self.net])
        env = [x for k, v in BROKER_ENV.items() for x in ("-e", f"{k}={v}")]
        self.step(["run", "-d", "--name", self.names["k1"], "--network", self.net, "--network-alias", "k1", "--cpus=2", "--memory=2g", *env, KAFKA_IMAGE])
        self.step(["run", "-d", "--name", self.names["tools"], "--network", self.net, "--cpus=1", "--memory=1g",
                   "-e", "KAFKA_HEAP_OPTS=-Xmx384m", "--entrypoint", "sleep", KAFKA_IMAGE, "infinity"])
        self.step(["run", "-d", "--name", self.names["client"], "--network", self.net, "--cpus=2", "--memory=3g",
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
        for n in self.names.values():
            docker(["rm", "-f", n])
        docker(["network", "rm", self.net])


# ---------------- experiments ----------------
def k38(lab, r):
    for u, pw in lab.secrets.items():
        r[f"add_user_{u}"] = lab.tool("kafka-configs", f"--alter --entity-type users --entity-name {u} "
                                                         f"--add-config 'SCRAM-SHA-512=[iterations=8192,password={pw}]'")[0]
    lab.create("orders", 1)
    lab.create("logs-app", 1)
    lab.create("logs-db", 1)
    time.sleep(3)
    a, b = lab.secrets["alice"], lab.secrets["bob"]

    def probe(name, user, pw, mode, topic, extra=""):
        r[name] = kv(lab.java(f"probe {SASL_BOOT} {user} {pw} {mode} {topic} {extra}")[1]).get("result")

    probe("wrong_password", "alice", "not-the-password", "produce", "orders")
    probe("no_acl_produce", "alice", a, "produce", "orders")
    r["acl_write_orders"] = lab.acl("--add --allow-principal User:alice --operation Write --topic orders")
    probe("write_acl_produce", "alice", a, "produce", "orders")
    probe("write_acl_idempotent_produce", "alice", a, "idem", "orders")
    probe("write_acl_transactional_produce", "alice", a, "txn", "orders", "tx-alice")
    r["acl_write_txid"] = lab.acl("--add --allow-principal User:alice --operation Write --transactional-id tx-alice")
    probe("txid_acl_transactional_produce", "alice", a, "txn", "orders", "tx-alice")
    r["acl_read_orders_bob"] = lab.acl("--add --allow-principal User:bob --operation Read --topic orders")
    probe("read_topic_only_consume", "bob", b, "consume", "orders", "billing")
    r["acl_read_group_bob"] = lab.acl("--add --allow-principal User:bob --operation Read --group billing")
    probe("read_topic_and_group_consume", "bob", b, "consume", "orders", "billing")
    probe("bob_produce_with_read_only", "bob", b, "produce", "orders")
    r["acl_prefix_carol"] = lab.acl("--add --allow-principal User:carol --operation Write --topic logs- --resource-pattern-type prefixed")
    c = lab.secrets["carol"]
    probe("prefix_logs_app", "carol", c, "produce", "logs-app")
    probe("prefix_logs_db", "carol", c, "produce", "logs-db")
    probe("prefix_orders", "carol", c, "produce", "orders")
    r["acl_list"] = lab.tool("kafka-acls", "--list")[1][-1500:]


def k39(lab, r):
    def describe():
        return lab.tool("kafka-configs", "--describe --entity-type brokers --entity-name 1 --all")[1]

    r["start"] = parse_config(describe(), "log.cleaner.threads")
    r["set_default"] = lab.tool("kafka-configs", "--alter --entity-type brokers --entity-default --add-config log.cleaner.threads=2")[0]
    time.sleep(2)
    r["after_default"] = parse_config(describe(), "log.cleaner.threads")
    r["set_broker"] = lab.tool("kafka-configs", "--alter --entity-type brokers --entity-name 1 --add-config log.cleaner.threads=3")[0]
    time.sleep(2)
    r["after_broker"] = parse_config(describe(), "log.cleaner.threads")
    r["delete_broker"] = lab.tool("kafka-configs", "--alter --entity-type brokers --entity-name 1 --delete-config log.cleaner.threads")[0]
    time.sleep(2)
    r["after_delete_broker"] = parse_config(describe(), "log.cleaner.threads")
    code, out, err = lab.tool("kafka-configs", "--alter --entity-type brokers --entity-name 1 --add-config auto.create.topics.enable=true")
    r["read_only_alter"] = {"exit": code, "message": [l[:300] for l in (out + err).splitlines() if "rror" in l or "annot" in l][:2]}
    r["read_only_after"] = parse_config(describe(), "auto.create.topics.enable")
    d = describe()
    r["defaults_seen"] = {n: parse_config(d, n) for n in ("message.max.bytes", "num.network.threads", "num.io.threads", "replica.fetch.max.bytes",
                                                         "socket.request.max.bytes", "queued.max.requests", "log.retention.hours", "num.partitions")}


def k40(lab, r):
    lab.create("k40", 1)
    big = 1_500_000
    r["a_default_producer"] = kv(lab.java(f"size {ADMIN_BOOT} k40 {big} 1048576")[1])
    r["b_producer_5mb_topic_default"] = kv(lab.java(f"size {ADMIN_BOOT} k40 {big} 5242880")[1])
    r["topic_alter"] = lab.tool("kafka-configs", "--alter --entity-type topics --entity-name k40 --add-config max.message.bytes=5242880")[0]
    time.sleep(2)
    r["c_producer_5mb_topic_5mb"] = kv(lab.java(f"size {ADMIN_BOOT} k40 {big} 5242880")[1])
    r["d_consumer_default_fetch"] = kv(lab.java(f"fetch {ADMIN_BOOT} k40 1048576")[1])
    r["e_consumer_small_fetch"] = kv(lab.java(f"fetch {ADMIN_BOOT} k40 1024")[1])


def k41(lab, r):
    lab.create("k41", 12)
    r["skew"] = kv(lab.java(f"skew {ADMIN_BOOT} k41 120000 50")[1])
    r["drain"] = kv(lab.java(f"drain {ADMIN_BOOT} k41 g41 3 200", 900)[1])
    lab.create("k41u", 12)
    r["uniform"] = kv(lab.java(f"skew {ADMIN_BOOT} k41u 120000 0")[1])
    r["drain_uniform"] = kv(lab.java(f"drain {ADMIN_BOOT} k41u g41u 3 200", 900)[1])


RUNNERS = {"K38": k38, "K39": k39, "K40": k40, "K41": k41}


def per_partition(text):
    """'{0=5012, 1=4980}' -> {0: 5012, 1: 4980}."""
    return {int(a): int(b) for a, b in re.findall(r"(\d+)=(\d+)", text or "")}


def last_ms(text):
    m = re.search(r"last_record_ms=(\d+)", text or "")
    return int(m.group(1)) if m else None


# ---------------- checks ----------------
def checks(e):
    c = {}

    def put(name, fn):
        try:
            c[name] = bool(fn())
        except Exception:
            c[name] = False

    k = e.get("K38", {})
    put("K38 a wrong SCRAM password fails authentication", lambda: k["wrong_password"].startswith("SaslAuthenticationException"))
    put("K38 an authenticated user without ACLs is denied (allow.everyone.if.no.acl.found unset = deny)",
        lambda: "AuthorizationException" in k["no_acl_produce"])
    put("K38 Write on the topic is enough for a plain and an idempotent producer", lambda: k["write_acl_produce"] == "ok" and k["write_acl_idempotent_produce"] == "ok")
    put("K38 a transactional producer also needs Write on its transactional.id", lambda: "TransactionalIdAuthorization" in k["write_acl_transactional_produce"]
        and k["txid_acl_transactional_produce"] == "ok")
    put("K38 a consumer group needs Read on the group as well as on the topic", lambda: "GroupAuthorization" in k["read_topic_only_consume"]
        and k["read_topic_and_group_consume"] == "ok")
    put("K38 Read does not imply Write", lambda: "TopicAuthorization" in k["bob_produce_with_read_only"])
    put("K38 a prefixed ACL covers every topic with the prefix and nothing else", lambda: k["prefix_logs_app"] == "ok" and k["prefix_logs_db"] == "ok"
        and "TopicAuthorization" in k["prefix_orders"])
    k = e.get("K39", {})
    put("K39 precedence: per-broker dynamic > cluster-wide dynamic default > static",
        lambda: (k["start"]["value"], k["after_default"]["value"], k["after_broker"]["value"], k["after_delete_broker"]["value"]) == ("4", "2", "3", "2")
        and k["start"]["source"] == "STATIC_BROKER_CONFIG" and k["after_broker"]["source"] == "DYNAMIC_BROKER_CONFIG"
        and k["after_default"]["source"] == "DYNAMIC_DEFAULT_BROKER_CONFIG")
    put("K39 a read-only broker config cannot be changed dynamically", lambda: k["read_only_alter"]["exit"] != 0 and k["read_only_after"]["value"] == "false")
    k = e.get("K40", {})
    put("K40 a 1.5 MB record fails in the producer with the default max.request.size", lambda: k["a_default_producer"]["result"].startswith("RecordTooLargeException"))
    put("K40 with a larger max.request.size the broker rejects it (topic max.message.bytes default)", lambda: k["b_producer_5mb_topic_default"]["result"].startswith("RecordTooLargeException"))
    put("K40 raising the topic's max.message.bytes lets it through", lambda: k["c_producer_5mb_topic_5mb"]["result"] == "ok")
    put("K40 a consumer still receives a record larger than max.partition.fetch.bytes", lambda: k["d_consumer_default_fetch"]["records"] == 1
        and k["e_consumer_small_fetch"]["records"] == 1)
    k = e.get("K41", {})
    put("K41 the hot key puts about half the records into one partition", lambda: max(per_partition(k["skew"]["per_partition"]).values()) > 0.45 * 120000)
    put("K41 with a hot key the group waits for one consumer; uniform keys drain faster",
        lambda: k["drain"]["wall_ms"] > 1.3 * k["drain_uniform"]["wall_ms"])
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
            except Exception as ex:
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
        print("Images:", KAFKA_IMAGE, BUILD_IMAGE)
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
    try:
        run(only, result)
    except Exception as ex:
        result["error"] = repr(ex)
    text = json.dumps(result, ensure_ascii=False, indent=1).replace(REPO.as_posix(), "<repo>").replace(str(REPO), "<repo>")
    (out / "result.json").write_text(text, encoding="utf-8", newline="\n")
    failed = [k for k, ok in result.get("checks", {}).items() if not ok]
    print("checks failed:", failed or "none", "| error:", result.get("error", "none"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
