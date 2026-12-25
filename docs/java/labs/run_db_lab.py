#!/usr/bin/env python3
"""Java database lab: JDBC, HikariCP and Hibernate against a real SQL Server 2022, on JDK 21.

  J11  JDBC: 10,000 inserts four ways (autocommit, one transaction, executeBatch, bulk copy);
       a HikariCP pool of 10 as the limit once 100 virtual threads each run a 200 ms query
  J12  Hibernate 6.6: N+1 and its fixes (join fetch, batch fetch); insert batching with IDENTITY vs
       SEQUENCE ids; string parameter types sent for a plain String and @JdbcTypeCode(VARCHAR);
       with sendStringParametersAsUnicode=false, @Nationalized vs an unmarked NVARCHAR column
  J28  Spring Data JPA (Spring Boot 4.2.1, Hibernate 7.4, docs/java/labs/springapp): statements per save() with assigned vs
       generated ids and Persistable; Page vs Slice; deep offset vs keyset; N+1 vs @EntityGraph; projection SQL;
       deleteAll vs deleteAllInBatch; @Modifying and the persistence context; dirty checking and read-only transactions

One SQL Server container (2022 CU28) and one build container (maven:3.9-eclipse-temurin-21) sharing its
network; both are removed when the run ends, even on Ctrl+C. The SA password is generated per run, given to
the Java programs on stdin, and scrubbed from the result. Maven downloads the pinned dependencies of
docs/java/labs/dbapp/pom.xml from Maven Central into the docker volume sk-java-lab-m2.

Usage:
  python docs/java/labs/run_db_lab.py                                   # dry run
  python docs/java/labs/run_db_lab.py --run --output artifacts/runs/t11-dblab-<date>-r1 [--only J28] [--docker-data D:/]
"""
import argparse
import json
import os
import re
import secrets
import shutil
import string
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE / "dbapp"
SPRING_APP = HERE / "springapp"
SQL_IMAGE = "mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04"
BUILD_IMAGE = "maven:3.9-eclipse-temurin-21"
M2_VOLUME = "sk-java-lab-m2"


def sh(args, input=None, timeout=1800):
    env = dict(os.environ, MSYS_NO_PATHCONV="1")
    return subprocess.run(args, input=input, capture_output=True, text=True, timeout=timeout, env=env, encoding="utf-8", errors="replace")


def kv_lines(text, prefix):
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


def scrub(obj, pw):
    if isinstance(obj, str):
        return obj.replace(pw, "***")
    if isinstance(obj, list):
        return [scrub(x, pw) for x in obj]
    if isinstance(obj, dict):
        return {k: scrub(v, pw) for k, v in obj.items()}
    return obj


def checks_j11(out):
    ins = kv_lines(out, "insert")
    pool = kv_lines(out, "pool")
    by = lambda m: [x["ms"] for x in ins if x["mode"] == m]
    patient = next((x for x in pool if x["connection_timeout_ms"] == 30000), {})
    impatient = next((x for x in pool if x["connection_timeout_ms"] == 500), {})
    return {"insert": ins, "pool": pool, "checks": {
        "all_inserts_complete": bool(ins) and all(x["ms"] >= 0 for x in ins),
        "batch_faster_than_row_by_row_transaction": bool(by("batch_1000")) and max(by("batch_1000")) < min(by("one_transaction_row_by_row")),
        "one_transaction_faster_than_autocommit": bool(by("one_transaction_row_by_row")) and max(by("one_transaction_row_by_row")) < min(by("autocommit_row_by_row")),
        "pool_of_10_serializes_100_queries_into_waves": patient.get("ok") == 100 and 1800 <= patient.get("total_ms", 0) <= 4000,
        "callers_time_out_waiting_for_a_connection": impatient.get("timed_out", 0) > 0 and impatient.get("ok", 0) > 0}}


