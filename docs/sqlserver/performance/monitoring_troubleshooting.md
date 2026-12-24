---
title: "SQL Server Monitoring & Troubleshooting"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; DMV, Extended Events, Query Store theo Microsoft Learn view=sql-server-ver16; ngưỡng cảnh báo là điểm khởi đầu, phải so với baseline của hệ thật"
source_count: 3
---

# SQL Server Monitoring & Troubleshooting

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture](../fundamentals/architecture.md), [Query optimization](query_optimization.md) · Học tiếp: [Partitioning](partitioning.md).

**Bài này dành cho ai:** người vận hành hoặc phát triển cần trả lời "database có chậm không, chậm vì gì" bằng bằng chứng, không bằng cảm giác.

**Học xong bạn làm được:**

1. Dựng ba tầng quan sát: baseline định kỳ, sự kiện có mục đích, và điều tra tại chỗ.
2. Đo wait stats theo một cửa sổ thời gian, và đọc ra loại nút cổ chai.
3. Chạy runbook 30 phút cho sự cố "database chậm" mà vẫn giữ được bằng chứng.

Bài chịu trách nhiệm I13 và một phần I10 trong [ma trận roadmap](../roadmap.md). Tên DMV, cột và hành vi lấy từ Microsoft Learn bản **SQL Server 2022 (16.x)**.

<span id="sql-server-monitoring-troubleshooting"></span>

## 1. Vấn đề: không có baseline thì không có chẩn đoán

"Database có chậm không?" không trả lời được nếu không biết bình thường nó thế nào. Nhiều sự cố mất hàng giờ chẩn đoán vì đội vận hành mở DMV đúng lúc sự cố, thấy vài con số, nhưng **không có gì để so**.

| Tầng | Trả lời | Công cụ |
|---|---|---|
| **Baseline định kỳ** | Bình thường là thế nào? | Job thu DMV vào bảng, Query Store, Prometheus/Grafana |
| **Sự kiện có mục đích** | Lúc đó đã xảy ra gì? | Extended Events, blocked process report, deadlock graph |
| **Điều tra tại chỗ** | Ngay lúc này đang có gì? | `sys.dm_exec_requests`, `sp_WhoIsActive` |

Chỉ có tầng thứ ba thì mọi sự cố đều phải chẩn đoán lại từ đầu, và sự cố đã qua thì không bao giờ tìm ra nguyên nhân.

<span id="2-ban-o-dmv-can-biet"></span>

## 2. Bản đồ DMV cần biết

```text
Ảnh chụp hiện tại
  sys.dm_exec_requests            request đang chạy: wait, blocking, CPU, reads
  sys.dm_exec_sessions            mọi session, kể cả đang sleeping
  sys.dm_os_waiting_tasks         task đang chờ, kèm resource_description
  sys.dm_exec_query_memory_grants ai đang giữ / chờ memory grant

Cộng dồn từ lúc khởi động
  sys.dm_os_wait_stats            wait theo loại
  sys.dm_exec_query_stats         thống kê theo câu lệnh CÒN trong plan cache
  sys.dm_io_virtual_file_stats    IO theo file
  sys.dm_db_index_usage_stats     index được dùng thế nào
  sys.dm_os_performance_counters  counter nội bộ

Lịch sử bền (còn sau khi restart)
  sys.query_store_*               plan, runtime, wait theo query
  msdb.dbo.backupset              lịch sử backup
  msdb.dbo.suspect_pages          page nghi hỏng
```

**Dễ nhầm:**

- DMV cộng dồn **bị reset khi restart instance**. Mọi con số "từ đầu" phải kèm thời điểm khởi động: `SELECT sqlserver_start_time FROM sys.dm_os_sys_info`.
- `sys.dm_exec_query_stats` chỉ có query **còn trong plan cache**. Plan bị đẩy ra là mất số liệu; đó chính là lý do Query Store tồn tại.
- Số liệu là của cả instance; máy nhiều database thì phải lọc theo `database_id`.

<span id="3-wait-stats-theo-cua-so-thoi-gian"></span>

## 3. Wait stats theo cửa sổ thời gian

Wait stats cộng dồn trộn giờ cao điểm với ban đêm. Muốn biết 5 phút vừa qua thì chụp hai lần rồi lấy hiệu:

```sql
IF OBJECT_ID('tempdb..#w1') IS NOT NULL DROP TABLE #w1;
SELECT wait_type, waiting_tasks_count, wait_time_ms, signal_wait_time_ms INTO #w1 FROM sys.dm_os_wait_stats;

WAITFOR DELAY '00:05:00';

SELECT TOP 20 w2.wait_type,
       w2.waiting_tasks_count - w1.waiting_tasks_count AS Waits,
       (w2.wait_time_ms - w1.wait_time_ms) / 1000.0 AS WaitSec,
       (w2.signal_wait_time_ms - w1.signal_wait_time_ms) / 1000.0 AS SignalSec,
       (w2.wait_time_ms - w1.wait_time_ms) * 1.0
         / NULLIF(w2.waiting_tasks_count - w1.waiting_tasks_count, 0) AS AvgMsPerWait
FROM sys.dm_os_wait_stats w2
JOIN #w1 w1 ON w1.wait_type = w2.wait_type
WHERE w2.wait_time_ms > w1.wait_time_ms
  AND w2.wait_type NOT IN ('SLEEP_TASK','LAZYWRITER_SLEEP','LOGMGR_QUEUE','CHECKPOINT_QUEUE','XE_TIMER_EVENT',
      'XE_DISPATCHER_WAIT','REQUEST_FOR_DEADLOCK_SEARCH','SQLTRACE_INCREMENTAL_FLUSH_SLEEP','BROKER_TASK_STOP',
      'BROKER_TO_FLUSH','DIRTY_PAGE_POLL','HADR_FILESTREAM_IOMGR_IOCOMPLETION','SP_SERVER_DIAGNOSTICS_SLEEP',
      'WAITFOR','SLEEP_SYSTEMTASK','DISPATCHER_QUEUE_SEMAPHORE','PARALLEL_REDO_WORKER_WAIT_WORK',
      'HADR_WORK_QUEUE','FT_IFTS_SCHEDULER_IDLE_WAIT','QDS_PERSIST_TASK_MAIN_LOOP_SLEEP','QDS_ASYNC_QUEUE',
      'WAIT_XTP_HOST_WAIT')
ORDER BY WaitSec DESC;
```

Danh sách loại trừ là các wait "rảnh" của tiến trình nền; chúng luôn cao và không nói gì về tải.

**Phép tính bằng tay: vì sao cần `AvgMsPerWait`.** 100.000 lần chờ, mỗi lần 0,1 ms, tổng 10 giây: bình thường. 2 lần chờ, mỗi lần 5 giây, cũng tổng 10 giây: sự cố. Tổng như nhau, ý nghĩa ngược nhau.

<span id="31-bang-tra-wait-pho-bien"></span>

### 3.1 Bảng tra wait phổ biến

