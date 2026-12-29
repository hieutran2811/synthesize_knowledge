---
title: "ClickHouse performance — pruning, JOIN và mô hình chi phí"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "MergeTree self-managed; default đối chiếu source v25.8.1.5101-lts; planner phải xác nhận bằng EXPLAIN; không có benchmark production"
source_count: 14
---

# ClickHouse Performance Optimization

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [query execution](clickhouse_query_execution.md).

**Bài này dành cho ai:** người đã biết index thưa và pipeline, giờ phải làm một query chậm nhanh lên, hoặc thiết kế bảng cho nhiều kiểu query khác nhau.

**Học xong bạn làm được:**

1. Chọn đúng công cụ cho một query chậm: đổi sorting key, skip index, projection, materialized view hay bảng phụ. Mỗi công cụ chuyển chi phí đi đâu.
2. Dự đoán một skip index có giúp được không chỉ từ cách dữ liệu phân bố, trước khi tạo nó.
3. Thiết kế phép đo có thể **bác bỏ** giả thuyết tối ưu, thay vì chỉ nhìn latency giảm một lần.

Bài chịu trách nhiệm I04, I06, I10, I13 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts**. Không có số benchmark trong bài: mọi số là phép tính minh họa, hoặc output lab có ghi rõ phiên bản.

