---
title: "SQL Server Transactions, Locking & Isolation"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed, disk-based rowstore, không có optimized locking; mục 9 là SQL Server 2025 (17.x); In-Memory OLTP chỉ nhắc ở mục 10; Azure SQL bật RCSI sẵn"
source_count: 8
---

# SQL Server Transactions, Locking & Isolation

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture](architecture.md) · Học tiếp: [Indexing](indexing.md), [Query optimization](../performance/query_optimization.md), [JDBC](../integration/jdbc_java.md).

**Bài này dành cho ai:** người đã hiểu page và log ở [Architecture](architecture.md), cần viết code ghi dữ liệu đồng thời cho đúng và xử lý được blocking, deadlock.

**Học xong bạn làm được:**

1. Vẽ timeline hai session và dự đoán ai chờ ai dưới từng isolation level.
2. Chọn giữa ghi tương đối, khóa trước (`UPDLOCK`) và optimistic (`ROWVERSION`) cho một bất biến nghiệp vụ.
3. Tìm root blocker, đọc deadlock graph, và viết retry chỉ lặp lại những gì lặp được.

Bài chịu trách nhiệm I08 và một phần I09 (retry, kết quả không rõ sau commit) trong [ma trận roadmap](../roadmap.md). Default và hành vi lấy từ Microsoft Learn bản **SQL Server 2022 (16.x)**, chủ yếu từ [Locking and row versioning guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver16) và [Deadlocks guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-deadlocks-guide?view=sql-server-ver16).

<span id="sql-server-transactions-locking-isolation"></span>
<span id="1-van-e-that-hai-nguoi-ghi-cung-luc"></span>

## 1. Vấn đề thật: hai người ghi cùng lúc

Tồn kho sản phẩm 1 là 10. Hai nhân viên bán hàng cùng lúc:

```text
Session A: đọc Stock = 10        Session B: đọc Stock = 10
Session A: ghi Stock = 10 - 3    Session B: ghi Stock = 10 - 5
Kết quả: 5. Đúng ra phải là 2. Thay đổi của A bị mất.
```

Đây là **lost update**. Mỗi câu `UPDATE` riêng lẻ đều đúng, đều có lock. Lỗi nằm ở khoảng giữa đọc và ghi. Transaction và isolation tồn tại để trả lời: *khi nhiều session đọc ghi cùng dữ liệu, điều gì được bảo đảm, và điều gì không?*

| Thuộc tính ACID | Nghĩa | SQL Server bảo đảm bằng |
|---|---|---|
| **Atomicity** | Tất cả hoặc không gì cả | Log và rollback (hoặc PVS nếu bật ADR) |
| **Consistency** | Từ trạng thái hợp lệ sang trạng thái hợp lệ | Constraint, trigger, và logic ứng dụng |
| **Isolation** | Không thấy trạng thái nửa vời của nhau | Lock, hoặc row version, tùy isolation level |
| **Durability** | Đã "OK" thì không mất khi sập | Log xuống đĩa trước khi trả "OK" (fully durable) |

**Dễ nhầm:** "Consistency" ở đây **không** có nghĩa là số liệu nghiệp vụ đúng. Lost update ở trên thỏa mọi constraint, nên SQL Server coi là hợp lệ. Bảo vệ bất biến nghiệp vụ là việc của bạn (mục 6).

<span id="2-ieu-khien-transaction-trong-t-sql"></span>

## 2. Điều khiển transaction trong T-SQL

```sql
-- Autocommit (mặc định): mỗi câu lệnh là một transaction
UPDATE Sales.Orders SET Status = 'PAID' WHERE OrderID = 1;

-- Explicit: nhiều câu lệnh cùng thành công hoặc cùng thất bại
BEGIN TRANSACTION;
    UPDATE Finance.Accounts SET Balance = Balance - @amt WHERE AccountID = @from;
    UPDATE Finance.Accounts SET Balance = Balance + @amt WHERE AccountID = @to;
COMMIT TRANSACTION;

SELECT @@TRANCOUNT AS Depth, XACT_STATE() AS State;
-- XACT_STATE(): 1 = commit được, -1 = đã hỏng (chỉ rollback được), 0 = không có transaction
```

<span id="21-begin-tran-long-nhau-khong-phai-nested-transaction"></span>

### 2.1 `BEGIN TRAN` lồng nhau không tạo transaction con

```sql
BEGIN TRAN;          -- @@TRANCOUNT = 1: transaction thật bắt đầu
    BEGIN TRAN;      -- @@TRANCOUNT = 2: KHÔNG có transaction mới
    COMMIT;          -- @@TRANCOUNT = 1: KHÔNG commit gì cả
COMMIT;              -- @@TRANCOUNT = 0: giờ mới thật sự commit

BEGIN TRAN;
    BEGIN TRAN;
    ROLLBACK;        -- @@TRANCOUNT = 0 ngay: rollback TOÀN BỘ, kể cả tầng ngoài
COMMIT;              -- lỗi 3902: không còn transaction để commit
```

Vì vậy: **chỉ một tầng quyết định commit**, thường là ứng dụng hoặc procedure ngoài cùng. Procedure con chỉ tham gia transaction có sẵn:

```sql
CREATE OR ALTER PROCEDURE Sales.usp_AddOrderItem @OrderID BIGINT, @Sku VARCHAR(50), @Qty INT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;            -- lỗi runtime thì hủy cả transaction, không để nửa vời
    DECLARE @ownTran BIT = 0;
    IF @@TRANCOUNT = 0 BEGIN BEGIN TRAN; SET @ownTran = 1; END
    BEGIN TRY
        INSERT INTO Sales.OrderItems (OrderID, Sku, Qty) VALUES (@OrderID, @Sku, @Qty);
        IF @ownTran = 1 COMMIT;
    END TRY
    BEGIN CATCH
        IF @ownTran = 1 AND XACT_STATE() <> 0 ROLLBACK;
        THROW;
    END CATCH
END
```

