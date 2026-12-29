#!/usr/bin/env python3
"""SQL Server 2022 lab: small experiments that check claims made in docs/sqlserver.

Each run starts a NEW container (no published ports), with a random SA password that exists only
inside the container environment (passed through a temporary env file deleted right after start).
The container is REMOVED at the end (and on errors/interrupts, from the moment `docker run` succeeds)
unless --keep is given, so neither its data nor the password in its configuration outlives the run.
Results go to <output>/result.json with the password scrubbed. Per experiment: outputs, the SQL errors
seen, split into expected (the experiment provokes them on purpose) and unexpected, and `checks`: a
pass/fail verdict for each part of the claim that can be decided automatically (True = what the docs state was observed).

Before starting, free space is checked on the home drive and on every --docker-data path (the drive that
holds Docker Desktop's disk image, if it was moved off the system drive).

L17 also starts a short-lived eclipse-temurin container that shares the network namespace of the lab
container (still no published port), downloads mssql-jdbc from Maven Central (SHA-1 checked) into a temp
cache, and runs docs/sqlserver/labs/jdbc/ParamTypes.java; the password reaches it on stdin only.

Usage:
  python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/t02-lab-YYYY-MM-DD-rN [--only L1,L4]
  python docs/sqlserver/labs/run_lab.py            # dry run: list experiments, touch nothing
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

IMAGE = "mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04"
SQLCMD = "/opt/mssql-tools18/bin/sqlcmd"
JAVA_IMAGE = "eclipse-temurin:21-jdk"
JDBC_VERSION = "12.10.2.jre11"


def sh(args, **kw):
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)


class Lab:
    def __init__(self, container, password=None):
        self.c = container
        self.pw = password       # only for L17, which hands it to Java on stdin; never written out
        self.errors = []          # "Msg ..." lines seen during the current experiment

    def _note(self, out):
        self.errors += [l.strip() for l in out.splitlines() if l.startswith("Msg ")]
        return out

    def sql(self, text, db="master", timeout=600):
        """Run a batch through sqlcmd inside the container; password read from the container env."""
        cmd = (f'{SQLCMD} -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -d {db} -W -s "|" -w 4000 -I '
               f'-i /dev/stdin')
        r = sh(["docker", "exec", "-i", self.c, "bash", "-c", cmd], input=text, timeout=timeout)
        return self._note((r.stdout + r.stderr).strip())

    def xml(self, text, db="master", timeout=600):
        """Like sql() but keeps long XML columns (showplan) intact: -y 0, no -W."""
        cmd = f'{SQLCMD} -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -d {db} -y 0 -I -i /dev/stdin'
        r = sh(["docker", "exec", "-i", self.c, "bash", "-c", cmd], input=text, timeout=timeout)
        return self._note(r.stdout + r.stderr)

    def sql_bg(self, text, db="master"):
        cmd = f'{SQLCMD} -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -d {db} -W -s "|" -I -i /dev/stdin'
        p = subprocess.Popen(["docker", "exec", "-i", self.c, "bash", "-c", cmd], stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
        p.stdin.write(text)
        p.stdin.close()
        return p


def reads(out, table):
    """Logical reads for a table from SET STATISTICS IO output (sum over lines)."""
    vals = re.findall(rf"Table '{table}'\. Scan count (\d+), logical reads (\d+)", out)
    return [{"scan_count": int(s), "logical_reads": int(l)} for s, l in vals]


def plan_estimates(plan):
    """EstimateRows of every RelOp, in document order."""
    return re.findall(r'<RelOp [^>]*?EstimateRows="([\d.Ee+-]+)"', plan)


def plan_actuals(plan):
    """ActualRows per thread entry of the runtime information, in document order."""
    return re.findall(r'ActualRows="(\d+)"', plan)


def plan_ops(plan):
    return sorted(set(re.findall(r'PhysicalOp="([^"]+)"', plan)))


def uses_index(plan, index):
    """True if a seek/scan operator reads the given index. Only <IndexScan> objects count: the plan also lists
    filtered indexes it could NOT use because of parameterization under <UnmatchedIndexes>."""
    return bool(re.search(rf'<IndexScan\b[^>]*>(?:(?!</IndexScan>)[\s\S])*?<Object [^>]*Index="\[{re.escape(index)}\]"', plan))


def partition_info(plan):
    """(ActualPartitionCount values, (start, end) ranges of PartitionsAccessed)."""
    return (re.findall(r'ActualPartitionCount="(\d+)"', plan),
            re.findall(r'<PartitionRange Start="(\d+)" End="(\d+)"', plan))


def vlf_sizes(out):
    """{vlf_size_mb rounded to 0.1: count} from the 'vlf_size_mb|n' result set of L3."""
    sizes, on = {}, False
    for line in out.splitlines():
        if line.startswith("vlf_size_mb|"):
            on = True
            continue
        m = re.match(r"^([\d.]+)\|(\d+)$", line) if on else None
        if m:
            sizes[round(float(m.group(1)), 1)] = sizes.get(round(float(m.group(1)), 1), 0) + int(m.group(2))
        elif on and line and not line.startswith("-"):
            on = False
    return sizes


def msg_numbers(lines):
    return [int(m.group(1)) for l in lines for m in [re.match(r"Msg (\d+)", l)] if m]


def split_errors(lines, expected):
    """(expected, unexpected) error lines, by Msg number."""
    exp = set(expected or ())
    return ([l for l in lines if msg_numbers([l])[0] in exp], [l for l in lines if msg_numbers([l])[0] not in exp])


def free_space_problems(paths, min_gb):
    out = []
    for p in paths:
        free = shutil.disk_usage(p).free / 2**30
        if free < min_gb:
            out.append(f"only {free:.1f} GB free at {p}; need {min_gb} GB")
    return out


def scrub(obj, secret):
    s = json.dumps(obj, ensure_ascii=False)
    return json.loads(s.replace(secret, "***")) if secret else obj


# ---------------------------------------------------------------- experiments
def L0(lab):
    out = lab.sql("""SET NOCOUNT ON;
SELECT @@VERSION;
SELECT SERVERPROPERTY('ProductVersion') AS v, SERVERPROPERTY('ProductUpdateLevel') AS cu, SERVERPROPERTY('Edition') AS ed;
SELECT name, recovery_model_desc FROM sys.databases WHERE name = 'model';
SELECT instant_file_initialization_enabled FROM sys.dm_server_services;
SELECT cpu_count, scheduler_count, physical_memory_kb/1024 AS mem_mb FROM sys.dm_os_sys_info;
SELECT name, value_in_use FROM sys.configurations WHERE name IN ('max server memory (MB)','cost threshold for parallelism','max degree of parallelism','blocked process threshold (s)');""")
    return {"claim": "Environment and defaults: version, model recovery model, IFI, CPU/memory, key sp_configure defaults", "output": out}


def L1(lab):
    lab.sql("""CREATE DATABASE LabL1; ALTER DATABASE LabL1 SET RECOVERY SIMPLE;""")
    load = lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.Orders (OrderID BIGINT NOT NULL PRIMARY KEY, TenantID INT NOT NULL, Amount DECIMAL(18,2) NOT NULL, Status VARCHAR(20) NOT NULL);
WITH n AS (SELECT TOP (2000000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS i FROM sys.all_objects a CROSS JOIN sys.all_objects b CROSS JOIN sys.all_objects c)
INSERT dbo.Orders WITH (TABLOCK) SELECT i, i % 1000, 100, CASE WHEN i % 100 = 0 THEN 'PENDING' ELSE 'PAID' END FROM n;
SELECT COUNT(*) FROM dbo.Orders;""", db="LabL1")
    levels = lab.sql("""SET NOCOUNT ON;
SELECT index_level, page_count, record_count FROM sys.dm_db_index_physical_stats(DB_ID(), OBJECT_ID('dbo.Orders'), 1, NULL, 'DETAILED') ORDER BY index_level;
SELECT index_level, page_count FROM sys.dm_db_index_physical_stats(DB_ID(), OBJECT_ID('dbo.Orders'), 1, NULL, 'DETAILED') WHERE index_level > 0;""", db="LabL1")
    io = lab.sql("""SET NOCOUNT ON; DBCC DROPCLEANBUFFERS;
SET STATISTICS IO ON;
SELECT Amount FROM dbo.Orders WHERE OrderID = 42;
SELECT SUM(Amount) FROM dbo.Orders WHERE TenantID = 7;
SET STATISTICS IO OFF;""", db="LabL1")
    return {"claim": "Seek reads ~depth of B-tree (3-4 pages); scan reads all leaf pages; ~150-250 rows/leaf page",
            "load": load[-200:], "levels": levels, "io_raw": io,
            "seek": reads(io, "Orders")[:1], "scan": reads(io, "Orders")[1:2]}


