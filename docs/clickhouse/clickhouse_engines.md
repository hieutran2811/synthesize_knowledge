---
title: "ClickHouse Table Engines — chọn hợp đồng dữ liệu trước tên engine"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Họ MergeTree self-managed; source v25.8.1.5101-lts; S01/S02 trên 25.8.1.5101; không suy default Cloud"
source_count: 14
---

# ClickHouse Table Engines

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [hợp đồng ghi](clickhouse_write_consistency.md).

Engine quyết định bảng giữ dữ liệu và giải quyết nhiều dòng như thế nào. Hãy chọn nghĩa của kết quả trước: **lịch sử sự kiện**, **trạng thái mới nhất** hay **tổng các đóng góp**. Ba dòng `(id=7, v=1, amount=100)`, `(7,2,120)`, rồi phát lại dòng thứ hai có thể mang ba nghĩa khác nhau. Đây là bài I02, I06–I08, I15; ví dụ không là cam kết hiệu năng.

## 1. MergeTree – Base Engine

Một block đầu vào được chia theo partition, sort rồi tạo part. Đọc chọn các part/range còn có khả năng khớp, sau đó lọc từng dòng; merge nền tổ chức lại các luồng đã sort. [MergeTree reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/mergetree) là nguồn hợp đồng; biểu diễn chi tiết ở [storage](clickhouse_storage_internals.md).

```sql
CREATE TABLE engine_demo
(
    tenant UInt32, id UInt64, ts DateTime('UTC'), amount Decimal(18,2)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (tenant, ts, id);
```

DDL này không từ chối id trùng. Partition phục vụ quản lý/merge, sorting key tổ chức dòng trong mỗi part, primary index thưa hỗ trợ pruning. Không thêm `SAMPLE BY` tùy ý: biểu thức lấy mẫu phải thỏa điều kiện của primary key; không ghép mọi setting/TTL/storage policy vào một ví dụ khi chưa có cấu hình tương ứng.

Vì sao không duy trì một tệp đã sort duy nhất? **Suy luận từ cơ chế:** ghi part riêng tránh chèn liên tục vào giữa vùng cũ, đổi lại reader phải xét nhiều nguồn và merge cần CPU/IO/dung lượng tạm. Cần so với workload ghi nhỏ/cập nhật giao dịch, không suy ClickHouse thay được OLTP.

## 2. ReplacingMergeTree – Deduplication

Replacement chọn một dòng cho **toàn bộ sorting key**, theo version nếu cấu hình. Version là thứ tự nghiệp vụ/nguồn được chứng minh, không mặc nhiên là thời gian nhận. Không có version hoặc version bằng nhau cần đọc quy tắc tie theo release; hệ thống CDC nên phát hiện conflicting payload cùng version thay vì dùng tie để chọn nghiệp vụ. Nguồn: [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree).

```sql
CREATE TABLE current_orders
(tenant UInt32, id UInt64, version UInt64, deleted UInt8, amount Decimal(18,2))
ENGINE = ReplacingMergeTree(version)
ORDER BY (tenant, id);

-- UInt64 trong ví dụ là sequence đã có hợp đồng; không chứa toàn bộ LSN SQL Server.
SELECT tenant, id,
       argMax(tuple(deleted, amount), version) AS latest
FROM current_orders
GROUP BY tenant, id
HAVING latest.1 = 0;
```

Giữ cả row bằng tuple tránh chọn các cột từ những dòng khác nhau do cách xử lý NULL/tie của từng aggregate. Khi dùng `ReplacingMergeTree(version, deleted)`, cần tuân thủ hợp đồng kiểu và tombstone riêng của engine, xem [lifecycle](clickhouse_lifecycle_internals.md). Query trên dùng cột deleted của ứng dụng, lọc **sau** chọn latest.

### 2.1 Concept

```text
INSERT v1 → part A còn v1
INSERT v2 → A và part B còn hai version
SELECT FINAL → hòa giải trên đường đọc, không chờ merge nền
merge phù hợp → part C giữ kết quả theo engine
```

Background merge không có hạn chót 10 giây và không gộp qua partition. Entity đổi partition hoặc đổi sorting key sẽ làm suy luận “một entity → một nhóm replacement” sai. Không đặt thuộc tính mutable như amount vào key chỉ để tăng pruning.

### 2.2 FINAL vs argMax trade-offs