<span id="22-nguyen-tac-transaction-ngan"></span>

### 2.2 Transaction ngắn, và vì sao

Một transaction đang mở giữ ba thứ:

1. **Lock:** người khác phải chờ.
2. **Log:** phần log từ lúc nó bắt đầu không được tái dùng (`ACTIVE_TRANSACTION`), trừ khi bật ADR.
3. **Row version:** nếu có RCSI/SNAPSHOT, các bản cũ mà nó có thể cần không được dọn.

```text
✗ BEGIN TRAN → đọc → gọi API bên ngoài (2 giây) → ghi → COMMIT
✓ đọc → gọi API bên ngoài → BEGIN TRAN → kiểm tra lại và ghi → COMMIT
```

Nếu đọc và ghi phải nhất quán, giải pháp không phải mở transaction dài, mà là **ghi có điều kiện** (mục 6).

<span id="3-lock-co-che-mac-inh-cua-sql-server"></span>

## 3. Lock: cơ chế mặc định của SQL Server 2022

<span id="31-lock-mode"></span>

### 3.1 Các mode lock

| Mode | Tên | Ai xin | Tương thích với |
|---|---|---|---|
| **S** | Shared | Người đọc dưới READ COMMITTED trở lên | S, IS, U |
| **U** | Update | Bước "tìm dòng để sửa" | S, IS (không tương thích U khác) |
| **X** | Exclusive | Người ghi | Không gì cả |
| **IS / IX / SIX** | Intent | Đặt trên page và bảng, báo "bên dưới có lock" | Theo ma trận intent |
| **Sch-S / Sch-M** | Schema stability / modification | Query đang chạy / DDL | Sch-S tương thích mọi thứ trừ Sch-M |
| **Range** | Key-range | SERIALIZABLE | Chặn chèn vào khoảng khóa |

**U lock chống một loại deadlock.** Nếu hai session cùng giữ S rồi cùng muốn nâng lên X, cả hai chờ nhau mãi. Với U, chỉ một session được vào bước "sẽ sửa"; session kia chờ ngay từ đầu.

<span id="32-he-thong-phan-cap-va-intent-lock"></span>

### 3.2 Phân cấp và intent lock

```text
Database
   └── Table (IS / IX / S / X / Sch-S / Sch-M)
         └── Page (IS / IX / S / X)
               └── Row hoặc Key (S / U / X, và key-range)
```

Intent lock cho phép engine biết "bên dưới có ai đang lock" mà không phải duyệt từng dòng, nhờ đó lock mức bảng xung đột được phát hiện ngay. Một chuyện khác hay gặp khi deploy là **schema lock**: `ALTER TABLE` cần Sch-M, không tương thích với Sch-S mà mọi query đang chạy giữ, nên bị một `SELECT` dài chặn, và khi đã xếp hàng chờ Sch-M thì mọi query mới vào bảng cũng phải chờ sau nó. Deploy schema giữa giờ cao điểm hay vấp đúng chỗ này.

<span id="33-lock-escalation"></span>

### 3.3 Lock escalation

Khi **một câu lệnh** giữ **ít nhất 5.000 lock** trên một bảng hoặc index (hoặc một partition nếu `LOCK_ESCALATION = AUTO`), engine thử đổi chúng thành một lock trên cả bảng. Nếu bị chặn, nó thử lại mỗi khi câu lệnh lấy thêm 1.250 lock. Áp lực bộ nhớ lock cũng có thể kích hoạt escalation. Nguồn: [Locking guide, lock escalation](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver16).

**Số đo (lab L4b, SQL Server 2022 CU28):** một câu `UPDATE` trên một bảng, đếm lock trong transaction và đếm `index_lock_promotion_count`.

| Số dòng bị sửa (mỗi dòng 1 key lock) | Có escalate? |
|---|---|
| 4.000 | Không |
| 6.000 | Không |
| 6.200 | Không |
| 6.249 trở lên | **Có**: còn đúng một lock X mức OBJECT |
| 6.000 và 20.000 với hint `ROWLOCK` | Như không có hint: 6.000 không, 20.000 có |

Escalation thực tế xảy ra khi câu lệnh giữ khoảng **6.250 lock** (khoảng 6.235 key lock, cộng page lock và lock bảng), trùng mốc 5.000 + 1.250. Số đo này **khớp tài liệu**: engine chỉ kiểm tra khả năng escalate ở mỗi 1.250 lock mới, và escalate khi câu lệnh đã giữ ít nhất 5.000 lock trên một tham chiếu bảng ([Locking guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver16)). Lần kiểm ở mốc 5.000 lock chưa đủ (một phần lock là page và bảng), lần kế tiếp ở khoảng 6.250 thì đủ. Hai điều cần nhớ: "5.000" là ngưỡng tối thiểu chứ không phải điểm escalate chính xác, và **`ROWLOCK` không ngăn escalation**.

Hậu quả của escalation: blocking cục bộ thành blocking cả bảng.

```sql
ALTER TABLE Sales.Orders SET (LOCK_ESCALATION = TABLE);     -- mặc định
ALTER TABLE Sales.Orders SET (LOCK_ESCALATION = AUTO);      -- bảng partition: escalate theo partition
ALTER TABLE Sales.Orders SET (LOCK_ESCALATION = DISABLE);   -- chỉ khi hiểu rủi ro tốn bộ nhớ lock
```

Cách phòng tốt hơn cấu hình: **chia lô**. Xóa 5 triệu dòng thành nhiều lần `DELETE TOP (4000)`, mỗi lần một transaction ngắn, giữ dưới ngưỡng 5.000 với khoảng an toàn.

<span id="34-quan-sat-lock"></span>

### 3.4 Quan sát lock

