---
title: "T-SQL Advanced"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x), compat 160 trừ khi ghi khác; số đo lab L11 trên 2022-CU28-GDR1 (16.0.4335.5); hàm ghi 2025 là SQL Server 2025 (17.x)"
source_count: 4
---

# T-SQL Advanced

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture](architecture.md) · Học tiếp: [Indexing](indexing.md), [Transactions](transactions.md).

**Bài này dành cho ai:** lập trình viên (thường từ Java) viết SQL hằng ngày, muốn viết T-SQL vừa đúng vừa để optimizer làm tốt việc của nó.

**Học xong bạn làm được:**

1. Đổi một vòng lặp xử lý từng dòng thành một câu lệnh theo tập hợp, có chia lô khi tập lớn.
2. Dùng window function, `APPLY`, `OUTPUT` đúng chỗ, và tránh các bẫy về frame, NULL, `MERGE`.
3. Viết xử lý lỗi và dynamic SQL an toàn, biết phiên bản nào có hàm nào.

Bài chịu trách nhiệm I02 và một phần I08 trong [ma trận roadmap](../roadmap.md). Hành vi ghi "lab L11" đã chạy bằng `docs/sqlserver/labs/run_lab.py` trên **SQL Server 2022 CU28**; kết quả ở `artifacts/runs/t02-lab-2026-12-24-r4`.

<span id="t-sql-advanced"></span>

## 1. T-SQL nghĩ theo tập hợp, không theo vòng lặp

Một câu lệnh SQL **mô tả kết quả mong muốn**, không mô tả các bước. Optimizer tự chọn cách thực thi. Viết `WHILE` hay `CURSOR` để xử lý từng dòng là tự tước quyền đó, và trả thêm chi phí cho mỗi dòng.

```sql
-- Vòng lặp: mỗi dòng một lần tìm, một lần cập nhật, một log record riêng
DECLARE @id INT;
DECLARE c CURSOR FOR SELECT OrderID FROM Sales.Orders WHERE Status = 'NEW';
OPEN c; FETCH NEXT FROM c INTO @id;
WHILE @@FETCH_STATUS = 0
BEGIN
    UPDATE Sales.Orders SET Status = 'PROCESSING' WHERE OrderID = @id;
    FETCH NEXT FROM c INTO @id;
END
CLOSE c; DEALLOCATE c;

-- Tập hợp: một câu lệnh, một plan
UPDATE Sales.Orders SET Status = 'PROCESSING' WHERE Status = 'NEW';
```

**Phép tính bằng tay:** 100.000 dòng `NEW`. Cách vòng lặp chạy 100.000 câu `UPDATE`, mỗi câu tự tìm lại dòng qua B-tree (3–4 page) và tự là một transaction nếu không có `BEGIN TRAN` bao ngoài, tức 100.000 lần chờ ghi log. Cách tập hợp đọc dải dòng `NEW` một lần.

Cursor không phải luôn sai: nó hợp khi mỗi dòng phải gọi ra ngoài (gửi tin, gọi procedure không làm được theo tập). Nhưng đó phải là quyết định có lý do.

Khi tập cập nhật rất lớn, vẫn viết theo tập hợp nhưng **chia lô** để không giữ lock lâu và không làm log phình:

```sql
WHILE 1 = 1
BEGIN
    UPDATE TOP (4000) Sales.Orders SET Status = 'PROCESSING' WHERE Status = 'NEW';
    IF @@ROWCOUNT = 0 BREAK;    -- mỗi vòng là một transaction riêng: lock nhả sớm, log tái dùng được
END
```

