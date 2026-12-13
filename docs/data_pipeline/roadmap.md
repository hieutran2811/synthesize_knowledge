---
title: "ETL/CDC — SQL Server 2022 → Debezium → Kafka → Flink → ClickHouse"
topic: data_pipeline
level: mixed
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022; Debezium/Kafka/Flink/ClickHouse bản mới theo người dùng, chưa có build cụ thể; sink JDBC qua HTTP 8123"
source_count: 0
---

# ETL/CDC — SQL Server 2022 → Debezium → Kafka → Flink → ClickHouse

> Thuật ngữ: [Glossary](glossary.md) · Phương pháp: [internals, Feynman và ra quyết định](../learning_framework.md).

Đây là đường học cho pipeline đang sử dụng: SQL Server 2022 là OLTP; SQL Server CDC thu thay đổi; Debezium phát sang Kafka; Flink biến đổi rồi ghi ClickHouse bằng **JDBC qua HTTP cổng 8123**. Mục tiêu là giải thích được từng thay đổi đi đâu, khi lỗi sẽ đọc lại gì, kết quả nào đúng và chọn giải pháp phù hợp bằng bằng chứng.

**Mục tiêu đã chốt: p95 độ trễ end-to-end ≤ 10 giây**, từ SQL Server commit đến khi truy vấn ClickHouse phản ánh đúng thay đổi. Đây là yêu cầu, chưa phải số đo hệ thống đã đạt. [Cách đo và ngân sách độ trễ](operations_recovery.md) cùng [tiêu chí nghiệm thu](validation_lab.md) cụ thể hóa mục tiêu này.

“Bản mới nhất” chưa xác định binary đang chạy. Chưa biết tọa độ artifact sink/driver, phiên bản cụ thể của các thành phần còn lại, schema và yêu cầu update/delete thực tế. Cửa sổ thống kê, tải đại diện và hợp đồng query cần ghi trong manifest khi đo. Các bài bao phủ cả insert/update/delete để tránh bỏ sót, nhưng không giả định hệ thống hiện tại đã hỗ trợ đầy đủ. Tài liệu chính thức `stable` là tài liệu tham chiếu, không phải bằng chứng phiên bản đã triển khai.

## 1. Lộ trình học và đầu ra

Đọc theo ba mức: **nhập môn có ví dụ lần bằng tay → bài cơ chế và bài internals → vận hành, thí nghiệm và quyết định**. Các bài nền tảng đã có được giữ làm đường dẫn ngắn; bài chuyên sâu tách riêng để không trộn quá nhiều cơ chế trong một trang. Bộ chủ đề hiện có 16 tài liệu, gồm roadmap/glossary và 14 bài học/thực hành.

| Mốc | Bài chính | Đầu ra tự tạo |
|---|---|---|
| 0 | [Nhập môn xuyên luồng](foundations_walkthrough.md) | Phân biệt state/change/record, trace order 7 và tự giải thích vì sao cần từng lớp |
| 1 | [Hợp đồng và đường đi dữ liệu](pipeline_contracts.md) | Vẽ update và các mốc tiến độ; chọn semantics latest-state, audit hoặc aggregate |
| 2 | [SQL Server CDC/Debezium](sqlserver_debezium.md) → [source order/snapshot](source_order_snapshot.md) | Lần WAL/capture, CT, mode function/direct, LSN/command/serial, snapshot collision và history fence |
| 3 | [Kafka transport](kafka_transport.md) → [Connect/Kafka internals](kafka_connect_internals.md) | Lần SourceRecord/queue/producer/broker/consumer; phân biệt replication, source offset và partition offset |
| 4 | [Flink processing](flink_processing.md) → [runtime/recovery](flink_runtime_recovery.md) | Lần task/key groups/state/changelog, aligned cut, restore và một code path JDBC cố định |
| 5 | [Sink JDBC/HTTP](clickhouse_sink.md) → [protocol/storage](sink_protocol_storage.md) | Trace executeBatch → HTTP → block/part/query; so dedup, ledger, versioned state và aggregate |
| 6 | [Schema/state evolution](schema_state_evolution.md) | Bảo toàn decimal/time/key, phân biệt history/registry/serializer, thiết kế upgrade/backfill/cutover |
| 7 | [Vận hành và recovery](operations_recovery.md) | Đo p95 ≤ 10 giây, phân biệt bottleneck, tính catch-up/retention và đối soát |
| 8 | [Lab và nghiệm thu](validation_lab.md) | Chạy ba mô hình tham chiếu; ghi rõ kết quả ngoại tuyến và fault tests thật |
| 9 | [Thiết kế và chẩn đoán](design_cases.md) | Tự giải tình huống mới, so phương án, dự đoán/rủi ro, đặt phép bác bỏ và điều kiện đổi quyết định |

Không cần đọc toàn bộ công nghệ trước. Theo một entity Orders xuyên các mốc, rồi quay lại bài nền khi chưa giải thích được bước nào. Mỗi bài có dự đoán, phản ví dụ hoặc tình huống quyết định với phần đối chiếu thu gọn.

