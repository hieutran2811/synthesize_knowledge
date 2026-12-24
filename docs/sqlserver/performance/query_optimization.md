---
title: "SQL Server Query Optimization"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed, compatibility level 160 trừ khi ghi khác; điều kiện IQP đối chiếu Microsoft Learn view=sql-server-ver16; mục ghi 2025 là SQL Server 2025 (17.x)"
source_count: 9
---

# SQL Server Query Optimization

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Indexing](../fundamentals/indexing.md), [Transactions](../fundamentals/transactions.md) · Học tiếp: [Monitoring](monitoring_troubleshooting.md).

**Bài này dành cho ai:** người đã biết đọc plan và thiết kế index ở [Indexing](../fundamentals/indexing.md), giờ cần xử lý query "lúc nhanh lúc chậm" và plan đổi bất ngờ.

**Học xong bạn làm được:**

1. Giải thích parameter sniffing bằng một ví dụ có số, và chọn đúng cách chữa cho từng phân bố dữ liệu.
2. Dùng Query Store để tìm query tốn nhất, phát hiện plan đổi, và force hoặc gắn hint có kiểm soát.
3. Biết tính năng IQP nào của SQL Server 2022 cần compat level nào và có bật sẵn hay không.

Bài chịu trách nhiệm I06 và một phần I10, I13 trong [ma trận roadmap](../roadmap.md). Điều kiện bật của các tính năng lấy từ Microsoft Learn bản **SQL Server 2022 (16.x)**.

<span id="sql-server-query-optimization"></span>
<span id="1-tuning-la-quan-ly-plan-khong-phai-viet-lai-sql-cho-ep"></span>

## 1. Tuning là quản lý plan

Sau khi index đã hợp lý, phần lớn sự cố hiệu năng còn lại không phải "query viết dở" mà là **plan không khớp với dữ liệu lúc chạy**:

| Nguồn | Biểu hiện |
|---|---|
| Plan được cache cho tham số khác | Cùng procedure, tham số này nhanh, tham số kia chậm hàng trăm lần |
| Ước lượng số dòng sai | Nested loop cho 2 triệu dòng, hoặc hash tràn xuống tempdb |
| Plan đổi sau khi thống kê hoặc phiên bản đổi | "Hôm qua 2 giây, hôm nay 3 phút, không ai deploy gì" |

Công cụ trung tâm là **Query Store**: nó ghi plan nào chạy khi nào, nhanh hay chậm, và còn giữ sau khi restart.

<span id="2-plan-cache-va-tai-su-dung-plan"></span>

## 2. Plan cache và tái sử dụng plan

<span id="21-query-hash-va-plan-reuse"></span>

### 2.1 Plan dùng lại khi nào

Plan được dùng lại khi câu lệnh **giống hệt** (cùng văn bản, cùng kiểu tham số, cùng các `SET` option ảnh hưởng plan). SQL nối chuỗi literal (`WHERE Id = 42`, `WHERE Id = 43`) tạo mỗi giá trị một plan.

```sql
-- Plan cache đang chứa gì
SELECT cp.objtype, COUNT(*) AS PlanCount, SUM(cp.size_in_bytes) / 1048576 AS SizeMB, SUM(cp.usecounts) AS TotalUse
FROM sys.dm_exec_cached_plans cp
GROUP BY cp.objtype ORDER BY SizeMB DESC;

-- Plan ad-hoc chỉ dùng một lần: dấu hiệu SQL không tham số hóa
SELECT COUNT(*) AS SingleUsePlans, SUM(size_in_bytes) / 1048576 AS WastedMB
FROM sys.dm_exec_cached_plans WHERE usecounts = 1 AND objtype = 'Adhoc';
```

Hai cách giảm plan cache phình:

```sql
EXEC sp_configure 'optimize for ad hoc workloads', 1; RECONFIGURE;   -- lần đầu chỉ lưu stub nhỏ
ALTER DATABASE SalesDB SET PARAMETERIZATION FORCED;                  -- biến literal thành tham số
```

`PARAMETERIZATION FORCED` giảm số plan nhưng kéo theo đúng vấn đề parameter sniffing ở mục 3. Cách bền vững là **ứng dụng tham số hóa**: ở JDBC là `PreparedStatement` với `?`, không nối chuỗi ([JDBC](../integration/jdbc_java.md)).

<span id="22-nguyen-nhan-recompile"></span>

### 2.2 Vì sao plan bị biên dịch lại

```sql
SELECT TOP 20 OBJECT_NAME(ps.object_id) AS ProcName, ps.execution_count, ps.plan_generation_num,
       ps.total_worker_time / ps.execution_count AS AvgCpuUs
FROM sys.dm_exec_procedure_stats ps
WHERE ps.plan_generation_num > 1
ORDER BY ps.plan_generation_num DESC;
```

