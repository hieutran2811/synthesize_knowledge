---
title: "SQL Server Architecture & Storage Engine"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed, disk-based rowstore; default đối chiếu Microsoft Learn view=sql-server-ver16; mục 2025 ghi rõ; In-Memory OLTP và columnstore chỉ nhắc tới"
source_count: 18
---

# SQL Server Architecture & Storage Engine

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Tổng quan](../sqlserver_knowledge.md) · Học tiếp: [Transactions](transactions.md), [Indexing](indexing.md).

**Bài này dành cho ai:** người đã đọc [Tổng quan](../sqlserver_knowledge.md), muốn hiểu dữ liệu nằm trên đĩa và trong RAM thế nào, để chẩn đoán được khi database chậm hoặc log phình.

**Học xong bạn làm được:**

1. Vẽ được đường đi của một page từ đĩa vào buffer pool, và từ lúc bị sửa tới lúc được ghi lại.
2. Giải thích vì sao một commit bền vững chỉ cần log, và đọc được `log_reuse_wait_desc` khi log phình.
3. Phân loại một sự cố "database chậm" bằng wait stats: chờ CPU, chờ đĩa, hay chờ lock.

Bài chịu trách nhiệm I03, I04, I07 và một phần I05, I10, I11 trong [ma trận roadmap](../roadmap.md). Default lấy từ Microsoft Learn bản **SQL Server 2022 (16.x)**. Khi một hành vi đổi theo phiên bản, bài ghi rõ phiên bản đó.

<span id="sql-server-architecture-storage-engine"></span>
<span id="1-van-e-ma-kien-truc-nay-giai-quyet"></span>

## 1. Vấn đề mà kiến trúc này giải quyết

Một RDBMS phải làm bốn việc cùng lúc:

1. Trả lời nhanh trên dữ liệu lớn hơn RAM nhiều lần.
2. Cho hàng nghìn session ghi đồng thời mà không hỏng dữ liệu.
3. Không mất transaction đã báo "OK" khi máy sập.
4. Khôi phục được về một thời điểm trong quá khứ khi có người xóa nhầm.

Mỗi thành phần bên dưới tồn tại vì ít nhất một yêu cầu:

| Thành phần | Phục vụ yêu cầu | Bằng cách |
|---|---|---|
| Page 8 KiB + buffer pool | 1 | Chỉ giữ page hay dùng trong RAM |
| Lock manager, row version | 2 | Điều phối ai được đọc, ai được ghi |
| Transaction log (WAL) + checkpoint | 3 | Ghi ý định thay đổi trước, ghi page sau |
| Log backup, chuỗi LSN | 4 | Giữ đủ lịch sử để phát lại tới một thời điểm |

Khi debug, câu hỏi hữu ích nhất là: **thành phần nào trong chuỗi đang là nút cổ chai?**

<span id="2-sqlos-tang-bi-bo-qua-nhieu-nhat"></span>

## 2. SQLOS: ai được chạy trên CPU

