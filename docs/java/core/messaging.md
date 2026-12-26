---
title: "Messaging – Spring Kafka & Spring AMQP"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Kafka 4.4.0 (client kafka-clients và broker apache/kafka:4.4.0, KRaft một node), Spring Kafka 4.2.1, Spring AMQP 4.2.1, RabbitMQ 4.4.2; các bản Spring Boot 4.2.1 quản lý; JDK 21 (Temurin 21.0.12.1 trong image Maven); số đo lab J43; khung \"Java 11 khác gì\""
source_count: 17
---

# Messaging – Spring Kafka & Spring AMQP

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Networking & HTTP](networking_http.md), [Errors](errors.md) · Học tiếp: [Observability](observability.md), [SQL Server: Data movement](../../sqlserver/integration/data_movement.md).

**Bài này dành cho ai:** người viết producer và consumer cho Kafka hoặc RabbitMQ bằng Spring, và muốn biết khi nào message bị **mất**, khi nào bị **xử lý hai lần**, với cấu hình mặc định.

**Học xong bạn làm được:**

1. Giải thích offset, commit và consumer group, rồi chỉ ra chính xác thời điểm một message có thể mất hoặc lặp.
2. Liệt kê các mặc định nguy hiểm của client Kafka, Spring Kafka và Spring AMQP, mỗi cái kèm một số đo.
3. Thiết kế một luồng tiêu thụ "ít nhất một lần + xử lý idempotent" có dead letter, và biết khi nào cần outbox.