Nguyên nhân hay gặp: thống kê được cập nhật, schema đổi, `WITH RECOMPILE`, bảng tạm thay đổi nhiều.

**Dễ nhầm: "chạy trong SSMS thì nhanh, từ ứng dụng thì chậm".** Các `SET` option khác nhau (ví dụ `ARITHABORT`: SSMS bật, nhiều driver ứng dụng thì không) tạo **hai plan riêng** cho cùng câu SQL. SSMS có plan mới biên dịch cho tham số bạn vừa gõ; ứng dụng dùng plan cũ biên dịch cho tham số khác. Muốn tái hiện đúng, lấy plan của ứng dụng từ Query Store, đừng chạy lại trong SSMS.

<span id="3-parameter-sniffing-van-e-so-mot"></span>

## 3. Parameter sniffing

<span id="31-co-che"></span>

### 3.1 Cơ chế, có số

```sql
CREATE OR ALTER PROCEDURE Sales.usp_GetOrders @TenantID INT
AS
    SELECT OrderID, CustomerID, TotalAmount FROM Sales.Orders WHERE TenantID = @TenantID;
```

Bảng 10 triệu đơn hàng, có index trên `TenantID`. Tenant 1 có 3 triệu đơn; tenant 8842 có 12 đơn.

| Lần chạy đầu với | Optimizer "sniff" và chọn | Dùng lại cho tenant kia | Hậu quả |
|---|---|---|---|
| Tenant 1 (3 triệu dòng) | Quét cả bảng (scan) | Tenant 8842 | Đọc cả bảng để trả 12 dòng |
| Tenant 8842 (12 dòng) | Seek index + 12 lần key lookup | Tenant 1 | **3 triệu lần key lookup**, mỗi lần 3–4 page: khoảng 10 triệu page đọc |

Chiều thứ hai thường tệ hơn. Plan nào được cache phụ thuộc **ai gọi đầu tiên sau mỗi lần plan bị bỏ**, nên sự cố trông như ngẫu nhiên.

<span id="32-phat-hien"></span>

### 3.2 Phát hiện

```sql
-- Thời gian min/max lệch nhau nhiều lần: nghi parameter sniffing
SELECT TOP 20 OBJECT_NAME(qs.object_id) AS ProcName, qs.execution_count,
       qs.min_elapsed_time / 1000 AS MinMs, qs.max_elapsed_time / 1000 AS MaxMs,
       CAST(1.0 * qs.max_elapsed_time / NULLIF(qs.min_elapsed_time, 0) AS DECIMAL(10,1)) AS MaxOverMin,
       SUBSTRING(st.text, (qs.statement_start_offset / 2) + 1, 300) AS QueryText
FROM sys.dm_exec_query_stats qs
CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st
WHERE qs.execution_count > 20 AND qs.min_elapsed_time > 0
ORDER BY MaxOverMin DESC;
```

Trong plan XML, so `ParameterCompiledValue` (giá trị lúc biên dịch) với `ParameterRuntimeValue` (giá trị lần này). Hai giá trị có độ chọn lọc rất khác nhau là bằng chứng.

<span id="33-sau-cach-xu-ly-va-khi-nao-dung-cai-nao"></span>

### 3.3 Sáu cách xử lý

| Cách | Cơ chế | Chi phí | Dùng khi |
|---|---|---|---|
| `OPTION (RECOMPILE)` | Biên dịch mới mỗi lần, biết giá trị thật | CPU biên dịch mỗi lần | Query lệch mạnh, tần suất vừa phải |
| `OPTIMIZE FOR (@p = giá trị)` | Luôn biên dịch cho một giá trị đại diện | Sai với giá trị khác | Một giá trị chiếm phần lớn lưu lượng |
| `OPTIMIZE FOR UNKNOWN` | Dùng mật độ trung bình, bỏ sniffing | Plan "trung bình", không tối ưu cho ai | Phân bố khá đều, cần ổn định |
| Tách procedure theo nhóm | Mỗi nhóm một plan | Thêm code | Phân bố rõ hai nhóm (tenant lớn và nhỏ) |
| Dynamic SQL | Mỗi hình dạng query một plan | Phức tạp hơn | Nhiều tham số tùy chọn |
| **PSP optimization** (2022) | Engine giữ nhiều plan theo dải số dòng | Tự động | Compat 160, predicate bằng (`=`) trên cột lệch phân bố |