SQLOS là lớp trong SQL Server tự lập lịch công việc của mình theo kiểu **hợp tác** (cooperative): một worker chạy tới khi tự nhường chỗ. Hệ điều hành vẫn lập lịch các thread của process như bình thường; SQLOS chỉ quyết định thread nào trong SQL Server được giữ scheduler. Nguồn: [Thread and task architecture](https://learn.microsoft.com/en-us/sql/relational-databases/thread-and-task-architecture-guide?view=sql-server-ver16).

| Khái niệm | Nghĩa | Vì sao cần biết |
|---|---|---|
| **Scheduler** | Một hàng đợi điều phối, thường ứng với một CPU logic | MAXDOP và NUMA tính theo scheduler |
| **Worker** | Thread thực thi công việc | Hết worker thì request mới chờ wait `THREADPOOL` |
| **Task** | Một đơn vị công việc của request | Một query song song có nhiều task |
| **Yield** | Worker tự nhường scheduler sau một quantum | `SOS_SCHEDULER_YIELD` nghĩa là đã nhường và đang chờ chạy lại |

Ba trạng thái của một worker giải thích gần hết biểu đồ wait:

```text
RUNNING   → đang chiếm scheduler (dùng CPU)
SUSPENDED → đang chờ tài nguyên: đọc đĩa, lock, memory grant, mạng
RUNNABLE  → tài nguyên đã có, đang xếp hàng chờ tới lượt CPU
```

Thời gian ở RUNNABLE gọi là **signal wait**. Signal wait cao nghĩa là thiếu CPU. Thời gian ở SUSPENDED là **resource wait**, và tên wait cho biết chờ tài nguyên gì:

| Wait | Đang chờ | Hướng đi |
|---|---|---|
| `PAGEIOLATCH_*` | Đọc page từ đĩa vào RAM | Thiếu RAM, đĩa chậm, hoặc query đọc quá nhiều |
| `LCK_M_*` | Lock của session khác | [Transactions](transactions.md) |
| `WRITELOG` | Ghi log xuống đĩa khi commit | Mục 7 |
| `RESOURCE_SEMAPHORE` | Bộ nhớ cho sort/hash (memory grant) | [Query optimization](../performance/query_optimization.md) |
| `PAGELATCH_*` | Page **đã ở trong RAM** nhưng nhiều thread cùng tranh | Mục 4.2 và mục 8 |

```sql
SELECT
    SUM(signal_wait_time_ms)                AS SignalWaitMs,   -- chờ CPU
    SUM(wait_time_ms - signal_wait_time_ms) AS ResourceWaitMs, -- chờ tài nguyên
    CAST(100.0 * SUM(signal_wait_time_ms) / NULLIF(SUM(wait_time_ms), 0) AS DECIMAL(5,2)) AS SignalPct
FROM sys.dm_os_wait_stats;
```

**Dễ nhầm:**

- `sys.dm_os_wait_stats` **cộng dồn từ lúc khởi động** (hoặc lần reset gần nhất). Muốn biết chuyện gì xảy ra trong 10 phút vừa qua thì chụp hai lần rồi lấy hiệu. Nguồn: [sys.dm_os_wait_stats](https://learn.microsoft.com/en-us/sql/relational-databases/system-dynamic-management-objects/sys-dm-os-wait-stats-transact-sql?view=sql-server-ver16).
- `SOS_SCHEDULER_YIELD` cao thường là query quét nhiều dùng nhiều CPU, không phải "worker không chịu nhường".
- Không có ngưỡng phần trăm signal wait chung cho mọi hệ thống. So với baseline của chính hệ đó.

<span id="3-relational-engine-uong-i-cua-mot-query"></span>

## 3. Relational Engine: đường đi của một query

<span id="31-bon-buoc-va-buoc-nao-co-the-bo-qua"></span>

### 3.1 Bốn bước, và bước nào được bỏ qua

```text
1. Parse     → kiểm tra cú pháp, tạo cây cú pháp
2. Algebrize → phân giải tên bảng/cột, kiểm tra quyền, gắn kiểu dữ liệu
3. Optimize  → sinh nhiều phương án, chọn plan có chi phí ước lượng thấp
4. Execute   → chạy plan, đọc/ghi qua Storage Engine
```

Bước 3 đắt nhất, nên SQL Server cố không làm lại: plan được giữ trong **plan cache**. Lần sau gặp cùng câu query (cùng văn bản, cùng tham số hóa), engine dùng lại plan cũ. Đây vừa là lý do query lặp lại chạy nhanh, vừa là nguồn của lớp sự cố khó nhất: plan tốt cho tham số lần đầu nhưng tệ cho tham số sau (parameter sniffing, xem [Query optimization](../performance/query_optimization.md)).

<span id="32-optimizer-la-cost-based-khong-phai-rule-based"></span>

### 3.2 Optimizer chọn theo chi phí ước lượng

Optimizer không tìm plan tốt nhất tuyệt đối. Nó tìm plan **đủ tốt trong thời gian ngắn**, dựa trên:

| Đầu vào | Lấy từ đâu | Sai khi nào |
|---|---|---|
| Số dòng ước lượng | Thống kê (histogram, density) | Thống kê cũ, dữ liệu lệch, biến cục bộ |
| Mô hình chi phí | Công thức nội bộ về CPU và IO | Giả định phần cứng chung, không đo máy của bạn |
| Index có sẵn | Metadata | Thiếu index thì chỉ còn scan |
| Compatibility level | Cấu hình database | Đổi level là đổi cách ước lượng số dòng |

**Estimated cost là đơn vị nội bộ, không phải giây.** Khi tuning, so **số dòng thực tế với số dòng ước lượng** và đọc số đo runtime:

```sql
SET STATISTICS IO, TIME ON;
SELECT * FROM Sales.Orders WHERE CustomerID = 1;
-- logical reads  = số page đọc từ buffer pool (ổn định giữa các lần chạy)
-- physical reads = số page phải đọc từ đĩa (phụ thuộc cache nóng hay lạnh)
```

<span id="4-storage-engine-page-extent-allocation"></span>

## 4. Page, extent và allocation

<span id="41-page-8kb-la-on-vi-cua-moi-thu"></span>
<span id="41-data-page-8-kib-va-pham-vi-io"></span>

### 4.1 Page 8 KiB: đơn vị đọc ghi dữ liệu

Data file được chia thành page 8 KiB (8.192 byte). Engine luôn đọc và ghi cả page; một lần IO có thể chở nhiều page liền nhau. Nguồn: [Pages and extents](https://learn.microsoft.com/en-us/sql/relational-databases/pages-and-extents-architecture-guide?view=sql-server-ver16).

```text
Page 8.192 byte
├── Header 96 byte     (page id, loại page, LSN lần sửa cuối, chỗ trống…)
├── Dữ liệu các dòng   (tối đa 8.060 byte cho một dòng in-row)
└── Slot array ở cuối  (mỗi dòng 2 byte offset, đọc từ cuối lên)
```

Một dòng vượt 8.060 byte thì cột độ dài thay đổi bị đẩy ra page riêng (row-overflow). Cột `varchar(max)`, `nvarchar(max)`, `varbinary(max)` lớn nằm ở page LOB.

**Phép tính bằng tay: vì sao seek chỉ đọc 3–4 page.** Clustered index là một B-tree. Page lá chứa dòng dữ liệu; page trung gian chỉ chứa khóa và con trỏ tới page con. Với khóa `BIGINT`, mỗi mục ở page trung gian khoảng 15 byte (8 byte khóa, 6 byte con trỏ page, 1 byte phần quản lý). Một page trung gian chứa khoảng **500 mục**.

| Số tầng trung gian | Số page lá có thể trỏ tới | Số dòng (150 dòng mỗi page lá) |
|---|---|---|
| 1 (chỉ gốc) | 500 | 75.000 |
| 2 | 250.000 | 37,5 triệu |
| 3 | 125 triệu | khoảng 19 tỷ |

Bảng 100 triệu dòng cần 2–3 tầng trung gian, nên tìm một `OrderID` đọc **3–4 page**: gốc, một hai tầng giữa, rồi lá. Quét cả bảng thì đọc khoảng 670.000 page. Đó là khoảng cách giữa seek và scan.

Các loại page hay xuất hiện trong thông báo lỗi và wait:

| Loại | Chứa gì |
|---|---|
| Data | Dòng của heap, hoặc tầng lá của clustered index |
| Index | Page của B-tree (nonclustered, hoặc tầng trên của clustered) |
| LOB / row-overflow | Dữ liệu lớn và phần tràn của dòng |
| PFS | Mức đầy của từng page trong một dải page |
| GAM / SGAM | Bản đồ extent đã cấp phát |
| IAM | Extent nào thuộc về object nào |
| DCM / BCM | Extent nào đã đổi từ lần full backup gần nhất / từ thao tác bulk |

**DCM là cơ chế đằng sau differential backup.** SQL Server không so sánh dữ liệu: nó đọc bitmap "extent nào đã đổi từ lần full backup gần nhất". Vì vậy differential nhanh, nhưng phình dần cho tới lần full backup kế tiếp.

<span id="42-extent-va-tranh-chap-allocation-page"></span>

### 4.2 Extent và tranh chấp trên page cấp phát

```text
Extent = 8 page liên tiếp = 64 KiB
  Uniform extent: cả 8 page thuộc một object
  Mixed extent:   chia cho nhiều object nhỏ
```

Từ SQL Server 2016, database người dùng và tempdb **cấp phát bằng uniform extent**, trừ 8 page đầu của một chuỗi IAM. Nguồn: [Pages and extents](https://learn.microsoft.com/en-us/sql/relational-databases/pages-and-extents-architecture-guide?view=sql-server-ver16).

Cấp phát một page mới phải cập nhật PFS, GAM hoặc SGAM. Khi rất nhiều session cùng tạo và xóa bảng tạm, các page này thành điểm nóng: wait `PAGELATCH_UP` trên page `2:1:1` (PFS) hoặc `2:1:3` (SGAM) của tempdb.

**SQL Server 2022 giảm tranh chấp này:** GAM và SGAM được cập nhật đồng thời (system page latch concurrency enhancements), áp dụng cho mọi database và có lợi nhất cho tempdb. Nguồn: [tempdb database](https://learn.microsoft.com/en-us/sql/relational-databases/databases/tempdb-database?view=sql-server-ver16).

**Dễ nhầm:** `PAGEIOLATCH_*` và `PAGELATCH_*` chỉ khác hai chữ "IO" nhưng là hai vấn đề khác nhau.

| Wait | Page ở đâu | Cách xử lý |
|---|---|---|
| `PAGEIOLATCH_*` | Đang được đọc **từ đĩa** | Thêm RAM, đĩa nhanh hơn, giảm logical reads |
| `PAGELATCH_*` | **Đã ở RAM**, nhiều thread tranh nhau | Giảm điểm nóng: thêm file tempdb, đổi thiết kế khóa, bật memory-optimized tempdb metadata |

<span id="43-lenh-soi-cau-truc-vat-ly"></span>

### 4.3 Soi cấu trúc vật lý

```sql
-- Dung lượng theo loại allocation unit (heap và rowstore)
SELECT au.type_desc,
       SUM(au.total_pages) * 8 / 1024 AS TotalMB,
       SUM(au.used_pages)  * 8 / 1024 AS UsedMB
FROM sys.allocation_units au
JOIN sys.partitions p
  ON (au.type IN (1, 3) AND au.container_id = p.hobt_id)     -- IN_ROW, ROW_OVERFLOW
  OR (au.type = 2       AND au.container_id = p.partition_id) -- LOB
WHERE p.object_id = OBJECT_ID('Sales.Orders')
GROUP BY au.type_desc;

-- Số tầng và số page mỗi tầng của index (chế độ DETAILED đọc toàn bộ index, đừng chạy trên bảng lớn giờ cao điểm)
SELECT index_id, index_level, page_count, record_count
FROM sys.dm_db_index_physical_stats(DB_ID(), OBJECT_ID('Sales.Orders'), 1, NULL, 'DETAILED');
```

Câu thứ hai là cách kiểm phép tính "3–4 page" ở mục 4.1 trên dữ liệu thật: số dòng trả về chính là số tầng của B-tree. Nguồn: [sys.allocation_units](https://learn.microsoft.com/en-us/sql/relational-databases/system-catalog-views/sys-allocation-units-transact-sql?view=sql-server-ver16), [sys.dm_db_index_physical_stats](https://learn.microsoft.com/en-us/sql/relational-databases/system-dynamic-management-views/sys-dm-db-index-physical-stats-transact-sql?view=sql-server-ver16).

<span id="5-buffer-pool-va-bo-nho"></span>

## 5. Buffer pool và bộ nhớ

<span id="51-buffer-pool-lam-gi"></span>

### 5.1 Buffer pool làm gì

```text
Query cần page P
   ├── P có trong buffer pool → đọc RAM (logical read)
   └── P không có            → đọc đĩa vào pool (physical read), rồi đọc RAM

Ghi:
   UPDATE sửa page trong RAM → page thành "dirty", chưa ghi đĩa
   Log record của thay đổi phải xuống đĩa TRƯỚC page dirty (WAL)
   Page dirty được ghi sau, bởi checkpoint hoặc lazy writer
```

| Thành phần | Vai trò |
|---|---|
| **Checkpoint** | Định kỳ ghi page dirty xuống data file, để recovery sau sập có ít log phải phát lại |
| **Lazy writer** | Khi thiếu buffer trống: chọn page ít dùng để bỏ, ghi xuống trước nếu page đó dirty |
| **Read-ahead** | Đoán trước page sắp cần và đọc sẵn; rất quan trọng với scan lớn |

Database tạo từ SQL Server 2016 trở đi dùng **indirect checkpoint** theo mặc định: engine ghi page dirty liên tục để giữ thời gian recovery quanh mục tiêu `TARGET_RECOVERY_TIME`, thay vì dồn một đợt ghi lớn. Kiểm tra giá trị thật bằng cột `target_recovery_time_in_seconds` trong `sys.databases`. Nguồn: [Database checkpoints](https://learn.microsoft.com/en-us/sql/relational-databases/logs/database-checkpoints-sql-server?view=sql-server-ver16).

<span id="52-cau-hinh-memory"></span>

### 5.2 Cấu hình bộ nhớ

Mặc định `max server memory` là **2.147.483.647 MB**, nghĩa là gần như không giới hạn: SQL Server lấy RAM tới khi OS báo thiếu. Microsoft khuyến nghị đặt khoảng **75% RAM còn lại sau các process khác**; từ SQL Server 2019, trình cài trên Windows tự gợi ý một con số. Nguồn: [Server memory configuration](https://learn.microsoft.com/en-us/sql/database-engine/configure-windows/server-memory-server-configuration-options?view=sql-server-ver16).

```sql
-- Đang dùng bao nhiêu
SELECT physical_memory_in_use_kb / 1024 AS MemoryUsedMB,
       process_physical_memory_low      AS OsSaysMemoryLow
FROM sys.dm_os_process_memory;

-- Mỗi database đang chiếm bao nhiêu trong buffer pool, bao nhiêu là dirty
SELECT DB_NAME(database_id) AS DatabaseName,
       COUNT(*) * 8 / 1024 AS CachedMB,
       SUM(CASE WHEN is_modified = 1 THEN 1 ELSE 0 END) * 8 / 1024 AS DirtyMB
FROM sys.dm_os_buffer_descriptors
GROUP BY database_id
ORDER BY CachedMB DESC;

-- Đặt giới hạn (ví dụ máy 32 GB, chỉ chạy SQL Server)
EXEC sp_configure 'show advanced options', 1; RECONFIGURE;
EXEC sp_configure 'max server memory (MB)', 24576; RECONFIGURE;
```

| Chỉ số | Ý nghĩa | Đọc thế nào |
|---|---|---|
| Page Life Expectancy | Số giây một page dự kiến còn ở trong pool | Giá trị tuyệt đối ít nghĩa; **giảm mạnh và kéo dài** mới là tín hiệu |
| Memory Grants Pending | Số query đang chờ bộ nhớ cho sort/hash | Lớn hơn 0 kéo dài là nghẽn thật |
| Buffer cache hit ratio | Tỉ lệ đọc trúng cache | Hầu như luôn trên 99%, gần như vô dụng để chẩn đoán |

Ngoài buffer pool, hai vùng nhớ hay gây chuyện:

- **Plan cache:** nhiều câu SQL ad-hoc không tham số hóa làm plan cache phình, đẩy page dữ liệu ra khỏi RAM.
- **Memory grant:** sort và hash xin bộ nhớ trước khi chạy. Xin quá nhiều thì query khác xếp hàng (`RESOURCE_SEMAPHORE`); xin quá ít thì tràn xuống tempdb (spill).

**Dễ nhầm:** SQL Server giữ RAM đã lấy và không trả lại ngay khi rảnh. "SQL Server dùng 95% RAM" trên một máy chỉ chạy SQL Server là bình thường. Vấn đề là khi OS hoặc process khác **thiếu** RAM.

<span id="6-data-file-filegroup-va-cach-bo-tri"></span>

## 6. Data file, filegroup và autogrowth

| Đuôi file | Là gì | Số lượng |
|---|---|---|
| `.mdf` | Primary data file | Đúng 1 |
| `.ndf` | Secondary data file | 0 tới n |
| `.ldf` | Transaction log | 1 là đủ; thêm file log **không** tăng tốc vì log ghi tuần tự |

Filegroup là nhóm data file, và là đơn vị đặt bảng, index hay partition. Lý do thật để dùng nhiều filegroup, theo giá trị thực tế:

1. **Piecemeal restore:** khôi phục filegroup quan trọng trước, đưa database online sớm ([Backup](../administration/backup_recovery.md)).
2. **Tách dữ liệu nóng và lạnh** lên đĩa khác nhau qua partition ([Partitioning](../performance/partitioning.md)).
3. Chia IO qua nhiều volume. Lợi ích này nhỏ dần trên NVMe/SAN hiện đại.

<span id="61-autogrowth-cau-hinh-mac-inh-luon-can-sua"></span>

### 6.1 Autogrowth và Instant File Initialization

```sql
ALTER DATABASE SalesDB MODIFY FILE (NAME = 'SalesDB_Data1', FILEGROWTH = 1GB);   -- MB cố định, không %
```

Khi file grow, phần mới phải được ghi số 0 (zero-out) trước khi dùng, trừ khi có **Instant File Initialization (IFI)**:

| File | IFI trên SQL Server 2022 | Nguồn |
|---|---|---|
| Data file | Có, nếu tài khoản service có quyền *Perform volume maintenance tasks* trên Windows | [IFI](https://learn.microsoft.com/en-us/sql/relational-databases/databases/database-instant-file-initialization?view=sql-server-ver16) |
| Log file, mỗi lần grow **≤ 64 MB** | **Có**, mọi edition, không cần quyền trên (mới từ 2022) | như trên |
| Log file, mỗi lần grow > 64 MB | Không: phải zero-out, session chờ trong lúc đó | như trên |

Database mới có autogrowth mặc định 64 MB cho cả data và log (lab L2 xác nhận trên 2022 CU28).

**Dễ nhầm:**

- "Log luôn phải zero-out" đúng tới SQL Server 2019, **sai từ 2022** với bước grow ≤ 64 MB.
- Trên Linux, cột `instant_file_initialization_enabled` của `sys.dm_server_services` trả `N` (lab L0), trong khi error log lúc khởi động ghi `Database Instant File Initialization: enabled` (lab L3). Trên Linux, tin error log, không tin cột DMV đó.
- Growth theo phần trăm làm mỗi lần grow lớn dần và khó đoán thời điểm; growth quá nhỏ làm grow liên tục.

<span id="7-transaction-log-trai-tim-cua-durability"></span>

## 7. Transaction log: nơi quyết định độ bền

<span id="71-write-ahead-logging"></span>

### 7.1 Write-Ahead Logging

```text
Quy tắc WAL: log record của một thay đổi phải xuống đĩa TRƯỚC page dữ liệu tương ứng.
Fully durable COMMIT: chờ log của transaction xuống đĩa rồi mới trả "OK".
Delayed durable COMMIT: trả "OK" trước; log được ghi khi buffer đầy hoặc có sự kiện flush.

Mỗi log record có LSN (Log Sequence Number) tăng dần.
LSN dùng cho: crash recovery, log backup, restore tới thời điểm, CDC, Always On, replication.
```

Nguồn: [Transaction log architecture](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-log-architecture-and-management-guide?view=sql-server-ver16), [Control transaction durability](https://learn.microsoft.com/en-us/sql/relational-databases/logs/control-transaction-durability?view=sql-server-ver16).

Hệ quả cho hiệu năng: mỗi commit bền vững chờ một lần ghi log. Nhiều session commit cùng lúc được gom vào chung một lần ghi, nên throughput cao hơn số lần ghi. Khi `WRITELOG` nổi bật, đo cùng lúc độ trễ ghi của file log (`sys.dm_io_virtual_file_stats`) và số commit mỗi giây trước khi kết luận "đĩa log chậm". Ứng dụng commit từng dòng một là nguyên nhân hay gặp không kém.

<span id="72-vlf-cau-truc-ben-trong-log"></span>

### 7.2 VLF và lý do log không được tái dùng

File log không phải một khối liền. Nó chia thành các **Virtual Log File (VLF)**. Log được ghi vòng tròn: VLF nào không còn ai cần thì được tái dùng ("truncate" log, file không nhỏ đi).

Số VLF tạo ra phụ thuộc kích thước mỗi lần grow. Microsoft Learn ghi: từ SQL Server 2022, mỗi lần grow **≤ 64 MB tạo 1 VLF**; ngoài ra theo quy tắc từ bản 2014 (grow nhỏ hơn 1/8 kích thước log thì 1 VLF; nếu không thì dưới 64 MB 4 VLF, 64 MB tới 1 GB 8 VLF, trên 1 GB 16 VLF). Nguồn: [Transaction log architecture](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-log-architecture-and-management-guide?view=sql-server-ver16).

**Số đo khác tài liệu (lab L3, L3b, SQL Server 2022 CU28 16.0.4335.5 trên Linux):**

| Lần grow | Log trước đó | VLF mới tạo |
|---|---|---|
| +64 MB (autogrowth, 4 lần liên tiếp) | 8 MB rồi lớn dần | **4 VLF × 16 MB** mỗi lần |
| +64 MB (grow tay) | 8 MB | **4 VLF × 16 MB** |
| +32 MB | 72 MB | 4 VLF × 8 MB |
| +64 MB | 104 MB | 4 VLF × 16 MB |
| +1.024 MB | 168 MB | 8 VLF × 128 MB |
| +64 MB | 1.192 MB (64 MB nhỏ hơn 1/8) | **1 VLF** × 64 MB |

Lần chạy lại r9 cho cùng kết quả (log 4 VLF lúc tạo, 20 VLF sau các lần grow 64 MB), và sau khi có full backup thì `log_reuse_wait_desc` = `LOG_BACKUP`, đúng với bảng chẩn đoán bên dưới. Trên build này, grow ≤ 64 MB **không** tạo 1 VLF như tài liệu viết; kết quả khớp quy tắc từ bản 2014 (với 64 MB rơi vào nhóm "4 VLF"). Chưa rõ quy tắc mới áp dụng trong điều kiện nào; khi cần con số chắc chắn, đo trên đúng instance của bạn bằng `sys.dm_db_log_info`.

Hàng nghìn VLF làm chậm khởi động database, log backup và recovery. Cách phòng không phụ thuộc vào chi tiết trên: **đặt sẵn kích thước log đủ dùng**, để log hiếm khi phải grow.

```sql
-- Số VLF mỗi database
SELECT DB_NAME(database_id) AS DbName, COUNT(*) AS VlfCount,
       SUM(CASE WHEN vlf_active = 1 THEN 1 ELSE 0 END) AS ActiveVlf
FROM sys.dm_db_log_info(NULL)
GROUP BY database_id
ORDER BY VlfCount DESC;

-- Vì sao log chưa được tái dùng
SELECT name, recovery_model_desc, log_reuse_wait_desc
FROM sys.databases;
```

`log_reuse_wait_desc` là cột chẩn đoán quan trọng nhất khi log phình:

| Giá trị | Nghĩa | Xử lý |
|---|---|---|
| `LOG_BACKUP` | FULL hoặc BULK_LOGGED, chưa có log backup mới | Chạy `BACKUP LOG`, lập lịch định kỳ |
| `ACTIVE_TRANSACTION` | Có transaction mở rất lâu | Tìm và xử lý transaction đó ([Transactions §5](transactions.md#5-blocking-tim-root-blocker-roi-moi-sua)) |
| `AVAILABILITY_REPLICA` | Replica của Always On chưa nhận hoặc chưa redo kịp | [HA/DR](../administration/ha_dr.md) |
| `REPLICATION` | Log reader (replication hoặc CDC) chưa đọc tới | Kiểm tra agent hoặc capture job của CDC |
| `NOTHING` | Log tái dùng được | Log lớn vì đã từng cần lớn |

Sửa tình trạng quá nhiều VLF là việc làm một lần trong cửa sổ bảo trì: `BACKUP LOG`, `DBCC SHRINKFILE` log về nhỏ, rồi grow lại một lần tới kích thước mục tiêu. **Shrink log định kỳ theo lịch là anti-pattern:** nó tạo vòng shrink rồi grow, và sinh thêm VLF.

<span id="73-recovery-model-va-y-nghia-van-hanh"></span>

### 7.3 Recovery model quyết định khi nào log được dọn

| Model | Log backup | Restore tới một thời điểm | Log được tái dùng khi |
|---|---|---|---|
| SIMPLE | Không có | Không | Sau checkpoint |
| FULL | Bắt buộc phải có lịch | Có | Sau log backup |
| BULK_LOGGED | Có | Không, với khoảng chứa thao tác bulk | Sau log backup |

Database mới lấy recovery model của database `model`. Cạm bẫy hay gặp nhất: database ở FULL nhưng **không có** job `BACKUP LOG`. Log tăng tới khi hết đĩa, rồi database dừng nhận ghi. Đây là sự cố phòng được hoàn toàn.

<span id="74-accelerated-database-recovery-adr"></span>

### 7.4 Accelerated Database Recovery (ADR)

ADR (có từ SQL Server 2019, mặc định **tắt** trên SQL Server 2022 cài trên máy) đổi cách rollback và recovery. Nguồn: [ADR concepts](https://learn.microsoft.com/en-us/sql/relational-databases/accelerated-database-recovery-concepts?view=sql-server-ver16).

- Bản cũ của dòng được giữ trong **persistent version store (PVS)** nằm ngay trong database, thay vì phải đọc ngược log để hoàn tác.
- Rollback một transaction lớn gần như tức thì; recovery sau sập có thời gian ổn định.
- **Log được tái dùng ngay cả khi có transaction rất dài** (aggressive log truncation), xử lý đúng ca `ACTIVE_TRANSACTION`.
- Cái giá: PVS chiếm chỗ trong database, và việc ghi PVS cũng sinh log, nên lượng log và log backup có thể tăng rõ với tải ghi nặng.

```sql
ALTER DATABASE SalesDB SET ACCELERATED_DATABASE_RECOVERY = ON;
```

**Bản 2025:** Optimized Locking của SQL Server 2025 yêu cầu ADR. Xem [Transactions §9](transactions.md#9-optimized-locking-sql-server-2025).

<span id="8-tempdb-tai-nguyen-dung-chung-de-thanh-iem-nghen"></span>

## 8. tempdb: tài nguyên dùng chung dễ thành điểm nghẽn

tempdb được tạo lại mỗi lần instance khởi động và dùng chung cho mọi database:

| Ai dùng tempdb | Ví dụ |
|---|---|
| Object của người dùng | Bảng `#temp`, table variable, table-valued parameter |
| Object nội bộ | Sort và hash tràn ra đĩa, spool, cursor |
| Version store | RCSI, SNAPSHOT, online index rebuild, trigger, MARS |

**Dễ nhầm:** khi database bật ADR, bản cũ của dòng trong database đó (kể cả cho RCSI) đi vào **PVS trong chính database**, không vào tempdb. Theo dõi version store phải nhìn đúng nơi.

```sql
-- tempdb đang bị chiếm bởi loại gì
SELECT SUM(unallocated_extent_page_count)       * 8 / 1024 AS FreeMB,
       SUM(user_object_reserved_page_count)     * 8 / 1024 AS UserObjectsMB,
       SUM(internal_object_reserved_page_count) * 8 / 1024 AS InternalMB,
       SUM(version_store_reserved_page_count)   * 8 / 1024 AS VersionStoreMB
FROM tempdb.sys.dm_db_file_space_usage;

-- Session nào đang chiếm nhiều nhất
SELECT s.session_id, s.login_name, s.program_name,
       su.user_objects_alloc_page_count     * 8 / 1024 AS UserObjMB,
       su.internal_objects_alloc_page_count * 8 / 1024 AS InternalMB
FROM tempdb.sys.dm_db_session_space_usage su
JOIN sys.dm_exec_sessions s ON su.session_id = s.session_id
WHERE su.user_objects_alloc_page_count + su.internal_objects_alloc_page_count > 0
ORDER BY UserObjMB + InternalMB DESC;
```

<span id="81-cau-hinh-tempdb"></span>

### 8.1 Cấu hình tempdb

1. **Số data file** bằng số CPU logic, tối đa 8 khi bắt đầu; chỉ thêm khi vẫn đo được tranh chấp. Trình cài đặt từ SQL Server 2016 đã đặt sẵn theo cách này.
2. Các data file **cùng kích thước và cùng bước grow**, vì cơ chế proportional fill chỉ chia đều khi các file bằng nhau.
3. Đặt sẵn kích thước đủ lớn để không phải grow giờ cao điểm.

| Triệu chứng | Nguyên nhân | Cách chữa |
|---|---|---|
| `PAGELATCH_UP` trên `2:1:1`, `2:1:3` | Tranh chấp PFS/SGAM khi tạo xóa nhiều object tạm | Thêm hoặc cân lại data file; SQL Server 2022 đã giảm tranh chấp GAM/SGAM |
| `PAGELATCH_*` trên page metadata hệ thống | Tranh chấp metadata của object tạm | `ALTER SERVER CONFIGURATION SET MEMORY_OPTIMIZED TEMPDB_METADATA = ON` (cần restart) |
| tempdb đầy vì version store | Transaction đọc rất dài dưới RCSI/SNAPSHOT | Xem [Transactions §8](transactions.md#8-version-store-cho-o-va-khi-no-ay) |

<span id="9-row-format-kieu-du-lieu-va-compression"></span>

## 9. Row format, kiểu dữ liệu và nén

<span id="91-row-nam-tren-page-nhu-the-nao"></span>

### 9.1 Một dòng nằm trên page thế nào

```text
[status 2 byte][độ dài phần cố định][các cột cố định độ dài]
[số cột][null bitmap][số cột thay đổi độ dài][mảng offset][các cột thay đổi độ dài]
```

Hệ quả thực dụng:

- Cột cố định độ dài luôn tốn đủ chỗ, kể cả khi NULL. `CHAR(50)` chứa `'a'` vẫn tốn 50 byte.
- Thêm cột hoặc làm dòng dài ra có thể gây **page split**: page đầy, phải chia đôi, sinh thêm IO và log.
- `NVARCHAR` tốn 2 byte mỗi ký tự trong dải thông dụng. Từ SQL Server 2019 có collation UTF-8 cho `VARCHAR`, tiết kiệm chỗ với dữ liệu chủ yếu là ASCII.

| Kiểu | Kích thước | Ghi chú |
|---|---|---|
| `INT` / `BIGINT` | 4 / 8 byte | Hợp làm khóa |
| `VARCHAR(n)` / `NVARCHAR(n)` | dữ liệu + 2 byte | Mặc định hợp lý cho chuỗi |
| `DATETIME2(p)` | 6–8 byte | Dùng thay `DATETIME` cho thiết kế mới |
| `DECIMAL(p,s)` | 5–17 byte | Dùng cho tiền; không dùng `FLOAT` |
| `UNIQUEIDENTIFIER` | 16 byte | Làm clustered key gây page split, xem [Indexing](indexing.md) |
| `ROWVERSION` | 8 byte | Số tăng dần cho optimistic concurrency, không phải thời gian |

<span id="92-compression"></span>

### 9.2 Nén

```sql
EXEC sp_estimate_data_compression_savings 'Sales', 'Orders', NULL, NULL, 'PAGE';   -- ước lượng trước
ALTER TABLE Sales.Orders REBUILD WITH (DATA_COMPRESSION = PAGE);
```

| Mức | Làm gì | Hợp với |
|---|---|---|
| ROW | Lưu số cố định độ dài theo độ dài thật, bỏ padding | Bảng OLTP sửa nhiều |
| PAGE | ROW, cộng tiền tố và từ điển trong phạm vi một page | Bảng lớn, ít sửa, hệ nghẽn IO |

Nén đổi CPU lấy IO và RAM: cùng lượng RAM chứa được nhiều dòng hơn. Trên hệ đã nghẽn CPU, nén có thể làm tệ hơn. Luôn đo `logical reads` và CPU time trước và sau. Với phân tích, columnstore nén tốt hơn hẳn, xem [Indexing](indexing.md).

## 10. Vì sao thiết kế như vậy

| Quyết định | Microsoft công bố | Suy luận của tác giả (chưa có nguồn công bố) |
|---|---|---|
| Ghi log trước, page sau | WAL bảo đảm recovery làm lại được mọi thay đổi đã commit ([log guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-log-architecture-and-management-guide?view=sql-server-ver16)) | Ghi tuần tự vào log rẻ hơn ghi ngẫu nhiên nhiều page, nên commit nhanh mà vẫn bền |
| Lập lịch hợp tác trong SQLOS | Worker tự nhường theo quantum ([thread guide](https://learn.microsoft.com/en-us/sql/relational-databases/thread-and-task-architecture-guide?view=sql-server-ver16)) | Ít chuyển ngữ cảnh hơn so với để OS ngắt bất kỳ lúc nào; đổi lại một worker không nhường sẽ làm treo scheduler |
| Cache plan | Tránh tốn chi phí biên dịch lặp lại | Đánh cược rằng dữ liệu và tham số không đổi nhiều; parameter sniffing là giá của cược đó |
| GAM/SGAM cập nhật đồng thời (2022) | Giảm latch khi cấp phát ([tempdb](https://learn.microsoft.com/en-us/sql/relational-databases/databases/tempdb-database?view=sql-server-ver16)) | Phản hồi việc nhiều hệ phải "thêm file tempdb" chỉ để né một latch |
| ADR dùng PVS trong database | Rollback và recovery thời gian ổn định ([ADR](https://learn.microsoft.com/en-us/sql/relational-databases/accelerated-database-recovery-concepts?view=sql-server-ver16)) | Đổi chỗ lưu và lượng log lấy thời gian phục hồi dự đoán được |

## 11. Sập máy ở từng chặng thì sao

| Thời điểm sập | Sau khi khởi động lại |
|---|---|
| Đang sửa page trong RAM, chưa commit | Thay đổi biến mất; nếu page dirty đã lỡ được ghi xuống, recovery hoàn tác (undo) theo log |
| Commit fully durable đã trả "OK", page chưa xuống data file | Recovery làm lại (redo) từ log: thay đổi còn |
| Commit delayed durable đã trả "OK", log chưa flush | **Có thể mất** thay đổi đã báo "OK" |
| Đang checkpoint dở | Recovery bắt đầu từ checkpoint hoàn chỉnh gần nhất; không mất gì đã commit |
| File log hỏng hoặc mất | Mất khả năng recovery bình thường; phải restore từ backup. Vì vậy log cần đĩa tin cậy và backup riêng |

<span id="10-compare-vi-tri-cua-sql-server-so-voi-engine-khac"></span>

## 12. So với engine khác

| | SQL Server | PostgreSQL | Oracle | MySQL (InnoDB) |
|---|---|---|---|---|
| Kích thước page | 8 KiB | 8 KiB | 8 KiB (mặc định) | 16 KiB |
| Vùng cache chính | Buffer pool | Shared buffers (+ OS cache) | Buffer cache trong SGA | Buffer pool |
| Log bền vững | Transaction log `.ldf` | WAL | Redo log | Redo log |
| Bản cũ của dòng | tempdb version store, hoặc PVS (ADR) | Ngay trong bảng, dọn bằng VACUUM | UNDO tablespace | Undo log |
| Không gian tạm | tempdb dùng chung cả instance | File tạm theo session | TEMP tablespace | Thư mục tạm |
| Nhóm dung lượng | Filegroup | Tablespace | Tablespace | Tablespace |

<span id="11-trade-offs-can-quyet-inh-co-y-thuc"></span>

## 13. Trade-off cần quyết định có ý thức

| Quyết định | Được | Mất | Cách chọn |
|---|---|---|---|
| `max server memory` cao | Ít đọc đĩa | OS và process khác thiếu RAM | Chừa cho OS, rồi theo dõi PLE và Memory Grants Pending |
| Nhiều data file tempdb | Giảm tranh chấp cấp phát | Phải giữ các file bằng nhau | Bắt đầu bằng số CPU (tối đa 8), thêm khi còn đo được tranh chấp |
| Nén PAGE | Ít IO, cache hiệu quả hơn | Tốn CPU | Bảng lớn ít sửa, hệ nghẽn IO |
| Nhiều filegroup | Piecemeal restore, tách dữ liệu nóng lạnh | Backup và restore phức tạp hơn | Khi thật sự cần một trong hai |
| Bật ADR | Rollback nhanh, log tái dùng được dù transaction dài | Tốn chỗ cho PVS, log nhiều hơn | Có transaction dài, cần recovery ổn định, hoặc cần Optimized Locking (2025) |
| BULK_LOGGED khi nạp dữ liệu | Log nhỏ hơn nhiều | Mất khả năng restore tới một thời điểm trong khoảng đó | Chỉ trong cửa sổ nạp, có log backup ngay trước và sau |
| Delayed durability | Commit nhanh hơn, ít tranh log | Có thể mất commit đã báo "OK" | Chỉ cho dữ liệu chấp nhận mất (log, telemetry) |

<span id="12-real-world-triage-15-phut-au"></span>

## 14. Triage 15 phút đầu khi "database chậm"

```sql
-- 1. Đang chạy gì, đang chờ gì
SELECT r.session_id, r.status, r.wait_type, r.wait_time, r.blocking_session_id,
       r.cpu_time, r.logical_reads, r.command,
       SUBSTRING(t.text, (r.statement_start_offset / 2) + 1, 200) AS Stmt
FROM sys.dm_exec_requests r
CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t
WHERE r.session_id <> @@SPID
ORDER BY r.cpu_time DESC;

-- 2. Độ trễ IO theo file (tách data và log)
SELECT DB_NAME(vfs.database_id) AS DbName, mf.name, mf.type_desc,
       vfs.num_of_reads, vfs.num_of_writes,
       vfs.io_stall_read_ms  / NULLIF(vfs.num_of_reads, 0)  AS AvgReadMs,
       vfs.io_stall_write_ms / NULLIF(vfs.num_of_writes, 0) AS AvgWriteMs
FROM sys.dm_io_virtual_file_stats(NULL, NULL) vfs
JOIN sys.master_files mf ON vfs.database_id = mf.database_id AND vfs.file_id = mf.file_id
ORDER BY vfs.io_stall_read_ms + vfs.io_stall_write_ms DESC;
```

Wait stats tích lũy theo cửa sổ (chụp hai lần, lấy hiệu) có script ở [Monitoring](../performance/monitoring_troubleshooting.md).

| Wait nổi bật | Kết luận sơ bộ | Đi tiếp |
|---|---|---|
| `PAGEIOLATCH_SH/EX` | Thiếu RAM hoặc đĩa đọc chậm | Mục 5, và giảm logical reads của query nặng |
| `WRITELOG` | Đĩa log chậm, hoặc commit quá dày | Mục 7.1 |
| `LCK_M_*` | Blocking | [Transactions §5](transactions.md#5-blocking-tim-root-blocker-roi-moi-sua) |
| `RESOURCE_SEMAPHORE` | Tranh memory grant | [Query optimization](../performance/query_optimization.md) |
| `CXPACKET` / `CXCONSUMER` | Song song lệch; thường là hệ quả, không phải gốc | MAXDOP, cost threshold, ước lượng số dòng |
| `SOS_SCHEDULER_YIELD` | Áp lực CPU | Giảm CPU của query nặng nhất |
| `PAGELATCH_UP` trên tempdb | Tranh chấp cấp phát tempdb | Mục 8 |
| `THREADPOOL` | Hết worker, thường do blocking lan rộng | Xử lý blocking trước; đừng tăng max worker threads |

<span id="13-checklist-cau-hinh-instance-moi"></span>

## 15. Checklist cấu hình instance mới

```text
Bộ nhớ và CPU
□ max server memory đặt rõ, chừa phần cho OS
□ MAXDOP chọn theo số core mỗi NUMA node (trình cài từ 2019 gợi ý sẵn trên Windows)
□ cost threshold for parallelism xem lại (mặc định 5) dựa trên phép đo

Lưu trữ
□ Data, log, tempdb tách volume nếu hạ tầng cho phép
□ IFI cho data file (Windows: quyền Perform volume maintenance tasks)
□ Autogrowth theo MB cố định; log để bước 64 MB trên 2022
□ tempdb: nhiều file bằng nhau, đặt sẵn kích thước

Độ bền và phục hồi
□ Recovery model đúng ý định; FULL thì có job BACKUP LOG
□ PAGE_VERIFY CHECKSUM; backup WITH CHECKSUM
□ DBCC CHECKDB có lịch và có cảnh báo

Quan sát
□ Query Store bật (mặc định cho database mới trên 2022)
□ Baseline wait stats và độ trễ file thu theo chu kỳ
□ Cảnh báo: log_reuse_wait khác NOTHING quá lâu, backup trễ, suspect_pages
```

<span id="15-tu-giang-va-quyet-inh-tu-state"></span>

## 16. Tự giải thích theo Feynman

1. Bảng 100 triệu dòng, khóa `BIGINT`. Không chạy query, dự đoán một `WHERE OrderID = 42` đọc bao nhiêu page, và cách kiểm lại dự đoán đó.
2. `PAGEIOLATCH_SH` và `PAGELATCH_EX` cùng cao. Hai cái này nói về hai vấn đề nào?
3. Log 50 GB, `log_reuse_wait_desc = LOG_BACKUP`. Bạn chạy `DBCC SHRINKFILE` ngay. Chuyện gì xảy ra?
4. Trên SQL Server 2022, đặt log autogrowth 64 MB hay 1 GB tốt hơn? Nêu các cơ chế ảnh hưởng tới lựa chọn.
5. Database bật ADR. Một báo cáo chạy 2 giờ dưới SNAPSHOT. tempdb không đổi kích thước, nhưng database phình. Vì sao?

**Sai câu nào thì đọc lại:** câu 1 → §4.1 · câu 2 → §4.2 · câu 3 → §7.2, §7.3 · câu 4 → §6.1, §7.2 · câu 5 → §7.4, §8.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: đổi khóa clustered từ `BIGINT` tăng dần sang `UNIQUEIDENTIFIER` ngẫu nhiên: số tầng ở câu 1 và hiện tượng ở câu 2 thay đổi thế nào?

??? note "Đáp án 1"

    Khoảng **3–4 page**: gốc, một hai tầng trung gian, rồi page lá. Mỗi page trung gian chứa khoảng 500 mục với khóa 8 byte, nên 3 tầng trung gian đã trỏ được tới 125 triệu page lá. Kiểm bằng `SET STATISTICS IO ON` (xem `logical reads`) hoặc đếm số tầng bằng `sys.dm_db_index_physical_stats(..., 'DETAILED')`.

??? note "Đáp án 2"

    `PAGEIOLATCH_SH`: chờ page được **đọc từ đĩa** vào RAM, tức thiếu RAM, đĩa chậm, hoặc query đọc quá nhiều. `PAGELATCH_EX`: page **đã ở RAM** nhưng nhiều thread tranh quyền sửa cùng một page, ví dụ page cấp phát của tempdb, hoặc page cuối của index có khóa tăng dần khi nhiều session chèn cùng lúc. Hai vấn đề này cần hai cách chữa khác nhau.

??? note "Đáp án 3"

    **Gần như không nhỏ đi.** Shrink chỉ cắt được phần VLF không còn dùng ở cuối file. Với `LOG_BACKUP`, phần lớn VLF vẫn đang được giữ cho log backup kế tiếp. Phải chạy `BACKUP LOG` trước để log được tái dùng, rồi mới shrink nếu thật cần. Và nếu không lập lịch log backup thì log lại phình.

??? note "Đáp án 4"

    Cơ chế 1 nghiêng về **64 MB**: grow log ≤ 64 MB dùng được Instant File Initialization trên 2022, nên không phải zero-out; bước 1 GB thì phải zero-out 1 GB mỗi lần và session chờ trong lúc đó. Cơ chế 2 là số VLF: tài liệu nói grow ≤ 64 MB tạo 1 VLF, nhưng lab trên 2022 CU28 đo được **4 VLF** mỗi lần grow 64 MB (khi log còn nhỏ). Log grow từ 1 GB tới 50 GB theo bước 64 MB sẽ tạo hàng nghìn VLF. Kết luận thực dụng: **đặt sẵn kích thước log** đủ cho tải cao nhất, để autogrowth chỉ là lưới an toàn; khi đó bước grow 64 MB hợp lý vì không chặn session.

??? note "Đáp án 5"

    Với ADR, bản cũ của dòng nằm trong **PVS trong chính database**, không vào tempdb. Báo cáo SNAPSHOT 2 giờ cần các bản cũ từ lúc nó bắt đầu, nên cleaner không dọn được PVS. Database phình vì PVS. Cách xử lý: rút ngắn báo cáo, chuyển báo cáo sang replica đọc, hoặc chấp nhận dung lượng PVS đã ước lượng trước.

## 17. Thử trên máy của bạn (tùy chọn)

Các thí nghiệm của bài nằm trong `docs/sqlserver/labs/run_lab.py` và **đã chạy** trên SQL Server 2022 CU28 (16.0.4335.5), image digest ghi trong `artifacts/runs/t02-lab-2026-12-24-r1/result.json`.

| Thí nghiệm | Kết quả đo |
|---|---|
| L1: bảng 2 triệu dòng, khóa `BIGINT` | B-tree 3 tầng: 9.434 page lá, 20 page tầng giữa, 1 page gốc (khoảng 472 mục mỗi page trung gian); seek **3** logical reads, scan **9.534** |
| L2: database mới | Autogrowth 64 MB, `target_recovery_time_in_seconds = 60`, ADR tắt, Query Store READ_WRITE, compat 160 |
| L3, L3b: VLF | Bảng ở mục 7.2 |
| L0, L3: IFI trên Linux | DMV trả `N`, error log ghi `enabled` |

```bash
python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only L1,L2,L3,L3b
```

## 18. Học tiếp

<span id="14-ghi-chu-chu-e-tiep-theo"></span>

- [Transactions](transactions.md): lock, isolation, RCSI, deadlock, version store.
- [Indexing](indexing.md): B-tree, seek và scan, thống kê, đọc plan.
- [Monitoring](../performance/monitoring_troubleshooting.md): DMV, Extended Events, baseline.
- [Linux và container](../platform/linux_containers.md): chạy engine này trên Linux, Docker, Kubernetes.
