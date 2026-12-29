---
title: "Kafka Consumers & Consumer Groups – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "kafka-clients 4.4.0 against Apache Kafka 4.4.0 (KRaft); classic and consumer (KIP-848) group protocols; Kafka 3.x differences are marked"
source_count: 5
---
# Kafka Consumers & Consumer Groups – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Architecture](architecture.md), [Producer](producers.md) (mục 9 về transaction) · **Học tiếp:** [Storage](../internals/storage.md), [Kafka Streams](../streams/kafka_streams.md)

**Bài này dành cho ai:** người viết code đọc từ Kafka, và người chịu trách nhiệm khi consumer "đọc trùng", "mất tin" hoặc "rebalance liên tục".

**Học xong bạn làm được:**

1. Viết một poll loop đúng: biết offset nằm ở đâu, commit lúc nào thì mất, lúc nào thì lặp, và lặp tối đa bao nhiêu.
2. Giải thích rebalance dưới giao thức classic (eager, cooperative) và giao thức consumer mới (KIP-848), kèm cái giá đo được của từng loại.
3. Chọn `max.poll.records`, `max.poll.interval.ms`, static membership và giao thức nhóm cho một tải thật.

**Nguồn:** [consumer configs 4.4](https://kafka.apache.org/44/configuration/consumer-configs/), [consumer rebalance protocol](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/), [`ConsumerConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/consumer/ConsumerConfig.java), [`GroupCoordinatorConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/group-coordinator/src/main/java/org/apache/kafka/coordinator/group/GroupCoordinatorConfig.java), lab K6–K12 (`artifacts/runs/t03-lab-2026-12-29-r5`).

<span id="what-kafka-consumer-la-gi"></span>

## 1. Consumer làm gì

Consumer **kéo** (pull) record từ broker: nó hỏi "cho tôi các record của partition P từ offset X", broker trả về một khối byte. Broker không đẩy và không theo dõi consumer đã xử lý tới đâu; chính consumer phải báo vị trí bằng cách **commit offset**.

Hai con số cần tách bạch:

- **Position:** offset của record tiếp theo mà consumer sẽ nhận trong lần `poll()` tới. Nằm trong RAM của consumer, tiến lên ngay khi `poll()` trả record.
- **Committed offset:** offset đã được lưu vào `__consumer_offsets`. Đây là chỗ một consumer khác (hoặc chính nó sau khi khởi động lại) sẽ bắt đầu.

Mọi chuyện mất hay lặp tin đều nằm ở khoảng cách giữa hai con số này.

<span id="components-consumer-group-nhom-consumer"></span>

## 2. Consumer group

Các consumer cùng `group.id` chia nhau partition: mỗi partition chỉ thuộc một consumer trong nhóm tại một thời điểm. Hai nhóm khác nhau đọc cùng topic hoàn toàn độc lập.

```text
topic orders (6 partition)
  group "billing":  consumer A ← p0 p1 p2     consumer B ← p3 p4 p5
  group "email":    consumer X ← p0..p5       (một consumer cũng đủ)
```

Mỗi nhóm có một **group coordinator** (một broker, chọn theo hash của `group.id` trên các partition của `__consumer_offsets`). Coordinator giữ danh sách thành viên, điều phối việc chia partition, và nhận commit.

Số consumer có ích tối đa bằng số partition. Lab K10: 5 consumer trên topic 3 partition → `[1, 1, 1, 0, 0]`, hai consumer không có việc.

<span id="how-poll-loop"></span>

## 3. Poll loop

```java
consumer.subscribe(List.of("orders"));
while (running) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
    for (var r : records) {
        handle(r);                          // ghi database, gọi API...
    }
    consumer.commitSync();                  // commit position hiện tại, sau khi đã xử lý xong
}
consumer.close();                           // rời nhóm ngay, không đợi session timeout
```

`poll()` làm nhiều việc hơn tên gọi: lấy record từ bộ đệm fetch, gửi fetch request tiếp theo, và (với giao thức classic) tham gia rebalance, chạy rebalance listener, thực hiện auto-commit. Vì vậy **mọi thứ trong nhóm chỉ tiến triển khi bạn gọi `poll()`**.

Ba giới hạn thời gian:

| Cấu hình | Mặc định 4.4 | Bảo vệ khỏi |
|---|---|---|
| `max.poll.records` | 500 | Một lần `poll()` trả quá nhiều record |
| `max.poll.interval.ms` | 300.000 (5 phút) | Consumer còn sống nhưng kẹt trong xử lý: quá hạn thì tự rời nhóm |
| `session.timeout.ms` (classic) | 45.000 | Tiến trình chết hẳn: coordinator không nhận heartbeat thì loại khỏi nhóm |

Với giao thức consumer, session timeout và heartbeat interval do **broker** quyết định (`group.consumer.session.timeout.ms` mặc định 45 s, `group.consumer.heartbeat.interval.ms` mặc định 5 s). Đặt `session.timeout.ms`, `heartbeat.interval.ms` hoặc `partition.assignment.strategy` trên client khi `group.protocol=consumer` làm consumer **không khởi tạo được** (`ConfigException: ... cannot be set when group.protocol=CONSUMER`).

!!! warning "Dễ nhầm"
    `KafkaConsumer` **không** an toàn khi gọi từ nhiều thread. Muốn xử lý song song, hoặc chạy nhiều consumer (mỗi thread một consumer), hoặc một thread poll rồi giao record cho pool xử lý; cách sau phải tự quản lý commit theo partition, nếu không sẽ commit cả record chưa xử lý xong.

<span id="how-offset-management"></span>

## 4. Commit offset: đặt ở đâu thì mất, ở đâu thì lặp

Lab K7: topic 1.000 record, consumer A nhận một batch 100 record rồi "chết" (ngừng poll, không đóng). Sau khi A bị loại, consumer B cùng nhóm đọc tiếp.

| Cách commit của A | A đã xử lý | B xử lý lại | Không ai xử lý |
|---|---|---|---|
| Auto-commit (mặc định), chết trước lần commit kế tiếp | 100 | **100** | 0 |
| Commit ngay sau `poll()`, chết trước khi xử lý | 0 | 0 | **100** |
| Xử lý xong mới commit; chết khi đã xử lý batch 2 nhưng chưa commit | 200 | **100** (batch 2) | 0 |

Đọc bảng:

- **Auto-commit** (`enable.auto.commit=true`, mỗi `auto.commit.interval.ms` = 5 s): commit được thực hiện bên trong lần `poll()` sau. Consumer chết giữa hai lần commit thì mọi record đã xử lý từ lần commit trước sẽ bị xử lý lại. Không mất (vì commit chỉ xảy ra khi bạn đã quay lại `poll()`, tức đã xử lý xong batch trước), nhưng có thể lặp tới 5 giây dữ liệu.
- **Commit trước xử lý** là at-most-once: chết giữa chừng là mất.
- **Xử lý rồi commit** là at-least-once: lặp tối đa phần chưa commit, ở đây là một batch.

Ứng dụng thật nên chọn at-least-once và làm phần xử lý **idempotent**: khóa duy nhất trong database, `INSERT ... ON CONFLICT DO NOTHING`, hoặc lưu offset đã xử lý cùng transaction với dữ liệu.

`commitSync()` chặn và tự retry tới khi thành công hoặc gặp lỗi không thể retry; `commitAsync()` không chặn và không retry (một commit cũ retry có thể đè lên commit mới hơn). Mẫu thường dùng: `commitAsync()` trong vòng lặp, `commitSync()` một lần trước khi `close()` và trong `onPartitionsRevoked`.

<span id="how-seek-replay"></span>

## 5. Bắt đầu đọc từ đâu: `auto.offset.reset` và seek

Khi nhóm chưa có committed offset cho một partition (nhóm mới, hoặc offset cũ đã hết hạn sau `offsets.retention.minutes` = 7 ngày kể từ khi nhóm trống), consumer dùng `auto.offset.reset`:

- `latest` (**mặc định**): bắt đầu từ cuối, bỏ qua mọi thứ đã có.
- `earliest`: đọc từ đầu những gì còn trong retention.
- `none`: báo lỗi.

Lab K11: ghi 100 record, rồi một nhóm mới (không đặt `auto.offset.reset`) subscribe: đọc được **0** trong 100 record đó, rồi đọc đủ 10 record ghi sau.

!!! warning "Dễ nhầm"
    Triển khai một consumer group mới để "xử lý luồng đơn hàng" với mặc định `latest` sẽ bỏ qua mọi đơn đã có trong topic. Nếu nhóm cần dữ liệu lịch sử, đặt `earliest` tường minh. Ngược lại, một nhóm cũ để trống quá 7 ngày cũng mất committed offset và quay về theo `auto.offset.reset`.

Đọc lại có chủ đích dùng `seek()`, `seekToBeginning()`, `offsetsForTimes()` trong code, hoặc công cụ khi nhóm đang dừng:

```bash
kafka-consumer-groups.sh --bootstrap-server b1:9092 --group billing --topic orders \
  --reset-offsets --to-datetime 2026-12-29T00:00:00.000 --dry-run   # bỏ --dry-run, thêm --execute để áp dụng
```

<span id="how-rebalancing-protocols"></span>

## 6. Rebalance

Rebalance là việc chia lại partition khi nhóm thay đổi: consumer vào, ra, chết, quá `max.poll.interval.ms`, hoặc topic có thêm partition. Câu hỏi quan trọng là: **trong lúc chia lại, ai phải dừng xử lý, và dừng bao lâu?**

Lab K9: nhóm có consumer A giữ cả 6 partition; consumer B vào nhóm. Ghi lại sự kiện của listener tính từ lúc B khởi động:

| Cách | Diễn biến | A trả lại | Xong sau |
|---|---|---|---|
| Classic, eager (`RangeAssignor`) | A trả cả 6 @1.905 ms; A nhận 3, B nhận 3 @1.907 ms | **6** | ~1,9 s |
| Classic, cooperative (`CooperativeStickyAssignor`) | A trả 3 @1.856 ms; vòng 2: B nhận 3 @4.858 ms | 3 | ~4,9 s, hai vòng |
| Giao thức consumer (`group.protocol=consumer`) | B vào nhóm (0 partition) @202 ms; A trả 3 @4.005 ms; B nhận 3 @5.206 ms | 3 | ~5,2 s |

<span id="classiceager-rebalancing-thu-hoi-toan-bo-truoc-khi-chia-lai"></span>

### 6.1 Classic, eager

Mọi thành viên trả lại **toàn bộ** partition, cả nhóm chờ nhau ở một "rào chắn", một thành viên (leader phía client) tính phân công mới, rồi mọi người nhận lại. Trong khoảng đó **không ai xử lý gì**, kể cả các partition cuối cùng vẫn thuộc về chính consumer đó. Nhanh khi nhóm nhỏ, nhưng nhóm 50 consumer mà một consumer khởi động lại là cả 50 dừng.

<span id="classiccooperative-rebalancing-thu-hoi-tang-dan"></span>

### 6.2 Classic, cooperative

Chỉ trả lại những partition **phải chuyển đi**, qua hai vòng: vòng 1 các thành viên giữ phần của mình và trả phần dư, vòng 2 phần dư được giao cho người mới. A tiếp tục xử lý 3 partition còn giữ suốt quá trình. Đổi lại tổng thời gian dài hơn (hai vòng). Mặc định của client 4.4 là `[RangeAssignor, CooperativeStickyAssignor]`: nhóm dùng assignor đầu tiên mà mọi thành viên cùng hỗ trợ, tức `range` (eager), trừ khi bạn bỏ `RangeAssignor` sau khi đã triển khai xong cho mọi thành viên.

<span id="kafka-consumer-group-protocol-kafka-4x"></span>

### 6.3 Giao thức consumer (KIP-848)

Broker tự tính phân công (assignor phía server: `uniform` hoặc `range`, mặc định `uniform`) và đẩy dần thay đổi cho từng thành viên qua **heartbeat**. Không có rào chắn chung: một thành viên chỉ dừng partition phải trả, các thành viên khác không bị ảnh hưởng. Logic chia việc nằm ở broker nên client đơn giản hơn và không phụ thuộc thành viên chậm nhất.

Thời gian trong lab dài hơn eager vì mọi thay đổi đi theo nhịp heartbeat (mặc định 5 s): A chỉ biết mình phải trả partition ở heartbeat kế tiếp. Với nhóm lớn, việc không phải dừng cả nhóm quan trọng hơn vài giây này.

Bật bằng `group.protocol=consumer` trên client 4.x; broker 4.0+ đã bật sẵn. Client 4.4 vẫn **mặc định `classic`**. Có thể chuyển một nhóm đang chạy sang giao thức mới bằng cách triển khai cuốn chiếu (rolling) client với cấu hình mới ([consumer rebalance protocol](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/)).

<span id="static-group-membership"></span>

### 6.4 Static membership

Mặc định mỗi lần consumer khởi động lại là một thành viên mới: nó rời nhóm (rebalance) rồi vào lại (rebalance lần nữa). Đặt `group.instance.id` cố định cho mỗi instance (ví dụ tên pod của StatefulSet) thì với giao thức classic, `close()` không gửi lời rời nhóm; nếu instance quay lại trong `session.timeout.ms`, nó nhận lại đúng partition cũ mà không ai phải chia lại.

Lab K12 (classic, `session.timeout.ms=15000`, B khởi động lại sau 3 giây): thành viên động khiến A trải qua **2** lần bị thu hồi partition; thành viên tĩnh: **0** lần.

Cái giá: nếu instance tĩnh chết hẳn, partition của nó **không ai xử lý** cho tới hết session timeout. Đặt timeout đủ dài để qua một lần deploy, đủ ngắn để sự cố thật không làm lag tăng quá mức.

<span id="how-consumer-configuration"></span>

## 7. Khi xử lý lâu hơn `max.poll.interval.ms`

Lab K8: consumer nhận 50 record, "xử lý" 6 giây với `max.poll.interval.ms=3000`, rồi `commitSync()`:

| | Classic | Consumer (KIP-848), nhóm 1 thành viên |
|---|---|---|
| Khi quá hạn | Heartbeat thread rời nhóm | Background thread rời nhóm, log "will rejoin the group now" |
| `commitSync()` sau đó | **`CommitFailedException`**: không còn là thành viên | **Thành công** (consumer vào lại nhóm và nhận lại chính partition đó) |
| Listener được gọi | `onPartitionsLost` (1 lần), không phải `onPartitionsRevoked` | `onPartitionsLost` (1 lần) |
| `poll()` tiếp theo | Nhận lại 50 record từ offset 0: **xử lý lặp** | Không có record nào: offset 50 đã commit |

Hai điều rút ra:

1. Classic: công việc làm trong lúc đã bị loại sẽ bị làm lại. Nếu xử lý mỗi batch thường xuyên vượt hạn, consumer rơi vào vòng lặp: bị loại, đọc lại, xử lý quá hạn, bị loại.
2. `onPartitionsLost` khác `onPartitionsRevoked`: khi "lost", partition có thể **đã thuộc về consumer khác**, nên không được commit trong listener. Code chỉ commit trong `onPartitionsRevoked` sẽ không commit gì ở trường hợp này (đúng ý), còn code dọn dẹp tài nguyên cần đặt ở cả hai.

Kết quả "commit thành công" của giao thức mới chỉ đo trong nhóm **một** thành viên, nơi partition chắc chắn quay về đúng consumer cũ. Với nhóm nhiều thành viên, partition có thể đã giao cho người khác; không nên dựa vào hành vi này mà nên giữ thời gian xử lý mỗi batch dưới hạn.

Cách chữa gốc: giảm `max.poll.records` (ít record mỗi batch), hoặc tăng `max.poll.interval.ms` theo thời gian xử lý thật **cộng biên an toàn**, hoặc tách xử lý chậm ra (pause partition, xử lý ở thread khác, resume).

```properties
group.id=billing
group.protocol=consumer          # client 4.x với broker 4.x; bỏ dòng này nếu còn broker 3.x
enable.auto.commit=false         # commit thủ công sau khi xử lý
auto.offset.reset=earliest       # nhóm mới đọc cả dữ liệu đã có
max.poll.records=200             # để mỗi batch xử lý xong trong khoảng thời gian an toàn
max.poll.interval.ms=300000
isolation.level=read_committed   # chỉ khi producer dùng transaction
client.id=billing-1
```

<span id="how-exactly-once-consumption"></span>

## 8. `read_committed` và exactly-once phía consumer

`isolation.level` mặc định là `read_uncommitted`: consumer thấy cả record của transaction đã abort. Với `read_committed`, consumer chỉ đọc tới last stable offset và bỏ record bị abort (lab K6: 20 thay vì 30 record; offset nhảy từ 9 sang 22).

Exactly-once đầu cuối chỉ có trong mô hình **đọc–xử lý–ghi trong Kafka**: producer transaction ghi kết quả và gọi `sendOffsetsToTransaction()` để commit offset của consumer trong cùng transaction ([Producer, mục 9](producers.md#how-transactions-exactly-once-semantics)). Kafka Streams làm sẵn việc này với `processing.guarantee=exactly_once_v2`.

Khi đích là database: lưu offset vào cùng database, trong cùng transaction với dữ liệu, và khi được giao partition thì `seek()` tới offset đã lưu. Khi đó committed offset trong Kafka chỉ còn để giám sát lag.

<span id="why-pull-vs-push-model"></span>

## 9. Vì sao thiết kế như vậy

| Quyết định | Lý do | Cái giá |
|---|---|---|
| Consumer kéo, tự giữ offset | Consumer chậm không làm nghẽn broker; đọc lại dễ; broker không giữ trạng thái từng tin | Ứng dụng tự chịu trách nhiệm commit đúng chỗ |
| Một partition một consumer trong nhóm | Giữ thứ tự theo partition mà không cần khóa | Song song tối đa bằng số partition |
| `poll()` gánh cả việc nhóm (classic) | Một thread, không cần đồng bộ | Xử lý lâu làm nghẽn mọi thứ, kể cả rebalance |
| Giao thức consumer chuyển logic về broker | Không có rào chắn chung; client đơn giản; một thành viên chậm không kéo cả nhóm | Thay đổi theo nhịp heartbeat; cần broker 4.0+ |
| Offset lưu trong topic compacted | Bền như dữ liệu, không cần hệ thống ngoài | Offset có hạn (7 ngày sau khi nhóm trống) |

<span id="trade-offs"></span>

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Rebalance liên tục, lag tăng | Xử lý một batch lâu hơn `max.poll.interval.ms` | Log `consumer poll timeout has expired`; thời gian xử lý mỗi batch |
| `CommitFailedException` | Consumer đã bị loại khỏi nhóm trước khi commit (classic) | Lab K8; giảm `max.poll.records` |
| Tin bị xử lý hai lần sau deploy | Auto-commit hoặc commit sau xử lý, consumer bị dừng giữa chừng | Lab K7; làm xử lý idempotent |
| Tin bị mất sau sự cố | Commit trước khi xử lý, hoặc xử lý bất đồng bộ rồi commit position | Lab K7; tìm chỗ commit trong code |
| Nhóm mới không đọc dữ liệu cũ | `auto.offset.reset=latest` mặc định | Lab K11 |
| Mỗi lần deploy cả nhóm dừng vài giây | Eager rebalance, thành viên động | Chuyển sang cooperative hoặc `group.protocol=consumer`; static membership (lab K9, K12) |
| Thêm consumer không tăng tốc | Số consumer ≥ số partition | Lab K10; `kafka-consumer-groups.sh --describe` |
| Consumer khởi tạo lỗi `cannot be set when group.protocol=CONSUMER` | Còn để `session.timeout.ms`, `heartbeat.interval.ms` hoặc `partition.assignment.strategy` | Bỏ các cấu hình đó; chỉnh phía broker nếu cần |
| Lag theo từng partition lệch nhau | Key phân bố lệch (partition nóng) | Cột LAG theo partition; phân bố key |

```bash
kafka-consumer-groups.sh --bootstrap-server b1:9092 --describe --group billing
# GROUP   TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG  CONSUMER-ID ...
```

<span id="real-world"></span>

## 11. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới sự khác nhau giữa position và committed offset, bằng một ví dụ đánh dấu trang sách.
2. Consumer dùng auto-commit mặc định, xử lý 1.000 record mỗi giây, bị kill đột ngột. Ước lượng tối đa bao nhiêu record bị xử lý lại.
3. Vì sao một nhóm 30 consumer dùng eager rebalance lại dừng toàn bộ khi chỉ một consumer khởi động lại? Có những cách nào để tránh?
4. `onPartitionsLost` và `onPartitionsRevoked` khác nhau thế nào, và vì sao không được commit trong `onPartitionsLost`?
5. Một nhóm consumer mới triển khai, topic đã có 2 triệu record. Nhóm đọc được bao nhiêu record cũ với cấu hình mặc định?
6. **Dự đoán (chưa chạy trong lab):** nhóm dùng giao thức consumer có 3 thành viên trên topic 6 partition; một thành viên bị kill (không `close()`). Bao lâu sau partition của nó có người xử lý, với cấu hình broker mặc định?
7. **Phát biểu sai:** "Tăng `session.timeout.ms` lên 10 phút sẽ hết bị rebalance khi xử lý chậm." Sai ở đâu?
8. **Đổi một dữ kiện:** câu 3, nếu dùng static membership với giao thức classic và một consumer chết hẳn (không quay lại) thì sao?

**Sai câu nào thì đọc lại:** câu 1, 2 → mục 1, 4; câu 3, 8 → mục 6; câu 4, 7 → mục 3, 7; câu 5 → mục 5; câu 6 → mục 3, 6.3.

??? note "Đáp án"
    1. Position là trang bạn đang đọc; committed offset là tờ đánh dấu bạn kẹp vào sách. Mất sách (consumer chết) thì người cầm sách mới mở ở chỗ tờ đánh dấu, không phải chỗ bạn đang đọc dở. *(Cơ chế.)*
    2. Khoảng 5 giây dữ liệu (`auto.commit.interval.ms` = 5.000), tức tới khoảng 5.000 record, cộng phần của batch đang xử lý. *(Suy luận; lab K7 đo trường hợp nhỏ: 100 record xử lý lại.)*
    3. Eager bắt mọi thành viên trả hết partition và chờ nhau ở rào chắn. Tránh bằng cooperative assignor, giao thức consumer, hoặc static membership cho lần khởi động lại. *(Đo được: lab K9 eager trả 6/6, cooperative và consumer trả 3/6; lab K12 static: 0 lần thu hồi.)*
    4. Revoked: partition được trả lại có trật tự, consumer vẫn là chủ cho tới lúc trả, nên commit được. Lost: consumer đã bị loại, partition có thể đã thuộc người khác; commit lúc đó có thể ghi đè offset của người mới. *(Đo được: lab K8 classic gọi `onPartitionsLost`, không gọi `onPartitionsRevoked`.)*
    5. Không record nào: mặc định `latest` bắt đầu từ cuối. *(Đo được: lab K11, 0/100.)*
    6. Khoảng `group.consumer.session.timeout.ms` (45 s) để broker nhận ra thành viên chết, cộng một vài nhịp heartbeat (5 s) để giao partition cho thành viên còn lại. *(Suy luận từ cấu hình mặc định ở `GroupCoordinatorConfig`; chưa đo.)*
    7. Xử lý chậm bị phát hiện bởi `max.poll.interval.ms`, không phải session timeout (heartbeat chạy ở thread nền nên vẫn đều). Tăng session timeout chỉ làm chậm việc phát hiện consumer chết thật. Với giao thức consumer, client thậm chí không được đặt `session.timeout.ms`. *(Cơ chế theo source `ConsumerConfig`; log của lab K8 cho thấy consumer bị loại vì poll timeout.)*
    8. Partition của consumer đó không ai xử lý cho tới hết session timeout, rồi mới được chia lại. Static membership đổi khả năng chịu deploy lấy thời gian phát hiện lỗi chậm hơn. *(Suy luận từ cơ chế; lab K12 chỉ đo trường hợp quay lại kịp.)*

**Sau khi đối chiếu:** nếu sai câu 2 hoặc 4, hãy chạy lại K7 và K8 rồi tự giải thích từng dòng kết quả.

## 12. Thử trên máy

```bash
python docs/kafka/labs/run_lab.py --run --only K7,K8,K9,K10,K11,K12 --output artifacts/runs/<run-id>
```

Thử sửa K9 thêm consumer thứ ba, hoặc đặt `group.consumer.heartbeat.interval.ms` thấp hơn ở broker (biến môi trường `KAFKA_GROUP_CONSUMER_HEARTBEAT_INTERVAL_MS` trong `run_lab.py`, tối thiểu 5.000 theo mặc định của `group.consumer.min.heartbeat.interval.ms`) để xem thời gian của giao thức consumer thay đổi ra sao.

!!! note "Kafka 3.x khác gì"
    - Giao thức consumer (KIP-848): bản thử nghiệm ở 3.7, GA ở 4.0. Client 3.x chỉ dùng classic.
    - `session.timeout.ms` mặc định 45 s từ 3.0 (trước đó 10 s).
    - Mặc định `partition.assignment.strategy` = `[RangeAssignor, CooperativeStickyAssignor]` từ 3.0.
    - Share group (KIP-932, nhiều consumer đọc chung một partition): preview 4.1, sẵn sàng production từ 4.2.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Storage](../internals/storage.md): offset, segment và `__consumer_offsets` nằm trên đĩa thế nào.
- [Replication](../internals/replication.md): vì sao consumer chỉ thấy record đến high watermark.
- [Kafka Streams](../streams/kafka_streams.md): đọc–xử lý–ghi exactly-once mà không tự viết poll loop.