```sql
SELECT ... WHERE TenantID = @TenantID OPTION (RECOMPILE);
SELECT ... WHERE TenantID = @TenantID OPTION (OPTIMIZE FOR (@TenantID = 500));
SELECT ... WHERE TenantID = @TenantID OPTION (OPTIMIZE FOR UNKNOWN);
```

**Dễ nhầm:** mẹo "gán tham số vào biến cục bộ để chống sniffing" có tác dụng, nhưng thực chất là `OPTIMIZE FOR UNKNOWN` viết ngầm. Nếu muốn hành vi đó, viết hint ra để người sau hiểu ý định.

<span id="34-parameter-sensitive-plan-optimization-sql-server-2022"></span>

### 3.4 Parameter Sensitive Plan optimization (SQL Server 2022)

Ở compat level **160**, engine có thể giữ **nhiều plan cho cùng một câu lệnh có tham số**. Lần biên dịch đầu, nó dùng histogram để tìm các predicate có tham số mà dữ liệu phân bố lệch, xét **tối đa ba predicate**, rồi tạo một *dispatcher plan* chia giá trị tham số thành các dải số dòng; mỗi dải dùng một *query variant* với plan riêng. Nguồn: [PSP optimization](https://learn.microsoft.com/en-us/sql/relational-databases/performance/parameter-sensitive-plan-optimization?view=sql-server-ver16).

```sql
ALTER DATABASE SalesDB SET COMPATIBILITY_LEVEL = 160;
ALTER DATABASE SCOPED CONFIGURATION SET PARAMETER_SENSITIVE_PLAN_OPTIMIZATION = OFF;   -- tắt riêng nếu gây hồi quy
```

**Dễ nhầm:** PSP chỉ xử lý một số hình dạng predicate. Nó giảm số ca phải can thiệp tay, không thay thế mục 3.3.

<span id="4-query-store-hop-en-cua-database"></span>

## 4. Query Store: hộp đen của database

<span id="41-bat-va-cau-hinh"></span>

### 4.1 Bật và cấu hình

Trên SQL Server 2022, Query Store **bật sẵn ở chế độ READ_WRITE cho database mới tạo**; database nâng cấp từ bản cũ giữ cấu hình cũ. Nguồn: [Query Store](https://learn.microsoft.com/en-us/sql/relational-databases/performance/monitoring-performance-by-using-the-query-store?view=sql-server-ver16).

```sql
ALTER DATABASE SalesDB SET QUERY_STORE = ON;
ALTER DATABASE SalesDB SET QUERY_STORE (
    OPERATION_MODE = READ_WRITE,
    QUERY_CAPTURE_MODE = AUTO,                 -- bỏ qua query không đáng kể
    MAX_STORAGE_SIZE_MB = 2048,
    INTERVAL_LENGTH_MINUTES = 15,
    CLEANUP_POLICY = (STALE_QUERY_THRESHOLD_DAYS = 30),
    SIZE_BASED_CLEANUP_MODE = AUTO,            -- tự dọn khi gần đầy
    WAIT_STATS_CAPTURE_MODE = ON);

SELECT actual_state_desc, desired_state_desc, readonly_reason, current_storage_size_mb, max_storage_size_mb
FROM sys.database_query_store_options;
```

**Dễ nhầm:** khi Query Store đầy mà không dọn được, nó chuyển sang `READ_ONLY` và **ngừng thu** đúng lúc bạn cần. Cảnh báo khi `actual_state_desc` khác `desired_state_desc`.

<span id="42-cac-truy-van-query-store-dung-thuong-xuyen"></span>

### 4.2 Các truy vấn Query Store hay dùng

```sql
-- Top query theo TỔNG thời gian trong 24 giờ
SELECT TOP 20 q.query_id, p.plan_id, OBJECT_NAME(q.object_id) AS ObjectName,
       SUBSTRING(t.query_sql_text, 1, 300) AS QueryText,
       SUM(rs.count_executions) AS Execs,
       SUM(rs.avg_duration * rs.count_executions) / 1000000.0 AS TotalSec,
       SUM(rs.avg_cpu_time * rs.count_executions) / 1000000.0 AS TotalCpuSec,
       SUM(rs.avg_logical_io_reads * rs.count_executions) AS TotalReads
FROM sys.query_store_query q
JOIN sys.query_store_query_text t ON q.query_text_id = t.query_text_id
JOIN sys.query_store_plan p ON q.query_id = p.query_id
JOIN sys.query_store_runtime_stats rs ON p.plan_id = rs.plan_id
JOIN sys.query_store_runtime_stats_interval i ON rs.runtime_stats_interval_id = i.runtime_stats_interval_id
WHERE i.start_time > DATEADD(HOUR, -24, SYSUTCDATETIME())
GROUP BY q.query_id, p.plan_id, q.object_id, t.query_sql_text
ORDER BY TotalSec DESC;

-- Query có nhiều plan với thời gian chênh lớn: nghi plan đổi (regression)
SELECT q.query_id, COUNT(DISTINCT p.plan_id) AS PlanCount,
       MIN(rs.avg_duration) / 1000.0 AS BestAvgMs, MAX(rs.avg_duration) / 1000.0 AS WorstAvgMs
FROM sys.query_store_query q
JOIN sys.query_store_plan p ON q.query_id = p.query_id
JOIN sys.query_store_runtime_stats rs ON p.plan_id = rs.plan_id
GROUP BY q.query_id
HAVING COUNT(DISTINCT p.plan_id) > 1 AND MAX(rs.avg_duration) > 5 * MIN(rs.avg_duration)
ORDER BY WorstAvgMs DESC;

-- Query chờ gì
SELECT TOP 20 ws.wait_category_desc, p.query_id, SUM(ws.total_query_wait_time_ms) AS TotalWaitMs
FROM sys.query_store_wait_stats ws
JOIN sys.query_store_plan p ON ws.plan_id = p.plan_id
GROUP BY ws.wait_category_desc, p.query_id
ORDER BY TotalWaitMs DESC;
```

**Dễ nhầm:** `avg_duration` là trung bình **trong một khoảng thời gian** của Query Store. Muốn tổng thì nhân với `count_executions` rồi mới cộng, như câu đầu.

<span id="43-force-plan"></span>

### 4.3 Force plan

```sql
EXEC sp_query_store_force_plan   @query_id = 42, @plan_id = 7;
EXEC sp_query_store_unforce_plan @query_id = 42, @plan_id = 7;

SELECT p.query_id, p.plan_id, p.is_forced_plan, p.force_failure_count, p.last_force_failure_reason_desc
FROM sys.query_store_plan p WHERE p.is_forced_plan = 1;
```

Force plan là **biện pháp tạm có chủ đích**. `force_failure_count` tăng nghĩa là plan không áp được nữa (index bị xóa, schema đổi) và engine đã lặng lẽ bỏ qua, nên cần cảnh báo trên cột này. Ghi lý do và ngày dự kiến gỡ; không thì hai năm sau không ai dám gỡ.

<span id="44-automatic-tuning"></span>

### 4.4 Automatic tuning

```sql
ALTER DATABASE SalesDB SET AUTOMATIC_TUNING (FORCE_LAST_GOOD_PLAN = ON);

SELECT reason, score, state, is_revertable_action, execute_action_start_time
FROM sys.dm_db_tuning_recommendations ORDER BY score DESC;
```

`FORCE_LAST_GOOD_PLAN` phát hiện plan đổi làm chậm, tự force lại plan tốt trước đó, và tự gỡ nếu plan được force không còn tốt hơn. Trên SQL Server cài trên máy, tính năng này mặc định tắt. Nguồn: [Automatic tuning](https://learn.microsoft.com/en-us/sql/relational-databases/automatic-tuning/automatic-tuning?view=sql-server-ver16).

<span id="45-query-store-hints-sql-server-2022"></span>

### 4.5 Query Store hints (SQL Server 2022)

Trước 2022, muốn gắn hint cho query không sửa được code (ứng dụng đóng, ORM sinh SQL) phải dùng Plan Guide, cú pháp rườm rà. Từ 2022:

```sql
EXEC sys.sp_query_store_set_hints @query_id = 42, @query_hints = N'OPTION (RECOMPILE, MAXDOP 1)';
SELECT * FROM sys.query_store_query_hints;
EXEC sys.sp_query_store_clear_hints @query_id = 42;
```

Đây là công cụ giá trị nhất cho hệ dùng Hibernate/JPA: không thêm `OPTION (...)` vào SQL do ORM sinh ra được, nhưng vẫn gắn hint từ phía database. Nguồn: [Query Store hints](https://learn.microsoft.com/en-us/sql/relational-databases/performance/query-store-hints?view=sql-server-ver16).

**Dễ nhầm:** hint gắn qua Query Store **ẩn với developer**. Ghi lại ở nơi đội phát triển đọc được, nếu không thì sửa code xong vẫn thấy hành vi lạ.

<span id="5-intelligent-query-processing-iqp"></span>

## 5. Intelligent Query Processing (IQP)

IQP là nhóm tính năng engine tự sửa các lỗi ước lượng kinh điển. "Bật rồi mà không thấy tác dụng" hầu hết do **compat level** hoặc **Query Store chưa ở READ_WRITE**. Nguồn: [IQP details](https://learn.microsoft.com/en-us/sql/relational-databases/performance/intelligent-query-processing-details?view=sql-server-ver16).

| Tính năng | Có từ | Điều kiện | Mặc định |
|---|---|---|---|
| Adaptive join, batch mode memory grant feedback, interleaved execution | 2017 | Compat 140 | Bật |
| Batch mode on rowstore, scalar UDF inlining, table variable deferred compilation, row mode memory grant feedback | 2019 | Compat 150 | Bật |
| Memory grant feedback **persistence** và **percentile** | 2022 | Compat **140** trở lên **và Query Store READ_WRITE** | Bật |
| Cardinality estimation (CE) feedback | 2022 | Compat 160, cần Query Store (áp qua cơ chế Query Store hints) | Bật |
| DOP feedback | 2022 | Compat 160, cần Query Store | **Phải tự bật** (`DOP_FEEDBACK = ON`) |
| PSP optimization | 2022 | Compat 160 | Bật |
| Optimized plan forcing | 2022 | Query Store | Bật |
| Optional parameter plan optimization | 2025 | Compat 170 | Xem [2025](../modern/sqlserver_2025.md) |

Nguồn từng tính năng: [memory grant feedback](https://learn.microsoft.com/en-us/sql/relational-databases/performance/intelligent-query-processing-memory-grant-feedback?view=sql-server-ver16), [DOP feedback](https://learn.microsoft.com/en-us/sql/relational-databases/performance/intelligent-query-processing-degree-parallelism-feedback?view=sql-server-ver16), [CE feedback](https://learn.microsoft.com/en-us/sql/relational-databases/performance/intelligent-query-processing-cardinality-estimation-feedback?view=sql-server-ver16).

```sql
ALTER DATABASE SCOPED CONFIGURATION SET DOP_FEEDBACK = ON;
-- Tắt riêng một tính năng khi điều tra hồi quy, giữ nguyên compat level:
ALTER DATABASE SCOPED CONFIGURATION SET CE_FEEDBACK = OFF;
ALTER DATABASE SCOPED CONFIGURATION SET PARAMETER_SENSITIVE_PLAN_OPTIMIZATION = OFF;
```

**Nâng compat level là thay đổi hiệu năng, không chỉ là thay đổi cú pháp.** Cách nâng an toàn:

```text
1. Query Store bật, thu baseline ít nhất một chu kỳ nghiệp vụ
2. Nâng compat level
3. Theo dõi "Regressed Queries" trong Query Store
4. Query nào chậm đi → force plan cũ (tạm), rồi điều tra
5. Nếu cần: giữ compat mới nhưng tắt riêng một tính năng bằng database scoped configuration
```

Cách này tốt hơn lùi cả compat level, vì giữ được các cải tiến khác.

<span id="6-memory-grant-spill-va-song-song-hoa"></span>

## 6. Memory grant, spill và song song

<span id="61-memory-grant"></span>

### 6.1 Memory grant

Hash join, hash aggregate và sort xin bộ nhớ **trước khi chạy**, dựa trên số dòng và độ rộng dòng ước lượng:

| Tình huống | Hậu quả | Dấu hiệu |
|---|---|---|
| Xin quá nhiều | Query khác không được cấp, phải xếp hàng | Wait `RESOURCE_SEMAPHORE`, cảnh báo "excessive grant" |
| Xin quá ít | Tràn dữ liệu xuống tempdb, chậm nhiều lần | Cảnh báo "spill" trên operator |

```sql
SELECT mg.session_id, mg.requested_memory_kb / 1024 AS RequestedMB, mg.granted_memory_kb / 1024 AS GrantedMB,
       mg.max_used_memory_kb / 1024 AS MaxUsedMB, mg.wait_time_ms, mg.dop
FROM sys.dm_exec_query_memory_grants mg
ORDER BY mg.requested_memory_kb DESC;
```

Thứ tự can thiệp: sửa gốc (ước lượng sai, kiểu dữ liệu, hình dạng query), rồi để memory grant feedback tự học, cuối cùng mới hint:

```sql
SELECT ... OPTION (MIN_GRANT_PERCENT = 5, MAX_GRANT_PERCENT = 25);
```

**Dễ nhầm:** cột khai báo `NVARCHAR(4000)` hay `NVARCHAR(MAX)` trong khi dữ liệu thật chỉ vài chục ký tự làm grant phình, vì optimizer tính độ rộng dòng **từ độ dài khai báo**, không đo dữ liệu thật.

<span id="62-song-song-hoa"></span>

### 6.2 Song song

```sql
EXEC sp_configure 'max degree of parallelism', 8; RECONFIGURE;
EXEC sp_configure 'cost threshold for parallelism', 40; RECONFIGURE;   -- mặc định là 5
ALTER DATABASE SCOPED CONFIGURATION SET MAXDOP = 8;                    -- theo database, linh hoạt hơn
SELECT ... OPTION (MAXDOP 1);                                          -- theo query
```

- **MAXDOP:** khuyến nghị của Microsoft dựa trên số CPU logic mỗi NUMA node, thường không quá 8 với OLTP. Từ SQL Server 2019, trình cài trên Windows gợi ý sẵn. Nguồn: [Configure MAXDOP](https://learn.microsoft.com/en-us/sql/database-engine/configure-windows/configure-the-max-degree-of-parallelism-server-configuration-option?view=sql-server-ver16).
- **Cost threshold for parallelism:** mặc định 5 (đơn vị chi phí nội bộ). Với phần cứng hiện nay, mức này làm nhiều query nhỏ chạy song song vô ích. Các giá trị 30–50 hay được dùng làm điểm khởi đầu; đây là kinh nghiệm cộng đồng, không phải khuyến nghị chính thức, nên đo trước và sau.

**Dễ nhầm:** `CXPACKET`/`CXCONSUMER` gần như luôn là **triệu chứng**: các thread của một plan song song không nhận việc đều nhau, thường vì ước lượng sai hoặc dữ liệu lệch. Đặt `MAXDOP 1` cho cả hệ để "chữa" là đánh mất song song cho mọi query lớn.

<span id="7-in-memory-oltp-cho-uong-i-nong"></span>

## 7. In-Memory OLTP cho đường đi nóng

```sql
ALTER DATABASE SalesDB ADD FILEGROUP MemOptFG CONTAINS MEMORY_OPTIMIZED_DATA;   -- mỗi database một cái, không xóa được
ALTER DATABASE SalesDB ADD FILE (NAME = 'SalesDB_MemOpt', FILENAME = '/var/opt/mssql/data/SalesDB_MemOpt') TO FILEGROUP MemOptFG;

CREATE TABLE Session.Cache (
    SessionID UNIQUEIDENTIFIER NOT NULL PRIMARY KEY NONCLUSTERED HASH WITH (BUCKET_COUNT = 2097152),
    UserID INT NOT NULL, Payload NVARCHAR(4000) NULL, ExpiresAt DATETIME2(0) NOT NULL,
    INDEX IX_Cache_Expiry NONCLUSTERED (ExpiresAt)
) WITH (MEMORY_OPTIMIZED = ON, DURABILITY = SCHEMA_AND_DATA);
```

| Chủ đề | Chi tiết |
|---|---|
| Bộ nhớ | Toàn bộ dữ liệu nằm trong RAM; hết RAM là hết ghi |
| `DURABILITY` | `SCHEMA_AND_DATA` bền; `SCHEMA_ONLY` mất dữ liệu khi restart, hợp cho staging hoặc session |
| Hash index | `BUCKET_COUNT` khoảng 1–2 lần số khóa khác nhau; không quét theo khoảng được |
| Range index | Dùng cho `>`, `<`, `ORDER BY` |
| Concurrency | Không lock; ứng dụng **phải** làm lại khi gặp 41302/41305/41325/41301 ([Transactions §10](../fundamentals/transactions.md#10-in-memory-oltp-concurrency-khong-co-lock)) |

Thắng rõ ở: session store, cache, counter tần suất rất cao, bảng staging `SCHEMA_ONLY`, bảng có tranh chấp latch nặng. Không phải công cụ "tăng tốc database" nói chung.

<span id="8-anti-pattern-query-va-cach-sua"></span>

## 8. Anti-pattern query và cách sửa

```sql
-- 1. Hàm bọc cột: không seek được (non-SARGable)
WHERE CONVERT(DATE, CreatedAt) = '2026-07-15'                          -- ✗
WHERE CreatedAt >= '2026-07-15' AND CreatedAt < '2026-07-16'           -- ✓

-- 2. Kiểu tham số khác kiểu cột (chuyển kiểu ngầm), xem Indexing §7.4
WHERE CustomerCode = @c        -- @c là NVARCHAR, cột là VARCHAR: có thể mất seek

-- 3. OR giữa hai cột khác nhau
WHERE CustomerID = @c OR OrderNo = @o                                  -- ✗ thường thành scan
SELECT ... WHERE CustomerID = @c UNION SELECT ... WHERE OrderNo = @o   -- ✓ hai seek

-- 4. Tham số tùy chọn không có RECOMPILE
WHERE (@c IS NULL OR CustomerID = @c) AND (@s IS NULL OR Status = @s)  -- ✗ một plan cho mọi tổ hợp
-- ✓ OPTION (RECOMPILE) hoặc dynamic SQL

-- 5. NOT IN với subquery có NULL: kết quả rỗng mà không báo lỗi
WHERE CustomerID NOT IN (SELECT CustomerID FROM Sales.Orders)          -- ✗
WHERE NOT EXISTS (SELECT 1 FROM Sales.Orders o WHERE o.CustomerID = c.CustomerID)   -- ✓

-- 6. DISTINCT để chữa JOIN nhân dòng
SELECT DISTINCT c.CustomerID, c.Name FROM ...                          -- ✗ che lỗi JOIN
-- ✓ EXISTS, hoặc sửa điều kiện JOIN

-- 7. OFFSET sâu
ORDER BY OrderDate DESC OFFSET 500000 ROWS FETCH NEXT 50 ROWS ONLY     -- ✗ vẫn đọc 500.050 dòng
-- ✓ keyset: nhớ (OrderDate, OrderID) của dòng cuối trang trước
WHERE OrderDate < @lastDate OR (OrderDate = @lastDate AND OrderID < @lastId)
ORDER BY OrderDate DESC, OrderID DESC
OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY;
```

**Phép tính bằng tay cho mục 7.** Trang 10.000 với 50 dòng mỗi trang: `OFFSET` phải đọc và bỏ 499.950 dòng trước khi trả 50. Keyset seek thẳng tới vị trí của dòng cuối trang trước và đọc 50 dòng, nên trang 10.000 nhanh như trang 1. Đổi lại, keyset không nhảy trực tiếp tới "trang 7.342" được.

<span id="9-trade-offs"></span>

## 9. Trade-off

| Biện pháp | Được | Mất | Khi nào |
|---|---|---|---|
| `OPTION (RECOMPILE)` | Plan luôn khớp tham số | CPU biên dịch mỗi lần | Query lệch mạnh, tần suất thấp tới vừa |
| Force plan | Chặn hồi quy ngay | Plan bị đóng băng, có thể lạc hậu | Xử lý sự cố; có ngày gỡ |
| `FORCE_LAST_GOOD_PLAN` | Tự động chống hồi quy | Ít kiểm soát | Production ổn định, có theo dõi |
| Query Store hints | Gắn hint không sửa code | Ẩn với developer | Ứng dụng đóng, ORM |
| Nâng compat level | Có IQP mới | Một số query có thể chậm đi | Có Query Store làm bằng chứng, có đường lui |
| MAXDOP thấp | Ổn định, ít `CXPACKET` | Query lớn chậm hơn | OLTP; không dùng làm thuốc chữa mọi bệnh |
| In-Memory OLTP | Throughput rất cao, không lock | Tốn RAM, nhiều giới hạn, phải làm lại khi xung đột | Một đường đi nóng cụ thể |
| `PARAMETERIZATION FORCED` | Giảm plan cache phình | Sinh parameter sniffing mới | Hệ nhiều SQL ad-hoc không sửa được |

<span id="10-real-world-quy-trinh-tuning-co-ky-luat"></span>

## 10. Quy trình tuning có kỷ luật

```text
1. Chọn query mục tiêu bằng số liệu: Query Store, sắp theo TỔNG thời gian (hoặc tổng CPU)
2. Phân loại "chậm vì gì": sys.query_store_wait_stats (CPU / IO / Lock / Memory / Parallelism)
3. Lấy plan + số đo mốc: SET STATISTICS IO, TIME ON; ghi logical reads, CPU, elapsed
4. Chẩn đoán theo thứ tự:
   a. Chuyển kiểu ngầm?                  → sửa kiểu tham số
   b. Ước lượng lệch đầu tiên ở đâu?     → thống kê, hình dạng query, khóa tăng dần
   c. Key lookup nhiều?                  → INCLUDE
   d. Sort/hash spill?                   → ước lượng hoặc grant
   e. min/max thời gian lệch nhiều lần?  → parameter sniffing
   f. Nhiều plan trong Query Store?      → plan đổi
5. Sửa MỘT thứ, đo lại bằng đúng chỉ số bước 3
6. Kiểm tra tác động phụ (index mới làm ghi chậm bao nhiêu? hint được ghi lại ở đâu?)
7. Ghi lại trước/sau, nguyên nhân, biện pháp, điều kiện gỡ biện pháp tạm
```

**Phép tính bằng tay cho bước 1.** Query A: 60 giây, chạy 1 lần mỗi ngày, tổng 60 giây. Query B: 5 ms, chạy 2.000 lần mỗi giây, tổng 10 giây **mỗi giây**, tức 864.000 giây mỗi ngày. Làm B nhanh hơn 20% tiết kiệm nhiều CPU gấp hàng nghìn lần làm A nhanh hơn 100%.

## 11. Tự giải thích theo Feynman

1. Procedure chạy 30 ms suốt tuần, sáng thứ Hai chạy 40 giây. Không ai deploy. Nêu chuỗi sự kiện có thể dẫn tới chuyện này.
2. Bạn bật compat 160 nhưng không thấy memory grant feedback percentile hoạt động. Kiểm tra gì trước?
3. Đồng nghiệp muốn đặt `MAXDOP 1` cho cả server vì `CXPACKET` chiếm 40% wait. Bạn phản biện thế nào?
4. ORM sinh ra một query cần `OPTION (RECOMPILE)`, nhưng không sửa được code ORM. Làm thế nào, và rủi ro là gì?
5. API danh sách trang 1 mất 20 ms, trang 5.000 mất 4 giây. Giải thích và sửa.

**Sai câu nào thì đọc lại:** câu 1 → §3.1, §4.3 · câu 2 → §5 · câu 3 → §6.2 · câu 4 → §4.5 · câu 5 → §8.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 1, nếu database ở compat 160 và PSP optimization hoạt động cho câu lệnh đó, chuỗi sự kiện còn xảy ra không?

??? note "Đáp án 1"

    Một chuỗi điển hình: cuối tuần job cập nhật thống kê (hoặc restart, hoặc plan bị đẩy khỏi cache vì thiếu bộ nhớ) làm plan cũ bị bỏ. Sáng thứ Hai, lần gọi đầu tiên tình cờ dùng tham số "hiếm" (tenant nhỏ), nên plan seek + key lookup được biên dịch và cache. Các lần gọi sau với tenant lớn dùng lại plan đó và làm hàng triệu key lookup. Kiểm chứng: Query Store có hai plan cho query này, thời điểm đổi plan, và `ParameterCompiledValue` của plan mới. Chữa tạm bằng force plan cũ; chữa gốc bằng một cách ở §3.3 hoặc PSP.

??? note "Đáp án 2"

    Percentile và persistence của memory grant feedback chỉ cần compat **140** trở lên, nhưng bắt buộc **Query Store bật và ở READ_WRITE**. Kiểm tra `sys.database_query_store_options`: `actual_state_desc` có phải `READ_WRITE` không, hay đã chuyển `READ_ONLY` vì đầy. Sau đó xem query có thật sự dùng sort/hash xin bộ nhớ không.

??? note "Đáp án 3"

    `CXPACKET` là thời gian các thread của plan song song chờ nhau, thường vì việc chia không đều (ước lượng sai, dữ liệu lệch), không tự nó là lỗi. `MAXDOP 1` cho cả server làm mọi query lớn (báo cáo, rebuild index) mất song song và chậm đi nhiều lần. Nên: tìm các query song song tốn nhất trong Query Store, sửa ước lượng của chúng; xem lại cost threshold (mặc định 5 làm nhiều query nhỏ chạy song song vô ích); đặt MAXDOP theo NUMA node; dùng `MAXDOP 1` theo từng query hoặc bật DOP feedback nếu cần.

??? note "Đáp án 4"

    Dùng **Query Store hints** (SQL Server 2022): tìm `query_id` của query đó trong Query Store, rồi `sp_query_store_set_hints @query_id = ..., @query_hints = N'OPTION (RECOMPILE)'`. Rủi ro: hint ẩn với developer; nếu ORM đổi văn bản SQL (thêm cột, đổi alias) thì `query_id` mới không có hint. Phải ghi lại, và kiểm tra định kỳ hint còn áp được không.

??? note "Đáp án 5"

    API dùng `OFFSET`: trang 5.000 với 50 dòng mỗi trang phải đọc và bỏ khoảng 250.000 dòng trước khi trả 50, nên thời gian tăng theo số trang. Sửa bằng keyset pagination: client gửi giá trị khóa sắp xếp của dòng cuối trang trước (ví dụ `OrderDate` và `OrderID`), query seek thẳng tới đó và đọc 50 dòng. Cần index đúng thứ tự `(OrderDate DESC, OrderID DESC)`. Đổi lại, không nhảy thẳng tới một số trang bất kỳ được.

<span id="11-ghi-chu-chu-e-tiep-theo"></span>

## 12. Học tiếp

- [Monitoring](monitoring_troubleshooting.md): Extended Events, baseline, runbook.
- [Partitioning](partitioning.md): loại partition và ảnh hưởng tới plan.
- [SQL Server 2025](../modern/sqlserver_2025.md): optional parameter plan optimization và các tính năng mới.
- [JDBC](../integration/jdbc_java.md): tham số hóa, kiểu dữ liệu, fetch size từ phía Java.