```sql
SELECT tl.request_session_id AS Spid, tl.resource_type,
       CASE WHEN tl.resource_type = 'OBJECT'
            THEN OBJECT_NAME(tl.resource_associated_entity_id, tl.resource_database_id)
            ELSE (SELECT OBJECT_NAME(p.object_id) FROM sys.partitions p
                  WHERE p.hobt_id = tl.resource_associated_entity_id) END AS ObjectName,
       tl.request_mode, tl.request_status,
       wt.wait_duration_ms, wt.blocking_session_id
FROM sys.dm_tran_locks tl
LEFT JOIN sys.dm_os_waiting_tasks wt ON tl.lock_owner_address = wt.resource_address
WHERE tl.resource_type IN ('OBJECT', 'PAGE', 'KEY', 'RID')
ORDER BY tl.request_session_id;
```

<span id="4-isolation-level-bang-quyet-inh-quan-trong-nhat"></span>

## 4. Isolation level: bảng quyết định quan trọng nhất

<span id="41-ba-hien-tuong-can-ngan"></span>

### 4.1 Ba hiện tượng cần ngăn

| Hiện tượng | Nghĩa | Ví dụ hậu quả |
|---|---|---|
| **Dirty read** | Đọc dữ liệu chưa commit | Báo cáo tính cả transaction mà sau đó bị rollback |
| **Non-repeatable read** | Đọc cùng dòng hai lần, ra hai giá trị | Kiểm tra tồn kho, rồi trừ kho trên số đã đổi |
| **Phantom** | Đọc cùng điều kiện hai lần, số dòng khác | Tính tổng rồi kiểm tra lại, có dòng mới chen vào |

<span id="42-sau-muc-trong-sql-server"></span>

### 4.2 Sáu mức trong SQL Server

| Level | Dirty | Non-repeatable | Phantom | Người đọc chờ người ghi? | Cơ chế |
|---|---|---|---|---|---|
| READ UNCOMMITTED | Có | Có | Có | Không | Không xin S lock |
| **READ COMMITTED** (mặc định) | Không | Có | Có | **Có** | S lock, nhả ngay sau khi đọc xong dòng |
| **RCSI** (READ COMMITTED + `READ_COMMITTED_SNAPSHOT ON`) | Không | Có | Có | Không | Row version, ảnh chụp theo **câu lệnh** |
| REPEATABLE READ | Không | Không | Có | Có | Giữ S lock tới hết transaction |
| SNAPSHOT | Không | Không | Không | Không | Row version, ảnh chụp theo **transaction** |
| SERIALIZABLE | Không | Không | Không | Có, mạnh nhất | Key-range lock |

```sql
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;   -- mặc định
SET TRANSACTION ISOLATION LEVEL SNAPSHOT;         -- cần ALLOW_SNAPSHOT_ISOLATION ON

-- RCSI không phải lệnh SET: nó đổi hành vi của READ COMMITTED cho cả database
ALTER DATABASE SalesDB SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
```

**Dễ nhầm:** `WITH ROLLBACK IMMEDIATE` **hủy mọi transaction đang mở** trong database để lấy được quyền đổi cấu hình. Chỉ chạy trong cửa sổ bảo trì.

<span id="43-rcsi-thay-oi-cau-hinh-co-gia-tri-nhat"></span>
<span id="43-rcsi-oi-co-che-oc-va-kiem-tra-semantics"></span>

### 4.3 RCSI: đọc bản đã commit thay vì chờ lock

Với RCSI, một câu `SELECT` dưới READ COMMITTED đọc **bản đã commit gần nhất tại lúc câu lệnh bắt đầu**, lấy từ version store, thay vì xin S lock và chờ người ghi.

Lần một timeline. Dòng 42 có `Amount = 100`:

| Thời điểm | Session W (ghi) | Session R (đọc) dưới READ COMMITTED | Session R dưới RCSI |
|---|---|---|---|
| t1 | `BEGIN TRAN; UPDATE ... SET Amount = 120` (giữ X) | | |
| t2 | | `SELECT Amount` → **chờ** X của W | `SELECT Amount` → **100** ngay |
| t3 | `COMMIT` | nhận **120** | |
| t4 | | | `SELECT Amount` lần nữa → **120** |

Cái giá:

| Chi phí | Chi tiết |
|---|---|
| Version store | Mỗi lần sửa phải chép bản cũ: vào tempdb, hoặc vào PVS nếu database bật ADR |
| Tới 14 byte mỗi dòng | Thông tin version gắn vào cuối dòng khi dòng bị sửa ([nguồn](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver16)); có thể gây page split |
| Đổi ngữ nghĩa | Code từng dựa vào "đọc phải chờ người ghi" giờ đọc bản cũ |

**Dễ nhầm:**

- **RCSI chỉ đổi phần đọc.** Người ghi vẫn lấy U/X và vẫn chặn nhau. Deadlock giữa hai người ghi vẫn xảy ra.
- RCSI **không** sửa lost update ở mục 1: hai session vẫn đọc 10, vẫn ghi đè nhau.
- Tên isolation ở client vẫn là READ COMMITTED; nhìn code không biết đang chạy RCSI hay không. Kiểm tra `is_read_committed_snapshot_on` trong `sys.databases`.

<span id="44-snapshot-va-xung-ot-ghi"></span>

### 4.4 SNAPSHOT và xung đột ghi

```sql
ALTER DATABASE SalesDB SET ALLOW_SNAPSHOT_ISOLATION ON;

-- Session A
SET TRANSACTION ISOLATION LEVEL SNAPSHOT;
BEGIN TRAN;
    SELECT Balance FROM Finance.Accounts WHERE AccountID = 1;   -- ảnh chụp bắt đầu ở lần đọc dữ liệu ĐẦU TIÊN, không phải ở BEGIN TRAN
    -- Session B: UPDATE cùng dòng rồi COMMIT
    UPDATE Finance.Accounts SET Balance = Balance - 100 WHERE AccountID = 1;
    -- → Lỗi 3960: Snapshot isolation transaction aborted due to update conflict
COMMIT;
```

