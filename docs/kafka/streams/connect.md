---
title: "Kafka Connect & CDC – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka Connect 4.4.0 (distributed mode); Debezium PostgreSQL connector 3.8.0 on PostgreSQL 17; Kafka 3.x differences are marked"
source_count: 17
---
# Kafka Connect & CDC – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Producer](../fundamentals/producers.md) (idempotence, transaction), [Consumer](../fundamentals/consumers.md) (group, commit offset), [Storage](../internals/storage.md) (mục 7 về compaction) · **Học tiếp:** [Kafka Streams](kafka_streams.md), [Schema Registry](../ecosystem/schema_registry.md)

**Bài này dành cho ai:** người phải đưa dữ liệu từ database, file, hệ thống khác vào Kafka (hoặc từ Kafka ra) và cần biết khi nào dữ liệu bị gửi trùng, bị bỏ qua, hoặc làm database đầy đĩa.

**Học xong bạn làm được:**

1. Lần theo một record từ hệ thống nguồn qua connector, converter, SMT tới topic, và chỉ ra chỗ nào Connect ghi lại "đã đọc tới đâu".
2. Dự đoán số bản trùng khi một worker chết, và chọn giữa chấp nhận trùng, flush offset dày hơn hay exactly-once source.
3. Vận hành CDC bằng Debezium mà không làm database giữ WAL tới đầy đĩa, và không làm mất record lỗi trong im lặng.

