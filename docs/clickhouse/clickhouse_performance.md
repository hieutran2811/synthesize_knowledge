---
title: "ClickHouse performance — pruning, JOIN và mô hình chi phí"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "MergeTree self-managed và baseline 25.8; planner/algorithms cần xác nhận EXPLAIN; không có benchmark production"
source_count: 11
---

# ClickHouse Performance Optimization

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [query execution](clickhouse_query_execution.md).

Bài I04, I06, I10, I13 trả lời “công việc nào đang tốn tài nguyên và đổi layout sẽ chuyển chi phí sang đâu?”. **Pruning** là loại vùng chắc chắn không cần trước khi đọc/lọc row; **spill** là đưa công việc/trạng thái trung gian ra đĩa để giảm áp lực RAM. Không coi thêm index/thread là câu trả lời mặc định cho query chậm.

## 1. Primary Index – Sparse Index Mechanics

### 1.1 Cơ chế Sparse Index

Ví dụ sort theo `(tenant,time)`: granule G0 chỉ tenant 1, G1 ranh giới 1/2, G2 tenant 2. Filter tenant 2 có thể bỏ G0 nhưng vẫn đọc/lọc G1. Index thưa chọn ứng viên, không trả đúng từng row. `read_rows`, granules chọn và byte nén vật lý là các đại lượng khác nhau; trace mark/block tại [storage](clickhouse_storage_internals.md).

### 1.2 Primary Key Design Rules

