---
title: "Table Partitioning & Quản lý bảng rất lớn"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; partitioning có ở mọi edition từ 2016 SP1; số đo lab trên 2022-CU28-GDR1 (16.0.4335.5) Developer, Linux container"
source_count: 4
---

# Table Partitioning & Quản lý bảng rất lớn

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Indexing](../fundamentals/indexing.md), [Query optimization](query_optimization.md) · Học tiếp: [Backup](../administration/backup_recovery.md).

**Bài này dành cho ai:** người quản lý bảng hàng trăm triệu dòng, cần xóa dữ liệu cũ, nạp dữ liệu lớn hoặc bảo trì mà không làm đứng hệ thống.

**Học xong bạn làm được:**

1. Nói được partitioning giải quyết bài toán vận hành nào, và vì sao nó thường không làm query nhanh hơn.
2. Thiết kế partition function, scheme và index cho mẫu "giữ 13 tháng, mỗi tháng bỏ tháng cũ nhất".
3. Kiểm tra một query có loại được partition không, và tránh các lệnh SPLIT/MERGE biến thành di chuyển dữ liệu.

Bài chịu trách nhiệm I07 và một phần I10 trong [ma trận roadmap](../roadmap.md). Số đo lấy từ lab L7 (`docs/sqlserver/labs/run_lab.py`, kết quả ở `artifacts/runs/t02-lab-2026-12-24-r1`) trên **SQL Server 2022 CU28**.

<span id="table-partitioning-quan-ly-bang-rat-lon"></span>
<span id="1-partitioning-giai-quyet-van-e-van-hanh-khong-phai-van-e-hieu-nang"></span>

## 1. Partitioning giải quyết bài toán vận hành, không phải bài toán tốc độ

**Partition một bảng không tự làm query nhanh hơn.** Một `SELECT` có index tốt trên bảng 500 triệu dòng không partition thường nhanh bằng, đôi khi nhanh hơn, cùng bảng đã partition.

| Lợi ích thật | Chi tiết |
|---|---|
| **Bỏ dữ liệu cũ gần như tức thì** | `TRUNCATE ... WITH (PARTITIONS)` hoặc `SWITCH` chỉ đổi metadata, thay cho `DELETE` hàng giờ |
| **Nạp dữ liệu không đụng bảng chính** | Nạp vào bảng staging, rồi `SWITCH` vào |
| **Bảo trì từng phần** | Rebuild, nén từng partition thay vì cả bảng |
| **Lock escalation theo partition** | `LOCK_ESCALATION = AUTO` chỉ khóa một partition |
| **Tách dữ liệu nóng và lạnh** | Partition cũ lên đĩa rẻ, nén mạnh, filegroup chỉ đọc |
| **Thống kê từng phần** | Incremental statistics: chỉ cập nhật partition vừa đổi |

**Số đo (lab L7):** bảng 365.000 sự kiện chia 12 partition theo tháng. Bỏ một tháng (khoảng 31.000 dòng):

| Cách | Log sinh ra |
|---|---|
| `DELETE ... WHERE EvDate trong tháng 3` | **10.277 KB** |
| `TRUNCATE TABLE dbo.Ev WITH (PARTITIONS (3))` | **24 KB** |

Khoảng 430 lần ít log hơn, và chênh lệch tăng theo số dòng: `DELETE` ghi log cho từng dòng, `TRUNCATE` partition chỉ ghi việc giải phóng page. Đây là lý do chính đáng nhất để chấp nhận độ phức tạp của partitioning.

Vậy khi nào nên partition? Khi có **nhu cầu vận hành theo dải dữ liệu**, điển hình là "giữ 13 tháng, mỗi tháng bỏ tháng cũ nhất". Không có nhu cầu đó thì partitioning chỉ thêm phức tạp.

<span id="2-ba-thanh-phan"></span>

## 2. Ba thành phần

```text
Partition function : chia miền giá trị thành các khoảng bằng các mốc
Partition scheme   : gán từng khoảng vào một filegroup
Bảng / index       : tạo ON <scheme>(<cột partition>)
```

