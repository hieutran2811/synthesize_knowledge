---
title: "Sink protocol và storage — từ executeBatch tới part và query-visible"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Flink JDBC → ClickHouse HTTP 8123; phân tích MergeTree self-managed, implementation/driver cụ thể cần manifest"
source_count: 14
---

# Sink protocol và storage — từ executeBatch tới part và query-visible

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [hợp đồng sink](clickhouse_sink.md), [Flink recovery](flink_runtime_recovery.md).

Bài này nối code gửi batch với công việc storage. Đầu ra cần đạt: chỉ ra mỗi buffer nằm đâu, mốc ACK xác nhận gì, tại sao retry khó, và cách dữ liệu vật lý trở thành kết quả latest/aggregate đúng trong p95 10 giây.

## 1. Mỗi lớp giữ gì và ai thu hồi?

| Lớp | Dữ liệu/state tạm | Khi nào có thể coi đã chuyển giao? |
|---|---|---|
| Flink operator | Record, keyed state và source progress | Theo giao thức operator/checkpoint |
| Sink writer | Batch/in-flight và metadata retry | Theo flush/ACK hoặc recoverable state của writer |
| JDBC client | Bound values, serialized payload, connection/request state | Khi driver hoàn tất theo API và kiểm tra response |
| HTTP/proxy | Byte đang truyền/buffer/connection | Không thay hợp đồng commit server |
| ClickHouse insert | Parse/block/sort/part hoặc async buffer | Theo chế độ insert và durability/replication |
| Query/read model | Phiên bản dữ liệu và các state aggregate | Khi query đúng đã phản ánh theo visibility contract |

Không giải phóng ownership chỉ vì dữ liệu đã được copy sang một memory buffer khác. Nếu buffer không recover mà checkpoint đã bỏ quyền replay, đó là khoảng trống có thể mất dữ liệu.

## 2. `addBatch` không phải một transaction xuyên database