Lô 4.000 nằm dưới ngưỡng lock escalation (tối thiểu 5.000 lock; lab đo được điểm escalate khoảng 6.250, xem [Transactions §3.3](transactions.md#33-lock-escalation)). Cần index trên `Status` để mỗi vòng không quét lại cả bảng.

## 2. CTE: công cụ đọc hiểu, không phải công cụ tối ưu

### 2.1 CTE thường

```sql
WITH CustomerRevenue AS (
    SELECT c.CustomerID, c.CompanyName, COUNT(o.OrderID) AS OrderCount, SUM(o.TotalAmount) AS TotalRevenue
    FROM Sales.Customers c
    LEFT JOIN Sales.Orders o ON c.CustomerID = o.CustomerID
    GROUP BY c.CustomerID, c.CompanyName)
SELECT * FROM CustomerRevenue WHERE TotalRevenue > 1000000 ORDER BY TotalRevenue DESC;
```

**CTE không tạo bảng tạm và không được lưu lại kết quả.** Nó là một cái tên cho biểu thức; optimizer chèn thẳng nó vào plan.

- CTE được tham chiếu 3 lần thì phần thân có thể chạy 3 lần.
- Muốn **tính một lần, dùng nhiều lần**, dùng bảng `#temp`: nó lưu kết quả thật và có thống kê riêng.

| Muốn gì | Dùng gì |
|---|---|
| Chia câu SQL dài cho dễ đọc | CTE |
| Đệ quy trên cây | Recursive CTE |
| Tính một lần, dùng nhiều lần, có thống kê | Bảng `#temp` |
| Tập rất nhỏ trong một phạm vi | Table variable (biết giới hạn ước lượng của nó) |

### 2.2 Recursive CTE

```sql
WITH OrgChart AS (
    SELECT EmployeeID, FullName, ManagerID, CAST(FullName AS NVARCHAR(MAX)) AS Path, 0 AS Depth
    FROM HR.Employees WHERE ManagerID IS NULL                       -- anchor: gốc
    UNION ALL
    SELECT e.EmployeeID, e.FullName, e.ManagerID, CAST(oc.Path + N' > ' + e.FullName AS NVARCHAR(MAX)), oc.Depth + 1
    FROM HR.Employees e JOIN OrgChart oc ON e.ManagerID = oc.EmployeeID)   -- phần đệ quy
SELECT EmployeeID, FullName, Depth, Path FROM OrgChart ORDER BY Path
OPTION (MAXRECURSION 100);   -- mặc định 100; 0 = không giới hạn, nguy hiểm nếu dữ liệu có vòng
```

| Rủi ro | Cách phòng |
|---|---|
| Dữ liệu có vòng (A quản lý B, B quản lý A) | Chạy tới `MAXRECURSION` rồi lỗi; chặn vòng ở tầng ghi, hoặc mang theo `Path` để dừng |
| Cây rộng và sâu | Mỗi tầng là một lần nested loop; cây đọc nhiều ghi ít thì cân nhắc `hierarchyid` hoặc lưu sẵn đường dẫn |

## 3. Window function: phần T-SQL đáng đầu tư nhất

Window function tính giá trị trên một "cửa sổ" các dòng liên quan **mà không gộp dòng lại** như `GROUP BY`. Nó xóa được phần lớn self-join và cursor trong code báo cáo.

### 3.1 Ba họ hàm

```sql
-- (a) Xếp hạng
SELECT OrderID, CustomerID, TotalAmount,
       ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY OrderDate DESC) AS rn,     -- 1,2,3,4
       RANK()       OVER (PARTITION BY CustomerID ORDER BY TotalAmount DESC) AS rnk,  -- 1,2,2,4
       DENSE_RANK() OVER (PARTITION BY CustomerID ORDER BY TotalAmount DESC) AS drnk  -- 1,2,2,3
FROM Sales.Orders;

-- (b) Tổng hợp trên cửa sổ
SELECT OrderID, CustomerID, OrderDate, TotalAmount,
       SUM(TotalAmount) OVER (PARTITION BY CustomerID) AS CustomerTotal,
       SUM(TotalAmount) OVER (PARTITION BY CustomerID ORDER BY OrderDate
                              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS RunningTotal
FROM Sales.Orders;

-- (c) Lấy giá trị dòng khác
SELECT CustomerID, OrderDate, TotalAmount,
       LAG(TotalAmount)  OVER (PARTITION BY CustomerID ORDER BY OrderDate) AS PrevAmount,
       LEAD(TotalAmount) OVER (PARTITION BY CustomerID ORDER BY OrderDate) AS NextAmount
FROM Sales.Orders;
```

<span id="32-rows-vs-range-cai-bay-pho-bien-nhat"></span>

### 3.2 ROWS và RANGE: cái bẫy phổ biến nhất

Viết `ORDER BY` trong `OVER()` mà **không** viết frame thì mặc định là `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. Nguồn: [OVER clause](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql?view=sql-server-ver16).

| Frame | "Cửa sổ" tính theo | Hệ quả |
|---|---|---|
| `ROWS` | Vị trí dòng | Các dòng cùng giá trị `ORDER BY` vẫn tính riêng từng dòng |
| `RANGE` | Giá trị của `ORDER BY` | Các dòng cùng giá trị gộp thành một nhóm ngang hàng (peer group) |

**Số đo (lab L11):** 200.000 dòng, mỗi ngày 400 dòng, `SUM(Amount) OVER (ORDER BY D)`:

| Dòng | Frame mặc định (RANGE) | `ROWS UNBOUNDED PRECEDING` |
|---|---|---|
| Dòng 1 của ngày đầu | **400** | 1 |
| Dòng 2 của ngày đầu | **400** | 2 |
| Dòng 3 của ngày đầu | **400** | 3 |

Với RANGE, mọi dòng cùng ngày đều thấy tổng của **cả ngày**: một "lũy kế" trông như sai. Trên lab (compat 160, Developer edition), cả hai cách đều **không tạo worktable** (0 logical reads trên Worktable). Tác giả suy luận đó là nhờ batch mode on rowstore, nhưng lab không chụp plan để xác nhận; batch mode on rowstore còn phụ thuộc edition. Lời khuyên cũ "RANGE tạo spool tốn kém trên đĩa" vẫn có thể đúng ở row mode; dù vậy, lý do chắc chắn để viết `ROWS` là **ngữ nghĩa khác nhau**.

Quy tắc: **luôn viết frame ra**, và chọn `ROWS` trừ khi thật sự muốn gộp theo giá trị.

**Dễ nhầm:** `LAST_VALUE(x) OVER (ORDER BY d)` không có frame trả về giá trị của dòng cuối **trong nhóm ngang hàng của dòng hiện tại**, không phải dòng cuối của cả partition. Muốn dòng cuối của partition thì viết `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`.

### 3.3 `WINDOW` clause (SQL Server 2022)

```sql
SELECT CustomerID, OrderDate, TotalAmount,
       SUM(TotalAmount) OVER w AS RunningTotal, AVG(TotalAmount) OVER w AS RunningAvg
FROM Sales.Orders
WINDOW w AS (PARTITION BY CustomerID ORDER BY OrderDate ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW);
```

Cải thiện về đọc hiểu, không về tốc độ: sửa frame ở một chỗ thay vì nhiều chỗ.

### 3.4 Mẫu dùng thật hay gặp

```sql
-- (1) Bản ghi mới nhất mỗi nhóm
WITH Ranked AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY OrderDate DESC, OrderID DESC) AS rn
    FROM Sales.Orders)