```sql
CREATE PARTITION FUNCTION PF_OrderMonth (DATETIME2(3))
AS RANGE RIGHT FOR VALUES ('2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01',
                           '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01');

CREATE PARTITION SCHEME PS_OrderMonth AS PARTITION PF_OrderMonth ALL TO ([PRIMARY]);

CREATE TABLE Sales.Orders (
    OrderID BIGINT IDENTITY NOT NULL, OrderDate DATETIME2(3) NOT NULL,
    TenantID INT NOT NULL, Status VARCHAR(20) NOT NULL, TotalAmount DECIMAL(19,4) NOT NULL,
    CONSTRAINT PK_Orders PRIMARY KEY CLUSTERED (OrderDate, OrderID)   -- cột partition PHẢI nằm trong khóa unique
) ON PS_OrderMonth (OrderDate);
```

n mốc tạo n + 1 partition: một partition "trước mốc đầu" và một partition "sau mốc cuối". Một bảng có tối đa 15.000 partition. Nguồn: [Partitioned tables and indexes](https://learn.microsoft.com/en-us/sql/relational-databases/partitions/partitioned-tables-and-indexes?view=sql-server-ver16).

<span id="21-range-left-vs-range-right-chon-sai-la-nguon-loi-off-by-one"></span>

### 2.1 RANGE LEFT và RANGE RIGHT

```text
Mốc '2026-02-01'
RANGE LEFT  : giá trị bằng mốc thuộc partition BÊN TRÁI → '2026-02-01 00:00' nằm ở tháng 1
RANGE RIGHT : giá trị bằng mốc thuộc partition BÊN PHẢI → '2026-02-01 00:00' nằm ở tháng 2  ← trực giác
```

Với partition theo thời gian, dùng **`RANGE RIGHT` với mốc là đầu kỳ**. `RANGE LEFT` buộc viết mốc kiểu `'2026-01-31 23:59:59.997'`, khó đọc và sai khi đổi độ chính xác của kiểu thời gian.

<span id="22-xem-bo-cuc-hien-tai"></span>

### 2.2 Xem bố cục hiện tại

```sql
SELECT p.partition_number, prv.value AS LowerBoundary, p.rows, p.data_compression_desc
FROM sys.partitions p
JOIN sys.indexes i ON p.object_id = i.object_id AND p.index_id = i.index_id
JOIN sys.partition_schemes ps ON i.data_space_id = ps.data_space_id
LEFT JOIN sys.partition_range_values prv
       ON prv.function_id = ps.function_id AND prv.boundary_id = p.partition_number - 1   -- RANGE RIGHT
WHERE p.object_id = OBJECT_ID('Sales.Orders') AND i.index_id IN (0, 1)
ORDER BY p.partition_number;
```

<span id="3-chon-cot-partition"></span>

## 3. Chọn cột partition

Cột partition quyết định mọi thứ và **không đổi được** nếu không dựng lại bảng.

| Tiêu chí | Vì sao |
|---|---|
| Có trong các query lọc quan trọng | Không có thì không loại được partition |
| Là trục vòng đời của dữ liệu | Để bỏ dữ liệu cũ theo partition |
| Nằm trong mọi index unique và khóa chính | Yêu cầu của engine với index aligned |
| Không bao giờ bị `UPDATE` sang partition khác | Cập nhật vượt mốc là xóa ở partition cũ, chèn ở partition mới |

Phần lớn trường hợp, câu trả lời là **một cột thời gian** gắn với vòng đời (ngày tạo, ngày hạch toán đã chốt).

**Dễ nhầm:**

- Partition theo `TenantID` nghe hợp lý nhưng thường sai: số tenant tăng mãi (phải thêm partition mãi), phân bố lệch (một tenant lớn chiếm một partition khổng lồ), và không giúp bỏ dữ liệu cũ. Multi-tenant nên xử lý bằng index có `TenantID` đứng đầu.
- Cột thời gian **có thể bị sửa** (ví dụ ngày chứng từ được điều chỉnh) thì mỗi lần sửa là di chuyển dòng giữa hai partition. Chọn cột không đổi sau khi tạo.

<span id="4-partition-elimination"></span>

## 4. Loại partition (partition elimination)

**Số đo (lab L7)**, đếm số dòng của tháng 7 trên bảng 12 partition:

| Cách viết điều kiện | Logical reads |
|---|---|
| Literal: `EvDate >= '2026-07-01' AND EvDate < '2026-08-01'` | **847** |
| Biến: `DECLARE @f DATE = ...; WHERE EvDate >= @f AND EvDate < @t` | **847** |
| Tham số `sp_executesql` (như ứng dụng gửi) | **847** |
| Hàm bọc cột: `YEAR(EvDate) = 2026 AND MONTH(EvDate) = 7` | **10.345** |

Ba cách đầu đọc như nhau: SQL Server **loại partition lúc chạy** (dynamic partition elimination) khi giá trị đến từ biến hoặc tham số. Plan chứa cách tính partition từ giá trị, rồi chỉ mở các partition cần. Cách thứ tư bọc hàm quanh cột nên không tính được partition nào cần, phải đọc cả 12.

```sql
-- Đếm dòng theo partition để kiểm tra dữ liệu nằm đúng chỗ
SELECT $PARTITION.PF_OrderMonth(OrderDate) AS PartitionNo, COUNT(*) AS Rows
FROM Sales.Orders GROUP BY $PARTITION.PF_OrderMonth(OrderDate);
```

Trong plan thực tế, xem `Actual Partition Count` và `Partitions Accessed` của operator scan/seek.

**Dễ nhầm:** "dùng tham số thì không loại được partition" là **sai** với SQL Server hiện đại (lab L7 ở trên). Nguyên nhân thật hay gặp hơn là hàm bọc cột, hoặc kiểu tham số khác kiểu cột partition.

<span id="41-aligned-vs-non-aligned-index"></span>

### 4.1 Index aligned và non-aligned

```sql
-- Aligned: cùng partition scheme (mặc định khi tạo trên bảng đã partition)
CREATE INDEX IX_Orders_Tenant_Status ON Sales.Orders (TenantID, Status) INCLUDE (TotalAmount)
    ON PS_OrderMonth (OrderDate);       -- cột partition được thêm ngầm vào index
-- Non-aligned: một B-tree trên một filegroup
CREATE INDEX IX_Orders_CustomerID ON Sales.Orders (CustomerID) ON [PRIMARY];
```

| | Aligned | Non-aligned |
|---|---|---|
| `SWITCH` / `TRUNCATE` partition | Được | **Không** |
| Bảo trì theo partition | Được | Không |
| Query không lọc theo cột partition | Seek vào **từng** partition | Một B-tree, một lần seek |

**Phép tính bằng tay:** bảng 60 partition, index aligned trên `CustomerID`. Query `WHERE CustomerID = 42` không có điều kiện thời gian phải seek 60 lần, mỗi lần 3 page: 180 page thay vì 3–4. Đây là đánh đổi cốt lõi: **muốn SWITCH hay TRUNCATE theo partition thì mọi index phải aligned**, và aligned index kém hơn cho query không lọc theo cột partition.

Cách xử lý thực tế: giữ mọi index aligned; với query không có cột partition, thêm điều kiện thời gian nếu nghiệp vụ cho phép ("đơn hàng 12 tháng gần nhất"); nếu bắt buộc tra toàn thời gian, cân nhắc bảng tổng hợp riêng.

<span id="5-sliding-window-mau-van-hanh-quan-trong-nhat"></span>

## 5. Sliding window: mẫu vận hành quan trọng nhất

Mục tiêu: giữ 13 tháng, đầu mỗi tháng thêm partition mới và bỏ tháng cũ nhất.

<span id="52-switch-out-bo-thang-cu-nhat"></span>

### 5.1 Bỏ tháng cũ nhất

Nếu không cần giữ lại dữ liệu cũ, dùng `TRUNCATE` theo partition (từ SQL Server 2016; mọi index phải aligned). Nguồn: [TRUNCATE TABLE](https://learn.microsoft.com/en-us/sql/t-sql/statements/truncate-table-transact-sql?view=sql-server-ver16).

```sql
TRUNCATE TABLE Sales.Orders WITH (PARTITIONS (2));
ALTER PARTITION FUNCTION PF_OrderMonth() MERGE RANGE ('2026-01-01');   -- gộp mốc đã trống
```

Nếu cần chuyển sang archive trước khi xóa, dùng `SWITCH` ra một bảng staging giống hệt:

```sql
CREATE TABLE Sales.Orders_Out (
    OrderID BIGINT NOT NULL, OrderDate DATETIME2(3) NOT NULL, TenantID INT NOT NULL,
    Status VARCHAR(20) NOT NULL, TotalAmount DECIMAL(19,4) NOT NULL,
    CONSTRAINT PK_Orders_Out PRIMARY KEY CLUSTERED (OrderDate, OrderID)
) ON [PRIMARY];                                     -- cùng filegroup với partition nguồn
CREATE INDEX IX_Orders_Out_Tenant_Status ON Sales.Orders_Out (TenantID, Status) INCLUDE (TotalAmount);

ALTER TABLE Sales.Orders SWITCH PARTITION 2 TO Sales.Orders_Out;   -- chỉ đổi metadata
-- INSERT Archive.Orders SELECT * FROM Sales.Orders_Out;  (nếu cần giữ)
DROP TABLE Sales.Orders_Out;
```

<span id="51-ieu-kien-cho-switch"></span>

### 5.2 Điều kiện để SWITCH được

`SWITCH` chỉ đổi metadata, nên hai bên phải "giống nhau đủ để tráo". Nguồn: [ALTER TABLE ... SWITCH](https://learn.microsoft.com/en-us/sql/t-sql/statements/alter-table-transact-sql?view=sql-server-ver16).

| Điều kiện | Chi tiết |
|---|---|
| Cùng cấu trúc cột | Kiểu, nullability, thứ tự, collation |
| Cùng filegroup | Partition và bảng staging trên cùng filegroup |
| Index tương ứng | Bảng staging có đúng bộ index aligned tương ứng |
| Bên nhận phải rỗng | Partition hoặc bảng nhận không có dòng nào |
| `CHECK` constraint (khi SWITCH vào) | Bảng staging phải chứng minh mọi dòng thuộc đúng khoảng của partition |
| Không có khóa ngoại trỏ tới | Khóa ngoại tham chiếu tới bảng chặn SWITCH |
| Cùng kiểu nén | `DATA_COMPRESSION` khớp |

<span id="53-switch-in-va-them-partition-moi"></span>

### 5.3 Thêm partition mới và SWITCH vào

```sql
-- Thêm partition tương lai TRƯỚC khi có dữ liệu
ALTER PARTITION SCHEME PS_OrderMonth NEXT USED [PRIMARY];
ALTER PARTITION FUNCTION PF_OrderMonth() SPLIT RANGE ('2026-09-01');
ALTER PARTITION SCHEME PS_OrderMonth NEXT USED [PRIMARY];
ALTER PARTITION FUNCTION PF_OrderMonth() SPLIT RANGE ('2026-10-01');   -- partition cuối (từ 10/2026) vẫn rỗng

-- Nạp vào staging rồi tráo vào
CREATE TABLE Sales.Orders_In ( /* cấu trúc y hệt */ ) ON [PRIMARY];
ALTER TABLE Sales.Orders_In ADD CONSTRAINT CK_Orders_In_Range
    CHECK (OrderDate >= '2026-09-01' AND OrderDate < '2026-10-01');
-- BULK INSERT / INSERT ... vào Sales.Orders_In, tạo index tương ứng
-- Số partition tính từ chính hàm partition: con số cứng (ví dụ 10) sai ngay khi đã MERGE hay SPLIT ở chỗ khác
DECLARE @p INT = $PARTITION.PF_OrderMonth('2026-09-01');
ALTER TABLE Sales.Orders_In SWITCH TO Sales.Orders PARTITION @p;
```

`SWITCH` vẫn cần lock schema ngắn trên cả hai bảng. Trên hệ bận, dùng `WAIT_AT_LOW_PRIORITY` để nó không chặn workload khi phải chờ.

<span id="54-quy-tac-splitmerge"></span>

### 5.4 Quy tắc SPLIT và MERGE

| Quy tắc | Vì sao |
|---|---|
| **Chỉ SPLIT partition rỗng** | SPLIT partition có dữ liệu là di chuyển dữ liệu: log lớn, lock lâu |
| **Chỉ MERGE khi một bên rỗng** | Hai bên đều có dữ liệu thì phải di chuyển |
| **Luôn giữ partition đầu và cuối rỗng** | Làm đệm để SPLIT/MERGE luôn chỉ đổi metadata |
| **Biết partition mới nằm ở filegroup nào** | Scheme tạo bằng `ALL TO ([fg])` giữ sẵn `NEXT USED` cho filegroup đó; scheme liệt kê từng filegroup thì phải `ALTER PARTITION SCHEME ... NEXT USED` trước mỗi `SPLIT`, nếu không `SPLIT` lỗi ([CREATE PARTITION SCHEME](https://learn.microsoft.com/en-us/sql/t-sql/statements/create-partition-scheme-transact-sql?view=sql-server-ver16)) |
| **Tạo partition tương lai trước** | Dữ liệu tháng mới đã rơi vào partition cuối thì SPLIT thành di chuyển dữ liệu |

**Dễ nhầm:** lỗi vận hành phổ biến nhất là job thêm partition chạy trễ một ngày. Dữ liệu tháng mới đã vào partition cuối, và lệnh `SPLIT` tưởng tức thì biến thành thao tác nhiều giờ giữa giờ làm việc. Đặt cảnh báo khi partition cuối có dòng.

<span id="55-job-bao-tri-sliding-window"></span>

### 5.5 Job bảo trì

```sql
CREATE OR ALTER PROCEDURE Ops.usp_EnsureFuturePartitions @MonthsAhead INT = 3
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @m DATE = DATEFROMPARTS(YEAR(SYSUTCDATETIME()), MONTH(SYSUTCDATETIME()), 1), @i INT = 0, @sql NVARCHAR(500);
    WHILE @i <= @MonthsAhead
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM sys.partition_range_values prv
                       JOIN sys.partition_functions pf ON prv.function_id = pf.function_id
                       WHERE pf.name = 'PF_OrderMonth' AND CAST(prv.value AS DATE) = DATEADD(MONTH, @i, @m))
        BEGIN
            SET @sql = N'ALTER PARTITION SCHEME PS_OrderMonth NEXT USED [PRIMARY];
                         ALTER PARTITION FUNCTION PF_OrderMonth() SPLIT RANGE (''' +
                       CONVERT(CHAR(10), DATEADD(MONTH, @i, @m), 23) + N''');';
            EXEC sys.sp_executesql @sql;
        END
        SET @i += 1;
    END
END
```

<span id="6-nen-theo-partition-va-tach-storage-nonglanh"></span>

## 6. Nén theo partition và tách dữ liệu nóng lạnh

```sql
ALTER TABLE Sales.Orders REBUILD PARTITION = 13 WITH (DATA_COMPRESSION = ROW, ONLINE = ON);   -- nóng
ALTER TABLE Sales.Orders REBUILD PARTITION = 8  WITH (DATA_COMPRESSION = PAGE, ONLINE = ON);  -- ấm
ALTER DATABASE SalesDB MODIFY FILEGROUP FG_Archive READ_ONLY;                                 -- lạnh, đã đóng băng
```

Cùng một bảng logic, nhiều chế độ lưu theo tuổi dữ liệu; ứng dụng không cần biết. Filegroup chỉ đọc chỉ cần backup một lần và không bị ghi nhầm.

<span id="7-statistics-theo-partition"></span>

## 7. Thống kê theo partition

```sql
CREATE INDEX IX_Orders_Tenant_Status ON Sales.Orders (TenantID, Status)
    WITH (STATISTICS_INCREMENTAL = ON) ON PS_OrderMonth (OrderDate);
UPDATE STATISTICS Sales.Orders IX_Orders_Tenant_Status WITH RESAMPLE ON PARTITIONS (13);
```

Lợi ích: bảng 2 tỷ dòng không phải quét lại toàn bộ khi chỉ partition mới nhất thay đổi.

**Dễ nhầm:** incremental statistics làm việc **cập nhật** rẻ hơn, không làm ước lượng mịn hơn. Histogram dùng cho query vẫn là bản gộp, tối đa 200 bước cho cả bảng.

<span id="8-cac-cach-quan-ly-bang-lon-khong-can-partitioning"></span>

## 8. Quản lý bảng lớn không cần partitioning

| Nhu cầu | Cách không cần partition |
|---|---|
| Xóa dữ liệu cũ | `DELETE TOP (4000)` theo vòng, ngoài giờ cao điểm (dưới ngưỡng lock escalation, xem [Transactions §3.3](../fundamentals/transactions.md#33-lock-escalation)) |
| Chỉ query dữ liệu gần đây | Index có cột thời gian đứng đầu |
| Tách nóng lạnh | Hai bảng + view `UNION ALL` |
| Giảm dung lượng | Nén PAGE hoặc columnstore |
| Bảo trì bảng lớn | `REBUILD ... RESUMABLE = ON`, `WAIT_AT_LOW_PRIORITY` |

```sql
DECLARE @cutoff DATETIME2(3) = DATEADD(MONTH, -13, SYSUTCDATETIME());
WHILE 1 = 1
BEGIN
    DELETE TOP (4000) FROM Sales.Orders WHERE OrderDate < @cutoff;   -- cần index trên OrderDate
    IF @@ROWCOUNT = 0 BREAK;
    WAITFOR DELAY '00:00:00.050';
END
```

| Bỏ một tháng khỏi bảng 500 triệu dòng | `DELETE` theo lô | `TRUNCATE`/`SWITCH` partition |
|---|---|---|
| Thời gian | Hàng giờ | Mili giây tới giây |
| Log | Ghi cho từng dòng (lab: khoảng 430 lần nhiều hơn) | Chỉ việc giải phóng page |
| Blocking | Có, kéo dài | Chỉ lúc lấy lock schema |
| Chuẩn bị trước | Không cần | Partition, index aligned |

<span id="9-trade-offs"></span>

## 9. Trade-off

| Quyết định | Được | Mất | Khi nào |
|---|---|---|---|
| Partition theo tháng | Bỏ dữ liệu theo tháng, bảo trì từng phần | Job quản lý partition | Bảng giao dịch, log có vòng đời rõ |
| Partition theo ngày | Mịn | Hàng trăm tới hàng nghìn partition | Chỉ khi thật cần độ mịn ngày |
| Mọi index aligned | SWITCH/TRUNCATE được | Query không lọc theo cột partition chậm hơn | Khi bỏ dữ liệu theo partition là mục đích chính |
| Có index non-aligned | Tra cứu nhanh | Mất SWITCH/TRUNCATE theo partition | Khi không cần bỏ theo partition |
| Columnstore cho partition cũ | Nén rất cao | Tra một dòng kém | Dữ liệu đã đóng băng |
| Không partition, `DELETE` theo lô | Đơn giản | Chậm, log lớn | Bảng chưa quá lớn |

<span id="10-checklist-trien-khai-partitioning"></span>

## 10. Checklist triển khai

```text
Thiết kế
□ Có nhu cầu vận hành thật (bỏ dữ liệu theo dải, nạp lớn, bảo trì từng phần)
□ Cột partition: trong query lọc chính, là trục vòng đời, không bị sửa sau khi tạo
□ Cột partition nằm trong khóa chính và mọi index unique
□ RANGE RIGHT, mốc là đầu kỳ; độ mịn tháng cho phần lớn trường hợp

Triển khai
□ Mọi index aligned nếu cần SWITCH/TRUNCATE theo partition
□ Partition đầu và cuối luôn rỗng
□ LOCK_ESCALATION = AUTO; STATISTICS_INCREMENTAL = ON
□ Đo query quan trọng TRƯỚC và SAU (nhất là query không lọc theo cột partition)

Vận hành
□ Job thêm partition tương lai chạy trước 1–3 kỳ; cảnh báo nếu partition cuối có dòng
□ Job bỏ partition quá hạn (TRUNCATE hoặc SWITCH + archive)
□ Chỉ SPLIT/MERGE partition rỗng
```

## 11. Tự giải thích theo Feynman

1. Sếp hỏi "partition bảng đơn hàng có làm báo cáo nhanh hơn không?". Trả lời trong ba câu, có điều kiện.
2. Bảng 12 partition. Query dùng `@from`, `@to` từ ứng dụng. Đồng nghiệp nói "tham số thì không loại được partition, phải dùng literal". Đúng hay sai, dựa vào đâu?
3. Job xóa tháng cũ bằng `DELETE` mất 3 giờ và làm log phình 40 GB. Đề xuất cách khác và điều kiện cần có trước.
4. Đêm 1/10 job thêm partition tháng 10 không chạy. Sáng 2/10 nó chạy lại. Chuyện gì xảy ra?
5. Sau khi partition, query `WHERE CustomerID = 42` chậm đi rõ rệt. Vì sao, và có những lựa chọn nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §4 · câu 3 → §1, §5.1 · câu 4 → §5.4 · câu 5 → §4.1.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 3, nếu có một index non-aligned trên bảng, `TRUNCATE ... WITH (PARTITIONS)` còn dùng được không, và bạn chọn gì?

??? note "Đáp án 1"

    Thường là không. Partition chỉ giúp đọc khi báo cáo lọc theo cột partition **và** chưa có index tốt cho điều kiện đó; nếu đã có index phù hợp thì kết quả tương đương. Lợi ích chính của partition là vận hành: bỏ dữ liệu cũ, nạp dữ liệu, bảo trì từng phần.

??? note "Đáp án 2"

    **Sai.** SQL Server loại partition lúc chạy khi giá trị đến từ biến hoặc tham số. Lab L7: literal, biến và tham số `sp_executesql` đều đọc 847 page, chỉ mở partition tháng 7. Thứ làm mất loại partition là bọc hàm quanh cột (`YEAR(OrderDate) = ...` đọc 10.345 page), hoặc kiểu tham số khác kiểu cột.

??? note "Đáp án 3"

    Partition bảng theo tháng, rồi bỏ tháng cũ bằng `TRUNCATE TABLE ... WITH (PARTITIONS (n))` (hoặc `SWITCH` ra staging nếu cần archive). Lab L7: 24 KB log so với 10.277 KB cho cùng một tháng. Điều kiện trước: cột partition nằm trong khóa chính, mọi index aligned, không có khóa ngoại trỏ tới bảng, và có job thêm partition tương lai.

??? note "Đáp án 4"

    Từ 0 giờ ngày 1/10, dữ liệu tháng 10 rơi vào partition cuối (vốn dành cho "sau mốc cuối", lẽ ra phải rỗng). Sáng 2/10, `SPLIT RANGE ('2026-10-01')` phải **di chuyển** toàn bộ dữ liệu của một ngày sang partition mới: ghi log cho từng dòng và giữ lock trong suốt thời gian đó. Phòng bằng cách tạo partition trước nhiều kỳ, và cảnh báo khi partition cuối có dòng.

??? note "Đáp án 5"

    Index trên `CustomerID` giờ là index aligned: mỗi partition có một B-tree riêng. Query không lọc theo cột partition phải seek vào **mọi** partition (60 partition thì 60 lần seek thay vì một). Lựa chọn: thêm điều kiện thời gian vào query nếu nghiệp vụ cho phép; chấp nhận chi phí nếu query hiếm; hoặc tạo index non-aligned trên `CustomerID` và chấp nhận mất `SWITCH`/`TRUNCATE` theo partition.

## 12. Thử trên máy của bạn

Số đo trong bài lấy từ thí nghiệm L7 của `docs/sqlserver/labs/run_lab.py`:

```bash
python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only L7
```

<span id="11-ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Backup](../administration/backup_recovery.md): backup theo filegroup, piecemeal restore, filegroup chỉ đọc.
- [Monitoring](monitoring_troubleshooting.md): theo dõi kích thước partition và job bảo trì.
- [Data movement](../integration/data_movement.md): nạp vào staging trước khi SWITCH.
- [Indexing](../fundamentals/indexing.md): columnstore, aligned index.
