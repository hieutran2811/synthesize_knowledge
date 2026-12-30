---
title: "Event-Driven Architecture & Data Modeling (Kafka-native) – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Kafka 4.4.0 semantics; patterns described with the measurements of labs K3, K6, K7, K15, K25-K27, K29, K32, K36, K40, K41; Debezium 3.8 outbox router; no separate lab"
source_count: 8
---
# Event-Driven Architecture & Data Modeling (Kafka-native) – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Producer](../fundamentals/producers.md), [Consumer](../fundamentals/consumers.md), [Connect](../streams/connect.md) (mục 9 về Debezium) · **Học tiếp:** [Production](../operations/production.md), [Kafka Streams](../streams/kafka_streams.md), [Java enterprise patterns](../../java/patterns/patterns_enterprise.md)

**Bài này dành cho ai:** người thiết kế hệ thống nhiều dịch vụ trao đổi qua Kafka: chọn topic, key, nội dung sự kiện, và quyết định khi nào dùng outbox, saga, CQRS, DLQ.

**Học xong bạn làm được:**

1. Chọn key và số partition cho một loại sự kiện, và nói trước điều gì vỡ khi đổi chúng.
2. Chọn kiểu sự kiện (thông báo, mang trạng thái, event sourcing) theo việc consumer cần.
3. Thiết kế đường đi "ghi database rồi phát sự kiện" không mất, không trùng ở phía nghiệp vụ, kèm số đo của từng mắt xích.