| Wait | Nghĩa | Hướng đi |
|---|---|---|
| `PAGEIOLATCH_SH/EX` | Chờ đọc page từ đĩa | Thiếu RAM, đĩa chậm, hoặc query đọc quá nhiều |
| `PAGELATCH_UP/EX` | Page đã trong RAM, tranh latch | Điểm nóng: cấp phát tempdb, chèn vào page cuối |
| `WRITELOG` | Chờ log xuống đĩa khi commit | Đĩa log chậm, hoặc commit quá dày |
| `LCK_M_*` | Chờ lock | [Transactions §5](../fundamentals/transactions.md#5-blocking-tim-root-blocker-roi-moi-sua) |
| `RESOURCE_SEMAPHORE` | Chờ memory grant | [Query optimization §6](query_optimization.md#6-memory-grant-spill-va-song-song-hoa) |
| `RESOURCE_SEMAPHORE_QUERY_COMPILE` | Chờ bộ nhớ để biên dịch | Quá nhiều SQL ad-hoc phải biên dịch |
| `SOS_SCHEDULER_YIELD` | Đã nhường CPU, chờ chạy lại | Áp lực CPU |
| `THREADPOOL` | Hết worker | Thường là hệ quả của blocking lan rộng |
| `CXPACKET` / `CXCONSUMER` | Trao đổi giữa thread song song | Triệu chứng; xem ước lượng số dòng và MAXDOP |
| `ASYNC_NETWORK_IO` | Chờ **client** đọc kết quả | Gần như luôn ở phía ứng dụng |
| `HADR_SYNC_COMMIT` | Chờ secondary đồng bộ xác nhận | [HA/DR](../administration/ha_dr.md) |

**Dễ nhầm:** `ASYNC_NETWORK_IO` **không** có nghĩa "mạng chậm". Nó có nghĩa SQL Server đã có dữ liệu và đang chờ client lấy đi. Nguyên nhân điển hình: ứng dụng `SELECT` cả triệu dòng rồi xử lý từng dòng trong vòng lặp Java trước khi đọc dòng tiếp. Chữa ở phía ứng dụng ([JDBC](../integration/jdbc_java.md)).

<span id="4-extended-events-thay-the-cho-sql-trace"></span>

## 4. Extended Events: công cụ tracing hiện tại

Extended Events (XEvents) là cơ chế tracing của SQL Server hiện nay; SQL Trace và Profiler đã deprecated. Nguồn: [Extended Events overview](https://learn.microsoft.com/en-us/sql/relational-databases/extended-events/extended-events?view=sql-server-ver16).

<span id="41-cau-truc-mot-session"></span>

### 4.1 Cấu trúc một session

```text
Event      cái gì xảy ra (sql_batch_completed, rpc_completed, xml_deadlock_report…)
Predicate  điều kiện lọc: QUAN TRỌNG NHẤT, quyết định overhead
Action     thông tin kèm theo mỗi event (sql_text, session_id…), có chi phí
Target     nơi ghi (event_file, ring_buffer, histogram)
```

<span id="42-cac-session-dung-thuong-xuyen"></span>

### 4.2 Các session hay dùng

```sql
-- (1) Query chậm: chỉ ghi câu lệnh vượt 3 giây
CREATE EVENT SESSION [SlowQueries] ON SERVER
ADD EVENT sqlserver.sql_batch_completed (
    ACTION (sqlserver.sql_text, sqlserver.database_name, sqlserver.client_hostname)
    WHERE duration > 3000000),           -- micro giây
ADD EVENT sqlserver.rpc_completed (
    ACTION (sqlserver.sql_text, sqlserver.database_name)
    WHERE duration > 3000000)
ADD TARGET package0.event_file (SET filename = N'slow_queries.xel', max_file_size = 128, max_rollover_files = 5)
WITH (MAX_MEMORY = 8MB, EVENT_RETENTION_MODE = ALLOW_SINGLE_EVENT_LOSS,
      MAX_DISPATCH_LATENCY = 30 SECONDS, STARTUP_STATE = ON);
ALTER EVENT SESSION [SlowQueries] ON SERVER STATE = START;

-- (2) Deadlock ra file (system_health giữ trong ring buffer và file xoay vòng, dễ mất)
CREATE EVENT SESSION [Deadlocks] ON SERVER
ADD EVENT sqlserver.xml_deadlock_report
ADD TARGET package0.event_file (SET filename = N'deadlocks.xel', max_file_size = 32)
WITH (STARTUP_STATE = ON);
ALTER EVENT SESSION [Deadlocks] ON SERVER STATE = START;

-- (3) Đếm lỗi theo mã lỗi (histogram: rất nhẹ)
CREATE EVENT SESSION [ErrorHistogram] ON SERVER
ADD EVENT sqlserver.error_reported (WHERE severity >= 11)
ADD TARGET package0.histogram (SET filtering_event_name = N'sqlserver.error_reported',
                               source = N'error_number', source_type = 0)
WITH (STARTUP_STATE = ON);
ALTER EVENT SESSION [ErrorHistogram] ON SERVER STATE = START;
```

Blocked process report (cần đặt `blocked process threshold` trước) có ở [Transactions §12](../fundamentals/transactions.md#12-runbook-khi-co-blocking).

<span id="43-oc-file-xevents-bang-t-sql"></span>

### 4.3 Đọc file XEvents bằng T-SQL

```sql
WITH Raw AS (
    SELECT CAST(event_data AS XML) AS x
    FROM sys.fn_xe_file_target_read_file('slow_queries*.xel', NULL, NULL, NULL))
SELECT x.value('(event/@timestamp)[1]', 'datetime2') AS EventTime,
       x.value('(event/data[@name="duration"]/value)[1]', 'bigint') / 1000 AS DurationMs,
       x.value('(event/data[@name="cpu_time"]/value)[1]', 'bigint') / 1000 AS CpuMs,
       x.value('(event/data[@name="logical_reads"]/value)[1]', 'bigint') AS LogicalReads,
       x.value('(event/action[@name="sql_text"]/value)[1]', 'nvarchar(max)') AS SqlText
FROM Raw
ORDER BY EventTime DESC;
```

<span id="44-quy-tac-tranh-tu-gay-su-co-bang-xevents"></span>

### 4.4 Đừng để XEvents tự gây sự cố

| Quy tắc | Vì sao |
|---|---|
| Luôn có predicate hẹp | Session không lọc trên hệ tải cao sinh hàng GB mỗi phút và làm chậm chính instance |
| Dùng `event_file` cho dữ liệu cần giữ | Ring buffer bị ghi đè và khó đọc khi lớn |
| `ALLOW_SINGLE_EVENT_LOSS` | `NO_EVENT_LOSS` khiến engine **chờ** khi buffer đầy, có thể làm treo workload |
| Đặt `max_file_size` và `max_rollover_files` | Không giới hạn thì có ngày đầy đĩa |
| Tránh action đắt cho event dày | `sql_text`, `plan_handle` không miễn phí |
| Tránh event `*_starting` | Nhiều gấp bội event `*_completed` và không có duration |

<span id="5-baseline-thu-dmv-vao-bang"></span>

## 5. Baseline: thu DMV vào bảng

Query Store lo phần query. Phần còn lại (wait, IO theo file, kích thước) cần một job đơn giản:

```sql
CREATE SCHEMA Baseline;
GO
CREATE TABLE Baseline.WaitStats (
    CollectedAt DATETIME2(0) NOT NULL, wait_type NVARCHAR(60) NOT NULL,
    waiting_tasks_count BIGINT NOT NULL, wait_time_ms BIGINT NOT NULL, signal_wait_time_ms BIGINT NOT NULL,
    CONSTRAINT PK_WaitStats PRIMARY KEY CLUSTERED (CollectedAt, wait_type));
CREATE TABLE Baseline.FileStats (
    CollectedAt DATETIME2(0) NOT NULL, database_name SYSNAME NOT NULL, file_name SYSNAME NOT NULL,
    num_of_reads BIGINT NOT NULL, num_of_writes BIGINT NOT NULL,
    io_stall_read_ms BIGINT NOT NULL, io_stall_write_ms BIGINT NOT NULL, size_mb BIGINT NOT NULL,
    CONSTRAINT PK_FileStats PRIMARY KEY CLUSTERED (CollectedAt, database_name, file_name));
GO
CREATE OR ALTER PROCEDURE Baseline.usp_Collect
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @now DATETIME2(0) = SYSDATETIME();
    INSERT Baseline.WaitStats SELECT @now, wait_type, waiting_tasks_count, wait_time_ms, signal_wait_time_ms
    FROM sys.dm_os_wait_stats WHERE waiting_tasks_count > 0;
    INSERT Baseline.FileStats
    SELECT @now, DB_NAME(vfs.database_id), mf.name, vfs.num_of_reads, vfs.num_of_writes,
           vfs.io_stall_read_ms, vfs.io_stall_write_ms, vfs.size_on_disk_bytes / 1048576
    FROM sys.dm_io_virtual_file_stats(NULL, NULL) vfs
    JOIN sys.master_files mf ON vfs.database_id = mf.database_id AND vfs.file_id = mf.file_id;
    DELETE Baseline.WaitStats WHERE CollectedAt < DATEADD(DAY, -90, @now);
    DELETE Baseline.FileStats WHERE CollectedAt < DATEADD(DAY, -90, @now);
END
GO
```

Chạy mỗi 5 phút bằng SQL Agent. Vì các số là cộng dồn, so sánh hai cửa sổ bằng hiệu giữa đầu và cuối mỗi cửa sổ:

```sql
-- Wait trong giờ 9 hôm nay so với giờ 9 hôm qua
WITH Delta AS (
    SELECT wait_type, CAST(CollectedAt AS DATE) AS D, MAX(wait_time_ms) - MIN(wait_time_ms) AS WaitMs
    FROM Baseline.WaitStats
    WHERE DATEPART(HOUR, CollectedAt) = 9
      AND CAST(CollectedAt AS DATE) >= DATEADD(DAY, -1, CAST(SYSDATETIME() AS DATE))
    GROUP BY wait_type, CAST(CollectedAt AS DATE))
SELECT wait_type,
       MAX(CASE WHEN D = CAST(SYSDATETIME() AS DATE) THEN WaitMs END) AS Today,
       MAX(CASE WHEN D <  CAST(SYSDATETIME() AS DATE) THEN WaitMs END) AS Yesterday
FROM Delta GROUP BY wait_type ORDER BY Today DESC;
```

**Dễ nhầm:** nếu instance restart giữa cửa sổ, số cộng dồn tụt về 0 và `MAX - MIN` sai. Lưu kèm `sqlserver_start_time` và bỏ cửa sổ có restart.

<span id="6-ieu-tra-tai-thoi-iem-su-co"></span>

## 6. Điều tra tại thời điểm sự cố

<span id="61-anh-chup-toan-canh"></span>

### 6.1 Ảnh chụp toàn cảnh

```sql
SELECT r.session_id, s.login_name, s.host_name, s.program_name, r.status, r.command,
       r.wait_type, r.wait_resource, r.wait_time / 1000.0 AS WaitSec, r.blocking_session_id,
       r.cpu_time, r.logical_reads, r.granted_query_memory * 8 / 1024 AS GrantMB,
       r.percent_complete, r.open_transaction_count, DB_NAME(r.database_id) AS DbName,
       SUBSTRING(t.text, (r.statement_start_offset / 2) + 1,
           CASE r.statement_end_offset WHEN -1 THEN DATALENGTH(t.text)
                ELSE (r.statement_end_offset - r.statement_start_offset) / 2 + 1 END) AS CurrentStatement
FROM sys.dm_exec_requests r
JOIN sys.dm_exec_sessions s ON r.session_id = s.session_id
OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
WHERE r.session_id <> @@SPID AND s.is_user_process = 1
ORDER BY r.cpu_time DESC;
```

`percent_complete` chỉ có nghĩa với một số lệnh (BACKUP, RESTORE, DBCC CHECKDB, rollback…), nhưng với đúng những lệnh đó thì nó trả lời được câu "còn bao lâu nữa". Công cụ cộng đồng `sp_WhoIsActive` gói gọn phần lớn thông tin này.

<span id="62-tien-o-cua-mot-query-ang-chay"></span>

### 6.2 Tiến độ của một query đang chạy

```sql
SELECT p.session_id, p.physical_operator_name, p.node_id, p.row_count, p.estimate_row_count,
       CAST(100.0 * p.row_count / NULLIF(p.estimate_row_count, 0) AS DECIMAL(10,2)) AS PctOfEstimate
FROM sys.dm_exec_query_profiles p
WHERE p.session_id = 62
ORDER BY p.node_id;
```

`PctOfEstimate` vượt xa 100% là bằng chứng trực tiếp rằng ước lượng số dòng sai, đầu vào cho [Query optimization](query_optimization.md). Từ SQL Server 2019, lightweight query profiling bật sẵn nên DMV này có dữ liệu mà không phải bật gì thêm. Nguồn: [Query profiling infrastructure](https://learn.microsoft.com/en-us/sql/relational-databases/performance/query-profiling-infrastructure?view=sql-server-ver16).

<span id="63-rollback-cho-hay-khong-cho"></span>

### 6.3 Rollback: chờ hay không chờ

`KILL` một transaction lớn làm nó rollback, và rollback không dừng được. Rollback có thể lâu bằng hoặc lâu hơn thời gian đã chạy.

```sql
SELECT session_id, command, percent_complete, estimated_completion_time / 60000.0 AS EstMinLeft
FROM sys.dm_exec_requests WHERE command IN ('KILLED/ROLLBACK', 'ROLLBACK');
```

Với database bật ADR ([Architecture §7.4](../fundamentals/architecture.md#74-accelerated-database-recovery-adr)), rollback gần như tức thì.

<span id="7-kiem-tra-tinh-toan-ven-du-lieu"></span>

## 7. Kiểm tra tính toàn vẹn dữ liệu

```sql
DBCC CHECKDB('SalesDB') WITH NO_INFOMSGS, ALL_ERRORMSGS;           -- đầy đủ
DBCC CHECKDB('SalesDB') WITH PHYSICAL_ONLY, NO_INFOMSGS;           -- nhanh hơn, cho cửa sổ ngắn

-- Lần CHECKDB thành công gần nhất của từng database
SELECT name, DATABASEPROPERTYEX(name, 'LastGoodCheckDbTime') AS LastGoodCheckDb
FROM sys.databases WHERE database_id > 4;

-- Page nghi hỏng (lỗi 823/824/825)
SELECT DB_NAME(database_id) AS DbName, file_id, page_id, event_type, error_count, last_update_date
FROM msdb.dbo.suspect_pages ORDER BY last_update_date DESC;
```

`LastGoodCheckDbTime` trả `1900-01-01` nếu chưa từng chạy thành công. Với database trong Availability Group, nó trả lần chạy thành công trên primary. Nguồn: [DATABASEPROPERTYEX](https://learn.microsoft.com/en-us/sql/t-sql/functions/databasepropertyex-transact-sql?view=sql-server-ver16).

| Nguyên tắc | Lý do |
|---|---|
| `PAGE_VERIFY CHECKSUM` trên mọi database | Không có nó, page hỏng có thể bị đọc mà không ai biết |
| `BACKUP ... WITH CHECKSUM` | Phát hiện hỏng lúc backup, không đợi tới lúc restore |
| CHECKDB có lịch và **có cảnh báo khi lỗi** | Job chạy mà không ai đọc kết quả thì như không kiểm |
| Không dùng `REPAIR_ALLOW_DATA_LOSS` làm phản xạ đầu | Nó xóa dữ liệu để database nhất quán; restore từ backup gần như luôn tốt hơn |

<span id="8-giam-sat-ngoai-instance-prometheus-grafana"></span>

## 8. Giám sát ngoài instance: Prometheus và Grafana

Với hạ tầng container hoặc Kubernetes, cách phổ biến là một exporter cho Prometheus (ví dụ dự án mã nguồn mở `sql_exporter`) chạy truy vấn DMV định kỳ, rồi dựng dashboard và cảnh báo ở Grafana ([Prometheus/Grafana](../../prometheus_grafana/roadmap.md)). Tài khoản của exporter chỉ cần quyền `VIEW SERVER STATE` (cộng `VIEW DATABASE STATE` cho DMV theo database), không cần sysadmin.

| Metric | Nguồn | Cảnh báo khi (điểm khởi đầu, chỉnh theo baseline) |
|---|---|---|
| Batch requests/sec | `sys.dm_os_performance_counters` | Tăng vọt hoặc tụt về 0 |
| Memory grants pending | performance counters | Lớn hơn 0 kéo dài |
| Wait theo loại (hiệu theo cửa sổ) | `sys.dm_os_wait_stats` | Một loại tăng bất thường |
| Độ trễ đọc/ghi theo file | `sys.dm_io_virtual_file_stats` | Vượt rõ baseline của chính file đó |
| Session bị chặn | `sys.dm_exec_requests` | Lớn hơn 0 quá 30 giây |
| Transaction mở lâu nhất | `sys.dm_tran_active_transactions` | Quá 300 giây |
| Log đã dùng | `sys.dm_db_log_space_usage` | Quá 80% |
| Lý do log chưa tái dùng | `sys.databases.log_reuse_wait_desc` | Khác `NOTHING` kéo dài |
| Thời gian từ backup gần nhất | `msdb.dbo.backupset` | Vượt RPO |
| Hàng đợi gửi/redo của AG | `sys.dm_hadr_database_replica_states` | Vượt RPO/RTO |

Ba cảnh báo quan trọng nhất và hay bị quên nhất: **thời gian từ backup gần nhất**, **transaction mở lâu nhất**, và **log_reuse_wait**. Chúng bắt được những sự cố có hậu quả lớn nhất (mất dữ liệu, hết đĩa log) trước khi thành sự cố.

**Dễ nhầm:** ngưỡng độ trễ IO kiểu "data dưới 20 ms, log dưới 5 ms" là quy tắc kinh nghiệm, không phải số Microsoft cam kết. Đĩa NVMe cục bộ và SAN qua mạng có baseline khác nhau cả chục lần; cảnh báo theo độ lệch so với baseline của chính hệ đó.

<span id="9-error-log"></span>

## 9. Error log

```sql
EXEC sys.sp_readerrorlog 0, 1, N'Error';         -- log hiện tại, có chữ 'Error'
EXEC sys.sp_readerrorlog 0, 1, N'Login failed';
EXEC sys.sp_cycle_errorlog;                       -- mở file log mới, tránh một file quá lớn
```

| Thông báo | Nghĩa |
|---|---|
| `... I/O requests taking longer than 15 seconds ...` (lỗi 833) | Đĩa có vấn đề nghiêm trọng |
| `Error: 823/824` | Đọc hoặc kiểm checksum page thất bại: dữ liệu hỏng |
| `Error: 825` | Đọc lại thành công sau khi thử lại: vẫn là cảnh báo sớm của đĩa |
| `The transaction log for database ... is full` | Database đã hoặc sắp dừng nhận ghi |
| `A significant part of sql server process memory has been paged out` | OS đang đẩy bộ nhớ của SQL Server ra đĩa (Windows) |
| `Login failed for user ...` dồn dập | Dò mật khẩu, hoặc ứng dụng cấu hình sai sau deploy |

<span id="10-trade-offs-cua-monitoring"></span>

## 10. Trade-off của monitoring

| Lựa chọn | Được | Mất | Khi nào |
|---|---|---|---|
| XEvents chi tiết, ít lọc | Thấy mọi thứ | Overhead lớn, đầy đĩa | Chỉ trong cửa sổ điều tra ngắn |
| XEvents có predicate hẹp | Overhead thấp, chạy thường trực | Bỏ sót ca dưới ngưỡng | Mặc định cho production |
| Query Store `CAPTURE_MODE = ALL` | Không sót query nào | Tốn chỗ và overhead | Môi trường thử, điều tra |
| Query Store `AUTO` (mặc định 2022) | Cân bằng | Bỏ qua query rất nhẹ | Production |
| Baseline mỗi 1 phút | Mịn | Nhiều dữ liệu | Hệ rất quan trọng |
| Baseline mỗi 5–15 phút | Đủ để so sánh | Bỏ lỡ đột biến ngắn | Mặc định |
| CHECKDB đầy đủ trên production | Yên tâm nhất | Tốn IO và CPU | Database nhỏ và vừa |
| `PHYSICAL_ONLY` + CHECKDB đầy đủ trên bản restore | Ít ảnh hưởng production | Quy trình phức tạp hơn | Database lớn |

<span id="11-runbook-database-cham"></span>

## 11. Runbook: "database chậm"

```text
[0–2 phút] Phân loại
□ dm_exec_requests / sp_WhoIsActive: có blocking không?
   → CÓ   : runbook blocking ở Transactions §12
   → KHÔNG: tiếp
□ Wait nổi bật trong 1–2 phút gần nhất (hiệu, không phải cộng dồn)?
   → PAGEIOLATCH / IO_COMPLETION → độ trễ file và query đọc nhiều nhất
   → SOS_SCHEDULER_YIELD         → query tốn CPU nhất
   → RESOURCE_SEMAPHORE          → memory grant
   → WRITELOG                    → đĩa log, hoặc commit quá dày
   → ASYNC_NETWORK_IO            → phía ứng dụng
   → THREADPOOL                  → blocking lan rộng: tìm root blocker

[2–10 phút] Khoanh vùng
□ Chỉ một query/procedure? (Query Store: 1 giờ gần nhất so với cùng giờ hôm qua)
□ Có thay đổi gần đây? (deploy, index, compat level, patch, cấu hình)
□ OS: CPU, RAM, độ trễ đĩa?
□ Job nền đang chạy? (backup, CHECKDB, rebuild index, ETL)

[10–30 phút] Xử lý
□ Một query đổi plan → force plan tạm (Query optimization §4.3), ghi ngày gỡ
□ Job nền → hoãn hoặc giới hạn
□ tempdb đầy → tìm session chiếm (Architecture §8)

[Sau sự cố]
□ Ghi timeline, bằng chứng, biện pháp, và khi nào gỡ biện pháp tạm
□ Thiếu cảnh báo nào? Thiếu dữ liệu nào? Bổ sung ngay
```

Nguyên tắc xuyên suốt: **thu bằng chứng trước khi can thiệp**. `KILL` giải quyết sự cố nhưng xóa luôn khả năng biết vì sao; chụp request, plan và wait vào bảng trước.

## 12. Tự giải thích theo Feynman

1. `sys.dm_os_wait_stats` cho thấy `PAGEIOLATCH_SH` chiếm 60% tổng wait. Bạn kết luận "đĩa chậm". Kết luận này thiếu những gì?
2. Một wait có tổng 10 giây trong 5 phút. Cần thêm con số nào để biết nghiêm trọng hay không?
3. `ASYNC_NETWORK_IO` cao. Đồng nghiệp đề nghị nâng băng thông mạng. Bạn phản biện thế nào?
4. Job baseline chạy 5 phút một lần, server restart lúc 9:20. Báo cáo "giờ 9 hôm nay" cho số âm hoặc vô lý. Vì sao, và sửa thế nào?
5. Trước khi `KILL` một session đang chặn 200 session khác, bạn cần lưu những gì, và vì sao `KILL` có thể không giải phóng ngay?

**Sai câu nào thì đọc lại:** câu 1 → §3, §3.1 · câu 2 → §3 · câu 3 → §3.1 · câu 4 → §5 · câu 5 → §6.3.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 1, nếu `PAGEIOLATCH_SH` cao nhưng độ trễ đọc của file bình thường, giả thuyết nào còn lại và đo gì tiếp?

??? note "Đáp án 1"

    Thiếu ba thứ. **Cửa sổ thời gian:** số cộng dồn từ lúc khởi động có thể là chuyện của tuần trước; phải lấy hiệu theo cửa sổ sự cố. **Độ trễ thật của file:** so `io_stall_read_ms / num_of_reads` với baseline; đĩa có thể bình thường còn query thì đọc quá nhiều. **Lượng đọc:** `PAGEIOLATCH` cao cũng xảy ra khi một query thiếu index quét cả bảng lớn hơn RAM. Lúc đó chữa ở query, không phải ở đĩa.

??? note "Đáp án 2"

    **Số lần chờ** (`waiting_tasks_count`), để ra thời gian trung bình mỗi lần. 100.000 lần × 0,1 ms là bình thường; 2 lần × 5 giây là sự cố. Thêm nữa là so với cùng cửa sổ trong baseline.

??? note "Đáp án 3"

    `ASYNC_NETWORK_IO` nghĩa là SQL Server đã có kết quả và đang chờ **client lấy đi**. Thường do ứng dụng đọc chậm: xử lý từng dòng trước khi đọc dòng tiếp, lấy quá nhiều dòng không cần, hoặc client bị nghẽn CPU. Kiểm tra bằng cách xem ứng dụng nào (`program_name`), lấy bao nhiêu dòng, và client đang làm gì. Chỉ khi đã loại trừ các khả năng đó mới nghĩ tới mạng.

??? note "Đáp án 4"

    Số trong DMV là cộng dồn và **reset về 0 khi restart**. Trong giờ 9 có mẫu trước restart (lớn) và mẫu sau restart (nhỏ), nên `MAX - MIN` lấy nhầm hai đoạn khác nhau. Sửa: lưu `sqlserver_start_time` cùng mỗi mẫu, chỉ lấy hiệu giữa các mẫu cùng một lần khởi động, và đánh dấu cửa sổ có restart.

??? note "Đáp án 5"

    Lưu: session đó đang chạy câu gì (`most_recent_sql_handle`), `program_name`, `host_name`, `open_transaction_count`, thời điểm transaction bắt đầu, lock đang giữ, và danh sách session bị chặn. Sau khi `KILL` thì những thông tin này mất. `KILL` không giải phóng ngay vì transaction phải **rollback** mọi thay đổi đã làm, và rollback có thể lâu bằng thời gian đã chạy. Trong lúc rollback, lock vẫn được giữ (trừ khi database bật ADR, khi đó rollback gần như tức thì).

<span id="12-ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Partitioning](partitioning.md): quản lý bảng rất lớn, cửa sổ bảo trì.
- [Backup](../administration/backup_recovery.md): cảnh báo backup, kiểm tra backup.
- [HA/DR](../administration/ha_dr.md): giám sát Always On.
- [Prometheus/Grafana](../../prometheus_grafana/roadmap.md): dựng dashboard và cảnh báo.