**Nguyên tắc chung:** trước khi tối ưu, xác định query đang **đọc quá nhiều** hay **xử lý quá nặng** ([query execution mục 7](clickhouse_query_execution.md#7-chan-oan-oc-nhieu-hay-xu-ly-nang)). Bài này chủ yếu chữa trường hợp thứ nhất. Trường hợp thứ hai xem mục 6.

## 1. Primary key: công cụ mạnh nhất, chỉ chọn được một lần

### 1.1 Nhắc lại cơ chế

Primary index lưu khóa ở đầu mỗi granule (8.192 dòng). Lọc theo **cột đầu** thì tìm nhị phân; lọc theo cột sau thì dùng *generic exclusion search*, hiệu quả phụ thuộc vào số giá trị khác nhau của cột đứng trước ([storage mục 4](clickhouse_storage_internals.md#4-sorting-key-va-primary-key)). Sorting key **không đổi được** trên bảng có dữ liệu nếu không tạo lại bảng (chỉ được thêm cột mới vào cuối key).

### 1.2 Quy trình chọn key

1. **Liệt kê các query quan trọng** kèm tần suất và yêu cầu latency. Ví dụ: 90% request lọc `tenant_id` và một ngày; 10% lọc chỉ theo một khoảng thời gian ngắn.
2. **Cột luôn có trong WHERE của query quan trọng nhất** đặt đầu tiên. Ở ví dụ trên là `tenant_id`.
3. **Tiếp theo là cột hay lọc theo khoảng**, thường là thời gian: `(tenant_id, event_time)`.
4. **Giữa các cột cùng quan trọng, đặt cột ít giá trị khác nhau trước.** Lý do có hai: generic exclusion search hiệu quả hơn với các cột phía sau, và dữ liệu nằm cạnh nhau giống nhau hơn nên nén tốt hơn. Nguồn: [choosing a primary key](https://clickhouse.com/docs/best-practices/choosing-a-primary-key).
5. **Không đưa vào key** cột hay thay đổi (với `ReplacingMergeTree` nó phá danh tính, xem [engines mục 3.4](clickhouse_engines.md#34-bon-bay-thuong-gap)), hoặc cột rất dài (index to ra, sort chậm đi).

Bước 4 là heuristic, không phải định lý. Query 10% còn lại (chỉ lọc theo thời gian) xử lý ở mục 5.

### 1.3 Ví dụ bằng số từ lab

[Lab S01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) trên 25.8.1.5101: cùng dữ liệu, query lọc một tenant chọn **17/256 granule** khi key là `(tenant_id, time)`, và **256/256** khi key là `(time, tenant_id)`. Tổng `sum` giống nhau (835464). Kết quả này nói về số granule, không nói latency giảm 15 lần.

## 2. Skip Indexes – Secondary Indexes

### 2.1 Cơ chế: tóm tắt từng vùng

Skip index **không** trỏ tới dòng. Với mỗi nhóm `GRANULARITY` granule (mặc định `GRANULARITY 1`, tức mỗi granule một bản tóm tắt), nó lưu một **bản tóm tắt** của giá trị trong vùng. Khi query chạy, bản tóm tắt được dùng để kết luận vùng nào **chắc chắn không** chứa dòng khớp, và bỏ vùng đó.

```sql
ALTER TABLE events ADD INDEX idx_amount amount TYPE minmax GRANULARITY 4;
-- Mỗi bản tóm tắt phủ 4 granule = 32.768 dòng
ALTER TABLE events MATERIALIZE INDEX idx_amount;
-- ADD chỉ áp dụng cho part mới; MATERIALIZE chạy như mutation để tính cho part cũ
```

Skip index chỉ có ích khi đồng thời đúng ba điều:

1. Predicate thuộc loại index đó hỗ trợ.
2. Giá trị trong vùng **tập trung**, để bản tóm tắt loại được nhiều vùng.
3. Phần tiết kiệm lớn hơn chi phí đọc chính index.

### 2.2 Phân bố dữ liệu quyết định tất cả

```text
Dữ liệu tương quan với sorting key (value tăng theo thứ tự lưu):
  Vùng A: [1, 2, 3, 4]         min=1   max=4
  Vùng B: [100,101,102,103]    min=100 max=103
  WHERE value = 50 → bỏ cả A và B ✓

Cùng các giá trị đó nhưng xáo trộn:
  Vùng A: [1, 101, 2, 102]     min=1   max=102
  Vùng B: [3, 103, 4, 104]     min=3   max=104
  WHERE value = 50 → không bỏ được vùng nào ✗
```

[Lab S04](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10): minmax trên cột tương quan chọn **1/128** granule; trên cột xáo trộn chọn **128/128**, cùng số dòng khớp. Bài học: benchmark trên dữ liệu được sort thuận lợi sẽ cho kỳ vọng sai khi dữ liệu thật bị xáo trộn.

### 2.3 Các loại index

| Loại | Tóm tắt lưu gì | Hợp với predicate | Khi nào hiệu quả | Khi nào vô ích |
|---|---|---|---|---|
| `minmax` | Min và max của vùng | `=`, `<`, `>`, `BETWEEN` | Giá trị tương quan với sorting key, ví dụ `created_at` khi sort theo `event_time` | Giá trị rải đều trong mọi vùng |
| `set(N)` | Tập giá trị phân biệt, tối đa N (`set(0)` = không giới hạn) | `=`, `IN` | Mỗi vùng chỉ có ít giá trị, như `status` trong dữ liệu theo tenant | Vùng có hơn N giá trị: bản tóm tắt bị bỏ, coi như không có index |
| `bloom_filter([fpr])` | Bloom filter, tỉ lệ false positive mặc định **0,025** | `=`, `IN`, `has()` | Tìm giá trị **hiếm**, như một `trace_id` cụ thể | Giá trị phổ biến, có mặt ở mọi vùng |
| `tokenbf_v1` | Bloom filter của các **từ** (tách theo ký tự không phải chữ/số) | `hasToken`, `LIKE '%từ%'`, `=` | Tìm một từ hiếm trong log | Tìm chuỗi con không trọn từ |
| `ngrambf_v1(n, …)` | Bloom filter của mọi n-gram | `LIKE '%abc%'` | Tìm chuỗi con dài hơn hoặc bằng n | Chuỗi tìm ngắn hơn n; index rất to |
| `text` | Inverted index | Tìm kiếm text | — | **Thử nghiệm** trong 25.8 (`allow_experimental_full_text_index = false`) |

Nguồn: [skipping indexes](https://clickhouse.com/docs/concepts/features/performance/skip-indexes/skipping-indexes). Tỉ lệ 0,025 lấy từ [MergeTreeIndexBloomFilter.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeIndexBloomFilter.cpp).

Bloom filter có thể trả lời "**chắc chắn không có**" (bỏ vùng) hoặc "**có thể có**" (phải đọc). Nó không bao giờ khẳng định "chắc chắn có". Vì vậy nó không dùng được để kiểm tra tồn tại hay chống trùng.

### 2.4 Kiểm chứng

```sql
EXPLAIN indexes = 1
SELECT count() FROM events WHERE trace_id = 'abc123';
-- Đọc dòng Skip: Name: idx_trace, Granules: x/y
-- x giảm mạnh so với PrimaryKey thì index có ích
```

Thêm vào đó, đo `ProfileEvents['SelectedMarks']` của query thật trong `system.query_log`, khi có và khi không có index (`SETTINGS use_skip_indexes = 0`).

**Số đo** ([E7](clickhouse_measurements.md#e7-bloom-filter-gia-tri-hiem-va-gia-tri-pho-bien)): bloom filter trên giá trị chỉ xuất hiện một lần giảm byte đọc khoảng **36 lần** (13 MB so với 480 MB) và thời gian khoảng 3 lần, ngay cả khi dữ liệu nằm trong page cache. Trên giá trị có mặt ở mọi granule thì **không giảm gì**. Index tốn khoảng 5,7% dung lượng bảng. Khi tự đo, tắt `use_query_condition_cache` (bật mặc định): cache này nhớ granule nào thỏa điều kiện, nên lần lặp thứ hai bỏ qua granule mà không cần index, và làm phép so sánh sai.

## 3. Partitioning Strategy

<span id="31-partition-design"></span>
<span id="32-partition-operations"></span>
<span id="33-ttl-data-lifecycle"></span>

**Partition là công cụ quản lý dữ liệu, không phải công cụ tăng tốc chính.** Nó giúp:

- **Xóa theo khối:** `ALTER TABLE events DROP PARTITION 202501` xóa cả tháng gần như tức thì, chỉ gỡ các part ra.
- **Thao tác theo khối:** `DETACH`, `ATTACH`, `MOVE PARTITION`, `REPLACE PARTITION` (thay dữ liệu một tháng bằng bản đã tính lại).
- **Bỏ qua thô:** query có điều kiện trên cột partition sẽ bỏ hẳn partition không khớp.

| Lựa chọn | Hệ quả |
|---|---|
| Theo tháng (`toYYYYMM`) | Mặc định hợp lý cho đa số bảng sự kiện; retention theo tháng |
| Theo ngày | Chỉ khi dữ liệu mỗi ngày rất lớn, hoặc retention tính theo ngày |
| Theo `tenant_id` | Thường **sai**: hàng nghìn partition, mỗi partition ít part có thể merge, dễ vượt ngưỡng too many parts. Sorting key đã giải quyết việc lọc theo tenant |
| Theo cột hay thay đổi (`updated_at`) | Sai với `ReplacingMergeTree`: các version của một entity rơi vào partition khác nhau |

Nguồn: [custom partitioning key](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/custom-partitioning-key).

TTL xóa hoặc chuyển dữ liệu quá hạn qua merge nền, không đúng giây hết hạn. Nếu TTL trùng ranh giới partition thì đặt `ttl_only_drop_parts = 1` để xóa cả part thay vì viết lại part. Chi tiết ở [lifecycle mục 5](clickhouse_lifecycle_internals.md#5-ttl-ieu-kien-het-han-khong-phai-ong-ho-hen-gio).

## 4. Materialized Views – Incremental Aggregation

<span id="41-concept-architecture"></span>
<span id="42-mv-with-aggregatingmergetree"></span>
<span id="43-chained-materialized-views"></span>
<span id="44-mv-caveats"></span>

### Ý tưởng: tính lúc ghi để đọc nhanh

Dashboard đếm request theo service theo giờ, trên 10 tỷ dòng thô. Thay vì scan 10 tỷ dòng mỗi lần mở dashboard, có thể tính sẵn lúc ghi:

```text
INSERT block vào requests ──→ MV chạy SELECT ... GROUP BY trên RIÊNG block đó
                              ──→ ghi state vào bảng đích (AggregatingMergeTree)
Dashboard đọc bảng đích: vài nghìn dòng thay vì 10 tỷ
```

Mẫu SQL đầy đủ (bảng đích, MV, câu đọc dùng `...Merge`) có ở [engines mục 5](clickhouse_engines.md#5-aggregatingmergetree-luu-trang-thai-tong-hop). MV có thể nối tầng: MV thứ hai đọc từ bảng đích của MV thứ nhất. Xem [cascading MV](https://clickhouse.com/docs/guides/developer/cascading-materialized-views).

### Chi phí chuyển đi đâu

| | Query trực tiếp bảng thô | Incremental MV |
|---|---|---|
| Đọc | Scan lớn | Rất nhỏ |
| Ghi | Chỉ bảng thô | Thêm một query mỗi block insert; latency INSERT tăng |
| Lưu trữ | Bảng thô | Thêm bảng đích |
| Linh hoạt | Hỏi gì cũng được | Chỉ hỏi được những chiều đã tính sẵn |
| Khi nguồn sửa/xóa/replay | Luôn phản ánh đúng nguồn | Bảng đích **không tự sửa** ([lifecycle mục 1](clickhouse_lifecycle_internals.md#1-incremental-mv-chi-nhin-thay-block-moi)) |
| Đổi logic | Sửa query | Tạo MV mới + backfill dữ liệu lịch sử |

Ba bẫy chính: (1) MV chỉ thấy block **mới insert**, không thấy dữ liệu có sẵn trước khi tạo MV; (2) merge, mutation hay dedup ở nguồn không truyền sang bảng đích ([lab S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10)); (3) MV có JOIN chỉ chạy khi bảng **bên trái** nhận insert, nên sửa bảng dimension không sửa lịch sử đã tính. Nguồn: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view).

**Refreshable MV** chạy lại toàn bộ query theo lịch (ví dụ mỗi 5 phút) và thay bảng đích. Nó tốn công hơn nhưng luôn khớp với nguồn tại thời điểm chạy. Đây là lựa chọn hợp khi nguồn hay sửa và chấp nhận độ trễ bằng chu kỳ chạy.

## 5. Projections – Alternative Sort Orders

<span id="51-concept"></span>
<span id="52-aggregate-projection"></span>

### Ý tưởng: một bảng, hai thứ tự lưu

Bảng `events` sort theo `(tenant_id, event_time)`. Query điều tra lọc chỉ theo `event_time` thì chậm. Projection lưu **thêm một bản dữ liệu**, sort theo thứ tự khác, **bên trong mỗi part**:

```sql
ALTER TABLE events ADD PROJECTION by_time
(
    SELECT * ORDER BY event_time
);
ALTER TABLE events MATERIALIZE PROJECTION by_time;   -- tính cho part cũ
```

Khi query chạy, optimizer (`optimize_use_projections = true`) tự chọn đọc bảng chính hay projection, tùy cái nào phải đọc ít hơn. Query không cần sửa. Projection cũng có thể là **aggregate**: `SELECT tenant_id, toStartOfHour(event_time), count() GROUP BY ...`. Đây là một MV nhỏ gắn liền với bảng. Nguồn: [projections](https://clickhouse.com/docs/concepts/features/projections/projections).

[Lab S04](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10): projection `by_tenant` được chọn (1/2 granule); bật và tắt projection cho cùng count 2048 và sum 104368.

### Projection hay bảng phụ?

| | Projection | Bảng phụ + MV |
|---|---|---|
| Đồng bộ với bảng chính | Luôn đồng bộ: cùng part, cùng merge, cùng xóa partition | Có thể lệch (MV lỗi, backfill) |
| Query | Không phải sửa; optimizer tự chọn | Phải đọc bảng khác |
| Chi phí ghi và lưu | Gấp khoảng 2 lần nếu `SELECT *` | Tương tự |
| Kiểm soát | Optimizer có thể không chọn | Hoàn toàn chủ động |
| Query có `FINAL` hoặc `SAMPLE` | **Không dùng** projection ([projectionsCommon.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/Optimizations/projectionsCommon.cpp#L46)) | Không bị ràng buộc |
| Tương tác với delete/update | Lightweight DELETE trên bảng có projection **báo lỗi** theo mặc định (`lightweight_mutation_projection_mode = throw`); `ReplacingMergeTree` cần cấu hình `deduplicate_merge_projection_mode` | Không bị ràng buộc |

Hai dòng cuối từ [MergeTreeSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSettings.cpp). Với bảng hay xóa, sửa, hoặc là `ReplacingMergeTree`, bảng phụ thường dễ vận hành hơn.

## 6. Query Profiling & Optimization

### 6.1 Quy trình đo có thể bác bỏ

1. **Ghi lại môi trường:** phiên bản, phần cứng, số dòng và phân bố dữ liệu, settings, số query đồng thời, cache nóng hay lạnh.
2. **Viết giả thuyết kèm số đo bác bỏ được.** Ví dụ: "Đổi key làm `SelectedMarks` giảm ít nhất 10 lần. Nếu không giảm thì giả thuyết pruning sai, dù latency có giảm."
3. **Chỉ đổi một yếu tố mỗi lần.** Giữ một phép kiểm tra kết quả, ví dụ `sum` và `count` giống nhau.
4. **Chạy nhiều lần, báo p50/p95**, đảo thứ tự giữa phương án A và B để cache không ưu ái một bên.
5. **Đo cả chi phí chuyển sang:** latency INSERT, dung lượng, tải merge.

### 6.2 Công cụ

```sql
-- Thuật toán JOIN, thứ tự bước
EXPLAIN PLAN actions = 1 SELECT ...;

-- Query thật: đọc bao nhiêu, RAM bao nhiêu, lỗi gì
SELECT query_id, query_duration_ms, read_rows, read_bytes, memory_usage,
       ProfileEvents['SelectedMarks'] AS marks, exception_code
FROM system.query_log
WHERE type IN ('QueryFinish', 'ExceptionWhileProcessing') AND event_date = today()
ORDER BY event_time DESC LIMIT 20;

-- Bảng có quá nhiều part không
SELECT table, partition_id, count() AS parts, sum(rows) AS rows
FROM system.parts WHERE active
GROUP BY table, partition_id ORDER BY parts DESC LIMIT 10;
```

Nguồn: [query_log](https://clickhouse.com/docs/reference/system-tables/query_log), [parts](https://clickhouse.com/docs/reference/system-tables/parts), [part_log](https://clickhouse.com/docs/reference/system-tables/part_log). Khi part quá nhiều, **đừng tăng `parts_to_throw_insert`**: làm vậy chỉ che giấu việc merge đang tụt lại. Hãy sửa đường ghi ([ingestion](clickhouse_ingestion_formats.md)).

### 6.3 JOIN nặng

Thuật toán JOIN và cách chọn build side nằm ở [query execution mục 4](clickhouse_query_execution.md#4-join). Các cách thường hiệu quả nhất, theo thứ tự: (1) lọc trước khi JOIN để build side nhỏ lại; (2) đặt bảng nhỏ làm build side; (3) thay JOIN dimension bằng **Dictionary** (tra trong RAM, `dictGet`); (4) denormalize cột cần vào bảng fact lúc ghi; (5) chỉ khi build side vẫn lớn hơn RAM mới chuyển sang `grace_hash` hoặc `full_sorting_merge`. Nguồn: [JOIN algorithms](https://clickhouse.com/docs/concepts/features/operations/select/joining-tables).

## 7. Memory & Parallelism Settings

| Setting | Default 25.8 | Nghĩa |
|---|---|---|
| `max_threads` | 0 = theo số nhân CPU | Luồng tối đa cho một giai đoạn của query |
| `max_memory_usage` | 0 = không giới hạn riêng | Vượt thì query lỗi `MEMORY_LIMIT_EXCEEDED`; server vẫn có giới hạn tổng |
| `max_bytes_ratio_before_external_group_by` / `..._sort` | 0,5 | Dùng tới 50% RAM khả dụng thì GROUP BY / ORDER BY spill ra đĩa |
| `max_bytes_in_join` | 0 | Giới hạn hash table của JOIN |

Mô hình RAM toàn node để lập luận:

```text
RAM node ≈ Σ query đang chạy (state GROUP BY + build side JOIN + buffer sort)
          + merge nền + cache (mark, uncompressed, query) + kết nối
```

Mười query mỗi query giới hạn 10 GB trên máy 64 GB thì vẫn có thể OOM khi chúng chạy cùng lúc. Một query nhanh hơn nhờ nhiều luồng có thể làm cả node chậm đi vì tranh CPU và RAM. Với workload nhiều người dùng đồng thời, giới hạn theo user hoặc theo profile (`max_concurrent_queries_for_user`, quota) quan trọng hơn tối ưu từng query. Nguồn: [session settings](https://clickhouse.com/docs/reference/settings/session-settings).

## 8. Bảng chọn công cụ

| Vấn đề | Công cụ đầu tiên | Chi phí chuyển sang | Khi nào chọn cái khác |
|---|---|---|---|
| Query chính lọc theo cột không ở đầu key | Đổi sorting key (tạo bảng mới + migrate) | Migration; query khác có thể chậm đi | Có nhiều query quan trọng ngang nhau, dùng projection |
| Query phụ lọc theo chiều khác | Projection | Gấp khoảng 2 lần ghi và lưu; vướng delete/Replacing | Bảng hay xóa/sửa, dùng bảng phụ |
| Tìm giá trị hiếm (`trace_id`) | `bloom_filter` skip index | Thêm dung lượng, CPU lúc ghi | Tra cứu rất thường xuyên, dùng bảng phụ sort theo `trace_id` |
| Dashboard tổng hợp lặp đi lặp lại | MV + AggregatingMergeTree | Ghi chậm hơn; không tự sửa | Nguồn hay sửa, dùng refreshable MV |
| JOIN dimension | Dictionary | Dữ liệu dimension trễ theo lịch làm mới | Cần đúng theo thời điểm, cần JOIN có điều kiện thời gian |
| `MEMORY_LIMIT_EXCEEDED` ở GROUP BY | Giảm số nhóm, state nhỏ hơn | Có thể mất độ chính xác (`uniq`) | Bắt buộc chính xác: spill |

## 9. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Vẽ hai layout minmax ở mục 2.2, giải thích vì sao cùng dữ liệu mà một layout bỏ được vùng còn layout kia không.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Key ở mục 1, skip index ở mục 2, MV ở mục 4, projection ở mục 5.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** thêm `bloom_filter` cho `user_id` trên bảng sort theo `(tenant_id, event_time)`. Mỗi granule 8.192 dòng có khoảng 3.000 user khác nhau. Query `WHERE user_id = 42` có nhanh hơn không?
2. **Bác bỏ:** "Bloom filter trả 'có' nghĩa là granule chắc chắn chứa dòng cần tìm."
3. **Đổi điều kiện:** bảng có projection `by_time`. Team chạy `DELETE FROM events WHERE tenant_id = 9` để xóa dữ liệu của một khách. Chuyện gì xảy ra?
4. **Thiết kế:** 80% query lọc theo `time`, nhưng 20% query lọc theo `tenant` lại có SLA nghiêm ngặt. So đổi `ORDER BY`, projection và bảng phụ.
5. **Đo đạc:** sau khi thêm index, query nhanh từ 2 giây xuống 0,5 giây. Có đủ để kết luận index có ích không?

??? note "Đối chiếu sau khi tự làm"

    1. **Gần như không.** Với khoảng 3.000 user mỗi granule, `user_id = 42` có thể có mặt ở rất nhiều granule; chưa kể false positive 2,5%. Bloom filter chỉ có ích khi giá trị cần tìm **hiếm**: chỉ xuất hiện trong một phần nhỏ số granule. Kiểm tra trước khi tạo: `SELECT uniqExact(_part, intDiv(_part_offset, 8192)) FROM events WHERE user_id = 42` cho biết xấp xỉ user 42 rải trên bao nhiêu granule (xấp xỉ vì granule có thể ngắn hơn 8.192 dòng; chạy trên mẫu nếu bảng lớn). Nếu `user_id` là chiều tra cứu chính, cần bảng phụ hoặc projection sort theo `user_id`.
    2. **Sai.** Bloom filter chỉ khẳng định được "chắc chắn **không** có". "Có thể có" bao gồm cả false positive (khoảng 2,5% với cấu hình mặc định), nên granule vẫn phải đọc và lọc. Hệ quả: không dùng bloom filter để kiểm tra tồn tại hay chống trùng.
    3. **`DELETE` báo lỗi**, vì mặc định `lightweight_mutation_projection_mode = throw`: lightweight delete không biết cách xóa dòng tương ứng trong projection. Lựa chọn: đặt setting của bảng thành `drop` (bỏ projection, phải materialize lại) hoặc `rebuild` (dựng lại projection, tốn I/O); dùng `ALTER TABLE ... DELETE` (mutation cổ điển, viết lại cả part và projection); hoặc nếu tenant được partition riêng thì `DROP PARTITION`. Với yêu cầu xóa dữ liệu khách hàng (GDPR), còn phải xét backup và replica ([lifecycle mục 4](clickhouse_lifecycle_internals.md#4-lightweight-delete-va-lightweight-update)).
    4. **Đổi ORDER BY sang time trước:** query time nhanh, query tenant chậm, và SLA bị vi phạm. **Giữ tenant-first cộng projection `by_time`:** cả hai nhanh, đổi lại khoảng gấp đôi ghi và lưu; kiểm tra optimizer có chọn projection không (`EXPLAIN`), và xem bảng có xóa hay sửa không (mục 5). **Bảng phụ:** chủ động hoàn toàn, nhưng phải tự bảo đảm hai bảng đồng bộ. Điều kiện đổi quyết định: bảng hay xóa thì dùng bảng phụ; SLA thật ra nằm ở query time thì đảo lại.
    5. **Chưa đủ.** Lần chạy sau có thể nhanh vì cache nóng. Cần: `SelectedMarks` giảm (bằng chứng index loại được vùng); kết quả giống nhau; chạy nhiều lần đảo thứ tự với `use_skip_indexes = 0`; so cả khi cache lạnh; đo chi phí INSERT tăng thêm. Nếu `SelectedMarks` không đổi mà latency giảm thì nguyên nhân khác index.

    **Bước 4.** Viết lại lời giải thích ở Bước 1. Sau đó chọn một query chậm trong dự án của bạn, viết giả thuyết theo mẫu mục 6.1, kèm con số sẽ bác bỏ giả thuyết.

Bài toán thiết kế đầy đủ, có tiêu chí tự đánh giá, nằm ở [tình huống B](clickhouse_reasoning_cases.md).