Chọn tiền tố theo tổ hợp filter và order thật; sau đó xét cardinality, phân bố, độ rộng key và chi phí insert/merge. “Cardinality thấp trước” không là định lý tối ưu mọi workload. Lọc chỉ theo time trong bảng tenant-first có thể phải xét nhiều vùng; query hiếm nhưng bắt buộc có latency thấp có thể cần projection/bảng phụ. Nguồn: [choosing a primary key](https://clickhouse.com/docs/best-practices/choosing-a-primary-key).

### 1.3 Primary Key vs Sorting Key

Sorting key quyết định layout; primary key thưa có thể là prefix riêng theo hợp đồng MergeTree. Thêm cột vào key tăng độ rộng index/sort và có thể đổi identity replacement. Với latest state, invariant entity/key phải được bảo vệ trước mục tiêu pruning. Không tuning layout mà chỉ kiểm tra latency, bỏ qua kết quả dữ liệu.

## 2. Skip Indexes – Secondary Indexes

Skip index lưu tóm tắt của một vùng, dùng để kết luận vùng **không thể** khớp predicate. Nó không là B-tree tra từng row. Chỉ hữu ích khi predicate được hỗ trợ và tóm tắt loại được đủ vùng so với chi phí đọc index. Nguồn: [skipping indexes](https://clickhouse.com/docs/concepts/features/performance/skip-indexes/skipping-indexes).

### 2.1 Concept

```text
Vùng A: value=[1,2,3,4], min=1 max=4
Vùng B: value=[100,101,102,103], min=100 max=103
Filter value=50 → bỏ cả hai vùng
Đổi A=[1,101,2,102], B=[3,103,4,104] → min/max không loại được vùng cho 50
```

Cùng số giá trị nhưng tương quan giữa value và sorting key khác làm index hiệu quả khác. Điều này giải thích vì sao benchmark dữ liệu sort thuận lợi có thể gây kỳ vọng sai trên dữ liệu shuffled.

### 2.2 minmax Index

Giữ min/max để thử giao với điều kiện. Rẻ khi giá trị trong mỗi vùng có range hẹp, kém khi mọi vùng đều phủ gần toàn miền. Không giúp equality chọn đúng row nếu còn nhiều ứng viên.

### 2.3 set Index

Giữ tập giá trị phân biệt của vùng theo cấu hình. Khi vượt giới hạn `set(N)`, tóm tắt có thể không dùng để bỏ vùng; không được “giữ tùy ý N giá trị rồi loại những giá trị không lưu”, vì sẽ tạo false negative. Thử low/high local cardinality riêng.

### 2.4 bloom_filter Index

Kiểm tra membership xấp xỉ: negative có thể loại vùng theo hợp đồng, positive có thể là false positive nên vẫn phải đọc/lọc. Tăng dung lượng hash/filter đổi storage/insert CPU lấy xác suất false positive thấp hơn. Bloom không xác nhận row tồn tại, không giải quyết unique/dedup/version.

### 2.5 tokenbf_v1 & ngrambf_v1

Token/n-gram tóm tắt biểu diễn text và chỉ tương thích các predicate/kiểu được engine hỗ trợ. Chuỗi quá ngắn, tokenizer/ngram hoặc predicate khác có thể không dùng index. Không khẳng định mọi LIKE/regex đều được tăng tốc; kiểm tra EXPLAIN và index materialization trên release. Loại index mới hơn baseline cần profile riêng.

Với index thêm sau khi đã có dữ liệu, `ADD INDEX` và `MATERIALIZE INDEX` là hai việc khác nhau; materialize có công việc nền/IO và cần theo dõi mutation. Lab [04](labs/04_indexes_joins.sql) đã chạy trên 25.8.1.5101: minmax correlated chọn 1/128 granule, shuffled 128/128; projection `by_tenant` được chọn và on/off trả cùng kết quả. [Output và giới hạn](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) không chứng minh benchmark latency, spill hay mọi optimizer feature.

## 3. Partitioning Strategy

<span id="31-partition-design"></span>
<span id="32-partition-operations"></span>
<span id="33-ttl-data-lifecycle"></span>


Partition là ranh giới quản lý dữ liệu/merge; chọn từ lifetime/retention và các thao tác vận hành. Partition quá vụn tăng part/metadata và giới hạn khả năng gộp; không cần partition theo mọi tenant chỉ để lọc tenant. `DROP PARTITION` loại một phạm vi dữ liệu, không giống DELETE điều kiện tùy ý. Nguồn: [custom partitioning key](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/custom-partitioning-key).

TTL chạy qua lifecycle/background work chứ không là timer xóa chính xác từng row ngay deadline. Nếu correctness yêu cầu không trả row hết hạn tại query-time, cần hợp đồng đọc thích hợp, không chỉ TTL. Bài [lifecycle](clickhouse_lifecycle_internals.md) là canonical.

## 4. Materialized Views – Incremental Aggregation

<span id="41-concept-architecture"></span>
<span id="42-mv-with-aggregatingmergetree"></span>
<span id="43-chained-materialized-views"></span>
<span id="44-mv-caveats"></span>


MV incremental chuyển công việc từ query sang insert block; nó không giữ một query toàn cục tự cập nhật sau mọi thay đổi nguồn. Backfill, join-side refresh, replay và source mutation có thể làm target lệch. AggregatingMergeTree tối ưu cách kết hợp state, không tự cung cấp retraction. Nguồn: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view), phân tích trạng thái ở [lifecycle](clickhouse_lifecycle_internals.md).

So với query trực tiếp: đọc raw giữ linh hoạt và một nguồn đối soát; MV giảm công việc query nhưng tăng insert latency/storage/rebuild. Với latest CDC, không cộng payload rồi hy vọng source replacement sửa target; lab [02](labs/02_mv_versions.sql) là phản ví dụ.

## 5. Projections – Alternative Sort Orders

<span id="51-concept"></span>
<span id="52-aggregate-projection"></span>


Projection là biểu diễn phụ gắn với dữ liệu bảng, có thể lưu order/aggregate khác để optimizer lựa chọn. Nó tốn thêm ghi/lưu/duy trì; optimizer có thể không chọn vì predicate/cột/coverage/cost hoặc feature compatibility. Projection không tự thay thế MV target tùy ý. Nguồn: [projections](https://clickhouse.com/docs/concepts/features/projections/projections).

Phân biệt projection mới trên insert mới và materialize dữ liệu cũ. Khả năng tương tác với delete/mutation/dedup, `_part_offset` và điều kiện planner đổi theo release: bài dùng projection full-row cơ bản, không gán hành vi online hiện tại cho mọi 25.8 deployment. So phương án projection với bảng thứ hai do pipeline ghi: một bên gắn storage lifecycle, bên kia tăng quyền sở hữu/failure protocol ngoài bảng.

Lab 04 tạo order khác, so khi bật/tắt `optimize_use_projections` và đọc EXPLAIN. Bất biến cần giữ là đáp án giống nhau; “projection được chọn” là quan sát phải lưu, không sửa output giả để khớp kỳ vọng.

## 6. Query Profiling & Optimization

### 6.1 EXPLAIN

Plan cho biết công việc dự kiến, pipeline cho biết các processor/lane; cả hai không đo latency. Xem [EXPLAIN](https://clickhouse.com/docs/reference/statements/explain). Với JOIN, chọn strictness/grain trước algorithm.

| Algorithm | Mô hình | Chi phí và điều kiện |
|---|---|---|
| Hash / parallel hash | Build cấu trúc từ một phía, probe phía kia | RAM cho key/row/overhead; skew và duplicate key làm nở kết quả |
| Grace hash | Phân vùng và xử lý từng vùng, dùng đĩa khi cần | Giảm áp lực RAM, tăng temporary IO và passes |
| Full sorting merge | Sort hoặc tận dụng order rồi merge | Có thể tiết kiệm sort nếu order phù hợp; cần kiểm tra plan |
| Partial merge | Chiến lược sort/merge theo nhóm dữ liệu | Chấp nhận tập JOIN/strictness và cost riêng |
| Direct | Lookup từ nguồn key/value thích hợp | Phải chấp nhận semantics/strictness và freshness của lookup |

Nguồn: [JOIN execution/algorithms](https://clickhouse.com/docs/concepts/features/operations/select/joining-tables). `auto` không hứa luôn chọn tối ưu hoặc fallback được cho mọi semantics. Bài [query](clickhouse_query_execution.md) chịu trách nhiệm GLOBAL/shuffle/aggregate pipeline.

### 6.2 system.query_log

```sql
SELECT query_id, read_rows, read_bytes, memory_usage, query_duration_ms, exception_code
FROM system.query_log
WHERE type IN ('QueryFinish', 'ExceptionWhileProcessing')
ORDER BY event_time DESC LIMIT 20;
```

Cần quyền/logging, query ID và cửa sổ rõ; bản ghi finish thành công không chứa mọi query timeout/lỗi nếu bạn chỉ lọc QueryFinish. `read_bytes` không là byte device vật lý; dùng metric IO/profiling thích hợp. Nguồn: [query_log](https://clickhouse.com/docs/reference/system-tables/query_log).

### 6.3 system.parts & system.part_log

Parts quan sát current storage; part_log ghi lifecycle khi được bật. Nhiều active part có thể do ghi vụn, partition vụn hoặc merge thiếu tài nguyên; cùng triệu chứng cần phân biệt insert rate, merge IO/queue và free disk. Không tăng giới hạn “too many parts” để che merge debt. Nguồn: [parts](https://clickhouse.com/docs/reference/system-tables/parts), [part_log](https://clickhouse.com/docs/reference/system-tables/part_log).

### 6.4 Performance Optimization Checklist

Ghi schema/query/data distribution/build/settings/hardware/concurrency/cache và output đúng trước. Thay một yếu tố mỗi lần, giữ phép đối soát và đảo thứ tự đo khi cache ảnh hưởng. Báo distribution/p95 của workload xác định; số nhanh nhất một lần không là SLO. Chọn metric bác bỏ: granules không giảm thì giả thuyết pruning chưa được chứng minh, dù lần query đó nhanh hơn do cache.

## 7. Memory & Parallelism Settings

Giới hạn query memory, thresholds spill và `max_threads` phải xét toàn node cùng background/concurrent work. Spill đổi RAM lấy IO/disk, không bảo đảm query luôn hoàn thành nếu disk đầy. Nhiều thread có thể tăng state cục bộ/overhead và contention; tăng throughput từng query có thể giảm throughput cả node. Nguồn: [session settings](https://clickhouse.com/docs/reference/settings/session-settings).

Mô hình để dự đoán, không cấp phát chính xác: RAM ≈ số group × state/group + JOIN build + sort buffers + overhead; nhu cầu toàn node còn có merge/cache/connection. Có 10 query cùng limit không có nghĩa hệ thống đã dự trù đủ RAM cho cả 10.

## 8. Tự giảng và quyết định

Tự vẽ hai layout minmax ở mục 2; đọc lại mục đó nếu chưa giải thích được vì sao cùng dữ liệu mà skip khác. Dự đoán thêm index cho cột shuffled; bác bỏ “bloom positive xác nhận có row”; biến thể tăng concurrent JOIN khi RAM node giữ nguyên.

??? note "Đối chiếu sau khi tự làm"

    Minmax cần range hẹp theo vùng; shuffled có thể không giảm ranges dù index tồn tại. Bloom có false positive, query vẫn lọc chính xác. Concurrency tăng tổng build/sort/state và contention, nên cần so giảm concurrency/thu gọn build/projection/spill thay vì chỉ nâng limit. Viết lại chuỗi nguyên nhân rồi tự đổi một ràng buộc về freshness hoặc disk.

Tình huống mới: query time-filter phổ biến và tenant-filter ít nhưng bắt buộc nhanh. So đổi ORDER BY, projection và bảng phụ; nêu insert/merge/storage tăng, cách kiểm tra planner lẫn kết quả và điều kiện quay lại. [Design cases](clickhouse_reasoning_cases.md) có tiêu chí tự đánh giá.
