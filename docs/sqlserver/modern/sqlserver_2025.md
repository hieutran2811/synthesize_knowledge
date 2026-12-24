---
title: "SQL Server 2025: JSON gốc, Regex, Vector/AI & Optimized Locking"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2025 (17.x), compat 170, so với 2022 (16.x, compat 160); lab L16 trên image 2025-CU11-ubuntu-22.04 (17.0.5065.9, Enterprise Developer); tính năng preview ghi rõ"
source_count: 2
---

# SQL Server 2025: JSON gốc, Regex, Vector/AI & Optimized Locking

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Transactions](../fundamentals/transactions.md), [T-SQL](../fundamentals/tsql_advanced.md), [Query optimization](../performance/query_optimization.md).

**Bài này dành cho ai:** người đang chạy SQL Server 2022 và cân nhắc nâng lên 2025, hoặc bắt đầu dự án mới trên 2025.

**Học xong bạn làm được:**

1. Chia các tính năng 2025 thành "đáng dùng ngay", "dùng khi có nhu cầu" và "còn preview".
2. Bật Optimized Locking đúng điều kiện, và biết khi nào nó giúp.
3. Lập kế hoạch nâng cấp tách hai bước: nâng binary, rồi nâng compat level.

Bài chịu trách nhiệm một phần I01 và I14 trong [ma trận roadmap](../roadmap.md). Các câu lệnh trong bài **đã chạy** bằng thí nghiệm L16 của `docs/sqlserver/labs/run_lab.py` trên **SQL Server 2025 CU11 (17.0.5065.9)**; kết quả ở `artifacts/runs/t02-lab-2026-12-24-r6-2025` và `-r8-2025`. Tính năng còn thay đổi giữa các CU; đối chiếu tài liệu của bản đang dùng. Nguồn tổng quan: [What's new in SQL Server 2025](https://learn.microsoft.com/en-us/sql/sql-server/what-s-new-in-sql-server-2025?view=sql-server-ver17).

<span id="sql-server-2025-json-goc-regex-vectorai-optimized-locking"></span>

## 1. SQL Server 2025 thay đổi những gì

| Hướng | Tính năng | Trạng thái trên CU11 (lab L16) | Đáng dùng ngay? |
|---|---|---|---|
| Concurrency | Optimized Locking (TID locking + LAQ) | GA, **mặc định tắt**, cần ADR | Có, nếu blocking do `UPDATE` rộng |
| T-SQL | `REGEXP_*`, toán tử `\|\|` | Chạy được ở compat 170 | Có |
| Kiểu dữ liệu | `json` gốc, `CREATE JSON INDEX` | Chạy được | Có, cho cột JSON đang bị truy vấn nhiều |
| AI | Kiểu `vector`, `VECTOR_DISTANCE` | Chạy được | Khi có nhu cầu tìm kiếm ngữ nghĩa |
| AI | Vector index (DiskANN) | **Preview**: lỗi 343 nếu chưa bật `PREVIEW_FEATURES` | Chỉ để thử nghiệm |
| Tích hợp | Change Event Streaming | **Preview**, đích Azure Event Hubs / Fabric | Thử nghiệm ([Data movement §6](../integration/data_movement.md#6-change-event-streaming-sql-server-2025)) |
| IQP | Optional parameter plan optimization | Compat 170 | Có, như lưới an toàn |

**Default của database mới trên 2025 CU11 (lab L16):** compat **170**, RCSI **tắt**, ADR **tắt**, Query Store **bật**, Optimized Locking **tắt**. Tức là phần lớn tính năng concurrency mới phải tự bật.

## 2. Optimized Locking

### 2.1 Vấn đề nó giải quyết

```sql
UPDATE Sales.Orders SET Status = 'ARCHIVED' WHERE OrderDate < '2025-01-01' AND Status = 'CLOSED';
```

Trước 2025, câu này lấy lock trên các dòng phải xét để đánh giá điều kiện và giữ lock X trên mọi dòng đã sửa tới hết transaction. Nhiều lock tốn bộ nhớ, dễ escalate lên cả bảng ([Transactions §3.3](../fundamentals/transactions.md#33-lock-escalation)), và chặn cả những dòng câu lệnh không sửa.

### 2.2 Hai cơ chế

| Cơ chế | Làm gì | Điều kiện |
|---|---|---|
| **TID locking** | Giữ lock trên **ID transaction** thay vì X trên từng dòng tới hết transaction | ADR |
| **Lock after qualification (LAQ)** | Đánh giá `WHERE` trên bản đã commit mới nhất, không lấy lock; chỉ lock dòng khớp | ADR **và RCSI** |

### 2.3 Bật

**Số đo (lab L16):**

```sql
ALTER DATABASE Lab25 SET OPTIMIZED_LOCKING = ON;
-- Msg 12133: Optimized Locking cannot be enabled for this database because
--            Accelerated Database Recovery is not enabled.

ALTER DATABASE Lab25 SET ACCELERATED_DATABASE_RECOVERY = ON;
ALTER DATABASE Lab25 SET OPTIMIZED_LOCKING = ON;
SELECT DATABASEPROPERTYEX('Lab25', 'IsOptimizedLockingOn');   -- 1
ALTER DATABASE Lab25 SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;   -- để có LAQ
```

Nguồn: [Optimized locking](https://learn.microsoft.com/en-us/sql/relational-databases/performance/optimized-locking?view=sql-server-ver17).

<span id="24-can-can-nhac-gi-truoc-khi-bat-production"></span>

### 2.4 Cân nhắc trước khi bật trên production

| Điểm | Chi tiết |
|---|---|
| Cần ADR | PVS nằm trong database; log nhiều hơn với tải ghi nặng ([Architecture §7.4](../fundamentals/architecture.md#74-accelerated-database-recovery-adr)) |
| LAQ cần RCSI | Không bật RCSI thì chỉ có TID locking |
| Ngữ nghĩa lock đổi | Code dựa vào `UPDLOCK` để tuần tự hóa, hoặc dựa vào blocking như hàng đợi ngầm, phải thử lại bằng hai session |
| Không thay index | `UPDATE` quét cả bảng vì thiếu index thì sửa index trước |

Thứ tự hợp lý: sửa index và chia lô, bật RCSI (đã thử ngữ nghĩa), rồi mới Optimized Locking.

<span id="31-truoc-va-sau"></span>

<span id="32-json-index"></span>

<span id="33-nguyen-tac-thiet-ke-khong-oi"></span>

<span id="34-tu-java"></span>

## 3. Kiểu `json` gốc và JSON index

```sql
CREATE TABLE dbo.E (Id INT IDENTITY PRIMARY KEY, Payload JSON NOT NULL);
INSERT dbo.E (Payload) VALUES (N'{"tenantId":42,"amount":250}');
INSERT dbo.E (Payload) VALUES (N'not json');
-- lab L16: Msg 13609 "JSON text is not properly formatted" – kiểu json tự kiểm tra hợp lệ

CREATE JSON INDEX IX_E_Payload ON dbo.E (Payload) FOR ('$.tenantId');
-- lab L16: tạo thành công, sys.indexes báo type_desc = JSON
```

| Trên 2022 (`nvarchar(max)`) | Trên 2025 (kiểu `json`) |
|---|---|
| `CHECK (ISJSON(col) = 1)` để kiểm hợp lệ | Kiểu dữ liệu tự từ chối JSON sai |
| Mỗi thuộc tính cần lọc: một computed column + một index | Một JSON index cho các đường dẫn cần lọc |
| Đọc thuộc tính phải phân tích lại chuỗi | Lưu dạng nhị phân đã phân tích |

**Dễ nhầm:** JSON gốc không thay đổi nguyên tắc thiết kế: thuộc tính là trục truy vấn chính, có ràng buộc, tham gia JOIN (khóa, trạng thái, số tiền, thời gian) vẫn nên là **cột thật** ([T-SQL §10.2](../fundamentals/tsql_advanced.md#102-luu-json-trong-cot-nvarcharmax-hay-kieu-json)). Từ Java, cột `json` đọc ghi như `String`.

<span id="4-regular-expression-trong-t-sql"></span>

## 4. Regex trong T-SQL

```sql
SELECT CASE WHEN REGEXP_LIKE('ab12', '^[a-z]+[0-9]+$') THEN 1 ELSE 0 END;   -- lab L16: 1
SELECT REGEXP_REPLACE('09-12 34', '[^0-9]', '');                             -- lab L16: 091234
SELECT 'a' || 'b';                                                           -- lab L16: ab (trên 2022: lỗi cú pháp)

ALTER TABLE Sales.Customers ADD CONSTRAINT CK_Email
    CHECK (Email IS NULL OR REGEXP_LIKE(Email, '^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$'));
```

**Dễ nhầm:** regex trong `WHERE` **không seek được**, giống mọi hàm bọc cột. `WHERE REGEXP_LIKE(Code, '^ABC')` quét; lọc theo tiền tố thì dùng `LIKE 'ABC%'` để giữ seek. Regex dành cho kiểm tra hợp lệ, trích xuất và làm sạch dữ liệu.

<span id="5-vector-embedding-va-ai"></span>

<span id="55-khi-nao-dung-sql-server-lam-vector-store-va-khi-nao-khong"></span>

## 5. Vector và AI

<span id="51-kieu-vector"></span>

### 5.1 Kiểu `vector` và `VECTOR_DISTANCE`

```sql
CREATE TABLE dbo.V (Id INT PRIMARY KEY, Emb VECTOR(3) NOT NULL);
INSERT dbo.V VALUES (1, '[1,0,0]'), (2, '[0,1,0]'), (3, '[0.9,0.1,0]');
DECLARE @q VECTOR(3) = '[1,0,0]';
SELECT Id, VECTOR_DISTANCE('cosine', Emb, @q) AS d FROM dbo.V ORDER BY d;
-- lab L16: Id 1 → 0,0000; Id 3 → 0,0061; Id 2 → 1,0000
```

Chọn metric (`cosine`, `euclidean`, `dot`) **khớp với model sinh embedding**; sai metric cho thứ hạng vô nghĩa.

<span id="52-similarity-search"></span>

### 5.2 Vector index (DiskANN): đang preview

```sql
CREATE VECTOR INDEX VIX_V ON dbo.V (Emb) WITH (METRIC = 'cosine', TYPE = 'diskann');
-- lab L16, CU11 mặc định: Msg 343 "Unknown object type 'VECTOR' used in a CREATE, DROP, or ALTER statement"

ALTER DATABASE SCOPED CONFIGURATION SET PREVIEW_FEATURES = ON;   -- chạy ở batch riêng
-- rồi CREATE VECTOR INDEX ở batch sau: tạo thành công, type_desc = VECTOR
```

**Dễ nhầm:** lỗi 343 là lỗi **biên dịch**, nên đặt `PREVIEW_FEATURES = ON` chung batch với `CREATE VECTOR INDEX` vẫn lỗi (lab L16, lần chạy r13): cả batch bị từ chối trước khi chạy, và sau đó `PREVIEW_FEATURES` vẫn là `0`, chứng tỏ lệnh `ALTER` đứng đầu batch không hề chạy. Tính năng preview không nên dùng cho production.

Không có index, mỗi truy vấn so với **mọi** vector: được với vài chục nghìn dòng, không được với hàng triệu. Index ANN đổi độ chính xác lấy tốc độ: kết quả "gần đúng", không bảo đảm đúng top-K.

<span id="53-vector-index-diskann"></span>

### 5.3 Gọi mô hình và REST từ T-SQL

`CREATE EXTERNAL MODEL`, `AI_GENERATE_EMBEDDINGS` và `sp_invoke_external_rest_endpoint` cho phép sinh embedding và gọi HTTP từ trong database. Các câu lệnh này **chưa chạy** trong lab (cần endpoint mô hình thật).

**Dễ nhầm:** gọi HTTP bên trong transaction là mẫu rủi ro: endpoint chậm giữ transaction mở, giữ lock, giữ log ([Transactions §2.2](../fundamentals/transactions.md#22-transaction-ngan-va-vi-sao)). Sinh embedding theo lô nhỏ, ngoài transaction nghiệp vụ, có timeout.

<span id="54-sinh-embedding-ben-trong-database"></span>

### 5.4 Khi nào dùng SQL Server làm vector store

| Nên | Không nên |
|---|---|
| Embedding gắn chặt với dữ liệu quan hệ đã ở SQL Server | Hàng trăm triệu vector |
| Cần **hybrid**: lọc quyền, tenant, thời gian + xếp theo độ tương đồng trong một truy vấn | Cần index và quantization chuyên biệt của vector DB |
| Muốn ít hệ thống phải vận hành | Workload vector tách biệt hoàn toàn |

<span id="61-change-event-streaming-ces"></span>

<span id="62-fabric-mirroring"></span>

## 6. Change Event Streaming và Fabric mirroring

**Change Event Streaming** gửi sự kiện thay đổi thẳng tới **Azure Event Hubs hoặc Fabric Eventstream**, đang **preview** ([Data movement §6](../integration/data_movement.md#6-change-event-streaming-sql-server-2025)). **Fabric mirroring** sao dữ liệu sang OneLake cho phân tích, gắn với hệ sinh thái Fabric. Với pipeline CDC → Debezium → Kafka đang chạy tốt, chưa có lý do chuyển.

## 7. Các bổ sung khác

### 7.1 Optional parameter plan optimization (OPPO)

Xử lý mẫu "tham số tùy chọn" `WHERE (@p IS NULL OR col = @p) AND ...` ở compat 170: engine có thể chọn plan theo tập tham số thật sự được truyền, thay vì một plan cho mọi tổ hợp ([T-SQL §8.1](../fundamentals/tsql_advanced.md#81-mau-tham-so-tuy-chon-noi-dynamic-sql-thang-ro)). Lab chưa đo tính năng này. Nó là lưới an toàn cho SQL có sẵn (đặc biệt do ORM sinh), không phải lý do để viết catch-all.

<span id="72-tempdb-space-resource-governance"></span>

### 7.2 Giới hạn tempdb theo workload

Resource Governor trên 2025 giới hạn được dung lượng tempdb mỗi workload group dùng, chặn một báo cáo tồi làm đầy tempdb của cả instance. Chưa chạy trong lab.

<span id="73-bang-tong-hop-so-sanh-version"></span>

### 7.3 So sánh nhanh

| Nhu cầu | 2022 (compat 160) | 2025 (compat 170) |
|---|---|---|
| Giảm blocking do `UPDATE` rộng | RCSI + index + chia lô | + Optimized Locking (cần ADR) |
| JSON có index | `nvarchar(max)` + computed column | Kiểu `json` + JSON index |
| Regex | Không (CLR hoặc ứng dụng) | `REGEXP_*` |
| Nối chuỗi `\|\|` | Lỗi cú pháp | Có |
| Tìm kiếm ngữ nghĩa | Vector store riêng | `vector` (+ DiskANN, preview) |
| Đưa thay đổi ra luồng sự kiện | CDC + Debezium | + CES (preview) |

## 8. Quy trình nâng cấp lên 2025

Nâng **binary** và nâng **compat level** là hai việc riêng, nên làm riêng.

```text
Giai đoạn 1: nâng binary, GIỮ compat 160
□ Kiểm tính năng deprecated/removed đang dùng
□ Query Store thu baseline ít nhất một chu kỳ nghiệp vụ
□ Nâng instance, giữ compat 160; so Query Store với baseline

Giai đoạn 2: nâng compat lên 170
□ Thử trên môi trường dữ liệu và tải giống production
□ Theo dõi "Regressed Queries"; query chậm đi → force plan tạm hoặc tắt riêng một tính năng IQP
□ KHÔNG lùi cả compat level (mất mọi cải tiến khác)

Giai đoạn 3: bật tính năng mới từng cái một
□ RCSI (đã thử ngữ nghĩa) → ADR → Optimized Locking
□ Kiểu json: chỉ cột thật sự hưởng lợi
□ Không bật tính năng preview trên production
```

Nguyên tắc: **mỗi tính năng mới là một thay đổi riêng, lùi được riêng**.

<span id="9-trade-offs"></span>

## 9. Trade-off

| Tính năng | Được | Mất / rủi ro | Khi nào |
|---|---|---|---|
| Optimized Locking | Ít lock, ít escalation | Cần ADR (PVS, log nhiều hơn); ngữ nghĩa lock đổi | Sau RCSI và index hợp lý mà vẫn blocking |
| Kiểu `json` + JSON index | Kiểm hợp lệ, index thuộc tính | Phải chuyển cột | Cột JSON bị truy vấn nhiều |
| `REGEXP_*` | Kiểm hợp lệ, trích xuất trong SQL | Không seek được | Làm sạch, kiểm tra dữ liệu |
| `vector` + DiskANN | Hybrid search một hệ thống | Index còn preview; ANN là xấp xỉ | Thử nghiệm, embedding gắn dữ liệu quan hệ |
| Gọi mô hình/REST từ T-SQL | Không cần pipeline riêng | Gọi HTTP trong transaction | Lô nhỏ, ngoài transaction, có timeout |
| Compat 170 | Có IQP mới | Một số query có thể chậm đi | Có Query Store baseline và đường lui |

## 10. Tự giải thích theo Feynman

1. Bạn nâng lên 2025 và chạy `SET OPTIMIZED_LOCKING = ON` thì lỗi. Vì sao, và thứ tự bật đúng là gì?
2. Đã bật Optimized Locking nhưng `UPDATE ... WHERE` vẫn lock nhiều dòng không khớp. Thiếu điều kiện nào?
3. Script triển khai chứa `ALTER DATABASE SCOPED CONFIGURATION SET PREVIEW_FEATURES = ON;` rồi ngay sau là `CREATE VECTOR INDEX`, cùng một batch, và lỗi 343. Vì sao?
4. Đội muốn chuyển mọi cột `nvarchar(max)` chứa JSON sang kiểu `json` "cho hiện đại". Phản biện.
5. Vì sao nâng binary và nâng compat level nên là hai đợt riêng?

**Sai câu nào thì đọc lại:** câu 1 → §2.3 · câu 2 → §2.2 · câu 3 → §5.2 · câu 4 → §3 · câu 5 → §8.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: nếu một job cũ dùng `UPDLOCK` để chỉ một worker xử lý một dòng tại một thời điểm, bật Optimized Locking có thể đổi hành vi đó không, và bạn kiểm bằng cách nào?

??? note "Đáp án 1"

    Optimized Locking yêu cầu **ADR**, mà ADR mặc định tắt (lab L16: lỗi 12133 "Accelerated Database Recovery is not enabled"). Thứ tự: bật ADR, rồi `OPTIMIZED_LOCKING = ON`, kiểm bằng `DATABASEPROPERTYEX(..., 'IsOptimizedLockingOn')`. Muốn có LAQ thì bật thêm RCSI (sau khi đã thử ngữ nghĩa đọc bằng hai session).

??? note "Đáp án 2"

    Thiếu **RCSI**. Optimized Locking gồm TID locking (chỉ cần ADR) và LAQ (cần thêm RCSI). Không có RCSI thì không có LAQ, nên engine vẫn lock theo cách cũ khi đánh giá điều kiện.

??? note "Đáp án 3"

    Lỗi 343 là lỗi **biên dịch**: khi biên dịch batch, `CREATE VECTOR INDEX` chưa được nhận diện vì preview features chưa bật, nên cả batch bị từ chối và lệnh `PREVIEW_FEATURES = ON` chưa từng chạy (lab L16, r13: giá trị vẫn là `0` sau batch lỗi). Đặt `PREVIEW_FEATURES = ON` ở một batch riêng trước (ví dụ ngăn bằng `GO`). Và đây là tính năng preview, không nên nằm trong script production.

??? note "Đáp án 4"

    Kiểu `json` có lợi khi cột JSON **bị truy vấn** theo thuộc tính (index được, kiểm hợp lệ, không phân tích lại chuỗi). Cột chỉ lưu rồi trả nguyên khối thì lợi ích nhỏ, mà chuyển kiểu là thay đổi schema trên bảng lớn, kèm rủi ro dữ liệu cũ không hợp lệ bị từ chối (lab L16: lỗi 13609 với chuỗi sai). Chỉ chuyển các cột thật sự hưởng lợi, sau khi đã kiểm dữ liệu cũ bằng `ISJSON`.

??? note "Đáp án 5"

    Mỗi bước có nguồn rủi ro riêng. Nâng binary đổi engine; nâng compat level đổi cardinality estimator và bật các tính năng IQP, nên plan có thể đổi. Làm riêng thì khi có query chậm đi, biết nguyên nhân thuộc bước nào và lùi đúng bước đó. Với Query Store, so được trước và sau từng bước.

## 11. Thử trên máy của bạn

```bash
python docs/sqlserver/labs/run_lab.py --run --image mcr.microsoft.com/mssql/server:2025-CU11-ubuntu-22.04 \
  --output artifacts/runs/<thư-mục-mới> --only L16
```

<span id="10-ghi-chu-chu-e-tiep-theo"></span>

## 12. Học tiếp

- [Transactions](../fundamentals/transactions.md): nền của Optimized Locking.
- [Query optimization](../performance/query_optimization.md): IQP, Query Store, nâng compat level.
- [Data movement](../integration/data_movement.md): Change Event Streaming so với CDC + Debezium.
- [T-SQL](../fundamentals/tsql_advanced.md): JSON và hàm trên 2022.