def checks_j12(out):
    n1 = {x["variant"]: x["statements"] for x in kv_lines(out, "nplus1")}
    params = kv_lines(out, "param")
    batch = kv_lines(out, "batch")
    rt = kv_lines(out, "roundtrip")
    decl = lambda u, m: next((x["declared"] for x in params if x["unicode"] == u and x["mapping"] == m), "")
    ms = lambda idk: [x["ms"] for x in batch if x["id"] == idk and x["round"] > 0]
    proxy = kv_lines(out, "proxy")
    return {"nplus1": n1, "params": params, "batch": batch, "roundtrip": rt, "proxy": proxy, "versions": kv_lines(out, "versions"), "checks": {
        "field_access_on_lazy_proxy_reads_null": bool(proxy) and proxy[0]["field_access_name"] == "null" and proxy[0]["getter_name"] != "null",
        "lazy_default_is_1_plus_n": n1.get("lazy_default") == 101,
        "join_fetch_is_one_statement": n1.get("join_fetch") == 1,
        "batch_fetch_25_is_1_plus_4": n1.get("batch_fetch_size_25") == 5,
        "plain_string_sends_nvarchar_by_default": "nvarchar" in decl("true", "plain_String"),
        "jdbctypecode_varchar_still_sends_nvarchar": "nvarchar" in decl("true", "JdbcTypeCode_VARCHAR"),
        "unicode_false_plain_string_sends_varchar": decl("false", "plain_String").startswith("(@P0 varchar"),
        "nationalized_keeps_vietnamese_with_unicode_false": bool(rt) and rt[0]["nationalized_equal"] == "true",
        "unmarked_nvarchar_loses_vietnamese_with_unicode_false": bool(rt) and rt[0]["unmarked_nvarchar_equal"] == "false",
        "sequence_batches_faster_than_identity": bool(ms("sequence")) and bool(ms("identity")) and max(ms("sequence")) < min(ms("identity"))}}


