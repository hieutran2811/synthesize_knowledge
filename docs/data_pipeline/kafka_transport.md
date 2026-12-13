---
title: "Kafka trong CDC — ordering, replay, retention và hợp đồng event"
topic: data_pipeline
level: intermediate
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Kafka và Flink KafkaSource; cấu hình bảo đảm theo broker/client/connector build thực tế"
source_count: 4
---

# Kafka trong CDC — ordering, replay, retention và hợp đồng event

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [SQL Server/Debezium](sqlserver_debezium.md).

Kafka là lớp lưu/đệm và đọc lại của luồng, không tự quyết định row nào là trạng thái mới nhất. Nghĩ về một partition như sổ có số trang: số trang tăng trong sổ đó, nhưng không so số trang hai quyển để xác định sự kiện nguồn nào xảy ra trước.

[Connect/Kafka internals](kafka_connect_internals.md) đi tiếp vào SourceRecord, source/producer queues, replication/visibility, consumer fetch và các cửa sổ lỗi giữa publish với source progress.

## 1. Key, partition và phạm vi thứ tự

| Lựa chọn | Lợi ích có điều kiện | Đánh đổi/rủi ro |
|---|---|---|
| Key theo entity ổn định | Thay đổi của cùng key có cơ hội nằm cùng partition theo partitioner ổn định | Hot key/skew; phải kiểm tra serialization/key routing |
| Key theo tenant | Có thể gom công việc tenant | Một tenant lớn có thể làm nóng một partition |
| Random key/không giữ entity | Phân tải có thể đều hơn | Per-entity order và compaction/current-state semantics bị thay đổi |

Tăng partition có thể đổi ánh xạ key theo partitioner; record cũ/mới cùng entity có thể nằm ở các partition khác nhau. Topic migration và replay qua topic mới cũng đổi namespace offset. Đây là lý do version nguồn phải độc lập với thứ tự đến sink. Cơ chế nền: [Kafka design](https://kafka.apache.org/41/design/design/); sâu hơn tại [producer](../kafka/fundamentals/producers.md), [consumer](../kafka/fundamentals/consumers.md).

Không có global order giữa các topic bảng Orders và OrderLines. Transaction metadata có thể hỗ trợ dựng quan hệ nhưng không tự buộc các bảng ở ClickHouse cùng chuyển trạng thái atomically. Muốn dashboard nhìn thấy một business transaction nguyên vẹn phải thiết kế publication/fence hoặc một snapshot đọc phù hợp, kèm chi phí chờ/state.

## 2. Producer ACK, transaction và source offset

Producer idempotence xử lý một phạm vi duplicate do producer retry, không bảo đảm Debezium restart không phát lại cùng thay đổi nghiệp vụ. Source connector exactly-once là khả năng có điều kiện của worker/connector; consumer isolation cũng phải phù hợp nếu dùng transaction. Đừng suy ra bảo đảm ở HTTP sink từ broker `acks=all`.

Với đường at-least-once, một timeline phải dự đoán được là:

```text
Debezium đọc thay đổi X → Kafka đã có X
  → source offset bền vững chưa cập nhật → task chết
  → resume từ offset cũ → X có thể xuất hiện lại ở Kafka offset mới
```

Kiểm tra task/worker, offset storage và connector capability thay vì lấy `RUNNING` làm chứng nhận dữ liệu không trùng. Bài [Connect](../kafka/streams/connect.md) phân tích hai loại offset và giới hạn EOS; [Kafka delivery design](https://kafka.apache.org/41/design/design/) là nguồn hợp đồng nền.

## 3. Retention và compaction phục vụ nhu cầu khác nhau

Retention giới hạn cửa sổ replay; compaction có thể giữ giá trị theo key và dọn phiên bản cũ. Chúng không chờ mọi consumer đọc xong. Một topic compacted không phải audit log đầy đủ; tombstone còn có thời gian giữ riêng, nên bootstrap consumer/đích cũ phải hiểu lịch sử delete còn hay mất. Xem [topic configs](https://kafka.apache.org/41/configuration/topic-configs/).

Một lựa chọn kiến trúc thường cần so:

| Sản phẩm dữ liệu | Nhu cầu replay | Lựa chọn cần cân nhắc |
|---|---|---|
| Raw changelog/audit | Cần các thay đổi trong lịch sử | Đủ retention hoặc archive có lineage; tránh coi compacted topic là đủ |
| Bootstrap latest | Cần trạng thái hiệu lực và delete đúng | Key/compaction/tombstone và trạng thái consumer/đích phải có giao thức rebuild rõ |
| Recompute aggregate | Cần input mà công thức aggregate yêu cầu | Latest snapshot có thể không đủ cho aggregate theo lịch sử event |

Khi consumer tụt sau log start offset, “đặt lại earliest” chỉ đọc lịch sử còn giữ, không phục hồi phần đã mất. Bảo toàn evidence và chọn rebuild/nguồn archive theo [runbook](operations_recovery.md).

## 4. Flink restore không chỉ nhìn consumer group offset

Flink KafkaSource checkpoint source progress; khi khôi phục từ checkpoint/savepoint hợp lệ, state khôi phục là căn cứ quan trọng. Offset được commit về broker phục vụ tiến độ group theo cấu hình; nó không thay state của operator hay buffer sink. [Flink Kafka connector](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/) mô tả offsets/checkpoint.

Khác biệt cần ghi trong runbook: **start job mới không state** dùng initializer/group config nào, còn **restore job cũ** dùng checkpoint nào. Reset group offsets rồi restore state cũ không mặc nhiên tạo lại một pipeline nhất quán.

## 5. Payload phải còn đủ thông tin sau converter/SMT

Lưu mẫu key/value/headers sau converter, kể cả null tombstone, delete envelope và snapshot. Nếu Avro/Protobuf/JSON có Schema Registry, phải pin compatibility và cách decode; không suy mọi event đều có trường `payload`. Khi unwrap event, `before`, operation và source metadata có thể mất hoặc đổi chỗ theo cấu hình.

Kiểm tra end-to-end: decimal không đi qua float; timestamp có timezone/precision được định nghĩa; SQL Server `rowversion` là token nhị phân của database, không tự là timestamp hoặc commit-order nghiệp vụ. Unknown schema/operation phải fail/quarantine có đối soát, không bỏ im lặng.

## 6. Bài tập Feynman và quyết định

Một key trước ở partition 0, sau migration ở partition 3. Record cũ có offset 100.000, record mới offset 20. Bác bỏ “offset lớn hơn chắc mới hơn”. So giữ source version với việc bảo đảm route ổn định; mỗi cách bảo vệ điều gì? Nếu nhóm audit muốn replay 30 ngày mà topic chỉ giữ 7 ngày, hãy chọn giải pháp với chi phí/rủi ro thay vì chỉ tăng timeout consumer.

??? note "Đối chiếu sau khi tự làm"

    Offset chỉ có nghĩa trong namespace partition; source version/order có thể bảo vệ latest qua đổi đường transport nếu mapping đúng. Route ổn định giúp order và state locality nhưng chưa xử lý hết duplicate/rebuild. Replay 30 ngày cần đủ lịch sử hoặc archive/rebuild phù hợp semantics; timeout không tạo lại dữ liệu. Dự đoán storage, restore time và tác động compaction trước khi đổi retention.

Bước tiếp: [Flink processing](flink_processing.md).