## 2. Sáu câu hỏi phải trả lời trước khi tuning

1. Bảng đích biểu diễn mọi thay đổi, trạng thái mới nhất hay chỉ số tổng hợp?
2. Entity được nhận diện bằng gì, nguồn xác định version/order thế nào và snapshot/replay được hòa vào thứ tự ra sao?
3. Từng mốc xác nhận bảo vệ dữ liệu nào, với mô hình lỗi nào?
4. Checkpoint chứa gì; side effect ClickHouse đã xảy ra nhưng checkpoint chưa xong thì sao?
5. Delete, đổi khóa/nhóm/partition và schema evolution đi qua tất cả tầng như thế nào?
6. Mất dữ liệu lịch sử ở một tầng thì còn nguồn nào đủ để phục hồi đúng?

## 3. Bản kiểm kê cần điền trên hệ thống thật

| Thành phần | Đã biết | Cần ghi thêm để kiểm chứng |
|---|---|---|
| SQL Server | 2022 | Edition/CU, SQL Agent/CDC jobs, capture instances, retention, AG/failover nếu có |
| Debezium | Người dùng mô tả bản mới | Version/image digest, deployment Connect/Server, snapshot mode, converters/SMT, offset/history storage |
| Kafka | Người dùng mô tả bản mới | Broker/client versions, partition/key strategy, ISR/acks, retention/compaction, transactional consumption nếu dùng |
| Flink | Người dùng mô tả bản mới | Version, SQL/DataStream, source/sink artifact versions, checkpoint store, backend, UIDs/max parallelism |
| JDBC → ClickHouse | HTTP 8123 | Flink sink class, ClickHouse JDBC artifact/version, URL/proxy/LB, timeout/retry/flush và JDBC properties |
| ClickHouse | Người dùng mô tả bản mới | `SELECT version()`, DDL/engine/key/partition, local/Distributed, replication, async insert/ACK |
| Độ trễ/SLO | p95 end-to-end ≤ 10 giây | Cửa sổ thống kê, số mẫu, tải/query đại diện, độ chính xác timestamp/probe; đo catch-up riêng |
| Dữ liệu | Chưa cung cấp đầy đủ | PK có đổi không, update/delete, throughput, skew, RPO/RTO, decimal/timezone, PII |

Không cần công khai credential để kiểm kê. Pin một bộ phiên bản tương thích và lưu manifest; không thay đồng thời mọi thành phần chỉ để cùng mang nhãn mới nhất.

## 4. Ma trận bao phủ I01–I16

| Chiều | Bài chịu trách nhiệm | Bằng chứng/khoảng trống |
|---|---|---|
| I01 Bài toán/ranh giới | [Contracts](pipeline_contracts.md) | Phân biệt current state/audit/aggregate; yêu cầu thực tế còn cần điền |
| I02 Mô hình | [Glossary](glossary.md), [contracts](pipeline_contracts.md) | Entity/event/order/progress khác nhau; mô hình ngoại tuyến kiểm tra hợp đồng chuẩn hóa |
| I03 Kiến trúc | [Contracts](pipeline_contracts.md) | Đã biết chuỗi và JDBC/HTTP; deployment và failover chưa xác nhận |
| I04 Cấu trúc dữ liệu | [Source order](source_order_snapshot.md), [Kafka internals](kafka_connect_internals.md), [Flink runtime](flink_runtime_recovery.md), [storage](sink_protocol_storage.md) | Log/CT, source positions, queues/log, keyed state và parts; code walkthrough có scope, chưa trace build người dùng |
| I05 Luồng | Tất cả bài theo lộ trình | Có timeline crash/replay; chưa chạy tích hợp stack thật |
| I06 Thuật toán/lựa chọn | [Source comparator](source_order_snapshot.md), [Flink runtime](flink_runtime_recovery.md), [design cases](design_cases.md) | Có comparator codec, transition/retraction và phản ví dụ; adapter/sink thực tế còn cần audit |
| I07 Vòng đời | [Source](sqlserver_debezium.md), [Flink](flink_processing.md), [operations](operations_recovery.md) | Snapshot, cleanup, TTL, checkpoint, replay/merge; runtime drill còn thiếu |
| I08 Tính đúng/đồng thời | [Contracts](pipeline_contracts.md), [snapshot](source_order_snapshot.md), [sink protocol](sink_protocol_storage.md) | Reference models và counterexamples; transaction nhiều bảng/side effects được phân tích, chưa chứng minh E2E runtime |
| I09 Phân tán | [Kafka](kafka_transport.md), [Flink](flink_processing.md) | Partition ordering, shuffle và recover; chưa fault-inject broker/TaskManager/replica |
| I10 Tài nguyên | [Flink](flink_processing.md), [operations](operations_recovery.md) | Capacity/state/batch/retention models; chưa có số đo workload thật |
| I11 Khôi phục | [Operations](operations_recovery.md), [lab](validation_lab.md) | Có runbook và fault matrix; backup/restore/catch-up drill chưa chạy |
| I12 Bảo mật | [Operations](operations_recovery.md) | Least privilege, TLS, PII, secrets và DLQ; chưa audit môi trường |
| I13 Quan sát | [Operations](operations_recovery.md) | Vector tiến độ và đối soát; chưa có dashboard/runtime evidence |
| I14 Phiên bản | Manifest ở trên, [schema/state](schema_state_evolution.md), [runtime code](flink_runtime_recovery.md) | Có source-reading example commit cố định; artifact của user/restore compatibility chưa xác nhận |
| I15 Tích hợp | [Sink](clickhouse_sink.md), [schema/state](schema_state_evolution.md) | Có decimal/time/key/CDC format, migration/backfill/cutover; cần kiểm tra driver/engine thật |
| I16 Thực nghiệm | [Lab](validation_lab.md), [design cases](design_cases.md) | 44 tests ngoại tuyến trên 3 mô hình đạt; fault tests thật và p95 production chưa chạy |