`FINAL` áp dụng semantics engine ở query; `argMax` diễn đạt một mô hình latest theo group/version. Chúng không tự tương đương khi key, partition, filter, tie hoặc delete policy khác nhau. `do_not_merge_across_partitions_select_final` chỉ phù hợp khi phiên bản một entity không băng partition; setting này không sửa được partition thiết kế sai. Benchmark trên release đã pin, không gọi FINAL luôn đơn luồng hay luôn chậm hơn argMax.

Bài [source-order pipeline](../data_pipeline/source_order_snapshot.md) chịu trách nhiệm map LSN/command/serial; không ép xuống UInt64, hash hoặc timestamp cho tiện DDL.

## 3. SummingMergeTree – Pre-aggregation

Giữ các **đóng góp cộng được**. Hai block `(A,100)` và `(A,120)` biểu diễn tổng 220, không phải update 100 thành 120. Reader vẫn `GROUP BY key` + `sum` vì có thể còn nhiều part. Các cột không thuộc key và không được tổng hợp không phải nơi lưu “latest”; giá trị giữ lại không được bảo đảm là dòng đầu theo nghiệp vụ. Nguồn: [SummingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/summingmergetree).

Với cập nhật 100 → 120, delta đúng là -100,+120 **nếu** pipeline có old state chính xác và không nhân delta khi replay. Chọn số có dấu/decimal phù hợp; UInt không biểu diễn được đóng góp âm. Engine không tạo giao thức chống replay cho producer.

## 4. AggregatingMergeTree – Custom Aggregation

### 4.1 Concept

Thay vì giá trị cuối, `AggregateFunction` giữ state có thể merge: ví dụ average cần tổng và số lượng. Mỗi insert block tạo state; nền có thể merge state cùng key; reader dùng hàm `...Merge` để kết hợp các state còn lại. Kiểu/hàm/tham số phải tương thích; không tái dùng state của hàm khác. Nguồn: [AggregatingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/aggregatingmergetree), [functions](clickhouse_functions.md).

### 4.2 SimpleAggregateFunction – Lighter Weight

