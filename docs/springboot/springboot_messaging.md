---
title: "Spring Boot Messaging *(nhắn tin bất đồng bộ)* – Deep Dive"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1, Spring Kafka 4.2.1 với Kafka 4.4.0 (broker KRaft nhúng trong lab), Spring AMQP 4.2.1, Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 13
---
# Spring Boot Messaging *(nhắn tin bất đồng bộ)* – Deep Dive

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Messaging trong Java](../java/core/messaging.md) (Kafka và RabbitMQ bên trong, lab J43), [Spring Boot Data](springboot_data.md) (transaction, sự kiện sau commit) · Học tiếp: [Scheduling & Async](springboot_scheduling.md), [Spring Boot Testing](springboot_testing.md)

**Bài này dành cho ai:** người viết service Spring Boot gửi hoặc nhận message qua Kafka hay RabbitMQ, hoặc dùng sự kiện trong ứng dụng. Bài này nói về **lớp Spring**: Spring Boot cấu hình gì, `KafkaTemplate` và listener container hành xử ra sao, và cách ghi database cùng gửi message cho đúng. Cơ chế của chính broker (log, offset, ack, exchange) nằm ở bài [Messaging trong Java](../java/core/messaging.md). Người mới đọc mục 1–4. Người đã đi làm đọc mục 3 (ba cách `send()` thất bại), mục 6–7 (dual write và outbox) và mục 4.3 (retry lặp lại tác dụng phụ).

**Học xong bạn làm được:**

1. Biết một lần gửi qua `KafkaTemplate` có thể thất bại theo ba đường nào, và viết code bắt đủ cả ba.
2. Giải thích vì sao ghi database rồi gửi message trong cùng một method `@Transactional` vẫn có thể gửi đi một sự kiện không có thật, và sửa bằng outbox.
3. Thiết kế consumer chịu được việc message đến nhiều lần.