SNAPSHOT cho một góc nhìn nhất quán suốt transaction, và **tự phát hiện** khi bạn định ghi đè dòng đã bị người khác sửa sau ảnh chụp. Đổi lại, ứng dụng phải bắt lỗi 3960 và làm lại cả transaction.

<span id="45-nolock-vi-sao-ay-la-anti-pattern"></span>

### 4.5 `NOLOCK`: vì sao là anti-pattern

`WITH (NOLOCK)` tương đương READ UNCOMMITTED cho bảng đó. Nó không chỉ "đọc dữ liệu chưa commit":

| Rủi ro | Chi tiết |
|---|---|
| Dirty read | Đọc dữ liệu sau đó bị rollback |
| **Đọc trùng hoặc bỏ sót dòng** | Page split giữa lúc quét có thể làm một dòng xuất hiện hai lần hoặc biến mất |
| Lỗi 601 | "Could not continue scan with NOLOCK due to data movement": query hỏng giữa chừng |

Điểm thứ hai khiến `NOLOCK` không chấp nhận được cho số liệu dùng để ra quyết định: kết quả có thể **sai mà không phát hiện được**. Nếu người đọc bị chặn, cân nhắc RCSI, sửa index, hoặc rút ngắn transaction của người ghi.

<span id="5-blocking-chan-oan-va-xu-ly"></span>

## 5. Blocking: tìm root blocker rồi mới sửa

<span id="51-tim-chuoi-blocking"></span>

### 5.1 Tìm chuỗi blocking

```sql
-- Ai đang chặn ai
SELECT blocked.session_id AS BlockedSpid, blocked.blocking_session_id AS BlockerSpid,
       blocked.wait_type, blocked.wait_time / 1000.0 AS WaitSec, blocked.resource_description,
       SUBSTRING(bt.text, (blocked.statement_start_offset / 2) + 1, 300) AS BlockedSql,
       SUBSTRING(kt.text, 1, 300) AS BlockerLastSql,
       ks.status AS BlockerStatus, ks.open_transaction_count, ks.program_name
FROM sys.dm_exec_requests blocked
JOIN sys.dm_exec_sessions ks ON blocked.blocking_session_id = ks.session_id
CROSS APPLY sys.dm_exec_sql_text(blocked.sql_handle) bt
OUTER APPLY sys.dm_exec_sql_text(ks.most_recent_sql_handle) kt
WHERE blocked.blocking_session_id <> 0;
```

**Root blocker** là session ở đầu chuỗi, bản thân không chờ ai. Dấu hiệu hay gặp: `status = sleeping` mà `open_transaction_count > 0`. Ứng dụng đã mở transaction rồi đi làm việc khác, hoặc quên commit (thường do lỗi bị nuốt mà không rollback).

```sql
-- Transaction mở lâu, kèm lượng log đã dùng
SELECT s.session_id, s.login_name, s.program_name, s.status,
       DATEDIFF(SECOND, at.transaction_begin_time, SYSDATETIME()) AS OpenSec,
       dt.database_transaction_log_bytes_used / 1024 AS LogKB
FROM sys.dm_tran_active_transactions at
JOIN sys.dm_tran_session_transactions st ON at.transaction_id = st.transaction_id
JOIN sys.dm_exec_sessions s ON st.session_id = s.session_id
LEFT JOIN sys.dm_tran_database_transactions dt ON at.transaction_id = dt.transaction_id
WHERE DATEDIFF(SECOND, at.transaction_begin_time, SYSDATETIME()) > 30
ORDER BY OpenSec DESC;
```

<span id="52-lock-timeout-thay-vi-cho-vo-han"></span>

### 5.2 Lock timeout thay vì chờ vô hạn

```sql
SET LOCK_TIMEOUT 5000;   -- mili giây; mặc định -1 = chờ mãi
-- Hết hạn: lỗi 1222 "Lock request time out period exceeded"
```

**Dễ nhầm:** lỗi 1222 chỉ hủy **câu lệnh** đang chờ, không tự rollback transaction. Nếu không bật `XACT_ABORT` và không rollback, transaction vẫn mở và vẫn giữ lock cũ. Ở Java, `queryTimeout` của JDBC là một cơ chế khác (client hủy câu lệnh); xem [JDBC](../integration/jdbc_java.md).

<span id="53-hang-oi-trong-bang-readpast"></span>

### 5.3 Hàng đợi trong bảng: `READPAST`

```sql
-- Nhiều worker cùng lấy việc, mỗi việc chỉ một worker nhận
UPDATE TOP (10) q
SET Status = 'PROCESSING', ClaimedBy = @worker, ClaimedAt = SYSUTCDATETIME()
OUTPUT inserted.MessageID, inserted.Payload
FROM Queue.Messages q WITH (ROWLOCK, UPDLOCK, READPAST)
WHERE q.Status = 'READY';
```

`UPDLOCK` giữ quyền sửa, `ROWLOCK` xin lock theo dòng, `READPAST` **bỏ qua dòng đang bị worker khác lock** thay vì chờ. Cần index trên `Status` để không phải quét cả bảng.

<span id="6-lost-update-va-optimistic-concurrency"></span>

## 6. Lost update và cách bảo vệ bất biến

<span id="61-lost-update-xay-ra-the-nao"></span>

### 6.1 Ba cách chữa lost update

Ví dụ tồn kho ở mục 1 không được READ COMMITTED hay RCSI ngăn, vì hai câu đọc không giữ lock tới lúc ghi. Ba cách chữa khác nhau về bản chất:

```sql
-- (1) Ghi tương đối: để engine tính, kiểm tra điều kiện ngay trong câu ghi
UPDATE Catalog.Products SET Stock = Stock - @qty WHERE ProductID = @id AND Stock >= @qty;
IF @@ROWCOUNT = 0 THROW 50020, 'Insufficient stock', 1;

-- (2) Khóa trước (pessimistic): giữ quyền sửa ngay từ lúc đọc
BEGIN TRAN;
    SELECT Stock FROM Catalog.Products WITH (UPDLOCK, ROWLOCK) WHERE ProductID = @id;
    -- tính toán
    UPDATE Catalog.Products SET Stock = @newStock WHERE ProductID = @id;
COMMIT;

-- (3) Optimistic: phát hiện xung đột bằng version token (mục 6.2)
```