Một số phép như sum/min/max có thể kết hợp giá trị kết quả trung gian bằng chính phép đó. `SimpleAggregateFunction` dùng tính chất này, không phải “mọi aggregate đều lưu final là đủ”. Average không thuộc nhóm đơn giản: trung bình của hai trung bình làm mất trọng số. Khi nhiều part còn tồn tại, query vẫn phải tổng hợp thích hợp. Nguồn: [SimpleAggregateFunction](https://clickhouse.com/docs/reference/data-types/simpleaggregatefunction).

## 5. CollapsingMergeTree & VersionedCollapsingMergeTree

### 5.1 CollapsingMergeTree

Ứng dụng gửi state `+1` và bản cancel `-1` tương ứng; đọc theo signed contributions khi hợp đồng dữ liệu cho phép. Dữ liệu đến không đúng giao thức, thiếu cancel hoặc replay một dấu có thể sai tổng. Đây không phải DELETE có transaction tự suy ra row cũ. Nguồn: [CollapsingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/collapsingmergetree).

### 5.2 VersionedCollapsingMergeTree

Thêm version để ghép cặp cancel/state theo version, hỗ trợ các thứ tự đến khác nhau theo hợp đồng engine. Nó không tự khiến mọi chuỗi tùy ý hoặc duplicate delta trở nên đúng. Khi cập nhật v1 sang v2, cancel phải trỏ **v1**, không gán v2 cho cả hai rồi mong engine hiểu. Nguồn: [VersionedCollapsingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/versionedcollapsingmergetree).

## 6. Log Engines – Lightweight Tables

TinyLog/Log/StripeLog có layout, khả năng đọc song song và ràng buộc đồng thời riêng, không có đầy đủ cơ chế MergeTree. Không dùng một ngưỡng “tối đa 1 triệu dòng” hoặc câu “StripeLog hỗ trợ concurrent writer tốt hơn” không nguồn để chọn. Đọc [Log family](https://clickhouse.com/docs/reference/engines/table-engines/log-family) theo workload; các file ví dụ của topic dùng MergeTree để giữ cùng mô hình quan sát.

## 7. Integration Engines

<span id="71-kafka-engine"></span>
<span id="72-s3-engine"></span>
<span id="73-postgresql-engine"></span>
<span id="74-jdbc-mysql-engine"></span>


| Engine/đường đọc | Ai giữ dữ liệu/tiến độ | Rủi ro cần kiểm tra |
|---|---|---|
| Kafka | Kafka log + consumer group; MV chuyển block sang bảng đích | ACK/offset khác tác dụng ghi, replay và malformed record; không bỏ message lỗi ngầm |
| S3/S3 function | Object store và snapshot/listing của đường đọc | Quyền, object mutation/schema, chi phí request; external read khác S3 disk MergeTree |
| PostgreSQL/MySQL | Server ngoài, adapter/connection của engine | Kiểu, isolation, tải lên nguồn; không phải một transaction chung |
| JDBC engine/bridge | ClickHouse chủ động gọi DB ngoài qua bridge | Khác chiều **Flink dùng JDBC gửi HTTP 8123 vào ClickHouse** |

Nguồn canonical: [integration engines](https://clickhouse.com/docs/reference/engines/table-engines/integrations), [Kafka](https://clickhouse.com/docs/reference/engines/table-engines/integrations/kafka), [S3](https://clickhouse.com/docs/reference/engines/table-engines/integrations/s3), [PostgreSQL](https://clickhouse.com/docs/reference/engines/table-engines/integrations/postgresql). Adapter cụ thể cần manifest/test riêng; không ghép cột MV với một bảng đích khác schema. Tích hợp người dùng nằm trong [pipeline](../data_pipeline/roadmap.md).

## 8. Special Engines

<span id="81-dictionary-engine"></span>
<span id="82-buffer-engine"></span>
<span id="83-null-engine"></span>


Dictionary dùng layout tra cứu và lịch refresh; reload không là snapshot transaction xuyên nguồn. Buffer nhận RAM rồi flush nên phải xét mất buffer/ACK; không mặc định nó thay async insert an toàn. Null bỏ dữ liệu ở bảng nguồn nhưng MV có thể giữ kết quả; không dùng làm nguồn replay. Memory giữ trong RAM, Distributed route/queue chứ không tự replicate local table. Nguồn: [special engines](https://clickhouse.com/docs/reference/engines/table-engines/special), [dictionaries](https://clickhouse.com/docs/concepts/dictionaries).

## 9. So sánh & Trade-offs

| Mục tiêu | Phương án | Công việc chuyển đi |
|---|---|---|
| Lưu lịch sử immutable | MergeTree, identity sự kiện | Replay có thể nhân lịch sử nếu thiếu giao thức dedup |
| Trạng thái hiện tại | Replacement/query latest | Tăng hòa giải khi đọc; cần version/key/delete đúng |
| Tổng delta | Summing/Aggregating | Chuyển tính sang ghi; replay/retraction phải đúng |
| Truy vấn chiều mới nhất | Dictionary/JOIN/denormalize | Freshness và semantics lịch sử khác nhau |

Tình huống quyết định và lab có assertions: [MV/version](labs/02_mv_versions.sql), [lifecycle](clickhouse_lifecycle_internals.md), [design cases](clickhouse_reasoning_cases.md). S01/S02 đã chạy trên 25.8.1.5101: plain/FINAL và MV không retract đúng dự đoán; [lab tổng](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) lưu output. Không coi các fixture đó là đã thử mọi engine/DDL trong bài.

## 10. Tự giảng và phản ví dụ

Đóng bài, giải thích ba dòng id=7 ở đầu bài cho người chỉ biết bảng tính. Nếu vướng “latest”, đọc mục 2; vướng “sum/state”, đọc mục 3–4. Dự đoán rồi mới mở đối chiếu:

1. Replay v2 thêm một lần: tổng payload, latest và delta có cùng kết quả không?
2. Bác bỏ “ReplacingMergeTree tự undo tổng mà MV đã cộng”.
3. Đổi partition của v2; background merge có sửa nhóm bị tách không?

??? note "Đối chiếu sau khi tự làm"

    Payload có thể cộng thêm 120, latest vẫn 120 nếu hợp đồng version/key đúng, delta chỉ đúng khi chống lặp. MV incremental xử lý block insert, không tự retract theo merge nguồn. Hai partition không được merge cùng nhau; đổi query/key/partition phải được thiết kế và đối soát. Viết lại lời giải thích, rồi thêm delete và stale replay để kiểm tra mô hình.