**Nguồn:** [Spring Boot 4.2 – Apache Kafka support](https://docs.spring.io/spring-boot/4.2/reference/messaging/kafka.html), [AMQP](https://docs.spring.io/spring-boot/4.2/reference/messaging/amqp.html), [Spring Kafka – Sending messages](https://docs.spring.io/spring-kafka/reference/kafka/sending-messages.html), [Message listener containers](https://docs.spring.io/spring-kafka/reference/kafka/receiving-messages/message-listener-container.html), [Error handling](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html), [Non-blocking retries](https://docs.spring.io/spring-kafka/reference/retrytopic.html), [Transactions](https://docs.spring.io/spring-kafka/reference/kafka/transactions.html), [mã nguồn `KafkaTemplate` 4.2.1](https://github.com/spring-projects/spring-kafka/blob/v4.2.1/spring-kafka/src/main/java/org/springframework/kafka/core/KafkaTemplate.java), [Kafka – `max.block.ms`](https://kafka.apache.org/documentation/#producerconfigs_max.block.ms), [Spring Framework 7.1 – Application events](https://docs.spring.io/spring-framework/reference/7.1/core/beans/context-introduction.html), [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html), [Saga](https://microservices.io/patterns/data/saga.html), [Debezium – Outbox event router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html). Số đo: lab B14 trong [run_lab.py](labs/run_lab.py) (project `labs/asyncapp`, broker Kafka 4.4.0 chạy nhúng trong JVM của lab, H2 trong bộ nhớ), lần chạy `t12-lab-2026-12-29-r6` (B15 nhắc ở mục 12: `t12-lab-2026-12-29-r7`); lab J43 của topic Java (broker Kafka và RabbitMQ thật trong container).

---

## 1. Ba kiểu "gửi tin" trong một ứng dụng Spring Boot

<span id="what-messaging-trong-spring-boot-la-gi"></span>
<span id="why-tai-sao-can-messaging"></span>
<span id="components-ban-o-co-che"></span>
<span id="muc-luc"></span>

Một service đặt hàng muốn báo cho phần gửi email và phần tính điểm thưởng rằng "đơn 42 đã đặt". Nó có ba cách, khác nhau ở chỗ ai nhận được và tin còn sống sau khi máy sập hay không:

| Cách | Ai nhận | Tin còn sau khi ứng dụng sập? | Người gửi có chờ người nhận? |
|---|---|---|---|
| `ApplicationEventPublisher` + `@EventListener` | Bean trong **cùng** ứng dụng | Không: chỉ nằm trong bộ nhớ | Có: listener chạy ngay trên thread của người gửi |
| `@TransactionalEventListener` | Bean trong cùng ứng dụng, **sau** khi transaction commit | Không | Có, nhưng ở thời điểm commit |
| Broker (Kafka, RabbitMQ) qua `KafkaTemplate`, `RabbitTemplate` | Mọi service đăng ký, kể cả service khác | Có, khi broker đã nhận và lưu | Không |

Hai dòng đầu là **lời gọi method được tổ chức lại**, không phải messaging thật. Lab của bài [Spring Core](spring_core.md) cho thấy `@EventListener` chạy trên thread của người phát; listener ném exception thì người phát nhận exception đó, và listener đứng sau không chạy (lab J47 của topic Java). Thêm `@Async` thì listener chạy trên thread khác và exception không về người phát nữa (mục 6 bài [Scheduling & Async](springboot_scheduling.md)). Bài [Spring Boot Data](springboot_data.md) mục 7 có số đo cho `@TransactionalEventListener`: listener không chạy khi transaction rollback, và dữ liệu nó ghi sau commit bị mất nếu thiếu `REQUIRES_NEW`.

Phần còn lại của bài nói về dòng thứ ba: gửi qua broker.

<span id="3-eventlistener--transactionaleventlistener"></span>
<span id="howcomponents-3-eventlistener-transactionaleventlistener"></span>
<span id="31-application-events"></span>
<span id="32-eventlistener-variants"></span>
<span id="33-transactionaleventlistener-key-mechanics"></span>
<span id="34-ordered-event-handlers"></span>

**Thứ tự listener.** Nhiều `@EventListener` cho cùng một sự kiện chạy theo `@Order` (số nhỏ chạy trước); không có `@Order` thì đừng dựa vào thứ tự. Listener có thể lọc bằng `condition = "#event.amount > 1000"` (SpEL) và có thể trả về một sự kiện mới để phát tiếp. Những chi tiết này hữu ích, nhưng không đổi bản chất: mọi thứ vẫn nằm trong một JVM.

## 2. Spring Boot cấu hình sẵn gì cho Kafka

<span id="1-spring-kafka-deep"></span>
<span id="how-1-spring-kafka-deep"></span>
<span id="11-dependencies-config"></span>

Thêm `spring-boot-starter-kafka` và đặt `spring.kafka.bootstrap-servers`, Spring Boot tạo `ProducerFactory`, `KafkaTemplate`, `ConsumerFactory`, `ConcurrentKafkaListenerContainerFactory` (dùng cho mọi `@KafkaListener`) và `KafkaAdmin` (tạo các bean `NewTopic` lúc khởi động). Lab B14 đọc lại cấu hình thật của các bean đó:

| Thứ được cấu hình | Giá trị đo được | Nghĩa là |
|---|---|---|
| `AckMode` của container | `BATCH` | Offset được commit sau khi listener xử lý xong cả lô bản ghi mà một lần `poll()` trả về |
| Số consumer mỗi `@KafkaListener` (`concurrency`) | 1 | Một thread, một consumer cho mỗi listener |
| `enable.auto.commit` trong cấu hình consumer | không đặt | Container tự đặt `false` và tự commit theo `AckMode` (từ Spring Kafka 2.3, theo tài liệu listener container) |
| `auto.offset.reset` | không đặt | Dùng mặc định của Kafka là `latest`: consumer group mới **bỏ qua** message có sẵn (lab J43: đọc 0/10) |
| `acks` của producer | không đặt | Mặc định của Kafka client 4.4 là `all` |
| Error handler | `null` trên container | Container dùng `DefaultErrorHandler` mặc định: thử lại ngay 9 lần (tổng 10 lần), rồi **bỏ qua** message (lab J43) |
| `max.block.ms` của producer | 60 000 (mặc định Kafka) | `send()` có thể chặn tới 60 giây (mục 3) |
| `max.request.size` | 1 048 576 | Bản ghi lớn hơn 1 MiB bị producer từ chối ngay |

Các thuộc tính `spring.kafka.producer.*`, `spring.kafka.consumer.*`, `spring.kafka.listener.*` đổi những giá trị này. Thuộc tính Kafka không có tên riêng thì đặt qua `spring.kafka.producer.properties.<tên>` hoặc `spring.kafka.consumer.properties.<tên>`.

!!! warning "Dễ nhầm"
    "Spring Boot cấu hình Kafka an toàn sẵn rồi." Ba mặc định ở bảng trên cần quyết định có chủ ý: `auto.offset.reset` (service mới có cần đọc message cũ không), error handler (message lỗi sau 10 lần bị bỏ qua, offset vẫn commit, không có dead letter topic nếu bạn không cấu hình) và `max.block.ms` (một request web có thể treo 60 giây khi broker không tới được).

## 3. `KafkaTemplate.send()`: ba cách thất bại

<span id="12-producer"></span>

`send()` trả về `CompletableFuture<SendResult>`, nên nhiều người coi nó là "bắn rồi quên": gọi xong là xong, lỗi nếu có sẽ hiện ra đâu đó. Lab B14 gửi ba bản ghi, mỗi bản ghi hỏng theo một kiểu:

| Ca | `send()` trả về sau | Exception ném ra ngay tại `send()` | Future |
|---|---|---|---|
| Bản ghi 2 MB, vượt `max.request.size` 1 MiB của **producer** | 3 ms | **Có:** `KafkaException`, nguyên nhân `RecordTooLargeException` | (không có, vì `send()` đã ném) |
| Không có broker nào nghe ở địa chỉ cấu hình, `max.block.ms` = 3000 | **3002 ms** | **Có:** `KafkaException`, nguyên nhân `TimeoutException` | (không có) |
| Bản ghi 5 000 byte, topic đặt `max.message.bytes` = 1000 ở **broker** | 4 ms | Không | Thất bại với `RecordTooLargeException`, sau 14 ms |

Cả ba lỗi đều được `LoggingProducerListener` (producer listener mặc định của `KafkaTemplate`) ghi một dòng `ERROR`. Hai lỗi đầu được log trên thread `main`, lỗi thứ ba trên thread mạng của producer.

**Vì sao có ba đường.** Producer của Kafka kiểm một số lỗi ngay trong lúc gọi: bản ghi quá lớn, hoặc không lấy được metadata của topic (producer phải biết partition nằm ở broker nào trước khi xếp bản ghi vào hàng đợi). Với loại lỗi này, Kafka trả về một future **đã thất bại sẵn**. Mã nguồn `KafkaTemplate` 4.2.1 (dòng 856–865) kiểm `sendFuture.isDone()`; nếu future đã xong thì gọi `get()` và ném `KafkaException("Send failed")` ngay. Còn lỗi do **broker** trả lời thì đến sau, trên thread mạng, nên chỉ future biết.

Chờ metadata là lý do `send()` có thể **chặn**: producer chờ tối đa `max.block.ms` (mặc định 60 000 ms) để lấy metadata hoặc để có chỗ trong bộ đệm `buffer.memory`. Ca thứ hai đo đúng 3002 ms với giới hạn 3000.

```java
// Đủ ba đường: exception đồng bộ, lỗi trong future, và thời gian chặn có giới hạn
try {
    kafka.send("orders", order.id(), payload)
         .whenComplete((result, ex) -> {
             if (ex != null) failures.record(order.id(), ex);   // lỗi phía broker
         });
} catch (KafkaException e) {                                    // lỗi phía producer, hết max.block.ms
    failures.record(order.id(), e);
}
```

Khi việc gửi **phải** được xác nhận trước khi đi tiếp (ví dụ poller của outbox ở mục 7), dùng `send(...).get(5, TimeUnit.SECONDS)` và coi mọi exception là "chưa gửi". Trong request web, đặt `max.block.ms` nhỏ hơn timeout của request, để broker sập không giữ thread Tomcat 60 giây.

## 4. Consumer: listener container, commit và retry

<span id="13-consumer"></span>

### 4.1 Container làm gì

Mỗi `@KafkaListener` được bọc trong một **listener container**. Container chạy một vòng lặp trên thread riêng: `poll()` lấy một lô bản ghi, gọi method của bạn cho từng bản ghi, rồi commit offset theo `AckMode`. Với `BATCH` (mặc định), offset được commit sau khi cả lô xử lý xong. Ứng dụng sập giữa lô thì cả lô được giao lại cho consumer sau: đây là giao **ít nhất một lần** (at-least-once).

### 4.2 Khi listener ném exception

<span id="14-error-handling-dead-letter-topic"></span>

`DefaultErrorHandler` (mặc định) đưa consumer quay lại đúng bản ghi lỗi và thử lại ngay, tối đa 9 lần nữa. Lab J43 của topic Java đo trọn vòng: message "độc" được thử 10 lần, rồi bị bỏ qua và offset vẫn commit; không cấu hình gì thì message chỉ còn lại trong một dòng log. Thêm `DeadLetterPublishingRecoverer` thì message được ghi sang topic dead letter. Từ Spring Kafka 3.3 (Boot 3.4), tên mặc định của topic này là `<topic>-dlt`, trước đó là `<topic>.DLT`.

Thử lại ngay lập tức chỉ hợp với lỗi chớp nhoáng. Lỗi do dịch vụ phía sau đang sập cần chờ lâu hơn. Có hai cách:

- `DefaultErrorHandler` với `ExponentialBackOff`: consumer **dừng tại chỗ** trong lúc chờ, các bản ghi sau trong cùng partition cũng chờ theo. Chờ quá `max.poll.interval.ms` (mặc định 5 phút) thì Kafka coi consumer đã chết và chia lại partition.
- `@RetryableTopic` (non-blocking retries): bản ghi lỗi được chuyển sang các topic retry có độ trễ tăng dần, partition chính đi tiếp. Đổi lại, thứ tự giữa bản ghi lỗi và bản ghi sau nó không còn được giữ.

### 4.3 Retry lặp lại tác dụng phụ đã commit

Đây là bẫy khó thấy nhất. Listener trong lab B14 ghi một dòng vào bảng `ledger` (transaction riêng, commit ngay), rồi gọi một dịch vụ phía sau; dịch vụ này lỗi hai lần đầu:

| Listener | Số lần listener chạy | Số dòng `ledger` cho **một** message |
|---|---|---|
| Ghi thẳng | 3 | **3** |
| Ghi kèm kiểm tra trùng: chèn khóa message vào bảng `processed` (khóa chính) trong cùng transaction | 3 | **1** |

`DefaultErrorHandler` không biết listener đã làm gì trước khi ném exception. Nó chỉ giao lại bản ghi, nên mọi việc đã commit trong lần chạy trước bị làm lại. Cách sửa là **consumer idempotent**: ghi "đã xử lý message X" trong cùng transaction với tác dụng phụ, và bỏ qua khi thấy X rồi.

```java
@Transactional
public void record(String messageKey, Payment p) {
    try {
        jdbc.update("insert into processed(msg_key) values (?)", messageKey);   // khóa chính
    } catch (DuplicateKeyException alreadyDone) {
        return;                                                              // lần giao lại: bỏ qua
    }
    jdbc.update("insert into ledger(...) values (...)", ...);
}
```

Mẫu `try/catch` này chạy được trên H2 và SQL Server vì một câu lệnh lỗi không hủy cả transaction. Trên PostgreSQL, câu lệnh lỗi làm hỏng transaction hiện tại, nên dùng `insert ... on conflict do nothing` rồi kiểm số dòng bị ảnh hưởng (suy luận từ hành vi của PostgreSQL, chưa đo trong lab). Khóa message nên là một ID nghiệp vụ hoặc ID sự kiện do người gửi đặt, không phải offset: khi outbox gửi lại (mục 7), offset của bản sao là offset mới.

## 5. Concurrency và partition

<span id="15-consumer-group-rebalancing-partitioning"></span>

`spring.kafka.listener.concurrency=6` tạo 6 consumer cho mỗi listener. Nhưng trong một consumer group, mỗi partition chỉ giao cho **một** consumer. Lab B14, topic 3 partition:

| `concurrency` | Số consumer tạo ra | Partition mỗi consumer nhận |
|---|---|---|
| 6 | 6 | 1, 1, 1, 0, 0, 0 |
| 3 | 3 | 1, 1, 1 |

Ba consumer thừa vẫn giữ thread, kết nối tới broker và tham gia mỗi lần chia lại partition, nhưng không xử lý gì. Quy tắc: tổng số consumer của một group trên **mọi** instance không nên vượt số partition. Chạy 4 pod với `concurrency=3` trên topic 6 partition thì 6 consumer làm việc, 6 consumer ngồi chơi.

Thứ tự chỉ được giữ trong một partition, và bản ghi cùng key luôn vào cùng partition. Muốn mọi sự kiện của đơn 42 xử lý đúng thứ tự, dùng mã đơn làm key. Rebalance và các thông số liên quan nằm ở mục 3 bài [Messaging trong Java](../java/core/messaging.md).

<span id="16-kafka-streams-within-spring-boot"></span>

**Kafka Streams.** Với `@EnableKafkaStreams` và `spring.kafka.streams.application-id`, Spring Boot dựng `StreamsBuilder` để bạn khai báo topology (lọc, gộp, join theo cửa sổ thời gian). Streams hợp với tính toán liên tục trên luồng sự kiện; nó có kho trạng thái riêng và cách triển khai riêng. Lab của bài này không đo Streams.

## 6. Ghi database rồi gửi message: dual write

<span id="4-saga-pattern"></span>

Code dễ viết nhất trông thế này:

```java
@Transactional
public void placeOrder(Order o) {
    orders.save(o);
    kafka.send("orders", o.id(), "ORDER_PLACED");
    payment.charge(o);          // ném exception: thẻ bị từ chối
}
```

Lab B14 chạy đúng mẫu đó với bước thanh toán luôn lỗi: **bảng `orders` có 0 dòng, consumer nhận được 1 message**. Các service khác được báo "đơn đã đặt" cho một đơn không tồn tại.

Lý do: `@Transactional` chỉ quản lý kết nối database. `kafka.send()` đưa bản ghi cho producer ngay lập tức; producer gửi đi trong vài mili giây, không cần biết transaction database kết thúc thế nào. Đổi thứ tự cũng không khỏi: gửi **sau** khi commit (trong `@TransactionalEventListener(phase = AFTER_COMMIT)`) thì ứng dụng sập đúng lúc giữa commit và gửi sẽ để lại đơn hàng mà không ai được báo (suy luận từ thứ tự thao tác, chưa đo).

Kafka có transaction riêng: đặt `spring.kafka.producer.transaction-id-prefix` thì Spring Boot tạo `KafkaTransactionManager`. Nhưng transaction đó chỉ bao những gì nằm trong Kafka. Không có cơ chế nào commit nguyên tử cùng lúc một transaction database và một transaction Kafka; mọi cách đồng bộ hai bên (commit bên này rồi bên kia) đều còn khe hở khi sập ở giữa.

## 7. Outbox: ghi sự kiện vào database trước

<span id="5-outbox-pattern"></span>
<span id="howcomponents-5-transactional-outbox-hop-thu-i-trong-cung-db-transaction"></span>
<span id="51-problem-solution"></span>
<span id="52-outbox-table"></span>
<span id="53-implementation"></span>

Ý tưởng: đừng gửi message trong transaction nghiệp vụ. Hãy **ghi** sự kiện vào một bảng `outbox` trong cùng transaction với dữ liệu. Commit thì cả hai cùng có; rollback thì cả hai cùng mất. Một tiến trình riêng (poller) đọc các dòng chưa gửi, gửi lên broker, chờ broker xác nhận, rồi đánh dấu đã gửi.

```java
@Transactional
public void placeOrder(Order o) {
    orders.save(o);
    jdbc.update("insert into outbox(topic, msg_key, payload) values (?, ?, ?)", "orders", o.id(), "ORDER_PLACED");
    payment.charge(o);
}

@Scheduled(fixedDelay = 200)
@Transactional
public void publishOutbox() throws Exception {
    for (var row : jdbc.queryForList("select id, topic, msg_key, payload from outbox where sent_at is null order by id")) {
        kafka.send((String) row.get("TOPIC"), (String) row.get("MSG_KEY"), (String) row.get("PAYLOAD"))
             .get(5, TimeUnit.SECONDS);                                   // chỉ đánh dấu khi broker đã nhận
        jdbc.update("update outbox set sent_at = current_timestamp where id = ?", row.get("ID"));
    }
}
```

Lab B14 chạy đúng hai đoạn trên (poller 200 ms):

| Tình huống | Kết quả |
|---|---|
| Transaction đặt hàng rollback | Bảng `outbox` 0 dòng, consumer nhận 0 message |
| Transaction commit | Consumer nhận 1 message, khoảng 150 ms sau commit (do nhịp poller) |
| Poller gửi thành công rồi **lỗi trước khi đánh dấu** đã gửi | Consumer nhận **2** bản của cùng sự kiện; cuối cùng `outbox` không còn dòng chưa gửi |

Dòng thứ ba là cái giá của outbox: nó bảo đảm **ít nhất một lần**, không phải đúng một lần. Gửi thành công mà chưa kịp ghi `sent_at` thì lần quét sau gửi lại. Vì vậy outbox luôn đi kèm consumer idempotent (mục 4.3), với khóa là ID sự kiện ghi trong dòng outbox.

**Vận hành outbox:**

- **Nhiều instance cùng chạy poller** sẽ gửi trùng nhiều hơn nữa. Dùng ShedLock để chỉ một instance quét mỗi lần (lab B15 trong bài [Scheduling & Async](springboot_scheduling.md)), hoặc khóa từng dòng khi đọc (`SELECT ... FOR UPDATE SKIP LOCKED` trên PostgreSQL, hint `READPAST, UPDLOCK` trên SQL Server).
- **Dọn bảng:** xóa định kỳ các dòng đã gửi quá N ngày, nếu không bảng phình mãi và câu quét chậm dần. Đánh index cho cột `sent_at` (hoặc index lọc `where sent_at is null`).
- **Thứ tự:** poller gửi theo `id` tăng dần trong một luồng, nên thứ tự giữ được nếu chỉ một poller chạy và mọi sự kiện cùng thực thể dùng cùng key.

<span id="54-debezium-cdc-approach-production"></span>

**Outbox bằng CDC.** Thay cho poller, Debezium đọc **transaction log** của database (với SQL Server là bảng CDC, xem bài [Data movement của SQL Server](../sqlserver/integration/data_movement.md)) và đẩy mỗi dòng mới của bảng `outbox` lên Kafka; Outbox Event Router của Debezium định tuyến theo cột topic và key. Độ trễ thấp hơn và không có câu quét định kỳ, nhưng thêm một hệ thống phải vận hành (Kafka Connect, offset của connector). Đảm bảo vẫn là ít nhất một lần.

## 8. RabbitMQ với Spring AMQP

<span id="2-spring-amqp-deep"></span>
<span id="how-2-spring-amqp-deep"></span>
<span id="21-full-configuration"></span>
<span id="22-consumer-patterns"></span>
<span id="23-publisher-confirms-deep"></span>

Với `spring-boot-starter-amqp`, Spring Boot tạo `CachingConnectionFactory`, `RabbitTemplate`, `RabbitAdmin` (khai báo các bean `Queue`, `Exchange`, `Binding`) và container factory cho `@RabbitListener`. Lab J43 của topic Java đo các mặc định của Spring AMQP 4.2.1 trên RabbitMQ 4.4.2 thật. Hai mặc định cần đổi trước khi lên production:

| Mặc định | Hậu quả đo được (lab J43) | Thuộc tính Spring Boot để đổi |
|---|---|---|
| Listener ném exception thì message được **trả lại queue** và giao lại ngay | Một message lỗi được giao lại 18 805 lần trong 3 giây | `spring.rabbitmq.listener.simple.default-requeue-rejected=false` kèm dead letter exchange, hoặc `spring.rabbitmq.listener.simple.retry.enabled=true` |
| `convertAndSend` tới routing key không có queue nào | Trả về bình thường, message biến mất | `spring.rabbitmq.publisher-returns=true` và `spring.rabbitmq.template.mandatory=true` |

Muốn biết broker đã nhận message hay chưa, bật **publisher confirms**: `spring.rabbitmq.publisher-confirm-type=correlated`, rồi chờ `CorrelationData.getFuture()`. Vai trò của nó giống `send(...).get()` bên Kafka. Outbox, dual write và consumer idempotent ở mục 4.3, 6, 7 áp dụng y hệt cho RabbitMQ. Exchange, queue, ack, quorum queue: xem bài [Messaging trong Java](../java/core/messaging.md) mục 6–7 và topic [RabbitMQ](../rabbitmq/rabbitmq_fundamentals.md).

## 9. Saga: một nghiệp vụ trải qua nhiều service

<span id="howcomponents-4-saga-pattern-chuoi-giao-dich-phan-tan-co-hanh-ong-bu"></span>
<span id="41-choreography-saga"></span>
<span id="42-orchestration-saga-saga-orchestrator"></span>

Đặt hàng gồm ba service: trừ kho, thu tiền, giao hàng. Mỗi service có database riêng nên không có transaction chung. **Saga** chia nghiệp vụ thành chuỗi transaction cục bộ; mỗi bước có một **hành động bù** (compensation) để hoàn tác khi bước sau thất bại: thu tiền lỗi thì "hoàn kho".

| Kiểu | Cách điều phối | Hợp khi | Điểm yếu |
|---|---|---|---|
| Choreography | Mỗi service nghe sự kiện của service trước và tự phát sự kiện của mình | Ít bước (2–4), ít nhánh | Không ai nhìn thấy toàn bộ luồng; khó trả lời "đơn 42 đang ở bước nào" |
| Orchestration | Một orchestrator giữ trạng thái và gửi lệnh tới từng service | Nhiều bước, có nhánh, cần theo dõi và timeout | Orchestrator thành một service phải vận hành; dễ dồn logic nghiệp vụ vào nó |

Mỗi bước của saga là một transaction cục bộ cộng một sự kiện, nên chính là bài toán dual write ở mục 6: dùng outbox cho mỗi bước, và mọi service phải idempotent vì sự kiện có thể đến hai lần. Hành động bù phải chịu được việc chạy khi bước gốc chưa từng xảy ra (sự kiện đến lệch thứ tự). Phần này tổng hợp từ tài liệu mẫu thiết kế; lab không đo saga.

## 10. Vì sao thiết kế như vậy

<span id="compare-messaging-patterns"></span>
<span id="when-khi-nao-dung-co-che-nao"></span>
<span id="trade-offs"></span>

| Quyết định | Lý do của người thiết kế | Cái giá bạn trả |
|---|---|---|
| `send()` trả future thay vì chờ broker | Producer gom bản ghi thành lô, một request mạng gửi nhiều bản ghi; chờ từng bản ghi thì thông lượng rất thấp | Lỗi phía broker chỉ có trong future; bỏ qua future là mất lỗi |
| Producer chờ metadata tối đa `max.block.ms` | Không có metadata thì không biết gửi tới broker nào | `send()` "bất đồng bộ" có thể chặn 60 giây |
| `DefaultErrorHandler` thử lại tại chỗ rồi bỏ qua | Một message độc không được chặn cả partition mãi mãi | Không cấu hình dead letter thì message lỗi biến mất; retry lặp lại tác dụng phụ |
| Container tự commit theo lô, không dùng auto-commit của Kafka | Chỉ commit sau khi listener xử lý xong | Sập giữa lô thì cả lô được giao lại: at-least-once |
| Transaction database và broker tách rời | Hai hệ thống độc lập; commit hai pha (XA) đắt và ít broker hỗ trợ | Phải dùng outbox để database và message khớp nhau |
| Outbox giao ít nhất một lần | Đánh dấu "đã gửi" là một ghi riêng, có thể không kịp xảy ra | Consumer phải idempotent |

**Chọn nhanh:** cần báo cho bean trong cùng ứng dụng, mất tin khi sập cũng được, thì dùng sự kiện Spring. Cần báo cho service khác, hoặc không được mất tin, thì dùng broker kèm outbox. Cần nhiều service cùng hoàn thành một nghiệp vụ thì dùng saga, xây trên outbox và consumer idempotent.

## 11. Bảng chẩn đoán

<span id="production-checklist"></span>

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Service khác nhận sự kiện của đơn hàng không có trong database | Dual write: `send()` trong transaction đã rollback | Tìm `send()` nằm trong method `@Transactional`; chuyển sang outbox |
| Request web treo đúng khoảng 60 giây khi Kafka gặp sự cố | `send()` chặn chờ metadata, `max.block.ms` mặc định | Log có `TimeoutException`; giảm `max.block.ms` |
| Message "biến mất", log có `ERROR` của `LoggingProducerListener` | Lỗi phía broker trong future, code không đọc future | Thêm `whenComplete` hoặc `get()` |
| Bản ghi kế toán bị nhân đôi, nhân ba | Retry hoặc outbox giao lại, consumer không idempotent | Đếm theo ID sự kiện; thêm bảng `processed` |
| Message lỗi không còn ở đâu, offset vẫn tăng | `DefaultErrorHandler` bỏ qua sau 10 lần | Cấu hình `DeadLetterPublishingRecoverer` |
| Service mới triển khai không xử lý message cũ | `auto.offset.reset` mặc định `latest` | Đặt `earliest` cho group mới nếu cần đọc lại |
| Tăng `concurrency` mà thông lượng không tăng | Số consumer vượt số partition | So `concurrency × số instance` với số partition |
| Consumer bị chia lại partition liên tục | Xử lý một lô lâu hơn `max.poll.interval.ms`, hoặc backoff chặn quá lâu | Giảm `max.poll.records`, dùng `@RetryableTopic` |
| RabbitMQ: một message chạy vòng hàng nghìn lần mỗi giây | Requeue mặc định khi listener ném exception | `default-requeue-rejected=false` + dead letter exchange |

**Checklist trước khi lên production:** mọi `send()` có xử lý cả exception lẫn future; `max.block.ms` nhỏ hơn timeout của request; có dead letter topic hoặc queue và có người theo dõi nó; consumer idempotent theo ID sự kiện; không có `send()` nào trong transaction database (dùng outbox); `concurrency × số instance ≤ số partition`; bảng outbox có lịch dọn.

## 12. Tự kiểm tra kiểu Feynman

1. Giải thích cho đồng nghiệp mới vì sao `send()` trả về future mà vẫn có thể ném exception ngay tại chỗ gọi.
2. Method `@Transactional` lưu đơn hàng, gửi sự kiện, rồi ném exception. Trong database và trên topic còn lại gì? Vì sao `@Transactional` không "thu hồi" được message?
3. Outbox giải quyết vấn đề ở câu 2 thế nào, và vì sao nó vẫn có thể gửi một sự kiện hai lần?
4. Topic có 4 partition, ứng dụng chạy 3 instance với `concurrency=2`. Bao nhiêu consumer làm việc, bao nhiêu ngồi không?
5. Vì sao khóa chống trùng của consumer nên là ID sự kiện chứ không phải offset của Kafka?
6. **Dự đoán (chưa chạy trong lab):** lab B14, ca retry, nhưng `ledger.record()` và lời gọi dịch vụ phía sau cùng nằm trong **một** transaction (thêm `@Transactional` lên method listener và bỏ transaction riêng của `record`). Bảng `ledger` có bao nhiêu dòng sau 3 lần chạy?
7. **Phát biểu sai:** "Đặt `spring.kafka.producer.transaction-id-prefix` thì việc ghi database và gửi Kafka trong cùng method trở thành nguyên tử." Sửa lại cho đúng.
8. **Đổi một dữ kiện (chưa chạy trong lab):** lab B14, ca outbox, chạy hai instance cùng poller, không có ShedLock. Consumer nhận bao nhiêu bản của sự kiện `ok-order`?

**Sai câu nào thì đọc lại:** câu 1 → mục 3; câu 2, 7 → mục 6; câu 3, 8 → mục 7; câu 4 → mục 5; câu 5, 6 → mục 4.3.

??? note "Đáp án"
    1. Producer của Kafka kiểm một số lỗi ngay khi gọi (bản ghi quá lớn so với `max.request.size`, không lấy được metadata trong `max.block.ms`) và trả về future đã thất bại sẵn. `KafkaTemplate` thấy future đã xong thì gọi `get()` và ném `KafkaException`. Lỗi do broker trả lời thì đến sau, chỉ có trong future. Lab B14: bản ghi 2 MB ném ngay sau 3 ms; không có broker thì ném sau 3002 ms; topic giới hạn 1000 byte thì `send()` không ném gì, future thất bại sau 14 ms. (Đã đo.)
    2. Database: 0 dòng, vì transaction rollback. Topic: 1 message, vì `send()` đưa bản ghi cho producer ngay và producer gửi đi không cần biết transaction database. `@Transactional` chỉ quản lý kết nối database. Lab B14: `order_rows=0`, `messages_received=1`. (Đã đo.)
    3. Sự kiện được ghi vào bảng `outbox` trong cùng transaction nên rollback thì không có gì để gửi. Poller gửi rồi mới đánh dấu đã gửi; sập giữa hai việc đó thì lần quét sau gửi lại. Lab B14: transaction rollback thì 0 message; poller lỗi sau khi gửi thì consumer nhận 2 bản. (Đã đo.)
    4. 3 × 2 = 6 consumer cho 4 partition: 4 consumer mỗi cái một partition, 2 consumer không có partition. (Suy luận từ quy tắc một partition một consumer trong group; lab B14 đo trường hợp 6 consumer, 3 partition.)
    5. Bản sao do outbox gửi lại là một bản ghi mới trên topic, có offset mới. Chống trùng theo offset thì không nhận ra đó là cùng một sự kiện. ID sự kiện do người gửi đặt (ví dụ cột `id` của dòng outbox) giữ nguyên qua mọi lần gửi lại. (Suy luận từ cách outbox gửi lại.)
    6. Suy luận, chưa đo: 1 dòng. Hai lần đầu, lời gọi phía sau ném exception làm cả transaction rollback, kể cả dòng `ledger` vừa chèn; chỉ lần thứ ba commit. Đổi lại, nếu "dịch vụ phía sau" là một hệ thống khác (gọi HTTP, gửi email) thì nó vẫn bị gọi 3 lần, vì rollback database không hoàn tác được lời gọi ra ngoài.
    7. Transaction của Kafka chỉ bao các thao tác trên Kafka: các bản ghi gửi đi và offset của consumer. Database nằm ngoài. Không có cơ chế commit nguyên tử cả hai; muốn database và message khớp nhau thì dùng outbox. (Theo tài liệu Spring Kafka về transaction.)
    8. Suy luận, chưa đo: thường là 2, có thể nhiều hơn. Cả hai poller cùng đọc thấy dòng chưa gửi trong khoảng 200 ms, cùng gửi, cùng đánh dấu. Lab B15 cho thấy hai instance không khóa đều chạy mỗi nhịp (10 lần chạy trong 5 giây); ShedLock đưa về 1 lần mỗi nhịp.

**Sau khi đối chiếu:** nếu sai câu 2, 3 hoặc 6, hãy vẽ dòng thời gian của một đơn hàng: lúc nào database commit, lúc nào broker nhận bản ghi, lúc nào consumer xử lý. Đánh dấu chỗ máy có thể sập và hỏi: lúc đó database và topic khác nhau ở đâu?

## 13. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B14
```

Lab không cần container Kafka: broker KRaft chạy nhúng trong JVM của lab (`EmbeddedKafkaKraftBroker` của `spring-kafka-test`). Kết quả chính (r6): `send()` ném ngay với bản ghi quá lớn, chặn 3002 ms khi không có broker, chỉ thất bại trong future với lỗi phía broker; dual write để lại 0 đơn và 1 message; outbox gửi 0 message cho transaction rollback và 2 bản khi poller lỗi sau khi gửi; retry nhân 3 dòng `ledger`, consumer idempotent giữ 1; `concurrency=6` trên 3 partition để 3 consumer ngồi không. Thử thêm: câu 6 và 8 ở mục 12.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7 (Spring Kafka 2.8.11):** `DefaultErrorHandler` đã thay `SeekToCurrentErrorHandler` (error handler mặc định của các bản trước 2.8, theo tài liệu Spring Kafka 2.8), cũng thử lại 10 lần; `KafkaTemplate.send()` trả `ListenableFuture` thay vì `CompletableFuture`; thêm thẳng thư viện `spring-kafka`, chưa có `spring-boot-starter-kafka`.
    - **Boot 3.0–3.5 (Spring Kafka 3.x):** `send()` trả `CompletableFuture` (từ Spring Kafka 3.0); từ Spring Kafka 3.3 (Boot 3.4), topic dead letter mặc định đổi từ `.DLT` sang `-dlt`.
    - **Boot 4 (Spring Kafka 4.x, Kafka client 4.x):** có `spring-boot-starter-kafka`; auto-configuration nằm trong module `spring-boot-kafka`; Kafka 4 chỉ chạy KRaft (không còn ZooKeeper). `EmbeddedKafkaKraftBroker` tự ghi địa chỉ broker vào thuộc tính hệ thống `spring.kafka.bootstrap-servers` (mã nguồn 4.2.1, dòng 118 và 267), nên test Spring Boot không cần ánh xạ thủ công như hướng dẫn cũ.

## Học tiếp

<span id="ghi-chu-chu-e-tiep-theo"></span>

- [Messaging trong Java](../java/core/messaging.md): cơ chế bên trong Kafka và RabbitMQ, exactly-once, lab J43 trên broker thật.
- [Scheduling & Async](springboot_scheduling.md): poller của outbox, ShedLock, `@Async`.
- [Spring Boot Testing](springboot_testing.md): test listener với broker nhúng và Testcontainers.