SELECT * FROM Ranked WHERE rn = 1;

-- (2) Khử trùng lặp có kiểm soát: giữ bản cũ nhất
WITH Dupes AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY Email ORDER BY CreatedAt) AS rn FROM Sales.Customers)
DELETE FROM Dupes WHERE rn > 1;

-- (3) Gaps and islands: gộp các khoảng trạng thái liền nhau
WITH Marked AS (
    SELECT DeviceID, StatusValue, ChangedAt,
           CASE WHEN LAG(StatusValue) OVER (PARTITION BY DeviceID ORDER BY ChangedAt) = StatusValue THEN 0 ELSE 1 END AS IsNew
    FROM Telemetry.DeviceStatus),
Grouped AS (
    SELECT *, SUM(IsNew) OVER (PARTITION BY DeviceID ORDER BY ChangedAt ROWS UNBOUNDED PRECEDING) AS IslandID FROM Marked)
SELECT DeviceID, StatusValue, MIN(ChangedAt) AS FromTime, MAX(ChangedAt) AS ToTime
FROM Grouped GROUP BY DeviceID, StatusValue, IslandID;
```

**Dễ nhầm** ở mẫu (1): `ORDER BY OrderDate DESC` mà không có cột phụ (`OrderID`) thì khi hai đơn cùng thời điểm, "bản mới nhất" được chọn tùy plan và có thể đổi giữa các lần chạy.

### 3.5 Index cho window function

`PARTITION BY a ORDER BY b` cần dữ liệu sắp theo `(a, b)`. Không có index phù hợp, plan có thêm một `Sort` (có thể tràn tempdb):

```sql
CREATE INDEX IX_Orders_Customer_Date ON Sales.Orders (CustomerID, OrderDate) INCLUDE (TotalAmount);
```

## 4. APPLY: công cụ bị dùng ít hơn mức nó đáng

`CROSS APPLY` / `OUTER APPLY` cho phép một truy vấn con **tham chiếu cột của bảng bên ngoài**, việc `JOIN` không làm được.

```sql
-- Top 3 đơn lớn nhất mỗi khách
SELECT c.CustomerID, o.OrderID, o.TotalAmount
FROM Sales.Customers c
CROSS APPLY (SELECT TOP 3 OrderID, TotalAmount FROM Sales.Orders o
             WHERE o.CustomerID = c.CustomerID ORDER BY o.TotalAmount DESC) o;

-- Giữ cả khách chưa có đơn (như LEFT JOIN)
SELECT c.CustomerID, last.OrderID, last.OrderDate
FROM Sales.Customers c
OUTER APPLY (SELECT TOP 1 OrderID, OrderDate FROM Sales.Orders o
             WHERE o.CustomerID = c.CustomerID ORDER BY o.OrderDate DESC) last;
