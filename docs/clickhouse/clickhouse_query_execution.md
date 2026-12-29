---
title: "ClickHouse Query Execution Internals & Troubleshooting"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "MergeTree và query pipeline; default đối chiếu source v25.8.1.5101-lts; optimizer, JOIN default và tên processor thay đổi theo release"
source_count: 15
---

# ClickHouse Query Execution Internals & Troubleshooting

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Storage internals](clickhouse_storage_internals.md).

**Bài này dành cho ai:** người đã biết dữ liệu được đọc từ đĩa thế nào ([storage](clickhouse_storage_internals.md)), giờ muốn biết sau khi đọc lên RAM thì query được xử lý ra sao, và vì sao một query trả về một dòng mà vẫn tốn 20 GB RAM.

**Học xong bạn làm được:**

1. Lần một query `GROUP BY` qua pipeline: ai đọc, ai tính, ai gộp, mỗi bước giữ gì trong RAM.
2. Dự đoán RAM của `GROUP BY` và `JOIN` từ số nhóm và kích thước bảng, rồi chọn cách giảm (spill, đổi thuật toán, đổi dạng query).
3. Dùng `EXPLAIN` và `system.query_log` để phân biệt "đọc quá nhiều" với "xử lý quá nặng".

Bài chịu trách nhiệm I05, I06, I10, I13 và điểm vào I16 trong [ma trận roadmap](roadmap.md). Default lấy từ [Settings.cpp ở v25.8.1.5101-lts](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp). Phần đọc source theo tag cố định nằm ở [source walkthrough](clickhouse_source_walkthrough.md).

## 1. Từ SQL tới các bước thực thi

### 1.1 Bốn giai đoạn

```sql
SELECT tenant_id, sum(amount) AS total
FROM events
WHERE event_time >= today()
GROUP BY tenant_id;
```

| Giai đoạn | Đầu vào → đầu ra | Ví dụ việc cụ thể |
|---|---|---|
| **Parse** | Chuỗi SQL → cây cú pháp (AST) | Nhận ra đây là SELECT có WHERE và GROUP BY |
| **Analyze** | AST → cây truy vấn đã giải quyết tên và kiểu | `amount` là `Decimal(18,2)`, nên `sum` trả `Decimal(38,2)`. Analyzer mới là mặc định từ 24.3 |
| **Plan và optimize** | Cây truy vấn → query plan (các bước logic) | Đẩy `event_time >= today()` xuống bước đọc, chuyển thành PREWHERE (`optimize_move_to_prewhere = true`) |
| **Pipeline** | Plan → đồ thị processor chạy song song | N luồng đọc, N luồng aggregate cục bộ, 1 bước gộp |