Driver nhận SQL/parameters rồi chọn cách thực thi theo implementation. Một executeBatch có thể thành request/block khác nhau; prepared statement không buộc server gói mọi hàng/partition/shard thành một giao dịch. Đọc [ClickHouse JDBC](https://clickhouse.com/docs/integrations/language-clients/java/jdbc) và [insert atomicity cases](https://clickhouse.com/docs/concepts/features/operations/insert/transactions).

Vì vậy cần tách ba câu hỏi:

1. Server có áp dụng toàn bộ đơn vị ghi đang xét không?
2. Client có biết chắc kết quả đơn vị đó không?
3. Checkpoint/state khôi phục có cùng mốc với side effect không?

Atomic ở một phạm vi không giải câu hỏi 2 nếu mất ACK, và không tự giải câu hỏi 3 nếu checkpoint chưa complete.

## 3. HTTP request, response và timeout

```text
Bind parameters → serialize → connect/send
  → server nhận/parse/xử lý → response headers/body
  → driver đọc hết kết quả/lỗi → sink xử lý success/failure
```

Một exception socket/read timeout chỉ cho biết client chưa có kết quả tin cậy. Server có thể đã ghi, vẫn đang xử lý hoặc bị dừng tùy đường lỗi; đóng connection không tự chứng minh rollback. HTTP header 200 cũng không đủ trong mọi trường hợp vì lỗi có thể xuất hiện khi body đã bắt đầu trả. Chi tiết: [HTTP interface](https://clickhouse.com/docs/concepts/features/connect-to-clickhouse/protocols/http).

Đặt query/batch ID để trace, nhưng ID không tự là khóa idempotency hay transaction token. Proxy timeout, driver timeout và server query timeout cần được ghi riêng; timeout ngắn hơn có thể phát hiện sớm nhưng tăng unknown outcomes/retry. Retry ngay ở nhiều writer có thể tạo storm; backoff có giới hạn lại tiêu freshness/catch-up budget.

## 4. Async insert là thêm một lớp queue

Với server async insert, nhiều request tương thích có thể được buffer rồi flush theo chính sách. Chế độ chờ quyết định ACK ở buffer hay sau flush. Buffer có thể phân theo node/shape/settings; đổi routing có thể đổi cách gom. Xem [async inserts](https://clickhouse.com/docs/concepts/features/operations/insert/asyncinserts).

Suy luận cần kiểm tra: client batch age 2 giây cộng server wait 2 giây chưa phải tất cả latency, còn capture/Kafka/Flink/query. ACK sớm có thể làm benchmark client đẹp hơn nhưng không chứng minh dữ liệu đã query-visible hoặc bền trong mô hình lỗi đã chọn. Đo đủ timeline, không chỉ thời gian method trả về.

## 5. Từ block tới sorted part

Trong mô hình MergeTree, dữ liệu đầu vào được xử lý theo block, tách theo partition, tổ chức thứ tự và tạo dữ liệu cột/metadata của part. Một request có thể sinh nhiều part; server buffer có thể gom nhiều request trước bước đó. [Table parts](https://clickhouse.com/docs/concepts/core-concepts/parts) là nguồn mô hình.

```text
Hàng → block → nhóm partition → sort theo key
    → stream cột/codec + primary index/marks/checksums
    → part mới được công bố trong tập đọc
```

Các đơn vị này khác nhau: request là đơn vị giao tiếp; block là đơn vị xử lý; part là tập dữ liệu storage; partition là nhóm quản lý/merge. Đổi một đơn vị không bảo đảm các đơn vị khác tăng/giảm theo đúng tỷ lệ.

Mô hình để suy nghĩ, không phải công thức storage chính xác:

```text
Chi phí ghi ≈ parse/convert + sort/compress + write + metadata
Chi phí nền ≈ dữ liệu đọc/ghi lại do merge và tác vụ khác
```

Batch giúp phân bổ overhead nhưng tăng RAM/tuổi buffer. Partition fan-out có thể làm một batch vẫn sinh nhiều part; key skew và payload lớn làm rows/batch không đủ mô tả chi phí.

## 6. Merge, read amplification và write amplification

Merge đọc các part được chọn trong cùng partition, tạo kết quả mới theo engine rồi thu hồi part cũ khi đủ điều kiện. Nguồn/đích có thể cùng tồn tại tạm thời. [Part merges](https://clickhouse.com/docs/concepts/core-concepts/merges) giúp giải thích dung lượng và công việc nền.

**Write amplification** là lượng công việc ghi lại so với dữ liệu mới; **read amplification** ở đây là công việc đọc/metadata/ứng viên vượt phần kết quả cần thiết. Ít part lớn có thể giảm overhead đọc, nhưng merge chính nó dùng I/O/CPU; đẩy merge quá mạnh có thể cạnh tranh query/ingest. Không chọn “càng nhiều background thread càng tốt” nếu I/O là nút thắt.

## 7. Replacement lúc đọc khác cleanup vật lý

Với versioned entity, việc chọn bản hiệu lực theo key/version là semantics query/engine; background replacement không có deadline nghiệp vụ thay cho nó. `SELECT FINAL`, aggregate chọn latest và `OPTIMIZE FINAL` không cùng thao tác. Xem [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree).

Để đáp ứng p95 ≤ 10 giây, hợp đồng query phải đúng ngay khi version cần thiết khả dụng theo đường đọc, thay vì chờ tất cả part được merge thành một. Cái giá có thể là chi phí reconciliation ở read path; giảm chi phí đó cần đo layout/query/mô hình dữ liệu, không bỏ semantics đúng.

## 8. Vì sao một bảng “processed batch IDs” chưa tự tạo exactly-once?

Giả sử sink ghi data và sau đó ghi ledger đã xử lý batch B. Nếu không có transaction chung:

| Thứ tự | Cửa sổ lỗi |
|---|---|
| Data trước, ledger sau | Data đã có nhưng ledger chưa có → retry có thể ghi data lần nữa |
| Ledger trước, data sau | Ledger báo xong nhưng data chưa có → retry bỏ qua và mất output |

Đổi thứ tự không loại bỏ cửa sổ. Cần một giao thức transactional/idempotent hỗ trợ cả hai tác dụng hoặc thiết kế output có thể ghi lặp mà vẫn đúng. Đây là lập luận về hai side effect, không phủ nhận các connector có protocol riêng đã được chứng minh.

Tương tự, “lưu Kafka offset vào ClickHouse sau mỗi batch” chỉ có ích nếu định nghĩa được atomic scope, state restore và routing/repartition. Không sao một protocol của Kafka Connect sink sang Flink JDBC mà thiếu implementation tương ứng.

## 9. Insert dedup và stable batch

[Deduplication on retries](https://clickhouse.com/docs/concepts/features/operations/insert/deduplicating-inserts-on-retries) có giới hạn engine/settings/window và cách chia block. Nếu replay đóng gói lại cùng event thành batch khác sau rescale, điều kiện idempotency theo batch cũ có thể không còn giữ.

So hai thiết kế:

- **Stable batch protocol:** giữ identity, contents, boundary và tiến độ recover đúng; thêm trạng thái/giao thức, phải chứng minh khi rescale/timeout.
- **Per-entity versioned state:** cùng event có thể nằm trong batch khác nhưng latest query hội tụ nếu identity/order/delete đúng; không bảo vệ mặc định audit uniqueness hay MV/delta phụ.

Không dùng một token mới cho mỗi retry rồi mong chống trùng; không tái dùng token cũ cho payload khác. Marker/dedup window phải bao phủ replay được phép hoặc có kế hoạch rebuild ngoài phạm vi đó.

## 10. Multi-shard và replica mở rộng failure surface

Ghi vào local table, qua Distributed table, hoặc qua LB route replica khác có các lớp queue/ACK riêng. Query cũng có thể đọc node khác với node nhận insert. Quorum/replication/query visibility phải được xét trong đúng topology; một lần JDBC success không tự chứng minh mọi đường đọc hoặc nhiều shard cập nhật atomically.

Đọc [Distributed engine](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed), [replication](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication) và kiểm kê actual endpoint. Không mặc định user đang dùng cluster chỉ vì endpoint đi qua proxy.

## 11. MV và aggregate là side effect riêng

Incremental MV xử lý dữ liệu insert theo cơ chế trigger, không chạy lại mọi phép tổng hợp khi source thay version ở background merge. [Incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view) mô tả điểm này.

Latest state hội tụ 120 không chứng minh target MV đã bỏ đóng góp cũ 100. Các lựa chọn là query latest rồi aggregate, output aggregate state/snapshot có version riêng, delta có protocol đúng hoặc rebuild/refresh phù hợp freshness. Bảo đảm từng sản phẩm dữ liệu phải được test riêng.

## 12. Đọc source code để kiểm tra đường giả thuyết

Các điểm tìm symbol cho một source walkthrough: [InterpreterInsertQuery](https://github.com/ClickHouse/ClickHouse/blob/master/src/Interpreters/InterpreterInsertQuery.cpp), [MergeTreeDataWriter](https://github.com/ClickHouse/ClickHouse/blob/master/src/Storages/MergeTree/MergeTreeDataWriter.cpp), [ReplacingSortedAlgorithm](https://github.com/ClickHouse/ClickHouse/blob/master/src/Processors/Merges/Algorithms/ReplacingSortedAlgorithm.cpp). Link `master` phải chuyển sang tag/commit ứng với server trước khi ghi kết luận runtime.

Nhiệm vụ: tìm nơi data được chia/sort, nơi tạo part và nơi engine chọn version; nối từng điểm với một query/system-table observation. Không coi đọc tên class là đã trace một INSERT hoàn chỉnh. Batch này có hướng dẫn đọc và nguồn, chưa build/debug server của user.

## 13. Feynman và phân tích giải pháp

Đóng bài rồi giải thích ba câu “đã bind”, “đã ACK”, “query đúng” bằng cùng batch. Bác bỏ “thêm bảng ledger sau insert loại được mọi duplicate”. Dự đoán khi giảm timeout từ 30 xuống 5 giây mà server xử lý mất 8 giây trong ví dụ giả lập: client latency nhìn thấy, retry load và dữ liệu có thể đổi thế nào?

??? note "Đối chiếu sau khi tự làm"

    Ba mốc bảo vệ ba phần trách nhiệm khác nhau. Ledger không transactional còn cửa sổ giữa data và ledger. Timeout thấp có thể làm client báo lỗi trước khi server xong, tăng unknown outcomes và retry; không đồng nghĩa thời gian xử lý thực sự giảm. Muốn p95 end-to-end ≤ 10 giây phải giảm công việc/chờ phù hợp và kiểm chứng query-visible, không chỉ làm method trả lỗi sớm. Viết lại phương án và tiêu chí đúng dữ liệu trước khi thử.

Bước tiếp: [schema và state evolution](schema_state_evolution.md).
