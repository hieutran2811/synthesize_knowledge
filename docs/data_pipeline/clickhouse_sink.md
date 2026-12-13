---
title: "Flink → ClickHouse JDBC/HTTP 8123 — flush, retry và dữ liệu đúng"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Đường người dùng xác nhận: JDBC qua HTTP 8123; SQL mẫu là mô hình, chưa xác nhận Flink sink class/JDBC artifact/build server"
source_count: 9
---

# Flink → ClickHouse JDBC/HTTP 8123 — flush, retry và dữ liệu đúng

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Flink](flink_processing.md), [ClickHouse storage](../clickhouse/clickhouse_storage_internals.md).

JDBC là API của driver; HTTP 8123 là đường truyền tới server. Chúng không xác định đầy đủ transaction, delivery guarantee hoặc semantics update/delete. Đầu tiên phải biết sink class và artifact đang thực thi, sau đó lần một batch qua từng mốc.

Đọc sâu hơn tại [sink protocol/storage](sink_protocol_storage.md): ownership của buffer, executeBatch, HTTP response, block/part/merge, atomic scope, ledger và query-visible. Source version được giải thích riêng ở [source order/snapshot](source_order_snapshot.md).

## 1. Đường batch và nơi có thể mất thông tin

```text
Flink record/changelog
  → sink chuyển thành hàng đích theo semantics
  → buffer theo số dòng/byte/thời gian
  → PreparedStatement/addBatch/executeBatch theo implementation
  → ClickHouse JDBC client → HTTP/proxy/LB → server
  → parse/block/partition → part hoặc async buffer rồi flush
  → response được driver đọc/kiểm tra → sink báo thành công
```

