#!/usr/bin/env python3
"""Reference measurements for ClickHouse trade-offs on one isolated node.

Starts a NEW container (no published ports, CPU/RAM limited), runs experiments E0-E9,
reads metrics from system.query_log / system.part_log and writes result.json.
Never reuses or removes an existing container and never overwrites an output folder.
The password lives only in the container environment; it is not written to the result.

Usage:
  python docs/clickhouse/labs/run_bench.py --run --output artifacts/runs/t01-bench-YYYYMMDD-r1
  python docs/clickhouse/labs/run_bench.py --run --only E3,E4 --output ...
"""
import argparse
import concurrent.futures
import datetime as dt
import json
import os
import secrets
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

IMAGE = "clickhouse/clickhouse-server:25.8.1.5101"
DB = "bench"
ALL = ["E0", "E1", "E2", "E3", "E4", "E4b", "E5", "E6", "E7", "E8", "E9"]


def exc_line(stderr):
    """First line carrying the server exception (skip the echoed query)."""
    for line in stderr.splitlines():
        if "Exception" in line or line.startswith("Code:"):
            return line[:240]
    return stderr[:240]


class BenchError(RuntimeError):
    pass


class Bench:
    def __init__(self, args):
        self.args = args
        self.name = args.container
        self.out = Path(args.output)
        self.result = {"schema": "clickhouse-bench-v1", "image_requested": args.image,
                       "container": self.name, "limits": {"cpus": args.cpus, "memory": args.memory},
                       "started_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
                       "experiments": {}, "errors": []}

    # ---------- process helpers ----------
    def sh(self, argv, stdin=None, timeout=900):
        p = subprocess.run(argv, input=stdin, capture_output=True, text=True, timeout=timeout,
                           encoding="utf-8")
        if p.returncode != 0:
            raise BenchError(f"{' '.join(argv[:4])}... exit {p.returncode}: {p.stderr.strip()[:500]}")
        return p.stdout

    def ch(self, sql, qid=None, fmt="TabSeparated", timeout=900, allow_error=False):
        argv = ["docker", "exec", "-i", self.name, "sh", "-c",
                'exec clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" '
                '--multiquery "$@"', "_", "--format", fmt]
        if qid:
            argv += ["--query_id", qid]
        t0 = time.perf_counter()
        p = subprocess.run(argv, input=sql, capture_output=True, text=True, timeout=timeout,
                           encoding="utf-8")
        wall = time.perf_counter() - t0
        if p.returncode != 0 and not allow_error:
            raise BenchError(f"SQL failed (exit {p.returncode}): {p.stderr.strip()[:500]}\n--- {sql[:300]}")
        return {"stdout": p.stdout, "stderr": p.stderr.strip()[:3000], "exit": p.returncode,
                "wall_s": round(wall, 3)}

    def val(self, sql):
        return self.ch(sql)["stdout"].strip()

    def rows(self, sql):
        out = self.ch(sql, fmt="JSONEachRow")["stdout"]
        return [json.loads(line) for line in out.splitlines() if line.strip()]

    def flush(self):
        self.ch("SYSTEM FLUSH LOGS")

    def qmetrics(self, qids):
        self.flush()
        ids = ",".join(f"'{q}'" for q in qids)
        data = self.rows(f"""
            SELECT query_id, query_duration_ms AS ms, read_rows, read_bytes, written_rows,
                   memory_usage, result_rows,
                   ProfileEvents['SelectedMarks'] AS selected_marks,
                   ProfileEvents['SelectedParts'] AS selected_parts,
                   ProfileEvents['OSReadBytes'] AS os_read_bytes,
                   ProfileEvents['ExternalAggregationWritePart'] AS ext_agg_write_parts,
                   ProfileEvents['ExternalAggregationCompressedBytes'] AS ext_agg_bytes
            FROM system.query_log
            WHERE type = 'QueryFinish' AND query_id IN ({ids})""")
        return {d.pop("query_id"): d for d in data}

    def measured(self, sql, tag, repeat=1, drop_caches=False, fmt="Null"):
        """Run a SELECT `repeat` times; return per-run metrics, medians and ranges.

        The query condition cache (use_query_condition_cache, on by default since 25.x) would let
        repeated filters skip granules, so it is disabled for every measured query."""
        sql = self.with_setting(sql, "use_query_condition_cache = 0")
        runs = []
        for i in range(repeat):
            if drop_caches:
                self.ch("SYSTEM DROP MARK CACHE; SYSTEM DROP UNCOMPRESSED CACHE; SYSTEM DROP QUERY CACHE; "
                        "SYSTEM DROP QUERY CONDITION CACHE")
            qid = f"bench-{tag}-{i}-{secrets.token_hex(3)}"
            r = self.ch(sql, qid=qid, fmt=fmt)
            runs.append((qid, r))
        m = self.qmetrics([q for q, _ in runs])
        per = [dict(m.get(q, {}), wall_s=r["wall_s"], output=r["stdout"].strip()[:200]) for q, r in runs]
        def stat(key):
            vals = [int(p.get(key, 0)) for p in per]
            return {"median": statistics.median(vals), "min": min(vals), "max": max(vals)} if vals else None
        ms = [p.get("ms", 0) for p in per]
        return {"runs": per, "median_ms": statistics.median(ms) if ms else None,
                "memory": stat("memory_usage"), "marks": stat("selected_marks"), "read_bytes": stat("read_bytes")}

    @staticmethod
    def with_setting(sql, setting):
        """Append a setting to a single SELECT, merging with an existing SETTINGS clause."""
        if " SETTINGS " in sql:
            return sql + ", " + setting
        return sql + " SETTINGS " + setting

    # ---------- lifecycle ----------
    def start(self):
        if self.out.exists():
            raise BenchError(f"output folder exists, refusing to overwrite: {self.out}")
        existing = self.sh(["docker", "ps", "-a", "--format", "{{.Names}}"]).split()
        if self.name in existing:
            raise BenchError(f"container {self.name} already exists; choose a new --container")
        info = json.loads(self.sh(["docker", "info", "--format", "{{json .}}"]))
        self.result["host"] = {k: info.get(k) for k in
                               ("ServerVersion", "NCPU", "MemTotal", "OperatingSystem", "KernelVersion")}
        img = json.loads(self.sh(["docker", "image", "inspect", self.args.image]))[0]
        self.result["image"] = {"id": img["Id"], "repo_digests": img.get("RepoDigests")}
        pwd = secrets.token_hex(16)
        self._secret = pwd
        fd, env_name = tempfile.mkstemp(prefix="ch-bench-", suffix=".env")
        os.close(fd)  # Windows cannot delete a file that is still open
        env = Path(env_name)
        env.write_text(f"CLICKHOUSE_USER=bench\nCLICKHOUSE_PASSWORD={pwd}\n"
                       "CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT=1\n", encoding="utf-8")
        try:
            self._docker_run(env)
        finally:
            env.unlink(missing_ok=True)
        self._wait_ready()

    def _docker_run(self, env):
        self.sh(["docker", "run", "-d", "--name", self.name,
                 "--cpus", str(self.args.cpus), "--memory", self.args.memory,
                 "--memory-swap", self.args.memory,
                 "--ulimit", "nofile=262144:262144",
                 "--env-file", str(env), self.args.image])

    def _wait_ready(self):
        for _ in range(90):
            r = self.ch("SELECT 1", allow_error=True)
            if r["exit"] == 0:
                break
            time.sleep(1)
        else:
            raise BenchError("server not ready after 90 s")
        self.result["clickhouse_version"] = self.val("SELECT version()")
        self.ch(f"CREATE DATABASE {DB}")

    def save(self):
        self.result["finished_utc"] = dt.datetime.now(dt.timezone.utc).isoformat()
        text = json.dumps(self.result, ensure_ascii=False, indent=2)
        if getattr(self, "_secret", None):
            text = text.replace(self._secret, "***")
        self.out.mkdir(parents=True, exist_ok=False)
        (self.out / "result.json").write_text(text, encoding="utf-8", newline="\n")

    # ---------- experiments ----------
    def e0_hands_on(self):
        """Fundamentals section 11: part names, merge, 10M-row INSERT SELECT, EXPLAIN."""
        r = {}
        self.ch(f"""CREATE TABLE {DB}.events (
              tenant_id UInt32, event_time DateTime('UTC'), event_type LowCardinality(String),
              amount Decimal(18,2), payload String)
            ENGINE = MergeTree PARTITION BY toYYYYMM(event_time) ORDER BY (tenant_id, event_time)""")
        self.ch(f"""INSERT INTO {DB}.events VALUES
              (7,'2026-12-24 09:00:00','view',10,'a'),(7,'2026-12-24 09:01:00','buy',20,'b'),
              (9,'2026-12-24 09:02:00','view',30,'c')""")
        self.ch(f"""INSERT INTO {DB}.events VALUES
              (7,'2026-12-24 10:00:00','buy',40,'d'),(9,'2026-12-24 10:01:00','view',50,'e')""")
        parts_q = (f"SELECT name, part_type, rows, level, active FROM system.parts "
                   f"WHERE database='{DB}' AND table='events' ORDER BY name")
        r["parts_after_two_inserts"] = self.rows(parts_q)
        self.ch(f"OPTIMIZE TABLE {DB}.events FINAL")
        r["parts_after_optimize"] = self.rows(parts_q)
        qid = f"bench-e0-big-{secrets.token_hex(3)}"
        big = self.ch(f"""INSERT INTO {DB}.events
            SELECT number % 1000, toDateTime('2026-12-24 00:00:00','UTC') + intDiv(number, 1000),
                   'view', number % 100, repeat('x', 100) FROM numbers(10000000)""", qid=qid)
        self.flush()
        r["big_insert"] = {"wall_s": big["wall_s"], "new_parts_from_this_insert": self.rows(
            f"SELECT count() AS parts, sum(rows) AS total_rows, min(rows) AS min_part_rows, max(rows) AS max_part_rows "
            f"FROM system.part_log WHERE query_id='{qid}' AND event_type='NewPart'")[0]}
        r["active_parts_right_after"] = self.val(
            f"SELECT count() FROM system.parts WHERE database='{DB}' AND table='events' AND active")
        r["explain_tenant7"] = self.ch(
            f"EXPLAIN indexes = 1 SELECT sum(amount) FROM {DB}.events WHERE tenant_id = 7",
            fmt="TSVRaw")["stdout"]
        r["defaults"] = self.rows("SELECT name, value FROM system.merge_tree_settings WHERE name IN "
                                  "('index_granularity','index_granularity_bytes','min_bytes_for_wide_part',"
                                  "'parts_to_delay_insert','parts_to_throw_insert','old_parts_lifetime')")
        return r

    def e1_batch_size(self):
        """Same 200,000 rows inserted with different batch sizes."""
        total = 200_000
        out = {}
        for batch in (100, 1_000, 10_000, 200_000):
            t = f"b1_{batch}"
            self.ch(f"""CREATE TABLE {DB}.{t} (tenant_id UInt32, ts DateTime('UTC'), amount UInt32)
                        ENGINE = MergeTree ORDER BY (tenant_id, ts)""")
            start = self.val("SELECT now()")
            stmts = "\n".join(
                f"INSERT INTO {DB}.{t} SELECT number % 100, toDateTime('2026-12-24 00:00:00','UTC') + number, "
                f"number % 1000 FROM numbers({off}, {batch});"
                for off in range(0, total, batch))
            r = self.ch(stmts, timeout=1800)
            self.flush()
            lat = self.rows(f"""SELECT count() AS inserts, quantile(0.5)(query_duration_ms) AS p50_ms,
                    quantile(0.95)(query_duration_ms) AS p95_ms
                FROM system.query_log WHERE type='QueryFinish' AND query_kind='Insert'
                  AND has(tables, '{DB}.{t}') AND event_time >= '{start}'""")[0]
            out[str(batch)] = {
                "statements": total // batch, "wall_s": r["wall_s"],
                "rows_per_s": round(total / r["wall_s"]),
                "new_parts": int(self.val(f"SELECT count() FROM system.part_log WHERE database='{DB}' "
                                          f"AND table='{t}' AND event_type='NewPart'")),
                "active_parts_right_after": int(self.val(f"SELECT count() FROM system.parts WHERE "
                                                         f"database='{DB}' AND table='{t}' AND active")),
                "rows_check": int(self.val(f"SELECT count() FROM {DB}.{t}")),
                "insert_latency": lat}
        return out

    def e2_async(self):
        """8 parallel clients x 100 INSERTs of 10 rows: sync vs async wait=1 vs async wait=0."""
        modes = {"sync": ("async_insert=0", 8),
                 "async_wait1": ("async_insert=1, wait_for_async_insert=1", 8),
                 "async_wait0": ("async_insert=1, wait_for_async_insert=0", 8),
                 "async_wait1_one_client": ("async_insert=1, wait_for_async_insert=1", 1)}
        per_client, rows = 100, 10
        out = {}
        for mode, (settings, clients) in modes.items():
            t = f"b2_{mode}"
            self.ch(f"CREATE TABLE {DB}.{t} (c UInt32, i UInt32, v UInt32) ENGINE = MergeTree ORDER BY (c, i)")
            start = self.val("SELECT now()")

            def client(c):
                lines = []
                for i in range(per_client):
                    vals = ",".join(f"({c},{i},{k})" for k in range(rows))
                    lines.append(f"INSERT INTO {DB}.{t} SETTINGS {settings} VALUES {vals};")
                return self.ch("\n".join(lines), timeout=1800)["wall_s"]

            t0 = time.perf_counter()
            with concurrent.futures.ThreadPoolExecutor(clients) as ex:
                walls = list(ex.map(client, range(clients)))
            wall = time.perf_counter() - t0
            if mode == "async_wait0":
                time.sleep(2)
                self.ch("SYSTEM FLUSH ASYNC INSERT QUEUE")
            self.flush()
            lat = self.rows(f"""SELECT count() AS inserts, quantile(0.5)(query_duration_ms) AS p50_ms,
                    quantile(0.95)(query_duration_ms) AS p95_ms
                FROM system.query_log WHERE type='QueryFinish' AND query_kind='Insert'
                  AND has(tables, '{DB}.{t}') AND event_time >= '{start}'""")[0]
            out[mode] = {"insert_statements": clients * per_client, "rows_expected": clients * per_client * rows,
                         "rows_check": int(self.val(f"SELECT count() FROM {DB}.{t}")),
                         "wall_s_total": round(wall, 3), "client_wall_s": walls,
                         "new_parts": int(self.val(f"SELECT count() FROM system.part_log WHERE database='{DB}' "
                                                   f"AND table='{t}' AND event_type='NewPart'")),
                         "insert_latency": lat}
        return out

    def e3_key_order(self):
        """20M rows, 1000 tenants over 30 days; tenant-first vs time-first key."""
        out = {}
        gen = ("SELECT number % 1000 AS tenant_id, "
               "toDateTime('2026-12-01 00:00:00','UTC') + intDiv(number * 2592000, 20000000) AS ts, "
               "number % 1000 AS amount, concat('evt-', toString(number)) AS payload "
               "FROM numbers(20000000)")
        queries = {
            "one_tenant_one_day": "SELECT sum(amount) FROM {t} WHERE tenant_id = 7 "
                                  "AND ts >= '2026-12-10 00:00:00' AND ts < '2026-12-11 00:00:00'",
            "all_tenants_one_hour": "SELECT count(), sum(amount) FROM {t} "
                                    "WHERE ts >= '2026-12-10 10:00:00' AND ts < '2026-12-10 11:00:00'",
        }
        for key in ("tenant_first", "time_first"):
            t = f"{DB}.b3_{key}"
            order = "(tenant_id, ts)" if key == "tenant_first" else "(ts, tenant_id)"
            self.ch(f"CREATE TABLE {t} (tenant_id UInt32, ts DateTime('UTC'), amount UInt32, payload String) "
                    f"ENGINE = MergeTree ORDER BY {order}")
            self.ch(f"INSERT INTO {t} {gen}", timeout=1800)
            self.ch(f"OPTIMIZE TABLE {t} FINAL", timeout=1800)
            size = self.rows(f"SELECT count() AS parts, sum(marks) AS marks, sum(rows) AS rows, "
                             f"sum(data_compressed_bytes) AS compressed_bytes FROM system.parts "
                             f"WHERE database='{DB}' AND table='b3_{key}' AND active")[0]
            res = {"table": size}
            for qn, q in queries.items():
                sql = q.format(t=t)
                res[qn] = self.measured(sql, f"e3-{key}-{qn}", repeat=5, drop_caches=True, fmt="TSV")
                res[qn]["explain"] = self.ch("EXPLAIN indexes = 1 " + sql, fmt="TSVRaw")["stdout"]
            out[key] = res
        return out

    def e4_group_by(self):
        """30M input rows; GROUP BY with 1e3 / 1e6 / 1e7 groups; threads; forced spill."""
        base = "SELECT number % {n} AS k, sum(number) FROM numbers_mt(30000000) GROUP BY k"
        cases = [
            ("groups_1e3_t8", 1_000, "max_threads = 8"),
            ("groups_1e6_t8", 1_000_000, "max_threads = 8"),
            ("groups_1e7_t8", 10_000_000, "max_threads = 8"),
            ("groups_1e7_t2", 10_000_000, "max_threads = 2"),
            ("groups_1e7_t8_spill", 10_000_000,
             "max_threads = 8, max_bytes_before_external_group_by = 100000000, "
             "max_bytes_ratio_before_external_group_by = 0"),
        ]
        out = {}
        for name, n, settings in cases:
            out[name] = self.measured(base.format(n=n) + f" SETTINGS {settings}", f"e4-{name}", repeat=3)
        return out

    def e4b_threads_model(self):
        """Test the RAM-vs-threads model on MergeTree: same 30M rows / 10M keys,
        table A sorted by the key (each thread reads key-disjoint ranges),
        table B with keys spread randomly (each thread sees many keys)."""
        self.ch(f"CREATE TABLE {DB}.b4_sorted (k UInt64, v UInt64) ENGINE = MergeTree ORDER BY k")
        self.ch(f"CREATE TABLE {DB}.b4_spread (k UInt64, v UInt64) ENGINE = MergeTree ORDER BY tuple()")
        gen = "SELECT cityHash64(number) % 10000000 AS k, number AS v FROM numbers(30000000)"
        self.ch(f"INSERT INTO {DB}.b4_sorted {gen}", timeout=1800)
        self.ch(f"INSERT INTO {DB}.b4_spread {gen}", timeout=1800)
        self.ch(f"OPTIMIZE TABLE {DB}.b4_sorted FINAL", timeout=1800)
        self.ch(f"OPTIMIZE TABLE {DB}.b4_spread FINAL", timeout=1800)
        out = {"prediction": "sorted: low RAM, weak dependence on threads; spread: higher RAM, "
                             "grows with threads but well below 4x from 2 to 8 threads"}
        for t in ("sorted", "spread"):
            for th in (8, 2):
                out[f"{t}_t{th}"] = self.measured(
                    f"SELECT k, sum(v) FROM {DB}.b4_{t} GROUP BY k SETTINGS max_threads = {th}",
                    f"e4b-{t}-{th}", repeat=5)
        return out

    def e5_uniq(self):
        """20M rows, exactly 5,000,000 distinct values."""
        out = {"true_distinct": 5_000_000}
        for fn in ("uniq", "uniqCombined", "uniqHLL12", "uniqExact"):
            m = self.measured(f"SELECT {fn}(number % 5000000) FROM numbers_mt(20000000)",
                              f"e5-{fn}", repeat=3, fmt="TSV")
            est = int(m["runs"][0]["output"])
            m["estimate"] = est
            m["error_pct"] = round((est - 5_000_000) / 5_000_000 * 100, 3)
            out[fn] = m
        return out

    def e6_final(self):
        """ReplacingMergeTree, 2M ids: v1 all, v2 all, v3 for even ids; merges stopped."""
        t = f"{DB}.b6"
        self.ch(f"CREATE TABLE {t} (id UInt64, version UInt32, amount UInt64) "
                f"ENGINE = ReplacingMergeTree(version) ORDER BY id")
        self.ch(f"SYSTEM STOP MERGES {t}")
        self.ch(f"INSERT INTO {t} SELECT number, 1, number % 100 FROM numbers(2000000)")
        self.ch(f"INSERT INTO {t} SELECT number, 2, number % 100 + 1 FROM numbers(2000000)")
        self.ch(f"INSERT INTO {t} SELECT number * 2, 3, number * 2 % 100 + 2 FROM numbers(1000000)")
        expected = int(self.val("SELECT sum(if(number % 2 = 0, number % 100 + 2, number % 100 + 1)) "
                                "FROM numbers(2000000)"))
        q = {"plain": f"SELECT sum(amount) FROM {t}",
             "final": f"SELECT sum(amount) FROM {t} FINAL",
             "argmax": f"SELECT sum(a) FROM (SELECT argMax(amount, version) AS a FROM {t} GROUP BY id)"}
        out = {"expected_latest_sum": expected, "before_merge": {}, "after_merge": {}}
        out["parts_before"] = int(self.val(f"SELECT count() FROM system.parts WHERE database='{DB}' "
                                           f"AND table='b6' AND active"))
        for k, sql in q.items():
            out["before_merge"][k] = self.measured(sql, f"e6-before-{k}", repeat=3, fmt="TSV")
        self.ch(f"SYSTEM START MERGES {t}")
        self.ch(f"OPTIMIZE TABLE {t} FINAL", timeout=1800)
        out["parts_after"] = int(self.val(f"SELECT count() FROM system.parts WHERE database='{DB}' "
                                          f"AND table='b6' AND active"))
        for k, sql in q.items():
            out["after_merge"][k] = self.measured(sql, f"e6-after-{k}", repeat=3, fmt="TSV")
        return out

    def e7_bloom(self):
        """20M rows sorted by ts; bloom_filter on a unique trace_id and on a 10-value tag."""
        t = f"{DB}.b7"
        self.ch(f"""CREATE TABLE {t} (ts DateTime('UTC'), trace_id String, tag String,
                       INDEX idx_trace trace_id TYPE bloom_filter GRANULARITY 1,
                       INDEX idx_tag tag TYPE bloom_filter GRANULARITY 1)
                    ENGINE = MergeTree ORDER BY ts""")
        self.ch(f"""INSERT INTO {t} SELECT toDateTime('2026-12-01 00:00:00','UTC') + intDiv(number, 10),
                        hex(cityHash64(number)), concat('svc', toString(number % 10))
                    FROM numbers(20000000)""", timeout=1800)
        self.ch(f"OPTIMIZE TABLE {t} FINAL", timeout=1800)
        rare = self.val("SELECT hex(cityHash64(12345678))")
        out = {"table": self.rows(f"SELECT sum(marks) AS marks, sum(data_compressed_bytes) AS data_bytes "
                                  f"FROM system.parts WHERE database='{DB}' AND table='b7' AND active")[0],
               "index_sizes": self.rows(f"SELECT name, data_compressed_bytes FROM system.data_skipping_indices "
                                        f"WHERE database='{DB}' AND table='b7'")}
        for name, where in (("rare_trace_id", f"trace_id = '{rare}'"), ("common_tag", "tag = 'svc3'")):
            for idx in (1, 0):
                out[f"{name}_skip{idx}"] = self.measured(
                    f"SELECT count() FROM {t} WHERE {where} SETTINGS use_skip_indexes = {idx}",
                    f"e7-{name}-{idx}", repeat=3, drop_caches=True, fmt="TSV")
        return out

    def e8_null_as_default(self):
        """NULL into non-Nullable columns: matrix of format x type x input_format_null_as_default."""
        cases = [("JSONEachRow", "Int32", '{"c":null}'), ("JSONEachRow", "Float64", '{"c":null}'),
                 ("JSONEachRow", "Decimal(18,2)", '{"c":null}'), ("JSONEachRow", "String", '{"c":null}'),
                 ("JSONEachRow", "DateTime", '{"c":null}'), ("JSONEachRow", "Nullable(Int32)", '{"c":null}'),
                 ("CSV", "Int32", "\\\\N"), ("CSV", "String", "\\\\N")]
        matrix = []
        for fmt, typ, data in cases:
            for setting in (1, 0):
                sql = (f"SELECT c, toTypeName(c) FROM format({fmt}, 'c {typ}', '{data}') "
                       f"SETTINGS input_format_null_as_default = {setting}")
                r = self.ch(sql, allow_error=True)
                matrix.append({"format": fmt, "type": typ, "null_as_default": setting,
                               "result": r["stdout"].strip() if r["exit"] == 0 else None,
                               "error": None if r["exit"] == 0 else exc_line(r["stderr"])})
        # skip_unknown_fields: renamed field is silently dropped, column gets default
        self.ch(f"CREATE TABLE {DB}.b8 (id UInt32, amount Int32) ENGINE = MergeTree ORDER BY id")
        renamed = self.ch(f"INSERT INTO {DB}.b8 SELECT * FROM format(JSONEachRow, 'id UInt32, amount Int32', "
                          f"'{{\"id\":1,\"total_amount\":500}}')", allow_error=True)
        strict = self.ch(f"INSERT INTO {DB}.b8 SELECT * FROM format(JSONEachRow, 'id UInt32, amount Int32', "
                         f"'{{\"id\":2,\"total_amount\":500}}') SETTINGS input_format_skip_unknown_fields = 0",
                         allow_error=True)
        return {"null_matrix": matrix,
                "renamed_field_default": {"exit": renamed["exit"],
                                          "stored": self.rows(f"SELECT id, amount FROM {DB}.b8 ORDER BY id")},
                "renamed_field_skip_unknown_0": {"exit": strict["exit"],
                                                 "error": exc_line(strict["stderr"]) if strict["exit"] else None}}

    def e9_join(self):
        """JOIN 10k-row small table with 5M-row big table; build side and algorithms."""
        self.ch(f"CREATE TABLE {DB}.b9_big (k UInt64, v UInt64) ENGINE = MergeTree ORDER BY k")
        self.ch(f"CREATE TABLE {DB}.b9_small (k UInt64, name String) ENGINE = MergeTree ORDER BY k")
        self.ch(f"INSERT INTO {DB}.b9_big SELECT number, number % 1000 FROM numbers(5000000)")
        self.ch(f"INSERT INTO {DB}.b9_small SELECT number * 500, concat('n', toString(number)) FROM numbers(10000)")
        small_left = f"SELECT count() FROM {DB}.b9_small AS s JOIN {DB}.b9_big AS b ON s.k = b.k"
        big_both = (f"SELECT count() FROM {DB}.b9_big AS a JOIN "
                    f"(SELECT k, v FROM {DB}.b9_big) AS b ON a.k = b.k")
        cases = {
            "small_left_swap_false": small_left + " SETTINGS query_plan_join_swap_table = 'false', join_algorithm = 'hash'",
            "small_left_swap_auto": small_left + " SETTINGS query_plan_join_swap_table = 'auto', join_algorithm = 'hash'",
            "big_big_hash": big_both + " SETTINGS join_algorithm = 'hash'",
            "big_big_grace_100MB": big_both + " SETTINGS join_algorithm = 'grace_hash', max_bytes_in_join = 100000000",
        }
        return {k: self.measured(sql, f"e9-{k}", repeat=3, fmt="TSV") for k, sql in cases.items()}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", action="store_true", help="actually start a container and run")
    ap.add_argument("--output", required=True, help="new folder for result.json (must not exist)")
    ap.add_argument("--image", default=IMAGE)
    ap.add_argument("--container", default=f"knowledge-ch-bench-{dt.datetime.now():%Y%m%d-%H%M%S}")
    ap.add_argument("--cpus", type=float, default=8)
    ap.add_argument("--memory", default="8g")
    ap.add_argument("--only", default=",".join(ALL))
    args = ap.parse_args()
    if not args.run:
        print("Dry run: pass --run to start a new container and measure.")
        return 0
    b = Bench(args)
    funcs = {"E0": b.e0_hands_on, "E1": b.e1_batch_size, "E2": b.e2_async, "E3": b.e3_key_order,
             "E4": b.e4_group_by, "E4b": b.e4b_threads_model, "E5": b.e5_uniq, "E6": b.e6_final, "E7": b.e7_bloom,
             "E8": b.e8_null_as_default, "E9": b.e9_join}
    code = 0
    try:
        b.start()
        for e in [x.strip() for x in args.only.split(",") if x.strip()]:
            t0 = time.perf_counter()
            print(f"[{e}] running...", flush=True)
            try:
                b.result["experiments"][e] = {"status": "passed", "data": funcs[e]()}
            except Exception as exc:  # keep going; record failure honestly
                code = 1
                b.result["experiments"][e] = {"status": "failed", "error": str(exc)[:1000]}
            b.result["experiments"][e]["elapsed_s"] = round(time.perf_counter() - t0, 1)
            print(f"[{e}] {b.result['experiments'][e]['status']} in {b.result['experiments'][e]['elapsed_s']} s",
                  flush=True)
    except Exception as exc:
        code = 2
        b.result["errors"].append(str(exc)[:1000])
        print(f"fatal: {exc}", file=sys.stderr)
    finally:
        if b.out.exists():
            print(f"output exists, not saving: {b.out}", file=sys.stderr)
        else:
            b.save()
            print(f"saved {b.out / 'result.json'}")
        print(f"container kept: {b.name}  (remove: docker rm -f {b.name})")
    return code


if __name__ == "__main__":
    sys.exit(main())
