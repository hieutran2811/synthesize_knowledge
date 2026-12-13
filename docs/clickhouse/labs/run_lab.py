"""Disposable T01 lab runner. Standard library only; never accepts a server URL.

Without --run, only Docker preflight is performed and an evidence file is saved.
--run starts the fixed lab compose stack and runs selected fixtures, with no reset.
--cluster additionally runs replica lag/recovery, NOT Keeper-majority or power loss.
Existing databases/backup destinations make fixtures fail; evidence is not reused.
"""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
IMAGE = "clickhouse/clickhouse-server:25.8.1.5101"
TAG = "v25.8.1.5101-lts"
COMMIT = "4f2b50b8c9293522f2e9b593de8f709290fa8312"
SQL_FILES = tuple(p.name for p in sorted(HERE.glob("[0-9][0-9]_*.sql")))
FIXTURE_PASSWORD = "t01-public-fixture-only"


def project_name(value):
    if not re.fullmatch(r"knowledge-clickhouse-t01(?:-[a-z0-9]+)*", value):
        raise argparse.ArgumentTypeError("Use the isolated knowledge-clickhouse-t01 namespace")
    return value


class Lab:
    def __init__(self, args):
        self.args = args
        self.secret = os.environ.get("CH_LAB_PASSWORD", "")
        self.result = {
            "created_utc": datetime.now(timezone.utc).isoformat(),
            "status": "not_started", "requested_image": IMAGE, "source_tag": TAG,
            "source_commit": COMMIT, "actual_images": [], "server_version": None,
            "project": args.project, "events": [], "production_slo_measured": False,
            "scope": "one data shard, two replicas, three Keeper voters; disposable fixtures",
        }
        self.base = ["docker", "compose", "-p", args.project, "-f", str(HERE / "compose.yaml")]

    def clean(self, text):
        return text.replace(self.secret, "[REDACTED]") if self.secret else text

    def command(self, label, argv, *, stdin=None, expect_token=None, timeout=180):
        try:
            completed = subprocess.run(argv, input=stdin, capture_output=True, text=True,
                                       encoding="utf-8", errors="replace", timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            def output(value):
                return value.decode("utf-8", errors="replace") if isinstance(value, bytes) else (value or "")
            self.result["events"].append({
                "label": label, "exit_code": None, "outcome": "timeout_unknown",
                "stdout": self.clean(output(exc.stdout)), "stderr": self.clean(output(exc.stderr)),
                "expected_error": expect_token,
            })
            raise RuntimeError(f"{label}: timed out; side effects may have occurred") from exc
        self.result["events"].append({
            "label": label, "exit_code": completed.returncode,
            "stdout": self.clean(completed.stdout), "stderr": self.clean(completed.stderr),
            "expected_error": expect_token,
        })
        if expect_token:
            combined = completed.stdout + completed.stderr
            if completed.returncode == 0 or expect_token not in combined:
                raise RuntimeError(f"{label}: expected a specific {expect_token} rejection")
        elif completed.returncode != 0:
            raise RuntimeError(f"{label}: command failed; see recorded output")
        return completed.stdout.strip()

    def query(self, label, sql, *, node="ch1", user=None, expect_token=None, timeout=180):
        if node not in ("ch1", "ch2") or user not in (None, "t01_a", "t01_b"):
            raise ValueError("Only fixed lab services/identities are supported")
        if user:
            client = ["clickhouse-client", "--host", "127.0.0.1", "--user", user,
                      "--password", FIXTURE_PASSWORD, "--multiquery", "--format", "TabSeparatedRaw"]
        else:
            client = ["sh", "-c", 'exec clickhouse-client --user "$CLICKHOUSE_USER" '
                      '--password "$CLICKHOUSE_PASSWORD" --multiquery --format TabSeparatedRaw']
        return self.command(label, self.base + ["exec", "-T", node] + client,
                            stdin=sql, expect_token=expect_token, timeout=timeout)

    def security_checks(self):
        for user, tenant in (("t01_a", 1), ("t01_b", 2)):
            self.query(f"{user} row isolation", "SELECT throwIf(count()!=1 OR min(tenant_id)!="
                       f"{tenant}, 'Tenant visibility mismatch') FROM knowledge_clickhouse_security.events;",
                       user=user)
            for label, sql in (
                ("secret column", "SELECT secret FROM knowledge_clickhouse_security.events"),
                ("insert", "INSERT INTO knowledge_clickhouse_security.events VALUES (1,3,9,'x')"),
                ("admin", "CREATE USER t01_unexpected_user"),
            ):
                self.query(f"{user} deny {label}", sql, user=user, expect_token="ACCESS_DENIED")
            self.query(f"{user} deny setting override", "SET max_threads=3", user=user,
                       expect_token="SETTING_CONSTRAINT_VIOLATION")

    def topology_checks(self):
        """Fail before fixture writes if image defaults introduce host-ID aliases."""
        sql = "SELECT cluster,host_name,is_local FROM system.clusters FORMAT JSONEachRow"
        for node in ("ch1", "ch2"):
            rows = [json.loads(line) for line in self.query(
                f"{node} effective topology", sql, node=node).splitlines() if line.strip()]
            hosts = {(row["cluster"], row["host_name"]) for row in rows}
            local = {row["host_name"] for row in rows if row["is_local"]}
            if len(rows) != 2 or hosts != {("t01", "ch1"), ("t01", "ch2")} or local != {node}:
                raise RuntimeError(f"{node}: effective topology must contain only t01/ch1/ch2 with one local identity")

    def cluster_checks(self):
        table = "knowledge_clickhouse_cluster.events"
        self.query("initial replica sync", f"SYSTEM SYNC REPLICA {table}", node="ch2")
        self.query("initial replica content", f"SELECT throwIf(count()!=1 OR sum(amount)!=10,"
                   f" 'Initial replica mismatch') FROM {table}", node="ch2")
        stopped = False
        try:
            # STOP can take effect even when its response is lost.
            stopped = True
            self.query("stop lab replica fetches", f"SYSTEM STOP FETCHES {table}", node="ch2")
            self.query("write while replica fetches stopped", f"INSERT INTO {table} VALUES (2,20)")
            self.query("source sees new row", f"SELECT throwIf(count()!=2, 'Source missing new row') FROM {table}")
            self.query("lagging replica does not see new row",
                       f"SELECT throwIf(count()!=1, 'Replica unexpectedly caught up') FROM {table}", node="ch2")
        finally:
            if stopped:
                self.query("restore lab replica fetches", f"SYSTEM START FETCHES {table}", node="ch2")
        self.query("catch up replica", f"SYSTEM SYNC REPLICA {table}", node="ch2")
        self.query("recovered replica content", f"SELECT throwIf(count()!=2 OR sum(amount)!=30,"
                   f" 'Recovered replica mismatch') FROM {table}", node="ch2")

    def run(self):
        if not shutil.which("docker"):
            self.result.update(status="runtime_pending", reason="Docker CLI unavailable")
            return 2
        try:
            server = self.command("Docker daemon preflight", ["docker", "version", "--format", "{{json .Server}}"], timeout=20)
            if not server or server == "null":
                raise RuntimeError("Docker did not report a daemon")
        except (RuntimeError, subprocess.TimeoutExpired, OSError) as exc:
            self.result.update(status="runtime_pending", reason=str(exc))
            return 2
        if not self.args.run:
            self.result.update(status="preflight_only", reason="No server or SQL test started")
            return 0
        if not self.secret:
            self.result.update(status="runtime_pending", reason="CH_LAB_PASSWORD is required for isolated lab")
            return 2
        self.command("start isolated compose stack", self.base + ["up", "-d"])
        for attempt in range(30):
            try:
                version = self.query("server readiness", "SELECT version()")
                if not version.startswith("25.8.1.5101"):
                    raise RuntimeError("Server build differs from the requested baseline")
                replica_version = self.query("second server readiness", "SELECT version()", node="ch2")
                if replica_version != version:
                    raise RuntimeError("The two lab replicas report different builds")
                self.result["server_version"] = version
                break
            except RuntimeError:
                if attempt == 29:
                    raise
                time.sleep(2)
        image_ids = self.command("resolved compose image IDs", self.base + ["images", "-q"])
        for image_id in sorted(set(image_ids.splitlines())):
            image = self.command("inspect resolved image digest", ["docker", "image", "inspect", image_id,
                                 "--format", "{{json .RepoDigests}}"])
            self.result["actual_images"].append({"image_id": image_id, "repo_digests": json.loads(image)})
        self.topology_checks()
        selected = self.args.only or list(SQL_FILES[:6])
        if self.args.cluster and "07_cluster.sql" not in selected:
            selected.append("07_cluster.sql")
        for filename in selected:
            if filename == "07_cluster.sql" and not self.args.cluster:
                raise ValueError("07_cluster.sql requires --cluster")
            self.query(filename, (HERE / filename).read_text(encoding="utf-8"))
            if filename == "05_access.sql":
                self.security_checks()
            if filename == "07_cluster.sql":
                self.cluster_checks()
        self.result.update(status="passed_selected_lab_checks", executed_sql=selected,
                           limits=["No production p95, power-loss, multi-shard, TLS or Keeper-majority proof",
                                   "EXPLAIN selection and performance require human interpretation"])
        return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true")
    parser.add_argument("--cluster", action="store_true")
    parser.add_argument("--only", action="append", choices=SQL_FILES)
    parser.add_argument("--project", type=project_name, default="knowledge-clickhouse-t01")
    parser.add_argument("--output", type=Path, required=True, help="New evidence directory; must not exist")
    args = parser.parse_args()
    if args.cluster and not args.run:
        parser.error("--cluster requires --run")
    args.output.mkdir(parents=True, exist_ok=False)
    lab = Lab(args)
    try:
        code = lab.run()
    except Exception as exc:
        lab.result.update(status="failed", reason=lab.clean(str(exc)))
        code = 1
    (args.output / "result.json").write_text(json.dumps(lab.result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{lab.result['status']}: evidence saved to {args.output / 'result.json'}")
    return code


if __name__ == "__main__":
    sys.exit(main())