Cần tách buffer ở Flink, batching trong driver và async insert trên server. Gom nhỏ ở từng lớp có thể cộng thêm latency; request lớn hoặc fan-out partition có thể tạo nhiều part. Nguồn: [JDBC driver](https://clickhouse.com/docs/integrations/language-clients/java/jdbc), [HTTP](https://clickhouse.com/docs/concepts/features/connect-to-clickhouse/protocols/http), [async inserts](https://clickhouse.com/docs/concepts/features/operations/insert/asyncinserts).

HTTP 200 trong log proxy không đủ chứng minh query thành công: HTTP interface có trường hợp lỗi xuất hiện trong response sau khi header đã gửi. Sink phải dùng driver kiểm tra hoàn tất/exception đúng; timeout có thể để lại kết quả không xác định, không chứng minh server đã rollback.

## 2. Bảo đảm nào có thể kết luận?

| Đường sink | Điều có thể kiểm tra từ hợp đồng | Không suy ra |
|---|---|---|
| Flink `JdbcSink.sink` chuẩn | Tài liệu mô tả at-least-once; phải đúng connector/API/version và settings | Một custom writer dùng JDBC tự có cùng bảo đảm |
| Flink JDBC exactly-once qua XA | Cần API, XA datasource/database và điều kiện connector tương ứng | ClickHouse HTTP tự hỗ trợ vì có JDBC URL |
| Custom sync/async JDBC writer | Phải audit flush/ACK/in-flight/restore và fault tests | Bật checkpoint sẽ recover buffer chưa được quản lý |
| Output versioned/idempotent | Có thể giữ kết quả logic khi retry nếu key/version/delete/query đúng | Không có duplicate vật lý, mọi MV/delta side effect đều an toàn |

[Flink JDBC](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/jdbc/) nêu rõ sink thường và XA. [ClickHouse JDBC](https://clickhouse.com/docs/integrations/language-clients/java/jdbc) mô tả giới hạn transaction của driver; không xây giải pháp dựa trên transaction giả lập của driver cũ hoặc tùy chọn bỏ qua API không hỗ trợ. Phạm vi server insert được phân tích riêng ở [transactional support](https://clickhouse.com/docs/concepts/features/operations/insert/transactions).

Với thông tin hiện có, thiết kế và nghiệm thu theo hướng **có thể replay sau side effect**, chưa công bố exactly-once toàn luồng. Một ClickHouse Kafka Connect sink khác có thể có giao thức riêng; không chuyển bảo đảm của nó sang đường Flink JDBC đang dùng.

## 3. Failure matrix cho checkpoint và HTTP

| Điểm lỗi | Đích có thể đã chứa dữ liệu? | Khi recover cần xét |
|---|---|---|
| Trước gửi batch | Chưa từ lần gửi này | Buffer có nằm trong checkpoint/replay được không? |
| Trong request, client timeout | Có thể chưa, có thể có một phần theo block/partition/đường ghi | Retry/dedup, ID batch và đối soát; không đánh đồng một executeBatch với transaction toàn batch |
| Server ghi xong nhưng ACK mất | Có | Gửi lại phải không làm sai kết quả logic |
| ACK xong, checkpoint chưa complete | Có | Source/state quay về mốc cũ trong khi ClickHouse không quay lại |
| Checkpoint complete khi writer chưa giữ bền in-flight | Có thể chưa | Có cửa sổ mất dữ liệu nếu record cũng không được replay |
| Retry qua replica/node khác | Phụ thuộc topology | Phạm vi dedup/replication/visibility, không chỉ URL giống nhau |

Một batch có thể bị chia lại khi recover, parallelism hoặc driver thay đổi. [Insert deduplication](https://clickhouse.com/docs/concepts/features/operations/insert/deduplicating-inserts-on-retries) có điều kiện/cửa sổ; không thay stable event identity bằng checksum của batch tùy cách đóng gói. Không tái dùng một token cho hai payload khác nhau, và không lấy timestamp hiện tại làm token/version replay.

## 4. Thiết kế current state có version và delete marker

Đây là **DDL mô hình cho entity Orders với khóa số**, không phải bản migration cho schema của bạn. `version UInt64` chỉ chứa ordinal minh họa đã chuẩn hóa, không phải công thức ép SQL Server LSN vào 64 bit. [Source order/snapshot](source_order_snapshot.md) có codec tham chiếu 224/256 bit theo profile và chỉ rõ phần snapshot/adapter/driver cần kiểm chứng; không truncate giá trị đó để vừa DDL mẫu này.

```sql
CREATE TABLE orders_state_example
(
    source_id String,
    table_id String,
    order_id Int64,
    version UInt64,
    is_deleted UInt8,
    tenant_id String,
    amount Decimal(18, 2)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (source_id, table_id, order_id);
```

Không khai báo partition cho mô hình nhỏ này để tránh vô tình chia các version cùng key. Production cần đánh giá kích thước/retention; nếu partition thì cùng entity phải có chiến lược ổn định phù hợp replacement. `tenant_id` có thể đổi nên không đưa vào identity/sorting key của ví dụ. Nếu tenant là phần PK thật, đổi tenant là thay entity và cần xử lý key cũ.

Engine trên chỉ dùng `version`, còn `is_deleted` là cột nghiệp vụ: engine không tự ẩn delete row. Chọn latest trước, sau đó mới lọc delete hoặc thuộc tính có thể thay đổi:

```sql
SELECT source_id, table_id, order_id,
       latest.2 AS tenant_id, latest.3 AS amount
FROM
(
    SELECT source_id, table_id, order_id,
           argMax(tuple(is_deleted, tenant_id, amount), version) AS latest
    FROM orders_state_example
    GROUP BY source_id, table_id, order_id
)
WHERE latest.1 = 0;
```

Tuple giữ các field cùng một version; ties/payload conflict phải bị phát hiện theo hợp đồng. Không lọc `is_deleted=0` hoặc tenant cũ trước phép chọn latest: bạn có thể bỏ marker mới rồi “tìm lại” bản cũ. Có thể dùng SELECT FINAL phù hợp với engine/query nhưng phải đo chi phí và giữ semantics lọc đúng. Nguồn: [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree).

`ReplacingMergeTree(version, is_deleted)` là lựa chọn engine khác với DDL trên; có quy tắc delete/cleanup riêng theo release. Giữ delete fence đủ cho mọi replay/backfill được phép: xóa marker rồi phát lại update cũ có thể hồi sinh dữ liệu. Không bật cleanup để giảm disk mà chưa chứng minh không còn version cũ đến sau.

## 5. Hợp đồng version phải vượt qua những ca nào?

| Ca | Yêu cầu |
|---|---|
| Replay cùng event sau restart | Cùng identity/version/payload, không trở thành “mới hơn” |
| Hai event cùng millisecond/transaction | Vẫn phân biệt và thứ tự đúng theo metadata nguồn |
| Offset mới do Debezium phát lại | Không biến event cũ thành state mới |
| Snapshot gặp live update/delete | Snapshot cũ không được thắng; bootstrap phải có giao thức nguồn |
| Rescale/topic migration | Order còn đúng qua namespace transport hoặc phải đổi kế hoạch cutover |
| SQL Server restore/failover | Phạm vi lịch sử/source epoch được xác định; không trộn lịch sử không so được |
| Delete rồi recreate cùng PK | Recreate mới hợp lệ thắng marker cũ; stale update không thắng delete |

SQL Server LSN không được ép tùy ý vào UInt64; composite order còn phụ thuộc query mode, command ID nếu cần, commit/change/serial và giao thức snapshot. Nếu dùng mapping số thì chứng minh chuẩn hóa, bề rộng, thứ tự, uniqueness và replay stability; nếu cần state để cấp sequence thì sequence cũng phải recover/deterministic với external side effects. Hash không giữ thứ tự. Không tự thiết kế global counter không có giao thức checkpoint rồi coi là đã giải bài toán.

## 6. Chọn cách duy trì dữ liệu và đánh đổi

| Phương án | Phù hợp có điều kiện | Công việc/rủi ro chuyển đi |
|---|---|---|
| Raw immutable changelog + dựng current state | Cần audit/recompute và kiểm tra lineage | Thêm lưu trữ, công việc chọn latest và quản lý retention |
| Versioned full-row snapshots tại đích | Mục tiêu latest với replay-safe identity/order | Query/merge, marker retention và duplicate vật lý |
| Delta/retraction aggregate | Cần số tổng cập nhật rẻ lúc đọc | Replay/order/exactness của delta, state trước và đổi nhóm phải đúng |
| Snapshot aggregate định kỳ | Chấp nhận độ tươi theo chu kỳ | Rebuild/cutover và tải đọc nguồn/đích |

Incremental MV cộng mọi after image vào tổng không tự biết đó là thay thế. Ví dụ 100 → 120 rồi row khác 80: tổng latest là 200, cộng payload là 300; merge source không tự trừ 100 ở target. Làm [tình huống MV/version](../clickhouse/clickhouse_reasoning_cases.md) trước khi tối ưu aggregate. Nguồn trigger: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view).

## 7. Batch, timeout và concurrency theo đường 8123

Pipeline này có mục tiêu **p95 commit SQL Server → query ClickHouse đúng ≤ 10 giây**. Tuổi batch ở sink chỉ là một phần của ngân sách. Dùng [timeline và ngân sách minh họa](operations_recovery.md) để đo capture/queue/state trước khi chọn flush interval; không dành toàn bộ 10 giây cho JDBC hoặc rút ACK sớm để số đo trông nhanh hơn.

Ghi manifest các giới hạn: row/byte batch, flush interval, số writer, driver connections, retries/backoff, connect/read/request timeout, proxy timeout và checkpoint timeout. Cấu hình phải theo API thực tế, không sao một bộ property của connector khác.

Mô hình để dự đoán: dữ liệu tăng theo `writers × byte mỗi buffer`, cộng in-flight và overhead; server part rate còn phụ thuộc block/partition. Batch lớn có thể giảm overhead nhưng tăng tuổi buffer, retry payload, peak RAM và thời gian flush. Nhiều writer có thể tăng throughput đến khi I/O/merge/connection saturate rồi làm p99 xấu đi. Xem [ingestion](../clickhouse/clickhouse_ingestion_formats.md).

Đo từng thay đổi theo cùng workload/key skew. Không chỉ tăng retry: retry cùng lúc có thể tạo storm. Backoff/jitter và giới hạn in-flight giảm áp lực nhưng kéo dài catch-up; phải kiểm tra retention còn đủ. Nếu bật server async insert, kiểm tra chế độ chờ ACK và cả lỗi lúc flush, thay vì chỉ nhìn executeBatch trả nhanh.

## 8. Bằng chứng cần thu từ kết nối thật

Trên cùng user/session settings mà JDBC sử dụng, đọc server version/settings; không lấy kết quả từ tài khoản admin khác rồi suy cho writer:

```sql
SELECT version();
SELECT name, value
FROM system.settings
WHERE name IN ('async_insert', 'wait_for_async_insert', 'insert_quorum');
```

Lưu driver version từ JDBC metadata/dependency manifest, sink class, effective settings và SQL template. URL/log cần loại credential; query ID/batch identity và nguồn topic/partition/offset nên đủ trace. Thu cả SQL exception/server query log; task RUNNING không phải bằng chứng mọi record thành công. Native transaction support, insert atomicity và HTTP protocol là ba hợp đồng khác nhau.

## 9. Bài tập quyết định

Flink restart làm physical row count tăng nhưng latest-state tổng không đổi. Điều gì đã được bảo vệ, điều gì chưa? Thêm một MV cộng amount vào raw table thì có thể sai ở đâu? So giảm checkpoint interval, block dedup và versioned state; mỗi cách chặn được cửa sổ lỗi nào?

??? note "Đối chiếu sau khi tự làm"

    Có thể mới bảo vệ convergence của latest state, chưa chứng minh raw audit unique hay MV/delta không trùng. Checkpoint ngắn có thể giảm vùng replay nhưng không loại cửa sổ ACK-trước-checkpoint; block dedup có điều kiện batch/window; versioned state cần identity/order/query đúng và không sửa mọi side effect khác. Chọn một invariant rồi thiết kế fault test riêng thay vì gắn nhãn exactly-once cho toàn bộ.

Bước tiếp: [operations và recovery](operations_recovery.md).
