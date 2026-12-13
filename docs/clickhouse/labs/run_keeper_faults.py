"""C02/C03 on an EXISTING disposable T01 compose stack; never creates/resets it.

Stop/start only the three named Keeper voters. A failed write is an unknown
outcome: record its row count after recovery without retrying that write.
Requires --run, a new output directory, and the existing fixed lab topology.
The public compose-interpolation placeholder is not the container password.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import time

from run_lab import Lab, HERE, project_name


def wait_voters(lab, voters):
    for attempt in range(20):
        roles = []
        try:
            for voter in voters:
                text = lab.command(f"Keeper state {voter}", lab.base + [
                    "exec", "-T", "ch1", "clickhouse", "keeper-client", "--host", voter,
                    "--port", "9181", "--connection-timeout", "2", "--operation-timeout", "2",
                    "--query", "flwc mntr"], timeout=6)
                role = re.search(r"zk_server_state(?:\\t|\s)+(\w+)", text)
                roles.append(role.group(1) if role else "not_serving")
            if roles.count("leader") == 1 and roles.count("follower") == len(voters) - 1:
                lab.result["events"].append({"label": "voter readiness", "voters": voters, "roles": roles})
                return
        except RuntimeError:
            pass
        time.sleep(1)
    raise RuntimeError("Keeper voter roles did not become ready in the bounded probe window")


def fixture_name(value):
    if not re.fullmatch(r"keeper_faults(?:_r[0-9]+)?", value):
        raise argparse.ArgumentTypeError("Use keeper_faults or keeper_faults_rN within the lab database")
    return value


def wait_replicas(lab, table):
    name = table.rsplit(".", 1)[-1]
    sql = ("SELECT active_replicas,is_readonly,is_session_expired FROM system.replicas "
           "WHERE database='knowledge_clickhouse_cluster' AND table='" + name + "' FORMAT JSONEachRow")
    for attempt in range(40):
        ready = True
        for node in ("ch1", "ch2"):
            try:
                rows = [json.loads(line) for line in lab.query(
                    f"data replica readiness {node}", sql, node=node, timeout=8).splitlines() if line.strip()]
                ready &= len(rows) == 1 and rows[0]["active_replicas"] == 2 \
                    and not rows[0]["is_readonly"] and not rows[0]["is_session_expired"]
            except RuntimeError:
                ready = False
        if ready:
            return
        time.sleep(1)
    raise RuntimeError("Both data replica sessions did not recover in the bounded probe window")


def execute_faults(lab, fixture="keeper_faults"):
    fixture = fixture_name(fixture)
    voters = ["keeper1", "keeper2", "keeper3"]
    table = "knowledge_clickhouse_cluster." + fixture
    lab.result.update(fixture_table=table, recovery_complete=False)
    lab.topology_checks()
    wait_voters(lab, voters)
    lab.result["server_version"] = lab.query("server build", "SELECT version()")
    if lab.result["server_version"] != "25.8.1.5101":
        raise RuntimeError("Fault suite requires the pinned build")
    lab.query("create isolated fault fixture", f"CREATE TABLE {table} ON CLUSTER t01 "
              "(id UInt64, amount Int64) ENGINE=ReplicatedMergeTree("
              f"'/t01/replicated/{{shard}}/{fixture}','{{replica}}') ORDER BY id")
    wait_replicas(lab, table)
    lab.query("initial quorum write", f"INSERT INTO {table} SETTINGS insert_quorum=2 VALUES (0,10)")
    fault_started = False
    try:
        fault_started = True
        lab.command("C02 stop one voter", lab.base + ["stop", "keeper1"], timeout=30)
        wait_voters(lab, ["keeper2", "keeper3"])
        wait_replicas(lab, table)
        lab.query("C02 quorum write with one voter down",
                  f"INSERT INTO {table} SETTINGS insert_quorum=2, insert_quorum_timeout=10000 VALUES (1,20)", timeout=40)
        lab.query("C02 sync second replica", f"SYSTEM SYNC REPLICA {table}", node="ch2", timeout=40)
        lab.query("C02 both accepted rows visible", f"SELECT throwIf(count()!=2 OR sum(amount)!=30,"
                  f" 'Single-voter fault result mismatch') FROM {table}", node="ch2")
        lab.command("C02 restore first voter", lab.base + ["start", "keeper1"], timeout=30)
        wait_voters(lab, voters)
        wait_replicas(lab, table)
        lab.command("C03 stop majority", lab.base + ["stop", "keeper2", "keeper3"], timeout=30)
        try:
            lab.query("C03 write without Keeper majority",
                      f"INSERT INTO {table} SETTINGS insert_quorum=2, insert_quorum_timeout=5000 VALUES (2,30)",
                      expect_token="KEEPER_EXCEPTION", timeout=50)
            lab.result["majority_loss_observation"] = "completed_coordination_failure"
        except RuntimeError:
            # A bounded caller timeout is an unknown write outcome, not a rollback
            # or a completed server rejection. Keep the original event and always
            # reconcile after recovery; never retry this write in the harness.
            last = lab.result["events"][-1] if lab.result["events"] else {}
            if (last.get("label") != "C03 write without Keeper majority"
                    or last.get("outcome") != "timeout_unknown"):
                raise
            lab.result["majority_loss_observation"] = "timeout_unknown"
    finally:
        if fault_started:
            lab.command("finally restore all voters", lab.base + ["start"] + voters, timeout=40)
            wait_voters(lab, voters)
            wait_replicas(lab, table)
            lab.result["recovery_complete"] = True
    lab.query("post-recovery quorum write",
              f"INSERT INTO {table} SETTINGS insert_quorum=2, insert_quorum_timeout=10000 VALUES (3,40)", timeout=40)
    lab.query("post-recovery replica sync", f"SYSTEM SYNC REPLICA {table}", node="ch2", timeout=40)
    lab.query("post-recovery known writes correct", f"SELECT throwIf(count()!=3 OR sum(amount)!=70,"
              f" 'Recovered known writes mismatch') FROM {table} WHERE id IN (0,1,3)", node="ch2")
    unknown = lab.query("reconcile failed write without retry", f"SELECT count() FROM {table} WHERE id=2")
    replica_unknown = lab.query("reconcile failed write on second replica",
                                f"SELECT count() FROM {table} WHERE id=2", node="ch2")
    lab.result["failed_write_reconciliation"] = {"id": 2, "ch1_count": int(unknown),
                                                 "ch2_count": int(replica_unknown), "retried": False}
    if unknown != replica_unknown:
        raise RuntimeError("Replicas disagree about the unknown-outcome write after sync")
    lab.result.update(status="passed_keeper_fault_checks", cases=["C02", "C03"],
                      limits=["Process-level voter stop/start on one host, not power/disk loss",
                              "No production p95, TLS, upgrade or E2E source guarantee",
                              "C03 records completed coordination failure or bounded caller timeout separately",
                              "The failed write's observed count is not a universal rollback guarantee"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true")
    parser.add_argument("--project", type=project_name, required=True)
    parser.add_argument("--fixture", type=fixture_name, default="keeper_faults")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not args.run:
        parser.error("--run is required to stop lab Keeper voters")
    args.output.mkdir(parents=True, exist_ok=False)
    # Only compose exec/stop/start are used; never pass this placeholder to up.
    os.environ.setdefault("CH_LAB_PASSWORD", "compose-interpolation-only")
    lab = Lab(args)
    lab.result.update(scope="C02/C03 on existing disposable stack; no up/reset", predictions={
        "C02": "With one of three voters stopped, remaining majority accepts quorum writes",
        "C03": "Without majority, write returns coordination failure; restore voters then reconcile before retry"},
        inputs_sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                       for p in (Path(__file__), HERE / "run_lab.py", HERE / "config/server.xml", HERE / "config/keeper.xml")})
    try:
        execute_faults(lab, args.fixture)
        code = 0
    except Exception as exc:
        lab.result.update(status="failed", reason=lab.clean(str(exc)))
        code = 1
    (args.output / "result.json").write_text(json.dumps(lab.result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{lab.result['status']}: evidence saved to {args.output / 'result.json'}")
    return code


if __name__ == "__main__":
    sys.exit(main())
