---
title: "ClickHouse Fundamentals — mô hình dễ hiểu trước internals"
topic: clickhouse
level: beginner
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Nền tảng MergeTree self-managed; không suy diễn default hoặc SharedMergeTree từ mô hình này"
source_count: 6
---

# ClickHouse Fundamentals

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Học tiếp: [Storage internals](clickhouse_storage_internals.md).

Bạn chỉ cần biết bảng, cột, `SELECT`, `WHERE`, `GROUP BY`. Bài này giải thích mô hình (I01–I03), không đòi biết trước part, granule hoặc vectorized execution. Sau bài, bạn cần tự giải thích vì sao một lựa chọn giúp phân tích nhanh hơn nhưng lại có chi phí ở đường ghi hoặc cập nhật.

## 1. What – ClickHouse là gì?

ClickHouse là hệ quản trị dữ liệu hướng cột, thường dùng để phân tích nhiều sự kiện: lượt truy cập, giao dịch đã hoàn tất, log hoặc số đo. “Hướng cột” nghĩa là các giá trị cùng cột được tổ chức để có thể đọc và xử lý theo nhóm. Nền tảng về biểu diễn và xử lý cột nằm trong [architecture overview](https://clickhouse.com/docs/resources/develop-contribute/introduction/architecture).

Ví dụ bảng có `tenant_id`, `event_time`, `event_type`, `amount`, `payload`. Tenant ở đây là một khách hàng/tổ chức dùng hệ thống; `payload` là nội dung bổ sung có thể lớn. Câu hỏi “mỗi tenant có bao nhiêu sự kiện hôm nay?” cần tổng hợp nhiều dòng nhưng chỉ cần vài cột.

Không có một con số rows/giây hoặc latency áp dụng cho mọi bảng. Kết quả phụ thuộc số cột, codec, phân bố dữ liệu, khả năng bỏ qua vùng không cần đọc, phần cứng, cache và số query đồng thời. Ví dụ trong bài là mô hình giải thích, không phải benchmark.

## 2. Why – Tại sao cần ClickHouse?

Nếu có một sổ gồm hàng triệu phiếu và muốn cộng riêng số tiền, đọc cả ghi chú dài của mọi phiếu là công việc thừa. Lưu và xử lý theo cột tạo cơ hội chỉ lấy dữ liệu cần cho phép cộng.

Chuỗi nguyên nhân nên nhớ:

```text
Chọn ít cột → giảm dữ liệu cần đọc
Sắp xếp phù hợp → có thể bỏ nhiều vùng trước khi đọc
Cùng kiểu dữ liệu → tạo cơ hội nén và xử lý theo mảng
Chia công việc độc lập → tận dụng tài nguyên song song
```

Đó là các cơ hội tối ưu, không phải bảo đảm mọi query đều nhanh. Lấy toàn bộ cột, lọc theo thuộc tính không giúp pruning, hoặc tạo rất nhiều nhóm tổng hợp vẫn có thể tốn I/O/RAM. Phần [query execution](clickhouse_query_execution.md) nối các bước này với phép đo.

## 3. Columnar Storage vs Row Storage

### 3.1 Row Storage (PostgreSQL, MySQL)

Mô hình giản lược: nhiều thuộc tính của một dòng được đặt gần nhau. Điều này thuận lợi khi lấy hoặc thay đổi một bản ghi theo khóa. Không nên suy ra mọi database hướng dòng bắt buộc luôn đọc mọi cột trên đĩa: index, cache và các access path khác có thể thay đổi công việc thực tế.

### 3.2 Columnar Storage (ClickHouse)

```text
Dữ liệu logic:
(id=1, tenant=7, amount=10, payload='...')
(id=2, tenant=7, amount=20, payload='...')
(id=3, tenant=9, amount=30, payload='...')

Biểu diễn cột để hình dung:
id:      [1, 2, 3]
tenant:  [7, 7, 9]
amount:  [10,20,30]
payload: [...,...,...]

SUM(amount) GROUP BY tenant → cần tenant và amount
```

Đây là hình dung logic. Wide và Compact part tổ chức file khác nhau; không mặc định mỗi cột luôn có một file riêng. Đọc [storage internals](clickhouse_storage_internals.md) để thấy part, granule, mark và block nén khác nhau ở đâu.

### 3.3 Compression Deep Dive

Nén giảm số byte lưu/đọc nhưng thêm công việc mã hóa/giải mã. Cột có nhiều giá trị lặp hoặc chênh lệch nhỏ có thể phù hợp với các cách biểu diễn khác nhau. `LowCardinality` dùng biểu diễn từ điển, còn codec nén là một lớp khác; không đồng nhất hai việc.

Ví dụ từ điển `{0: 'view', 1: 'buy'}` có thể biểu diễn `['view','view','buy']` bằng các mã `[0,0,1]` cùng từ điển. Đó là ví dụ nguyên lý, không cam kết mỗi giá trị luôn tốn đúng một byte. Chi tiết kiểu: [LowCardinality](https://clickhouse.com/docs/sql-reference/data-types/lowcardinality).

## 4. OLAP vs OLTP

**OLTP** thường nhấn mạnh thao tác giao dịch nhỏ trên bản ghi; **OLAP** thường nhấn mạnh đọc và tổng hợp nhiều bản ghi. Đây là khác biệt workload, không phải hai loại SQL không liên quan.

| Câu hỏi | Workload cần ưu tiên |
|---|---|
| Cập nhật đơn hàng và trừ tồn kho cùng giao dịch | Tính đúng của transaction, đọc/ghi bản ghi nhỏ |
| Tổng hợp doanh số theo tenant và ngày từ dữ liệu đã ghi nhận | Scan, filter, aggregate nhiều dòng |
| Mỗi dashboard được chậm dữ liệu bao lâu? | Freshness, đường ingestion, replication và cache |

Không mô tả ClickHouse bằng câu tuyệt đối “không có transaction” hoặc “không hỗ trợ update/delete”. Phạm vi atomicity và cơ chế thay đổi dữ liệu phải nêu theo engine, đường ghi và phiên bản. Xem [transactional support](https://clickhouse.com/docs/concepts/features/operations/insert/transactions) và [write consistency](clickhouse_write_consistency.md).

## 5. Architecture – Thành phần hệ thống

### 5.1 Single Node Architecture

```text
Client gửi SQL
  → parser: đọc cấu trúc câu lệnh
  → analyzer: giải quyết tên/kiểu và ý nghĩa biểu thức
  → plan/optimizer: xây và biến đổi các bước xử lý
  → pipeline: đọc → lọc → tính toán → gộp → trả kết quả
       ↕
  storage engine: cách lưu, đọc và duy trì dữ liệu
```

Storage engine là thành phần định nghĩa hành vi của bảng. Bài này tập trung họ MergeTree; không suy ra mọi engine đều lưu dữ liệu giống nó. Để kiểm tra kế hoạch và pipeline, dùng [EXPLAIN](https://clickhouse.com/docs/reference/statements/explain).

### 5.2 Cluster Architecture

**Shard** chia dữ liệu thành các phần khác nhau; **replica** giữ bản sao của dữ liệu cùng shard. Một **initiator** nhận query phân tán, gửi công việc và gộp kết quả. Trong mô hình Distributed table, bảng route tới local tables ở các node khác; nó không tự làm cho các bảng local có replication.

```text
Client → node khởi tạo / Distributed
                   ├─ Shard 1: replica A1, A2
                   └─ Shard 2: replica B1, B2
```

Trách nhiệm routing và hàng đợi gửi được mô tả ở [Distributed engine](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed). [Cluster internals](clickhouse_cluster_internals.md) lần từng tầng và đối chiếu SharedMergeTree Cloud; không chuyển mô hình local replica sang Cloud một cách máy móc.

### 5.3 ClickHouse Keeper

Keeper phối hợp metadata của các bảng replicated và một số công việc cluster. Trong ReplicatedMergeTree, dữ liệu part được sao chép giữa các replica; không phải mọi dòng sự kiện đi qua Keeper. Replication là bất đồng bộ và multi-master, nên tránh vẽ một write leader duy nhất cho mọi INSERT. Xem [replicated engines](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication).

## 6. MergeTree Internals – Cơ chế lưu trữ

### 6.1 Parts – Đơn vị lưu trữ cơ bản

MergeTree nhận dữ liệu thành các **part**: tập dữ liệu đã sort kèm metadata. Part cũ được giữ làm nguồn trong khi tạo kết quả mới từ merge. “Bất biến” ở đây giúp hiểu cách tổ chức dữ liệu; nó không bảo đảm mọi cơ chế cập nhật của mọi version có cùng chi tiết triển khai.

### 6.2 Granules – Vùng dòng để chọn phạm vi đọc

**Granule** là vùng dòng logic dùng cho lựa chọn phạm vi đọc; **mark** giúp tìm vị trí dữ liệu. Dữ liệu vật lý còn nằm trong các block nén, nên không lấy granule làm đơn vị byte đọc chính xác. Đi sâu và lần bằng tay tại [storage internals](clickhouse_storage_internals.md).

### 6.3 Primary Key vs Sorting Key

`ORDER BY` của bảng MergeTree quyết định thứ tự lưu; `PRIMARY KEY` hỗ trợ sparse index. Nó không từ chối giá trị trùng như người đọc có thể quen ở hệ quản trị khác. `ORDER BY` của một SELECT lại là yêu cầu thứ tự kết quả. Không bỏ ORDER BY của query chỉ vì bảng có sorting key.

## 7. Read & Write Path

### 7.1 Write Path

```text
Dòng đầu vào → block → phân partition → sort → part mới
                                            ↓
                                  merge nền khi được chọn
```

Một request có thể tạo nhiều part; nhiều request cũng có thể được gom trước khi ghi. Tách cơ chế này khỏi hợp đồng trả OK tại [write consistency](clickhouse_write_consistency.md).

### 7.2 Async Insert

Client có thể gom batch, hoặc server gom bằng async insert. Mốc ACK thay đổi theo chế độ chờ; bài không giả định default giống nhau trên mọi release. Xem [bài đường ghi](clickhouse_write_consistency.md).

### 7.3 Read Path

```text
SQL → plan → chọn parts/vùng ứng viên → đọc cột cần thiết
    → lọc → aggregate/sort/JOIN nếu có → kết quả
```

Đừng học các mũi tên như một danh sách thuộc lòng. Hãy chỉ ra ở mỗi bước dữ liệu nào bị loại, tài nguyên nào được dùng và bằng chứng nào sẽ cho biết giả thuyết của bạn sai.

## 8. Tự giải thích bằng phương pháp Feynman

Đóng bài và giải thích truy vấn tổng tiền theo tenant cho một người chỉ biết bảng tính. Sau đó làm ba việc:

1. Dự đoán: thêm `payload` rất lớn vào bảng nhưng query vẫn chỉ cần tenant/amount. Phần công việc nào có thể giữ gần như cũ, phần nào chưa chắc?
2. Bác bỏ: “Columnar làm mọi truy vấn nhanh hơn, kể cả SELECT * lấy một bản ghi”.
3. Biến thể: cùng số dòng nhưng số tenant tăng rất lớn. GROUP BY có thể đổi nhu cầu RAM thế nào?

Đọc lại mục 3 nếu chưa phân biệt lưu cột và layout file; mục 5–7 nếu chưa lần được luồng; [query execution](clickhouse_query_execution.md) nếu vướng aggregate state.

??? note "Đối chiếu sau khi tự làm"

    1. Có thể tránh đọc payload ở đường query, nhưng layout/compression, việc ghi và công việc nền vẫn thay đổi. Cần đo lượng đọc, không chỉ nhìn kích thước bảng.
    2. Lợi ích phụ thuộc cột cần đọc và access path. Tra một bản ghi vẫn có thể cần xét granule, giải nén và lọc.
    3. Nhiều nhóm thường cần nhiều trạng thái tổng hợp hơn; ít dòng kết quả không đồng nghĩa ít công việc. Kiểu aggregate và khả năng spill cũng ảnh hưởng.

    Viết lại lời giải thích đã sửa, rồi đặt một ví dụ lọc chỉ theo thời gian thay vì tenant. Dự đoán sorting key nào cần kiểm tra và vì sao.


## Ghi chú – Keywords tiếp theo

Theo thứ tự: [storage](clickhouse_storage_internals.md) → [write/consistency](clickhouse_write_consistency.md) → [query pipeline](clickhouse_query_execution.md) → [lab](clickhouse_internals_lab.md). [Ma trận roadmap](roadmap.md) ghi các phần chưa có bằng chứng runtime, gồm fault-injection cluster và trace nối source với binary đã pin.

[Source walkthrough](clickhouse_source_walkthrough.md) có tuyến đọc/ghi trên tag cố định; [lab](clickhouse_internals_lab.md) có output SQL/EXPLAIN, native restore và replica lag trên image 25.8.1.5101. Debugger call trace, các fault ngoài phạm vi đã thử và manifest triển khai người dùng vẫn còn thiếu. Khi học tiếp, dùng [SQL/types](clickhouse_sql.md) để bảo toàn kiểu và [lifecycle](clickhouse_lifecycle_internals.md) để không nhầm MV/TTL/mutation với cơ chế của OLTP.