def L2(lab):
    out = lab.sql("""SET NOCOUNT ON;
CREATE DATABASE LabL2;
SELECT name, recovery_model_desc, is_read_committed_snapshot_on, snapshot_isolation_state_desc, is_query_store_on,
       target_recovery_time_in_seconds, is_accelerated_database_recovery_on, compatibility_level, page_verify_option_desc
FROM sys.databases WHERE name = 'LabL2';
SELECT actual_state_desc, desired_state_desc, query_capture_mode_desc, max_storage_size_mb, size_based_cleanup_mode_desc
FROM LabL2.sys.database_query_store_options;
SELECT name, type_desc, size*8/1024 AS size_mb, growth*8/1024 AS growth_mb, is_percent_growth FROM LabL2.sys.database_files;""")
    return {"claim": "New database defaults on 2022: recovery model from model, RCSI off, Query Store on (READ_WRITE), ADR off, indirect checkpoint target, autogrowth 64 MB", "output": out}


def L3(lab):
    out = lab.sql("""SET NOCOUNT ON;
CREATE DATABASE LabL3 ON (NAME = LabL3, FILENAME = '/var/opt/mssql/data/LabL3.mdf', SIZE = 64MB)
LOG ON (NAME = LabL3_log, FILENAME = '/var/opt/mssql/data/LabL3_log.ldf', SIZE = 8MB, FILEGROWTH = 64MB);
ALTER DATABASE LabL3 SET RECOVERY FULL;
BACKUP DATABASE LabL3 TO DISK = '/var/opt/mssql/data/LabL3_full.bak' WITH INIT;
SELECT 'before' AS phase, COUNT(*) AS vlfs, SUM(vlf_size_mb) AS log_mb FROM sys.dm_db_log_info(DB_ID('LabL3'));""")
    lab.sql("""SET NOCOUNT ON; CREATE TABLE dbo.Pad (id INT IDENTITY PRIMARY KEY, x CHAR(4000) NOT NULL DEFAULT 'x');
DECLARE @i INT = 0; WHILE @i < 60 BEGIN INSERT dbo.Pad DEFAULT VALUES; INSERT dbo.Pad DEFAULT VALUES; INSERT dbo.Pad DEFAULT VALUES; INSERT dbo.Pad DEFAULT VALUES; INSERT dbo.Pad DEFAULT VALUES; SET @i += 1; END;
INSERT dbo.Pad (x) SELECT TOP (40000) 'y' FROM sys.all_objects a CROSS JOIN sys.all_objects b;""", db="LabL3", timeout=900)
    after = lab.sql("""SET NOCOUNT ON;
SELECT 'after' AS phase, COUNT(*) AS vlfs, SUM(vlf_size_mb) AS log_mb FROM sys.dm_db_log_info(DB_ID('LabL3'));
SELECT vlf_size_mb, COUNT(*) AS n FROM sys.dm_db_log_info(DB_ID('LabL3')) GROUP BY vlf_size_mb ORDER BY vlf_size_mb;
SELECT name, log_reuse_wait_desc FROM sys.databases WHERE name = 'LabL3';""")
    errlog = lab.sql("""SET NOCOUNT ON; EXEC sys.sp_readerrorlog 0, 1, N'Instant File Initialization';""")
    return {"claim": "Learn: on 2022 a log growth <= 64 MB creates 1 VLF. Docs (architecture 7.2) report what this build does: each 64 MB autogrowth adds 4 VLFs of 16 MB. FULL after the first full backup and without log backups -> log_reuse_wait LOG_BACKUP",
            "before": out, "after": after, "errorlog_ifi": errlog,
            "checks": {"log_reuse_wait_is_LOG_BACKUP": "LOG_BACKUP" in after,
                       "growth_64MB_made_4_vlfs_of_16MB": vlf_sizes(after).get(16.0, 0) % 4 == 0 and vlf_sizes(after).get(16.0, 0) > 0,
                       "learn_rule_1_vlf_per_64MB_growth_not_reproduced": 64.0 not in vlf_sizes(after)}}


def L4(lab):
    lab.sql("CREATE DATABASE LabL4; ALTER DATABASE LabL4 SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON; CREATE TABLE dbo.T (id INT NOT NULL PRIMARY KEY, v INT NOT NULL);
INSERT dbo.T SELECT TOP (20000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)), 0 FROM sys.all_objects a CROSS JOIN sys.all_objects b;""", db="LabL4")
    res = {}
    for n in (4000, 6000):
        res[str(n)] = lab.sql(f"""SET NOCOUNT ON;
BEGIN TRAN;
UPDATE dbo.T WITH (ROWLOCK) SET v = v + 1 WHERE id <= {n};
SELECT resource_type, request_mode, COUNT(*) AS locks FROM sys.dm_tran_locks
WHERE request_session_id = @@SPID AND resource_database_id = DB_ID() GROUP BY resource_type, request_mode ORDER BY resource_type;
ROLLBACK;""", db="LabL4")
    return {"claim": "Escalation is checked every 1,250 new locks and needs >= 5,000 locks on one table reference (Learn); measure where it actually happens", "results": res}


def L5(lab):
    lab.sql("CREATE DATABASE LabL5; ALTER DATABASE LabL5 SET RECOVERY SIMPLE;")
    lab.sql("SET NOCOUNT ON; CREATE TABLE dbo.Orders (OrderID INT PRIMARY KEY, Amount INT); INSERT dbo.Orders VALUES (42, 100);", db="LabL5")
    res = {}
    for mode in ("READ_COMMITTED", "RCSI"):
        if mode == "RCSI":
            lab.sql("ALTER DATABASE LabL5 SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;")
        writer = lab.sql_bg("SET NOCOUNT ON; BEGIN TRAN; UPDATE dbo.Orders SET Amount = 120 WHERE OrderID = 42; WAITFOR DELAY '00:00:06'; COMMIT;", db="LabL5")
        time.sleep(2)
        t0 = time.time()
        during = lab.sql("SET NOCOUNT ON; SET LOCK_TIMEOUT 2000; SELECT Amount AS during_write FROM dbo.Orders WHERE OrderID = 42;", db="LabL5")
        dt = round(time.time() - t0, 2)
        writer.wait(timeout=60)
        after = lab.sql("SET NOCOUNT ON; SELECT Amount AS after_commit FROM dbo.Orders WHERE OrderID = 42;", db="LabL5")
        lab.sql("SET NOCOUNT ON; UPDATE dbo.Orders SET Amount = 100 WHERE OrderID = 42;", db="LabL5")
        res[mode] = {"during": during, "reader_seconds": dt, "after": after}
    return {"expected_errors": [1222], "claim": "READ COMMITTED reader waits for the writer (LOCK_TIMEOUT 2 s -> error 1222); RCSI reader returns the last committed value (100) without waiting", "results": res}


def L6(lab):
    res = {}
    for coll in ("SQL_Latin1_General_CP1_CI_AS", "Latin1_General_CI_AS"):
        db = "LabL6_" + ("sql" if coll.startswith("SQL") else "win")
        lab.sql(f"CREATE DATABASE {db} COLLATE {coll}; ALTER DATABASE {db} SET RECOVERY SIMPLE;")
        lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.Customers (CustomerID INT IDENTITY PRIMARY KEY, Code VARCHAR(20) NOT NULL, Name VARCHAR(100) NOT NULL DEFAULT 'n');
INSERT dbo.Customers (Code) SELECT TOP (500000) 'C' + RIGHT('0000000' + CAST(ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS VARCHAR(10)), 7)
FROM sys.all_objects a CROSS JOIN sys.all_objects b;
CREATE INDEX IX_Code ON dbo.Customers (Code);""", db=db)
        out = lab.sql("""SET NOCOUNT ON; SET STATISTICS IO ON;
EXEC sp_executesql N'SELECT CustomerID FROM dbo.Customers WHERE Code = @c', N'@c VARCHAR(20)', @c = 'C0004242';
EXEC sp_executesql N'SELECT CustomerID FROM dbo.Customers WHERE Code = @c', N'@c NVARCHAR(4000)', @c = N'C0004242';
SET STATISTICS IO OFF;""", db=db)
        plan = lab.xml("""SET NOCOUNT ON; SET STATISTICS XML ON;
EXEC sp_executesql N'SELECT CustomerID FROM dbo.Customers WHERE Code = @c', N'@c NVARCHAR(4000)', @c = N'C0004242';
SET STATISTICS XML OFF;""", db=db)
        ops = plan_ops(plan)
        res[coll] = {"varchar_param": reads(out, "Customers")[:1], "nvarchar_param": reads(out, "Customers")[1:2],
                     "nvarchar_plan_ops": ops, "convert_implicit": "CONVERT_IMPLICIT" in plan}
    return {"claim": "NVARCHAR parameter vs VARCHAR column: with a SQL collation the index seek is lost (scan); with a Windows collation the engine can still seek (range via conversion), at a higher cost", "results": res}