```

| Top-N mỗi nhóm | `CROSS APPLY TOP (n)` | `ROW_NUMBER() ... WHERE rn <= n` |
|---|---|---|
| Cơ chế | Một lần seek cho mỗi nhóm | Đọc và sắp cả tập rồi lọc |
| Thắng khi | Ít nhóm, mỗi nhóm nhiều dòng, có index `(nhóm, cột sắp)` | Rất nhiều nhóm, đằng nào cũng phải đọc gần hết |

Không có câu trả lời mặc định; đo `logical reads` của cả hai trên dữ liệu thật.

## 5. MERGE và bài toán upsert

```sql
MERGE INTO Inventory.Stock WITH (HOLDLOCK) AS tgt
USING (SELECT ProductID, SUM(Quantity) AS Quantity FROM Staging.IncomingStock GROUP BY ProductID) AS src  -- gộp trước
ON tgt.ProductID = src.ProductID
WHEN MATCHED AND tgt.Quantity + src.Quantity <= 0 THEN DELETE
WHEN MATCHED THEN UPDATE SET tgt.Quantity = tgt.Quantity + src.Quantity, tgt.UpdatedAt = SYSUTCDATETIME()
WHEN NOT MATCHED BY TARGET THEN INSERT (ProductID, Quantity, UpdatedAt) VALUES (src.ProductID, src.Quantity, SYSUTCDATETIME())
OUTPUT $action, inserted.ProductID, deleted.Quantity AS OldQty, inserted.Quantity AS NewQty;
```

| Điều phải biết | Vì sao |
|---|---|
| **Nguồn phải duy nhất theo khóa nối** ([MERGE](https://learn.microsoft.com/en-us/sql/t-sql/statements/merge-transact-sql?view=sql-server-ver16)) | Một khóa xuất hiện hai lần trong nguồn thì `MERGE` báo lỗi 8672; gộp hoặc khử trùng trước |
| **`WITH (HOLDLOCK)` không phải trang trí** | Không có nó, hai session có thể cùng thấy "không khớp" rồi cùng `INSERT`, gây lỗi trùng khóa |
| **Upsert một dòng không cần `MERGE`** | Cặp `UPDATE` rồi `INSERT` trong một transaction dễ đọc và dễ suy luận hơn |

```sql
BEGIN TRAN;
    UPDATE Inventory.Stock WITH (UPDLOCK, SERIALIZABLE)
    SET Quantity = Quantity + @Qty, UpdatedAt = SYSUTCDATETIME()
    WHERE ProductID = @ProductID;
    IF @@ROWCOUNT = 0
        INSERT Inventory.Stock (ProductID, Quantity, UpdatedAt) VALUES (@ProductID, @Qty, SYSUTCDATETIME());
COMMIT;
```

`UPDLOCK, SERIALIZABLE` giữ lock trên **khoảng khóa** (kể cả khi dòng chưa tồn tại), nên hai session không thể cùng rơi vào nhánh `INSERT`.

## 6. OUTPUT clause: lấy dữ liệu đã thay đổi ngay tại chỗ

```sql
-- Lấy id vừa sinh cho nhiều dòng (SCOPE_IDENTITY chỉ cho một giá trị)
DECLARE @Inserted TABLE (OrderID INT, ClientRef NVARCHAR(50));
INSERT INTO Sales.Orders (CustomerID, OrderDate, TotalAmount, ClientRef)
OUTPUT inserted.OrderID, inserted.ClientRef INTO @Inserted
SELECT CustomerID, SYSUTCDATETIME(), TotalAmount, ClientRef FROM Staging.NewOrders;

-- Ghi audit trước/sau trong cùng câu lệnh
UPDATE Sales.Orders SET Status = 'CANCELLED'
OUTPUT deleted.OrderID, deleted.Status, inserted.Status, SYSUTCDATETIME(), SUSER_SNAME()
INTO Audit.OrderStatusChange (OrderID, OldStatus, NewStatus, ChangedAt, ChangedBy)
WHERE OrderID = @OrderID;
```

`OUTPUT` bỏ được một lượt khứ hồi và một cửa sổ race. **Dễ nhầm:** bảng đích của `OUTPUT ... INTO` không được có trigger đang bật, không được tham gia khóa ngoại, không có CHECK constraint; khi đó ghi vào bảng tạm trước.

<span id="7-error-handling-va-transaction-ung-cach"></span>

## 7. Xử lý lỗi và transaction đúng cách

```sql
SET XACT_ABORT ON;    -- lỗi runtime: hủy cả transaction, không để trạng thái nửa vời
SET NOCOUNT ON;
BEGIN TRY
    BEGIN TRANSACTION;
        UPDATE Finance.Accounts SET Balance = Balance - @Amount WHERE AccountID = @From;
        IF @@ROWCOUNT <> 1 THROW 50010, 'Source account not found', 1;
        UPDATE Finance.Accounts SET Balance = Balance + @Amount WHERE AccountID = @To;
        IF @@ROWCOUNT <> 1 THROW 50011, 'Target account not found', 1;
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;    -- ném lại nguyên mã lỗi và thông báo gốc
END CATCH;
```

| Lỗi hay gặp | Vì sao sai | Cách đúng |
|---|---|---|
| `IF @@TRANCOUNT > 0 ROLLBACK` | Không phân biệt transaction còn commit được hay đã hỏng | `XACT_STATE()`: 1 commit được, -1 đã hỏng, 0 không có |
| Không bật `XACT_ABORT` | Một số lỗi (ví dụ lock timeout 1222) chỉ hủy câu lệnh, transaction vẫn mở | `SET XACT_ABORT ON` đầu procedure |
| `RAISERROR(@msg, ...)` để ném lại | Mất mã lỗi gốc | `THROW;` không tham số |
| Coi `BEGIN TRAN` lồng nhau là transaction con | Chỉ tăng `@@TRANCOUNT`; `ROLLBACK` ở đâu cũng rollback tất cả | Một điểm bắt đầu transaction; savepoint khi thật cần |

Savepoint khi cần rollback một phần:

```sql
BEGIN TRAN;
    INSERT INTO Sales.Orders (...) VALUES (...);
    SAVE TRANSACTION AfterOrder;
    BEGIN TRY
        INSERT INTO Sales.OrderItems (...) VALUES (...);
    END TRY
    BEGIN CATCH
        ROLLBACK TRANSACTION AfterOrder;   -- lùi tới savepoint, transaction vẫn mở
    END CATCH;