Xem từng giai đoạn bằng `EXPLAIN AST`, `EXPLAIN QUERY TREE`, `EXPLAIN PLAN`, `EXPLAIN PIPELINE`. Nguồn: [EXPLAIN](https://clickhouse.com/docs/reference/statements/explain).

### 1.2 Pipeline: một dây chuyền có nhánh

Hình dung một dây chuyền: nhiều công nhân lấy hàng song song, mỗi người tự cộng nhẩm theo khách hàng, cuối cùng một người cộng gộp các tờ nháp.

```text
           ┌─ Read(part ranges 1) → Filter → Aggregate(partial) ─┐
Parts ─────┼─ Read(part ranges 2) → Filter → Aggregate(partial) ─┼─→ Merge aggregates → Output
           └─ Read(part ranges N) → Filter → Aggregate(partial) ─┘
                  ← tối đa max_threads nhánh song song →
```

- **Processor** là một bước xử lý có cổng vào và cổng ra, ví dụ `Filter` hay `Aggregating`. Nó nhận một **chunk** (khối cột, tối đa `max_block_size` = 65.409 dòng), xử lý rồi đẩy sang processor sau. Nguồn: [IProcessor.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/IProcessor.h).
- **Executor** có một nhóm thread, liên tục tìm processor nào đang sẵn sàng (`Ready`) để chạy. Processor không sở hữu thread riêng.
- **Backpressure:** processor phía sau chưa nhận thêm thì cổng ra phía trước báo `PortFull`, và phía trước dừng. Nhờ vậy dữ liệu không dồn vô hạn trong RAM giữa các bước.
- **`max_threads`** mặc định `0`, nghĩa là tự chọn theo số nhân CPU. Đây là số luồng tối đa cho **cùng một giai đoạn** chạy song song, không phải số thread chắc chắn được dùng. Bước gộp cuối thường chỉ chạy trên ít luồng.

Chunk trong RAM là một đơn vị khác hẳn granule (trên đĩa, 8.192 dòng) và block nén (byte). Ba đơn vị này không trùng nhau.

### 1.3 Vectorized execution

Thay vì gọi hàm `+` một tỷ lần cho một tỷ dòng, ClickHouse gọi hàm `+` **một lần cho mỗi chunk**, truyền vào cả mảng 65.409 giá trị. Có hai lợi ích:

- Chi phí gọi hàm và kiểm tra kiểu chỉ trả mỗi chunk một lần.
- Vòng lặp trên mảng liên tục cho phép compiler sinh lệnh **SIMD**: một lệnh CPU xử lý 4, 8 hay 16 giá trị cùng lúc, tùy kiểu dữ liệu và tập lệnh (SSE, AVX2, AVX-512).

Cột trong RAM là mảng liên tục ([IColumn.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Columns/IColumn.h)). `ColumnUInt64` chỉ là một `vector<UInt64>`. `ColumnString` là một mảng byte nối liền cùng một mảng offset đánh dấu chỗ kết thúc của từng chuỗi. Vì thế xử lý chuỗi luôn đắt hơn xử lý số: thêm một tầng gián tiếp, và độ dài mỗi giá trị khác nhau.

## 2. GROUP BY bên trong: hash table chuyên biệt

### 2.1 Aggregate state

Mỗi nhóm cần một **aggregate state**: thông tin tạm đủ để tính kết quả cuối.

| Hàm | State mỗi nhóm | Kích thước |
|---|---|---|
| `count()` | Một bộ đếm | 8 byte |
| `sum(x)` | Tổng tạm | 8–32 byte |
| `avg(x)` | Tổng **và** số lượng | 16+ byte |
| `uniq(x)` | Một cấu trúc ước lượng, lớn dần tới vài KB | Thay đổi |
| `uniqExact(x)` | Tập mọi giá trị phân biệt | Tỉ lệ với số giá trị phân biệt |
| `groupArray(x)` | Mọi giá trị | Tỉ lệ với số dòng |

Vì sao `avg` phải giữ hai số: luồng 1 thấy trung bình 10 trên 100 dòng, luồng 2 thấy trung bình 90 trên 1 dòng. Lấy trung bình của hai trung bình cho 50, nhưng đúng là `(1000 + 90) / 101 ≈ 10,8`. Muốn gộp đúng thì phải giữ `(tổng, số lượng)`.

### 2.2 Hash table được chọn theo kiểu khóa

`Aggregator` chọn biến thể hash table theo kiểu của khóa `GROUP BY` ([AggregatedDataVariants.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Interpreters/AggregatedDataVariants.h)):

| Khóa | Biến thể | Ý nghĩa |
|---|---|---|
| Một cột `UInt8` / `UInt16` | `key8`, `key16` | Mảng tra trực tiếp, không cần hash |
| Một cột `UInt32` / `UInt64` | `key32`, `key64` | Hash table khóa số |
| Một cột `String` | `key_string` | Hash chuỗi; chuỗi được copy vào **arena** (vùng nhớ cấp phát theo khối lớn, giải phóng một lần khi query xong) |
| Nhiều cột kích thước cố định, tổng ≤ 2 / 4 / 8 / 16 / 32 byte | `keys16`, `keys32`, `keys64`, `keys128`, `keys256` | Ghép các cột thành một khóa cố định rồi hash |
| Trường hợp còn lại | `serialized` | Serialize mọi cột khóa thành byte, chậm nhất |

Hệ quả thực tế: `GROUP BY tenant_id` (UInt32) nhanh hơn `GROUP BY toString(tenant_id)`. Gộp hai cột `UInt32` (tổng 8 byte) đi đường `keys64` ([Aggregator.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Interpreters/Aggregator.cpp)), còn thêm một cột `String` sẽ đẩy query sang đường chậm hơn.

### 2.3 Two-level: chia 256 ngăn để gộp song song

Mỗi luồng tự xây hash table riêng. Cuối cùng phải gộp N hash table lại. Gộp một hash table khổng lồ trên một luồng thì chậm. Vì vậy, khi số nhóm vượt `group_by_two_level_threshold` = **100.000** hoặc state vượt `group_by_two_level_threshold_bytes` = **50 MB**, hash table chuyển sang dạng **two-level**: **256 bảng con**, chia theo vài bit của hash ([TwoLevelHashTable.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Common/HashTable/TwoLevelHashTable.h)).

```text
Luồng 1: [ngăn 0][ngăn 1]...[ngăn 255]
Luồng 2: [ngăn 0][ngăn 1]...[ngăn 255]
                ↓ gộp ngăn k của mọi luồng, các ngăn độc lập nhau
Thread pool: gộp ngăn 0 ‖ gộp ngăn 1 ‖ ... ‖ gộp ngăn 255   (song song)
```

Hai khóa giống nhau luôn có cùng hash, nên luôn rơi vào cùng ngăn. Vì thế gộp ngăn 0 không cần biết gì về ngăn 1. Đây cũng là nền cho external aggregation: có thể đổ từng ngăn ra đĩa rồi gộp lại sau.

### 2.4 Mô hình RAM và spill

```text
RAM GROUP BY ≈ Σ (theo từng luồng) số nhóm MÀ LUỒNG ĐÓ THẤY
               × (kích thước khóa + kích thước state + overhead hash table)
```

Điều kiện quan trọng nằm ở chữ "mà luồng đó thấy". Nếu khóa rải đều trong dữ liệu, mỗi luồng thấy gần hết các nhóm, và RAM tăng gần tỉ lệ với số luồng. Nếu mỗi luồng đọc một vùng dữ liệu có tập khóa riêng (ví dụ dữ liệu đã sort theo khóa GROUP BY), tổng số nhóm giữ trong RAM gần như không đổi theo số luồng.

Ví dụ: 10 triệu tenant, khóa 4 byte, `sum` 16 byte, overhead hash table khoảng gấp đôi, tức khoảng 40 byte mỗi nhóm. Mỗi luồng cần khoảng 400 MB; 16 luồng mà mỗi luồng đều thấy gần hết các nhóm thì cần khoảng 6,4 GB. Kết quả cuối có 10 triệu dòng nhưng chỉ khoảng 200 MB. Đây là mô hình để lập luận, không phải đo đạc.

**Số đo** ([E4](clickhouse_measurements.md#e4-group-by-so-nhom-va-spill), [E4b](clickhouse_measurements.md#e4b-mo-hinh-ram-theo-so-luong-o-tren-mergetree)): 30 triệu dòng, 1.000 nhóm tốn khoảng 2 MB; 1 triệu nhóm 350–600 MB; 10 triệu nhóm khoảng 1,35 GB (lần đầu có thể tới 2,4 GB). Kiểm mô hình luồng trên hai bảng MergeTree cùng 10 triệu khóa: bảng **sort theo khóa** tốn khoảng 680 MB với cả 8 và 2 luồng; bảng **khóa rải** tốn khoảng 1,35 GB với 8 luồng, **gấp đôi** 2 luồng. Mô hình đúng về chiều (khóa rải thì RAM tăng theo luồng), nhưng mức tăng thấp hơn tỉ lệ số luồng, và RAM đỉnh dao động mạnh giữa các lần chạy.

Khi RAM không đủ:

| Setting | Default 25.8 | Nghĩa |
|---|---|---|
| `max_memory_usage` | 0 (không giới hạn riêng cho query) | Server vẫn có giới hạn tổng theo RAM máy |
| `max_bytes_ratio_before_external_group_by` | **0,5** | GROUP BY dùng tới 50% RAM khả dụng thì bắt đầu **spill**: ghi các ngăn ra đĩa |
| `max_bytes_before_external_group_by` | 0 | Ngưỡng tuyệt đối bằng byte; 0 = dùng ngưỡng tỉ lệ ở trên |
| `max_bytes_ratio_before_external_sort` | 0,5 | Tương tự cho ORDER BY |

Spill đổi RAM lấy I/O đĩa, và query chậm hơn. Spill không cứu được nếu đĩa tạm đầy. **Đừng mặc định spill sẽ giảm RAM đỉnh:** trong [E4](clickhouse_measurements.md#e4-group-by-so-nhom-va-spill), ép spill với ngưỡng 100 MB cho 10 triệu nhóm làm query chậm khoảng 2,5 lần, ghi khoảng 252 MB ra đĩa, nhưng RAM đỉnh lại **cao hơn** khi không spill (2,8–3,2 GB so với 1,35 GB). Đây là quan sát, nguyên nhân chưa được kiểm chứng. Hãy đo trên query thật trước khi dựa vào spill. Nguồn: [GROUP BY in external memory](https://clickhouse.com/docs/reference/statements/select/group-by#group-by-in-external-memory).

**Cách giảm RAM, xếp theo hiệu quả thường gặp:** giảm số nhóm (lọc trước, GROUP BY ở mức thô hơn); thay state lớn bằng state nhỏ (`uniq` thay `uniqExact` nếu chấp nhận kết quả xấp xỉ); giảm `max_threads` cho query đó; cuối cùng mới tới spill. Nếu dữ liệu đã sort theo khóa GROUP BY, `optimize_aggregation_in_order = 1` cho phép gộp xong từng nhóm rồi bỏ nó khỏi RAM, nhưng mất bớt độ song song.

## 3. PREWHERE: đọc cột lọc trước

```sql
SELECT sum(length(payload))
FROM events
WHERE tenant_id = 7 AND event_type = 'error';
```

Không có PREWHERE: đọc cả ba cột `tenant_id`, `event_type`, `payload` cho mọi granule ứng viên, rồi mới lọc. Có PREWHERE (optimizer tự chuyển điều kiện, `optimize_move_to_prewhere = true`):

1. Đọc `tenant_id` và `event_type` của granule ứng viên, rồi tính điều kiện.
2. Granule **không còn dòng nào** khớp thì **bỏ qua**, không đọc `payload`.
3. Granule còn dòng khớp thì mới đọc `payload` của granule đó.

Lợi ích lớn khi cột còn lại to, và dòng khớp **tập trung** trong ít granule. Nếu 1% dòng khớp nhưng rải đều trên mọi granule, mọi granule vẫn còn dòng khớp, nên vẫn phải đọc gần hết `payload`. Nguồn: [PREWHERE](https://clickhouse.com/docs/concepts/features/performance/prewhere).

Từ bản 25.x còn có **lazy materialization** (`query_plan_optimize_lazy_materialization = true`): với `ORDER BY ... LIMIT`, các cột lớn chỉ được đọc cho những dòng lọt vào kết quả cuối. Mặc định chỉ áp dụng khi `LIMIT` ≤ 10 (`query_plan_max_limit_for_lazy_materialization = 10`). Kiểm tra bằng `EXPLAIN` xem bước lazy materialization có xuất hiện không.

## 4. JOIN

### 4.1 Hash join: mặc định

```sql
SELECT o.id, c.name
FROM orders AS o
JOIN customers AS c ON o.customer_id = c.id;
```

```text
1. Build: đọc toàn bộ một phía (build side) → dựng hash table: id → dòng customer
2. Probe: đọc phía còn lại theo luồng → với mỗi dòng order, tra hash table → xuất dòng ghép
```

RAM ≈ kích thước **phía build** (cùng overhead hash table), không phụ thuộc phía probe. Vì vậy phía nào làm build side là quyết định quan trọng nhất của một JOIN.

**Số đo** ([E9](clickhouse_measurements.md#e9-join-build-side-va-thuat-toan)): bảng 10.000 dòng JOIN bảng 5 triệu dòng. Để bảng lớn làm build side tốn khoảng **670 MB** và 263 ms; để bảng nhỏ làm build side chỉ tốn khoảng **4,4 MB** và 13 ms. Grace hash giảm RAM khoảng 3 lần và chậm hơn khoảng 2,3 lần.

- Truyền thống trong ClickHouse: **bảng bên phải** là build side.
- Bản 25.8 có `query_plan_join_swap_table = 'auto'`: planner có thể tự đổi để bảng nhỏ hơn làm build side. Chỉ áp dụng cho `ALL ... JOIN ON`. Kiểm tra bằng `EXPLAIN` thay vì đoán.

### 4.2 Chọn thuật toán

`join_algorithm` mặc định là `'direct,parallel_hash,hash'`: thử theo thứ tự đó, dùng cái đầu tiên áp dụng được cho loại JOIN và engine của bảng.

| Thuật toán | Cách làm | Khi nào hợp | Cái giá |
|---|---|---|---|
| `direct` | Tra thẳng vào bảng/dictionary dạng key-value | Phía phải là Dictionary hoặc engine `Join`/`EmbeddedRocksDB` | Chỉ một số loại JOIN; freshness theo nguồn tra |
| `parallel_hash` | Chia build side thành nhiều hash table, dựng song song | Build side vừa RAM, cần nhanh | RAM như hash, thêm chút overhead |
| `hash` | Một hash table | Build side vừa RAM | Dựng tuần tự |
| `grace_hash` | Chia hai phía thành bucket theo hash; giữ một bucket trong RAM, còn lại ra đĩa | Build side lớn hơn RAM | Thêm I/O; số bucket tăng khi hash table vượt `max_bytes_in_join` |
| `full_sorting_merge` | Sort hai phía theo khóa rồi trộn | Hai phía đã sort theo khóa JOIN, hoặc cả hai đều lớn | Sort tốn CPU/RAM nếu chưa sort sẵn |
| `partial_merge` | Sort theo khối, giữ ít RAM | RAM rất hạn chế | Chậm |

Nguồn: [JOIN algorithms](https://clickhouse.com/docs/concepts/features/operations/select/joining-tables), mô tả `grace_hash` trong Settings.cpp.

### 4.3 Bẫy về nghĩa, trước bẫy về tốc độ

- **Khóa build bị trùng làm nở kết quả.** Có 2 dòng `customers` cùng `id=5` thì mỗi order của khách 5 xuất hiện 2 lần, và `sum(amount)` gấp đôi. Đổi thuật toán không sửa được lỗi này.
- **`ANY JOIN`** chỉ lấy một dòng khớp: tránh nở, nhưng **không** chọn dòng mới nhất hay đúng thời điểm. [Lab S04](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) dùng 1 dòng fact (amount 100) JOIN 2 dòng dimension cùng khóa: `ALL` cho 2 dòng, `sum(amount) = 200`; `ANY` cho 1 dòng, `sum(amount) = 100`.
- **`LEFT JOIN` không khớp** thì cột bên phải nhận **giá trị mặc định của kiểu** (0, chuỗi rỗng) chứ không phải NULL, vì `join_use_nulls = 0`. Tenant thật có id 0 sẽ bị nhầm với "không khớp".

## 5. Query phân tán: IN và JOIN qua nhiều shard

Bảng `events` là Distributed trên 2 shard, chia theo `user_id`. Danh sách VIP nằm trong bảng `vip_users`, cũng Distributed.

```sql
SELECT count() FROM events WHERE user_id IN (SELECT user_id FROM vip_users);
```

| Chế độ | Cách chạy | Đúng khi | Cái giá |
|---|---|---|---|
| `distributed_product_mode = 'deny'` (default) | Từ chối subquery Distributed lồng trong query Distributed | — | Buộc người viết chọn rõ cách chạy |
| `local` | Mỗi shard chạy subquery trên `vip_users` **local** của mình | Hai bảng **cùng sharding key**: VIP của user X nằm cùng shard với event của user X | Sai, thiếu dòng, nếu không colocate |
| `GLOBAL IN` | Initiator chạy subquery một lần, **gửi kết quả** tới mọi shard | Luôn đúng | Kết quả subquery đi qua mạng tới mọi shard và nằm trong RAM mỗi shard |

Ví dụ thiếu dòng: user 7 có event ở shard A, nhưng bản ghi VIP của user 7 lại ở shard B. Shard A tra `vip_users` local thì không thấy user 7, nên bỏ qua event. Không có lỗi, chỉ có số sai. Nguồn: [IN operators](https://clickhouse.com/docs/sql-reference/operators/in), [Distributed](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed).

## 6. Query cache

`use_query_cache = false` mặc định. Bật lên thì **kết quả** query được lưu và trả lại cho query giống hệt trong `query_cache_ttl` = **60 giây**. Cache này **không** bị xóa khi bảng có dữ liệu mới: dashboard có thể thấy số liệu cũ tới 60 giây. Nguồn: [query cache](https://clickhouse.com/docs/operations/query-cache).

Đây là cache kết quả, khác hẳn với page cache của OS, mark cache hay uncompressed cache (cache byte giúp đọc nhanh hơn). Khi benchmark, phải biết đang trúng cache nào. Bật query cache rồi thấy nhanh hơn không chứng minh sorting key tốt hơn.

## 7. Chẩn đoán: đọc nhiều hay xử lý nặng?

### 7.1 Hai câu hỏi đầu tiên

```sql
-- (1) Kế hoạch đọc: bỏ được bao nhiêu?
EXPLAIN indexes = 1
SELECT tenant_id, sum(amount) FROM events WHERE tenant_id = 7 GROUP BY tenant_id;

-- (2) Thực tế đã làm gì?
SELECT query_id, query_duration_ms, read_rows, formatReadableSize(read_bytes) AS read,
       result_rows, formatReadableSize(memory_usage) AS mem,
       ProfileEvents['SelectedMarks'] AS marks,
       ProfileEvents['OSReadBytes']   AS disk_bytes
FROM system.query_log
WHERE type = 'QueryFinish' AND event_date = today()
ORDER BY event_time DESC LIMIT 10;
```

| Quan sát | Kết luận | Hướng sửa |
|---|---|---|
| `read_rows` gần bằng số dòng bảng, `Granules: x/y` với x ≈ y | **Đọc quá nhiều**: pruning kém | Đổi sorting key, thêm skip index hoặc projection ([performance](clickhouse_performance.md)) |
| `read_rows` nhỏ, `memory_usage` lớn | **Xử lý nặng**: GROUP BY hoặc JOIN | Giảm số nhóm hoặc build side, đổi thuật toán (mục 2, 4) |
| `read_bytes` lớn, `OSReadBytes` gần 0 | Dữ liệu đã nằm trong page cache | Đo lại khi cache lạnh trước khi kết luận |
| Thời gian dài, CPU thấp | Chờ I/O hoặc mạng | Xem `ProfileEvents` về I/O, mạng của query phân tán |

`system.query_log` ghi bất đồng bộ (vài giây sau query) và chỉ có trên node đã chạy query. Với query phân tán, mỗi shard có log riêng. Nhớ lọc thêm `type = 'ExceptionWhileProcessing'` để thấy cả query lỗi. Nguồn: [query_log](https://clickhouse.com/docs/reference/system-tables/query_log).

### 7.2 Bảng triệu chứng

| Triệu chứng | Giả thuyết A | Giả thuyết B | Phép phân biệt |
|---|---|---|---|
| Trả ít dòng nhưng chậm | Đọc nhiều granule | GROUP BY/JOIN nặng | `read_rows` so với `memory_usage` |
| `MEMORY_LIMIT_EXCEEDED` | Nhiều nhóm / build side lớn | Nhiều query nặng chạy cùng lúc | Chạy riêng query đó; xem `system.processes` lúc lỗi |
| Tăng `max_threads` không nhanh hơn | Bottleneck ở bước gộp cuối | Đĩa đã bão hòa | `EXPLAIN PIPELINE`; `OSReadBytes` theo thời gian |
| Đổi sort key không thấy nhanh | Predicate không dùng key | Dữ liệu nhỏ, cache che mất khác biệt | So `SelectedMarks` trước khi so latency |

## 8. Vì sao thiết kế như vậy

| Lựa chọn | Phương án thay thế | Được gì | Trả giá | Loại phát biểu |
|---|---|---|---|---|
| Vectorized theo chunk | Volcano: mỗi dòng gọi `next()` qua mọi toán tử | Ít lần gọi hàm, dùng được SIMD, cache CPU tốt | Phải giữ cả chunk trong RAM; độ trễ dòng đầu tiên kém hơn | Theo [architecture overview](https://clickhouse.com/docs/resources/develop-contribute/introduction/architecture) |
| Hash table chuyên biệt theo kiểu khóa | Một hash table chung | Khóa số không phải hash qua serialize | Code phức tạp; khóa chuỗi hoặc hỗn hợp chậm hơn rõ | Suy luận từ `AggregatedDataVariants.h` |
| Two-level 256 ngăn | Gộp một bảng lớn trên một luồng | Gộp song song; spill theo ngăn | Thêm overhead khi số nhóm nhỏ (vì vậy mới có ngưỡng 100.000) | Suy luận từ source |
| Hash join trong RAM mặc định | Sort-merge mặc định | Nhanh khi build side nhỏ, đây là trường hợp phổ biến với dimension | Build side lớn thì OOM, cần đổi thuật toán | Suy luận |

## 9. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Vẽ pipeline cho `SELECT tenant_id, avg(amount) FROM events GROUP BY tenant_id` với 4 luồng, và ghi rõ mỗi luồng giữ gì trong RAM.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Pipeline ở mục 1, GROUP BY ở mục 2, JOIN ở mục 4, phân tán ở mục 5.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** tăng `max_threads` từ 2 lên 8. Query có nhanh gấp 4 không? RAM thay đổi thế nào?
2. **Bác bỏ:** "Query trả 1 dòng thì chỉ giữ 1 dòng trong RAM."
3. **Đổi điều kiện:** giữ nguyên 1 tỷ event nhưng số tenant tăng từ 1.000 lên 100 triệu. GROUP BY thay đổi gì?
4. **Dự đoán:** `orders` có 1 tỷ dòng, `customers` có 1 triệu dòng. Viết `FROM customers JOIN orders`. Điều gì có thể xảy ra khi planner không tự đổi phía, và trên 25.8 với setting mặc định?
5. **Chẩn đoán:** query báo cáo trên cluster 2 shard trả tổng **thấp hơn** khi chạy trên một node. Không có lỗi nào. Hai giả thuyết?

??? note "Đối chiếu sau khi tự làm"

    1. **Không chắc.** Phần đọc và aggregate cục bộ có thể song song tốt hơn. Nhưng bước gộp cuối, đĩa đã bão hòa, hay số part/granule quá ít để chia việc đều giới hạn mức tăng tốc. RAM **có thể** tăng: mỗi luồng có hash table riêng, nên khi khóa rải đều, mỗi luồng giữ nhiều nhóm. [E4b](clickhouse_measurements.md#e4b-mo-hinh-ram-theo-so-luong-o-tren-mergetree) đo được: bảng khóa rải, 8 luồng tốn khoảng **gấp đôi** 2 luồng (không phải gấp 4); bảng sort theo khóa thì RAM **không đổi** và 8 luồng nhanh hơn rõ (282 so với 492 ms). Đo cả `query_duration_ms` và `memory_usage`, đừng đoán.
    2. **Sai.** `SELECT count(DISTINCT user_id)` trả 1 dòng nhưng `uniqExact` giữ mọi `user_id` phân biệt trong RAM. `SELECT max(x)` trả 1 dòng mà vẫn đọc mọi dòng. Kích thước kết quả không nói gì về công việc và RAM.
    3. Số state tăng từ 1.000 lên 100 triệu, hash table chuyển sang two-level (vượt 100.000), RAM tăng mạnh: khoảng 40 byte × 100 triệu × số luồng. Có thể vượt 50% RAM, bắt đầu spill, và chậm hẳn. Kết quả trả về cũng có 100 triệu dòng. Cân nhắc: có thật cần GROUP BY ở mức tenant không, hay chỉ cần top N tenant?
    4. **Khi planner không đổi phía** (bản cũ chưa có `query_plan_join_swap_table`, hoặc setting đặt `false`): bảng bên phải (`orders`, 1 tỷ dòng) làm build side, nên dựng hash table 1 tỷ dòng và rất có thể `MEMORY_LIMIT_EXCEEDED`. **Trên 25.8**, với `ALL JOIN ... ON` và `query_plan_join_swap_table = 'auto'`, planner có thể tự đổi để `customers` làm build side. Không được trông vào điều này: kiểm tra bằng `EXPLAIN`, và cách an toàn là viết bảng nhỏ bên phải. Với `ANY`, `SEMI` hoặc `USING`, swap có thể không áp dụng.
    5. **Giả thuyết A:** IN hoặc JOIN chạy local trên từng shard (`distributed_product_mode = 'local'`, hoặc query gọi bảng local) trong khi dữ liệu không colocate. Mỗi shard chỉ thấy một phần danh sách, nên thiếu dòng (mục 5). **Giả thuyết B:** `skip_unavailable_shards = 1` và một shard đang lỗi, nên query bỏ shard đó mà không báo. Phân biệt: kiểm tra settings của query trong `system.query_log` (cột `Settings`), chạy lại với `GLOBAL IN`, và đếm theo `_shard_num` để thấy shard nào thiếu.

    **Bước 4.** Viết lại sơ đồ ở Bước 1. Sau đó đổi `avg` thành `uniqExact(user_id)` và dự đoán RAM thay đổi thế nào, rồi kiểm chứng bằng `memory_usage` trong `system.query_log`.

## 10. Thực nghiệm và học tiếp

[Lab](clickhouse_internals_lab.md) đã chạy `EXPLAIN indexes = 1`, so projection và so `ALL`/`ANY` JOIN (S04) trên 25.8.1.5101. Lab **chưa** đo spill, two-level aggregation hay grace hash dưới tải thật. Muốn tự thử: tạo bảng 10 triệu dòng như [Fundamentals mục 11](clickhouse_fundamentals.md#11-thu-tren-may-cua-ban-tuy-chon), chạy `GROUP BY` theo khóa có 1.000 rồi 5 triệu giá trị, so `memory_usage`.

Học tiếp: [performance](clickhouse_performance.md) (skip index, projection, MV). Phần đọc source của `ReadFromMergeTree`, `IProcessor` và `QueryPlan` theo tag cố định nằm ở [source walkthrough](clickhouse_source_walkthrough.md).