def L7(lab):
    lab.sql("CREATE DATABASE LabL7; ALTER DATABASE LabL7 SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON;
CREATE PARTITION FUNCTION PF (DATE) AS RANGE RIGHT FOR VALUES ('2026-02-01','2026-03-01','2026-04-01','2026-05-01','2026-06-01','2026-07-01','2026-08-01','2026-09-01','2026-10-01','2026-11-01','2026-12-01');
CREATE PARTITION SCHEME PS AS PARTITION PF ALL TO ([PRIMARY]);
CREATE TABLE dbo.Ev (EvDate DATE NOT NULL, Id INT NOT NULL, Pad CHAR(200) NOT NULL DEFAULT 'p', CONSTRAINT PK_Ev PRIMARY KEY (EvDate, Id)) ON PS (EvDate);
INSERT dbo.Ev (EvDate, Id) SELECT DATEADD(DAY, n % 365, '2026-01-01'), n FROM (SELECT TOP (365000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS n FROM sys.all_objects a CROSS JOIN sys.all_objects b) x;""", db="LabL7")
    q = lab.sql("""SET NOCOUNT ON; SET STATISTICS IO ON;
SELECT COUNT(*) FROM dbo.Ev WHERE EvDate >= '2026-07-01' AND EvDate < '2026-08-01';
DECLARE @f DATE = '2026-07-01', @t DATE = '2026-08-01';
SELECT COUNT(*) FROM dbo.Ev WHERE EvDate >= @f AND EvDate < @t;
EXEC sp_executesql N'SELECT COUNT(*) FROM dbo.Ev WHERE EvDate >= @f AND EvDate < @t', N'@f DATE, @t DATE', '2026-07-01', '2026-08-01';
SELECT COUNT(*) FROM dbo.Ev WHERE YEAR(EvDate) = 2026 AND MONTH(EvDate) = 7;
SET STATISTICS IO OFF;""", db="LabL7")
    plan = lab.xml("""SET NOCOUNT ON; SET STATISTICS XML ON;
DECLARE @f DATE = '2026-07-01', @t DATE = '2026-08-01';
SELECT COUNT(*) FROM dbo.Ev WHERE EvDate >= @f AND EvDate < @t;
SET STATISTICS XML OFF;""", db="LabL7")
    actual, counts = partition_info(plan)
    log = lab.sql("""SET NOCOUNT ON;
BEGIN TRAN; DELETE FROM dbo.Ev WHERE EvDate >= '2026-03-01' AND EvDate < '2026-04-01';
SELECT 'delete' AS op, database_transaction_log_bytes_used/1024 AS log_kb FROM sys.dm_tran_database_transactions WHERE database_id = DB_ID() AND transaction_id = CURRENT_TRANSACTION_ID(); ROLLBACK;
BEGIN TRAN; TRUNCATE TABLE dbo.Ev WITH (PARTITIONS (3));
SELECT 'truncate' AS op, database_transaction_log_bytes_used/1024 AS log_kb FROM sys.dm_tran_database_transactions WHERE database_id = DB_ID() AND transaction_id = CURRENT_TRANSACTION_ID(); ROLLBACK;""", db="LabL7")
    return {"claim": "Partition elimination works with literals AND with variables/parameters (dynamic elimination); a function on the column (YEAR/MONTH) touches all partitions; TRUNCATE ... WITH (PARTITIONS) logs far less than DELETE",
            "io_raw": q, "reads": reads(q, "Ev"), "variable_plan_actual_partition_count": actual, "variable_plan_ranges": counts, "log": log}


def L8(lab):
    lab.sql("CREATE DATABASE LabL8; ALTER DATABASE LabL8 SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.Ev (Id INT IDENTITY PRIMARY KEY, EvTime DATETIME2(0) NOT NULL);
INSERT dbo.Ev (EvTime) SELECT TOP (1000000) DATEADD(SECOND, ROW_NUMBER() OVER (ORDER BY (SELECT 1)) * 30, '2026-01-01') FROM sys.all_objects a CROSS JOIN sys.all_objects b;
CREATE INDEX IX_EvTime ON dbo.Ev (EvTime);
UPDATE STATISTICS dbo.Ev IX_EvTime WITH FULLSCAN;
INSERT dbo.Ev (EvTime) SELECT TOP (50000) DATEADD(SECOND, ROW_NUMBER() OVER (ORDER BY (SELECT 1)), '2027-01-01') FROM sys.all_objects a CROSS JOIN sys.all_objects b;""", db="LabL8")
    hist = lab.sql("SET NOCOUNT ON; SELECT TOP (1) range_high_key FROM sys.dm_db_stats_histogram(OBJECT_ID('dbo.Ev'), (SELECT stats_id FROM sys.stats WHERE name = 'IX_EvTime')) ORDER BY step_number DESC; SELECT rows, modification_counter FROM sys.dm_db_stats_properties(OBJECT_ID('dbo.Ev'), (SELECT stats_id FROM sys.stats WHERE name = 'IX_EvTime'));", db="LabL8")
    res = {}
    stats_q = "SET NOCOUNT ON; SELECT CONVERT(VARCHAR(23), last_updated, 126) AS last_updated, rows, rows_sampled, modification_counter FROM sys.dm_db_stats_properties(OBJECT_ID('dbo.Ev'), (SELECT stats_id FROM sys.stats WHERE name = 'IX_EvTime'));"
    for auto in ("OFF", "ON"):
      for lvl in (110, 160):
        lab.sql(f"ALTER DATABASE LabL8 SET AUTO_UPDATE_STATISTICS {auto}; ALTER DATABASE LabL8 SET COMPATIBILITY_LEVEL = {lvl};")
        lab.sql("UPDATE STATISTICS dbo.Ev IX_EvTime WITH FULLSCAN; DELETE dbo.Ev WHERE EvTime >= '2027-01-01'; UPDATE STATISTICS dbo.Ev IX_EvTime WITH FULLSCAN; INSERT dbo.Ev (EvTime) SELECT TOP (50000) DATEADD(SECOND, ROW_NUMBER() OVER (ORDER BY (SELECT 1)), '2027-01-01') FROM sys.all_objects a CROSS JOIN sys.all_objects b;", db="LabL8")
        before = lab.sql(stats_q, db="LabL8")
        plan = lab.xml("""SET NOCOUNT ON; SET STATISTICS XML ON;
SELECT COUNT(*) FROM dbo.Ev WHERE EvTime >= '2027-01-01' OPTION (RECOMPILE);
SET STATISTICS XML OFF;""", db="LabL8")
        est = plan_estimates(plan)
        act = plan_actuals(plan)
        res[f"auto_update_{auto}_compat_{lvl}"] = {"estimate_rows_all_ops": est[:6], "actual_rows_all_ops": act[:6],
            "ce_version": re.findall(r'CardinalityEstimationModelVersion="(\d+)"', plan),
            "stats_before_query": before, "stats_after_query": lab.sql(stats_q, db="LabL8")}
    return {"claim": "Ascending key: rows newer than the last histogram step. Separate the CE model from auto-update of statistics (compat >= 130 lowers the threshold): run with AUTO_UPDATE_STATISTICS OFF and ON, record last_updated, rows and rows_sampled before and after", "histogram_last_step_and_mods": hist, "results": res}


def L9(lab):
    lab.sql("CREATE DATABASE LabL9; ALTER DATABASE LabL9 SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.Orders (OrderID INT IDENTITY PRIMARY KEY, Status VARCHAR(20) NOT NULL, TenantID INT NOT NULL, Pad CHAR(100) NOT NULL DEFAULT 'p');
INSERT dbo.Orders (Status, TenantID) SELECT TOP (500000) CASE WHEN ROW_NUMBER() OVER (ORDER BY (SELECT 1)) % 200 = 0 THEN 'PENDING' ELSE 'PAID' END, 1 FROM sys.all_objects a CROSS JOIN sys.all_objects b;
CREATE INDEX IX_Pending ON dbo.Orders (TenantID) INCLUDE (Status) WHERE Status = 'PENDING';""", db="LabL9")
    out = {}
    for label, q in (("literal", "SELECT COUNT(*) FROM dbo.Orders WHERE Status = 'PENDING' AND TenantID = 1;"),
                     ("parameter", "EXEC sp_executesql N'SELECT COUNT(*) FROM dbo.Orders WHERE Status = @s AND TenantID = 1', N'@s VARCHAR(20)', 'PENDING';"),
                     ("parameter_recompile", "EXEC sp_executesql N'SELECT COUNT(*) FROM dbo.Orders WHERE Status = @s AND TenantID = 1 OPTION (RECOMPILE)', N'@s VARCHAR(20)', 'PENDING';")):
        plan = lab.xml(f"SET NOCOUNT ON; SET STATISTICS XML ON; {q} SET STATISTICS XML OFF;", db="LabL9")
        io = lab.sql(f"SET NOCOUNT ON; SET STATISTICS IO ON; {q} SET STATISTICS IO OFF;", db="LabL9")
        out[label] = {"reads": reads(io, "Orders"), "relop_on_IX_Pending": uses_index(plan, "IX_Pending")}
    return {"claim": "A filtered index is used for a literal predicate, not for a parameter in a cached plan, and is used again with OPTION (RECOMPILE); judged by logical reads (plan operator check is secondary)", "results": out,
            "checks": {"literal_uses_filtered_index": out["literal"]["relop_on_IX_Pending"],
                       "parameter_does_not": not out["parameter"]["relop_on_IX_Pending"],
                       "recompile_uses_it": out["parameter_recompile"]["relop_on_IX_Pending"]}}


def L10(lab):
    lab.sql("CREATE DATABASE LabL10; ALTER DATABASE LabL10 SET RECOVERY SIMPLE;")
    lab.sql("SET NOCOUNT ON; CREATE TABLE dbo.A (id INT PRIMARY KEY, v INT); CREATE TABLE dbo.B (id INT PRIMARY KEY, v INT); INSERT dbo.A VALUES (1,0); INSERT dbo.B VALUES (1,0);", db="LabL10")
    t0 = time.time()
    s1 = lab.sql_bg("SET NOCOUNT ON; BEGIN TRAN; UPDATE dbo.A SET v = 1 WHERE id = 1; WAITFOR DELAY '00:00:02'; UPDATE dbo.B SET v = 1 WHERE id = 1; COMMIT; SELECT 's1 done' AS r;", db="LabL10")
    time.sleep(0.5)
    s2 = lab.sql_bg("SET NOCOUNT ON; BEGIN TRAN; UPDATE dbo.B SET v = 2 WHERE id = 1; WAITFOR DELAY '00:00:02'; UPDATE dbo.A SET v = 2 WHERE id = 1; COMMIT; SELECT 's2 done' AS r;", db="LabL10")
    o1 = s1.stdout.read(); s1.wait(timeout=60); t1 = time.time() - t0
    o2 = s2.stdout.read(); s2.wait(timeout=60); t2 = time.time() - t0
    return {"expected_errors": [1205], "claim": "Deadlock detected by the lock monitor (default interval 5 s); victim gets error 1205; total stall ~ a few seconds",
            "session1": o1.strip(), "session2": o2.strip(), "elapsed_s": [round(t1, 2), round(t2, 2)],
            "note": "Both sessions wait 2 s before the crossing update; time beyond ~2.5 s is detection latency"}


def L3b(lab):
    """VLFs created per log growth, by growth size and current log size (manual growth, no backups involved)."""
    lab.sql("""CREATE DATABASE LabL3b ON (NAME = d, FILENAME = '/var/opt/mssql/data/LabL3b.mdf', SIZE = 64MB)
LOG ON (NAME = l, FILENAME = '/var/opt/mssql/data/LabL3b_log.ldf', SIZE = 8MB, FILEGROWTH = 64MB);
ALTER DATABASE LabL3b SET RECOVERY SIMPLE;""")
    steps = []
    def vlfs():
        out = lab.sql("SET NOCOUNT ON; SELECT COUNT(*) AS n, CAST(SUM(vlf_size_mb) AS INT) AS mb FROM sys.dm_db_log_info(DB_ID('LabL3b'));")
        n, mb = re.findall(r"^(\d+)\|(\d+)$", out, re.M)[0]
        return int(n), int(mb)
    prev = vlfs(); steps.append({"step": "create 8 MB", "vlfs": prev[0], "log_mb": prev[1]})
    for target, label in ((72, "+64 MB on 8 MB log"), (104, "+32 MB"), (168, "+64 MB on 104 MB log"), (1192, "+1024 MB"),
                          (1256, "+64 MB on 1192 MB log (< 1/8)"), (1320, "+64 MB again")):
        lab.sql(f"ALTER DATABASE LabL3b MODIFY FILE (NAME = l, SIZE = {target}MB);")
        cur = vlfs()
        sizes = lab.sql("SET NOCOUNT ON; SELECT TOP (20) vlf_size_mb FROM sys.dm_db_log_info(DB_ID('LabL3b')) ORDER BY vlf_begin_offset DESC;")
        steps.append({"step": label, "new_vlfs": cur[0] - prev[0], "vlfs": cur[0], "log_mb": cur[1],
                      "last_vlf_sizes_mb": re.findall(r"^([\d.]+)$", sizes, re.M)[: cur[0] - prev[0]]})
        prev = cur
    return {"claim": "Learn: since SQL Server 2022, a growth <= 64 MB creates one VLF; otherwise 2014+ rule (growth < 1/8 of log -> 1 VLF; else <64MB 4, 64MB-1GB 8, >1GB 16)", "steps": steps}


def L4b(lab):
    """Lock escalation threshold, with and without ROWLOCK, read from index operational stats."""
    lab.sql("CREATE DATABASE LabL4b; ALTER DATABASE LabL4b SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON; CREATE TABLE dbo.T (id INT NOT NULL PRIMARY KEY, v INT NOT NULL);
INSERT dbo.T SELECT TOP (50000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)), 0 FROM sys.all_objects a CROSS JOIN sys.all_objects b;""", db="LabL4b")
    res = []
    cases = [("", 4000), ("", 6000), ("", 20000), ("WITH (ROWLOCK)", 6000), ("WITH (ROWLOCK)", 20000)]
    cases += [("", k) for k in (6200, 6249, 6250, 6300, 7000, 7500, 8000, 10000, 12500)]
    for hint, n in cases:
        out = lab.sql(f"""SET NOCOUNT ON;
DECLARE @a BIGINT, @b BIGINT;
SELECT @a = SUM(index_lock_promotion_count) FROM sys.dm_db_index_operational_stats(DB_ID(), OBJECT_ID('dbo.T'), NULL, NULL);
BEGIN TRAN;
UPDATE dbo.T {hint} SET v = v + 1 WHERE id <= {n};
SELECT resource_type + ':' + request_mode AS lk, COUNT(*) AS locks FROM sys.dm_tran_locks
WHERE request_session_id = @@SPID AND resource_database_id = DB_ID() AND resource_type IN ('OBJECT','PAGE','KEY')
GROUP BY resource_type, request_mode;
ROLLBACK;
SELECT @b = SUM(index_lock_promotion_count) FROM sys.dm_db_index_operational_stats(DB_ID(), OBJECT_ID('dbo.T'), NULL, NULL);
SELECT @b - @a AS escalations;""", db="LabL4b")
        res.append({"hint": hint or "none", "rows": n, "output": out})
    return {"claim": "Escalation is checked every 1,250 new locks and needs >= 5,000 locks held by one statement on one table reference (Learn); find the row count where it happens", "results": res}


def L11(lab):
    """T-SQL behaviours: RANGE vs ROWS worktable, temporal ValidFrom, || operator, GENERATE_SERIES compat, NOT IN with NULL."""
    lab.sql("CREATE DATABASE LabL11; ALTER DATABASE LabL11 SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.S (Id INT IDENTITY PRIMARY KEY, D DATE NOT NULL, Amount INT NOT NULL);
INSERT dbo.S (D, Amount) SELECT TOP (200000) DATEADD(DAY, ROW_NUMBER() OVER (ORDER BY (SELECT 1)) % 500, '2026-01-01'), 1
FROM sys.all_objects a CROSS JOIN sys.all_objects b;
CREATE INDEX IX_D ON dbo.S (D) INCLUDE (Amount);""", db="LabL11")
    frames = lab.sql("""SET NOCOUNT ON; SET STATISTICS IO ON;
SELECT MAX(r) FROM (SELECT SUM(Amount) OVER (ORDER BY D) AS r FROM dbo.S) x;
SELECT MAX(r) FROM (SELECT SUM(Amount) OVER (ORDER BY D ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS r FROM dbo.S) x;
SET STATISTICS IO OFF;
SELECT TOP (3) D, SUM(Amount) OVER (ORDER BY D) AS range_default, SUM(Amount) OVER (ORDER BY D ROWS UNBOUNDED PRECEDING) AS rows_frame FROM dbo.S ORDER BY D, Id;""", db="LabL11")
    temporal = lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.P (Id INT PRIMARY KEY, Price INT NOT NULL,
  ValidFrom DATETIME2(3) GENERATED ALWAYS AS ROW START NOT NULL, ValidTo DATETIME2(3) GENERATED ALWAYS AS ROW END NOT NULL,
  PERIOD FOR SYSTEM_TIME (ValidFrom, ValidTo)) WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.P_History));
INSERT dbo.P (Id, Price) VALUES (1, 100), (2, 200);
DECLARE @t0 DATETIME2(3) = SYSUTCDATETIME();
BEGIN TRAN;
  SELECT 1 AS first_statement_in_tran;
  WAITFOR DELAY '00:00:02';
  UPDATE dbo.P SET Price = 110 WHERE Id = 1;
  WAITFOR DELAY '00:00:02';
  UPDATE dbo.P SET Price = 210 WHERE Id = 2;
COMMIT;
SELECT Id, Price, ValidFrom, DATEDIFF(MILLISECOND, @t0, ValidFrom) AS ms_after_tran_start FROM dbo.P ORDER BY Id;""", db="LabL11")
    concat = lab.sql("SET NOCOUNT ON; SELECT 'a' || 'b' AS c;", db="LabL11")
    series = {}
    for lvl in (150, 160):
        lab.sql(f"ALTER DATABASE LabL11 SET COMPATIBILITY_LEVEL = {lvl};")
        series[str(lvl)] = lab.sql("SET NOCOUNT ON; SELECT COUNT(*) AS n FROM GENERATE_SERIES(1, 10);", db="LabL11")
    notin = lab.sql("""SET NOCOUNT ON;
SELECT COUNT(*) AS not_in_rows FROM (VALUES (1),(2),(3)) a(x) WHERE x NOT IN (SELECT y FROM (VALUES (1),(NULL)) b(y));
SELECT COUNT(*) AS not_exists_rows FROM (VALUES (1),(2),(3)) a(x) WHERE NOT EXISTS (SELECT 1 FROM (VALUES (1),(NULL)) b(y) WHERE b.y = a.x);""", db="LabL11")
    return {"expected_errors": [102, 208], "claim": "RANGE vs ROWS give different running totals; record Worktable reads; temporal ValidFrom = transaction begin time; || not available on 2022; GENERATE_SERIES needs compat 160; NOT IN with a NULL returns nothing",
            "frames": frames, "worktable": reads(frames, "Worktable"), "temporal": temporal, "concat_pipe": concat, "generate_series": series, "not_in": notin}


def L12(lab):
    """CDC: job defaults, commit -> change table latency, log held while capture is stopped, retention gap error."""
    lab.sql("CREATE DATABASE LabCdc; ALTER DATABASE LabCdc SET RECOVERY SIMPLE;")
    setup = lab.sql("""SET NOCOUNT ON;
EXEC sys.sp_cdc_enable_db;
CREATE TABLE dbo.Orders (OrderID INT PRIMARY KEY, Amount INT NOT NULL, Pad CHAR(400) NOT NULL DEFAULT 'p');
EXEC sys.sp_cdc_enable_table @source_schema = N'dbo', @source_name = N'Orders', @role_name = NULL, @supports_net_changes = 1;
EXEC sys.sp_cdc_help_jobs;""", db="LabCdc")
    lat = []
    for i in range(1, 6):
        lab.sql(f"SET NOCOUNT ON; INSERT dbo.Orders (OrderID, Amount) VALUES ({i}, 100);", db="LabCdc")
        t0 = time.time(); seen = None
        while time.time() - t0 < 30:
            if re.search(r"^1$", lab.sql(f"SET NOCOUNT ON; SELECT COUNT(*) FROM cdc.dbo_Orders_CT WHERE OrderID = {i};", db="LabCdc"), re.M):
                seen = round(time.time() - t0, 2); break
            time.sleep(0.25)
        lat.append(seen)
    upd = lab.sql("""SET NOCOUNT ON; UPDATE dbo.Orders SET Amount = 120 WHERE OrderID = 1; WAITFOR DELAY '00:00:08';
SELECT __$operation AS op, OrderID, Amount FROM cdc.fn_cdc_get_all_changes_dbo_Orders(sys.fn_cdc_get_min_lsn('dbo_Orders'), sys.fn_cdc_get_max_lsn(), N'all update old') WHERE OrderID = 1 ORDER BY __$start_lsn, __$seqval;""", db="LabCdc")
    # stop capture, generate log, look at log reuse
    lab.sql("EXEC sys.sp_cdc_stop_job @job_type = N'capture';", db="LabCdc")
    time.sleep(3)
    lab.sql("""SET NOCOUNT ON; DECLARE @i INT = 0; WHILE @i < 40 BEGIN UPDATE dbo.Orders SET Amount = Amount + 1; INSERT dbo.Orders (OrderID, Amount) SELECT TOP (500) 1000 + @i * 500 + ROW_NUMBER() OVER (ORDER BY (SELECT 1)), 1 FROM sys.all_objects; SET @i += 1; END; CHECKPOINT;""", db="LabCdc", timeout=900)
    held = lab.sql("SET NOCOUNT ON; SELECT name, recovery_model_desc, log_reuse_wait_desc FROM sys.databases WHERE name = 'LabCdc'; SELECT CAST(used_log_space_in_percent AS DECIMAL(5,1)) AS used_pct, CAST(total_log_size_in_bytes/1048576.0 AS DECIMAL(9,1)) AS log_mb FROM LabCdc.sys.dm_db_log_space_usage;", db="LabCdc")
    lab.sql("EXEC sys.sp_cdc_start_job @job_type = N'capture';", db="LabCdc")
    time.sleep(20)
    lab.sql("CHECKPOINT;", db="LabCdc")
    released = lab.sql("SET NOCOUNT ON; SELECT name, log_reuse_wait_desc FROM sys.databases WHERE name = 'LabCdc'; SELECT CAST(used_log_space_in_percent AS DECIMAL(5,1)) AS used_pct FROM LabCdc.sys.dm_db_log_space_usage;", db="LabCdc")
    # retention gap: a consumer remembered an old LSN; cleanup moves the low water mark past it
    gap = lab.sql("""SET NOCOUNT ON;
DECLARE @consumer_lsn BINARY(10) = sys.fn_cdc_get_min_lsn('dbo_Orders');
UPDATE dbo.Orders SET Amount = Amount + 1 WHERE OrderID <= 5;
WAITFOR DELAY '00:00:08';
DECLARE @mark BINARY(10) = sys.fn_cdc_get_max_lsn();
EXEC sys.sp_cdc_cleanup_change_table @capture_instance = N'dbo_Orders', @low_water_mark = @mark, @threshold = 100000;
SELECT CASE WHEN @consumer_lsn < sys.fn_cdc_get_min_lsn('dbo_Orders') THEN 'consumer LSN is below the new minimum' ELSE 'still valid' END AS state;
SELECT COUNT(*) AS rows_read FROM cdc.fn_cdc_get_all_changes_dbo_Orders(@consumer_lsn, sys.fn_cdc_get_max_lsn(), N'all');""", db="LabCdc")
    return {"expected_errors": [313], "claim": "CDC capture is asynchronous (poll interval 5 s); a stopped capture job holds the log even in SIMPLE (REPLICATION); reading below the minimum LSN after cleanup fails (error 313) instead of returning partial data",
            "setup_jobs": setup, "commit_to_ct_seconds": lat, "update_all_update_old": upd, "capture_stopped": held, "capture_restarted": released, "retention_gap": gap}


def L13(lab):
    """Change Tracking: querying with a version older than the minimum valid version."""
    lab.sql("CREATE DATABASE LabCt; ALTER DATABASE LabCt SET RECOVERY SIMPLE; ALTER DATABASE LabCt SET CHANGE_TRACKING = ON (CHANGE_RETENTION = 1 MINUTES, AUTO_CLEANUP = ON);")
    lab.sql("""SET NOCOUNT ON; CREATE TABLE dbo.T (Id INT PRIMARY KEY, V INT NOT NULL); ALTER TABLE dbo.T ENABLE CHANGE_TRACKING;
INSERT dbo.T VALUES (1, 0), (2, 0), (3, 0);""", db="LabCt")
    v0 = lab.sql("SET NOCOUNT ON; SELECT CHANGE_TRACKING_CURRENT_VERSION();", db="LabCt")
    v0 = int(re.findall(r"^(\d+)$", v0, re.M)[0])
    lab.sql("SET NOCOUNT ON; UPDATE dbo.T SET V = 1 WHERE Id = 1; UPDATE dbo.T SET V = 2 WHERE Id = 1; DELETE dbo.T WHERE Id = 3;", db="LabCt")
    before = lab.sql(f"SET NOCOUNT ON; SELECT Id, SYS_CHANGE_OPERATION AS op, SYS_CHANGE_VERSION AS ver FROM CHANGETABLE(CHANGES dbo.T, {v0}) ct ORDER BY Id;", db="LabCt")
    time.sleep(75)
    lab.sql("SET NOCOUNT ON; UPDATE dbo.T SET V = 9 WHERE Id = 2; EXEC sys.sp_flush_CT_internal_table_on_demand @TableToClean = 'dbo.T';", db="LabCt")
    after = lab.sql(f"""SET NOCOUNT ON;
SELECT {v0} AS client_version, CHANGE_TRACKING_MIN_VALID_VERSION(OBJECT_ID('dbo.T')) AS min_valid_version, CHANGE_TRACKING_CURRENT_VERSION() AS current_version;
SELECT Id, SYS_CHANGE_OPERATION AS op, SYS_CHANGE_VERSION AS ver FROM CHANGETABLE(CHANGES dbo.T, {v0}) ct ORDER BY Id;""", db="LabCt")
    return {"claim": "Change Tracking collapses multiple changes per row; after cleanup, CHANGETABLE with a version older than the minimum valid version returns an incomplete result without error", "client_version": v0, "before_cleanup": before, "after_cleanup": after}


def L14(lab):
    """Backup and restore: pseudo-simple before the first full backup, PITR before a DROP TABLE, COPY_ONLY and the differential base."""
    D = "/var/opt/mssql/data"
    lab.sql("CREATE DATABASE LabBk; ALTER DATABASE LabBk SET RECOVERY FULL;")
    lab.sql("SET NOCOUNT ON; CREATE TABLE dbo.Important (Id INT IDENTITY PRIMARY KEY, Pad CHAR(500) NOT NULL DEFAULT 'x'); INSERT dbo.Important DEFAULT VALUES;", db="LabBk")
    churn = "SET NOCOUNT ON; DECLARE @i INT = 0; WHILE @i < 20 BEGIN INSERT dbo.Important (Pad) SELECT TOP (2000) 'y' FROM sys.all_objects; UPDATE dbo.Important SET Pad = CAST(@i AS CHAR(500)); SET @i += 1; END; CHECKPOINT;"
    state = "SET NOCOUNT ON; SELECT recovery_model_desc, log_reuse_wait_desc FROM sys.databases WHERE name = 'LabBk'; SELECT CAST(used_log_space_in_percent AS DECIMAL(5,1)) AS used_pct, CAST(total_log_size_in_bytes/1048576.0 AS DECIMAL(9,1)) AS log_mb FROM LabBk.sys.dm_db_log_space_usage;"
    lab.sql(churn, db="LabBk", timeout=900)
    before_full = lab.sql(state, db="LabBk")
    full = lab.sql(f"SET NOCOUNT ON; BACKUP DATABASE LabBk TO DISK = '{D}/LabBk_full.bak' WITH CHECKSUM, COMPRESSION, INIT;")
    lab.sql(churn, db="LabBk", timeout=900)
    after_full = lab.sql(state, db="LabBk")
    lab.sql(f"BACKUP LOG LabBk TO DISK = '{D}/LabBk_log1.trn' WITH CHECKSUM, INIT;")
    pitr = lab.sql(f"""SET NOCOUNT ON;
INSERT dbo.Important (Pad) VALUES ('before-drop');
SELECT COUNT(*) AS rows_before_drop FROM dbo.Important;
WAITFOR DELAY '00:00:02';
DECLARE @good DATETIME2(3) = SYSDATETIME();
SELECT CONVERT(VARCHAR(23), @good, 126) AS stopat;
WAITFOR DELAY '00:00:02';
DROP TABLE dbo.Important;
BACKUP LOG LabBk TO DISK = '{D}/LabBk_log2.trn' WITH CHECKSUM, INIT;""", db="LabBk")
    stopat = re.findall(r"^(\d{4}-\d\d-\d\dT[\d:.]+)$", pitr, re.M)[0]
    t0 = time.time()
    restore = lab.sql(f"""SET NOCOUNT ON;
RESTORE DATABASE LabBk_R FROM DISK = '{D}/LabBk_full.bak' WITH NORECOVERY,
  MOVE 'LabBk' TO '{D}/LabBk_R.mdf', MOVE 'LabBk_log' TO '{D}/LabBk_R_log.ldf';
RESTORE LOG LabBk_R FROM DISK = '{D}/LabBk_log1.trn' WITH NORECOVERY;
RESTORE LOG LabBk_R FROM DISK = '{D}/LabBk_log2.trn' WITH RECOVERY, STOPAT = '{stopat}';
SELECT COUNT(*) AS rows_after_pitr FROM LabBk_R.dbo.Important;""", timeout=900)
    restore_s = round(time.time() - t0, 2)
    copyonly = lab.sql(f"""SET NOCOUNT ON;
BACKUP DATABASE LabBk TO DISK = '{D}/LabBk_copy.bak' WITH COPY_ONLY, CHECKSUM, INIT;
BACKUP DATABASE LabBk TO DISK = '{D}/LabBk_diff.bak' WITH DIFFERENTIAL, CHECKSUM, INIT;
SELECT type, is_copy_only, CONVERT(VARCHAR(40), first_lsn) AS first_lsn, CONVERT(VARCHAR(40), differential_base_lsn) AS diff_base_lsn,
       CAST(backup_size/1048576.0 AS DECIMAL(9,1)) AS size_mb, CAST(compressed_backup_size/1048576.0 AS DECIMAL(9,1)) AS compressed_mb
FROM msdb.dbo.backupset WHERE database_name = 'LabBk' ORDER BY backup_start_date;
RESTORE VERIFYONLY FROM DISK = '{D}/LabBk_full.bak' WITH CHECKSUM;""")
    return {"claim": "FULL without a first full backup behaves like SIMPLE (log reused); after it, LOG_BACKUP; PITR with STOPAT recovers a dropped table; COPY_ONLY does not become the differential base",
            "before_first_full": before_full, "full_backup": full[-300:], "after_first_full": after_full, "pitr_setup": pitr, "stopat": stopat,
            "restore": restore, "restore_seconds": restore_s, "copy_only_and_diff": copyonly}


def L15(lab):
    """Security: RLS FILTER vs BLOCK, RLS and sysadmin, read-only session context, DDM inference, DENY vs GRANT."""
    lab.sql("CREATE DATABASE LabSec; ALTER DATABASE LabSec SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.Orders (Id INT IDENTITY PRIMARY KEY, TenantID INT NOT NULL, Amount INT NOT NULL);
INSERT dbo.Orders (TenantID, Amount) VALUES (1, 10), (1, 20), (2, 30);
CREATE TABLE dbo.Customers (Id INT PRIMARY KEY, Name NVARCHAR(50), CreditLimit INT MASKED WITH (FUNCTION = 'default()'));
INSERT dbo.Customers VALUES (1, N'A', 1000), (2, N'B', 50000), (3, N'C', 90000);
CREATE USER app_user WITHOUT LOGIN;
GRANT SELECT, INSERT ON dbo.Orders TO app_user;
GRANT SELECT ON dbo.Customers TO app_user;""", db="LabSec")
    lab.sql("""CREATE FUNCTION dbo.fn_Tenant (@TenantID INT) RETURNS TABLE WITH SCHEMABINDING AS
RETURN SELECT 1 AS ok WHERE @TenantID = CAST(SESSION_CONTEXT(N'TenantID') AS INT);""", db="LabSec")
    lab.sql("CREATE SECURITY POLICY dbo.TenantFilter ADD FILTER PREDICATE dbo.fn_Tenant(TenantID) ON dbo.Orders WITH (STATE = ON);", db="LabSec")
    filter_only = lab.sql("""SET NOCOUNT ON;
EXECUTE AS USER = 'app_user';
EXEC sys.sp_set_session_context @key = N'TenantID', @value = 1;
SELECT COUNT(*) AS visible_rows_tenant1 FROM dbo.Orders;
INSERT dbo.Orders (TenantID, Amount) VALUES (2, 999);
SELECT COUNT(*) AS visible_after_cross_insert FROM dbo.Orders;
REVERT;
SELECT COUNT(*) AS sa_visible_no_context FROM dbo.Orders;
SELECT IS_SRVROLEMEMBER('sysadmin') AS i_am_sysadmin;""", db="LabSec")
    lab.sql("ALTER SECURITY POLICY dbo.TenantFilter ADD BLOCK PREDICATE dbo.fn_Tenant(TenantID) ON dbo.Orders AFTER INSERT;", db="LabSec")
    with_block = lab.sql("""SET NOCOUNT ON;
EXECUTE AS USER = 'app_user';
EXEC sys.sp_set_session_context @key = N'TenantID', @value = 1;
INSERT dbo.Orders (TenantID, Amount) VALUES (2, 888);
REVERT;""", db="LabSec")
    readonly_ctx = lab.sql("""SET NOCOUNT ON;
EXEC sys.sp_set_session_context @key = N'TenantID', @value = 1, @read_only = 1;
EXEC sys.sp_set_session_context @key = N'TenantID', @value = 2;
SELECT CAST(SESSION_CONTEXT(N'TenantID') AS INT) AS tenant_now;""", db="LabSec")
    ddm = lab.sql("""SET NOCOUNT ON;
EXECUTE AS USER = 'app_user';
SELECT Id, CreditLimit FROM dbo.Customers ORDER BY Id;
SELECT COUNT(*) AS rows_with_limit_over_40000 FROM dbo.Customers WHERE CreditLimit > 40000;
SELECT Id FROM dbo.Customers WHERE CreditLimit BETWEEN 89999 AND 90001;
REVERT;""", db="LabSec")
    deny = lab.sql("""SET NOCOUNT ON;
DENY SELECT ON dbo.Customers(CreditLimit) TO app_user;
EXECUTE AS USER = 'app_user';
SELECT Id, CreditLimit FROM dbo.Customers;
REVERT;""", db="LabSec")
    table_deny_col_grant = lab.sql("""SET NOCOUNT ON;
REVOKE SELECT ON dbo.Customers(CreditLimit) FROM app_user;
REVOKE SELECT ON dbo.Customers FROM app_user;
DENY SELECT ON dbo.Customers TO app_user;
GRANT SELECT ON dbo.Customers(Name) TO app_user;
EXECUTE AS USER = 'app_user';
SELECT Name FROM dbo.Customers;          -- only the column-level GRANT, no other column referenced
SELECT CreditLimit FROM dbo.Customers;   -- not granted at column level: table DENY applies
REVERT;""", db="LabSec")
    return {"table_deny_column_grant": table_deny_col_grant, "claim": "FILTER-only RLS lets a user insert another tenant's row; BLOCK stops it (33504); RLS also filters for sysadmin; read_only session context cannot be changed (15664); DDM values can be inferred with WHERE; column DENY beats table GRANT (230); exception: a column-level GRANT beats a table-level DENY for that column only",
            "expected_errors": [33504, 15664, 230],
            "checks": {"column_deny_beats_table_grant": "denied on the column 'CreditLimit'" in deny,
                       "column_grant_beats_table_deny": re.search(r"Name\s*\n-+\s*\nA\s*\nB\s*\nC", table_deny_col_grant) is not None,
                       "other_column_still_denied": "denied on the column 'CreditLimit'" in table_deny_col_grant},
            "filter_only": filter_only, "with_block": with_block, "readonly_context": readonly_ctx, "ddm_inference": ddm, "column_deny": deny}


def L16(lab):
    """SQL Server 2025 checks (run with --image 2025): defaults, optimized locking prerequisites, ||, REGEXP, json and vector types and indexes."""
    out = {}
    out["version"] = lab.sql("SET NOCOUNT ON; SELECT @@VERSION; SELECT SERVERPROPERTY('ProductVersion') AS v, SERVERPROPERTY('ProductUpdateLevel') AS cu;")
    lab.sql("CREATE DATABASE Lab25;")
    out["defaults"] = lab.sql("""SET NOCOUNT ON;
SELECT compatibility_level, is_read_committed_snapshot_on, is_accelerated_database_recovery_on, is_query_store_on,
       DATABASEPROPERTYEX(name, 'IsOptimizedLockingOn') AS optimized_locking FROM sys.databases WHERE name = 'Lab25';""")
    out["optlock_without_adr"] = lab.sql("ALTER DATABASE Lab25 SET OPTIMIZED_LOCKING = ON;")
    out["optlock_with_adr"] = lab.sql("""SET NOCOUNT ON; ALTER DATABASE Lab25 SET ACCELERATED_DATABASE_RECOVERY = ON; ALTER DATABASE Lab25 SET OPTIMIZED_LOCKING = ON;
SELECT DATABASEPROPERTYEX('Lab25', 'IsOptimizedLockingOn') AS optimized_locking;""")
    out["concat_pipe"] = lab.sql("SET NOCOUNT ON; SELECT 'a' || 'b' AS c;", db="Lab25")
    out["regexp"] = lab.sql("SET NOCOUNT ON; SELECT CASE WHEN REGEXP_LIKE('ab12', '^[a-z]+[0-9]+$') THEN 1 ELSE 0 END AS m, REGEXP_REPLACE('09-12 34', '[^0-9]', '') AS digits;", db="Lab25")
    out["json_type"] = lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.E (Id INT IDENTITY PRIMARY KEY, Payload JSON NOT NULL);
INSERT dbo.E (Payload) VALUES (N'{"tenantId":42,"amount":250}');
INSERT dbo.E (Payload) VALUES (N'not json');
SELECT Id, JSON_VALUE(Payload, '$.tenantId') AS tenant FROM dbo.E;""", db="Lab25")
    out["json_index"] = lab.sql("SET NOCOUNT ON; CREATE JSON INDEX IX_E_Payload ON dbo.E (Payload) FOR ('$.tenantId'); SELECT name, type_desc FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.E');", db="Lab25")
    out["vector"] = lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.V (Id INT PRIMARY KEY, Emb VECTOR(3) NOT NULL);
INSERT dbo.V VALUES (1, '[1,0,0]'), (2, '[0,1,0]'), (3, '[0.9,0.1,0]');
DECLARE @q VECTOR(3) = '[1,0,0]';
SELECT Id, CAST(VECTOR_DISTANCE('cosine', Emb, @q) AS DECIMAL(6,4)) AS d FROM dbo.V ORDER BY d;""", db="Lab25")
    out["vector_index"] = lab.sql("SET NOCOUNT ON; CREATE VECTOR INDEX VIX_V ON dbo.V (Emb) WITH (METRIC = 'cosine', TYPE = 'diskann');", db="Lab25")
    # Same batch: 343 is raised when the batch is compiled, so the ALTER in front of it never runs either.
    out["vector_index_same_batch"] = lab.sql("""SET NOCOUNT ON;
ALTER DATABASE SCOPED CONFIGURATION SET PREVIEW_FEATURES = ON;
CREATE VECTOR INDEX VIX_V ON dbo.V (Emb) WITH (METRIC = 'cosine', TYPE = 'diskann');""", db="Lab25")
    out["preview_after_same_batch"] = lab.sql("SET NOCOUNT ON; SELECT value FROM sys.database_scoped_configurations WHERE name = 'PREVIEW_FEATURES';", db="Lab25")
    lab.sql("ALTER DATABASE SCOPED CONFIGURATION SET PREVIEW_FEATURES = ON;", db="Lab25")   # separate batch
    out["vector_index_preview"] = lab.sql("""SET NOCOUNT ON;
CREATE VECTOR INDEX VIX_V ON dbo.V (Emb) WITH (METRIC = 'cosine', TYPE = 'diskann');
SELECT name, type_desc FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.V');""", db="Lab25")
    return {"claim": "2025: defaults of a new database; optimized locking requires ADR (12133); || and REGEXP work; json type validates (13609); vector index needs PREVIEW_FEATURES set in an EARLIER batch (343 otherwise, also when set in the same batch)",
            "expected_errors": [12133, 5069, 13609, 343], **out,
            "checks": {"vector_index_without_preview_fails_343": "Msg 343" in out["vector_index"],
                       "same_batch_also_fails_343": "Msg 343" in out["vector_index_same_batch"],
                       "separate_batch_creates_index": "VIX_V" in out["vector_index_preview"] and "Msg " not in out["vector_index_preview"]}}


def fetch_jdbc_jar():
    """mssql-jdbc from Maven Central into a temp cache, SHA-1 checked against the published .sha1."""
    import hashlib
    import urllib.request
    cache = Path(tempfile.gettempdir()) / "sk-sqlserver-lab-cache"
    cache.mkdir(exist_ok=True)
    jar = cache / f"mssql-jdbc-{JDBC_VERSION}.jar"
    url = f"https://repo1.maven.org/maven2/com/microsoft/sqlserver/mssql-jdbc/{JDBC_VERSION}/mssql-jdbc-{JDBC_VERSION}.jar"
    want = urllib.request.urlopen(url + ".sha1", timeout=60).read().decode().split()[0]
    if not jar.exists() or hashlib.sha1(jar.read_bytes()).hexdigest() != want:
        data = urllib.request.urlopen(url, timeout=300).read()
        if hashlib.sha1(data).hexdigest() != want:
            raise RuntimeError("mssql-jdbc SHA-1 mismatch")
        jar.write_bytes(data)
    return jar, want


def L17(lab):
    """mssql-jdbc String parameters: setString / setNString / setObject(VARCHAR), with and without sendStringParametersAsUnicode=false, against a VARCHAR column with a SQL collation."""
    lab.sql("CREATE DATABASE LabL17 COLLATE SQL_Latin1_General_CP1_CI_AS; ALTER DATABASE LabL17 SET RECOVERY SIMPLE;")
    lab.sql("""SET NOCOUNT ON;
CREATE TABLE dbo.Customers (CustomerID INT IDENTITY PRIMARY KEY, Code VARCHAR(20) NOT NULL, Name VARCHAR(100) NOT NULL DEFAULT 'n');
INSERT dbo.Customers (Code) SELECT TOP (500000) 'C' + RIGHT('0000000' + CAST(ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS VARCHAR(10)), 7)
FROM sys.all_objects a CROSS JOIN sys.all_objects b;
CREATE INDEX IX_Code ON dbo.Customers (Code);
CREATE TABLE dbo.Names (Label VARCHAR(40) NOT NULL PRIMARY KEY, Val NVARCHAR(50) NOT NULL);""", db="LabL17")
    jar, sha1 = fetch_jdbc_jar()
    src = Path(__file__).resolve().parent / "jdbc" / "ParamTypes.java"
    jc = lab.c + "-java"
    try:
        r = sh(["docker", "create", "-i", "--name", jc, "--network", f"container:{lab.c}", JAVA_IMAGE,
                "java", "-cp", "/tmp/mssql-jdbc.jar", "/tmp/ParamTypes.java", "LabL17"], timeout=900)
        if r.returncode:
            return {"error": r.stderr.strip()}
        sh(["docker", "cp", str(jar), f"{jc}:/tmp/mssql-jdbc.jar"])
        sh(["docker", "cp", str(src), f"{jc}:/tmp/ParamTypes.java"])
        run = sh(["docker", "start", "-ai", jc], input=(lab.pw or "") + "\n", timeout=600)
        java_out = (run.stdout + run.stderr).strip()
    finally:
        sh(["docker", "rm", "-f", jc])
    java_digest = sh(["docker", "image", "inspect", JAVA_IMAGE, "--format", "{{index .RepoDigests 0}}"]).stdout.strip()
    plans = {}
    for line in java_out.splitlines():
        if line.startswith("plan|"):
            _, text, ex, rd = line.split("|", 3)
            label = re.search(r"/\*L17:(\w+)\*/", text).group(1)
            plans[label] = {"declared": re.match(r"\(([^)]*)\)", text).group(1) if text.startswith("(") else "",
                            "reads": int(rd.split("=")[1]), "executions": int(ex.split("=")[1])}
    trips = {}
    for line in java_out.splitlines():
        if line.startswith("roundtrip|"):
            _, label, *kv = line.split("|")
            trips[label] = dict(x.split("=", 1) for x in kv)
    nv = lambda k: "nvarchar" in plans.get(k, {}).get("declared", "")
    return {"claim": "Hibernate's VARCHAR binder calls setString (VarcharJdbcType, 6.6). With the default sendStringParametersAsUnicode=true, mssql-jdbc sends setString (and setObject VARCHAR) as NVARCHAR, so @JdbcTypeCode(SqlTypes.VARCHAR) alone does not change the parameter type; sendStringParametersAsUnicode=false sends VARCHAR, and then an NVARCHAR column written with setString loses characters outside the code page while setNString keeps them",
            "jdbc_version": JDBC_VERSION, "jdbc_sha1": sha1, "java_image": JAVA_IMAGE, "java_image_digest": java_digest,
            "java_output": java_out, "plans": plans, "nvarchar_roundtrip": trips,
            "checks": {"setString_default_sends_nvarchar": nv("setString_default"),
                       "setObject_VARCHAR_default_still_sends_nvarchar": nv("setObject_VARCHAR_default"),
                       "setString_unicode_false_sends_varchar": not nv("setString_unicode_false") and "setString_unicode_false" in plans,
                       "setNString_unicode_false_sends_nvarchar": nv("setNString_unicode_false"),
                       "nvarchar_column_setString_unicode_false_loses_characters": trips.get("setString_unicode_false", {}).get("equal") == "false",
                       "nvarchar_column_setNString_unicode_false_keeps_them": trips.get("setNString_unicode_false", {}).get("equal") == "true"}}


EXPERIMENTS = {f.__name__: f for f in (L0, L1, L2, L3, L3b, L4, L4b, L5, L6, L7, L8, L9, L10, L11, L12, L13, L14, L15, L16, L17)}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", action="store_true")
    ap.add_argument("--output")
    ap.add_argument("--only")
    ap.add_argument("--container")
    ap.add_argument("--image", default=IMAGE, help="image to run (default: pinned 2022 image)")
    ap.add_argument("--keep", action="store_true", help="keep the container (stopped) after the run")
    ap.add_argument("--min-free-gb", type=float, default=10.0, help="refuse to start below this free space on the home drive and on each --docker-data path")
    ap.add_argument("--docker-data", action="append", default=[], help="a path on the drive that holds Docker's data (repeatable)")
    a = ap.parse_args(argv)
    names = a.only.split(",") if a.only else list(EXPERIMENTS)
    if not a.run:
        for n in names:
            print(n, "-", (EXPERIMENTS[n].__doc__ or "").strip())
        print("dry run: nothing started")
        return 0
    if not a.output:
        ap.error("--output is required with --run")
    out = Path(a.output)
    if out.exists():
        ap.error(f"{out} already exists; use a new run directory")
    container = a.container or f"knowledge-mssql-lab-{out.name}"
    if sh(["docker", "ps", "-a", "--format", "{{.Names}}"]).stdout.split().count(container):
        ap.error(f"container {container} already exists")
    problems = free_space_problems([Path.home(), *a.docker_data], a.min_free_gb)
    if problems:
        ap.error("; ".join(problems))
    pw = "Lab!" + "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(24))
    fd, envfile = tempfile.mkstemp(suffix=".env")
    os.close(fd)
    try:
        Path(envfile).write_text(f"ACCEPT_EULA=Y\nMSSQL_PID=Developer\nMSSQL_AGENT_ENABLED=true\nMSSQL_SA_PASSWORD={pw}\n", encoding="utf-8")
        r = sh(["docker", "run", "-d", "--name", container, "--cpus", "4", "--memory", "4g", "--env-file", envfile, a.image])
    finally:
        os.remove(envfile)
    if r.returncode:
        print(r.stderr, file=sys.stderr)
        return 1
    try:   # from here on the container exists: remove it whatever happens
        lab = Lab(container, pw)
        for _ in range(90):
            if "1" in lab.sql("SET NOCOUNT ON; SELECT 1;").split():
                break
            time.sleep(2)
        digest = sh(["docker", "image", "inspect", a.image, "--format", "{{index .RepoDigests 0}}"]).stdout.strip()
        result = {"date": time.strftime("%Y-%m-%d"), "image": a.image, "image_digest": digest, "container": container,
                  "limits": {"cpus": 4, "memory": "4g"}, "experiments": {}}
        out.mkdir(parents=True)
        for n in names:
            t0 = time.time()
            lab.errors = []
            try:
                res = EXPERIMENTS[n](lab)
            except Exception as e:  # keep going, record the failure
                res = {"error": repr(e)}
            res["seconds"] = round(time.time() - t0, 1)
            res["sql_errors"] = lab.errors
            res["sql_errors_unexpected"] = split_errors(lab.errors, res.get("expected_errors"))[1]
            result["experiments"][n] = res
            (out / "result.json").write_text(json.dumps(scrub(result, pw), ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
            failed = [k for k, v in res.get("checks", {}).items() if v is False]
            print(n, "done in", res["seconds"], "s", f"({len(lab.errors)} SQL errors, {len(res['sql_errors_unexpected'])} unexpected)" if lab.errors else "",
                  f"checks failed: {failed}" if failed else "")
    finally:
        if a.keep:
            sh(["docker", "stop", container])
            print("container stopped and KEPT (holds data and the password in its config):", container)
        else:
            sh(["docker", "rm", "-f", container])
            print("container removed:", container)
    return 0


if __name__ == "__main__":
    sys.exit(main())