Nguồn: [Kafka: producer configs](https://kafka.apache.org/documentation/#producerconfigs), [consumer configs](https://kafka.apache.org/documentation/#consumerconfigs), [delivery semantics](https://kafka.apache.org/documentation/#semantics), [KIP-1030](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1030%3A+Change+constraints+and+default+values+for+various+configurations) (mặc định đổi ở Kafka 4.0); [Spring Kafka: error handling](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html), [Spring AMQP: exception handling](https://docs.spring.io/spring-amqp/reference/amqp/exception-handling.html). Số đo lấy từ lab **J43** (`docs/java/labs/c3app/src/main/java/lab/MqLab.java`), lần chạy `t11-lab-2026-12-26-r29`: broker Kafka 4.4.0 và RabbitMQ 4.4.2 thật, chạy trong một mạng Docker riêng. Lần chạy `r28` cho cùng kết quả (trừ số lần requeue, ghi ở §7); lần `r27` bị dừng giữa chừng do lỗi của chương trình lab. Cả hai được giữ lại.

<span id="1-spring-kafka"></span>
<span id="what-spring-kafka-la-gi"></span>

## 1. Kafka trong một hình: log, offset, group

Một **topic** Kafka gồm nhiều **partition**. Mỗi partition là một log chỉ ghi thêm vào cuối; mỗi message có một số thứ tự gọi là **offset**. Đọc không xóa message: message nằm đó tới khi hết thời hạn giữ (retention).

Một **consumer group** là một nhóm consumer cùng tên `group.id`. Kafka chia các partition cho các thành viên trong group: mỗi partition thuộc đúng một consumer. Mỗi group tự ghi lại "tôi đã đọc tới đâu" bằng cách **commit offset** vào topic nội bộ `__consumer_offsets`.

Hai câu hỏi quyết định mọi chuyện mất và lặp:

1. **Group mới bắt đầu đọc từ đâu?** Do `auto.offset.reset` quyết định, chỉ khi group chưa có offset nào.
2. **Commit lúc nào so với lúc xử lý xong?** Commit trước khi xử lý: chết giữa chừng là **mất**. Xử lý trước rồi commit sau: chết giữa chừng là **lặp**.

<span id="how-setup"></span>
<span id="how-producer"></span>

## 2. Producer: gửi đi thế nào là chắc

Lab J43 đọc cấu hình mặc định của client Kafka 4.4.0:

| Thuộc tính | Mặc định đo được | Ý nghĩa |
|---|---|---|
| `acks` | `all` (lưu nội bộ là `-1`) | Leader chờ mọi bản sao đồng bộ ghi xong rồi mới xác nhận |
| `enable.idempotence` | `true` | Broker loại bản ghi trùng khi producer gửi lại (cùng phiên producer) |
| `linger.ms` | **5** | Chờ tối đa 5 ms để gom batch; Kafka 4.0 đổi từ 0 sang 5 ([KIP-1030](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1030%3A+Change+constraints+and+default+values+for+various+configurations)) |
| `batch.size` | 16.384 byte | Kích thước một batch theo partition |
| `max.in.flight.requests.per.connection` | 5 | Tối đa 5 request chưa xác nhận; idempotence giữ đúng thứ tự trong giới hạn này |
| `delivery.timeout.ms` | 120.000 | Tổng thời gian cho một lần gửi, kể cả các lần thử lại |

Mặc định producer đã khá an toàn. Chỗ hay sai nằm ở code: `send()` trả `Future` ngay. Không đợi `Future`, cũng không truyền callback, thì lỗi gửi chỉ nằm trong `Future` mà không ai đọc.

```java
producer.send(new ProducerRecord<>("orders", orderId, json), (meta, ex) -> {
    if (ex != null) log.error("gửi thất bại {}", orderId, ex);   // không có callback thì lỗi này không ai thấy
});
```

**Thứ tự.** Kafka chỉ giữ thứ tự **trong một partition**. Message cùng key vào cùng partition. Lab J43 gửi 30 message xoay vòng 3 key: thứ tự theo từng key **giữ đúng**, thứ tự toàn cục **không** (consumer nhận `2, 5, 8, 11, ...` trước, tức hết partition này mới tới partition kia). Muốn các sự kiện của một đơn hàng đến đúng thứ tự thì dùng mã đơn hàng làm key.

<span id="how-consumer"></span>

## 3. Consumer: mặc định nào làm mất, mặc định nào làm lặp

Lab J43, cấu hình mặc định của consumer:

| Thuộc tính | Mặc định đo được |
|---|---|
| `enable.auto.commit` | `true`, mỗi 5.000 ms |
| `auto.offset.reset` | `latest` |
| `max.poll.records` | 500 |
| `max.poll.interval.ms` | 300.000 |
| `session.timeout.ms` | 45.000 |
| `isolation.level` | `read_uncommitted` |
| `group.protocol` | `classic` |

Năm thí nghiệm của lab J43 cho thấy từng mặc định ảnh hưởng thế nào:

| Thí nghiệm | Kết quả | Hậu quả |
|---|---|---|
| Topic đã có 10 message; một group **mới** với `auto.offset.reset` mặc định | Nhận **0** message; với `earliest` nhận đủ 10 | Service mới deploy bỏ qua mọi thứ đã có trong topic |
| Commit thủ công: xử lý 10, chỉ commit tới offset 5 rồi chết | Consumer sau nhận lại **5** message | Lặp: xử lý phải idempotent |
| Auto-commit bật: lấy 10 message, mới xử lý 3 thì ứng dụng tắt bình thường (`close()`) | Consumer sau nhận **0**: **mất 7** | `close()` commit vị trí đã *lấy*, không phải đã *xử lý* |
| `max.poll.interval.ms = 3.000`, xử lý một message mất 6.000 ms | `commitSync()` ném **`CommitFailedException`** | Consumer bị đá khỏi group; partition chuyển cho người khác; message bị xử lý lại |
| Producer giao dịch: 5 message rồi `abort`, 3 message rồi `commit` | Consumer mặc định đọc **8**; `read_committed` đọc **3** | Mặc định đọc cả message của giao dịch đã hủy |

!!! warning "Dễ nhầm"
    "Auto-commit chỉ có thể gây lặp". Lab J43 cho thấy nó gây **mất**: auto-commit ghi vị trí của những message `poll()` đã trả về. Xử lý chưa xong mà ứng dụng tắt (deploy, scale down) thì phần chưa xử lý bị coi như đã đọc. Spring Kafka tránh được chuyện này vì tự tắt `enable.auto.commit` và commit sau khi listener chạy xong (xem §4).

**Rebalance.** Khi một consumer vào hay rời group, hoặc bị coi là chết (không `poll()` trong `max.poll.interval.ms`, hay không gửi heartbeat trong `session.timeout.ms`), Kafka chia lại partition. Với giao thức `classic` và assignor mặc định của client 4.4 (`RangeAssignor`, đứng đầu danh sách mặc định `[RangeAssignor, CooperativeStickyAssignor]` trong [`ConsumerConfig`](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/consumer/ConsumerConfig.java)), mọi consumer trả hết partition rồi mới nhận lại, nên cả group dừng nhận trong lúc chia lại; với `CooperativeStickyAssignor`, việc chia lại diễn ra từng phần và chỉ partition đổi chủ mới bị dừng. Xử lý chậm là nguyên nhân phổ biến nhất của rebalance liên tục: giảm `max.poll.records` hoặc làm xử lý nhanh hơn, đừng chỉ tăng `max.poll.interval.ms`. Client 4.4 in thông báo rằng giao thức mới `group.protocol=consumer` (KIP-848) đã sẵn sàng cho production; lab J43 chạy với giao thức `classic` mặc định.

<span id="how-error-handling-retry"></span>

## 4. Spring Kafka: listener container và xử lý lỗi

Spring Kafka bọc consumer trong một **listener container**: một thread gọi `poll()`, gọi listener của bạn cho từng message, rồi commit. Mặc định container commit sau khi xử lý xong cả batch (`AckMode.BATCH`) và tự tắt auto-commit của client.

Khi listener ném exception, `DefaultErrorHandler` quyết định. Mặc định của nó là `FixedBackOff(0, 9)`: thử lại ngay, tối đa 9 lần ([`SeekUtils` 4.2.1](https://github.com/spring-projects/spring-kafka/blob/v4.2.1/spring-kafka/src/main/java/org/springframework/kafka/listener/SeekUtils.java)). Lab J43 gửi `a`, `poison`, `b`; listener luôn ném lỗi với `poison`:

| Error handler | Số lần gọi listener cho `poison` | Xử lý được | Offset đã commit | Dead letter |
|---|---|---|---|---|
| `new DefaultErrorHandler()` | **10** | `a, b` | 3 (tức đã qua `poison`) | **Không có**: message chỉ còn trong một dòng log `ERROR` |
| `DeadLetterPublishingRecoverer` + `FixedBackOff(0, 2)` | 3 | `a, b` | 3 | 1 message trong topic **`t-poison2-dlt`** |

Với cấu hình mặc định, message lỗi bị **bỏ qua sau 10 lần thử** và offset vẫn tiến lên. Muốn giữ message lỗi để xem lại thì phải cấu hình recoverer:

```java
@Bean
DefaultErrorHandler errorHandler(KafkaTemplate<Object, Object> template) {
    var recoverer = new DeadLetterPublishingRecoverer(template);   // ghi sang <topic>-dlt, cùng partition
    var backOff = new ExponentialBackOffWithMaxRetries(3);
    backOff.setInitialInterval(1_000);
    var handler = new DefaultErrorHandler(recoverer, backOff);
    handler.addNotRetryableExceptions(DeserializationException.class, ValidationException.class); // lỗi dữ liệu: thử lại vô ích
    return handler;
}
```

!!! warning "Dễ nhầm"
    Tên topic dead letter mặc định đã đổi. Spring Kafka 3.2.10 ghi sang `<topic>.DLT` ([mã nguồn 3.2.10](https://github.com/spring-projects/spring-kafka/blob/v3.2.10/spring-kafka/src/main/java/org/springframework/kafka/listener/DeadLetterPublishingRecoverer.java)); từ 3.3.0, kể cả 4.2.1, là `<topic>-dlt` ([mã nguồn 4.2.1](https://github.com/spring-projects/spring-kafka/blob/v4.2.1/spring-kafka/src/main/java/org/springframework/kafka/listener/DeadLetterPublishingRecoverer.java); lab J43: `t-poison2-dlt`). Nâng Spring Boot từ 3.3 lên 3.4 trở lên mà không đặt tên DLT rõ ràng, thì message lỗi chuyển sang topic mới, còn dashboard và cảnh báo vẫn theo dõi topic cũ.

Hai lưu ý nữa:

- Thử lại ngay lập tức (`FixedBackOff(0, ...)`) chỉ hợp với lỗi chớp nhoáng. Lỗi do dịch vụ phía sau đang sập cần backoff dài hơn. Với `DefaultErrorHandler`, mỗi lần thử là một lần giao lại: handler chờ **một** khoảng backoff trên thread của container, seek lại message, rồi lần `poll()` sau giao lại nó. Vì vậy chỉ một khoảng backoff (cộng thời gian xử lý phần còn lại của batch) phải nằm dưới `max.poll.interval.ms`, không phải tổng mọi lần thử. Khoảng chờ dài hơn thế thì dùng `ContainerPausingBackOffHandler` (tạm dừng container thay vì chặn thread) hoặc retry bằng topic phụ (`@RetryableTopic`) ([Spring Kafka: error handling](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html)).
- Lỗi đọc dữ liệu (deserialize) xảy ra **trước** listener. Bọc deserializer bằng `ErrorHandlingDeserializer`, nếu không container gặp lại đúng message đó mãi.

<span id="how-kafka-transactions-exactly-once"></span>

## 5. "Exactly once" thực ra là gì

Kafka có producer giao dịch (`transactional.id`): ghi vào nhiều partition, và commit offset của consumer, trong **một** giao dịch. Khi bên đọc dùng `isolation.level=read_committed`, chuỗi "đọc từ Kafka, xử lý, ghi ra Kafka" có kết quả như chạy đúng một lần ([delivery semantics](https://kafka.apache.org/documentation/#semantics)).

Giới hạn quan trọng: giao dịch này chỉ bao **những gì nằm trong Kafka**. Gửi email, gọi API thanh toán hay ghi vào SQL Server nằm ngoài giao dịch, nên vẫn có thể chạy hai lần. Và lab J43 cho thấy consumer mặc định (`read_uncommitted`) vẫn đọc cả message của giao dịch đã hủy: 8 so với 3. Bật giao dịch phía producer mà quên đổi `isolation.level` phía consumer thì không được gì.

Trong thực tế, cách bền nhất là **ít nhất một lần + xử lý idempotent**: lưu khóa của message đã xử lý (hoặc dùng khóa nghiệp vụ duy nhất trong DB), gặp lại thì bỏ qua.

<span id="2-spring-amqp-rabbitmq"></span>
<span id="how-setup_1"></span>
<span id="how-config-exchange-queue-binding"></span>

## 6. RabbitMQ: exchange, queue, ack

RabbitMQ khác Kafka ở chỗ gốc: message **bị xóa** khi consumer xác nhận (ack). Producer không gửi thẳng vào queue mà gửi vào một **exchange**; exchange dựa trên routing key và các **binding** để đưa message vào queue.

| Exchange | Định tuyến | Ví dụ |
|---|---|---|
| Default (`""`) | Routing key = tên queue | `convertAndSend("", "q.orders", msg)` |
| Direct | Routing key khớp đúng binding | `invoice.created` |
| Topic | Mẫu có `*`, `#` | `invoice.*.vn` |
| Fanout | Gửi tới mọi queue gắn vào | Phát thông báo |

Message bị giao lại khi consumer chưa ack mà kết nối mất. Lab J43: lấy 5 message ở chế độ ack thủ công, ack 2, rồi cắt kết nối: **3** message quay lại queue, cả 3 mang cờ `redelivered = true`.

<span id="how-producer-consumer"></span>

## 7. Spring AMQP: mặc định của listener container

Lab J43 với Spring AMQP 4.2.1:

| Mặc định | Giá trị đo được | Nguồn |
|---|---|---|
| Prefetch mỗi consumer | **250** | `DEFAULT_PREFETCH_COUNT` trong [`AbstractMessageListenerContainer`](https://github.com/spring-projects/spring-amqp/blob/v4.2.1/spring-rabbit/src/main/java/org/springframework/amqp/rabbit/listener/AbstractMessageListenerContainer.java) |
| Chế độ ack | `AUTO`: container ack khi listener chạy xong, reject khi listener ném lỗi | Cùng lớp |
| Reject thì requeue? | **Có** (`defaultRequeueRejected = true`) | Cùng lớp |

Hệ quả của dòng cuối, lab J43 với một message luôn làm listener ném lỗi:

| Cấu hình | Số lần listener nhận trong 3 giây | Message ở đâu |
|---|---|---|
| Mặc định | **18.805** (r28: 18.342) | Vẫn trong queue, tiếp tục vòng lặp |
| `setDefaultRequeueRejected(false)` + queue có dead letter exchange | **1** | Trong queue dead letter |

Một message lỗi đủ để một consumer quay vòng hơn 6.000 lần mỗi giây, đốt CPU và làm ngập log, trong khi các message phía sau phải chờ. Spring AMQP coi một số exception là "chí mạng" (lỗi chuyển đổi message...) và không requeue chúng ([exception handling](https://docs.spring.io/spring-amqp/reference/amqp/exception-handling.html)); exception nghiệp vụ thông thường thì có requeue. Cách xử lý: đặt `defaultRequeueRejected = false` (Spring Boot: `spring.rabbitmq.listener.simple.default-requeue-rejected=false`), cấu hình dead letter exchange cho queue, hoặc ném `AmqpRejectAndDontRequeueException` khi biết lỗi không thể tự hết.

**Message không tới được queue nào.** Lab J43: `convertAndSend("", "no.such.queue", ...)` trả về bình thường, và message biến mất. Bật `publisherReturns` trên connection factory và `mandatory = true` trên template thì broker trả message về và callback được gọi (lab J43: 1 lần). Muốn biết broker đã nhận message hay chưa thì cần thêm publisher confirms.

**Prefetch 250** nghĩa là một consumer có thể ôm tới 250 message chưa ack. Mỗi message xử lý lâu thì các consumer khác rảnh trong khi một consumer ôm hàng; nếu consumer đó chết, cả 250 message quay lại. Message nặng thì nên giảm prefetch (lab chưa đo ảnh hưởng này).

<span id="3-transactional-outbox-pattern"></span>
<span id="what-outbox-pattern-la-gi"></span>
<span id="how-implementation"></span>
<span id="how-debezium-cdc-production-grade-outbox"></span>

## 8. Ghi DB và gửi message: outbox

Code sau có lỗ hổng dù trông vô hại:

```java
@Transactional
void placeOrder(Order o) {
    orderRepo.save(o);
    kafka.send("orders", o.id(), toJson(o));   // gửi trong lúc giao dịch DB chưa commit
}
```

Nếu commit DB thất bại sau khi message đã gửi, các service khác nhận sự kiện về một đơn hàng không tồn tại. Nếu đảo thứ tự (commit rồi mới gửi) mà ứng dụng chết giữa hai bước, đơn hàng có mà sự kiện không. DB và broker là hai hệ thống, không có giao dịch chung.

**Outbox** giải quyết bằng cách ghi sự kiện vào một bảng `outbox` **trong cùng giao dịch DB** với dữ liệu nghiệp vụ. Một tiến trình khác đọc bảng đó và gửi ra broker: polling định kỳ, hoặc CDC đọc log giao dịch (Debezium). Tiến trình gửi có thể gửi lặp, nên bên nhận vẫn phải idempotent. Chi tiết cơ chế CDC, Debezium và cách làm outbox đúng trên SQL Server nằm ở [SQL Server: CDC ra Kafka](../../sqlserver/integration/data_movement.md#5-cdc-ra-kafka-debezium) và [Outbox pattern](../../sqlserver/integration/data_movement.md#7-outbox-pattern-khi-can-su-kien-nghiep-vu); bài này không lặp lại.

<span id="4-compare-trade-offs"></span>
<span id="compare-kafka-vs-rabbitmq"></span>

## 9. Kafka hay RabbitMQ

| Tiêu chí | Kafka | RabbitMQ |
|---|---|---|
| Message sau khi đọc | Vẫn nằm trong log tới hết retention | Bị xóa khi ack |
| Đọc lại quá khứ | Được (đổi offset) | Không |
| Nhiều hệ thống đọc cùng dữ liệu | Mỗi hệ thống một group, đọc độc lập | Mỗi hệ thống một queue riêng, message được nhân bản vào từng queue |
| Thứ tự | Theo partition (theo key) | Theo queue, mất khi có nhiều consumer hoặc requeue |
| Định tuyến linh hoạt | Hạn chế (topic, key) | Mạnh (exchange, binding, header) |
| Mở rộng consumer | Tối đa bằng số partition | Thêm consumer vào queue |
| Message lỗi | Không tự giao lại; phải tự quyết bỏ qua hay DLT (§4) | Requeue (mặc định Spring: vòng lặp, §7) hoặc dead letter |

<span id="trade-offs-messaging-patterns"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Group mới đọc từ `latest` | Consumer configs | Service mới không phải xử lý hàng triệu message cũ | Bỏ qua message có sẵn (lab J43: 0/10) |
| Auto-commit theo vị trí đã lấy | Consumer configs | Đơn giản, không phải gọi commit | Tắt giữa chừng là mất (lab J43: mất 7) |
| `read_uncommitted` mặc định | Consumer configs | Không chờ giao dịch, độ trễ thấp | Đọc cả message của giao dịch đã hủy (lab J43: 8 so với 3) |
| `linger.ms = 5` (Kafka 4.0) | KIP-1030 | Batch lớn hơn, thông lượng cao hơn | Thêm tối đa 5 ms độ trễ mỗi lần gửi |
| Spring Kafka bỏ qua message sau 10 lần thử | `SeekUtils` | Một message lỗi không chặn cả partition | Mất message nếu không cấu hình DLT (lab J43) |
| Spring AMQP requeue khi lỗi | `AbstractMessageListenerContainer` | Lỗi tạm thời tự được thử lại | Lỗi vĩnh viễn thành vòng lặp (lab J43: 18.805 lần trong 3 giây) |
| Message không định tuyến được thì bị bỏ | Hành vi của RabbitMQ | Producer không phải chờ | Mất message trong im lặng nếu không có `mandatory` (lab J43) |

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Service mới deploy không thấy message cũ | `auto.offset.reset=latest` với group mới | Lab J43; `kafka-consumer-groups.sh --describe` |
| Sau khi deploy hoặc scale down, thiếu một số message | Auto-commit commit vị trí đã lấy | Lab J43; so offset đã commit với log xử lý |
| Message bị xử lý hai lần | Chết sau xử lý, trước commit; hoặc rebalance | Lab J43; thêm idempotency key |
| `CommitFailedException`, rebalance liên tục | Xử lý một batch lâu hơn `max.poll.interval.ms` | Lab J43; giảm `max.poll.records` |
| Consumer thấy dữ liệu của giao dịch đã hủy | `isolation.level` mặc định | Lab J43; đặt `read_committed` |
| Log `Backoff ... exhausted`, rồi message biến mất | `DefaultErrorHandler` không có recoverer | Lab J43; cấu hình `DeadLetterPublishingRecoverer` |
| Sau khi nâng Spring Boot, topic `.DLT` không còn message mới | Tên DLT mặc định đổi thành `-dlt` (Spring Kafka 3.3) | Lab J43; liệt kê topic, đặt destination resolver rõ ràng |
| RabbitMQ: một consumer 100% CPU, log lặp cùng một lỗi | Message lỗi bị requeue vô hạn | Lab J43; `rabbitmqctl list_queues messages_unacknowledged`; tắt requeue |
| RabbitMQ: producer báo gửi thành công mà queue trống | Sai routing key, message không định tuyến được | Lab J43; bật `mandatory` + returns |

## 12. Tự giải thích theo Feynman

1. Offset, commit và consumer group là gì? Dùng ba chữ đó giải thích vì sao Kafka cho đọc lại quá khứ còn RabbitMQ thì không.
2. Commit trước khi xử lý thì nguy cơ là gì? Commit sau khi xử lý thì sao?
3. Vì sao auto-commit có thể làm **mất** message dù tên gọi nghe như an toàn?
4. Một service mới với group mới không thấy 10 message đã có trong topic. Vì sao, và sửa thế nào?
5. Vì sao `DefaultErrorHandler()` mặc định có thể làm mất message, còn listener container của Spring AMQP mặc định lại làm quay vòng?
6. **Dự đoán (chưa chạy trong lab):** trong thí nghiệm `poison` của lab J43, đổi error handler thành `new DefaultErrorHandler(new FixedBackOff(1000, 9))` và để `max.poll.interval.ms = 5000`. Chuyện gì xảy ra?
7. **Phát biểu sai:** "Bật `transactional.id` ở producer là consumer sẽ không bao giờ thấy dữ liệu của giao dịch đã hủy". Sửa lại.
8. **Đổi một dữ kiện:** thí nghiệm "lấy 10, xử lý 3 rồi tắt" của lab J43 chạy lại, nhưng ứng dụng bị `kill -9` thay vì tắt bình thường, và đã qua hơn 5 giây kể từ lần `poll()` trước. Kết quả có còn là mất 7 không?

**Sai câu nào thì đọc lại:** câu 1 → §1, §6 · câu 2 → §1, §3 · câu 3 → §3 · câu 4 → §3 · câu 5 → §4, §7 · câu 6 → §3, §4 · câu 7 → §5 · câu 8 → §3.

??? note "Đáp án"
    1. Offset là số thứ tự của message trong một partition; consumer group là một nhóm đọc chung tên; commit là ghi lại "group này đã đọc tới offset nào". Kafka không xóa message khi đọc, nên đổi offset là đọc lại. RabbitMQ xóa message khi ack, nên không còn gì để đọc lại.
    2. Commit trước, chết giữa chừng: message chưa xử lý bị coi như đã đọc, tức **mất**. Xử lý trước, chết trước khi commit: lần sau đọc lại, tức **lặp** (lab J43: 5 message được giao lại).
    3. Auto-commit ghi vị trí của những message `poll()` đã trả về, kể cả khi `close()`. Lab J43: lấy 10, xử lý 3, tắt bình thường, consumer sau nhận 0, tức mất 7.
    4. Group chưa có offset nên `auto.offset.reset` quyết định, và mặc định là `latest`: bắt đầu từ cuối log (lab J43: 0/10). Đặt `earliest` cho group cần đọc từ đầu, hoặc đặt offset bằng công cụ trước khi chạy.
    5. `DefaultErrorHandler` mặc định thử 10 lần (`FixedBackOff(0, 9)`) rồi bỏ qua và commit tiếp; không có recoverer thì message chỉ còn trong log (lab J43). Spring AMQP mặc định reject có requeue, nên message quay lại đầu queue ngay (lab J43: 18.805 lần trong 3 giây).
    6. Không có rebalance. Mỗi lần thử là một lần giao lại: handler chờ 1 giây, seek lại `poison`, và lần `poll()` sau giao lại nó, nên khoảng cách giữa hai lần `poll()` chỉ khoảng 1 giây cộng thời gian xử lý, dưới 5.000 ms. `poison` được gọi 10 lần cách nhau khoảng 1 giây, rồi bị ghi log và bỏ qua, và `b` được xử lý. Rebalance chỉ xảy ra khi **một** khoảng backoff (cộng xử lý phần còn lại) vượt `max.poll.interval.ms`; khi đó dùng `ContainerPausingBackOffHandler` hoặc `@RetryableTopic`. (Suy luận từ [Spring Kafka: error handling](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html), mục back off handler, và hành vi `max.poll.interval.ms` đo ở lab J43; lab chưa chạy biến thể này.)
    7. Giao dịch chỉ đánh dấu message nào thuộc giao dịch đã hủy. Consumer phải đặt `isolation.level=read_committed` mới bỏ qua chúng; mặc định `read_uncommitted` vẫn đọc (lab J43: 8 so với 3).
    8. Không nhất thiết. `kill -9` không chạy `close()`, nên không có lần commit lúc tắt. Auto-commit chỉ commit trong lần `poll()` kế tiếp sau mỗi 5 giây; nếu sau lần `poll()` lấy 10 message chưa có lần `poll()` nào khác, offset của 10 message đó chưa được commit, và consumer sau nhận lại cả 10 (lặp thay vì mất). Kết quả phụ thuộc thời điểm commit gần nhất. (Suy luận từ cơ chế auto-commit; lab J43 chỉ chạy ca tắt bình thường.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (auto-commit hay thủ công, `latest` hay `earliest`, requeue hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 13. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r29`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J43
```

Runner tạo một mạng Docker riêng, chạy `apache/kafka:4.4.0` (KRaft một node) và `rabbitmq:4.4.2`, chờ cả hai sẵn sàng, rồi build `c3app/` và chạy `MqLab` trong cùng mạng. Mật khẩu RabbitMQ được sinh mới cho mỗi lần chạy, truyền qua env-file tạm và bị xóa khỏi output. Hai broker và mạng bị xóa khi chạy xong, kể cả khi lỗi. Lần chạy `r27` dừng giữa chừng vì chương trình lab dựng `OffsetAndMetadata(-1)` (offset âm không hợp lệ), và có thêm một kiểm tra viết sai (chờ `acks=all` trong khi client lưu giá trị đó dưới dạng `-1`). Lần `r28` chạy đủ; sau đó phần kiểm tra được tách thành hàm `j43_checks` và thêm kiểm tra tên topic DLT, nên chạy lại thành `r29`. Các lần đó đều được giữ.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8; ảnh hưởng của prefetch 250 khi mỗi message xử lý lâu.

!!! note "Java 11 khác gì"
    Từ Kafka 4.0, broker và công cụ cần Java 17, còn client vẫn chạy trên Java 11 ([KIP-1013](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1013%3A+Drop+broker+and+tools+support+for+Java+11+in+Kafka+4.0+%28deprecate+in+3.7%29)). Vì vậy ứng dụng Java 11 vẫn dùng được client 4.4 và mọi mặc định ở §2–§3. Spring Kafka 4.x và Spring AMQP 4.x đi cùng Spring Boot 4, cần Java 17. Dự án Java 11 thường ở Spring Boot 2.7 (quản lý Spring Kafka 2.8.11), nơi DLT mặc định là `<topic>.DLT`, và client Kafka 3.x có `linger.ms = 0` (KIP-1030 đổi thành 5 ở 4.0). Đọc lại bảng §10 khi nâng cấp từ dòng đó.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 14. Học tiếp

- [SQL Server: Data movement](../../sqlserver/integration/data_movement.md): CDC, Debezium và outbox trên SQL Server.
- [Observability](observability.md): đo độ trễ của consumer và theo vết một message qua nhiều service.
- [Errors](errors.md): exception nào nên thử lại, exception nào không.
- [gRPC & Protobuf](grpc_protobuf.md): khi cần gọi đồng bộ thay vì gửi message.