Cách (1) nên là mặc định: không giữ lock giữa hai bước, và điều kiện nghiệp vụ nằm ngay trong câu ghi.

<span id="62-rowversion-optimistic-concurrency-ung-cach"></span>

### 6.2 `ROWVERSION`: optimistic concurrency

```sql
CREATE TABLE Catalog.Products (
    ProductID INT PRIMARY KEY,
    Stock     INT NOT NULL,
    RowVer    ROWVERSION            -- 8 byte, engine tự tăng mỗi lần dòng bị sửa
);

-- Đọc: mang RowVer về ứng dụng
SELECT ProductID, Stock, RowVer FROM Catalog.Products WHERE ProductID = @id;

-- Ghi: chỉ thành công nếu chưa ai sửa từ lúc đọc
UPDATE Catalog.Products SET Stock = @newStock
WHERE ProductID = @id AND RowVer = @rowVerFromRead;
IF @@ROWCOUNT = 0 THROW 50021, 'Row was modified by another user', 1;
```

`ROWVERSION` là số nhị phân tăng dần trong phạm vi database, **không phải thời gian**. Trong JPA/Hibernate, map bằng `@Version` để provider tự sinh `UPDATE ... WHERE RowVer = ?` ([JDBC](../integration/jdbc_java.md)).

| | Ghi tương đối | Khóa trước (`UPDLOCK`) | Optimistic (`ROWVERSION`) |
|---|---|---|---|
| Giữ lock giữa đọc và ghi | Không | Có | Không |
| Ứng dụng phải làm lại khi xung đột | Không | Không | Có |
| Hợp với web stateless | Rất hợp | Kém | Rất hợp |
| Diễn đạt được logic phức tạp giữa đọc và ghi | Hạn chế | Có | Có |
| Rủi ro chính | Không diễn đạt được mọi logic | Blocking, deadlock | Xung đột nhiều thì làm lại nhiều |

**Dễ nhầm:** bất biến **nhiều dòng** (ví dụ "tổng số dư hai tài khoản không âm") không được bảo vệ chỉ bằng cách khóa từng dòng mình sửa. Hai transaction có thể sửa hai dòng khác nhau, mỗi bên kiểm tra trên ảnh chụp cũ, và cùng thành công (write skew). Cần khóa cả phạm vi liên quan, hoặc dùng SERIALIZABLE, hoặc gom bất biến vào một dòng.

<span id="7-deadlock"></span>

## 7. Deadlock

<span id="71-ban-chat-va-cach-engine-xu-ly"></span>

### 7.1 Bản chất và cách engine xử lý

```text
Session A: giữ X trên Orders(1)  → xin X trên Items(1)
Session B: giữ X trên Items(1)   → xin X trên Orders(1)
→ vòng chờ. Không ai tự thoát được.
```

Một thread nền (lock monitor) dò vòng chờ **mỗi 5 giây** theo mặc định. Lab L10: hai session cập nhật hai bảng theo thứ tự ngược nhau, mỗi session chờ 2 giây trước bước thứ hai; một session nhận lỗi 1205 và tổng thời gian là 6,7 giây, tức khoảng 4 giây chờ dò ra deadlock. Khi tìm thấy deadlock, chu kỳ dò rút xuống, có thể **còn 100 ms** nếu deadlock xảy ra dày. Nguồn: [Deadlocks guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-deadlocks-guide?view=sql-server-ver16).

Chọn nạn nhân (victim), theo thứ tự:

1. Session có `DEADLOCK_PRIORITY` thấp hơn (mặc định NORMAL = 0, dải -10 tới 10).
2. Cùng priority: transaction **rẻ nhất để rollback**.
3. Vẫn bằng nhau: chọn ngẫu nhiên.

Victim bị rollback và nhận lỗi **1205**. Hệ quả: một deadlock có thể làm hai session đứng tới khoảng 5 giây trước khi được gỡ.

<span id="72-oc-deadlock-graph"></span>

### 7.2 Đọc deadlock graph

```sql
-- Deadlock gần đây từ phiên Extended Events system_health (bật sẵn)
SELECT xed.value('@timestamp', 'datetime2') AS DeadlockTime,
       xed.query('.') AS DeadlockGraph
FROM (SELECT CAST(t.target_data AS XML) AS td
      FROM sys.dm_xe_session_targets t
      JOIN sys.dm_xe_sessions s ON s.address = t.event_session_address
      WHERE s.name = 'system_health' AND t.target_name = 'ring_buffer') d
CROSS APPLY d.td.nodes('//RingBufferTarget/event[@name="xml_deadlock_report"]') AS x(xed)
ORDER BY DeadlockTime DESC;
```

Ba thông tin quyết định trong graph:

1. `<resource-list>`: **bảng và index nào** bị tranh. Nếu là một index cụ thể, có thể chỉ cần sửa index.
2. `<inputbuf>` của từng process: câu lệnh thật.
3. Thứ tự lấy lock của hai bên: ngược nhau thì sửa thứ tự truy cập.

**Dễ nhầm:** ring buffer chỉ giữ dữ liệu gần đây và mất khi restart. Muốn điều tra deadlock thưa, đọc file `.xel` của `system_health` hoặc tạo phiên Extended Events riêng ghi ra file.

<span id="73-phong-ngua-theo-thu-tu-hieu-qua"></span>

### 7.3 Phòng ngừa, theo thứ tự hiệu quả