COMMIT;
```

**Dễ nhầm:** savepoint không cứu được transaction đã bị đánh dấu hỏng (`XACT_STATE() = -1`, ví dụ khi bật `XACT_ABORT`), và không dùng được với distributed transaction.

## 8. Dynamic SQL an toàn

```sql
-- SAI: nối chuỗi từ dữ liệu người dùng → SQL injection
EXEC('SELECT * FROM Sales.Orders WHERE CustomerID = ' + @Input);

-- ĐÚNG: tham số hóa bằng sp_executesql
DECLARE @sql NVARCHAR(MAX) = N'SELECT OrderID, TotalAmount FROM Sales.Orders WHERE CustomerID = @CustID AND Status = @Status;';
EXEC sys.sp_executesql @sql, N'@CustID INT, @Status VARCHAR(20)', @CustID = @CustomerID, @Status = @Status;

-- Tên object là biến → QUOTENAME, không bao giờ nối trần
SET @sql = N'SELECT COUNT(*) FROM ' + QUOTENAME(@schema) + N'.' + QUOTENAME(@table) + N';';
```

Ngoài an toàn, `sp_executesql` cho **plan dùng lại được** và tham số **có kiểu rõ ràng**. Khai kiểu tham số khớp kiểu cột (`VARCHAR` cho cột `VARCHAR`), nếu không có thể mất seek tùy collation ([Indexing §7.4](indexing.md#74-warning-trong-plan-va-cach-xu-ly)).

<span id="81-mau-optional-parameter-noi-dynamic-sql-thang-ro"></span>

### 8.1 Mẫu "tham số tùy chọn": nơi dynamic SQL thắng rõ

```sql
-- Catch-all: một plan phải phục vụ mọi tổ hợp, thường thành scan
SELECT * FROM Sales.Orders
WHERE (@CustomerID IS NULL OR CustomerID = @CustomerID)
  AND (@Status IS NULL OR Status = @Status)
  AND (@FromDate IS NULL OR OrderDate >= @FromDate);
-- Chữa nhanh: OPTION (RECOMPILE)

-- Bền hơn: chỉ sinh điều kiện cần, vẫn tham số hóa
DECLARE @sql NVARCHAR(MAX) = N'SELECT OrderID, CustomerID, Status, OrderDate, TotalAmount FROM Sales.Orders WHERE 1 = 1';
IF @CustomerID IS NOT NULL SET @sql += N' AND CustomerID = @CustomerID';
IF @Status     IS NOT NULL SET @sql += N' AND Status = @Status';
IF @FromDate   IS NOT NULL SET @sql += N' AND OrderDate >= @FromDate';
EXEC sys.sp_executesql @sql, N'@CustomerID INT, @Status VARCHAR(20), @FromDate DATE', @CustomerID, @Status, @FromDate;
```

Mỗi tổ hợp điều kiện là một văn bản SQL riêng, nên có plan riêng. SQL Server 2025 có optional parameter plan optimization cho đúng dạng này ([Query optimization §5](../performance/query_optimization.md#5-intelligent-query-processing-iqp)).

## 9. Temporal table: lịch sử tự động

```sql
CREATE TABLE Catalog.Products (
    ProductID INT NOT NULL PRIMARY KEY, Name NVARCHAR(100) NOT NULL, Price DECIMAL(19,4) NOT NULL,
    ValidFrom DATETIME2(3) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    ValidTo   DATETIME2(3) GENERATED ALWAYS AS ROW END   HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME (ValidFrom, ValidTo))
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = Catalog.ProductsHistory, HISTORY_RETENTION_PERIOD = 3 YEARS));