**Nguồn:** [Kafka design 4.4](https://kafka.apache.org/44/design/design/), [Producer configs 4.4](https://kafka.apache.org/44/configuration/producer-configs/), [Martin Fowler: What do you mean by "Event-Driven"?](https://martinfowler.com/articles/201701-event-driven.html), [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html), [Saga](https://microservices.io/patterns/data/saga.html), [Debezium outbox event router 3.8](https://debezium.io/documentation/reference/3.8/transformations/outbox-event-router.html), [Spring Kafka non-blocking retries](https://docs.spring.io/spring-kafka/reference/retrytopic.html), [Claim check (Enterprise Integration Patterns)](https://www.enterpriseintegrationpatterns.com/patterns/messaging/StoreInLibrary.html), số đo lab K3, K6, K7 (`artifacts/runs/t03-lab-2026-12-29-r5`), K15 (`t03-cluster-2026-12-30-r2`), K25, K32 (`t03-eco-2026-12-30-r2`, `-r3`), K26 (`-r1`), K27 (`-r3`), K29 (`-r1`), K35 (`-r1`), K37 (`-r2`), K40, K41 (`t03-ops-2026-12-30-r1`).

<span id="what-eda-voi-kafka"></span>

## 1. Bài toán: một việc xảy ra, nhiều nơi cần biết

Đơn hàng được tạo. Kho cần giữ hàng, thanh toán cần thu tiền, email cần gửi xác nhận, phân tích cần ghi nhận. Cách gọi trực tiếp: dịch vụ đơn hàng gọi lần lượt bốn API. Một API chậm là cả luồng chậm; một API chết là phải quyết định thử lại hay bỏ; thêm dịch vụ thứ năm là phải sửa dịch vụ đơn hàng.

**Kiến trúc hướng sự kiện** (EDA) đảo lại: dịch vụ đơn hàng chỉ ghi một **sự kiện** "đơn 123 đã được tạo" vào một topic. Ai cần thì tự đọc.

```text
order-service ──OrderCreated(key=order_id)──► topic orders ──┬──► inventory (group inventory)
                                                            ├──► payment   (group payment)
                                                            ├──► email     (group email)
                                                            └──► analytics (group analytics)
```

Kafka hợp vai này vì ba tính chất của log ([Architecture](../fundamentals/architecture.md)):

- **Đọc độc lập**: mỗi consumer group có offset riêng; email chậm không làm kho chậm.
- **Đọc lại được**: record nằm lại theo retention; dịch vụ mới đọc từ đầu, dịch vụ hỏng sửa xong đọc lại.
- **Thứ tự theo key**: mọi sự kiện cùng key nằm cùng partition, được đọc theo đúng thứ tự ghi.

<span id="why-tai-sao-dung-eda-voi-kafka"></span>

Cái giá: dữ liệu giữa các dịch vụ **nhất quán sau một lúc** (eventual consistency): kho có thể giữ hàng vài giây sau khi đơn được tạo. Gỡ lỗi khó hơn vì một luồng nghiệp vụ trải qua nhiều dịch vụ. Hợp đồng sự kiện trở thành API công khai, khó đổi.

<span id="when-khi-nao-nen-dung-kafka-eda"></span>

## 2. Khi nào dùng, khi nào không

| Dùng sự kiện qua Kafka | Dùng gọi trực tiếp (REST/gRPC) |
|---|---|
| Nhiều bên cần cùng một sự kiện | Một bên cần câu trả lời ngay |
| Các bước làm sau được, có thể chậm vài giây | Người dùng đang chờ kết quả |
| Cần đọc lại lịch sử (dựng lại read model, dịch vụ mới) | Thao tác CRUD đơn giản trong một dịch vụ |
| Cần hấp thụ tải đột biến | Cần nhất quán mạnh trong một transaction |

Thường kết hợp: lệnh (command) đi qua API đồng bộ; sự kiện "đã xảy ra" đi qua Kafka. Dùng Kafka làm request/reply đồng bộ là anti-pattern (mục 11.2).

<span id="how-topic-design-naming"></span>

## 3. Thiết kế topic

Topic là ranh giới của: thứ tự (chỉ trong partition của một topic), quyền (ACL theo topic hoặc tiền tố, [Production mục 6.3](../operations/production.md)), retention, và hợp đồng schema ([Schema Registry mục 7](../ecosystem/schema_registry.md)).

<span id="granularity-mot-topic-cho-cai-gi"></span>

### 3.1 Một topic cho cái gì

| Cách chia | Ví dụ | Hợp khi | Cái giá |
|---|---|---|---|
| Một topic mỗi loại sự kiện | `orders.created`, `orders.shipped` | Consumer chỉ quan tâm vài loại | Mất thứ tự giữa các loại của cùng một đơn |
| Một topic mỗi thực thể, nhiều loại sự kiện | `orders` chứa created, paid, shipped | Cần thứ tự mọi sự kiện của một đơn | Consumer phải bỏ qua loại không cần; schema cần `TopicRecordNameStrategy` hoặc union |
| Một topic mỗi domain | `payments` | Ranh giới bounded context rõ | Topic lớn, nhiều loại |

Quy tắc chọn: **sự kiện nào cần đúng thứ tự với nhau thì cùng topic, cùng key**. "Đơn đã hủy" đến trước "đơn đã tạo" là lỗi nghiệp vụ; nếu hai loại ở hai topic thì Kafka không bảo đảm thứ tự giữa chúng.

<span id="naming-convention"></span>

### 3.2 Đặt tên

```text
<domain>.<thực thể>.<loại>      commerce.order.created
<domain>.<thực thể>             commerce.order        (nhiều loại sự kiện)
```

Tên ổn định quan trọng hơn tên đẹp: đổi tên topic là tạo topic mới, mọi consumer phải chuyển, offset không đi theo. Tiền tố theo domain giúp cấp ACL theo tiền tố. Không nhúng môi trường (`prod.`) vào tên nếu mỗi môi trường đã là một cụm riêng.

<span id="how-partitioning-key-strategy-quan-trong-nhat"></span>

## 4. Key và partition: quyết định khó sửa nhất

<span id="key-quyet-inh-partition-quyet-inh-thu-tu"></span>

### 4.1 Key quyết định partition, partition quyết định thứ tự

Producer chọn partition bằng `murmur2(key) % số partition` ([Producer](../fundamentals/producers.md)). Cùng key thì cùng partition, cùng partition thì đúng thứ tự. Không có key thì producer dán record vào một partition cho tới khi đầy batch rồi chuyển (sticky), không có thứ tự nào giữa các record.

Chọn key là chọn **đơn vị cần đúng thứ tự**: `order_id` nếu mọi sự kiện của một đơn phải tuần tự; `customer_id` nếu mọi đơn của một khách phải tuần tự (đổi lại khách lớn thành điểm nóng).

Ba cách key làm hỏng hệ thống, đều đã đo:

| Vấn đề | Số đo |
|---|---|
| Tăng số partition làm key đổi partition | Lab K3: tăng 6 lên 12 partition, 531/1 000 key chuyển sang partition khác; record mới của một key nằm ở partition khác record cũ, thứ tự theo key bị phá ([Producer](../fundamentals/producers.md)) |
| Một key quá nóng | Lab K41: key `hot` chiếm 50% số record, một partition nhận 65 257/120 001 record; group 3 consumer mất 19,5 s thay vì 14,4 s, hai consumer ngồi không từ giây thứ 7 ([Production mục 5.2](../operations/production.md)) |
| Join hai topic khác số partition | Lab K32: Kafka Streams không báo lỗi khi topology không có topic repartition, ghép đúng 6/20 ([Kafka Streams mục 8.2](../streams/kafka_streams.md)) |

Key nóng không sửa được bằng thêm partition hay consumer. Cách xử lý: chọn key mịn hơn (`order_id` thay vì `customer_id`) nếu nghiệp vụ cho phép; hoặc "muối" key (`customer_id + "-" + (n % 8)`) và chấp nhận mất thứ tự giữa các phần; hoặc tách khách lớn sang topic riêng.

<span id="chon-so-partition"></span>

### 4.2 Chọn số partition

| Yếu tố | Hướng |
|---|---|
| Thông lượng | Số partition ≥ thông lượng mục tiêu / thông lượng một consumer xử lý được |
| Song song | Consumer có ích trong một group ≤ số partition |
| Tăng sau này | Phá thứ tự theo key (lab K3): chọn dư từ đầu, hoặc chấp nhận tạo topic mới và chuyển |
| Quá nhiều | Mỗi partition là file, bộ nhớ, metadata, thời gian bầu leader; rebalance và khôi phục chậm hơn |
| Join | Các topic join với nhau phải cùng số partition (lab K32) |

Giảm số partition thì Kafka không cho; phải tạo topic mới.

<span id="compare-3-phong-cach-event-design"></span>

## 5. Ba kiểu sự kiện

| | Thông báo (notification) | Mang trạng thái (event-carried state transfer) | Event sourcing |
|---|---|---|---|
| Nội dung | "Đơn 123 đã tạo" + ID | Toàn bộ dữ liệu cần thiết | Mỗi thay đổi là một sự kiện; sự kiện là nguồn sự thật |
| Consumer cần thêm gì | Gọi API nguồn lấy chi tiết | Không | Dựng lại trạng thái bằng cách đọc lại sự kiện |
| Phụ thuộc lúc chạy | Cao: nguồn chết thì consumer kẹt | Thấp | Thấp |
| Kích thước | Nhỏ | Lớn | Lớn, giữ mãi |
| Hợp khi | Ít consumer, dữ liệu nhạy cảm không muốn lan | Microservice cần tự chủ | Cần lịch sử đầy đủ, audit, dựng lại |

```json
{"type": "OrderCreated", "order_id": "123"}
{"type": "OrderCreated", "order_id": "123", "customer_id": "c7", "items": [{"sku": "A", "qty": 2}], "total": "199000", "currency": "VND"}
```

Mang trạng thái là lựa chọn mặc định hợp lý cho microservice: consumer không phải gọi ngược, nguồn chết vẫn xử lý được. Hai lưu ý: dữ liệu cá nhân trong sự kiện lan tới mọi consumer và nằm lại theo retention (xóa schema không xóa dữ liệu, [Schema Registry mục 10](../ecosystem/schema_registry.md)); và số tiền nên là chuỗi hoặc số nguyên đơn vị nhỏ nhất, không phải số thực (Debezium mặc định còn biến `numeric` thành chuỗi base64, [Connect mục 9.2](../streams/connect.md)).

Event sourcing trên Kafka: topic là log sự kiện; trạng thái hiện tại là một KTable hoặc store dựng từ log. Cần retention vô hạn hoặc snapshot, và mọi phiên bản schema cũ phải còn đọc được (`BACKWARD_TRANSITIVE`).

<span id="how-delivery-semantics-cam-ket-giao-nhan-idempotent-consumer-consumer-xu-ly-lap-an-toan"></span>

## 6. Giao nhận và consumer idempotent

| Cam kết | Cơ chế | Số đo |
|---|---|---|
| Nhiều nhất một lần | Commit offset **trước** khi xử lý | Lab K7: consumer chết sau commit, trước khi xử lý: record mất |
| Ít nhất một lần | Commit **sau** khi xử lý | Lab K7: chết trước commit: record được xử lý lại |
| Đúng một lần trong Kafka | Transaction đọc–xử lý–ghi, consumer `read_committed` | Lab K6, K29: 0 bản trùng với `read_committed`; side effect ngoài Kafka vẫn có thể lặp |

Mỗi mắt xích của một hệ thống thật đều có thể gửi trùng, và đã đo được:

| Mắt xích | Trùng khi | Số đo |
|---|---|---|
| Producer | Retry sau khi broker đã ghi | Idempotence (mặc định từ 3.0) chặn trùng trong một phiên producer ([Producer](../fundamentals/producers.md)) |
| Connect source | Worker chết giữa hai lần flush offset | Lab K25: 3 491 845 bản trùng với mặc định ([Connect mục 4](../streams/connect.md)) |
| Kafka Streams at-least-once | Chết giữa hai lần commit | Lab K29: 11 820 bản trùng ở topic đầu ra |
| Consumer | Chết giữa xử lý và commit | Lab K7 |

Vì vậy "exactly-once toàn hệ thống" không có sẵn. Phía nhận phải chịu được trùng.

<span id="idempotent-consumer-xu-ly-at-least-once-an-toan"></span>

### 6.1 Consumer idempotent

Xử lý lại cùng một sự kiện không được gây tác dụng phụ lần hai:

- **Upsert theo khóa nghiệp vụ** thay vì insert: `INSERT ... ON CONFLICT (order_id) DO UPDATE`.
- **Bảng sự kiện đã xử lý**: ghi `event_id` vào bảng `processed_events` **trong cùng transaction** với thay đổi nghiệp vụ; trùng khóa thì bỏ qua.
- **So phiên bản**: sự kiện mang `version` hoặc `source.lsn` (Debezium); chỉ áp khi mới hơn bản đã có.

`event_id` phải sinh ở nguồn và ổn định khi phát lại. Không dùng `(topic, partition, offset)` làm khóa khử trùng: phát lại qua outbox, MM2 sang cụm khác, hay Connect gửi lại đều ra offset mới cho cùng một sự kiện.

<span id="components-cac-eda-pattern-goc-kafka"></span>

## 7. Các pattern

<span id="transactional-outbox-bang-su-kien-gui-i-trong-cung-transaction-nhat-quan-db-kafka"></span>

### 7.1 Transactional outbox

**Vấn đề dual write**: dịch vụ ghi database rồi gọi `producer.send`. Ghi database xong mà chết trước khi gửi: sự kiện mất. Gửi xong mà database rollback: sự kiện về một đơn không tồn tại. Không có transaction chung giữa database và Kafka.

**Outbox**: ghi sự kiện vào bảng `outbox` **trong cùng transaction** với dữ liệu nghiệp vụ. Một tiến trình khác chuyển bảng outbox sang Kafka.

```sql
BEGIN;
INSERT INTO orders(id, status, total) VALUES ('123', 'new', 199000);
INSERT INTO outbox(id, aggregatetype, aggregateid, type, payload)
  VALUES (gen_random_uuid(), 'Order', '123', 'OrderCreated', '{"order_id":"123", ...}');
COMMIT;
```

Chuyển bằng Debezium với SMT outbox event router: cột `aggregatetype` chọn topic (mặc định `outbox.event.<aggregatetype>`), `aggregateid` thành key, `payload` thành value, `id` thành header để khử trùng.

```json
"transforms": "outbox",
"transforms.outbox.type": "io.debezium.transforms.outbox.EventRouter",
"table.include.list": "public.outbox"
```

Mỗi mắt xích và tính chất của nó:

| Mắt xích | Tính chất | Số đo |
|---|---|---|
| Ghi đơn + outbox | Nguyên tử (một transaction database) | |
| Debezium đọc WAL | Không bỏ sót thay đổi đã commit; có thể gửi lại sau sự cố | Lab K27: snapshot rồi stream, đủ `c/u/d` ([Connect mục 9](../streams/connect.md)) |
| Slot giữ WAL khi connector dừng | Đĩa database tăng | Lab K27: 103 MB WAL vẫn bị giữ sau khi connector đã đọc kịp |
| Consumer | Phải idempotent theo `id` của outbox | Mục 6.1 |

Xóa dòng outbox đã gửi bằng job định kỳ (hoặc chỉ insert rồi xóa ngay trong cùng transaction: Debezium vẫn thấy insert trong WAL). Bảng outbox thường xuyên có ghi mới cũng giúp slot tiến.

Cách khác: polling publisher (job đọc bảng outbox theo thứ tự rồi gửi, đánh dấu đã gửi). Đơn giản hơn, không cần CDC, nhưng tải truy vấn lên database và độ trễ theo chu kỳ poll; đánh dấu "đã gửi" phải sau khi Kafka xác nhận, nếu không thì mất sự kiện khi chết giữa chừng.

<span id="cqrs-command-query-responsibility-segregation-tach-trach-nhiem-ocghi"></span>

### 7.2 CQRS

Tách phía ghi (nhận lệnh, kiểm tra nghiệp vụ, phát sự kiện) khỏi phía đọc (consumer dựng **read model** tối ưu cho truy vấn: Elasticsearch để tìm kiếm, ClickHouse để phân tích, KTable/ksqlDB table để tra theo key).

```text
lệnh ──► dịch vụ ghi ──► sự kiện (Kafka) ──► consumer ──► read model ◄── truy vấn
```

Read model trễ hơn phía ghi. Hai cách xử lý chuyện "vừa tạo xong mà tìm không thấy": API ghi trả về đủ dữ liệu để giao diện hiển thị ngay; hoặc API đọc chờ tới khi read model đạt phiên bản vừa ghi (read-your-writes). Read model dựng lại được bằng cách đọc lại topic từ đầu, nên retention phải đủ dài (hoặc topic compact). Read model trong ksqlDB có thể chưa sẵn sàng ngay sau khi server khởi động lại (lab K37: khoảng 30 s, [ksqlDB mục 2](../ecosystem/ksqldb.md)).

<span id="saga-chuoi-transaction-phan-tan-qua-event"></span>

### 7.3 Saga

Một luồng nghiệp vụ trải qua nhiều dịch vụ (giữ hàng, thu tiền, giao hàng) không có transaction chung. Saga là chuỗi transaction cục bộ, mỗi bước có **hành động bù** khi bước sau thất bại: thu tiền thất bại thì hủy giữ hàng.

| | Choreography | Orchestration |
|---|---|---|
| Cách chạy | Mỗi dịch vụ nghe sự kiện của dịch vụ khác và phản ứng | Một orchestrator gửi lệnh từng bước, nhận kết quả |
| Ưu | Không có điểm trung tâm | Trạng thái luồng ở một chỗ, dễ theo dõi, timeout tập trung |
| Nhược | Khó biết một đơn đang ở bước nào; thêm bước là sửa nhiều dịch vụ | Orchestrator là thành phần phải vận hành |

Hành động bù không phải rollback: tiền đã thu thì phải hoàn, email đã gửi thì không thu hồi được. Hành động bù cũng có thể thất bại và phải thử lại, nên cũng phải idempotent. Theo dõi các saga kẹt ở một bước quá lâu, không chỉ theo dõi dịch vụ còn sống.

<span id="dead-letter-queue-hang-oi-cach-ly-loi-dlq-retry-topics-topic-thu-lai-non-blocking-retry"></span>

### 7.4 Retry và dead letter queue

Một record luôn lỗi (poison pill) mà consumer cứ thử lại tại chỗ thì cả partition đứng: các record sau nó, kể cả của key khác, không được xử lý.

```text
orders ──lỗi──► orders-retry-5s ──lỗi──► orders-retry-1m ──lỗi──► orders-dlt
        (mỗi topic retry có consumer riêng, chờ đủ thời gian rồi mới xử lý lại)
```

- Lỗi tạm thời (database chậm) đáng thử lại; lỗi dữ liệu (JSON hỏng, thiếu trường) thì thử lại vô ích, đưa thẳng vào DLQ.
- Retry qua topic khác làm sự kiện của **cùng một key** có thể hoàn tất sai thứ tự: sự kiện 2 xử lý xong trong khi sự kiện 1 còn ở topic retry. Nếu thứ tự quan trọng, khi một key đang có sự kiện trong retry thì các sự kiện sau của key đó cũng phải vào retry.
- DLQ phải có người xem, có cảnh báo khi có record, và có cách phát lại. Connect DLQ kèm header mô tả lỗi (lab K26: offset, stage, lớp exception, [Connect mục 6](../streams/connect.md)). Spring Kafka có `@RetryableTopic` và `DeadLetterPublishingRecoverer` ([Java messaging](../../java/core/messaging.md)); Spring Kafka mặc định thử 10 lần rồi bỏ qua record (đã đo ở lab J43 của topic Java).

<span id="compacted-topic-topic-uoc-don-e-giu-ban-ghi-moi-nhat-theo-key-lam-tablestate"></span>

### 7.5 Topic compact làm bảng trạng thái

Topic với `cleanup.policy=compact` giữ (sau khi dọn) bản ghi mới nhất của mỗi key; tombstone (value `null`) đánh dấu xóa. Đọc từ đầu topic là dựng lại được trạng thái hiện tại: KTable, GlobalKTable, cache cục bộ.

Lab K15 cho thấy các điểm phải biết ([Storage mục 7](../internals/storage.md)): compaction chạy bất đồng bộ nên consumer vẫn có thể thấy nhiều phiên bản của một key; offset không được đánh số lại (để lại lỗ); tombstone còn nằm lại `delete.retention.ms` (mặc định 1 ngày) rồi mới biến mất, nên consumer đọc lại sau đó sẽ không biết key đã từng bị xóa.

## 8. Hợp đồng sự kiện

Sự kiện là API công khai giữa các đội. Đổi nó như đổi API:

- Schema trong registry, chế độ `BACKWARD_TRANSITIVE` nếu dữ liệu cũ còn được đọc lại; mọi trường thêm hoặc có thể bỏ đều có giá trị mặc định ([Schema Registry mục 6](../ecosystem/schema_registry.md)).
- Tắt `auto.register.schemas` ở producer; CI đăng ký schema có người duyệt (lab K35: producer tự đăng ký version mới mà không ai duyệt).
- Mỗi sự kiện có `event_id`, `event_type`, thời điểm xảy ra (khác thời điểm ghi Kafka), và nguồn.
- Đổi nghĩa một trường (không đổi kiểu) là thay đổi phá vỡ mà registry không bắt được: tạo trường mới thay vì dùng lại tên cũ.

## 9. Record lớn: claim check

Kafka không dành cho file. Record 1,5 MB bị chặn ở producer rồi ở broker cho tới khi nâng cả hai giới hạn (lab K40, [Production mục 3.2](../operations/production.md)); và một record lớn chiếm bộ nhớ ở producer, broker, consumer, làm chậm mọi record sau nó trong partition.

**Claim check**: lưu nội dung lớn vào object storage, sự kiện chỉ mang đường dẫn và checksum.

```json
{"type": "InvoicePdfGenerated", "invoice_id": "inv-9", "location": "s3://invoices/2026/12/inv-9.pdf", "sha256": "…", "bytes": 1832211}
```

Cái giá: consumer phụ thuộc object storage lúc chạy; vòng đời file (retention, xóa) phải quản riêng và không được ngắn hơn retention của topic.

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| Log đọc lại được thay vì hàng đợi xóa khi đọc | Nhiều consumer độc lập, dựng lại read model | Phải quản retention, dữ liệu cá nhân nằm lại |
| Thứ tự chỉ trong partition | Song song theo partition | Chọn key sai thì mất thứ tự (K3) hoặc dồn tải (K41) |
| At-least-once mặc định | Không mất dữ liệu | Mọi phía nhận phải idempotent (K7, K25, K29) |
| Outbox + CDC thay vì dual write | Không mất, không sự kiện "ma" | Thêm Connect, slot WAL phải theo dõi (K27) |
| Retry qua topic thay vì tại chỗ | Partition không đứng vì một record | Mất thứ tự trong cùng key |

<span id="trade-offs-anti-patterns"></span>

## 11. Đánh đổi và anti-pattern

<span id="trade-offs"></span>

### 11.1 Đánh đổi

- Được: tách rời dịch vụ, thêm consumer không sửa producer, đọc lại để sửa lỗi hay dựng hệ thống mới, chịu tải đột biến.
- Mất: nhất quán sau một lúc; luồng nghiệp vụ trải nhiều dịch vụ khó theo dõi (cần tracing theo `event_id`); thiết kế topic và key sai rất khó sửa sau.
- Chi phí cố định: schema registry, quy trình duyệt hợp đồng, giám sát lag/DLQ/slot, người trực.

<span id="anti-patterns"></span>

### 11.2 Anti-pattern

| Anti-pattern | Vì sao hỏng | Thay bằng |
|---|---|---|
| Kafka làm request/reply đồng bộ | Độ trễ không đoán được, phải tự ghép phản hồi | REST/gRPC cho câu hỏi cần trả lời ngay |
| Không đặt key khi cần thứ tự | Sự kiện của một đơn rải nhiều partition | Key = đơn vị cần thứ tự |
| Tăng partition topic có thứ tự theo key | Key đổi partition (K3) | Chọn dư từ đầu, hoặc topic mới + chuyển có kế hoạch |
| Một topic chứa mọi thứ | Không phân quyền, không retention riêng, schema hỗn loạn | Topic theo thực thể hoặc domain |
| Thử lại tại chỗ vô hạn | Cả partition đứng | Topic retry + DLQ |
| Dual write (ghi DB rồi `send`) | Mất sự kiện hoặc sự kiện "ma" | Outbox |
| Khử trùng bằng offset | Offset đổi khi phát lại | `event_id` từ nguồn |
| File trong record | Bộ nhớ, độ trễ, giới hạn kích thước (K40) | Claim check |
| Số tiền dạng số thực | Sai số làm tròn | Chuỗi hoặc số nguyên đơn vị nhỏ nhất |

<span id="real-world-production"></span>

## 12. Production

```text
order-service ──(outbox + Debezium)──► commerce.order (key = order_id, mang trạng thái, Avro, BACKWARD_TRANSITIVE)
   ├──► inventory-service   giữ hàng; idempotent theo event_id; lỗi tạm thời → retry topic
   ├──► payment-service     thu tiền; thất bại → PaymentFailed → saga hủy giữ hàng
   ├──► notification        email; @RetryableTopic → DLT có cảnh báo
   └──► analytics           Kafka Streams/ksqlDB đếm theo cửa sổ; sink sang ClickHouse
```

Cần theo dõi:

| Tín hiệu | Vì sao |
|---|---|
| Lag theo thời gian của từng group, từng partition | Phát hiện consumer chậm, key nóng (K41) |
| Số record trong DLQ | Lỗi dữ liệu cần người xem |
| `restart_lsn` của slot Debezium | Đĩa database (K27) |
| Tỉ lệ sự kiện trùng bị bỏ qua ở consumer | Phát hiện nguồn gửi lại bất thường |
| Saga kẹt quá thời hạn | Luồng nghiệp vụ hỏng dù dịch vụ còn sống |
| Lỗi tương thích schema ở CI | Hợp đồng bị phá trước khi tới production |

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Sự kiện của một đơn xử lý sai thứ tự | Khác key, khác topic, hoặc vừa tăng partition | Key, topic, lịch sử số partition |
| Một consumer chậm mãi, các consumer khác rảnh | Key nóng | Record mỗi partition (K41) |
| Cùng một email gửi hai lần | Consumer không idempotent; nguồn gửi lại | `event_id`, bảng đã xử lý |
| Có sự kiện về đơn không tồn tại | Dual write | Chuyển sang outbox |
| Read model thiếu bản ghi vừa tạo | Read model trễ | Read-your-writes, lag |
| Partition đứng ở một offset | Poison pill thử lại tại chỗ | Retry topic, DLQ |

## 13. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới vì sao Kafka chỉ bảo đảm thứ tự trong một partition, bằng ví dụ quầy thu ngân.
2. "Đơn đã hủy" và "đơn đã tạo" ở hai topic khác nhau. Consumer có thể thấy "hủy" trước "tạo" không?
3. Vì sao dual write có thể tạo sự kiện về một đơn không tồn tại?
4. Một consumer khử trùng bằng `(topic, partition, offset)`. Kể một tình huống nó xử lý trùng.
5. Lab K41: thêm consumer thứ tư vào group có giúp không?
6. **Dự đoán (chưa chạy trong lab):** retry qua topic với delay 5 s, ba sự kiện cùng key `o1` (tạo, thanh toán, giao) đến cách nhau 1 s, sự kiện "tạo" lỗi tạm thời một lần. Consumer hoàn tất chúng theo thứ tự nào?
7. **Phát biểu sai:** "Bật exactly-once ở Kafka Streams thì không cần consumer idempotent nữa." Sai ở đâu?
8. **Đổi một dữ kiện:** trong outbox, nếu job xóa dòng outbox ngay sau khi chèn (cùng transaction), Debezium còn phát được sự kiện không?

**Sai câu nào thì đọc lại:** câu 1, 2 → mục 3.1, 4.1; câu 3, 8 → mục 7.1; câu 4, 7 → mục 6; câu 5 → mục 4.1; câu 6 → mục 7.4.

??? note "Đáp án"
    1. Mỗi partition là một quầy, mỗi quầy phục vụ khách theo đúng thứ tự xếp hàng; giữa các quầy không có ai sắp xếp chung. Muốn hai việc đúng thứ tự thì phải xếp cùng quầy (cùng key, cùng topic). *(Cơ chế.)*
    2. Có: Kafka không bảo đảm thứ tự giữa hai topic; hai consumer (hoặc hai partition) chạy với tốc độ khác nhau. *(Cơ chế.)*
    3. Dịch vụ gửi sự kiện trước, rồi transaction database rollback (vi phạm ràng buộc, deadlock): sự kiện đã nằm trong Kafka, không rút lại được. *(Cơ chế.)*
    4. Connect source chết giữa hai lần flush offset và gửi lại hàng triệu record: mỗi bản gửi lại có offset mới. *(Đo được: lab K25, 3 491 845 bản trùng với offset khác nhau.)*
    5. Không: consumer giữ partition 6 vẫn phải xử lý 65 257 record; một partition chỉ một consumer trong group. *(Suy luận từ số đo K41.)*
    6. "Thanh toán" và "giao" hoàn tất trước (giây 2–3), "tạo" hoàn tất sau khoảng 5 s ở topic retry: sai thứ tự nghiệp vụ, trừ khi consumer đẩy luôn các sự kiện sau của `o1` vào retry. *(Suy luận từ cơ chế retry topic; chưa đo.)*
    7. Exactly-once của Streams chỉ bao record ghi vào Kafka và offset; consumer phía sau ghi database hay gửi email vẫn có thể bị xử lý lại khi chính nó chết giữa xử lý và commit. *(Đo được phần Streams: lab K29; phần consumer: lab K7.)*
    8. Có: Debezium đọc WAL, nơi insert vẫn được ghi dù dòng bị xóa ngay sau đó trong cùng transaction; event router phát insert và bỏ qua delete. *(Theo tài liệu Debezium outbox; lab K27 không đo outbox.)*

**Sau khi đối chiếu:** nếu sai câu 4, đọc lại bảng mắt xích ở mục 6 và số đo K25 trong `t03-eco-2026-12-30-r2`.

## 14. Thử trên máy

Bài này không có lab riêng; mọi số đo đến từ các lab sẵn có:

```bash
python docs/kafka/labs/run_lab.py --run --only K3,K6,K7 --output artifacts/runs/<run-id>        # key, transaction, commit
python docs/kafka/labs/run_eco_lab.py --run --only K25,K27,K32 --output artifacts/runs/<run-id>  # Connect trùng, Debezium, join
python docs/kafka/labs/run_ops_lab.py --run --only K40,K41 --output artifacts/runs/<run-id>      # record lớn, key nóng
```

!!! note "Kafka 3.x khác gì"
    - Producer idempotent và `acks=all` mặc định từ 3.0; trước đó producer có thể ghi trùng khi retry nếu không bật.
    - Partitioner mặc định từ 3.3 (KIP-794) dính một partition theo kích thước batch cho record không key; cùng key vẫn cùng partition như trước.
    - Share group (KIP-932, production-ready ở 4.2) cho kiểu hàng đợi: nhiều consumer cùng đọc một partition, xác nhận từng record, không có thứ tự; hợp cho việc độc lập từng record, không hợp khi cần thứ tự theo key.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Production](../operations/production.md): giám sát lag, ACL, giới hạn kích thước.
- [Kafka Streams](../streams/kafka_streams.md): dựng read model và aggregate trên Kafka.
- [Connect](../streams/connect.md): outbox qua Debezium.
- [Java enterprise patterns](../../java/patterns/patterns_enterprise.md), [Java messaging](../../java/core/messaging.md): cùng các pattern ở góc Spring.
