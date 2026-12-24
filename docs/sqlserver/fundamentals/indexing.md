---
title: "SQL Server Indexing & Execution Plans"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed, rowstore và columnstore; số đo lab trên 2022-CU28-GDR1 (16.0.4335.5) Developer, Linux container 4 CPU/4 GB, compat 160; mục ghi 2025 là SQL Server 2025 (17.x)"
source_count: 3
---

# SQL Server Indexing & Execution Plans

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture](architecture.md) · Học tiếp: [Transactions](transactions.md), [Query optimization](../performance/query_optimization.md).

**Bài này dành cho ai:** người đã hiểu page và B-tree ở [Architecture §4](architecture.md#4-storage-engine-page-extent-allocation), cần thiết kế index cho query thật và đọc được execution plan.

**Học xong bạn làm được:**

1. Từ một câu query, suy ra index nên có cột nào, theo thứ tự nào, cột nào để `INCLUDE`.
2. Đọc plan và chỉ ra chỗ ước lượng số dòng bắt đầu sai.
3. Nhận ra ba bẫy làm "có index mà vẫn scan": chuyển kiểu ngầm, filtered index với tham số, hàm bọc cột.

Bài chịu trách nhiệm I04, I06 trong [ma trận roadmap](../roadmap.md). Số đo trong bài lấy từ lab `docs/sqlserver/labs/run_lab.py`, chạy trên **SQL Server 2022 CU28 (16.0.4335.5)**; kết quả gốc ở `artifacts/runs/t02-lab-2026-12-24-r1` và `-r2`. Phép đo trên container nhỏ cho số page và số dòng đáng tin; thời gian chạy thì không.

<span id="sql-server-indexing-execution-plans"></span>
<span id="1-index-giai-quyet-van-e-gi-va-gia-phai-tra"></span>

## 1. Index giải quyết vấn đề gì, và giá phải trả

Không có index phù hợp, SQL Server phải đọc mọi page của bảng để tìm vài dòng. Index là một B-tree lưu khóa đã sắp xếp, cho phép:

- **seek** tới đúng một khoảng hẹp thay vì đọc tất cả;
- đọc dữ liệu **đã đúng thứ tự** cho `ORDER BY`, `GROUP BY`, merge join;
- trả kết quả ngay từ index, không quay lại bảng (**covering**);
- thực thi `UNIQUE` và khóa ngoại;
- **giảm số dòng bị lock**: `UPDATE ... WHERE` chỉ lock dòng nó chạm tới thay vì cả dải đã quét.

**Số đo, bảng 2 triệu dòng** (lab L1): clustered index có 3 tầng (9.434 page lá, 20 page tầng giữa, 1 page gốc). Tìm một `OrderID` bằng seek đọc **3 logical reads**. Tính tổng theo `TenantID` (không có index) phải quét **9.534 logical reads**, gấp khoảng 3.000 lần.

Mỗi index thêm vào cũng làm tăng:

| Chi phí | Vì sao |
|---|---|
| Dung lượng đĩa và RAM | Index cũng là page, cũng chiếm buffer pool |
| Chi phí ghi | `INSERT` ghi vào mọi index; `UPDATE` ghi vào index chứa cột bị đổi |
| Log và replica | Nhiều index thì nhiều log record, nhiều việc cho secondary và CDC |
| Bảo trì | Rebuild, reorganize, cập nhật thống kê |

Mục tiêu là **bộ index nhỏ nhất phục vụ được các query quan trọng**, không phải "index mọi cột hay dùng".

<span id="2-bat-au-tu-query-shape-khong-bat-au-tu-danh-sach-cot"></span>

## 2. Bắt đầu từ hình dạng query, không từ danh sách cột

```sql
SELECT OrderID, CustomerID, OrderDate, TotalAmount
FROM Sales.Orders
WHERE TenantID = @tenant AND Status = 'PAID'
  AND OrderDate >= @from AND OrderDate < @to
ORDER BY OrderDate DESC
OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY;
```

| Thành phần | Trong ví dụ | Ảnh hưởng tới index |
|---|---|---|
| So sánh bằng | `TenantID`, `Status` | Đứng đầu khóa |
| Sắp xếp | `OrderDate DESC` | Ngay sau các cột so sánh bằng, để khỏi phải Sort |
| Khoảng | `OrderDate` từ…đến | Đọc một đoạn liên tục của index |
| Cột trả về | 4 cột | Có thể `INCLUDE` để covering |
| Phân trang | 50 dòng | Dừng sớm nếu thứ tự đã đúng |

```sql
CREATE NONCLUSTERED INDEX IX_Orders_Tenant_Status_Date
    ON Sales.Orders (TenantID, Status, OrderDate DESC)
    INCLUDE (CustomerID, TotalAmount);
```

Cú pháp đúng chưa đủ để kết luận index tốt. Phải biết: query chạy bao nhiêu lần mỗi giây, mỗi tenant bao nhiêu đơn, `PAID` chiếm 1% hay 95%, bảng ghi bao nhiêu dòng mỗi giây, và `SET STATISTICS IO` trước sau chênh bao nhiêu.

<span id="21-quy-tac-esr"></span>

### 2.1 Quy tắc ESR

**Equality → Sort → Range** là thứ tự cột nên thử đầu tiên:

```text
Index (TenantID, Status, OrderDate)
  TenantID = 7 AND Status = 'PAID'  → thu hẹp B-tree về đúng một nhánh
  trong nhánh đó, OrderDate đã sắp sẵn → vừa phục vụ ORDER BY, vừa phục vụ khoảng
```

Vì sao Sort đứng trước Range: nếu một cột khoảng đứng trước cột sắp xếp, dữ liệu trong khoảng đó **không còn sắp theo cột sắp xếp**, engine phải thêm Sort. Còn khi cột sắp xếp cũng là cột khoảng (như `OrderDate` ở đây), một cột phục vụ cả hai.

**Dễ nhầm:** SQL Server đọc index được theo cả hai chiều, nên index `(A ASC, B ASC)` phục vụ cả `ORDER BY A, B` lẫn `ORDER BY A DESC, B DESC`. Nó **không** phục vụ `ORDER BY A ASC, B DESC` (hai cột ngược hướng nhau). Hướng khai báo chỉ quan trọng trong trường hợp đó; khi ấy index phải khai báo đúng tổ hợp hướng, hoặc đảo ngược toàn bộ.

<span id="3-clustered-index-quyet-inh-thiet-ke-at-nhat"></span>

## 3. Clustered index: quyết định thiết kế đắt nhất

<span id="31-clustered-index-la-chinh-cai-bang"></span>

### 3.1 Clustered index chính là cái bảng

Tầng lá của clustered index **chứa toàn bộ dòng**. Vì vậy:

- Mỗi bảng có tối đa một clustered index.
- Bảng không có clustered index là **heap**: dòng không theo thứ tự, định vị bằng RID (file:page:slot).
- Khóa clustered được **chép vào mọi nonclustered index** làm con trỏ về dòng. Khóa rộng thì mọi index khác phình theo.

<span id="32-bon-tieu-chi-cho-clustered-key"></span>

### 3.2 Bốn tiêu chí cho khóa clustered

| Tiêu chí | Vì sao |
|---|---|
| **Hẹp** | Xuất hiện trong mọi nonclustered index |
| **Tăng dần** | Chèn vào cuối, tránh page split ở giữa |
| **Không đổi** | Đổi giá trị là xóa và chèn lại dòng, cập nhật mọi nonclustered index |
| **Duy nhất** | Không duy nhất thì engine thêm 4 byte "uniquifier" ẩn |

`BIGINT IDENTITY` là mặc định tốt. `UNIQUEIDENTIFIER` với `NEWID()` là khóa clustered tệ: giá trị ngẫu nhiên làm dòng mới rơi vào giữa B-tree, page split liên tục, log nhiều hơn. Nếu phải dùng GUID: `NEWSEQUENTIALID()` làm default, hoặc giữ GUID làm khóa nghiệp vụ (unique nonclustered) và clustered theo một `BIGINT IDENTITY` riêng.

**Dễ nhầm:** khóa tăng dần có giá của nó. Nhiều thread cùng chèn vào **page cuối** sẽ tranh latch trên đúng page đó (`PAGELATCH_EX`). Từ SQL Server 2019 có tùy chọn `OPTIMIZE_FOR_SEQUENTIAL_KEY = ON` giảm tranh chấp này.

<span id="33-khi-clustered-key-nen-la-cot-khac-pk"></span>

### 3.3 Khi khóa clustered nên khác khóa chính

Bảng sự kiện mà mọi query đều lọc theo tenant và thời gian:

```sql
CREATE CLUSTERED INDEX CIX_Events_Tenant_Time ON Telemetry.Events (TenantID, EventTime, EventID);
ALTER TABLE Telemetry.Events ADD CONSTRAINT PK_Events PRIMARY KEY NONCLUSTERED (EventID);
```

Dữ liệu của một tenant trong một khoảng thời gian nằm liền nhau, nên quét theo khoảng đọc rất ít page. Đổi lại, nhiều tenant ghi cùng lúc làm dòng mới rơi vào nhiều điểm trong B-tree, gây page split. Chỉ đáng khi đọc theo khoảng nhiều hơn hẳn ghi.

<span id="34-heap-khi-nao-chap-nhan-uoc"></span>

### 3.4 Heap: khi nào chấp nhận được

Heap hợp với bảng staging ghi một lần, đọc tuần tự một lần rồi truncate. Với bảng khác, heap sinh **forwarded record** (dòng dài ra phải dời chỗ, để lại con trỏ) và nonclustered index phải tra qua RID.

```sql
SELECT OBJECT_NAME(ps.object_id) AS TableName, ps.forwarded_record_count, ps.record_count, ps.page_count
FROM sys.dm_db_index_physical_stats(DB_ID(), NULL, 0, NULL, 'DETAILED') ps
WHERE ps.index_id = 0 AND ps.page_count > 100;
```

<span id="4-nonclustered-index"></span>

## 4. Nonclustered index

<span id="41-cau-truc-va-key-lookup"></span>

### 4.1 Cấu trúc và key lookup

```text
Nonclustered index (TenantID, Status, OrderDate) INCLUDE (TotalAmount)
Mục ở tầng lá = [TenantID][Status][OrderDate]  [TotalAmount]  [OrderID ← khóa clustered]
                 └── khóa, đã sắp ─────────┘  └ include ┘   └ con trỏ về dòng ┘

Query cần cột không có trong index
  → Index Seek trên nonclustered
  → Key Lookup vào clustered index cho TỪNG dòng tìm được
```

**Phép tính bằng tay:** mỗi key lookup là một lần đi từ gốc xuống lá của clustered index, khoảng 3–4 page. 10 dòng khớp tốn khoảng 40 page: không sao. 50.000 dòng khớp tốn khoảng 200.000 page, trong khi quét cả bảng 2 triệu dòng ở lab L1 chỉ tốn khoảng 9.500 page. Đó là lúc optimizer chọn quét cả bảng dù có index "đẹp", và nó đúng.

Cách khử: đưa các cột còn thiếu vào `INCLUDE`.

```sql
CREATE NONCLUSTERED INDEX IX_Orders_Tenant_Status_Date
    ON Sales.Orders (TenantID, Status, OrderDate DESC)   -- seek, sắp xếp, khoảng
    INCLUDE (CustomerID, TotalAmount)                     -- chỉ để tránh key lookup
    WITH (FILLFACTOR = 90, ONLINE = ON);
```

| | Cột khóa | Cột INCLUDE |
|---|---|---|
| Nằm ở | Mọi tầng B-tree | Chỉ tầng lá |
| Dùng cho seek và khoảng | Có | Không |
| Dùng cho sắp xếp | Có | Không |
| Giới hạn kích thước khóa | 900 byte (clustered), 1.700 byte (nonclustered) | Không tính vào giới hạn |

<span id="42-filtered-index"></span>

### 4.2 Filtered index

```sql
CREATE NONCLUSTERED INDEX IX_Orders_Pending
    ON Sales.Orders (TenantID) INCLUDE (Status)
    WHERE Status = 'PENDING';
```

Filtered index nhỏ, rẻ để bảo trì, và có thống kê riêng cho tập con nên ước lượng chính xác hơn.

**Số đo (lab L9):** bảng 500.000 dòng, 0,5% là `PENDING`.

| Cách viết điều kiện | Logical reads | Index lọc có được dùng? |
|---|---|---|
| `WHERE Status = 'PENDING'` (literal) | **10** | Có |
| `sp_executesql ... WHERE Status = @s` (tham số) | **8.238** | Không: quét cả bảng |
| Như trên, thêm `OPTION (RECOMPILE)` | **10** | Có |

Lý do: plan có tham số phải đúng với **mọi** giá trị của `@s`, kể cả `'PAID'` không nằm trong bộ lọc, nên optimizer không được dùng index lọc. Với `RECOMPILE`, plan biên dịch cho đúng giá trị lần này.

**Dễ nhầm:** ứng dụng Java dùng `PreparedStatement` luôn gửi tham số. Filtered index viết cho điều kiện literal sẽ **không được dùng** cho câu SQL có tham số từ ứng dụng đó, trừ khi điều kiện lọc được viết cứng trong câu SQL hoặc câu lệnh có `OPTION (RECOMPILE)` (bảng trên).

Trường hợp filtered index luôn đáng dùng: **unique nhưng bỏ qua NULL**.

```sql
CREATE UNIQUE NONCLUSTERED INDEX UX_Customers_TaxCode ON Sales.Customers (TaxCode) WHERE TaxCode IS NOT NULL;
```

<span id="43-covering-index-va-cach-kiem-chung"></span>

### 4.3 Covering index và cách kiểm chứng

Index **covering** cho một query khi mọi cột query cần đều có trong index (khóa hoặc include). Dấu hiệu trong plan: không còn `Key Lookup` hay `RID Lookup`. Kiểm bằng `SET STATISTICS IO ON` trước và sau khi tạo index, so `logical reads`.

Đừng cố covering mọi query. Index covering cho query 40 cột gần như nhân đôi bảng. Ưu tiên query **chạy nhiều nhất** hoặc nằm trên đường đi quan trọng nhất.

<span id="44-missing-index-dmv-goi-y-khong-phai-chi-dan"></span>

### 4.4 Missing index DMV: gợi ý, không phải chỉ dẫn

```sql
SELECT TOP 20 OBJECT_NAME(d.object_id) AS TableName, d.equality_columns, d.inequality_columns, d.included_columns,
       s.user_seeks, s.user_scans,
       CAST(s.avg_total_user_cost * s.avg_user_impact * (s.user_seeks + s.user_scans) AS DECIMAL(18,2)) AS Score
FROM sys.dm_db_missing_index_details d
JOIN sys.dm_db_missing_index_groups g ON d.index_handle = g.index_handle
JOIN sys.dm_db_missing_index_group_stats s ON g.index_group_handle = s.group_handle
WHERE d.database_id = DB_ID()
ORDER BY Score DESC;
```

| Giới hạn | Hệ quả |
|---|---|
| Không gợi ý thứ tự cột đúng | Nó chỉ chia cột so sánh bằng, không bằng, include; không biết ESR |
| Không biết index đã có | Hay gợi ý index gần trùng index sẵn có; nên mở rộng index cũ |
| Mất khi restart | Số liệu có thể chỉ đại diện vài giờ |
| Chỉ tính lợi ích đọc | Không tính chi phí ghi |

<span id="5-columnstore-index-cho-phan-tich"></span>

## 5. Columnstore index: cho phân tích

<span id="51-co-che"></span>

### 5.1 Cơ chế

```text
Rowgroup tối đa 1.048.576 dòng
  └── mỗi cột trong rowgroup nén thành một segment, có min/max → bỏ qua segment không liên quan

Ghi vào clustered columnstore:
  INSERT nhỏ             → delta store (rowstore tạm)
  Tuple mover            → nén delta store đã đóng thành rowgroup
  Bulk insert ≥ 102.400  → nén thẳng, không qua delta store
```

Hai nguồn tốc độ: **nén** (ít IO hơn nhiều lần) và **batch mode** (xử lý một lô tới khoảng 900 dòng mỗi lần gọi thay vì từng dòng). Nguồn: [Columnstore overview](https://learn.microsoft.com/en-us/sql/relational-databases/indexes/columnstore-indexes-overview?view=sql-server-ver16).

```sql
CREATE CLUSTERED COLUMNSTORE INDEX CCI_FactSales ON Warehouse.FactSales;          -- bảng phân tích
CREATE NONCLUSTERED COLUMNSTORE INDEX NCCI_Orders                                 -- báo cáo trên bảng OLTP
    ON Sales.Orders (OrderDate, TenantID, Status, TotalAmount);
```

<span id="52-suc-khoe-columnstore"></span>

### 5.2 Sức khỏe columnstore

```sql
SELECT OBJECT_NAME(rg.object_id) AS TableName, rg.partition_number, rg.state_desc,
       COUNT(*) AS RowGroups, SUM(rg.total_rows) AS TotalRows, SUM(rg.deleted_rows) AS DeletedRows,
       AVG(rg.total_rows) AS AvgRowsPerGroup
FROM sys.dm_db_column_store_row_group_physical_stats rg
GROUP BY rg.object_id, rg.partition_number, rg.state_desc;
```

| Triệu chứng | Nguyên nhân | Xử lý |
|---|---|---|
| `AvgRowsPerGroup` thấp hơn nhiều 1 triệu | Nạp theo lô nhỏ, hoặc thiếu bộ nhớ khi build | Nạp lô ≥ 102.400 dòng; `REORGANIZE WITH (COMPRESS_ALL_ROW_GROUPS = ON)` |
| `DeletedRows` chiếm tỉ lệ lớn | Nhiều `UPDATE`/`DELETE` (columnstore xóa bằng đánh dấu) | Rebuild partition liên quan |

<span id="53-khi-nao-columnstore-la-lua-chon-sai"></span>

### 5.3 Khi nào columnstore là lựa chọn sai

- Tra một dòng theo khóa: B-tree rowstore nhanh hơn nhiều.
- Bảng nhỏ (dưới vài triệu dòng): chưa đủ để nén và batch mode phát huy.
- Cập nhật từng dòng tần suất cao: mỗi update là đánh dấu xóa cộng chèn mới.

Từ SQL Server 2019 (compat 150), **batch mode on rowstore** cho một phần lợi ích của batch mode mà không cần columnstore.

<span id="6-cac-loai-index-chuyen-biet"></span>

## 6. Các loại index chuyên biệt

| Loại | Dùng cho | Ghi chú |
|---|---|---|
| Unique | Ràng buộc và ước lượng tốt hơn | Optimizer dùng tính duy nhất để đơn giản hóa plan |
| Hash (memory-optimized) | Tra theo khóa trong In-Memory OLTP | `BUCKET_COUNT` khoảng 1–2 lần số khóa khác nhau |
| Full-text | `CONTAINS`, `FREETEXT` | Cần thành phần Full-Text Search |
| XML, Spatial | Cột XML, `geometry`/`geography` | Cấu trúc riêng |
| JSON, vector (2025) | Kiểu `json`, tìm kiếm tương tự | Xem [SQL Server 2025](../modern/sqlserver_2025.md) |

<span id="7-oc-execution-plan"></span>

## 7. Đọc execution plan

<span id="71-cach-lay-plan"></span>

### 7.1 Cách lấy plan

```sql
SET SHOWPLAN_XML ON;      -- plan ước lượng, không chạy query (mỗi lệnh SET này phải đứng riêng một batch)
SET STATISTICS XML ON;    -- plan thực tế, kèm số dòng thật

-- Plan của query đang chạy
SELECT r.session_id, qp.query_plan
FROM sys.dm_exec_requests r CROSS APPLY sys.dm_exec_query_plan(r.plan_handle) qp
WHERE r.session_id = 62;
```

<span id="72-ba-cau-hoi-khi-mo-mot-plan"></span>

### 7.2 Ba câu hỏi khi mở một plan

1. **Operator nào làm nhiều việc nhất?** Xem số dòng thực tế và số lần thực thi, đừng tin phần trăm cost (đó là ước lượng; ước lượng sai thì phần trăm cũng sai).
2. **Ước lượng lệch thực tế ở đâu đầu tiên?** Đi từ phải sang trái; điểm lệch đầu tiên là gốc, các điểm lệch sau thường chỉ là hệ quả.
3. **Có cảnh báo không?** Tam giác vàng trên operator luôn đáng đọc.

<span id="73-bang-tra-operator"></span>

### 7.3 Bảng tra operator

| Operator | Nghĩa | Đọc thế nào |
|---|---|---|
| `Index Seek` | Đi thẳng tới khoảng khóa | Tốt, nhưng xem Seek Predicates và Predicate (dưới) |
| `Index Scan` / `Clustered Index Scan` | Đọc cả index | Tốt nếu thật cần nhiều dữ liệu; tệ nếu chỉ cần vài dòng |
| `Table Scan` | Đọc heap | Thường là thiếu clustered index |
| `Key Lookup` / `RID Lookup` | Quay lại bảng lấy cột thiếu | Nhiều lần thì cần `INCLUDE` |
| `Nested Loops` | Mỗi dòng ngoài, tìm ở bảng trong | Tốt khi đầu vào ngoài nhỏ và bảng trong có index |
| `Hash Match` | Dựng bảng băm rồi dò | Tốt cho tập lớn; cần memory grant, có thể tràn |
| `Merge Join` | Ghép hai đầu vào đã sắp | Rất hiệu quả khi cả hai đã đúng thứ tự |
| `Sort` | Sắp xếp | Thường bỏ được bằng index đúng thứ tự |
| `Adaptive Join` | Chọn hash hay nested loops lúc chạy | Engine tự phòng ước lượng sai |

```text
Seek Predicates : TenantID = 7 AND Status = 'PAID'   ← dùng B-tree để định vị (rẻ)
Predicate       : TotalAmount > 1000000              ← lọc sau khi đã đọc dòng (đắt)
```

Nếu điều kiện lọc chính nằm ở `Predicate` chứ không ở `Seek Predicates`, index chưa phục vụ đúng query.

<span id="74-warning-trong-plan-va-cach-xu-ly"></span>

### 7.4 Cảnh báo trong plan, và chuyển kiểu ngầm

| Cảnh báo | Nghĩa | Xử lý |
|---|---|---|
| Implicit conversion | Kiểu cột và kiểu tham số khác nhau | Sửa kiểu ở tham số hoặc ở schema |
| Sort/Hash spill | Memory grant không đủ | Sửa ước lượng, giảm dữ liệu |
| No join predicate | Thiếu điều kiện JOIN | Sửa query |
| Excessive grant | Xin bộ nhớ nhiều hơn dùng | Memory grant feedback, hoặc hint |
| Unmatched indexes | Filtered index không dùng được vì tham số | Mục 4.2 |

**Chuyển kiểu ngầm `NVARCHAR` → `VARCHAR` phụ thuộc collation.** Driver JDBC của Microsoft mặc định gửi chuỗi dạng `NVARCHAR` (`sendStringParametersAsUnicode=true`). Khi cột là `VARCHAR`, `NVARCHAR` có độ ưu tiên kiểu cao hơn, nên engine phải chuyển **cột** sang `NVARCHAR` để so sánh.

**Số đo (lab L6):** bảng 500.000 khách hàng, index trên cột `Code VARCHAR(20)`, tìm một mã.

| Collation của database | Tham số `VARCHAR` | Tham số `NVARCHAR` |
|---|---|---|
| `SQL_Latin1_General_CP1_CI_AS` (SQL collation) | 3 logical reads (seek) | **1.387** logical reads (quét index) |
| `Latin1_General_CI_AS` (Windows collation) | 3 logical reads (seek) | 3 logical reads (vẫn seek) |

Với Windows collation, engine biết cách chuyển giá trị tham số thành một khoảng seek trên cột `VARCHAR`, nên vẫn seek được. Với SQL collation thì không, và phải quét. Kiểm tra collation thật trước khi kết luận: `SELECT collation_name FROM sys.databases`. Sửa ở phía ứng dụng bằng cách gửi đúng kiểu, chi tiết ở [JDBC](../integration/jdbc_java.md).

```sql
-- Tìm plan có chuyển kiểu ngầm trong plan cache
SELECT TOP 20 qs.execution_count, qs.total_worker_time / qs.execution_count AS AvgCpuUs,
       SUBSTRING(st.text, 1, 300) AS QueryText
FROM sys.dm_exec_query_stats qs
CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st
CROSS APPLY sys.dm_exec_query_plan(qs.plan_handle) qp
WHERE CAST(qp.query_plan AS NVARCHAR(MAX)) LIKE '%CONVERT_IMPLICIT%'
ORDER BY qs.total_worker_time DESC;
```

<span id="8-statistics-nen-tang-cua-moi-estimate"></span>

## 8. Thống kê: nền của mọi ước lượng

<span id="81-cau-truc"></span>

### 8.1 Cấu trúc

```sql
DBCC SHOW_STATISTICS('Sales.Orders', 'IX_Orders_Tenant_Status_Date');
-- STAT_HEADER : số dòng, số dòng lấy mẫu, ngày cập nhật, số bước histogram
-- DENSITY_VEC : mật độ (1 / số giá trị khác nhau) cho từng tiền tố của khóa
-- HISTOGRAM   : tối đa 200 bước, CHỈ cho cột ĐẦU TIÊN của khóa
```

**Histogram chỉ có cho cột đầu tiên.** Với cột thứ hai trở đi, optimizer chỉ có mật độ trung bình, không biết phân bố. Cột lệch phân bố mạnh nên được cân nhắc đặt đầu, hoặc tạo thống kê riêng cho nó.

<span id="82-cap-nhat-statistics"></span>

### 8.2 Cập nhật thống kê

```sql
SELECT OBJECT_NAME(s.object_id) AS TableName, s.name AS StatName, sp.last_updated, sp.rows, sp.rows_sampled,
       sp.modification_counter, sp.steps
FROM sys.stats s CROSS APPLY sys.dm_db_stats_properties(s.object_id, s.stats_id) sp
WHERE OBJECTPROPERTY(s.object_id, 'IsUserTable') = 1
ORDER BY sp.modification_counter DESC;

UPDATE STATISTICS Sales.Orders WITH FULLSCAN;
UPDATE STATISTICS Sales.Orders WITH SAMPLE 30 PERCENT, PERSIST_SAMPLE_PERCENT = ON;
```

`PERSIST_SAMPLE_PERCENT` giải một vấn đề khó chịu: bạn cập nhật `FULLSCAN` bằng tay, rồi lần tự cập nhật sau dùng mẫu nhỏ và làm ước lượng xấu lại. Bật persist thì lần tự cập nhật giữ tỉ lệ bạn chọn.

Ở compat level 130 trở lên, ngưỡng tự cập nhật thống kê là số nhỏ hơn giữa `500 + 20% số dòng` và `√(1000 × số dòng)`. Bảng 100 triệu dòng tự cập nhật sau khoảng 316.000 thay đổi, thay vì 20 triệu như quy tắc 20% cũ. Nguồn: [Statistics](https://learn.microsoft.com/en-us/sql/relational-databases/statistics/statistics?view=sql-server-ver16).

<span id="83-statistics-khong-giai-quyet-uoc-gi"></span>

### 8.3 Khi thống kê mới vẫn cho ước lượng sai

| Tình huống | Vì sao | Cách chữa |
|---|---|---|
| Biến cục bộ hoặc `OPTIMIZE FOR UNKNOWN` | Dùng mật độ trung bình, không dùng histogram | Truyền tham số trực tiếp, hoặc `OPTION (RECOMPILE)` |
| Điều kiện trên biểu thức (`WHERE a + b > 10`) | Không có thống kê cho biểu thức | Computed column persisted kèm thống kê |
| Khóa tăng dần: dữ liệu mới nằm ngoài histogram | Bước cuối của histogram chưa biết dữ liệu mới | Phụ thuộc phiên bản cardinality estimator, xem dưới |

**Số đo khóa tăng dần (lab L8, lần chạy r9):** bảng 1 triệu sự kiện, thống kê `FULLSCAN`, rồi chèn thêm 50.000 sự kiện mới hơn bước cuối của histogram (`modification_counter` = 50.000). Query `WHERE EvTime >= <mốc mới>` với `OPTION (RECOMPILE)`, chạy bốn lần: bật/tắt `AUTO_UPDATE_STATISTICS` × compat 110/160. Trước mỗi lần, thống kê được đặt lại đúng trạng thái trên; trước và sau query đều ghi `last_updated` của thống kê.

| Tự cập nhật thống kê | Compat (CE) | Thống kê có được cập nhật trong lúc biên dịch? | Ước lượng của toán tử seek | Thực tế |
|---|---|---|---|---|
| Tắt | 110 (CE 70) | Không | **1 dòng** | 50.000 |
| Tắt | 160 (CE 160) | Không | **15.000 dòng** | 50.000 |
| Bật | 110 (CE 70) | Không: 50.000 < ngưỡng 500 + 20% = 200.500 | **1 dòng** | 50.000 |
| Bật | 160 (CE 160) | **Có**: 50.000 > ngưỡng √(1000 × 1.000.000) ≈ 31.623; sau query `rows` = 1.050.000, `modification_counter` = 0, `rows_sampled` = 472.860 | **20.141 dòng** (r9), **24.694 dòng** (r11) | 50.000 |

**Đọc kết quả cho đúng:** có **hai** cơ chế độc lập, và lab tách được cả hai.

1. **Mô hình ước lượng.** Hai dòng "Tắt" dùng cùng một histogram cũ, chỉ khác CE. CE 70 coi vùng ngoài histogram là gần như rỗng (1 dòng). CE 160 không làm vậy và ước lượng 15.000 dòng: vẫn thấp hơn thực tế hơn 3 lần, nhưng không còn là con số 1 dẫn tới nested loops cho 50.000 dòng.
2. **Ngưỡng tự cập nhật.** Ở compat 130 trở lên, ngưỡng động thấp hơn nhiều (31.623 so với 200.500 với bảng 1 triệu dòng), nên dòng "Bật, 160" đã **lấy mẫu lại thống kê ngay trước khi biên dịch**. Lần tự cập nhật này **lấy mẫu**: lần chạy r11 ghi `rows_sampled` = 472.860 trên 1.050.000 dòng. Vì mẫu ngẫu nhiên, ước lượng khác nhau giữa các lần chạy (20.141 ở r9, 24.694 ở r11) và đều thấp hơn 50.000.

Không cơ chế nào cho ước lượng đúng. Bài học thực tế: compat mới giảm mức độ của bài toán khóa tăng dần, nhưng với bảng nạp theo lô và query nhạy với số dòng, vẫn nên cập nhật thống kê chủ động sau mỗi đợt nạp. (Một lần chạy cũ ghi 46.015 dòng ở compat 160; lần đó không cố định trạng thái thống kê trước query nên không dùng để so sánh.)

Bài học chắc chắn từ phép đo: ở compat 130 trở lên, **ngưỡng tự cập nhật thấp hơn nhiều**, nên bài toán khóa tăng dần xuất hiện ít hơn. Bảng càng lớn, khoảng cách càng xa.

<span id="9-bao-tri-index"></span>

## 9. Bảo trì index

<span id="91-fragmentation-va-tai-sao-no-bi-noi-qua"></span>

### 9.1 Fragmentation, và vì sao bị nói quá

```sql
SELECT OBJECT_NAME(ips.object_id) AS TableName, i.name AS IndexName,
       ips.avg_fragmentation_in_percent, ips.avg_page_space_used_in_percent, ips.page_count
FROM sys.dm_db_index_physical_stats(DB_ID(), NULL, NULL, NULL, 'SAMPLED') ips
JOIN sys.indexes i ON ips.object_id = i.object_id AND ips.index_id = i.index_id
WHERE ips.page_count > 1000
ORDER BY ips.avg_fragmentation_in_percent DESC;
```

Ngưỡng hay dùng (dưới 5% bỏ qua, 5–30% reorganize, trên 30% rebuild) đến từ thời đĩa cơ. Microsoft hiện khuyên **đo lợi ích trước khi bảo trì theo ngưỡng cố định**. Nguồn: [Optimize index maintenance](https://learn.microsoft.com/en-us/sql/relational-databases/indexes/reorganize-and-rebuild-indexes?view=sql-server-ver16).

- Trên SSD/NVMe, thứ tự logic của page ít ảnh hưởng tốc độ đọc.
- Quan trọng hơn là **mật độ page** (`avg_page_space_used_in_percent`): page đầy một nửa nghĩa là cần gấp đôi page và gấp đôi RAM cho cùng dữ liệu.
- Rebuild **cập nhật thống kê với FULLSCAN** như một tác dụng phụ. Nhiều đội thấy "rebuild xong nhanh hơn" thực ra là nhờ thống kê mới, và cập nhật thống kê rẻ hơn rebuild nhiều.

```sql
ALTER INDEX IX_Orders_Tenant_Status_Date ON Sales.Orders REORGANIZE;   -- luôn online, không cập nhật thống kê
ALTER INDEX IX_Orders_Tenant_Status_Date ON Sales.Orders
    REBUILD WITH (ONLINE = ON, RESUMABLE = ON, MAXDOP = 4);
ALTER INDEX IX_Orders_Tenant_Status_Date ON Sales.Orders PAUSE;        -- dừng giữa chừng, RESUME sau
```

`ONLINE = ON` vẫn cần lock ngắn ở đầu và cuối. `WAIT_AT_LOW_PRIORITY` giúp khoảng đó không chặn workload:

```sql
ALTER INDEX ALL ON Sales.Orders REBUILD WITH (
    ONLINE = ON (WAIT_AT_LOW_PRIORITY (MAX_DURATION = 5 MINUTES, ABORT_AFTER_WAIT = SELF)));
```

**Dễ nhầm:** rebuild online là tính năng của Enterprise (và Developer). Trên Standard, `ONLINE = ON` báo lỗi.

<span id="92-fillfactor"></span>

### 9.2 FILLFACTOR

`FILLFACTOR` chừa chỗ trống trên page lá để chèn sau này không gây page split.

- Khóa tăng dần, chỉ chèn cuối: để 100 (mặc định). Chừa chỗ chỉ tốn RAM.
- Index trên cột ngẫu nhiên hoặc bị sửa nhiều: 80–90 là điểm khởi đầu, rồi đo page split.

Đánh đổi trực tiếp: fillfactor thấp thì ít page split (ghi tốt hơn) nhưng nhiều page hơn (đọc và RAM tệ hơn).

<span id="93-script-bao-tri"></span>

### 9.3 Script bảo trì

Không cần tự viết. Bộ `IndexOptimize` của Ola Hallengren là chuẩn thực tế trong cộng đồng; tham số quan trọng nhất cho production là `@TimeLimit`, để job bảo trì không tràn vào giờ làm việc.

<span id="10-kiem-toan-bo-index-hien-co"></span>

## 10. Kiểm toán bộ index hiện có

```sql
-- Index ít được đọc nhưng vẫn tốn chi phí ghi
SELECT OBJECT_NAME(i.object_id) AS TableName, i.name AS IndexName,
       ISNULL(u.user_seeks, 0) + ISNULL(u.user_scans, 0) + ISNULL(u.user_lookups, 0) AS Reads,
       ISNULL(u.user_updates, 0) AS Writes,
       ps.used_page_count * 8 / 1024 AS SizeMB
FROM sys.indexes i
LEFT JOIN sys.dm_db_index_usage_stats u ON i.object_id = u.object_id AND i.index_id = u.index_id AND u.database_id = DB_ID()
LEFT JOIN sys.dm_db_partition_stats ps ON i.object_id = ps.object_id AND i.index_id = ps.index_id
WHERE OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
  AND i.type_desc = 'NONCLUSTERED' AND i.is_primary_key = 0 AND i.is_unique_constraint = 0
ORDER BY Writes - Reads DESC;
```

Quy trình xóa index an toàn, vì `Reads = 0` có thể chỉ là "chưa tới kỳ báo cáo cuối tháng":

1. Thu số liệu sử dụng **liên tục ít nhất một chu kỳ nghiệp vụ** (thường một tháng), lưu ra bảng vì DMV mất khi restart.
2. Kiểm tra index không dùng để thực thi unique hay khóa ngoại.
3. `ALTER INDEX ... DISABLE` trước (giữ định nghĩa), thay vì `DROP` ngay; có sự cố thì `REBUILD` để bật lại.
4. `DROP` sau một chu kỳ nữa không có vấn đề.

<span id="11-trade-offs"></span>

## 11. Trade-off

| Quyết định | Được | Mất | Cách chọn |
|---|---|---|---|
| Thêm index | Query đích nhanh hơn nhiều | Ghi chậm hơn, tốn RAM và đĩa | Đo `logical reads` trước sau; ưu tiên đường đi quan trọng |
| `INCLUDE` nhiều cột | Khử key lookup | Tầng lá to ra | Chỉ include cột query thật sự trả về |
| Filtered index | Rất nhỏ, ước lượng tốt | Không dùng được với tham số (L9) | Điều kiện cứng trong SQL; unique bỏ qua NULL |
| Columnstore | Phân tích nhanh hơn nhiều lần | Ghi từng dòng chậm, tra một dòng kém | Bảng phân tích, hoặc NCCI cho báo cáo |
| Clustered theo GUID ngẫu nhiên | Khóa toàn cục | Page split, index phình | `NEWSEQUENTIALID()` hoặc clustered theo IDENTITY riêng |
| FILLFACTOR thấp | Ít page split | Nhiều page, nhiều RAM | Chỉ cho index bị chèn hoặc sửa ở giữa |
| Rebuild định kỳ | Mật độ page tốt, thống kê mới | Log lớn, cửa sổ bảo trì dài | Ưu tiên cập nhật thống kê; rebuild khi đo được lợi ích |

<span id="12-real-world-quy-trinh-tuning-mot-query-cham"></span>

## 12. Quy trình tuning một query chậm

```text
1. Lấy bằng chứng: Query Store hoặc sys.dm_exec_query_stats, query nào tốn nhất
2. Lấy plan thực tế + SET STATISTICS IO, TIME ON; ghi logical reads, CPU làm mốc
3. Tìm điểm ước lượng lệch ĐẦU TIÊN (từ phải sang): thống kê cũ? biến cục bộ? biểu thức? khóa tăng dần?
4. Tìm operator đắt nhất theo số dòng thực tế × số lần thực thi:
   Key lookup nhiều → INCLUDE · Sort → index đúng thứ tự · Scan mà cần ít dòng → index seek được · Spill → ước lượng
5. Xem cảnh báo: chuyển kiểu ngầm, unmatched indexes
6. Sửa MỘT thứ, đo lại bằng đúng chỉ số bước 2
7. Kiểm tra tác động phụ: index mới làm ghi chậm bao nhiêu, có trùng index cũ không
```

## 13. Tự giải thích theo Feynman

1. Bảng 2 triệu dòng, seek theo khóa chính đọc 3 page. Không chạy query, dự đoán seek trên bảng 2 tỷ dòng đọc bao nhiêu page.
2. Query trả 50.000 dòng; có index trên cột lọc nhưng plan lại quét cả bảng. Optimizer sai hay đúng? Dùng phép tính.
3. Filtered index chạy tốt khi thử trong SSMS với literal, nhưng ứng dụng Java gọi thì quét cả bảng. Vì sao?
4. Cột `Code VARCHAR(20)` có index. Hai server cùng ứng dụng Java, một server seek, server kia scan. Nêu một nguyên nhân có thể và cách kiểm.
5. Bảng log, query "1 giờ gần nhất" ước lượng 1 dòng, thực tế 50.000 dòng. Nêu hai cách chữa.

**Sai câu nào thì đọc lại:** câu 1 → §1 và [Architecture §4.1](architecture.md#41-page-8-kib-on-vi-oc-ghi-du-lieu) · câu 2 → §4.1 · câu 3 → §4.2 · câu 4 → §7.4 · câu 5 → §8.2, §8.3.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 2, thêm `INCLUDE` đủ cột trả về: optimizer còn chọn quét bảng không, và số page dự đoán là bao nhiêu?

??? note "Đáp án 1"

    Khoảng **4–5 page**. Mỗi page trung gian chứa khoảng 470 mục (lab: 9.434 page lá / 20 page tầng giữa). 2 tỷ dòng với khoảng 212 dòng mỗi page lá là khoảng 9,4 triệu page lá; 9,4 triệu / 470 ≈ 20.000 page tầng 1; / 470 ≈ 43 page tầng 2; rồi một page gốc. Tổng 4 tầng, seek đọc 4 page. Dữ liệu tăng 1.000 lần, seek chỉ đọc thêm 1 page: đó là sức mạnh của B-tree.

??? note "Đáp án 2"

    Thường là **đúng**. Seek + key lookup cho 50.000 dòng tốn khoảng 50.000 × 3–4 = 150.000–200.000 page đọc (ngẫu nhiên). Quét cả bảng 2 triệu dòng chỉ khoảng 9.500 page (tuần tự, có read-ahead). Chữa bằng cách làm index **covering** (`INCLUDE` các cột trả về) để bỏ key lookup, chứ không phải ép dùng index.

??? note "Đáp án 3"

    Trong SSMS bạn viết literal `WHERE Status = 'PENDING'`, khớp với bộ lọc của index. Ứng dụng Java dùng `PreparedStatement`, gửi `WHERE Status = @P0`. Plan có tham số phải đúng cho mọi giá trị, kể cả giá trị ngoài bộ lọc, nên optimizer không dùng filtered index (lab L9: 10 page so với 8.238 page). Cách chữa: viết điều kiện lọc cứng trong SQL của ứng dụng, thêm `OPTION (RECOMPILE)`, hoặc bỏ bộ lọc khỏi index.

??? note "Đáp án 4"

    **Collation khác nhau.** Driver JDBC mặc định gửi chuỗi dạng `NVARCHAR`. Trên database dùng SQL collation (ví dụ `SQL_Latin1_General_CP1_CI_AS`), so sánh `VARCHAR` với `NVARCHAR` làm mất seek; trên Windows collation (`Latin1_General_CI_AS`) thì vẫn seek (lab L6: 1.387 so với 3 page). Kiểm: `SELECT collation_name FROM sys.databases` trên cả hai, và tìm `CONVERT_IMPLICIT` trong plan. Chữa: gửi tham số đúng kiểu `VARCHAR` từ ứng dụng.

??? note "Đáp án 5"

    Đây là bài toán khóa tăng dần: dữ liệu mới nằm ngoài bước cuối của histogram, và thống kê chưa được cập nhật (lab L8, compat 110: ước lượng 1 dòng, thực tế 50.000). Cách 1: **cập nhật thống kê kịp thời** cho bảng đó (job riêng sau mỗi đợt nạp, hoặc trước các báo cáo theo giờ). Cách 2: nâng compat level lên 130 trở lên để dùng **ngưỡng tự cập nhật động** (bảng 1 triệu dòng: khoảng 31.623 thay đổi thay vì 200.500), theo quy trình nâng an toàn. Cách 3: partition theo thời gian để thống kê của phần mới nhỏ và mới. Lab L8 tách được hai phần: chỉ riêng CE 160 (thống kê không đổi) ước lượng 15.000 thay vì 1; ngưỡng động làm thống kê tự lấy mẫu lại (ước lượng 20.141). Cả hai vẫn thấp hơn 50.000, nên nâng compat giúp giảm mức độ nhưng không thay cho việc cập nhật thống kê sau mỗi đợt nạp.

## 14. Thử trên máy của bạn

Các số đo trong bài lấy từ `docs/sqlserver/labs/run_lab.py` (thí nghiệm L1, L6, L8, L9). Chạy lại trên máy có Docker:

```bash
python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only L1,L6,L8,L9
```

Số đo L8 ở mục 8.3 lấy từ các lần chạy `artifacts/runs/t02-lab-2026-12-24-r9` và `-r11` (có biến thể `AUTO_UPDATE_STATISTICS OFF`, ghi `last_updated`, `rows` và `rows_sampled` trước, sau query). L6 và L9 được chạy lại ở r11 và r12 với cùng số đọc; từ r12, runner tự xác nhận filtered index có được dùng hay không bằng toán tử đọc trong plan, không tính danh sách `UnmatchedIndexes`.

Runner tạo container mới, không mở cổng, sinh mật khẩu ngẫu nhiên không lưu ra ngoài, và ghi `result.json`. Số page và số dòng sẽ giống; thời gian thì tùy máy.

<span id="13-ghi-chu-chu-e-tiep-theo"></span>

## 15. Học tiếp

- [Transactions](transactions.md): index ảnh hưởng tới lock và blocking.
- [Query optimization](../performance/query_optimization.md): parameter sniffing, Query Store, IQP.
- [Partitioning](../performance/partitioning.md): aligned index, loại partition, SWITCH.
- [Monitoring](../performance/monitoring_troubleshooting.md): thu số liệu sử dụng index trước khi xóa.