| Biện pháp | Vì sao hiệu quả |
|---|---|
| **Truy cập bảng theo cùng một thứ tự** ở mọi đường code | Phá điều kiện vòng chờ; đây là biện pháp gốc |
| **Transaction ngắn** | Ít cơ hội giao nhau |
| **Index phù hợp** | Lock ít dòng hơn; nhiều deadlock biến mất chỉ nhờ một index |
| **Ghi trong một câu lệnh** | Không có khoảng trống giữa đọc và ghi |
| **RCSI** | Bỏ được deadlock giữa người đọc và người ghi; không bỏ được deadlock giữa hai người ghi |
| `UPDLOCK` khi đọc-để-ghi | Tránh deadlock chuyển đổi S→X; vẫn deadlock nếu thứ tự truy cập ngược nhau |
| `DEADLOCK_PRIORITY` | Chỉ chọn **ai** bị hy sinh, không giảm số deadlock |

<span id="74-retry-la-bat-buoc-khong-phai-tuy-chon"></span>
<span id="74-retry-theo-trang-thai-va-kha-nang-lap-an-toan"></span>

### 7.4 Retry chỉ an toàn khi cả đơn vị công việc lặp lại được

| Lỗi | Transaction còn không? | Làm lại được không? |
|---|---|---|
| 1205 deadlock victim | Đã bị rollback | Có, làm lại **từ đầu cả transaction** |
| 3960 snapshot update conflict | Đã bị rollback | Có, đọc lại rồi làm lại |
| 1222 lock timeout | **Có thể vẫn mở** nếu không bật `XACT_ABORT` | Rollback trước, rồi mới làm lại |
| Mất kết nối khi đang commit | **Không biết** đã commit hay chưa | Đối soát trước (idempotency key, đọc lại trạng thái) |

```sql
DECLARE @attempt INT = 0, @maxAttempt INT = 3;
WHILE 1 = 1
BEGIN
    BEGIN TRY
        BEGIN TRAN;
            -- ... công việc, không có tác dụng phụ ra ngoài database ...
        COMMIT;
        BREAK;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        SET @attempt += 1;
        IF ERROR_NUMBER() NOT IN (1205, 1222, 3960) OR @attempt >= @maxAttempt THROW;
        WAITFOR DELAY '00:00:00.100';   -- ở ứng dụng nên tăng dần và thêm ngẫu nhiên (jitter)
    END CATCH
END
```

**Dễ nhầm:** nếu trong transaction có gửi email, gọi API hay ghi Kafka, làm lại cả transaction sẽ gửi lại lần nữa. Retry chỉ an toàn cho phần nằm trọn trong database. Ở Java/Spring, vòng retry phải nằm **ngoài** `@Transactional`, để mỗi lần thử là một transaction mới.

<span id="8-version-store-va-tempdb"></span>

## 8. Version store: chỗ ở, và khi nó đầy

Bản cũ của dòng (cho RCSI, SNAPSHOT, trigger, online index rebuild) nằm ở:

- **tempdb**, nếu database không bật ADR.
- **PVS trong chính database**, nếu database bật ADR.

Bản cũ chỉ được dọn khi không còn transaction nào có thể cần nó. Một báo cáo SNAPSHOT chạy 2 giờ giữ lại mọi bản cũ phát sinh trong 2 giờ đó.

```sql
SELECT SUM(version_store_reserved_page_count) * 8 / 1024 AS VersionStoreMB
FROM tempdb.sys.dm_db_file_space_usage;

SELECT TOP 10 s.session_id, s.login_name, s.program_name,
       snap.elapsed_time_seconds, snap.is_snapshot
FROM sys.dm_tran_active_snapshot_database_transactions snap
JOIN sys.dm_exec_sessions s ON snap.session_id = s.session_id
ORDER BY snap.elapsed_time_seconds DESC;
```

Khi hết chỗ, hành vi khác nhau theo nơi lưu. Nguồn: [Locking and row versioning guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver16).

| Nơi lưu | Khi đầy |
|---|---|
| tempdb | Engine ép thu nhỏ version store: các transaction chạy lâu nhất **chưa sinh version** bị đánh dấu là victim (lỗi 3967 trong error log). Victim mà cần đọc version sẽ nhận lỗi **3966** và bị rollback. |
| PVS (ADR) | Đọc vẫn thành công. **Ghi có sinh version** (`UPDATE`, `DELETE`) thất bại. `INSERT` vẫn thành công nếu database còn chỗ. |

**Dễ nhầm:** câu "tempdb đầy thì mọi lệnh ghi lỗi" không đúng. Người lãnh hậu quả trước là các **transaction đọc chạy lâu**.

<span id="9-optimized-locking-sql-server-2025"></span>

## 9. Optimized Locking (SQL Server 2025)

