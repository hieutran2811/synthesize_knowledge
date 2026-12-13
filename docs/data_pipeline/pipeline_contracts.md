---
title: "Pipeline CDC — hợp đồng dữ liệu, tiến độ và ranh giới bảo đảm"
topic: data_pipeline
level: intermediate
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022 → Debezium → Kafka → Flink → ClickHouse JDBC/HTTP 8123; chưa chốt build/driver"
source_count: 3
---

# Pipeline CDC — hợp đồng dữ liệu, tiến độ và ranh giới bảo đảm

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md).

Nếu mới bắt đầu, đọc [nhập môn xuyên luồng](foundations_walkthrough.md) trước; bài đó lần một order qua state/change/record rồi mới nối sang các hợp đồng dưới đây.

Hình dung nhiều trạm chuyển hồ sơ, mỗi trạm có sổ ghi đã xử lý tới đâu. Các sổ không tự cùng một trang: một trạm có thể giao hồ sơ xong nhưng chưa kịp cập nhật sổ trước khi mất điện. Muốn phục hồi phải biết **dữ liệu đã nằm đâu và mốc nào thực sự bền vững**. Giới hạn ví von: checkpoint, transaction log và HTTP ACK có giao thức khác nhau, không phải những sổ độc lập giống hệt nhau.

## 1. Theo một update

```text
SQL Server 2022: COMMIT update Orders
  → transaction log
  → CDC capture process → change table
  → Debezium: đọc thay đổi, tạo envelope + source position
  → Kafka partition log
  → Flink source → decode → keyBy/state/join/aggregate
  → sink buffer → JDBC driver → HTTP 8123 → ClickHouse part
  → query giải quyết version/delete → dữ liệu khả dụng cho người đọc
```

SQL Server CDC đọc log và đưa thay đổi sang change tables; Debezium SQL Server đọc phần CDC được hỗ trợ, không phải một Kafka consumer đọc trực tiếp file `.ldf`. Cơ chế nền: [Microsoft CDC](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-data-capture-sql-server?view=sql-server-ver16), [Debezium SQL Server](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html).

## 2. Chốt bảng đích có nghĩa gì

| Mục tiêu | Ví dụ update 100 → 120 | Điều phải giữ |
|---|---|---|
| Audit các thay đổi | Giữ cả hai thay đổi với identity riêng | Replay không được giả thành thay đổi nghiệp vụ mới |
| Latest state | Hiệu lực mới nhất là 120 | Event cũ không ghi đè event mới; delete không bị hồi sinh |
| Tổng latest theo nhóm | Tổng đóng góp cũ 100 phải được thay bằng 120 | Không cộng cả before/after hoặc mọi version |
| Business facts append-only | Mỗi sự kiện thanh toán thật có identity riêng | CDC update của row không tự là một fact thanh toán mới |

Một pipeline có thể giữ raw rồi dựng nhiều biểu diễn, đổi lại thêm storage, lineage và trách nhiệm đồng bộ. Các thiết kế bên dưới chủ yếu dùng latest state làm đối chứng vì nó bộc lộ update/delete; phải đổi hợp đồng nếu nghiệp vụ thực tế khác.

## 3. Bốn định danh không được trộn

- **Entity:** `(source system, database, schema, table, primary key)`; chỉ `id=7` không đủ nếu nhiều bảng/nguồn.
- **Event identity:** nhận diện một thay đổi nguồn, ổn định khi replay; cần định nghĩa cả snapshot và transaction nhiều thay đổi.
- **Source order:** thứ tự hợp lệ trong phạm vi entity/lịch sử nguồn, dùng profile metadata được kiểm chứng, gồm command ID nếu query mode yêu cầu; không dùng thời gian tới sink để chọn latest. [Source order/snapshot](source_order_snapshot.md) giải thích và có codec tham chiếu.
- **Transport position:** `(topic, partition, offset)` để đọc lại Kafka; không thay source identity khi Debezium phát lại cùng thay đổi ở offset mới.

Nếu giữ một key ở cùng partition với hợp đồng ổn định, offset có thể hỗ trợ ordering trong phạm vi đó. Khi đổi partition count, topic, producer routing hoặc replay sang topic khác, phải xem lại phạm vi; không cộng/so offset của hai partition như một global version.

## 4. Vector tiến độ thay vì một con số lag