def checks_j28(out):
    g = lambda k: (kv_lines(out, k) or [{}])[0]
    sv, pv, pd, n1, pj, da, md, dc = (g(k) for k in ("save", "page_vs_slice", "paging_depth", "n_plus_1", "projection", "delete_all", "modifying", "dirty_checking"))
    sql = lambda tag: [l.split("@@", 2)[2] for l in out.splitlines() if l.startswith(f"@@{tag}@@")]
    return {"versions": g("versions"), "save": sv, "seed": g("seed"), "page_vs_slice": pv, "sql_page": sql("sql_page"), "sql_slice": sql("sql_slice"),
            "paging_depth": pd, "n_plus_1": n1, "projection": pj, "sql_projection": sql("sql_projection"), "delete_all": da, "modifying": md,
            "dirty_checking": dc,
            "checks": {
                "assigned_id_save_selects_before_insert": sv.get("assigned_id_statements") == 200 and sv.get("assigned_id_entity_loads", 0) == 0,
                "persistable_save_inserts_only": sv.get("persistable_statements") == 100,
                "identity_save_inserts_only": sv.get("identity_statements") == 100,
                "page_runs_count_query_slice_does_not": pv.get("page_statements") == 2 and pv.get("slice_statements") == 1 and pv.get("page_has_count_query") == "true",
                "deep_offset_slower_than_keyset": pd.get("last_page_slice_us", 0) > 3 * pd.get("keyset_us", 10**9) and pd.get("same_rows") == "true",
                "lazy_derived_query_n_plus_1": n1.get("lazy_statements", 0) > 10 and n1.get("entity_graph_statements") == 1,
                "projection_selects_fewer_columns": pj.get("selects_customer_id") == "false",
                "deleteAll_one_statement_per_row": da.get("deleteAll_statements", 0) >= 100 and da.get("deleteAllInBatch_statements") == 1,
                "modifying_leaves_stale_entity_unless_cleared": md.get("seen_after_update_same_tx") == "NEW" and md.get("seen_after_update_clear_automatically") == "SHIPPED"
                    and md.get("in_database") == "SHIPPED",
                "dirty_checking_writes_without_save": dc.get("after_rw_tx_without_save") == "changed-in-rw",
                "readonly_tx_does_not_flush": dc.get("after_readonly_tx") == "changed-in-rw"}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", action="store_true")
    ap.add_argument("--output")
    ap.add_argument("--docker-data", action="append", default=[])
    ap.add_argument("--only", default="J11,J12,J28")
    a = ap.parse_args()
    only = {x.strip() for x in a.only.split(",") if x.strip()}
    if not a.run:
        print("Plan (dry run): J11 JDBC inserts and HikariCP + virtual threads; J12 Hibernate N+1, batching, string parameters;")
        print("                J28 Spring Data JPA statement counts, paging, bulk updates, dirty checking | selected:", ",".join(sorted(only)))
        print("Images:", SQL_IMAGE, "|", BUILD_IMAGE, "| Maven cache volume:", M2_VOLUME)
        return 0
    if not a.output:
        ap.error("--output is required with --run")
    out = Path(a.output)
    if out.exists():
        ap.error(f"{out} exists: use a new run id (never overwrite a run)")
    low = [p for p in [str(Path.home())] + a.docker_data if shutil.disk_usage(p).free / 1e9 < 10]
    if low:
        ap.error("less than 10 GB free on: " + ", ".join(low))
    sql_c, app_c = f"knowledge-java-dblab-{out.name}", f"knowledge-java-dbapp-{out.name}"
    pw = "Lab!" + "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(24))
    fd, envfile = tempfile.mkstemp(suffix=".env")
    os.close(fd)
    try:
        Path(envfile).write_text(f"ACCEPT_EULA=Y\nMSSQL_PID=Developer\nMSSQL_SA_PASSWORD={pw}\n", encoding="utf-8")
        r = sh(["docker", "run", "-d", "--name", sql_c, "--cpus", "4", "--memory", "4g", "--env-file", envfile, SQL_IMAGE])
    finally:
        os.remove(envfile)
    if r.returncode:
        print(r.stderr, file=sys.stderr)
        return 1
    result = {"date": time.strftime("%Y-%m-%d"), "images": {}, "experiments": {}}
    try:
        for _ in range(90):
            q = sh(["docker", "exec", sql_c, "sh", "-c",
                    '/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -h -1 -Q "SET NOCOUNT ON; SELECT 1"'])
            if q.stdout.strip().endswith("1"):
                break
            time.sleep(2)
        for img in (SQL_IMAGE, BUILD_IMAGE):
            result["images"][img] = sh(["docker", "image", "inspect", img, "--format", "{{index .RepoDigests 0}}"]).stdout.strip()
        script = "read PW; echo '---BUILD---'; "
        if only & {"J11", "J12"}:
            script += ("cp -r /src /tmp/app && cd /tmp/app && "
                       "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn.log 2>&1 || { tail -30 /tmp/mvn.log; exit 3; }; "
                       "CP='target/classes:target/dependency/*'; ")
            if "J11" in only:
                script += "echo '---J11---'; echo \"$PW\" | java -cp \"$CP\" lab.JdbcLab 2>&1; "
            if "J12" in only:
                script += "echo '---J12---'; echo \"$PW\" | java -cp \"$CP\" lab.HibernateLab 2>&1; "
        if "J28" in only:
            script += ("cp -r /spring /tmp/spring && cd /tmp/spring && "
                       "mvn -q -B -DskipTests package dependency:copy-dependencies >/tmp/mvn2.log 2>&1 || { tail -30 /tmp/mvn2.log; exit 4; }; "
                       "echo '---J28---'; echo \"$PW\" | java -cp 'target/classes:target/dependency/*' lab.SpringDataLab 2>&1; ")
        create = sh(["docker", "create", "-i", "--name", app_c, "--network", f"container:{sql_c}", "--cpus", "2", "--memory", "2g",
                     "-v", f"{M2_VOLUME}:/root/.m2", "-v", f"{APP.as_posix()}:/src:ro", "-v", f"{SPRING_APP.as_posix()}:/spring:ro",
                     BUILD_IMAGE, "sh", "-c", script])
        if create.returncode:
            raise RuntimeError(create.stderr)
        t0 = time.time()
        run = sh(["docker", "start", "-ai", app_c], input=pw + "\n", timeout=3600)
        result["seconds"] = round(time.time() - t0, 1)
        text = run.stdout
        sections = re.split(r"^---(BUILD|J11|J12|J28)---$", text, flags=re.M)
        parts = dict(zip(sections[1::2], sections[2::2]))
        result["build_output"] = parts.get("BUILD", text)[-4000:]
        checkers = {"J11": checks_j11, "J12": checks_j12, "J28": checks_j28}
        for k in sorted(only):
            if k in parts:
                result["experiments"][k] = {"stdout": parts[k], **checkers[k](parts[k])}
            else:
                result["experiments"][k] = {"error": "no output section (build failed?)"}
        result["exit"] = run.returncode
        result["stderr_tail"] = run.stderr[-3000:]
    finally:
        sh(["docker", "rm", "-f", app_c])
        sh(["docker", "rm", "-f", sql_c])
    out.mkdir(parents=True)
    (out / "result.json").write_text(json.dumps(scrub(result, pw), ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    failed = [f"{k}.{c}" for k, v in result["experiments"].items() for c, ok in v.get("checks", {}).items() if not ok]
    print("exit", result.get("exit"), "| checks failed:", failed or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