**Nguồn:** [Kafka Connect user guide 4.4](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect configs 4.4](https://kafka.apache.org/44/configuration/kafka-connect-configs/), [KIP-618](https://cwiki.apache.org/confluence/display/KAFKA/KIP-618%3A+Exactly-Once+Support+for+Source+Connectors), [KIP-875](https://cwiki.apache.org/confluence/display/KAFKA/KIP-875%3A+First-class+offsets+support+in+Kafka+Connect), [KIP-1209](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1209:+Add+configuration+to+control+internal+topic+creation+in+Kafka+Connect), [KIP-1188](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1188%3A+New+ConnectorClientConfigOverridePolicy+with+allowlist+of+configurations), [`DistributedConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/connect/runtime/src/main/java/org/apache/kafka/connect/runtime/distributed/DistributedConfig.java), [`ConnectorConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/connect/runtime/src/main/java/org/apache/kafka/connect/runtime/ConnectorConfig.java), [`SourceTaskOffsetCommitter.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/connect/runtime/src/main/java/org/apache/kafka/connect/runtime/SourceTaskOffsetCommitter.java), [`WorkerSinkTask.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/connect/runtime/src/main/java/org/apache/kafka/connect/runtime/WorkerSinkTask.java), [`FileStreamSourceConnector.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/connect/file/src/main/java/org/apache/kafka/connect/file/FileStreamSourceConnector.java), [Debezium PostgreSQL connector 3.8](https://debezium.io/documentation/reference/3.8/connectors/postgresql.html), [PostgreSQL 17: `pg_replication_slots`](https://www.postgresql.org/docs/17/view-pg-replication-slots.html), [PostgreSQL 17: `REPLICA IDENTITY`](https://www.postgresql.org/docs/17/sql-altertable.html), lab K24, K26 (`artifacts/runs/t03-eco-2026-12-30-r1`), K25 (`-r2`), K27 (`-r3`).

<span id="what-kafka-connect-la-gi"></span>

## 1. Bài toán: chép dữ liệu vào và ra Kafka

Hầu hết dữ liệu không sinh ra trong Kafka. Đơn hàng nằm trong Postgres, log nằm trong file, chỉ số nằm trong một API. Muốn đưa chúng vào Kafka, bạn có thể tự viết một chương trình: đọc nguồn, gọi `producer.send`, rồi nhớ "đã đọc tới đâu" để lần sau đọc tiếp. Viết xong một lần thì dễ. Khó là những gì đến sau: chương trình chết giữa chừng thì đọc lại từ đâu, chạy nhiều bản để chịu lỗi thì chia việc thế nào, đổi định dạng dữ liệu thì sửa ở đâu, có hai chục nguồn thì có hai chục chương trình phải bảo trì.

**Kafka Connect** là phần khung làm sẵn những việc lặp lại đó. Bạn chỉ khai báo bằng JSON: "đọc bảng này, ghi vào topic kia". Connect lo chạy, chia việc, nhớ vị trí, khởi động lại khi lỗi.

- **Source connector** đọc hệ thống ngoài, ghi vào Kafka.
- **Sink connector** đọc Kafka, ghi ra hệ thống ngoài.
- **CDC** (change data capture) là một loại source connector đọc nhật ký giao dịch của database (WAL của Postgres, binlog của MySQL) thay vì truy vấn cả bảng. **Debezium** là bộ CDC phổ biến nhất chạy trên Connect.

Câu hỏi xuyên suốt bài: Connect ghi lại vị trí đã đọc ở đâu và khi nào. Gần như mọi lỗi "trùng dữ liệu" hay "mất dữ liệu" của Connect đều quy về câu hỏi đó.

<span id="components-connect-architecture"></span>

## 2. Bốn vai: worker, connector, task, converter

| Vai | Là gì | Ví von |
|---|---|---|
| **Worker** | Một tiến trình JVM chạy Connect. Nhiều worker cùng `group.id` tạo thành một cụm Connect | Tòa nhà |
| **Connector** | Một công việc logic: cấu hình + logic chia việc. Không tự chép dữ liệu | Quản đốc |
| **Task** | Đơn vị chép dữ liệu thật, do connector tạo ra. Connector quyết định tạo bao nhiêu task, tối đa `tasks.max` | Công nhân |
| **Converter** | Đổi giữa kiểu dữ liệu của Connect (`Struct`, `Schema`) và byte trong Kafka | Phiên dịch |

Một record của source connector đi qua các bước sau:

```text
hệ thống nguồn ──poll()──► SourceTask ──SourceRecord──► SMT ──► converter ──bytes──► producer ──► topic
                              │
                              └── mỗi record mang theo "source offset" (vị trí trong nguồn)
                                  ──► được ghi vào topic offsets khi worker flush (mặc định 60 s/lần)
```

Sink thì ngược lại: consumer đọc topic, converter đổi byte thành `SinkRecord`, SMT biến đổi, `SinkTask.put()` ghi ra đích; offset của consumer group được commit định kỳ, cũng theo `offset.flush.interval.ms`.

`tasks.max` là trần, không phải số task chắc chắn có. Connector đọc một file chỉ có thể tạo một task, vì một file không chia cho hai người đọc được. Lab K24 đặt `tasks.max=4` cho FileStreamSource và nhận về 1 task.

!!! warning "Dễ nhầm"
    Converter không phải serializer của producer. Connector làm việc với `Struct` của Connect; converter mới quyết định byte trên Kafka là JSON, Avro hay chuỗi. Cùng một connector JDBC, đổi `value.converter` từ `JsonConverter` sang `AvroConverter` là đổi hoàn toàn định dạng trong topic.

<span id="how-distributed-mode-setup"></span>

## 3. Distributed mode: cụm Connect sống nhờ ba topic

Ở **standalone mode**, một worker chạy một mình, cấu hình connector nằm trong file, offset nằm trong file cục bộ. Worker chết là mọi thứ dừng. Dùng cho thử nghiệm.

Ở **distributed mode**, các worker cùng `group.id` tham gia một group (giống consumer group, có rebalance). Mọi trạng thái nằm trong ba topic của Kafka, nên worker nào cũng có thể nhận lại task của worker đã chết:

| Topic | Chứa gì | Mặc định (Kafka 4.4) |
|---|---|---|
| `config.storage.topic` | Cấu hình connector, số task | 1 partition, RF 3, compact |
| `offset.storage.topic` | Source offset của mọi source connector | 25 partition, RF 3, compact |
| `status.storage.topic` | Trạng thái connector/task (RUNNING, FAILED…) | 5 partition, RF 3, compact |

Lab K24 xác nhận số partition và `cleanup.policy=compact` của ba topic (1, 25 và 5 partition, cả ba `cleanup.policy=compact`). Topic config chỉ có một partition vì mọi worker phải đọc cấu hình theo đúng một thứ tự.

RF mặc định là 3. Trên cụm chỉ có một broker, worker để mặc định không tạo được topic nào (lab K24): log lặp lại `Unable to replicate the partition 3 time(s): The target replication factor of 3 cannot be reached because only 1 broker(s) are registered`, trong khi cổng REST vẫn trả `GET /connectors` bằng HTTP 200 và lệnh `POST` tạo connector treo quá 90 giây không có phản hồi. Worker trông như còn sống nhưng không làm được gì; kiểm tra sức khỏe chỉ gọi `GET` sẽ không phát hiện ra. Kafka 4.4 thêm `internal.topics.automatic.creation.enable` (KIP-1209, mặc định `true`) và công cụ `connect-internal-topics.sh` để tạo ba topic này trước, có kiểm soát.

```properties
# worker.properties – phần cốt lõi của một worker distributed
bootstrap.servers=broker1:9092,broker2:9092,broker3:9092
group.id=connect-cluster                    # cùng group = cùng cụm
config.storage.topic=connect-configs
offset.storage.topic=connect-offsets
status.storage.topic=connect-status
config.storage.replication.factor=3
offset.storage.replication.factor=3
status.storage.replication.factor=3
key.converter=org.apache.kafka.connect.storage.StringConverter
value.converter=io.confluent.connect.avro.AvroConverter      # cần Schema Registry
value.converter.schema.registry.url=http://schema-registry:8081
offset.flush.interval.ms=60000              # mặc định; xem mục 4
listeners=http://:8083
rest.advertised.host.name=connect-1         # worker khác phải gọi được địa chỉ này
plugin.path=/opt/connect/plugins
```

Hai worker khác `group.id` nhưng dùng chung ba topic là lỗi nghiêm trọng: chúng ghi đè cấu hình và offset của nhau. Mỗi cụm Connect một bộ topic riêng.

<span id="sua-hoac-reset-offset-an-toan"></span>

## 4. Source offset: vì sao Connect gửi trùng

### 4.1 Offset được ghi khi nào

Mỗi `SourceRecord` mang hai cặp khóa–giá trị do connector tự định nghĩa:

- **source partition**: "đọc từ đâu", ví dụ `{"filename": "/data/k24.txt"}` hoặc `{"server": "pg"}`;
- **source offset**: "tới vị trí nào", ví dụ `{"position": 6893}` hoặc `{"lsn": 23451672}`.

Worker không ghi offset sau mỗi record. Nó gom offset của những record mà producer đã nhận ACK, rồi cứ mỗi `offset.flush.interval.ms` (mặc định 60 000 ms) mới ghi một lần vào topic offsets. Key của bản ghi offset gồm **tên connector** và source partition:

```text
key   = ["k24src", {"filename": "/data/k24.txt"}]
value = {"position": 3893}
```

Lab K24: 1000 dòng vào topic gần như ngay lập tức, nhưng `GET /connectors/k24src/offsets` chỉ thấy offset sau 61,8 giây, đúng nhịp flush. Giá trị 3893 là số byte đã đọc của file (1000 dòng `1`…`1000` kèm ký tự xuống dòng).

### 4.2 Worker chết giữa hai lần flush

Giữa hai lần flush, record đã nằm trong Kafka nhưng offset của chúng chưa được ghi. Worker chết ngay lúc đó thì worker thay thế đọc offset cũ và đọc lại nguồn từ đó. Mọi record ghi sau lần flush cuối được gửi lần thứ hai.

Lab K25 đọc file 10 000 000 dòng (giá trị là số dòng, nên đếm được bản trùng), kill worker 2 giây sau khi task chạy, rồi chạy worker thay thế cùng group:

| Cấu hình | Đã ghi khi bị kill | Tổng record cuối cùng (`read_committed`) | Bản trùng |
|---|---|---|---|
| Mặc định (`offset.flush.interval.ms` 60 s) | 3 491 845 | 13 491 845 | 3 491 845 |
| `offset.flush.interval.ms=1000` | 2 733 035 | 10 456 183 | 456 183 |
| `exactly.once.source.support=enabled` | 2 052 117 (offset cuối, gồm marker transaction) | 10 000 000 | 0 |

Đọc bảng:

- Mặc định: chưa tới lần flush đầu (60 s) thì worker chết, nên **mọi** record đã ghi (3 491 845) bị gửi lại. Bản trùng bằng đúng số record đã ghi lúc kill.
- Flush mỗi giây: chỉ phần ghi sau lần flush cuối bị gửi lại, 456 183 record, khoảng một phần ba giây ở tốc độ đọc file này. Ít hơn nhiều, nhưng không bằng 0: flush dày hơn chỉ thu nhỏ cửa sổ, không đóng nó.
- Exactly-once: `read_committed` thấy đúng 10 000 000 record, không bản trùng.

Lần chạy đầu của lab (r1, file 1 000 000 dòng) bị kill sau khi đọc xong cả file: mặc định trùng đủ 1 000 000, còn flush 1 s và exactly-once đều 0. Kết quả giữ trong `t03-eco-2026-12-30-r1`, nhưng không đo được trường hợp kill giữa chừng nên không dùng ở bảng trên.

### 4.3 Exactly-once source (KIP-618)

Từ Kafka 3.3, worker có thể ghi record **và** offset trong cùng một transaction của Kafka. Transaction commit thì cả hai cùng có; worker chết trước khi commit thì cả hai cùng bị hủy, consumer `read_committed` không thấy bản nào trong số bị hủy. Ba điều kiện:

1. Mọi worker đặt `exactly.once.source.support=enabled`. Với cụm đang chạy phải đi hai vòng rolling restart: lần một đặt `preparing` trên mọi worker, lần hai mới `enabled`.
2. Connector hỗ trợ (FileStreamSource có, khi đọc từ file thật; nhiều connector bên thứ ba chưa). Đặt `exactly.once.support=required` để connector từ chối khởi động nếu không hỗ trợ, thay vì lặng lẽ chạy at-least-once.
3. Consumer phía sau đọc với `isolation.level=read_committed`. Consumer `read_uncommitted` vẫn thấy record của transaction bị hủy (lab K25: 10 001 092 record, tức 1 092 record của transaction dang dở lúc kill).

Exactly-once chỉ bao phần Kafka. Sink ghi ra Elasticsearch hay database vẫn có thể ghi trùng; muốn đúng phải ghi idempotent (upsert theo khóa).

### 4.4 Offset gắn với tên connector

Vì key của offset chứa tên connector, xóa connector **không** xóa offset của nó. Lab K24: xóa `k24src` rồi tạo lại đúng tên đó với cùng file, topic vẫn 1000 record (connector đọc tiếp từ offset cũ, không đọc lại). Tạo connector tên mới `k24src2` cùng file thì topic lên 2000: tên mới, không có offset, đọc lại từ đầu.

Hệ quả thực tế:

- Muốn đọc lại từ đầu, đổi tên connector **không phải** cách sạch: offset cũ vẫn nằm đó, và tên mới đọc lại toàn bộ nguồn (có thể là snapshot cả database).
- Muốn sửa hoặc xóa offset, dùng REST API của KIP-875 (đọc offset từ Kafka 3.5, sửa/xóa từ 3.6):

```bash
PUT    /connectors/orders-src/stop          # bắt buộc STOPPED, PAUSED chưa đủ
GET    /connectors/orders-src/offsets       # chụp lại trước khi sửa
PATCH  /connectors/orders-src/offsets       # sửa một partition; cấu trúc do connector quy định
DELETE /connectors/orders-src/offsets       # xóa hết: connector sẽ bắt đầu lại như mới
PUT    /connectors/orders-src/resume
```

Kéo offset lùi tạo trùng; đẩy tới làm mất; xóa hết có thể làm Debezium snapshot lại cả bảng. Với CDC, trước khi đặt LSN cũ còn phải chắc database vẫn giữ WAL từ vị trí đó.

<span id="how-elasticsearch-sink-connector"></span>

## 5. Sink: một consumer group tên `connect-<connector>`

Sink connector là một consumer group bình thường, tên `connect-<tên connector>`. Mỗi task là một consumer trong group. Vì thế:

- số task có ích không vượt số partition của topic;
- `kafka-consumer-groups.sh --describe --group connect-orders-sink` cho thấy lag của sink;
- worker commit offset của consumer mỗi `offset.flush.interval.ms`, sau khi gọi `SinkTask.preCommit()`/`flush()` để connector xác nhận đích đã nhận.

Worker chết sau khi đích đã ghi nhưng trước khi commit thì lần sau ghi lại. Sink an toàn khi việc ghi là idempotent:

| Đích | Cách ghi idempotent |
|---|---|
| Elasticsearch | Dùng Kafka key làm document ID (`key.ignore=false`): ghi lại là cập nhật cùng document |
| Database (JDBC sink) | `insert.mode=upsert` với `pk.mode=record_key` |
| Object storage (S3 sink) | Tên file suy từ topic-partition-offset: ghi lại đè đúng file |

```json
{
  "name": "orders-es-sink",
  "config": {
    "connector.class": "io.confluent.connect.elasticsearch.ElasticsearchSinkConnector",
    "topics": "db.orders",
    "tasks.max": "3",
    "connection.url": "https://elasticsearch:9200",
    "connection.password": "${file:/opt/secrets/es.properties:password}",
    "key.ignore": "false",
    "behavior.on.null.values": "delete"
  }
}
```

`behavior.on.null.values=delete` biến tombstone (record value `null`) thành lệnh xóa document, khớp với cách CDC báo xóa (mục 9).

<span id="real-world"></span>

## 6. Lỗi và dead letter queue

Một record không đọc được (JSON hỏng, sai schema) xảy ra ở converter hoặc SMT, trước khi tới connector. Connect xử lý theo `errors.tolerance`:

| Cấu hình | Hành vi | Lab K26 (10 record, record thứ 5 là `not-json{`) |
|---|---|---|
| `errors.tolerance=none` (mặc định) | Task chuyển FAILED ngay, không tự khởi động lại | Task FAILED (`Tolerance exceeded in error handler`, nguyên nhân `DataException: Converting byte[] to Kafka Connect data failed`); file đích 0 dòng |
| `errors.tolerance=all` | Bỏ qua record lỗi, chạy tiếp | Task RUNNING; file đích 9 dòng, record lỗi biến mất |
| `all` + DLQ, RF mặc định | DLQ topic mặc định RF 3 | Task FAILED: `Could not initialize dead letter queue with topic=k26-dlq3` (cụm một broker không tạo được topic RF 3) |
| `all` + DLQ RF 1 + context headers | Record lỗi sang DLQ kèm header mô tả lỗi | Task RUNNING, file 9 dòng; DLQ có 1 record với 10 header `__connect.errors.*`: topic `k26`, partition 0, offset 4, stage `VALUE_CONVERTER`, lớp converter, lớp exception, message, stack trace |

Đọc bảng: dòng b (không DLQ) và dòng d (có DLQ) cho **cùng** kết quả ở file đích, 9 dòng. Khác biệt duy nhất là record lỗi có còn nằm lại ở đâu không; header `__connect.errors.offset=4` chỉ đúng record cần sửa để phát lại. Ở dòng a, file đích có 0 dòng chứ không phải 4: FileStreamSink ghi qua bộ đệm và chỉ đẩy xuống file khi commit, task chết trước lần commit đầu (suy luận từ cách FileStreamSink flush; lab chỉ đếm dòng). Dòng c cho thấy DLQ cũng là một topic phải tạo được: RF mặc định 3 làm task chết ngay khi khởi động trên cụm nhỏ.

```json
"errors.tolerance": "all",
"errors.deadletterqueue.topic.name": "dlq.orders-sink",
"errors.deadletterqueue.topic.replication.factor": "3",
"errors.deadletterqueue.context.headers.enable": "true",
"errors.log.enable": "true",
"errors.retry.timeout": "300000"
```

Vài điều phải biết:

- DLQ chỉ có cho **sink**. Source connector gặp lỗi chuyển đổi thì với `errors.tolerance=all` record bị bỏ, không có nơi chứa.
- `errors.tolerance=all` mà không có DLQ, không bật `errors.log.enable` thì record lỗi biến mất không để lại dấu vết nào ngoài metric `total-records-skipped`.
- `errors.retry.timeout` mặc định 0: lỗi tạm thời (mạng tới Schema Registry chập chờn) không được thử lại mà làm task FAILED ngay.
- Task FAILED không tự khởi động lại. Phải gọi `POST /connectors/<tên>/restart?includeTasks=true&onlyFailed=true` hoặc có hệ thống giám sát làm việc đó.
- `errors.log.include.messages=true` ghi nội dung record vào log, có thể làm lộ dữ liệu cá nhân.

<span id="how-smt-single-message-transforms"></span>

## 7. Converter và SMT

**Converter** (cấu hình ở worker, ghi đè được ở từng connector):

| Converter | Byte trên Kafka | Khi nào dùng |
|---|---|---|
| `StringConverter` | Chuỗi UTF-8 | Key là ID đơn giản |
| `JsonConverter` + `schemas.enable=true` | JSON kèm schema trong **mỗi** record | Hiếm khi: tốn chỗ |
| `JsonConverter` + `schemas.enable=false` | JSON trần | Dễ đọc, nhưng mất kiểu dữ liệu (xem mục 9 về `numeric`) |
| `AvroConverter` / `ProtobufConverter` | Byte nhị phân + 5 byte ID schema | Có hợp đồng dữ liệu, cần [Schema Registry](../ecosystem/schema_registry.md) |

**SMT** (single message transform) biến đổi từng record một, không nhớ gì giữa các record. Source áp SMT trước khi ghi Kafka; sink áp sau khi đọc Kafka.

```json
"transforms": "key,route",
"transforms.key.type": "org.apache.kafka.connect.transforms.ValueToKey",
"transforms.key.fields": "order_id",
"transforms.route.type": "org.apache.kafka.connect.transforms.RegexRouter",
"transforms.route.regex": "pg\\.public\\.(.*)",
"transforms.route.replacement": "db.$1",
"predicates": "isTest",
"predicates.isTest.type": "org.apache.kafka.connect.transforms.predicates.TopicNameMatches",
"predicates.isTest.pattern": "test-.*"
```

SMT có sẵn trong Kafka: `InsertField`, `ReplaceField` (Kafka 4.0 bỏ `whitelist`/`blacklist`, dùng `include`/`exclude`), `MaskField`, `ValueToKey`, `ExtractField`, `Cast`, `TimestampConverter`, `RegexRouter`, `Filter` (đi kèm predicate), `HeaderFrom`, `InsertHeader`, `DropHeaders`.

SMT không thay được Kafka Streams: không join, không đếm, không cửa sổ thời gian. Và `Filter` xóa record khỏi luồng, nên một predicate viết sai là mất dữ liệu trong im lặng.

<span id="how-jdbc-source-connector"></span>

## 8. JDBC polling và CDC: hai cách đọc database

**JDBC source** chạy truy vấn định kỳ, kiểu `SELECT * FROM orders WHERE updated_at > ? AND id > ? ORDER BY updated_at, id`:

| Mode | Phát hiện được | Bỏ sót |
|---|---|---|
| `incrementing` | Dòng mới | Mọi cập nhật, mọi lần xóa |
| `timestamp` | Dòng mới và dòng cập nhật | Các dòng cùng timestamp khi lỗi giữa chừng; transaction commit muộn với timestamp cũ |
| `timestamp+incrementing` | Như trên, ổn định hơn | Lần xóa cứng (dòng biến mất thì không có gì để truy vấn) |

`timestamp.delay.interval.ms` chờ thêm vài giây để transaction có timestamp cũ kịp commit, nhưng không biến polling thành CDC.

**CDC** đọc nhật ký giao dịch: mọi insert, update, delete đã commit, theo đúng thứ tự commit, kể cả xóa cứng. Đổi lại cần quyền replication, cấu hình database (`wal_level=logical` với Postgres) và phải theo dõi nhật ký mà database giữ lại cho connector (mục 9.4).

| | JDBC polling | CDC (Debezium) |
|---|---|---|
| Thay đổi database | Không | `wal_level=logical`, replication slot, publication |
| Tải lên database | Mỗi lần poll là một truy vấn | Đọc WAL, rất nhẹ khi theo kịp |
| Xóa cứng | Không thấy | Thấy (event `d` + tombstone) |
| Trạng thái trước khi sửa | Không có | Có, nếu bật replica identity phù hợp |
| Rủi ro vận hành | Truy vấn chậm, bỏ sót | WAL phình khi connector dừng |

<span id="how-debezium-cdc-change-data-capture"></span>

## 9. Debezium trên Postgres

### 9.1 Snapshot rồi stream

Debezium khởi động lần đầu (chưa có offset) với `snapshot.mode=initial` (mặc định) làm hai pha:

1. **Snapshot**: mở một transaction có ảnh chụp nhất quán, đọc toàn bộ bảng, phát mỗi dòng một event `op: "r"`; ghi lại LSN tại thời điểm chụp.
2. **Streaming**: đọc WAL qua logical replication slot từ đúng LSN đó, phát event `c` (insert), `u` (update), `d` (delete).

Lab K27 (Postgres 17.12, Debezium 3.8.0.Final, bảng `orders` 100 dòng): snapshot cho đúng 100 event trong khoảng 2 giây, event đầu tiên có `op` = `r` và `source.snapshot` = `first`.

### 9.2 Event trông thế nào

Với `JsonConverter` không schema, mỗi event có `before`, `after`, `source`, `op`, `ts_ms`. Lab K27 sau `INSERT`, `UPDATE`, `DELETE`, rồi `ALTER TABLE ... REPLICA IDENTITY FULL` và một `UPDATE` nữa:

| Thao tác | `op` | `before` | `after` |
|---|---|---|---|
| `INSERT` dòng 101 | `c` | `null` | `{id: 101, status: "new", amount: "BNI="}` |
| `UPDATE` dòng 1 (replica identity mặc định) | `u` | `null` | `{id: 1, status: "paid", amount: "AJY="}` |
| `DELETE` dòng 2 | `d` | `{id: 2, status: "", amount: "AA=="}` | `null` |
| (ngay sau `d`) | tombstone: key `{"id":2}`, value `null` | | |
| `UPDATE` dòng 3 sau `REPLICA IDENTITY FULL` | `u` | `{id: 3, status: "new", amount: "AV4="}` | `{id: 3, status: "paid", amount: "AV4="}` |

Ba điều từ bảng trên:

- **Replica identity** quyết định WAL ghi gì về dòng cũ. Mặc định (`DEFAULT`) Postgres không ghi gì về dòng cũ khi update, nên `before` của update là `null`; khi delete chỉ ghi khóa chính. Chú ý event `d` ở trên: `before` có `status: ""` và `amount` bằng 0, không phải `null`. Đó **không** phải giá trị thật của dòng bị xóa: Postgres không gửi các cột đó, và Debezium điền giá trị rỗng cho cột `NOT NULL`. Consumer tin vào `before.status` sẽ đọc sai. `REPLICA IDENTITY FULL` ghi cả dòng cũ, đổi lại WAL lớn hơn.
- **Tombstone**: sau event `d`, Debezium phát thêm một record cùng key, value `null` (`tombstones.on.delete=true` mặc định). Topic compact nhờ đó xóa được key ([Storage mục 7](../internals/storage.md)).
- **Số tiền không còn là số**: cột `numeric(10,2)` với `decimal.handling.mode=precise` (mặc định) thành chuỗi như `"AJY="` (giá trị 1,50) trong JSON không schema: đó là byte của `BigDecimal` mã hóa base64, consumer không có schema thì không đọc được. Chọn `decimal.handling.mode=string`, hoặc dùng Avro để giữ kiểu.

### 9.3 Cấu hình

```json
{
  "name": "orders-cdc",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "pg", "database.port": "5432", "database.dbname": "shop",
    "database.user": "debezium",
    "database.password": "${file:/opt/secrets/pg.properties:password}",
    "topic.prefix": "pg",
    "table.include.list": "public.orders",
    "plugin.name": "pgoutput",
    "slot.name": "orders_cdc",
    "publication.name": "orders_cdc",
    "publication.autocreate.mode": "disabled",
    "snapshot.mode": "initial",
    "decimal.handling.mode": "string",
    "heartbeat.interval.ms": "60000",
    "topic.creation.default.replication.factor": "3",
    "topic.creation.default.partitions": "6"
  }
}
```

Topic là `<topic.prefix>.<schema>.<bảng>`, ví dụ `pg.public.orders`. Key của event là khóa chính, nên mọi thay đổi của một dòng nằm cùng partition và giữ thứ tự. Không có thứ tự chung giữa các bảng. `topic.creation.default.*` để Connect tự tạo topic khi broker tắt auto-create (lab K27 dùng cách này).

### 9.4 Replication slot giữ WAL cho tới khi connector xác nhận

Logical replication slot là "dấu trang" của connector trong WAL. `pg_replication_slots` cho hai mốc:

- `confirmed_flush_lsn`: vị trí connector đã báo "xử lý xong tới đây".
- `restart_lsn`: vị trí cũ nhất Postgres còn phải giữ để tiếp tục giải mã cho slot. **Mốc này quyết định WAL bị giữ lại bao nhiêu.**

Postgres không xóa đoạn WAL nào sau `restart_lsn`. Debezium xác nhận LSN sau khi Connect flush offset (mục 4.1). Câu hỏi thực tế là: connector chạy lại và đọc kịp rồi thì đĩa được giải phóng khi nào?

Lab K27 dừng connector (`PUT /stop`), chèn 300 000 dòng vào bảng `orders`, cho chạy lại, theo dõi slot mỗi 10 giây trong 160 giây, rồi chèn **một** dòng:

| Thời điểm | Slot active | WAL sau `restart_lsn` | WAL sau `confirmed_flush_lsn` | Thư mục `pg_wal` |
|---|---|---|---|---|
| Trước khi dừng | có | 0,3 MB | 0,3 MB | 16 MB |
| Đang dừng, sau 300 000 dòng | không | 103,0 MB | 103,0 MB | 117 MB |
| Đã đọc kịp (topic đủ 300 105 record), 10 s sau resume | có | 103,0 MB | 103,0 MB | |
| 61 s tới 163 s sau resume (đã qua lần flush offset) | có | 103,6 MB | 103,6 MB, không đổi | |
| Chèn 1 dòng ở giây 163; đo ở giây 183 | có | 103,6 MB | **0,6 MB** | |
| Giây 245, sau lệnh `CHECKPOINT` | có | 103,6 MB | 0,6 MB | 134 MB |

Hai lượt chạy (`r2`, `r3`) cho cùng một chuỗi. Ba điều từ bảng:

1. Đọc kịp chưa đủ, flush offset cũng chưa đủ: 100 giây sau khi đã qua lần flush, `confirmed_flush_lsn` vẫn đứng yên. Nó chỉ nhảy sau khi bảng được theo dõi có **thay đổi mới**, tức là khi Debezium có event mới để gửi kèm xác nhận. Đây là suy luận từ chuỗi đo; lab không đọc mã nguồn Debezium để xác nhận cơ chế.
2. Kể cả khi `confirmed_flush_lsn` đã kịp, `restart_lsn` vẫn đứng nguyên và 103 MB WAL vẫn bị giữ tới cuối lượt đo (82 giây sau lần chèn, qua một `CHECKPOINT`). Postgres chỉ dời `restart_lsn` khi việc giải mã gặp một điểm khởi động an toàn mới; với bảng gần như không có ghi mới thì điều đó có thể rất lâu (giải thích này là suy luận, chưa đo tiếp).
3. Vì vậy "connector đã chạy lại và lag bằng 0" **không** có nghĩa là đĩa database được giải phóng. Phải nhìn chính `restart_lsn`.

Hệ quả vận hành:

- Connector dừng lâu (sự cố, bảo trì Connect) là WAL tăng không giới hạn tới khi đĩa database đầy và database ngừng nhận ghi. Postgres 13+ có `max_slot_wal_keep_size` để giới hạn; vượt giới hạn thì slot bị vô hiệu và connector phải snapshot lại.
- Bảng được theo dõi ít ghi (hoặc database ghi nhiều vào bảng khác) thì connector không có event nào để gửi kèm xác nhận, và slot đứng yên như lab K27 cho thấy. `heartbeat.interval.ms` (mặc định 0, tức tắt) cho connector định kỳ phát heartbeat; kèm `heartbeat.action.query` (ví dụ cập nhật một bảng nhỏ được theo dõi) để chắc chắn có thay đổi mới trong WAL.
- Theo dõi `pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)` (không chỉ `confirmed_flush_lsn`, không chỉ lag của connector) và cảnh báo theo dung lượng đĩa còn lại.
- Đừng xóa slot để "giải phóng đĩa" khi chưa chấp nhận mất thay đổi: slot mới bắt đầu từ hiện tại, đoạn ở giữa mất.
- `slot.drop.on.stop` để mặc định `false` ở production.

### 9.5 Các chế độ snapshot

| `snapshot.mode` | Khi nào snapshot | Dùng khi |
|---|---|---|
| `initial` (mặc định) | Lần đầu, khi chưa có offset | Hầu hết trường hợp |
| `initial_only` | Lần đầu rồi dừng, không stream | Nạp một lần |
| `no_data` | Không bao giờ chụp dữ liệu, chỉ stream | WAL còn đủ lịch sử, hoặc chấp nhận bỏ dữ liệu cũ |
| `when_needed` | Khi chưa có offset hoặc LSN đã lưu không còn trong WAL | Tự phục hồi sau khi slot bị mất |
| `always` | Mỗi lần khởi động | Hiếm: tạo lại toàn bộ mỗi lần |

Snapshot bị gián đoạn có thể chạy lại từ đầu, và các event snapshot có thể chồng lên event streaming. Phía sau nên upsert theo khóa chính và dùng `source.lsn` để bỏ event cũ hơn bản đã có.

Ví dụ SQL Server (CDC qua bảng change table thay vì WAL) nằm ở [CDC/Debezium SQL Server](../../data_pipeline/sqlserver_debezium.md); hợp đồng checkpoint của sink Flink ở [ClickHouse sink](../../data_pipeline/clickhouse_sink.md).

<span id="how-plugin-isolation-discovery-va-upgrade"></span>

## 10. Plugin: cài, cô lập, nâng cấp

Connect nạp connector, converter, SMT từ `plugin.path`. Mỗi plugin nên nằm trong một thư mục con riêng cùng mọi thư viện của nó; Connect tạo một classloader riêng cho mỗi thư mục, nên hai connector dùng hai phiên bản Jackson khác nhau vẫn chạy được. Lab K27 đặt plugin Debezium (tải từ Maven Central, kiểm SHA-1) vào `/plugins/debezium-connector-postgres`.

`plugin.discovery` (Kafka 3.6+, KIP-898) quyết định cách tìm plugin. Mặc định 4.4 là `hybrid_warn`: vừa quét thư mục vừa dùng `ServiceLoader`, cảnh báo plugin chưa khai báo manifest. `service_load` khởi động nhanh hơn nhiều khi có nhiều plugin, nhưng chỉ bật sau khi `connect-plugin-path.sh list` xác nhận mọi plugin hỗ trợ.

Nâng cấp plugin:

1. Ghim phiên bản và checksum; thử với đúng phiên bản Kafka và hệ thống nguồn/đích.
2. Cài cùng bộ plugin lên **mọi** worker, rolling restart từng worker.
3. Gọi `GET /connector-plugins` trên **từng** worker: endpoint chỉ trả lời về worker nhận request, qua load balancer thì kết quả lúc có lúc không.
4. Chờ connector/task về RUNNING và lag bình thường rồi mới sang worker tiếp.

Task có thể được giao cho bất kỳ worker nào. Một worker thiếu plugin làm task đó FAILED mỗi khi rebalance giao nó tới đấy.

<span id="how-connect-rest-api-giao-dien-http-ieu-khien-connect"></span>

## 11. REST API

```bash
GET    /connectors?expand=status                      # mọi connector kèm trạng thái
POST   /connectors                                    # tạo {"name":..., "config":{...}}
PUT    /connectors/{name}/config                      # tạo hoặc thay TOÀN BỘ cấu hình
PATCH  /connectors/{name}/config                      # sửa vài khóa (Kafka 3.8+); null = xóa khóa
GET    /connectors/{name}/status                      # trạng thái + stack trace khi FAILED
POST   /connectors/{name}/restart?includeTasks=true&onlyFailed=true
PUT    /connectors/{name}/pause | resume | stop       # pause giữ task; stop giải phóng task (3.5+)
GET    /connectors/{name}/offsets                     # KIP-875
DELETE /connectors/{name}                             # xóa connector, KHÔNG xóa offset
PUT    /connector-plugins/{class}/config/validate     # kiểm cấu hình trước khi tạo
```

REST API không có xác thực mặc định, trong khi plugin chạy được mã tùy ý và cấu hình connector chứa mật khẩu. Không mở cổng 8083 ra ngoài mạng tin cậy; dùng TLS và cơ chế xác thực (JAAS/Basic auth extension, gateway).

`connector.client.config.override.policy` mặc định `All` ở Kafka 4.4: cấu hình connector được ghi đè mọi thiết lập producer/consumer/admin của worker, kể cả `sasl.jaas.config`. Ai tạo được connector thì dùng được danh tính khác để vào Kafka. Đặt `None` hoặc `Allowlist` (Kafka 4.2+, KIP-1188) ở môi trường dùng chung.

<span id="how-mirrormaker2-nhan-ban-giua-cac-cluster-kafka-cross-cluster-replication"></span>

## 12. MirrorMaker 2 cũng là Connect

MirrorMaker 2 (MM2) là ba connector chạy trên Connect: `MirrorSourceConnector` chép dữ liệu, `MirrorCheckpointConnector` dịch offset của consumer group sang cụm đích, `MirrorHeartbeatConnector` phát heartbeat để đo độ trễ. MM1 bị gỡ ở Kafka 4.0. Mặc định topic được đổi tên `<cụm nguồn>.<topic>` để tránh vòng lặp khi chép hai chiều; `sync.group.offsets.enabled` mặc định `false`, checkpoint mặc định mỗi 60 s.

Chi tiết vận hành nhiều cụm (MM2, Cluster Linking, stretch cluster) nằm ở [Cluster operations mục 12](../operations/cluster_operations.md).

<span id="why-kafka-connect-vs-custom-code"></span>

## 13. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| Trạng thái trong ba topic compact | Worker vô trạng thái, thay thế được; không cần database riêng | Ba topic phải có RF và compact đúng; mất chúng là mất cấu hình và vị trí |
| Flush offset định kỳ thay vì mỗi record | Thông lượng cao, ít ghi vào topic offsets | Worker chết là gửi trùng phần chưa flush (lab K25) |
| Offset gắn tên connector | Đổi cấu hình không mất vị trí | Xóa rồi tạo lại cùng tên không đọc lại; tên mới đọc lại tất cả (lab K24) |
| Exactly-once source qua transaction | Không trùng với `read_committed` | Cần connector hỗ trợ, transaction coordinator, consumer `read_committed` |
| `errors.tolerance=none` mặc định | Không mất dữ liệu trong im lặng | Một record hỏng dừng cả pipeline (lab K26) |
| CDC qua replication slot | Không bỏ sót thay đổi nào đã commit | Database giữ WAL khi connector dừng (lab K27) |

So với tự viết producer/consumer: Connect cho sẵn phân việc, chịu lỗi, offset, DLQ, REST, metric. Tự viết chỉ đáng khi logic chép không khai báo được, hoặc cần kiểm soát giao dịch đầu–cuối mà connector không có.

<span id="trade-offs"></span>

## 14. Chọn cấu hình

| Mục tiêu | Cấu hình | Cái giá |
|---|---|---|
| Không trùng ở phía Kafka | `exactly.once.source.support=enabled`, connector `exactly.once.support=required`, consumer `read_committed` | Chỉ với connector hỗ trợ; thêm độ trễ transaction |
| Giảm trùng khi không có exactly-once | `offset.flush.interval.ms` 5–10 s | Ghi topic offsets nhiều hơn; vẫn có trùng (lab K25) |
| Không mất record lỗi | `errors.tolerance=all` + DLQ RF 3 + context headers + cảnh báo khi DLQ có record | Phải có quy trình xem và phát lại DLQ |
| Dừng khi dữ liệu bẩn | `errors.tolerance=none` (mặc định) + cảnh báo task FAILED | Pipeline dừng tới khi có người xử lý |
| CDC không làm đầy đĩa database | `max_slot_wal_keep_size` + cảnh báo slot lag + `heartbeat.interval.ms` | Vượt giới hạn thì slot vô hiệu, phải snapshot lại |
| Sink không ghi trùng ra đích | Upsert theo khóa / document ID = key | Đích phải hỗ trợ upsert |

## 15. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Worker mới không lên, log báo replication factor | Topic nội bộ mặc định RF 3 trên cụm ít broker | `*.storage.replication.factor`, KIP-1209 |
| Có bản trùng sau khi worker restart | Chết giữa hai lần flush offset | `offset.flush.interval.ms`; exactly-once source |
| Xóa rồi tạo lại connector mà không đọc lại | Offset cũ vẫn gắn với tên | `GET /connectors/{name}/offsets`; `DELETE .../offsets` khi STOPPED |
| Task FAILED, stack trace `DataException: Converting byte[]` | Record không khớp converter | Converter của connector; `errors.tolerance`; DLQ |
| Số record ở đích ít hơn nguồn, không có lỗi | `errors.tolerance=all` không DLQ; `Filter` SMT | Metric `total-records-skipped`; cấu hình transform |
| Đĩa Postgres tăng đều | Slot không tiến: connector dừng, lag, hoặc không có event (thiếu heartbeat) | `pg_replication_slots`, `active`, `restart_lsn` |
| Cột tiền thành chuỗi lạ như `"Ae4="` | `decimal.handling.mode=precise` với JSON không schema | Đổi sang `string` hoặc dùng Avro |
| `before` luôn `null` ở event update | Replica identity `DEFAULT` | `ALTER TABLE ... REPLICA IDENTITY FULL` nếu cần dòng cũ |
| Task chỉ lỗi trên một worker | Thiếu plugin hoặc khác phiên bản plugin | `GET /connector-plugins` trên từng worker |

## 16. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới vì sao Connect "gửi trùng" khi worker chết, bằng ví dụ đánh dấu trang sách.
2. Topic có 3 partition, sink connector đặt `tasks.max=10`. Có bao nhiêu task làm việc thật?
3. Vì sao xóa connector `orders-src` rồi tạo lại cùng tên thì không đọc lại dữ liệu cũ?
4. Lab K26: vì sao trường hợp `errors.tolerance=all` không DLQ nguy hiểm hơn trường hợp mặc định?
5. Một bảng 50 GB được Debezium theo dõi; connector dừng 6 giờ trong giờ cao điểm. Điều gì xảy ra với Postgres, và vì sao chạy lại connector không giải phóng đĩa ngay?
6. **Dự đoán trước khi xem đáp án:** lab K25 với exactly-once, nếu consumer đếm bằng `read_uncommitted`, có thấy bản trùng không?
7. **Phát biểu sai:** "Bật exactly-once source thì Elasticsearch sink phía sau cũng không ghi trùng." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K27, nếu Debezium theo dõi bảng `orders` nhưng 300 000 dòng được chèn vào một bảng **khác** (không theo dõi) trong lúc connector vẫn chạy, slot có giữ WAL không?

**Sai câu nào thì đọc lại:** câu 1, 3, 6, 7 → mục 4; câu 2 → mục 5; câu 4 → mục 6; câu 5, 8 → mục 9.4.

??? note "Đáp án"
    1. Bạn đọc sách và cứ mỗi 60 phút mới kẹp dấu trang một lần. Ngủ quên giữa hai lần kẹp thì sáng ra mở từ dấu trang cũ và đọc lại những trang đã đọc. Connect ghi offset theo nhịp `offset.flush.interval.ms`, nên mọi record gửi sau lần flush cuối được gửi lại. *(Đo được: lab K25, 3 491 845 bản trùng với mặc định.)*
    2. Ba: sink là một consumer group, mỗi partition chỉ một consumer trong group. *(Cơ chế.)*
    3. Key của offset chứa tên connector; xóa connector không xóa offset, tạo lại cùng tên thì đọc offset cũ. *(Đo được: lab K24, vẫn 1000 record sau khi tạo lại.)*
    4. Mặc định thì task FAILED, có người phải nhìn vào. `all` không DLQ thì task vẫn RUNNING, record bị bỏ mà không để lại dấu vết nào ngoài một metric. *(Đo được: lab K26.)*
    5. Slot giữ toàn bộ WAL sinh ra trong 6 giờ, kể cả của các bảng khác. Chạy lại connector và đọc kịp chưa đủ: `confirmed_flush_lsn` chỉ tiến khi có thay đổi mới sau lần flush offset, và `restart_lsn` (mốc quyết định WAL bị giữ) có thể còn đứng yên lâu hơn nữa. *(Đo được ở lab K27: đọc kịp sau 10 giây, nhưng 103 MB WAL vẫn bị giữ ở giây thứ 245.)*
    6. Có: `read_uncommitted` đọc cả record của transaction bị hủy lúc worker chết. *(Đo được: lab K25, 10 001 092 record với `read_uncommitted`, tức 1 092 bản thừa, trong khi `read_committed` thấy đúng 10 000 000.)*
    7. Exactly-once source chỉ bảo đảm phía Kafka: record và offset nguồn cùng commit. Sink đọc Kafka rồi ghi Elasticsearch là một hệ khác, vẫn at-least-once; muốn không trùng phải ghi idempotent (document ID = key). *(Cơ chế.)*
    8. Có: WAL là một dòng chung cho cả database. Connector không nhận event nào (bảng của nó không đổi) nên không có gì để xác nhận, slot đứng yên trong khi WAL tăng. Đây là lý do có `heartbeat.interval.ms`. *(Suy luận từ cơ chế slot; lab chỉ đo trường hợp connector dừng.)*

**Sau khi đối chiếu:** nếu sai câu 1 hoặc 5, chạy lại K25 hoặc K27 và tự đọc các mốc trong `result.json`.

## 17. Thử trên máy

```bash
python docs/kafka/labs/run_eco_lab.py --run --only K24,K25,K26,K27 --output artifacts/runs/<run-id>
```

Thử đổi thời điểm kill ở K25 (sau 1 giây thay vì 3) để xem số bản trùng thay đổi thế nào, hoặc thêm `"heartbeat.interval.ms": "10000"` vào connector K27 rồi chèn dữ liệu vào một bảng không được theo dõi.

!!! note "Kafka 3.x khác gì"
    - Exactly-once source (KIP-618) có từ 3.3; trạng thái STOPPED và `GET /offsets` (KIP-875) từ 3.5, sửa/xóa offset từ 3.6; `PATCH /config` từ 3.8; `plugin.discovery` (KIP-898) từ 3.6.
    - MirrorMaker 1 bị gỡ ở 4.0; `ReplaceField` bỏ `whitelist`/`blacklist` ở 4.0; `SinkTask.onPartitionsRevoked/Assigned(Collection)` và `SourceTask.commitRecord(SourceRecord)` bị gỡ ở 4.0.
    - Kafka 4.0 trở đi worker Connect cần Java 17.
    - `internal.topics.automatic.creation.enable` và `connect-internal-topics.sh` (KIP-1209) mới có ở 4.4.

<span id="nguon-tham-khao-chinh-thuc"></span>

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Kafka Streams](kafka_streams.md): xử lý dữ liệu đã vào Kafka (join, đếm, cửa sổ thời gian).
- [Schema Registry](../ecosystem/schema_registry.md): hợp đồng dữ liệu cho converter Avro/Protobuf.
- [Production](../operations/production.md): giám sát và bảo mật ở production.