SELECT * FROM Catalog.Products FOR SYSTEM_TIME AS OF '2026-03-01T10:00:00';
SELECT * FROM Catalog.Products FOR SYSTEM_TIME ALL WHERE ProductID = 1 ORDER BY ValidFrom;
```

**Số đo (lab L11):** trong một transaction, `UPDATE` dòng 1 sau 2 giây và dòng 2 sau 4 giây. Cả hai dòng có **cùng `ValidFrom`**, bằng đúng thời điểm transaction bắt đầu (lệch 0 ms), không phải thời điểm từng câu `UPDATE`.

Hệ quả:

- Thời gian ghi là **UTC lúc transaction bắt đầu** ([Temporal tables](https://learn.microsoft.com/en-us/sql/relational-databases/tables/temporal-tables?view=sql-server-ver16)). Transaction dài 10 phút ghi lịch sử như thể mọi thay đổi xảy ra ở phút đầu.
- `HIDDEN` giúp `SELECT *` của ứng dụng cũ không thấy thêm cột.
- Temporal table trả lời "dữ liệu trông thế nào lúc đó", **không** trả lời "ai đổi và vì sao". Câu hỏi đó cần audit ([Security](../administration/security.md)).

| Cơ chế | Trả lời câu hỏi | Xem thêm |
|---|---|---|
| Temporal table | Trạng thái tại một thời điểm | Mục này |
| Change Tracking | Dòng nào đổi từ version X (không có giá trị cũ) | [Data movement §3](../integration/data_movement.md#3-change-tracking-nhe-chi-cho-biet-cai-gi-a-oi) |
| CDC | Thay đổi nào, giá trị trước và sau, theo thứ tự | [Data movement §4](../integration/data_movement.md#4-change-data-capture-cdc-oi-the-nao) |
| SQL Server Audit | Ai làm gì, khi nào | [Security](../administration/security.md) |
| Ledger table (2022) | Bằng chứng mật mã rằng lịch sử không bị sửa | [Security](../administration/security.md) |

## 10. JSON trong T-SQL

### 10.1 Nền tảng (2016+)

```sql
DECLARE @json NVARCHAR(MAX) = N'{"orderNo":"SO-1001","customer":{"id":42},"lines":[{"sku":"P-1","qty":2},{"sku":"P-2","qty":5}]}';
SELECT JSON_VALUE(@json, '$.orderNo') AS OrderNo;            -- giá trị đơn
SELECT JSON_QUERY(@json, '$.lines') AS LinesJson;            -- object hoặc mảng
SELECT sku, qty FROM OPENJSON(@json, '$.lines') WITH (sku NVARCHAR(50) '$.sku', qty INT '$.qty');   -- mảng thành bảng
SELECT o.OrderID AS [order.id], o.TotalAmount AS [order.amount] FROM Sales.Orders o WHERE o.OrderID = @id
FOR JSON PATH, WITHOUT_ARRAY_WRAPPER;                        -- kết quả thành JSON
```

`JSON_OBJECT`, `JSON_ARRAY`, `JSON_PATH_EXISTS` có từ SQL Server 2022.

### 10.2 Lưu JSON trong cột: `nvarchar(max)` hay kiểu `json`?

Trên SQL Server 2022, JSON lưu dạng `nvarchar(max)` kèm `CHECK (ISJSON(col) = 1)`. Muốn index một thuộc tính thì tạo computed column:

```sql
ALTER TABLE Events.Store ADD UserID AS CAST(JSON_VALUE(Payload, '$.userId') AS INT) PERSISTED;
CREATE INDEX IX_Events_UserID ON Events.Store (UserID);
```

SQL Server 2025 có **kiểu `json` gốc** và JSON index ([SQL Server 2025](../modern/sqlserver_2025.md)).

Nguyên tắc không đổi theo phiên bản: **thuộc tính nào hay được lọc, sắp xếp, JOIN thì tách thành cột thật**. JSON hợp cho phần dữ liệu đổi hình dạng liên tục, không hợp làm trục truy vấn chính.

<span id="11-ham-t-sql-hien-ai-theo-version"></span>

## 11. Hàm T-SQL theo phiên bản

| Hàm / cú pháp | Có từ | Ghi chú |
|---|---|---|
| `STRING_AGG(x, sep) WITHIN GROUP (ORDER BY ...)` | 2017 | Gộp chuỗi có thứ tự |
| `STRING_SPLIT(s, sep, 1)` (cột `ordinal`) | 2022 | Tách và giữ thứ tự |
| `GREATEST` / `LEAST` | 2022 | Max/min theo hàng |
| `DATETRUNC`, `DATE_BUCKET` | 2022 | Cắt hoặc gom thời gian |
| `GENERATE_SERIES` | 2022 | **Cần compat 160** ([nguồn](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql?view=sql-server-ver16)): lab L11, compat 150 báo lỗi 208 "Invalid object name" |
| `IS [NOT] DISTINCT FROM` | 2022 | So sánh an toàn với NULL |
| `WINDOW` clause | 2022 | Đặt tên cửa sổ |
| `APPROX_PERCENTILE_CONT/DISC` | 2022 | Phân vị xấp xỉ |
| `JSON_OBJECT` / `JSON_ARRAY` / `JSON_PATH_EXISTS` | 2022 | Dựng và kiểm tra JSON |
| `REGEXP_LIKE`, `REGEXP_REPLACE`, ... | 2025 | Regex gốc |
| Toán tử nối chuỗi `\|\|` | 2025 | Lab L11: trên 2022 là **lỗi cú pháp** |
| Kiểu `json`, kiểu `vector` | 2025 | Xem [SQL Server 2025](../modern/sqlserver_2025.md) |

```sql
-- Sinh dải ngày không cần bảng số (compat 160)
SELECT DATEADD(DAY, value, '2026-01-01') AS D FROM GENERATE_SERIES(0, 30);

