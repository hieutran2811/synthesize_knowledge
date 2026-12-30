---
title: "Kafka Architecture & Core Concepts – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Apache Kafka 4.4.0 (KRaft), kafka-clients 4.4.0; Kafka 3.x differences are marked"
source_count: 7
---
# Kafka Architecture & Core Concepts – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** không cần · **Học tiếp:** [Producer](producers.md), [Consumer](consumers.md)

**Bài này dành cho ai:** người chưa dùng Kafka, hoặc đã dùng nhưng mới coi nó là "một message queue nhanh". Bài dựng mô hình đầu óc cho cả topic; các bài sau đi sâu từng phần.

**Học xong bạn làm được:**

1. Lần theo một record từ lúc ứng dụng gọi `send()` tới lúc consumer commit offset, và nói được dữ liệu nằm ở đâu, sẽ mất hay lặp nếu máy sập ở từng bước.
2. Giải thích vì sao partition vừa là đơn vị thứ tự, vừa là đơn vị song song, vừa là giới hạn khi mở rộng.
3. Quyết định khi nào Kafka là lựa chọn đúng, khi nào một queue (RabbitMQ) hoặc chính database là đủ.

**Nguồn:** [Kafka 4.4 design](https://kafka.apache.org/44/design/design/), [log implementation](https://kafka.apache.org/44/implementation/log/), [KRaft operations](https://kafka.apache.org/44/operations/kraft/), [upgrade notes 4.0–4.4](https://kafka.apache.org/44/getting-started/upgrade/), lab K1–K12 (`artifacts/runs/t03-lab-2026-12-29-r5`).

<span id="what-kafka-la-gi"></span>

## 1. Kafka giải quyết bài toán gì

Hình dung ba hệ thống cần biết "đơn hàng vừa được thanh toán": kho, kế toán và email. Cách thô nhất là dịch vụ thanh toán gọi lần lượt ba API. Khi email chậm, thanh toán chậm theo; khi kế toán sập, thanh toán phải tự lưu lại để gọi lại sau; thêm hệ thống thứ tư thì phải sửa code thanh toán.

Kafka tách hai phía bằng một **log**: một danh sách chỉ được nối thêm vào cuối, mỗi phần tử có số thứ tự (**offset**). Bên ghi (**producer**) chỉ cần nối sự kiện vào log. Mỗi bên đọc (**consumer**) tự nhớ mình đã đọc tới offset nào, đọc theo tốc độ của mình, và có thể quay lại đọc từ đầu.

Điểm khác cốt lõi so với một queue thông thường:

| | Queue kiểu "lấy rồi xóa" (RabbitMQ classic queue) | Log của Kafka |
|---|---|---|
| Khi consumer đọc xong | Message bị xóa khỏi queue | Record vẫn nằm đó; chỉ offset của consumer tiến lên |
| Thêm một bên đọc mới | Phải tạo thêm queue và cấu hình định tuyến | Tạo consumer group mới, đọc từ đầu hoặc từ cuối |
| Đọc lại dữ liệu cũ | Không được (đã xóa) | Được, trong thời hạn retention |
| Khi nào dữ liệu bị xóa | Khi được ACK | Khi hết hạn retention hoặc bị compaction thay thế |
| Thứ tự | Theo queue | Chỉ trong từng partition |

!!! warning "Dễ nhầm"
    "Consumer đã đọc thì record bị xóa" là mô hình của queue, không phải của Kafka. Trong Kafka, đọc không làm thay đổi log. Dữ liệu mất đi chỉ vì retention (theo thời gian hoặc dung lượng) hoặc compaction, xem [Storage](../internals/storage.md).

**Khi nào nên chọn Kafka:** nhiều bên cùng cần một luồng sự kiện; cần đọc lại (rebuild một hệ thống từ lịch sử); thông lượng lớn và đều; cần giữ thứ tự theo từng thực thể (khách hàng, tài khoản); làm xương sống cho CDC và stream processing.

**Khi nào không nên:** chỉ có một bên nhận và mỗi việc cần xác nhận riêng, thử lại riêng, hẹn giờ riêng (một job queue như RabbitMQ đơn giản hơn); cần truy vấn ngẫu nhiên theo khóa (đó là việc của database); lưu lượng vài chục sự kiện mỗi phút và đội không có người vận hành Kafka (một bảng outbox trong database có thể đủ).

<span id="how-producer-replication-durability-flow"></span>

## 2. Lần theo một record từ `send()` tới commit

Đây là bảng quan trọng nhất của bài. Mọi chủ đề sau (độ bền, lặp, mất, độ trễ) đều là câu hỏi "record đang ở chặng nào khi có sự cố".

| # | Chặng | Dữ liệu nằm ở đâu | Nếu sập ngay sau chặng này |
|---|---|---|---|
| 1 | Ứng dụng gọi `send(record)` | RAM của producer: serializer đổi key/value thành byte, partitioner chọn partition | Record mất; ứng dụng chưa nhận kết quả nào. `send()` đã trả về một `Future` |
| 2 | Record vào `RecordAccumulator` | Một batch trong RAM, chờ đủ `batch.size` hoặc hết `linger.ms` (mặc định 5 ms) | Mất mọi record chưa gửi. Đây là lý do phải `flush()`/`close()` khi tắt ứng dụng |
| 3 | Sender thread gửi batch tới **leader** của partition | Trên mạng | Producer không nhận phản hồi, sẽ gửi lại (retry) cho tới `delivery.timeout.ms` (mặc định 120 s) |
| 4 | Leader nối batch vào file log | Page cache của hệ điều hành trên máy leader, chưa chắc đã xuống đĩa | Nếu chỉ một máy sập và có replica khác đã chép, không mất. Kafka không `fsync` từng batch: độ bền dựa vào nhiều replica, không dựa vào đĩa của một máy |
| 5 | Các **follower** kéo (fetch) batch về | Page cache của các follower | Leader sập: một replica trong ISR lên thay, không mất dữ liệu đã được chép |
| 6 | Đủ replica trong ISR đã có batch: **high watermark** tiến lên | Record được coi là "committed" | Từ đây consumer mới thấy record. Với `acks=all`, leader trả ACK cho producer ở chặng này |
| 7 | Consumer `poll()` và nhận record | RAM của consumer | Consumer sập trước khi xử lý xong: lần sau đọc lại từ offset đã commit gần nhất |
| 8 | Consumer commit offset | Topic nội bộ `__consumer_offsets` | Lần sau bắt đầu từ offset này. Commit trước khi xử lý thì có thể mất, sau thì có thể lặp (lab K7) |

!!! warning "Dễ nhầm"
    `send()` không phải là "đã gửi". Nó chỉ đặt record vào bộ đệm trong RAM và trả về ngay (trừ khi phải chờ metadata hoặc bộ đệm đầy, khi đó nó chặn tối đa `max.block.ms`). Muốn biết record đã được broker xác nhận, phải đọc kết quả của `Future` hoặc callback.

Hai con số đo được giúp thấy bảng này không phải lý thuyết:

- Lab K4: gửi tới một topic không tồn tại, `send()` chặn đúng `max.block.ms` (đặt 3.000 ms, đo được 3.002 ms) rồi báo `TimeoutException: Topic ... not present in metadata after 3000 ms`. "Bất đồng bộ" vẫn có thể chặn luồng gọi.
- Lab K7: consumer xử lý 100 record rồi sập trước lần auto-commit kế tiếp; consumer thay thế xử lý lại đúng 100 record đó.

<span id="components"></span>

## 3. Các thành phần

<span id="topic-partition"></span>

### 3.1 Topic, partition, offset

**Topic** là tên của một luồng sự kiện (`orders`, `payments`). Topic chỉ là metadata; dữ liệu nằm trong các **partition**. Mỗi partition là một log riêng, có offset riêng bắt đầu từ 0.

```text
topic orders, 3 partition
  partition 0: [0][1][2][3][4][5] ...
  partition 1: [0][1][2][3] ...
  partition 2: [0][1][2][3][4] ...
```

Partition đồng thời là ba thứ:

1. **Đơn vị thứ tự.** Kafka chỉ đảm bảo thứ tự trong một partition. Hai record ở hai partition không có quan hệ trước sau nào.
2. **Đơn vị song song.** Trong một consumer group, mỗi partition chỉ được giao cho một consumer tại một thời điểm. 12 partition thì tối đa 12 consumer cùng làm việc; consumer thứ 13 ngồi chơi (lab K10: 5 consumer trên 3 partition, phân bổ `[1, 1, 1, 0, 0]`).
3. **Đơn vị sao chép và phân tải.** Mỗi partition có một leader và các follower trên các broker khác nhau.

<span id="record-message"></span>

### 3.2 Record

Một record gồm: key (tùy chọn), value, timestamp, headers, và sau khi ghi thì có partition và offset.

**Key quyết định partition.** Với partitioner mặc định, record có key được băm (murmur2) rồi lấy phần dư theo số partition: cùng key thì cùng partition, nên các sự kiện của cùng một khách hàng giữ được thứ tự. Lab K3: gửi cùng một key 20 lần, cả 20 lần vào một partition.

Hệ quả ít người để ý: **tăng số partition làm đổi chỗ của key.** Lab K3: 1.000 key trên topic 6 partition, tăng lên 12 partition, **531/1.000** key chuyển sang partition khác. Các record cũ của key đó vẫn nằm ở partition cũ, record mới vào partition mới: thứ tự theo key bị gãy tại thời điểm tăng.

Record không có key: từ Kafka 3.3, producer dùng partitioner "dính" (sticky): gom record vào một partition cho tới khi đủ một batch rồi mới chuyển, chứ không chia đều từng record. Lab K3 (chạy riêng, lần r6): trong 6.000 record không key, 5.779 được xác nhận và rơi thành 19 đoạn liên tiếp, trung bình 304 record mỗi đoạn; 221 record còn lại hết hạn ở một partition (xem ghi chú ở [Producer §10](producers.md#10-chon-partition)).

<span id="broker"></span>

### 3.3 Broker và controller

Một tiến trình Kafka có thể đóng một hoặc cả hai vai:

- **Broker:** lưu replica của các partition, nhận ghi từ producer, phục vụ fetch của consumer và follower.
- **Controller:** giữ **metadata** của cluster: có những topic nào, partition nào do broker nào làm leader, ISR gồm ai. Các controller tạo thành một quorum dùng giao thức Raft (KRaft); tại mỗi thời điểm có một controller hoạt động, các controller khác dự phòng.

Metadata được ghi thành một log riêng (`__cluster_metadata`), và các broker đọc log đó để biết trạng thái mới nhất. Quorum cần đa số controller còn sống mới ghi được metadata: 3 controller chịu được 1 máy hỏng, 5 controller chịu được 2.

Vì sao cần controller tách khỏi broker: nếu mỗi broker tự quyết leader cho mình, hai broker có thể cùng tưởng mình là leader của một partition (split-brain). Một nơi duy nhất quyết định, ghi quyết định vào log có đồng thuận, và mỗi lần đổi leader thì tăng **leader epoch**, giúp broker cũ biết mình đã mất quyền.

Chế độ kết hợp (`process.roles=broker,controller`) tiện cho máy dev và lab; production thường tách controller ra máy riêng để tải dữ liệu không làm chậm việc quyết định metadata.

<span id="how-kraft-mode-kafka-33-zookeeper-free"></span>

### 3.4 KRaft thay ZooKeeper

Từ Kafka 4.0, **chỉ còn KRaft**: chế độ ZooKeeper đã bị gỡ. Một cluster 3.x đang chạy ZooKeeper phải chuyển sang KRaft khi còn ở 3.x (bản 3.9 là bản cầu nối) rồi mới nâng lên 4.x được ([upgrade notes](https://kafka.apache.org/44/getting-started/upgrade/), [ZooKeeper → KRaft](https://kafka.apache.org/44/getting-started/zk2kraft/)).

```properties
# một node chỉ làm controller
process.roles=controller
node.id=1
controller.listener.names=CONTROLLER
listeners=CONTROLLER://0.0.0.0:9093
# quorum động: liệt kê điểm khởi đầu, danh sách voter thêm bớt được bằng lệnh
controller.quorum.bootstrap.servers=c1:9093,c2:9093,c3:9093
```

Trong cấu hình cũ (quorum tĩnh) bạn sẽ gặp `controller.quorum.voters=1@c1:9093,2@c2:9093,3@c3:9093`. Theo tài liệu 4.4, quorum động gắn với `kraft.version=1`; từ 4.1 có đường nâng một cluster quorum tĩnh lên quorum động, sau đó mới bỏ `controller.quorum.voters` ([KRaft operations](https://kafka.apache.org/44/operations/kraft/)).

<span id="how-topic-operations"></span>

### 3.5 Thao tác topic cơ bản

```bash
kafka-topics.sh --bootstrap-server b1:9092 --create --topic orders \
  --partitions 12 --replication-factor 3 --config min.insync.replicas=2
kafka-topics.sh --bootstrap-server b1:9092 --describe --topic orders
# Topic: orders  Partition: 0  Leader: 2  Replicas: 2,3,1  Isr: 2,3,1  Elr:  LastKnownElr:
kafka-topics.sh --bootstrap-server b1:9092 --alter --topic orders --partitions 24   # chỉ tăng, không giảm
```

Không thể giảm số partition. Tăng thì được nhưng làm đổi chỗ key (mục 3.2), nên chọn số partition từ đầu đủ cho vài năm tăng trưởng.

<span id="how-consumer-group-offset-flow"></span>

## 4. Consumer group và offset (tóm tắt)

Các consumer cùng `group.id` chia nhau các partition của topic. Mỗi group có offset riêng, nên hai group (kế toán và email) cùng đọc một topic mà không ảnh hưởng nhau.

Một broker đóng vai **group coordinator** cho mỗi group: giữ danh sách thành viên, chia partition, và lưu offset đã commit vào `__consumer_offsets`. Khi thành viên vào hoặc ra, partition được chia lại (**rebalance**). Kafka 4.x có hai giao thức:

- **classic** (mặc định của client 4.4): các thành viên tự chia với nhau qua một "leader" phía client.
- **consumer** (KIP-848, GA từ 4.0): broker tự tính phân công và đẩy dần thay đổi cho từng thành viên, không cần cả nhóm dừng lại.

Lab K9 đo khi một consumer thứ hai vào nhóm 6 partition: giao thức classic kiểu eager làm consumer cũ **trả lại cả 6 partition** rồi nhận lại 3; kiểu cooperative và giao thức consumer chỉ trả 3 partition cần chuyển. Chi tiết và cái giá về thời gian ở [Consumer](consumers.md).

<span id="how-retention-log-compaction"></span>

## 5. Retention và compaction (tóm tắt)

Mỗi partition trên đĩa là một chuỗi **segment** (mặc định 1 GB mỗi segment). Kafka xóa cả segment chứ không xóa từng record:

- `cleanup.policy=delete` (mặc định): xóa segment cũ khi quá `retention.ms` (mặc định 7 ngày) hoặc khi partition vượt `retention.bytes` (mặc định không giới hạn).
- `cleanup.policy=compact`: giữ lại bản mới nhất của mỗi key; record có value `null` (tombstone) báo xóa key. Dùng cho topic dạng "trạng thái hiện tại" như `__consumer_offsets` hoặc bảng CDC.

Chi tiết cơ chế ở [Storage](../internals/storage.md).

<span id="how-exactly-once-semantics-eos"></span>

## 6. Đảm bảo giao nhận: at-most, at-least, exactly-once

| Mức | Cách đạt được | Cái giá |
|---|---|---|
| At-most-once | `acks=0`, hoặc consumer commit trước khi xử lý | Có thể mất (lab K7: commit trước rồi sập thì 100 record không bao giờ được xử lý) |
| At-least-once | `acks=all` + retry; consumer xử lý xong mới commit | Có thể lặp (lab K7: tối đa một batch) |
| Exactly-once **trong Kafka** | Producer idempotent + transaction; consumer `isolation.level=read_committed` | Chỉ đúng cho đường Kafka → Kafka (đọc, xử lý, ghi, commit offset trong cùng một transaction) |

**Producer idempotent** (mặc định từ 3.0): mỗi producer có một `producerId` và đánh số thứ tự cho batch của từng partition; broker bỏ batch trùng số khi producer gửi lại. Nhờ vậy retry không tạo bản sao. Lab K2 đọc thẳng file log: producer mặc định có `producerId` ≥ 0 (lần r5 là 10, con số tùy lần chạy), còn producer đặt `acks=1` có `producerId` = **-1**, tức idempotence đã bị tắt mà không báo lỗi.

**Transaction** cho phép ghi nhiều partition và commit offset cùng lúc: hoặc tất cả có hiệu lực, hoặc không. Lab K6: ba transaction (commit, abort, commit), mỗi cái 10 record:

- consumer `read_uncommitted` (mặc định) thấy **30** record, kể cả 10 record đã abort;
- consumer `read_committed` thấy **20**, offset nhảy từ 9 sang 22;
- offset cuối là **33**, không phải 30: mỗi transaction ghi thêm một **control marker** chiếm một offset.

!!! warning "Dễ nhầm"
    "Kafka có exactly-once" không có nghĩa ứng dụng ghi vào database đúng một lần. Transaction của Kafka không bao trùm database của bạn. Khi đích là hệ thống ngoài, cần consumer idempotent (khóa duy nhất, upsert) hoặc lưu offset cùng transaction với dữ liệu ở database.

<span id="how-partition-assignment-balancing"></span>

## 7. Chọn số partition và phân tải

Số partition quyết định trần song song phía consumer và cách tải trải ra các broker. Cách ước lượng thô:

```text
partition >= max( thông lượng mục tiêu / thông lượng một consumer xử lý được,
                  thông lượng mục tiêu / thông lượng ghi của một partition )
```

Ví dụ: cần 30 MB/s, một consumer xử lý được 3 MB/s, thì cần ít nhất 10 partition; chọn 12 hoặc 24 để có chỗ tăng trưởng và chia đều cho 3 hoặc 6 broker.

Nhiều partition không miễn phí: mỗi partition là các file trên đĩa, một mục trong metadata, thêm việc khi bầu leader, và producer giữ batch riêng cho từng partition (nhiều partition thì batch nhỏ hơn). Đừng tạo 1.000 partition "cho chắc" cho một topic 1 MB/s.

<span id="why-kafka-vs-alternatives"></span>

## 8. Kafka so với các lựa chọn khác

<span id="compare-kafka-vs-rabbitmq"></span>

| Tiêu chí | Kafka | RabbitMQ | Bảng outbox trong database |
|---|---|---|---|
| Mô hình | Log bền, nhiều bên đọc độc lập | Queue, định tuyến linh hoạt qua exchange | Một bảng, một tiến trình đọc và đẩy đi |
| Đọc lại lịch sử | Có, theo retention | Không (trừ stream queue) | Có nếu không xóa dòng |
| Thứ tự | Theo partition | Theo queue, mất khi nhiều consumer cạnh tranh | Theo cột thứ tự |
| Thử lại từng message, hẹn giờ, ưu tiên | Không có sẵn; tự dựng retry topic hoặc dùng share group (4.2+) | Có sẵn | Tự viết |
| Thông lượng | Rất cao, nhờ ghi tuần tự và batch | Cao vừa | Giới hạn bởi database |
| Vận hành | Cluster, controller, giám sát lag | Đơn giản hơn | Không thêm hệ thống |

Kafka 4.2 có thêm **share group** (KIP-932, "Queues for Kafka"): nhiều consumer cùng đọc một partition, mỗi record được xác nhận riêng. Nó thu hẹp khoảng cách với queue, nhưng đổi lại mất thứ tự theo partition.

<span id="trade-offs"></span>

## 9. Vì sao thiết kế như vậy

| Quyết định | Lý do | Cái giá |
|---|---|---|
| Log chỉ nối thêm, không sửa | Ghi tuần tự nhanh trên cả HDD lẫn SSD; nhiều bên đọc độc lập; đọc lại được | Không sửa hay xóa được từng record (trừ compaction theo key) |
| Không `fsync` từng batch, dựa vào replica | Độ trễ thấp, thông lượng cao | Nếu mọi replica cùng mất điện trước khi xuống đĩa thì mất dữ liệu; cần replica ở các rack khác nhau |
| Thứ tự chỉ trong partition | Partition độc lập nên song song được | Muốn thứ tự toàn cục phải dùng 1 partition (mất song song) |
| Consumer kéo (pull), tự giữ offset | Consumer chậm không làm nghẽn broker; đọc lại được | Phải tự lo commit đúng chỗ; giám sát lag |
| Batch và nén ở producer | Ít request hơn, ít byte hơn (lab K5: zstd giảm 8,1 MB xuống 1,2 MB) | Thêm độ trễ tối đa `linger.ms` và CPU ở producer |
| Metadata qua quorum KRaft | Một nguồn sự thật, fence broker cũ bằng epoch | Quorum mất đa số thì không đổi được leader hay tạo topic |

<span id="real-world"></span>

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| `send()` treo vài chục giây | Không lấy được metadata (sai `bootstrap.servers`, topic chưa tạo và auto-create tắt) hoặc bộ đệm đầy | Log `not present in metadata after ... ms`; metric `bufferpool-wait-time-ns-total` |
| Consumer đọc chậm dần, lag tăng | Ít partition hơn số consumer cần; xử lý chậm | `kafka-consumer-groups.sh --describe`: cột LAG từng partition |
| Thêm consumer mà không nhanh hơn | Số consumer đã bằng số partition | Đếm partition; consumer thừa có 0 partition |
| Thứ tự theo khách hàng bị đảo | Vừa tăng partition, hoặc record không có key, hoặc retry khi tắt idempotence | Lịch sử `--alter --partitions`; cấu hình producer |
| Consumer mới không thấy dữ liệu cũ | `auto.offset.reset=latest` (mặc định) | Lab K11: group mới bỏ qua 100 record có sẵn, chỉ đọc 10 record ghi sau |
| Consumer `read_committed` đứng yên dù có dữ liệu mới | Một transaction đang mở chặn **last stable offset** | Lab K6: 5 record ghi thường sau một transaction mở không hiện ra cho tới khi transaction kết thúc |

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới, không dùng thuật ngữ: vì sao trong Kafka "đọc xong" không làm dữ liệu biến mất, và khi nào dữ liệu thật sự bị xóa?
2. Topic `orders` có 6 partition, một consumer group có 8 consumer. Bao nhiêu consumer làm việc? Thêm consumer thứ 9 có ích gì không?
3. Vì sao record của cùng một khách hàng nên có cùng key? Điều gì xảy ra với thứ tự của khách đó khi tăng partition từ 6 lên 12?
4. Ở chặng nào của bảng mục 2 thì consumer bắt đầu nhìn thấy record? Vì sao không sớm hơn?
5. Một transaction của Kafka abort. Consumer mặc định có thấy các record của nó không? Consumer `read_committed` thì sao?
6. **Dự đoán (chưa chạy trong lab):** một topic có 1 partition, producer gửi 10 record không key với `linger.ms=0`. Consumer đọc ra theo thứ tự nào? Nếu topic có 3 partition thì sao?
7. **Phát biểu sai:** "Kafka ghi xuống đĩa bằng `fsync` mỗi batch nên mất điện cũng không mất dữ liệu." Sai ở đâu?
8. **Đổi một dữ kiện:** câu 2, nếu nhóm dùng share group thay cho consumer group thì 8 consumer có cùng làm việc được không, và mất gì?

**Sai câu nào thì đọc lại:** câu 1 → mục 1, 5; câu 2, 8 → mục 3.1, 8; câu 3 → mục 3.2; câu 4, 7 → mục 2; câu 5 → mục 6; câu 6 → mục 3.1, 3.2.

??? note "Đáp án"
    1. Kafka giống một cuốn sổ ghi nối tiếp: mỗi người đọc tự kẹp một tờ đánh dấu trang của mình, đọc xong chỉ dời tờ đánh dấu, không xé trang. Trang bị bỏ đi khi sổ quá cũ (retention) hoặc khi có trang mới hơn cho cùng một mục (compaction). *(Cơ chế, theo tài liệu design.)*
    2. 6 consumer làm việc, 2 ngồi chơi; consumer thứ 9 cũng ngồi chơi. Consumer thừa chỉ có ích làm dự phòng: khi một consumer chết, nó nhận partition. *(Đo được: lab K10, 5 consumer trên 3 partition ra `[1, 1, 1, 0, 0]`.)*
    3. Cùng key thì cùng partition nên giữ thứ tự. Khi tăng lên 12, khoảng một nửa số key đổi partition; record mới của khách đó có thể được đọc trước record cũ còn nằm ở partition cũ. *(Đo được: lab K3, 531/1.000 key đổi chỗ.)*
    4. Chặng 6: khi high watermark vượt qua record, tức record đã có trên đủ replica trong ISR. Nếu consumer đọc sớm hơn, leader sập và một follower chưa có record lên thay, consumer sẽ đã thấy một record mà cluster "quên" mất. *(Cơ chế, theo tài liệu replication; chưa đo trong lab này.)*
    5. Consumer mặc định (`read_uncommitted`) thấy cả record của transaction đã abort; `read_committed` thì không. *(Đo được: lab K6, 30 so với 20 record.)*
    6. Một partition: đúng thứ tự gửi, vì producer idempotent giữ thứ tự kể cả khi retry. Ba partition: thứ tự trong từng partition được giữ, nhưng consumer có thể đọc xen kẽ giữa các partition; không có thứ tự chung. *(Suy luận từ mục 3.1.)*
    7. Kafka không `fsync` từng batch; mặc định để hệ điều hành tự đẩy page cache xuống đĩa. Độ bền đến từ việc có nhiều replica trên nhiều máy. Mất điện cùng lúc mọi replica có thể mất phần chưa xuống đĩa. *(Theo tài liệu design; `log.flush.interval.messages` mặc định là `Long.MAX_VALUE`, đã đối chiếu `ServerLogConfigs` ở tag 4.4.0.)*
    8. Được: share group cho nhiều consumer cùng đọc một partition, mỗi record được khóa và xác nhận riêng. Đổi lại mất thứ tự theo partition và theo key. *(Theo upgrade notes 4.2; chưa đo trong lab.)*

**Sau khi đối chiếu:** nếu sai câu 4 hoặc 7, hãy vẽ lại bảng mục 2 bằng tay trước khi đọc [Replication](../internals/replication.md).

## 12. Thử trên máy

```bash
python docs/kafka/labs/run_lab.py                         # in kế hoạch, không chạy gì
python docs/kafka/labs/run_lab.py --run --only K3,K6,K10 --output artifacts/runs/<run-id>
```

Runner tạo một broker KRaft trong Docker, build `labs/kafkaapp` bằng Maven, chạy thí nghiệm, đọc file log bằng `kafka-dump-log` rồi xóa mọi container. Kết quả trong bài lấy từ lần chạy `t03-lab-2026-12-29-r5`.

!!! note "Kafka 3.x khác gì"
    - ZooKeeper: 3.x còn chạy được ZooKeeper; 4.0 gỡ hẳn. Muốn lên 4.x phải chuyển sang KRaft khi còn ở 3.x.
    - Producer: `linger.ms` mặc định là 0 ở 3.x, đổi thành 5 từ 4.0. Idempotence và `acks=all` là mặc định từ 3.0.
    - Partitioner sticky "thích nghi" có từ 3.3 (KIP-794); các lớp `DefaultPartitioner` và `UniformStickyPartitioner` bị gỡ ở 4.0.
    - Giao thức consumer mới (KIP-848) GA ở 4.0; 3.7 chỉ có bản thử nghiệm.

## Học tiếp

- [Producer](producers.md): batch, retry, idempotence, transaction ở mức code.
- [Consumer](consumers.md): poll loop, commit, rebalance và hai giao thức.
- [Storage](../internals/storage.md) và [Replication](../internals/replication.md): chuyện gì thật sự xảy ra trên đĩa và giữa các broker.