Ma trận ghi độ bao phủ tài liệu, không đánh dấu hệ thống đang chạy đã đúng. Muốn kết luận production-ready phải điền manifest, chốt semantics/SLO và vượt các ca nghiệm thu phù hợp.

## 5. Điều kiện hoàn thành vòng học

Giải được tình huống chưa có lời giải sẵn: nêu yêu cầu bắt buộc, ít nhất hai giả thuyết/giải pháp, dự đoán tác động, phép phân biệt, rủi ro dữ liệu và điều kiện đổi quyết định. Bằng chứng cần cả kết quả đúng lẫn khả năng phục hồi, không chỉ throughput.

Mỗi mốc dùng vòng Feynman: tự giảng từ trí nhớ → ghi chỗ vướng → đọc lại đúng cơ chế/nguồn → sửa lời giải thích → dự đoán biến thể → kiểm chứng. Các phần đối chiếu được thu gọn để thử trước. Không cần học thuộc mọi tên class; khi đọc code phải nối được input/state/output và một điểm lỗi.

### Hồ sơ bằng chứng và giới hạn

- **Đã có nội dung:** tổng quan, đường yêu cầu, cấu trúc/thuật toán, lý do/đánh đổi, failure/recovery, SLO, schema/security và tình huống quyết định cho toàn chuỗi đã mô tả.
- **Đã chạy ngoại tuyến:** latest-state contract, source-order codec và phép tính cohort latency; 44 tests đạt. Code minh họa không là connector production.
- **Đã đối chiếu source:** ví dụ legacy JDBC tại commit cố định được giải thích trong bài runtime; các link main/master khác là điểm tìm symbol cần pin lại theo build.
- **Chưa kiểm chứng môi trường thực:** connector mode/output metadata, JDBC/engine type round-trip, snapshot/restore/failover, fault matrix và p95 ≤ 10 giây trên workload của user. Các phần này được giữ là điều kiện nghiệm thu, không dùng làm lý do bỏ trống giải thích cơ chế.

Nguồn chính nằm cạnh từng cơ chế trong các bài. Bài nền liên quan: [SQL Server CDC](../sqlserver/integration/data_movement.md), [Kafka Connect](../kafka/streams/connect.md), [Kafka internals](../kafka/roadmap.md), [ClickHouse internals](../clickhouse/roadmap.md).

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [Flink → ClickHouse JDBC/HTTP 8123 — flush, retry và dữ liệu đúng](clickhouse_sink.md)
- [Bài tập thiết kế pipeline — suy luận, chẩn đoán và bảo vệ quyết định](design_cases.md)
- [Flink internals cho CDC — changelog, state, checkpoint và thời gian](flink_processing.md)
- [Flink runtime và recovery — task, key groups, changelog và checkpoint cut](flink_runtime_recovery.md)
- [Nhập môn pipeline — từ một giao dịch đến một câu trả lời phân tích](foundations_walkthrough.md)
- [Glossary ETL, CDC và stateful streaming](glossary.md)
- [Connect và Kafka internals — hàng đợi, publish, replication và offset](kafka_connect_internals.md)
- [Kafka trong CDC — ordering, replay, retention và hợp đồng event](kafka_transport.md)
- [Vận hành pipeline CDC — freshness, capacity, schema và phục hồi](operations_recovery.md)
- [Pipeline CDC — hợp đồng dữ liệu, tiến độ và ranh giới bảo đảm](pipeline_contracts.md)
- [Schema và state evolution — giữ nghĩa dữ liệu khi kiểu, khóa và job thay đổi](schema_state_evolution.md)
- [Sink protocol và storage — từ executeBatch tới part và query-visible](sink_protocol_storage.md)
- [Source order và snapshot — LSN, command ID, version và hàng rào lịch sử](source_order_snapshot.md)
- [SQL Server 2022 CDC và Debezium — từ commit tới change event](sqlserver_debezium.md)
- [Lab CDC — mô hình tham chiếu và nghiệm thu stack JDBC/HTTP](validation_lab.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
