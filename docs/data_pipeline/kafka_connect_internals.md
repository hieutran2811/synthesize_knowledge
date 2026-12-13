---
title: "Connect và Kafka internals — hàng đợi, publish, replication và offset"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Debezium trong Kafka Connect và Kafka broker/client; đường Debezium Server phải kiểm tra riêng; không giả định build hiện hành"
source_count: 10
---

# Connect và Kafka internals — hàng đợi, publish, replication và offset

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Kafka transport](kafka_transport.md), [source order](source_order_snapshot.md).

Sau khi source biết một thay đổi, còn những cấu trúc và mốc nào trước khi Flink xử lý nó? Học bằng một SourceRecord X và hỏi X đang ở memory, broker log hay state khôi phục.

## 1. Đường SourceRecord trong mô hình Connect

```text
Connector/task đọc CDC
  → hàng đợi/buffer của connector
  → worker nhận SourceRecord: source partition/offset + topic/key/value/schema
  → SMT → converter/serialization
  → producer accumulator → request tới partition leader
  → broker ACK/producer callback
  → tiến độ source có thể được persist theo giao thức worker/connector
```

Đây là mô hình trách nhiệm, không phải thứ tự mọi callback trong mọi phiên bản. **SMT** biến đổi record; **converter** chuyển key/value có schema thành bytes. Metadata mà SMT bỏ đi không tự được khôi phục từ Kafka offset. [Connect user guide](https://kafka.apache.org/41/kafka-connect/user-guide/) mô tả worker/connectors/converters và các trạng thái quản lý.

Buffer tách tốc độ đọc CDC và tốc độ publish, nhưng chỉ hấp thụ burst hữu hạn. Queue đầy có thể làm đọc nguồn chậm; queue lớn hơn tăng memory/tuổi dữ liệu, không tăng năng lực publish bền vững.

## 2. Source offset khác record offset

SourceRecord mang vị trí để connector biết đọc lại nguồn từ đâu. Broker gán offset trong partition Kafka sau khi record được ghi. Hai giá trị thuộc hai không gian khác nhau.

| Thời điểm của X | Dữ liệu có thể nằm đâu | Nếu tiến trình mất lúc này |
|---|---|---|
| Chỉ trong queue source | Memory connector | Resume source phải đọc được X lại |
| Producer đã gửi, chưa rõ ACK | Có thể đã tới broker | Không được đoán chưa ghi; retry có thể cần |
| Kafka đã giữ X, source progress chưa bền | Broker có X | Đường at-least-once có thể phát X thêm lần nữa |
| Source progress bền đúng giao thức | Kafka và source state phù hợp trong phạm vi bảo đảm | Khôi phục còn phụ thuộc internal topics/history và connector capability |

Trong source EOS được hỗ trợ, transaction có thể phối hợp output và offset theo giao thức Connect; worker settings và connector capability là điều kiện. Nó không biến JDBC/ClickHouse thành thành viên Kafka transaction. [Debezium state storage](https://debezium.io/documentation/reference/stable/configuration/storage.html) giải thích cách giữ offset/history theo deployment.

## 3. Producer accumulator, batching và retry

Producer có thể gom record thành batch theo partition rồi gửi request. Vì vậy latency có thể nằm trước broker ngay cả khi broker khỏe. `linger`, batch size, buffer limits, request/delivery timeout, compression và in-flight settings có quan hệ; đọc đúng [producer configs](https://kafka.apache.org/41/configuration/producer-configs/).

Suy luận để thử: batch lớn hơn có thể giảm overhead request/compression, nhưng tải nhỏ phải chờ; buffer rộng hơn giúp burst nhưng có thể che queue age. Idempotent producer bảo vệ phạm vi retry của producer, không nhận diện mọi lần Debezium restart phát lại cùng business change.

Một batch lỗi rồi retry không được tự kết luận đã rollback mọi record ở downstream. Giữ event identity/source order để kết quả nghiệp vụ không phụ thuộc một lần gửi cụ thể.

## 4. Partition log và replication

```text
Producer → partition leader append
                     ↓ follower replication
                các mốc replication/visibility
                     ↓ fetch tới consumer
```

Partition có log và các offset; leader/followers xử lý data replication. KRaft điều phối metadata/controller state, không phải mọi byte record đi qua controller như một hàng đợi trung tâm. Nền thuật toán replication/commit ở [Kafka design](https://kafka.apache.org/41/design/design/), chi tiết repo tại [replication](../kafka/internals/replication.md).

Phân biệt các mốc khi đọc metric/tooling:

| Khái niệm | Dùng để lý giải | Tránh suy diễn |
|---|---|---|
| Log end offset | Độ dài/vị trí cuối log theo replica và API | Không đồng nghĩa mọi record đã visible cho mọi kiểu consumer |
| High watermark | Mốc liên quan replication/commit của partition | Không phải Flink completed checkpoint |
| Last stable offset | Mốc liên quan visibility với transactional consumption | Không phải source LSN hay current-state version |
| Log start offset | Lịch sử còn giữ cho partition | Earliest chỉ bắt đầu từ phần còn giữ |

Giữ đúng định nghĩa của API/phiên bản đang quan sát, gồm offset mốc kế tiếp hay offset record cuối. Tránh lỗi off-by-one khi so lag hoặc lưu replay range.

## 5. `acks`, ISR và mô hình lỗi

Replication factor là số bản sao cấu hình, ISR là tập replica theo kịp theo tiêu chí broker; chúng không luôn bằng nhau. Cặp `acks=all` và `min.insync.replicas` cùng election/replication policy ảnh hưởng ghi khi node mất. Không mô tả `all` thành “mọi replica cấu hình đều đã nhận” ở mọi thời điểm. Xem [producer configs](https://kafka.apache.org/41/configuration/producer-configs/) và [topic configs](https://kafka.apache.org/41/configuration/topic-configs/).

Mô hình quyết định: yêu cầu chờ mạnh hơn có thể giảm khả dụng ghi khi số replica hợp lệ thiếu; cho phép tiếp tục trong điều kiện yếu hơn có thể đổi rủi ro mất dữ liệu. Viết rõ failure model rồi thử broker loss; không lấy một con số throughput khỏe mạnh làm bằng chứng durability.

## 6. Consumer fetch, deserialize và delivery vào Flink

Record consumer nhận gồm topic/partition/offset, timestamp, key/value/headers; source metadata Debezium nằm trong payload/headers theo format. [ConsumerRecord API](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html) giúp phân biệt hai nhóm metadata.

Fetch/consumer buffering, deserialization và source reader có thể tạo các lớp queue. Fetch được record không có nghĩa operator đã cập nhật state hoặc sink đã ghi. `read_committed` ảnh hưởng đọc transaction Kafka; nó không làm payload dedup theo business key. Cấu hình đọc nằm tại [consumer configs](https://kafka.apache.org/41/configuration/consumer-configs/).

Flink KafkaSource giữ source progress trong giao thức checkpoint; commit group offset là một mốc riêng. Các giá trị “consumed” trong dashboard có thể đo fetch, emitted hoặc committed; phải ghi định nghĩa metric trước khi chẩn đoán. [Flink KafkaSource](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/) mô tả các offset initializers và checkpoint behavior.

## 7. Retention, segment và compaction dưới góc phục hồi

Log được tổ chức thành segments, retention/cleaning thao tác theo cơ chế broker chứ không gọi một callback tới từng consumer. Vì thế 7 ngày cấu hình không phải đồng hồ hẹn chính xác cho từng record, cũng không là cam kết giữ vô hạn khi consumer tụt. Compaction có thể loại phiên bản lịch sử cùng key; tombstone lifetime ảnh hưởng bootstrap/replay. Chi tiết: [Kafka storage](../kafka/internals/storage.md) và [topic configs](https://kafka.apache.org/41/configuration/topic-configs/).

| Tình huống | Hành vi cần dự đoán | Quyết định |
|---|---|---|
| Downstream chậm lâu | Oldest unread tiến gần log start/retention boundary | Tăng headroom hoặc phục hồi capacity trước khi hết lịch sử |
| Audit dùng compacted topic | Có thể không còn mọi thay đổi | Tách archive/raw policy theo sản phẩm dữ liệu |
| Đích cũ bỏ lỡ tombstone | State cũ có thể còn ở đích | Rebuild/cutover có đối soát delete; không coi scan compacted topic là đủ mặc định |

## 8. Tính nguyên vẹn transaction nhiều bảng

Một SQL transaction sửa Orders và OrderLines có thể thành record ở nhiều topic/partition. Order trong mỗi partition không tạo global atomic visibility. Nếu Flink join Orders mới với OrderLines cũ, kết quả tạm có thể khác snapshot SQL Server.

Các lựa chọn cần so: chấp nhận eventual result có sửa lại; buffer theo transaction metadata/completeness đã xác minh; hoặc xuất snapshot aggregate với publication fence. Chờ completeness thêm state/latency và cần xử lý thiếu event/timeout. Ngay cả khi biết đủ input, xuất nhiều bảng/shard ClickHouse qua JDBC vẫn cần hợp đồng publication ở đích.

## 9. Thí nghiệm phân biệt nguyên nhân

Với stack lab, theo một X có event identity cố định. Ghi source progress, queue age, producer ACK, Kafka partition offset, Flink emitted/checkpoint và query result. Cố ý restart source ở cửa sổ publish-trước-progress nếu có hook xác nhận; xem X có xuất hiện ở hai offset không. Đây là kế hoạch thí nghiệm, **chưa thực thi** trong repo.

Nếu source queue tăng nhưng producer ACK latency bình thường, kiểm tra tốc độ source/burst và converter/SMT trước khi đổ lỗi broker. Nếu ACK latency và broker request metrics xấu cùng lúc, giả thuyết broker/network mạnh hơn nhưng vẫn cần phân biệt.

## 10. Feynman và bài chuyển giao

Đóng bài, vẽ record X vào ba ô “queue”, “broker”, “source progress”. Bác bỏ “producer idempotent nên hai source offset giống nhau không bao giờ tạo hai record”. Sau đó đổi key serializer trong lần deploy: dự đoán ảnh hưởng routing, compaction và Flink state identity; đề xuất phép thử/cutover.

??? note "Đối chiếu sau khi tự làm"

    Producer retry và source replay là hai phạm vi. Serializer/key thay đổi có thể đổi byte key, partition và cách compaction/state nhận diện entity; cùng giá trị nhìn thấy trên màn hình chưa chắc cùng wire key. Giữ golden bytes và event identity, so trước/sau, chọn migration/replay strategy thay vì chỉ tăng partition để sửa skew. Viết lại một quyết định với lợi ích, rủi ro, bằng chứng bác bỏ và điều kiện dừng.

Bước tiếp: [Flink runtime/recovery](flink_runtime_recovery.md).