Mục này chỉ áp dụng cho **SQL Server 2025 (17.x)**. Trên 2025, tính năng mặc định **tắt** và chỉ bật được trên database đã bật ADR. Nguồn: [Optimized locking](https://learn.microsoft.com/en-us/sql/relational-databases/performance/optimized-locking?view=sql-server-ver17).

| Thành phần | Làm gì | Điều kiện |
|---|---|---|
| **TID locking** | Giữ lock trên **ID transaction** thay vì giữ X trên từng dòng tới hết transaction | ADR |
| **Lock after qualification (LAQ)** | Đánh giá điều kiện `WHERE` trên bản đã commit mới nhất **không lấy lock**, chỉ lock dòng thật sự khớp | ADR **và RCSI** |

```sql
ALTER DATABASE SalesDB SET ACCELERATED_DATABASE_RECOVERY = ON;
ALTER DATABASE SalesDB SET OPTIMIZED_LOCKING = ON;
SELECT DATABASEPROPERTYEX(DB_NAME(), 'IsOptimizedLockingOn') AS IsOptimizedLockingOn;
```

Hệ quả thực tế: `UPDATE ... WHERE <điều kiện quét nhiều dòng>` trước đây lock mọi dòng phải xét; với LAQ chỉ lock dòng khớp. Số lock giảm, escalation hiếm hơn.

**Dễ nhầm:** không bật RCSI thì chỉ có TID locking, không có LAQ. Code dựa vào hành vi lock cụ thể (ví dụ dùng `UPDLOCK` để tuần tự hóa) phải kiểm thử lại trước khi bật.

<span id="10-in-memory-oltp-concurrency-khong-co-lock"></span>

## 10. In-Memory OLTP: concurrency không có lock

Bảng memory-optimized dùng row version hoàn toàn, không có S/X lock. Xung đột được phát hiện lúc kiểm tra (validation) hoặc lúc ghi, và ứng dụng phải làm lại:

| Lỗi | Nghĩa |
|---|---|
| 41302 | Dòng đã bị transaction khác sửa sau khi transaction này bắt đầu |
| 41305 | Kiểm tra repeatable read thất bại |
| 41325 | Kiểm tra serializable thất bại |
| 41301 | Transaction mà mình phụ thuộc đã bị hủy |

Đổi blocking lấy nghĩa vụ retry. Hợp với point lookup tần suất rất cao (session, counter, cache); với query phức tạp nhiều join thì các giới hạn của tính năng thường lấn át lợi ích.

<span id="11-trade-offs"></span>

## 11. Trade-off

| Lựa chọn | Được | Mất | Khi nào |
|---|---|---|---|
| READ COMMITTED (mặc định) | Đơn giản, không tốn version store | Người đọc chờ người ghi | Ít tranh chấp đọc ghi |
| **RCSI** | Người đọc không chờ người ghi | Version store, 14 byte mỗi dòng, đổi ngữ nghĩa đọc | Ảnh chụp theo câu lệnh là đủ, đã thử bằng hai session |
| SNAPSHOT | Nhất quán suốt transaction, tự phát hiện ghi đè | Lỗi 3960 phải làm lại, giữ version lâu | Báo cáo hoặc tính toán dài cần một góc nhìn |
| SERIALIZABLE | Chặn cả phantom | Blocking và deadlock nhiều nhất | Bất biến chặt, ví dụ chống đặt trùng chỗ |
| `NOLOCK` | Không chờ | Đọc sai không phát hiện được | Gần như không bao giờ |
| Ghi tương đối | Không lock giữa bước, không retry | Không diễn đạt được mọi logic | Mặc định cho cộng trừ có điều kiện |
| `ROWVERSION` | Không giữ lock qua request | Phải làm lại khi xung đột | Ứng dụng web, xung đột thưa |
| `UPDLOCK` | Tuần tự hóa vùng nhỏ | Blocking, deadlock | Vùng tranh chấp nhỏ và ngắn |
| Optimized locking (2025) | Ít lock, ít escalation | Cần ADR (và RCSI cho LAQ), phải thử lại | `UPDATE` quét rộng trên bảng lớn |

<span id="12-real-world-runbook-su-co-blocking"></span>

## 12. Runbook khi có blocking

```text
Phút 0–2: Xác định phạm vi
□ Bao nhiêu session bị chặn? Root blocker là ai, đang ở trạng thái nào?
   - sleeping + open_transaction_count > 0 → ứng dụng quên commit hoặc đang chờ bên ngoài
   - running + query nặng                   → vấn đề hiệu năng query
   - suspended chờ IO                       → nghẽn đĩa, xem Architecture §14

Phút 2–5: Giảm thiệt hại
□ Ghi lại bằng chứng TRƯỚC: câu lệnh, session, wait, thời điểm
□ Root blocker là job hoặc ad-hoc không quan trọng → KILL <spid>
□ Là ứng dụng quan trọng → cân nhắc: KILL sẽ rollback, có thể rất lâu

Phút 5–30: Tìm nguyên nhân
□ Câu lệnh của root blocker chậm vì thiếu index?
□ Transaction có bao trọn một lời gọi bên ngoài?
□ Có lock escalation (lock mức OBJECT)?
□ Lô quá lớn? → chia lô dưới 5.000 lock

Sau sự cố
□ Cảnh báo: session bị chặn > 30 giây, transaction mở > 5 phút
□ Bật blocked process report ghi ra file
```

```sql
EXEC sp_configure 'show advanced options', 1; RECONFIGURE;
EXEC sp_configure 'blocked process threshold (s)', 20; RECONFIGURE;

CREATE EVENT SESSION [BlockedProcess] ON SERVER
ADD EVENT sqlserver.blocked_process_report
ADD TARGET package0.event_file (SET filename = N'blocked_process.xel', max_file_size = 64)
WITH (STARTUP_STATE = ON);
ALTER EVENT SESSION [BlockedProcess] ON SERVER STATE = START;
```

Một công cụ ít dùng nhưng hữu ích khi cần "chỉ một instance của job được chạy":

```sql
BEGIN TRAN;
    DECLARE @rc INT;
    EXEC @rc = sp_getapplock @Resource = 'nightly-settlement', @LockMode = 'Exclusive',
                             @LockOwner = 'Transaction', @LockTimeout = 0;
    IF @rc < 0 BEGIN ROLLBACK; THROW 50030, 'Another instance is running', 1; END
    -- ... công việc ...
COMMIT;   -- lock tự nhả khi transaction kết thúc
```

<span id="14-feynman-hai-session-va-mot-invariant"></span>

## 13. Tự giải thích theo Feynman

1. Tồn kho 10. A đọc 10, B đọc 10, A ghi 7 và commit, B ghi 5 và commit. Bật RCSI có sửa được không? Viết lại câu ghi để không mất thay đổi.
2. Session đọc dưới READ COMMITTED (không RCSI) bị chặn bởi một `UPDATE` chưa commit. Bật RCSI thì session đọc thấy giá trị nào, và khi nào thấy giá trị mới?
3. Một job xóa 2 triệu dòng cũ trong một câu `DELETE`. Cả bảng bị khóa 3 phút. Giải thích bằng cơ chế, và sửa thế nào?
4. Ứng dụng nhận lỗi 1222, ghi log rồi chạy tiếp câu lệnh kế. Vài phút sau một loạt session khác bị chặn. Vì sao?
5. Hai tài khoản phải luôn có tổng số dư không âm. Mỗi transaction đọc cả hai dưới SNAPSHOT, rồi trừ tiền **một** tài khoản khác nhau. Cả hai cùng commit thành công và tổng âm. Vì sao SNAPSHOT không chặn được?

**Sai câu nào thì đọc lại:** câu 1 → §6.1 · câu 2 → §4.3 · câu 3 → §3.3 · câu 4 → §5.2, §7.4 · câu 5 → §6.2.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: làm lại câu 2 với isolation SNAPSHOT thay vì RCSI: lần đọc thứ hai trong cùng transaction thấy giá trị nào?

??? note "Đáp án 1"

    **Không.** RCSI chỉ đổi cách đọc; hai câu đọc vẫn thấy 10 và hai câu ghi vẫn ghi đè nhau. Sửa bằng ghi tương đối có điều kiện:

    ```sql
    UPDATE Catalog.Products SET Stock = Stock - 3 WHERE ProductID = 1 AND Stock >= 3;
    ```

    Câu này đọc và ghi trong cùng một thao tác giữ X lock, nên hai session lần lượt trừ 3 và 5, kết quả 2. Hoặc dùng `ROWVERSION`: câu ghi của B không khớp version cũ, nhận 0 dòng và phải đọc lại.

??? note "Đáp án 2"

    Dưới RCSI, câu `SELECT` thấy **bản đã commit gần nhất tại lúc câu lệnh bắt đầu**, tức giá trị cũ, và **không chờ**. Nó thấy giá trị mới ở **câu lệnh kế tiếp** bắt đầu sau khi người ghi commit. Ảnh chụp tính theo câu lệnh, không theo transaction; muốn ảnh chụp theo transaction thì dùng SNAPSHOT.

??? note "Đáp án 3"

    Một câu lệnh giữ vài nghìn lock trên một bảng nên engine **escalate** thành lock cả bảng (lab đo được điểm escalate khoảng 6.250 lock; tài liệu nêu ngưỡng tối thiểu 5.000). Từ đó mọi người khác phải chờ hết 3 phút. Sửa: xóa theo lô nhỏ, mỗi lô một transaction ngắn, giữ dưới ngưỡng:

    ```sql
    WHILE 1 = 1
    BEGIN
        DELETE TOP (4000) FROM dbo.Events WHERE CreatedAt < @cutoff;
        IF @@ROWCOUNT = 0 BREAK;
    END
    ```

    Cần index trên `CreatedAt` để mỗi lô không phải quét cả bảng. Về lâu dài, partition theo thời gian và bỏ cả partition.

??? note "Đáp án 4"

    Lỗi 1222 chỉ hủy **câu lệnh** đang chờ lock, **không** rollback transaction (khi `XACT_ABORT` tắt). Transaction vẫn mở và vẫn giữ các lock đã lấy trước đó. Ứng dụng chạy tiếp và giữ lock ngày càng lâu, nên các session khác bị chặn. Sửa: bật `SET XACT_ABORT ON`, hoặc luôn rollback khi bắt được lỗi, rồi mới quyết định làm lại.

??? note "Đáp án 5"

    Đây là **write skew**. SNAPSHOT chỉ báo xung đột (3960) khi hai transaction **ghi cùng một dòng**. Ở đây mỗi bên ghi một dòng khác nhau, nên không có xung đột nào để phát hiện; mỗi bên kiểm tra bất biến trên ảnh chụp cũ và thấy hợp lệ. Cách chữa: khóa cả hai dòng trước khi kiểm tra (`UPDLOCK` trên cả hai, theo cùng thứ tự), dùng SERIALIZABLE, hoặc đổi thiết kế để bất biến nằm trên một dòng (một dòng tổng được cập nhật cùng lúc).

## 14. Thử trên máy của bạn (tùy chọn)

Các thí nghiệm hai session đã chạy trong `docs/sqlserver/labs/run_lab.py` trên SQL Server 2022 CU28:

| Thí nghiệm | Kết quả đo |
|---|---|
| L5: người ghi giữ X 6 giây; người đọc đặt `LOCK_TIMEOUT 2000` | READ COMMITTED: người đọc chờ **2,26 giây** rồi nhận lỗi **1222**. RCSI: người đọc trả **100** sau **0,19 giây**; đọc lại sau khi commit thấy 120 |
| L4b: lock escalation | Bảng ở mục 3.3 |
| L10: deadlock hai bảng | Victim nhận lỗi 1205, tổng 6,7 giây |

Muốn tự làm bằng tay, mở **hai cửa sổ** `sqlcmd` trên container ở [Tổng quan §12](../sqlserver_knowledge.md#12-thu-tren-may-cua-ban-tuy-chon):

```sql
-- Cửa sổ 1
USE Lab;
BEGIN TRAN;
UPDATE dbo.Orders SET Amount = 120 WHERE OrderID = 42;
-- chưa commit

-- Cửa sổ 2
USE Lab;
SELECT Amount FROM dbo.Orders WHERE OrderID = 42;
-- treo, vì RCSI đang tắt (lab L5)

-- Cửa sổ 1: ROLLBACK. Bật RCSI (không còn transaction mở), rồi lặp lại hai bước trên.
-- Thoát cửa sổ 2 trước: đổi RCSI cần không còn kết nối nào khác vào database (hoặc dùng WITH ROLLBACK IMMEDIATE)
ALTER DATABASE Lab SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
-- cửa sổ 2 trả 100 ngay; sau khi cửa sổ 1 COMMIT, chạy lại thì trả 120 (lab L5)
```

## 15. Học tiếp

<span id="13-ghi-chu-chu-e-tiep-theo"></span>

- [Indexing](indexing.md): index phù hợp làm giảm số dòng bị lock.
- [Query optimization](../performance/query_optimization.md): plan, parameter sniffing, Query Store.
- [Monitoring](../performance/monitoring_troubleshooting.md): Extended Events, baseline.
- [JDBC](../integration/jdbc_java.md): isolation, retry, `@Version`, timeout từ phía Java.