-- So sánh an toàn với NULL
SELECT * FROM Staging.Customers s JOIN Sales.Customers t ON t.CustomerID = s.CustomerID
WHERE s.Email IS DISTINCT FROM t.Email;   -- khác nhau, kể cả khi một bên NULL
```

**Dễ nhầm:** `DATETRUNC` dùng trong `SELECT` và `GROUP BY` thì tốt, nhưng **bọc quanh cột trong `WHERE`** vẫn làm mất seek. Lọc thời gian luôn viết dạng khoảng nửa mở: `WHERE OrderDate >= @from AND OrderDate < @toExclusive`.

<span id="12-trade-offs"></span>

## 12. Trade-off

| Lựa chọn | Được | Mất | Khi nào |
|---|---|---|---|
| CTE | Dễ đọc, có đệ quy | Không lưu kết quả, có thể chạy nhiều lần | Chia nhỏ query phức tạp |
| Bảng `#temp` | Lưu kết quả thật, có thống kê | Ghi tempdb, có thể gây biên dịch lại | Kết quả trung gian lớn, dùng nhiều lần |
| Table variable | Ít biên dịch lại | Ước lượng kém hơn (2019+ đỡ hơn nhờ deferred compilation) | Tập rất nhỏ |
| `MERGE` | Một câu lệnh, có `$action` | Nguồn phải duy nhất, cần `HOLDLOCK` | Nạp lô từ staging đã gộp |
| `UPDATE` + `INSERT` | Đơn giản, dễ suy luận | Hai câu lệnh | Upsert một dòng từ ứng dụng |
| Dynamic SQL | Plan đúng cho từng hình dạng | Khó đọc, nguy cơ injection nếu cẩu thả | Tham số tùy chọn, tên object động |
| Temporal table | Lịch sử tự động | Bảng lịch sử phình, thêm chi phí ghi | Cần xem trạng thái theo thời gian |
| JSON trong cột | Schema linh hoạt | Truy vấn và index kém hơn cột thật | Dữ liệu đa dạng, không phải trục truy vấn |

## 13. Anti-pattern T-SQL và cách sửa

```sql
-- 1. Hàm bọc cột trong WHERE
WHERE YEAR(OrderDate) = 2026                                   -- ✗
WHERE OrderDate >= '2026-01-01' AND OrderDate < '2027-01-01'   -- ✓

-- 2. Lệch kiểu
WHERE CustomerID = '100'       -- ✗ CustomerID là INT
WHERE CustomerID = 100         -- ✓

-- 3. NOT IN với truy vấn con có NULL: rỗng mà không báo gì
WHERE x NOT IN (SELECT y FROM ...)              -- ✗ lab L11: 0 dòng khi danh sách có một NULL
WHERE NOT EXISTS (SELECT 1 FROM ... WHERE y = x) -- ✓ lab L11: 2 dòng đúng

-- 4. Scalar UDF trong SELECT/WHERE
--    2019+ có scalar UDF inlining nhưng không cho mọi hàm (xem sys.sql_modules.is_inlineable).
--    An toàn nhất: viết lại thành inline table-valued function và CROSS APPLY.

-- 5. Multi-statement TVF: hộp đen với ước lượng cố định → dùng inline TVF

-- 6. Chia số nguyên
SELECT 1/3;                         -- ✗ = 0
SELECT CAST(a AS DECIMAL(19,4)) / b; -- ✓
```

Vì sao `NOT IN` với NULL trả rỗng: `x NOT IN (1, NULL)` nghĩa là `x <> 1 AND x <> NULL`. `x <> NULL` luôn là UNKNOWN, nên cả biểu thức không bao giờ TRUE.

<span id="14-compare-t-sql-vs-plpgsql-vs-plsql"></span>

## 14. So với PL/pgSQL và PL/SQL

| Chủ đề | T-SQL (2022) | PL/pgSQL (PostgreSQL) | PL/SQL (Oracle) |
|---|---|---|---|
| Upsert | `MERGE`, hoặc `UPDATE`/`INSERT` | `INSERT ... ON CONFLICT` | `MERGE` |
| Xử lý lỗi | `TRY/CATCH` + `THROW` | `EXCEPTION WHEN` | `EXCEPTION WHEN` |
| Bảng tạm | `#temp`, `@table` | `CREATE TEMP TABLE` | Global temporary table |
| Temporal | System-versioned table | Extension hoặc trigger | Flashback Query |
| JSON | `JSON_VALUE`/`OPENJSON`; kiểu `json` từ 2025 | `json`/`jsonb` gốc | Kiểu `JSON` |
| Nối chuỗi | `+`, `CONCAT`; `\|\|` từ 2025 | `\|\|` | `\|\|` |