| Mốc | Nó nói được gì | Không suy ra được gì |
|---|---|---|
| SQL commit position | Thay đổi đã commit ở nguồn trong mô hình durability đã chọn | CDC/Debezium/Kafka đã thấy |
| CDC capture high position và low retention position | Capture tiến tới đâu; lịch sử nào còn đọc được | Debezium đã publish tất cả |
| Debezium source offset bền vững | Điểm connector có thể dùng khi resume | Sink ClickHouse đã phản ánh |
| Kafka log end/consumer position từng partition | Vị trí transport được giữ/đã đọc | Flink state và side effect đã commit cùng nhau |
| Flink completed checkpoint | Điểm state/source progress được khôi phục theo giao thức | Database ngoài checkpoint đã transactional nếu sink không hỗ trợ |
| Sink ACK và đích query-visible | Ghi đã được xác nhận theo đường cụ thể, hoặc query đã phản ánh | Mọi replica/aggregate/MV đã đúng semantics nghiệp vụ |

Giữ các mốc này trong incident report; một offset mới hơn không sửa được lịch sử đã mất. [Flink fault tolerance](https://nightlies.apache.org/flink/flink-docs-stable/docs/learn-flink/fault_tolerance/) tách exactly-once của managed state khỏi yêu cầu replayable source và sink transactional/idempotent.

## 5. Ví dụ xuyên suốt để đối soát bằng tay

Giả sử đã chuẩn hóa version tăng đúng theo nguồn cho mỗi entity, cùng một lịch sử; **các số version dưới đây là dữ liệu minh họa, không phải cách chuyển LSN thành số**.

| Bước | Entity | Version | Trạng thái | Tổng hiệu lực |
|---|---|---|---|---|
| 1 | Orders/7 | 1 | Nhóm A, amount 100 | A=100 |
| 2 | Orders/7 | 2 | Nhóm A, amount 120 | A=120 |
| 3 | Orders/8 | 1 | Nhóm A, amount 80 | A=200 |
| 4 | Orders/7 | 3 | Chuyển nhóm B, amount 150 | A=80, B=150 |
| 5 | Orders/8 | 2 | Delete | B=150 |
| 6 | Orders/7 | 4 | Delete | Rỗng |
| 7 | Orders/7 | 5 | Tạo lại, nhóm B, amount 90 | B=90 |

Replay một event phải giữ kết quả logic. Event version 2 đến sau delete version 4 không được hồi sinh row. Đổi nhóm ở bước 4 phải bỏ đóng góp nhóm A và thêm B nếu đang duy trì aggregate. [Lab](validation_lab.md) dùng chuỗi này cùng counterexample.

## 6. Vì sao kiến trúc có nhiều lớp?

Đây là phân tích đánh đổi theo trách nhiệm, không khẳng định ý định lịch sử của từng dự án:

| Lớp | Công việc được tách ra | Giá phải trả |
|---|---|---|
| CDC nguồn | Ghi nhận thay đổi mà không quét lại toàn bảng mỗi lượt | Capture/cleanup jobs, retention và tải nguồn |
| Debezium | Chuẩn hóa event và nối snapshot/stream với Kafka | Offset/history, version/schema/SMT và vận hành connector |
| Kafka | Đệm, phân phối và replay cho nhiều consumer | Partition/order, retention, storage và broker capacity |
| Flink | State, join, changelog và tính toán liên tục | Checkpoint/backend, state growth, semantics thời gian và recovery |
| ClickHouse | Biểu diễn đọc/phân tích theo cột | Part/merge, layout và cách truy vấn latest/aggregate |

Nếu Flink chỉ chuyển tiếp không biến đổi, chi phí vận hành có thể lớn hơn nhu cầu; đó là quyết định kiến trúc cần đo, không phải yêu cầu phải bỏ Flink. Ngược lại, có stateful join/aggregate thì một sink connector đơn giản không tự thay được semantics đó.

## 7. Tự giảng và dự đoán

Đóng bài, vẽ update 100 → 120, rồi cho job chết sau ClickHouse ACK nhưng trước completed checkpoint. Hãy nêu hai giả thuyết giải thích vì sao consumer lag bằng 0 nhưng dashboard vẫn sai, và phép đo phân biệt.

??? note "Đối chiếu sau khi tự làm"

    Restore có thể đọc lại dữ liệu từ checkpoint, trong khi side effect ở ClickHouse vẫn tồn tại. Append thông thường có thể cộng trùng; version/idempotency phải được thiết kế ở đích. Lag bằng 0 cũng có thể đi cùng decode bỏ record, sai changelog, async buffer hoặc query latest/aggregate sai. Chọn một entity và lần từng mốc thay vì chỉ nhìn broker offset. Viết lại chuỗi nhân quả và đặt thêm một điểm crash khác.

Bước tiếp: [source CDC/Debezium](sqlserver_debezium.md).
