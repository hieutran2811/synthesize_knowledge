---
title: "Data Movement, CDC & Integration"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; CDC đo trên 2022-CU28-GDR1 (16.0.4335.5) Linux có SQL Agent; Change Event Streaming là SQL Server 2025 (17.x), đang preview"
source_count: 5
---

# Data Movement, CDC & Integration

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture §7](../fundamentals/architecture.md#7-transaction-log-trai-tim-cua-durability), [Partitioning](../performance/partitioning.md) · Học tiếp: [JDBC](jdbc_java.md), [SQL Server → Debezium](../../data_pipeline/sqlserver_debezium.md).

**Bài này dành cho ai:** người xây luồng đưa dữ liệu vào, ra khỏi SQL Server: nạp lô lớn, đồng bộ sang hệ khác, hoặc phát sự kiện thay đổi cho Kafka.

**Học xong bạn làm được:**

1. Chọn đúng công cụ cho bốn bài toán khác nhau: nạp lớn, biết "dòng nào đổi", biết "đổi thế nào", và đọc dữ liệu ở nơi khác.
2. Giải thích CDC từ log tới change table, và tính được CDC chiếm bao nhiêu trong ngân sách độ trễ của một pipeline.
3. Nhận ra ba sự cố vận hành của CDC: log bị giữ, consumer mất thay đổi vì retention, và thay đổi schema.

Bài chịu trách nhiệm I15 và một phần I07 trong [ma trận roadmap](../roadmap.md). Hành vi ghi "lab L12" đã chạy bằng `docs/sqlserver/labs/run_lab.py` trên **SQL Server 2022 CU28** (kết quả ở `artifacts/runs/t02-lab-2026-12-24-r4`).

<span id="data-movement-cdc-integration"></span>

## 1. Bốn bài toán khác nhau, thường bị gộp làm một

| Bài toán | Câu hỏi đặc trưng | Công cụ |
|---|---|---|
| **Nạp khối lượng lớn** | Đưa 500 triệu dòng vào nhanh nhất thế nào? | `BULK INSERT`, `bcp`, bulk copy, partition switch |
| **Biết dòng nào đã đổi** | Dòng nào đổi từ lần đồng bộ trước? | Change Tracking |
| **Biết đổi thế nào** | Giá trị trước và sau, theo thứ tự? | CDC (và Debezium đọc CDC) |
| **Đọc dữ liệu ở nơi khác** | Đọc mà không chép vào? | Linked server, `OPENROWSET`, data virtualization |

Câu hỏi phân loại đầu tiên: **cần biết "đã đổi" hay "đổi thế nào"?** Chỉ cần đồng bộ trạng thái hiện tại thì Change Tracking đủ và rẻ hơn nhiều. Cần chuỗi sự kiện có giá trị trước, sau thì phải dùng CDC.

## 2. Nạp khối lượng lớn

<span id="21-minimal-logging-ieu-kien-e-bulk-load-nhanh"></span>

### 2.1 Minimal logging: điều kiện để nạp nhanh

Bình thường mỗi dòng chèn vào sinh một log record. **Minimal logging** chỉ ghi việc cấp phát page, nên log nhỏ hơn rất nhiều. Điều kiện chính:

1. Recovery model là SIMPLE hoặc BULK_LOGGED.
2. Có `TABLOCK` trên bảng đích.
3. Bảng đích là heap, hoặc B-tree rỗng (với B-tree đã có dữ liệu, chỉ một phần được ghi log tối thiểu).

Nguồn: [Prerequisites for minimal logging](https://learn.microsoft.com/en-us/sql/relational-databases/import-export/prerequisites-for-minimal-logging-in-bulk-import?view=sql-server-ver16).

```sql
ALTER DATABASE SalesDB SET RECOVERY BULK_LOGGED;
BULK INSERT Staging.Orders FROM '/data/orders_202607.csv'
WITH (FORMAT = 'CSV', FIRSTROW = 2, TABLOCK, BATCHSIZE = 100000, MAXERRORS = 0,
      ERRORFILE = '/data/errors/orders_202607.err');
ALTER DATABASE SalesDB SET RECOVERY FULL;
BACKUP LOG SalesDB TO DISK = '/backup/log/post_bulk.trn';   -- ngay sau đó, để khôi phục được tới thời điểm từ đây
```

Quy trình chuẩn cho nạp lớn vào bảng đã có index:

```text
1. Bảng staging (heap), cùng filegroup với partition đích
2. BULK INSERT vào staging với TABLOCK
3. Kiểm tra chất lượng dữ liệu trên staging (lúc rẻ nhất để phát hiện lỗi)
4. Tạo index trên staging khớp bảng đích, thêm CHECK chặn khoảng
5. SWITCH vào bảng đích: chỉ đổi metadata
```

`INSERT INTO đích SELECT FROM staging` thì ghi log từng dòng, cập nhật mọi index và giữ lock suốt thời gian chạy. Chi tiết SWITCH ở [Partitioning §5](../performance/partitioning.md#5-sliding-window-mau-van-hanh-quan-trong-nhat).

**Dễ nhầm:** trong khoảng BULK_LOGGED có thao tác bulk, **không** khôi phục tới một thời điểm bên trong khoảng đó được. Chỉ đổi khi có cửa sổ nạp có kế hoạch, và chụp log backup ngay trước và sau.

### 2.2 `OPENROWSET(BULK ...)`: linh hoạt hơn `BULK INSERT`

```sql
INSERT INTO Sales.Orders (OrderNo, OrderDate, TenantID, TotalAmount)
SELECT src.OrderNo, TRY_CONVERT(DATETIME2(3), src.OrderDate), src.TenantID, TRY_CONVERT(DECIMAL(19,4), src.TotalAmount)
FROM OPENROWSET(BULK '/data/orders_202607.csv', FORMAT = 'CSV', FIRSTROW = 2,
                FORMATFILE = '/data/format/orders.xml') AS src
WHERE TRY_CONVERT(DATETIME2(3), src.OrderDate) IS NOT NULL;   -- bỏ dòng lỗi thay vì dừng cả lô
```

Cho phép `WHERE`, `JOIN`, đổi kiểu và bỏ dòng lỗi; đổi lại thường không nhanh bằng `BULK INSERT ... TABLOCK` thuần.

<span id="23-bcp-cho-exportimport-tu-dong-lenh"></span>

### 2.3 `bcp` từ dòng lệnh

```bash
bcp "SELECT * FROM SalesDB.Sales.Orders WHERE OrderDate >= '2026-07-01'" queryout /data/orders.dat -S sql1 -U loader -n -b 100000
bcp SalesDB.Staging.Orders in /data/orders.dat -S sql1 -U loader -n -b 100000 -h "TABLOCK" -e /data/orders.err
```

`-n` (định dạng native) nhanh nhất và giữ nguyên kiểu, nhưng chỉ SQL Server đọc được; dùng `-c`/`-w` khi trao đổi với hệ khác. Mật khẩu lấy từ biến môi trường hoặc kho bí mật, không viết thẳng vào lệnh.

<span id="24-tu-java-sqlserverbulkcopy"></span>

### 2.4 Từ Java: bulk copy

```java
try (Connection conn = dataSource.getConnection(); SQLServerBulkCopy bulk = new SQLServerBulkCopy(conn)) {
    SQLServerBulkCopyOptions opts = new SQLServerBulkCopyOptions();
    opts.setBatchSize(100_000);
    opts.setTableLock(true);              // TABLOCK
    opts.setBulkCopyTimeout(600);
    bulk.setBulkCopyOptions(opts);
    bulk.setDestinationTableName("Staging.Orders");
    bulk.writeToServer(new MyRecordBulkData(records));   // implement ISQLServerBulkData
}
```

Bulk copy dùng giao thức bulk của TDS như `bcp`, không đi qua đường `INSERT` từng câu. Lựa chọn một dòng cấu hình `useBulkCopyForBatchInsert=true` ở [JDBC §16](jdbc_java.md#15-ghi-chu-chu-e-tiep-theo).

## 3. Change Tracking: nhẹ, chỉ cho biết "cái gì đã đổi"

```sql
ALTER DATABASE SalesDB SET CHANGE_TRACKING = ON (CHANGE_RETENTION = 3 DAYS, AUTO_CLEANUP = ON);
ALTER TABLE Sales.Orders ENABLE CHANGE_TRACKING WITH (TRACK_COLUMNS_UPDATED = ON);

-- Client giữ một version và hỏi "có gì đổi từ version đó?"
DECLARE @lastVersion BIGINT = 10427;
IF @lastVersion < CHANGE_TRACKING_MIN_VALID_VERSION(OBJECT_ID('Sales.Orders'))
    THROW 50050, 'Version quá cũ: phải nạp lại toàn bộ', 1;     -- BƯỚC KHÔNG ĐƯỢC BỎ

SELECT ct.OrderID, ct.SYS_CHANGE_OPERATION AS Op, ct.SYS_CHANGE_VERSION, o.Status, o.TotalAmount   -- o.* NULL nếu đã xóa
FROM CHANGETABLE(CHANGES Sales.Orders, @lastVersion) AS ct
LEFT JOIN Sales.Orders o ON o.OrderID = ct.OrderID
ORDER BY ct.SYS_CHANGE_VERSION;
SELECT CHANGE_TRACKING_CURRENT_VERSION();   -- lưu lại cho lần sau
```

| Đặc điểm | Hệ quả |
|---|---|
| Chỉ lưu **khóa chính** đã đổi | Phải JOIN về bảng gốc, nên chỉ lấy được **trạng thái hiện tại** |
| Nhiều lần đổi một dòng bị gộp | Lab L13: hai `UPDATE` liên tiếp trên một dòng chỉ hiện **một** dòng `U` |
| Dòng đã xóa | Chỉ biết là đã xóa, không có giá trị cũ |
| Ghi đồng bộ trong transaction | Không cần SQL Agent |
| Hết retention | Version của client cũ không còn hợp lệ; luồng cleanup tự động chạy mỗi 30 phút ([Change Tracking](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-tracking-sql-server?view=sql-server-ver16)) |

Change Tracking đúng cho **đồng bộ một chiều trạng thái hiện tại**: xóa cache, đẩy sang Elasticsearch, đồng bộ ứng dụng di động. Không đúng cho audit hay event sourcing.

**Dễ nhầm:** bỏ bước kiểm tra `CHANGE_TRACKING_MIN_VALID_VERSION` là nguồn lệch dữ liệu im lặng: theo tài liệu, version đã quá hạn có thể cho kết quả **không đầy đủ** mà không báo lỗi. Lab L13 **chưa tái hiện được** trường hợp này trong 75 giây (min valid version vẫn là 0 sau khi ép cleanup); bước kiểm tra vẫn là bắt buộc.

## 4. Change Data Capture (CDC): "đổi thế nào"

```sql
USE SalesDB;
EXEC sys.sp_cdc_enable_db;                                  -- tạo schema cdc và hai job capture, cleanup
EXEC sys.sp_cdc_enable_table
    @source_schema = N'Sales', @source_name = N'Orders',
    @role_name = N'role_cdc_reader',                        -- NULL = ai SELECT được bảng gốc đều đọc được
    @capture_instance = N'Sales_Orders',
    @supports_net_changes = 1;                              -- cần khóa chính hoặc unique index
EXEC sys.sp_cdc_help_jobs;
```

**Dễ nhầm:** CDC chạy bằng **SQL Server Agent**. Trên Linux và container, Agent mặc định tắt; phải bật (biến môi trường `MSSQL_AGENT_ENABLED=true` hoặc `mssql-conf set sqlagent.enabled true`), nếu không change table không bao giờ có dữ liệu.

### 4.1 Đọc thay đổi

```sql
DECLARE @from BINARY(10) = sys.fn_cdc_get_min_lsn('Sales_Orders');
DECLARE @to   BINARY(10) = sys.fn_cdc_get_max_lsn();

SELECT __$start_lsn, __$seqval,
       __$operation,      -- 1 = delete, 2 = insert, 3 = update (trước), 4 = update (sau)
       OrderID, Status, TotalAmount
FROM cdc.fn_cdc_get_all_changes_Sales_Orders(@from, @to, N'all update old')
ORDER BY __$start_lsn, __$seqval;
```

**Số đo (lab L12):** chèn dòng 1 với `Amount = 100`, rồi `UPDATE` thành 120. `'all update old'` trả ba dòng: `2` (insert, 100), `3` (trước update, 100), `4` (sau update, 120). Đây là khác biệt cốt lõi với Change Tracking: có **cả giá trị trước và sau**.

<span id="42-co-che-va-van-hanh"></span>

### 4.2 Cơ chế, độ trễ và ba sự cố vận hành

```text
Transaction ghi bảng → log record vào transaction log
  → capture job đọc log theo chu kỳ, ghi vào cdc.<capture_instance>_CT
  → consumer (Debezium, ETL) đọc change table qua các hàm cdc.fn_*
  → cleanup job (2 giờ sáng mỗi ngày) xóa dòng cũ hơn retention
```

**Default của job (lab L12, `sp_cdc_help_jobs`):** capture `maxtrans = 500`, `maxscans = 10`, `pollinginterval = 5` giây, chạy liên tục; cleanup `retention = 4320` phút (3 ngày), `threshold = 5000`. Nguồn: [About CDC](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-data-capture-sql-server?view=sql-server-ver16).

**Độ trễ (lab L12):** thời gian từ lúc commit tới lúc dòng xuất hiện trong change table, đo năm lần: **1,08 / 5,42 / 5,00 / 4,96 / 5,08 giây**. Capture job quét log, hết việc thì nghỉ `pollinginterval` 5 giây, nên một thay đổi phải chờ **từ 0 tới khoảng 5 giây** trước khi consumer thấy, tùy nó rơi vào đâu trong chu kỳ. Lưu ý: lab chèn dòng mới ngay sau khi phát hiện dòng trước, nên bốn trên năm lần rơi vào đầu chu kỳ nghỉ và đo được gần 5 giây; đó là **trường hợp xấu**, không phải giá trị điển hình. Các default của job lấy từ `sp_cdc_help_jobs` trên lab (`maxtrans` 500, `maxscans` 10); trang About CDC diễn đạt khác ("1000 transactions per scan cycle"), nên với hệ thật hãy đọc `sp_cdc_help_jobs`.

**Phép tính bằng tay cho pipeline:** mục tiêu "commit tới truy vấn đúng ở hệ đích, p95 ≤ 10 giây". Riêng chặng CDC đã tốn tới khoảng 5 giây, còn lại khoảng 5 giây cho Debezium đọc change table (cũng theo chu kỳ poll), Kafka, xử lý luồng và ghi vào đích. Giảm `pollinginterval` (ví dụ 1 giây) cắt được phần lớn chặng đầu, đổi lại capture job quét log dày hơn. Cách tính toàn luồng ở [hợp đồng pipeline](../../data_pipeline/pipeline_contracts.md).

| Sự cố | Cơ chế | Đo được (lab L12) | Xử lý |
|---|---|---|---|
| **Capture job dừng** | Log không được truncate cho tới khi capture đọc qua, **kể cả ở SIMPLE** | Database SIMPLE: `log_reuse_wait_desc = REPLICATION`, log đầy **93,9%** (392 MB). Bật lại job: `NOTHING`, **5,1%** | Cảnh báo khi job dừng và khi `log_reuse_wait_desc = REPLICATION` kéo dài |
| **Consumer chậm hơn retention** | Cleanup xóa change table theo thời gian, **không** chờ consumer đã đọc hay chưa | Đọc từ LSN cũ hơn mức tối thiểu sau cleanup: **lỗi 313** "An insufficient number of arguments were supplied…" | So LSN của consumer với `sys.fn_cdc_get_min_lsn` trước khi đọc; vượt thì phải snapshot lại |
| **Đổi schema** | Capture instance không tự thêm cột mới | — | Tạo capture instance thứ hai (tối đa 2 mỗi bảng), chuyển consumer, xóa instance cũ |

**Dễ nhầm:** lỗi 313 với thông báo "thiếu tham số" là cách CDC báo **mất dữ liệu**. Đừng sửa câu gọi hàm; hãy kiểm tra khoảng LSN.

```sql
EXEC sys.sp_cdc_change_job @job_type = N'capture', @pollinginterval = 1;   -- giảm độ trễ, tốn thêm việc quét log
EXEC sys.sp_cdc_change_job @job_type = N'cleanup', @retention = 4320;      -- phút
SELECT * FROM sys.dm_cdc_log_scan_sessions ORDER BY session_id DESC;       -- độ trễ và thông lượng của capture

-- Đổi schema: thêm capture instance thứ hai, consumer chuyển sang, rồi bỏ instance cũ
EXEC sys.sp_cdc_enable_table @source_schema = N'Sales', @source_name = N'Orders',
     @capture_instance = N'Sales_Orders_v2', @role_name = N'role_cdc_reader';
EXEC sys.sp_cdc_disable_table @source_schema = N'Sales', @source_name = N'Orders', @capture_instance = N'Sales_Orders';
```

<span id="43-cdc-vs-change-tracking"></span>

### 4.3 CDC và Change Tracking

| | Change Tracking | CDC |
|---|---|---|
| Lưu gì | Khóa chính đã đổi | Toàn bộ giá trị trước và sau |
| Cơ chế | Đồng bộ, trong transaction | Bất đồng bộ, job đọc log |
| Cần SQL Agent | Không | **Có** |
| Độ trễ | Không có (đọc ngay sau commit) | Khoảng 5 giây với default (lab L12) |
| Nhiều lần đổi một dòng | Gộp | Giữ từng lần |
| Ảnh hưởng tới log | Không | **Có**: capture dừng là log phình, kể cả SIMPLE |
| Dùng cho | Đồng bộ trạng thái, xóa cache | ETL, luồng sự kiện, Debezium |

## 5. CDC ra Kafka: Debezium

Debezium SQL Server connector **đọc change table của CDC** (không đọc log trực tiếp) rồi đẩy lên Kafka. Phần chi tiết xuyên hệ ở [SQL Server → Debezium](../../data_pipeline/sqlserver_debezium.md).

```json
{
  "connector.class": "io.debezium.connector.sqlserver.SqlServerConnector",
  "database.hostname": "sql1", "database.port": "1433",
  "database.user": "debezium", "database.password": "${file:/opt/secrets:debezium_pw}",
  "database.names": "SalesDB",
  "database.encrypt": "true", "database.trustServerCertificate": "false",
  "topic.prefix": "sqlserver.sales",
  "table.include.list": "Sales.Orders,Sales.OrderItems",
  "snapshot.isolation.mode": "snapshot",
  "decimal.handling.mode": "string",
  "heartbeat.interval.ms": "10000"
}
```

| Cấu hình | Vì sao quan trọng |
|---|---|
| `snapshot.isolation.mode: snapshot` | Snapshot ban đầu không chặn workload; cần `ALLOW_SNAPSHOT_ISOLATION ON` |
| `decimal.handling.mode: string` | Mặc định mã hóa `DECIMAL` thành byte, phía consumer khó dùng |
| `heartbeat.interval.ms` | Giữ offset của connector tiến lên khi bảng ít thay đổi, để lần khởi động lại không bắt đầu từ một LSN đã bị cleanup |

**Dễ nhầm (lỗi phổ biến khi mang kinh nghiệm PostgreSQL sang):** heartbeat của Debezium **không** quyết định việc log SQL Server được truncate. Với SQL Server, log chỉ phụ thuộc vào **capture job của CDC** (lab L12). Rủi ro thật của consumer chậm là chiều ngược lại: cleanup xóa change table sau 3 ngày bất kể Debezium đã đọc chưa, và connector khởi động lại với offset cũ sẽ gặp khoảng LSN không còn.

## 6. Change Event Streaming (SQL Server 2025)

SQL Server 2025 có **Change Event Streaming (CES)**: engine tự gửi sự kiện thay đổi (dạng CloudEvent, JSON hoặc Avro) tới **Azure Event Hubs hoặc Fabric Eventstream**, không cần CDC change table hay Kafka Connect ở giữa. Tính năng **đang ở preview** và hỗ trợ khác nhau giữa các sản phẩm. Nguồn: [Change event streaming](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/change-event-streaming/overview?view=sql-server-ver17).

| | CDC + Debezium | CES (2025, preview) |
|---|---|---|
| Thành phần vận hành | SQL Agent + Kafka Connect + connector | Engine + Event Hubs / Eventstream |
| Chặng trung gian | Log → change table → Kafka | Log → đích |
| Đích | Kafka (bất kỳ) | Azure Event Hubs, Fabric Eventstream |
| Độ chín | Rất chín | Mới, đang preview |

Với hệ đang chạy tốt trên CDC + Debezium và đích là Kafka tự vận hành, chưa có lý do chuyển. Xây mới trên 2025 với đích Azure thì đáng thử nghiệm.

<span id="7-outbox-pattern-khi-can-bao-am-nghiep-vu"></span>

## 7. Outbox pattern: khi cần sự kiện nghiệp vụ

CDC phát mọi thay đổi ở tầng dòng dữ liệu. Nhiều khi ứng dụng cần **sự kiện nghiệp vụ** ("OrderPaid"), không phải "cột Status của một dòng đổi từ PENDING sang PAID". Đó là lúc dùng Outbox.

```sql
CREATE TABLE Outbox.Messages (
    MessageID BIGINT IDENTITY PRIMARY KEY, AggregateId NVARCHAR(100) NOT NULL, EventType NVARCHAR(100) NOT NULL,
    Payload NVARCHAR(MAX) NOT NULL, CreatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(), ProcessedAt DATETIME2(3) NULL,
    INDEX IX_Outbox_Pending (MessageID) WHERE ProcessedAt IS NULL);

-- Ghi nghiệp vụ và sự kiện trong CÙNG transaction
BEGIN TRAN;
    UPDATE Sales.Orders SET Status = 'PAID', PaidAt = SYSUTCDATETIME() WHERE OrderID = @OrderID;
    INSERT Outbox.Messages (AggregateId, EventType, Payload)
    VALUES (CAST(@OrderID AS NVARCHAR(100)), N'OrderPaid',
            (SELECT OrderID, TenantID, TotalAmount, PaidAt FROM Sales.Orders WHERE OrderID = @OrderID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER));
COMMIT;

-- Publisher: nhiều worker không tranh nhau
UPDATE TOP (100) m SET ProcessedAt = SYSUTCDATETIME()
OUTPUT inserted.MessageID, inserted.EventType, inserted.Payload
FROM Outbox.Messages m WITH (ROWLOCK, UPDLOCK, READPAST)
WHERE m.ProcessedAt IS NULL;
```

Outbox giải bài toán **ghi đôi** (dual write): ghi database rồi gửi Kafka bằng hai bước riêng thì một bước có thể thất bại. Với Outbox chỉ có một transaction database.

**Dễ nhầm:** publisher ở trên đánh dấu `ProcessedAt` **trước** khi gửi thành công. Nếu publisher chết sau `UPDATE` mà trước khi gửi, tin bị mất. Cách an toàn: đọc ra, gửi, rồi mới đánh dấu (chấp nhận gửi lặp và yêu cầu consumer idempotent), hoặc để Debezium đọc CDC của chính bảng Outbox.

| Cách gửi | Bảo đảm | Ghi chú |
|---|---|---|
| Worker đọc, gửi, rồi đánh dấu | At-least-once | Consumer phải idempotent |
| Debezium đọc CDC của bảng Outbox | At-least-once | Kết hợp tốt: Outbox cho ngữ nghĩa, CDC cho vận chuyển |

## 8. Truy vấn dữ liệu ở nơi khác

### 8.1 Linked server

```sql
-- SAI: tên bốn phần, SQL Server có thể kéo cả bảng về rồi mới lọc
SELECT * FROM PG_REPORT.reportdb.public.large_table WHERE created_at > '2026-07-01';
-- ĐÚNG: đẩy điều kiện sang server xa
SELECT * FROM OPENQUERY(PG_REPORT, 'SELECT id, created_at, amount FROM public.large_table WHERE created_at > ''2026-07-01''');
```

| Vấn đề | Chi tiết |
|---|---|
| Hiệu năng khó đoán | Không có thống kê của bên xa; plan thường xấu |
| Bảo mật | Credential nằm trong SQL Server; thêm bề mặt tấn công |
| Ghép nối chặt | Bên xa đổi schema thì truy vấn bên này lỗi |
| Distributed transaction | Cần MSDTC |

Thường tốt hơn: đồng bộ phần dữ liệu cần (CDC, ETL), hoặc gọi API ở tầng ứng dụng.

### 8.2 Data virtualization (2022)

```sql
-- Cần bật PolyBase; đọc Parquet trên object storage tương thích S3 mà không chép vào database
CREATE EXTERNAL DATA SOURCE lake WITH (LOCATION = 's3://minio.corp.local:9000/datalake', CREDENTIAL = MinioCred);
SELECT TOP 100 * FROM OPENROWSET(BULK 'orders/year=2026/*.parquet', DATA_SOURCE = 'lake', FORMAT = 'PARQUET') AS o;
```

Hợp cho dữ liệu archive: chuyển partition cũ ra Parquet trên object storage, database chỉ giữ dữ liệu nóng. Nguồn: [Data virtualization](https://learn.microsoft.com/en-us/sql/relational-databases/polybase/polybase-guide?view=sql-server-ver16).

### 8.3 Transactional replication

Replication vẫn hữu ích cho một bài toán: **phân phối một phần dữ liệu tới nhiều đích, gần thời gian thực, có thể khác schema**.

| Cần | Chọn |
|---|---|
| Cả database, HA và đọc | Always On ([HA/DR](../administration/ha_dr.md)) |
| Vài bảng, nhiều đích | Transactional replication |
| Đưa thay đổi vào luồng sự kiện | CDC/Debezium, không phải replication |

Replication cũng giữ log như CDC (`log_reuse_wait_desc = REPLICATION`).

<span id="9-trade-offs"></span>

## 9. Trade-off

| Lựa chọn | Được | Mất | Khi nào |
|---|---|---|---|
| `BULK INSERT ... TABLOCK` + BULK_LOGGED | Nạp nhanh nhất, log nhỏ | Mất khôi phục theo thời điểm trong khoảng đó | Cửa sổ nạp có kế hoạch |
| Staging + SWITCH | Không chặn lâu | Cần thiết kế partition trước | Bảng lớn nạp theo kỳ |
| Change Tracking | Rất nhẹ, không cần Agent | Chỉ trạng thái hiện tại | Đồng bộ một chiều, xóa cache |
| CDC | Giá trị trước, sau, có thứ tự | Cần Agent, độ trễ khoảng 5 giây, giữ log khi job dừng | ETL, luồng sự kiện |
| CDC + Debezium | Hệ sinh thái chín | Nhiều thành phần; consumer chậm quá retention là mất dữ liệu | Kiến trúc sự kiện trên Kafka |
| CES (2025) | Ít thành phần | Preview, đích giới hạn ở Azure | Xây mới trên 2025, đích Azure |
| Outbox | Sự kiện nghiệp vụ, nguyên tử với dữ liệu | Thêm bảng, thêm publisher | Khi tên và nội dung sự kiện quan trọng |
| Linked server | Truy vấn ngay | Hiệu năng khó đoán, ghép nối chặt | Ad-hoc, ít dữ liệu |
| Data virtualization | Không chép dữ liệu | Chậm hơn dữ liệu cục bộ | Archive |

<span id="10-checklist-tich-hop-du-lieu"></span>

## 10. Checklist tích hợp

```text
Chọn công cụ
□ Cần "đã đổi" hay "đổi thế nào"? (Change Tracking / CDC)
□ Cần sự kiện nghiệp vụ hay sự kiện dòng dữ liệu? (Outbox / CDC)
□ Ngân sách độ trễ bao nhiêu, CDC đã chiếm bao nhiêu? (default khoảng 5 giây)
□ Consumer có idempotent không? (mọi cơ chế ở đây đều at-least-once)

Vận hành CDC
□ SQL Agent đang chạy (Linux: phải bật)
□ Cảnh báo khi capture job dừng, và khi log_reuse_wait_desc = REPLICATION kéo dài
□ Consumer so LSN của mình với fn_cdc_get_min_lsn trước khi đọc
□ Retention lớn hơn thời gian tối đa consumer có thể ngừng
□ Quy trình đổi schema bằng capture instance thứ hai

Nạp lớn
□ Về lại FULL sau nạp, có BACKUP LOG ngay
□ ERRORFILE được đọc, không bỏ dòng lỗi trong im lặng

Chung
□ Không credential trong script hay repo
□ Có đối soát định kỳ giữa nguồn và đích (đếm dòng, tổng kiểm theo khoảng)
□ Có quy trình nạp lại toàn bộ khi đích lệch quá xa
```

**Mọi hệ thống đồng bộ đều sẽ lệch vào một lúc nào đó.** Đối soát và nạp lại toàn bộ là phần bắt buộc của thiết kế, không phải phần tùy chọn.

## 11. Tự giải thích theo Feynman

1. Đội muốn "đẩy trạng thái đơn hàng mới nhất sang Elasticsearch" và "lưu lịch sử mọi lần đổi giá". Mỗi việc dùng Change Tracking hay CDC, vì sao?
2. Pipeline cam kết p95 commit tới truy vấn đúng ≤ 10 giây. Không đo gì, CDC với default đã chiếm bao nhiêu, và giảm bằng cách nào?
3. Database ở SIMPLE, log vẫn phình tới đầy. `log_reuse_wait_desc = REPLICATION`. Không có replication nào. Vì sao?
4. Debezium ngừng 4 ngày vì sự cố Kafka. Khởi động lại thì lỗi. Chuyện gì đã xảy ra, và có cứu được dữ liệu 4 ngày không?
5. Đồng nghiệp đề xuất "bật heartbeat của Debezium để log SQL Server không phình". Phản biện.

**Sai câu nào thì đọc lại:** câu 1 → §1, §3, §4 · câu 2 → §4.2 · câu 3 → §4.2 · câu 4 → §4.2, §5 · câu 5 → §5.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 4, nếu retention CDC là 7 ngày thay vì 3, sự cố còn xảy ra không, và cái giá của retention dài là gì?

??? note "Đáp án 1"

    Elasticsearch chỉ cần **trạng thái hiện tại** của đơn hàng: Change Tracking đủ (biết dòng nào đổi, JOIN lấy giá trị hiện tại), nhẹ và không cần Agent. Lịch sử đổi giá cần **giá trị trước và sau theo thứ tự**: phải dùng CDC (`all update old` trả cả bản trước và sau), hoặc temporal table nếu chỉ cần xem trạng thái tại thời điểm.

??? note "Đáp án 2"

    Capture job nghỉ `pollinginterval` 5 giây giữa các lần quét, nên một thay đổi chờ tới khoảng 5 giây (lab L12: 1,08–5,42 giây). Tức khoảng một nửa ngân sách đã hết trước khi Debezium đọc được. Giảm `pollinginterval` (ví dụ 1 giây) bằng `sp_cdc_change_job`, đổi lại capture quét log dày hơn; rồi đo lại từng chặng phía sau (poll của Debezium, Kafka, xử lý, ghi đích).

??? note "Đáp án 3"

    Database có **CDC** đang bật. CDC dùng cơ chế log reader như replication, nên lý do hiện ra là `REPLICATION`. Log không được truncate cho tới khi capture job đọc qua, **kể cả ở SIMPLE** (lab L12: SIMPLE, log đầy 93,9%). Capture job hoặc SQL Agent đang dừng. Bật lại job thì log được tái dùng (lab: về 5,1%).

??? note "Đáp án 4"

    Cleanup job xóa change table cũ hơn retention mặc định **3 ngày**, bất kể Debezium đã đọc chưa. Offset của connector trỏ tới một LSN giờ nhỏ hơn mức tối thiểu của capture instance, nên đọc thì lỗi (với hàm CDC là lỗi 313, lab L12). Dữ liệu thay đổi của khoảng 1 ngày đầu đã mất khỏi change table; không cứu được bằng CDC. Phải snapshot lại (hoặc đối soát với nguồn) để đích về đúng trạng thái. Phòng ngừa: retention dài hơn thời gian ngừng tối đa có thể xảy ra, và cảnh báo khi độ trễ của connector tiến gần retention.

??? note "Đáp án 5"

    Với SQL Server, log chỉ phụ thuộc vào **capture job của CDC**, không phụ thuộc Debezium. Debezium đọc change table, không đọc log. Heartbeat chỉ giúp offset của connector tiến lên khi bảng ít thay đổi, để lần khởi động lại không cần một LSN đã bị cleanup. Câu "heartbeat để log không phình" đúng với PostgreSQL (replication slot), sai với SQL Server.

## 12. Thử trên máy của bạn

Thí nghiệm CDC và Change Tracking nằm trong `docs/sqlserver/labs/run_lab.py` (L12, L13); runner bật SQL Agent trong container:

```bash
python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only L12,L13
```

## 13. Học tiếp

<span id="11-ghi-chu-chu-e-tiep-theo"></span>

- [JDBC](jdbc_java.md): bulk copy, batch từ Java.
- [SQL Server → Debezium](../../data_pipeline/sqlserver_debezium.md) và [hợp đồng pipeline](../../data_pipeline/pipeline_contracts.md).
- [Partitioning](../performance/partitioning.md): staging và SWITCH.
- [SQL Server 2025](../modern/sqlserver_2025.md): Change Event Streaming.