**Dễ nhầm khi chuyển code:** `+` của T-SQL trả `NULL` nếu một vế là `NULL`, còn `CONCAT` coi `NULL` là chuỗi rỗng.

## 15. Tự giải thích theo Feynman

1. Một job cập nhật 2 triệu dòng bằng cursor mất 40 phút. Viết lại thế nào, và cần gì để mỗi vòng không quét cả bảng?
2. Báo cáo "lũy kế doanh thu theo ngày" ra cùng một số cho mọi đơn trong một ngày. Lỗi ở đâu?
3. Hai service cùng upsert một `ProductID` mới bằng `MERGE` không có `HOLDLOCK`, thỉnh thoảng lỗi trùng khóa. Giải thích bằng timeline.
4. Bạn dùng temporal table để xem "giá lúc 10:00:01", nhưng transaction cập nhật giá bắt đầu lúc 09:59 và commit lúc 10:02. Thấy giá nào, vì sao?
5. `WHERE CustomerID NOT IN (SELECT CustomerID FROM Sales.Orders)` trả 0 dòng dù chắc chắn có khách chưa mua. Vì sao, và sửa thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §3.2 · câu 3 → §5 · câu 4 → §9 · câu 5 → §13.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 3, nếu hai service upsert hai `ProductID` khác nhau cùng lúc, `HOLDLOCK` có làm chúng chặn nhau không, vì sao?

??? note "Đáp án 1"

    Viết lại theo tập hợp có chia lô: `UPDATE TOP (4000) ... WHERE <điều kiện chưa xử lý>` trong vòng `WHILE`, dừng khi `@@ROWCOUNT = 0`. Mỗi vòng là một transaction ngắn, dưới ngưỡng lock escalation. Điều kiện chọn dòng phải có index (ví dụ trên `Status`), và câu `UPDATE` phải làm dòng **ra khỏi** điều kiện đó; nếu không, mỗi vòng lại quét từ đầu hoặc lặp vô hạn.

??? note "Đáp án 2"

    Frame mặc định khi có `ORDER BY` mà không viết frame là `RANGE ... CURRENT ROW`: mọi dòng có cùng ngày là một nhóm ngang hàng và đều nhận tổng của cả nhóm (lab L11: 400, 400, 400 thay vì 1, 2, 3). Sửa: viết `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`, và thêm cột phụ vào `ORDER BY` (ví dụ `OrderID`) để thứ tự trong cùng ngày xác định.

??? note "Đáp án 3"

    Không có `HOLDLOCK`, `MERGE` kiểm tra "khớp hay không" dưới READ COMMITTED: lock đọc được nhả ngay. t1: A kiểm tra, không thấy `ProductID` → định `INSERT`. t2: B kiểm tra, cũng không thấy → định `INSERT`. t3: A chèn thành công. t4: B chèn → lỗi trùng khóa. `HOLDLOCK` (tương đương SERIALIZABLE cho bảng đó) giữ lock trên khoảng khóa từ lúc kiểm tra tới hết câu lệnh, nên B phải chờ A xong rồi mới thấy dòng đã có.

??? note "Đáp án 4"

    Thấy **giá mới**. Temporal table ghi `ValidFrom` bằng **thời điểm transaction bắt đầu** (09:59), không phải lúc commit (lab L11: hai `UPDATE` cách nhau 2 giây vẫn có cùng `ValidFrom` bằng lúc bắt đầu transaction). Vì vậy truy vấn `AS OF 10:00:01` thấy giá mới, dù lúc 10:00:01 transaction chưa commit và không ai khác nhìn thấy giá đó. Transaction dài làm lịch sử "lùi" về điểm bắt đầu.

??? note "Đáp án 5"

    `Sales.Orders.CustomerID` có ít nhất một giá trị NULL. `x NOT IN (..., NULL)` tương đương `... AND x <> NULL`, và `x <> NULL` luôn UNKNOWN, nên không dòng nào thỏa (lab L11: `NOT IN` 0 dòng, `NOT EXISTS` 2 dòng). Sửa bằng `NOT EXISTS (SELECT 1 FROM Sales.Orders o WHERE o.CustomerID = c.CustomerID)`, hoặc lọc `WHERE CustomerID IS NOT NULL` trong truy vấn con.

<span id="15-ghi-chu-chu-e-tiep-theo"></span>

## 16. Học tiếp

- [Indexing](indexing.md): index từ hình dạng query, đọc plan.
- [Transactions](transactions.md): isolation, lock hint, deadlock, retry.
- [Query optimization](../performance/query_optimization.md): parameter sniffing, Query Store.
- [JDBC](../integration/jdbc_java.md): gọi các mẫu này từ Java.
