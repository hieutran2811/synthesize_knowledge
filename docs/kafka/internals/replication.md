---
title: "Kafka Replication & Fault Tolerance – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0 (KRaft, ELR enabled as on new 4.1+ clusters); data-partition replication and its interaction with the KRaft controller; Kafka 3.x differences are marked"
source_count: 9
---
# Kafka Replication & Fault Tolerance – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Producer](../fundamentals/producers.md) (mục về `acks`), [Storage](storage.md) (mục 6 về các mốc offset) · **Học tiếp:** [Cluster operations](../operations/cluster_operations.md), [Production](../operations/production.md)

**Bài này dành cho ai:** người phải trả lời "mất một broker thì có mất dữ liệu không, có ngừng ghi không, ngừng bao lâu", và người chọn RF, `min.insync.replicas`, `acks` cho một topic.

**Học xong bạn làm được:**

1. Lần theo một record từ leader tới follower tới high watermark, và nói chính xác khi nào consumer thấy nó, khi nào producer nhận ACK.
2. Dự đoán điều gì xảy ra khi một, hai, rồi ba replica biến mất: ghi được không, đọc được không, mất gì.
3. Chọn RF / `min.insync.replicas` / `acks` / unclean election cho một topic và giải thích cái giá bằng số đo.

**Nguồn:** [design: replication 4.4](https://kafka.apache.org/44/design/design/), [eligible leader replicas 4.4](https://kafka.apache.org/44/operations/eligible-leader-replicas/), [broker configs 4.4](https://kafka.apache.org/44/configuration/broker-configs/), [KIP-966](https://cwiki.apache.org/confluence/x/mpOzDw), [KIP-392](https://cwiki.apache.org/confluence/display/KAFKA/KIP-392%3A+Allow+consumers+to+fetch+from+closest+replica), [`Partition.scala` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/core/src/main/scala/kafka/cluster/Partition.scala), [`ReplicationControlManager.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/metadata/src/main/java/org/apache/kafka/controller/ReplicationControlManager.java), [`ReplicationConfigs.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/server/src/main/java/org/apache/kafka/server/config/ReplicationConfigs.java), [`KRaftConfigs.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/raft/src/main/java/org/apache/kafka/raft/KRaftConfigs.java), lab K16, K19, K23 (`artifacts/runs/t03-cluster-2026-12-30-r1`), K17, K18 (`-r2`).

<span id="what-kafka-replication"></span>

## 1. Bài toán: một máy chết thì sao

Một partition chỉ nằm trên một broker thì broker đó chết là partition chết: không ghi, không đọc, và nếu đĩa hỏng thì mất luôn. Replication đặt cùng log lên **RF** broker (replication factor). Một bản là **leader**: nhận mọi lệnh ghi và (mặc định) mọi lệnh đọc. Các bản còn lại là **follower**: liên tục kéo dữ liệu mới từ leader về.

Ba câu hỏi mọi thiết kế replication phải trả lời, và Kafka trả lời bằng ba khái niệm:

| Câu hỏi | Khái niệm Kafka |
|---|---|
| Follower nào đủ mới để thay leader? | **ISR** (in-sync replicas) |
| Record nào chắc chắn không mất khi đổi leader, nên consumer được thấy? | **High watermark** (HW) |
| Leader ghi nhận xong khi nào thì trả lời producer? | `acks` + `min.insync.replicas` |

Phần còn lại của bài là ba khái niệm đó khi mọi thứ hỏng dần.

<span id="components-isr-in-sync-replicas"></span>

## 2. ISR: ai đang theo kịp

ISR là tập replica (gồm cả leader) mà leader coi là đang theo kịp. Follower bị loại khỏi ISR khi nó **không bắt kịp log end của leader trong `replica.lag.time.max.ms`** (30 giây). Không có ngưỡng "chậm N record": một follower tụt 10.000 record nhưng vẫn đều đặn bắt kịp trong 30 giây vẫn ở trong ISR; một follower ngừng fetch thì sau 30 giây bị loại.

Có một đường nhanh hơn: controller theo dõi heartbeat của mỗi broker (mỗi `broker.heartbeat.interval.ms` = 2 giây). Không nhận heartbeat trong `broker.session.timeout.ms` (9 giây) thì controller **fence** broker đó và gỡ nó khỏi ISR của mọi partition ngay, không chờ 30 giây.

Leader đề xuất thay đổi ISR, controller ghi vào metadata log (KRaft) rồi phát cho các broker. Follower quay lại ISR khi nó bắt kịp log end của leader.

<span id="how-replication-protocol"></span>

## 3. Đường đi của một record và high watermark

```text
t0  leader LEO=100  HW=100   ISR={1,2,3}
t1  producer gửi 1 record      → leader ghi, LEO=101          (consumer chưa thấy)
t2  follower 2, 3 fetch từ 100  → mỗi bên ghi, LEO=101
t3  fetch tiếp theo của follower báo "tôi đã có tới 101"
    → leader thấy mọi ISR ≥ 101 → HW=101                       (consumer thấy được)
    → producer acks=all nhận ACK
t4  follower biết HW=101 qua fetch response sau đó
```

- **LEO** (log end offset) của mỗi replica: vị trí ghi tiếp theo trên replica đó.
- **HW** = LEO nhỏ nhất trong ISR. Record dưới HW có mặt trên **mọi** replica trong ISR, nên đổi leader sang bất kỳ replica nào trong ISR cũng không mất nó. Consumer chỉ được đọc tới HW.
- Follower **kéo** (fetch), leader không đẩy. Lệnh fetch vừa xin dữ liệu mới vừa báo tiến độ, nên không cần kênh xác nhận riêng.
- **Leader epoch** tăng mỗi lần đổi leader. Replica quay lại sau failover hỏi leader mới "epoch E của tôi kết thúc ở offset nào ở chỗ anh", rồi cắt phần đuôi phân kỳ. Đó là cách Kafka tránh hai bản log khác nhau sau failover (file `leader-epoch-checkpoint` trong [Storage](storage.md)).

<span id="how-kraft-metadata-replication-khac-data-replication"></span>

## 4. Hai loại replication: dữ liệu và metadata

- **Dữ liệu**: record của topic, sao chép giữa broker theo leader/follower/ISR như trên.
- **Metadata**: ai là leader, ISR là gì, broker nào sống, cấu hình. Nằm trong metadata log, sao chép giữa các controller bằng Raft (KRaft), cần **đa số** voter.

Hai thứ hỏng độc lập. Lab của bài này chạy một controller riêng và ba broker, nên dừng cả hai broker vẫn còn controller để đổi leader và ISR. Mất đa số controller thì không có thay đổi leader/ISR nào commit được, kể cả khi mọi broker còn sống (xem [Cluster operations mục 6.3](../operations/cluster_operations.md)).

<span id="how-mininsyncreplicas-acks"></span>

## 5. `acks`, `min.insync.replicas` và quy tắc strict min ISR

`acks=all` (mặc định từ 3.0): leader trả ACK khi **mọi** replica trong ISR hiện tại đã có record, tức khi HW vượt qua nó. `min.insync.replicas` (mặc định 1) là **ngưỡng để nhận ghi**: nếu ISR nhỏ hơn ngưỡng, leader từ chối ghi `acks=all` với `NotEnoughReplicas`.

Hai chi tiết trong source 4.4 (`Partition.scala`) làm thay đổi cách hiểu quen thuộc:

1. **Ngưỡng thực tế = min(`min.insync.replicas`, RF).** Topic RF 1 với `min.insync.replicas` = 2 vẫn nhận ghi.
2. **Strict min ISR:** khi ISR < ngưỡng, leader **không tăng high watermark**, với bất kỳ `acks` nào. Ghi `acks=1` vẫn được leader nhận và trả ACK, nhưng record nằm trên HW nên consumer không thấy.

Lab K16 (RF 3, `min.insync.replicas` = 2, leader b1) đo từng bước:

| Bước | ISR | Ghi `acks=all` | Ghi `acks=1` | Consumer thấy |
|---|---|---|---|---|
| Cả 3 broker sống | 1,2,3 | 100/100 thành công | | 100 |
| Dừng b3 | 1,2 | 100/100 thành công | | 200 |
| Dừng b2 | 1; `Elr: 2` | **0/20**: `TimeoutException: Expiring 20 record(s) … 15001 ms has passed since batch creation` | **20/20 thành công** | **200** (end offset 200); trên đĩa leader có **220** record |
| Khởi động lại b2 | 1,2 | | | **220** |

Lỗi `acks=all` ở dòng ba mà ứng dụng nhận là `TimeoutException` sau `delivery.timeout.ms` (15 giây trong lab), không phải `NotEnoughReplicasException`. Theo cơ chế, `NotEnoughReplicas` là lỗi có thể retry nên producer retry cho tới hết `delivery.timeout.ms`; lab không ghi log của producer nên không thấy trực tiếp các lần retry (thông báo hết hạn giống nhau dù broker có trả lời hay không). Ứng dụng chỉ bắt `NotEnoughReplicasException` sẽ không bao giờ thấy lỗi này.

Hai dòng cuối là quy tắc strict min ISR thấy tận mắt: 20 record `acks=1` được ACK, nằm trên đĩa leader, nhưng **ẩn** cho tới khi b2 quay lại ISR. Nếu b1 chết hẳn trước khi đó, 20 record này mất dù producer đã nhận ACK. *(Đo được: lab K16.)*

!!! warning "Dễ nhầm"
    - "`min.insync.replicas` chỉ áp dụng cho `acks=all`, `acks=1` bỏ qua nó" chỉ đúng một nửa từ 3.7: `acks=1` không bị **từ chối**, nhưng HW đứng yên nên dữ liệu không **hiển thị**.
    - `acks=all` với ISR = {1,2,3} chờ **cả ba**, không phải "chờ đủ 2". `min.insync.replicas` không làm ghi nhanh hơn; nó chỉ quyết định khi nào từ chối.
    - RF 3 + `min.insync.replicas` = 3 nghĩa là mất **một** broker đã ngừng ghi. Cấu hình phổ biến RF 3 / min ISR 2 chịu được một broker vắng mà vẫn ghi.

### 5.1 Một follower đứng hình: ghi `acks=all` chờ bao lâu

ISR chỉ co lại sau khi phát hiện follower có vấn đề; trong lúc chờ, `acks=all` vẫn chờ follower đó. Lab K17: producer gửi đều 50 record/giây `acks=all` vào partition RF 3, `min.insync.replicas` = 2. Giây thứ 10, follower b3 bị **đóng băng** (`docker pause`: tiến trình còn đó nhưng không chạy, giống GC pause rất dài hoặc VM bị treo).

| Đại lượng | Kết quả |
|---|---|
| ISR bỏ b3 sau | **8,5 s** |
| Record gửi chậm (> 500 ms) | mọi record gửi từ 0,04 s tới 8,0 s sau lúc đóng băng |
| Độ trễ ghi lớn nhất | **8,45 s** (p50 cả lần chạy: vài ms) |
| Record lỗi | 0 / 3.000 (`delivery.timeout.ms` 120 s) |
| ISR nhận lại b3 sau khi hết đóng băng | 1,4 s |

Mọi lệnh ghi `acks=all` trong 8 giây đó **chờ**, không lỗi, rồi được trả lời gần như cùng lúc khi ISR co lại. Bị đóng băng thì b3 cũng ngừng gửi heartbeat, nên controller fence nó theo `broker.session.timeout.ms` (9 giây, trừ đi phần của nhịp heartbeat đã trôi qua) trước khi `replica.lag.time.max.ms` (30 giây) kịp tới. Một follower **còn heartbeat nhưng không theo kịp** (đĩa chậm, mạng giữa hai broker nghẽn) thì không bị fence và ghi `acks=all` có thể chờ tới gần 30 giây. Đây là cái giá của `acks=all`: độ bền đổi bằng việc độ trễ ghi phụ thuộc vào replica chậm nhất trong ISR.

<span id="how-leader-election"></span>

## 6. Bầu leader khi leader chết

Controller chọn leader mới cho partition theo thứ tự (khi ELR bật):

1. Một replica trong **ISR** còn sống.
2. Nếu ISR rỗng: một replica trong **ELR** chưa bị fence.
3. Nếu không: **last known leader** nếu nó chưa bị fence.
4. Nếu không có ai: partition **offline** (`Leader: none`), trừ khi bật unclean election.

Lab K18 đo phía client khi leader b1 chết trong lúc producer gửi đều (chi tiết và so sánh với dừng sạch ở [Cluster operations mục 10.1](../operations/cluster_operations.md)). Không record nào mất trong cả hai trường hợp vì leader mới nằm trong ISR và producer tự retry; nhưng thời gian **client** bị gián đoạn dài hơn nhiều so với thời gian **controller** bầu xong leader: khi kill, leader mới có sau 9,7 s mà producer đứng tới 30,3 s; khi dừng sạch, leader chuyển trong 0,07 s và không lệnh ghi nào quá 0,2 s.

<span id="eligible-leader-replicas-elr"></span>

### 6.1 Eligible Leader Replicas (ELR)

Quy tắc strict min ISR (mục 5) có một hệ quả hay: khi ISR đã nhỏ hơn `min.insync.replicas`, HW đứng yên, nên một replica **vừa bị loại khỏi ISR vào lúc đó** chắc chắn có mọi record dưới HW. Nó an toàn để làm leader dù không còn trong ISR. Controller lưu những replica như vậy vào **ELR** (KIP-966).

Lab K16: khi b2 dừng làm ISR co từ {1,2} xuống {1} (dưới ngưỡng 2), `kafka-topics --describe` cho thấy `Isr: 1  Elr: 2`. b3, dừng trước đó khi ISR vẫn còn {1,2} ≥ 2, **không** vào ELR: lúc đó HW còn tiến, b3 có thể thiếu record ghi sau khi nó đi.

ELR có từ 4.0 và **bật mặc định cho cụm mới từ 4.1** (feature `eligible.leader.replicas.version` = 1; lab đọc được bằng `kafka-features.sh describe`). Cụm nâng cấp từ bản cũ phải tự bật. Khi bật, `min.insync.replicas` ở cấp broker bị gỡ, phải đặt ở cấp cluster hoặc topic; đổi `min.insync.replicas` của topic xóa ELR của topic đó.

| Loại bầu | Ứng viên | Mất dữ liệu đã commit? |
|---|---|---|
| Từ ISR | Replica trong ISR | Không |
| Từ ELR | Replica ngoài ISR nhưng có mọi record dưới HW | Không |
| Last known leader | Leader cuối cùng, nếu chưa bị fence | Không (nó có mọi thứ nó đã commit) |
| Unclean | Bất kỳ replica nào còn sống | **Có thể** |

<span id="how-unclean-leader-election"></span>

## 7. Unclean leader election: đổi dữ liệu lấy khả năng phục vụ

`unclean.leader.election.enable` (mặc định `false`) cho phép bầu một replica **không** có trong ISR/ELR khi không còn ứng viên an toàn. Partition sống lại, nhưng mọi record replica đó thiếu thì mất.

Lab K19 dựng đúng kịch bản (RF 2, replica b1 và b2, `min.insync.replicas` = 1):

1. Cả hai sống, ghi 100 record `a-*` → có trên cả hai.
2. Dừng b2; ghi 50 record `b-*` `acks=all` → thành công (ISR {1} ≥ 1), chỉ có trên b1.
3. Dừng b1 → `Leader: none  Isr: (rỗng)  Elr: 1  LastKnownElr: 1`. Với ELR, replica cuối cùng không còn "kẹt" trong ISR như trước 4.0 mà chuyển sang ELR.
4. Khởi động b2 một mình, chờ 15 giây → vẫn `Leader: none`. b2 không trong ISR, không trong ELR: không ai đủ an toàn.
5. Bật `unclean.leader.election.enable=true` cho topic, chờ 20 giây → vẫn `Leader: none`.
6. Chạy `kafka-leader-election --election-type unclean` → `Leader: 2  Isr: 2`.
7. Ghi 10 record `c-*` → chúng nhận offset **100–109**. Khởi động b1: nó quay lại ISR sau khoảng 2 giây, cắt bỏ đuôi log của mình cho khớp b2.
8. Đọc toàn bộ: `a-*` 100, `b-*` **0**, `c-*` 10; tổng 110 record, offset 0–109.

Bước 5 là điều tài liệu cấu hình 4.4 có nói nhưng dễ bỏ qua: trong KRaft, bật cấu hình **không** bầu ngay; controller chỉ quét partition không có leader mỗi `unclean.leader.election.interval.ms` (5 phút), hoặc khi một broker đăng ký lại. Muốn bầu ngay phải chạy `kafka-leader-election --election-type unclean`.

Bước 8 là cái giá: 50 record đã được ACK cho producer với `acks=all` biến mất, và không có lỗi nào báo ra phía consumer. Tệ hơn, offset 100–109 giờ chứa dữ liệu **khác** với những gì offset đó từng chứa trên b1. Một consumer đã đọc và commit tới offset 150 trên leader cũ thấy committed offset của mình vượt quá log end mới (110) và rơi vào `auto.offset.reset`; consumer khác có thể đã xử lý `b-0` ở offset 100 rồi giờ đọc `c-0` ở cùng offset đó. `acks=all` chỉ hứa "có trên mọi replica trong ISR **lúc đó**"; với `min.insync.replicas` = 1, ISR lúc đó chỉ có b1.

Khi nào đáng bật: topic metric/log mà mất một đoạn còn hơn ngừng ghi. Không bật cho tiền, đơn hàng, sự kiện nghiệp vụ. Nếu phải chạy lệnh unclean trong sự cố: chỉ cho partition cụ thể, có người duyệt, ghi lại offset trước/sau để đối soát.

<span id="how-preferred-replica-election"></span>

## 8. Preferred leader và cân bằng leader

Replica đầu tiên trong danh sách assignment là **preferred leader**. Sau khi một broker restart, nó không lấy lại leader ngay; controller trả leader về preferred replica khi tỷ lệ lệch của một broker vượt `leader.imbalance.per.broker.percentage` (10%), kiểm tra mỗi `leader.imbalance.check.interval.seconds` (300 giây), nếu `auto.leader.rebalance.enable` = true (mặc định). Lab K20 và cách xử lý trong rolling restart: [Cluster operations mục 5](../operations/cluster_operations.md).

<span id="how-follower-fetching-kip-392-kafka-24"></span>

## 9. Consumer đọc từ follower (KIP-392)

Từ 2.4, consumer có thể đọc từ replica cùng rack thay vì leader: broker đặt `replica.selector.class=org.apache.kafka.common.replica.RackAwareReplicaSelector`, consumer đặt `client.rack`. Follower chỉ trả tới HW mà nó biết (nhận từ leader qua fetch response), nên dữ liệu mới tới consumer chậm hơn đọc từ leader một nhịp fetch. Lab K23 đo số byte theo từng broker: [Cluster operations mục 9.1](../operations/cluster_operations.md).

<span id="how-monitoring-replication"></span>

## 10. Theo dõi replication

```bash
kafka-topics.sh --bootstrap-server b1:9092 --describe --under-replicated-partitions
kafka-topics.sh --bootstrap-server b1:9092 --describe --under-min-isr-partitions
kafka-topics.sh --bootstrap-server b1:9092 --describe --unavailable-partitions
kafka-topics.sh --bootstrap-server b1:9092 --describe --topic orders
# Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1  Elr: 2  LastKnownElr:
kafka-features.sh --bootstrap-server b1:9092 describe      # eligible.leader.replicas.version
```

| Metric | Ý nghĩa | Gợi ý cảnh báo |
|---|---|---|
| `UnderReplicatedPartitions` | Partition có ISR < RF | > 0 kéo dài vài phút ngoài bảo trì |
| `UnderMinIsrPartitionCount` | ISR < min ISR: ghi `acks=all` đang bị từ chối, HW đứng yên | > 0 là sự cố |
| `OfflinePartitionsCount` (controller) | Không có leader | > 0 là sự cố |
| `IsrShrinksPerSec` / `IsrExpandsPerSec` | ISR co giãn | Dao động liên tục = broker hoặc mạng chập chờn |
| `ReplicaFetcherManager MaxLag` | Follower tụt bao nhiêu message | So với tốc độ ghi |
| `LeaderElectionRateAndTimeMs` | Tần suất và thời gian bầu leader | Tăng đột biến = broker restart hoặc fence |

Metric High Watermark / Log End Offset trong `kafka.server:type=raft-metrics` thuộc **metadata log** của controller, không phải của topic dữ liệu.

<span id="how-partition-reassignment-va-replication-throttle"></span>

## 11. Chuyển replica và throttle

Reassignment thêm replica mới, để nó bắt kịp như một follower bình thường, rồi bỏ replica cũ. Throttle giới hạn tốc độ chép và **ở lại tới khi chạy `--verify`**. Quy trình và số đo (lab K21): [Cluster operations mục 4](../operations/cluster_operations.md).

<span id="how-failure-scenarios-va-capacity-planning"></span>

## 12. Các kịch bản hỏng

Với RF 3, `min.insync.replicas` = 2, `acks=all`, unclean tắt:

| Sự cố | Ghi | Đọc | Mất dữ liệu đã ACK? |
|---|---|---|---|
| 1 follower chết hoặc đứng hình | Ghi `acks=all` chờ tới khi fence (lab K17: 8,5 s) rồi bình thường | Bình thường | Không |
| 1 follower chậm nhưng còn heartbeat | Chậm tới `replica.lag.time.max.ms` (30 s) rồi bình thường | Bình thường | Không |
| Leader chết (kill) | Bầu leader mới ≈ 9–10 s; producer có thể đứng tới `request.timeout.ms` (30 s) (lab K18) | Gián đoạn tương tự | Không |
| 2 broker chết | `acks=all` bị từ chối; `acks=1` được ACK nhưng ẩn | Đọc tới HW cũ | Không với `acks=all`; dữ liệu `acks=1` mất nếu broker còn lại cũng chết |
| Cả 3 chết, quay lại từng cái | Partition offline tới khi replica trong ISR/ELR hoặc last known leader quay lại | Như ghi | Không, trừ khi chạy unclean |
| Mất một AZ (replica rải 3 AZ) | Như "1 broker chết" cho mọi partition cùng lúc | Như trên | Không, nếu 2 AZ còn lại đủ sức |
| Mất đa số controller | Partition có leader vẫn chạy; không đổi được leader/ISR | Như trên | Không trực tiếp, nhưng mọi sự cố tiếp theo thành offline |

Dung lượng: ngoài `dữ liệu × RF`, mỗi leader gửi `(RF − 1)` bản dữ liệu ra mạng cho follower, cộng traffic consumer; mất một broker thì leader và replica của nó dồn sang phần còn lại, và việc dựng lại replica (khi broker mới thay vào) tốn thêm băng thông trong nhiều giờ.

<span id="why-kafka-replication-vs-database-replication"></span>

## 13. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| ISR động thay vì quorum đa số cố định | RF 3 chịu được 2 replica vắng mà vẫn có leader (nếu `min.insync.replicas` = 1); với quorum đa số cần 5 bản cho cùng mức | Phải có min ISR để không lặng lẽ chạy với một bản |
| Follower kéo (pull) | Follower tự điều tốc; fetch kiêm luôn báo tiến độ | Leader phải theo dõi tiến độ từng follower |
| `acks=all` chờ toàn bộ ISR | Mọi replica trong ISR đều thay được leader | Độ trễ ghi = replica chậm nhất trong ISR (lab K17) |
| Strict min ISR + ELR | Có thêm ứng viên leader an toàn khi ISR đã co | `acks=1` dưới min ISR được ACK nhưng ẩn (lab K16) |
| Unclean tắt mặc định | Không mất dữ liệu đã commit | Partition offline cho tới khi replica an toàn quay lại (lab K19) |
| Metadata trong KRaft, dữ liệu trong ISR | Metadata cần đồng thuận mạnh, dữ liệu cần thông lượng | Hai miền lỗi phải theo dõi riêng |

So với replication của database quan hệ (một primary, replica đồng bộ hoặc bất đồng bộ theo WAL): Kafka sao chép theo partition nên mỗi broker vừa là leader của vài partition vừa là follower của partition khác; không có "failover cả máy chủ", chỉ có hàng nghìn lần bầu leader nhỏ.

<span id="trade-offs"></span>

## 14. Chọn cấu hình

| Mục tiêu | Cấu hình | Cái giá |
|---|---|---|
| Không mất dữ liệu đã ACK khi mất 1 broker, vẫn ghi được | RF 3, `min.insync.replicas` 2, `acks=all`, unclean tắt | 3× dung lượng; độ trễ theo replica chậm nhất |
| Chịu mất 2 broker mà không mất dữ liệu | RF 5, min ISR 3 | 5× dung lượng, nhiều traffic replication |
| Độ trễ thấp nhất, chấp nhận mất | `acks=1`, RF 3 | Mất dữ liệu khi leader chết trước khi follower có; dưới min ISR dữ liệu ẩn |
| Luôn ghi được kể cả khi chỉ còn 1 broker | RF 3, min ISR 1 | Có lúc chỉ còn một bản; nếu nó chết thì mất (lab K19 bước 2) |
| Partition sống lại nhanh nhất bằng mọi giá | Bật unclean | Mất dữ liệu đã ACK, không báo lỗi (lab K19) |

<span id="real-world"></span>

## 15. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Producer `acks=all` báo `NotEnoughReplicas` | ISR < min ISR | `--under-min-isr-partitions`, broker nào vắng |
| Producer `acks=1` thành công nhưng consumer không thấy record mới | Strict min ISR: HW đứng yên | ISR so với `min.insync.replicas` |
| Độ trễ ghi nhảy lên vài giây rồi về bình thường | Một follower chết/đứng hình, chờ fence hoặc lag timeout | `IsrShrinksPerSec`, log controller "fenced" |
| `Leader: none` sau khi nhiều broker chết | Không còn replica trong ISR/ELR/last known leader | `--unavailable-partitions`, đưa broker cũ lên lại |
| Bật unclean rồi mà partition vẫn offline | KRaft quét mỗi 5 phút | `kafka-leader-election --election-type unclean` |
| ISR co giãn liên tục | Mạng/đĩa chập chờn, GC dài | GC log, độ trễ đĩa, `replica.lag.time.max.ms` |
| URP kéo dài sau sự cố | Follower bắt kịp chậm; throttle cũ còn sót | Throttle ở broker config, băng thông |

## 16. Kiểm tra hiểu bài (Feynman)

1. Giải thích HW cho người mới bằng ví dụ ba người chép cùng một quyển sổ.
2. RF 3, min ISR 2, ISR = {1,2,3}. Producer `acks=all` chờ bao nhiêu replica? Nếu ISR = {1,2} thì sao?
3. Vì sao lab K16 ghi `acks=1` thành công mà consumer không thấy?
4. Vì sao b2 vào ELR mà b3 thì không, trong lab K16?
5. Topic RF 2, min ISR 1, `acks=all`. Kể một chuỗi sự kiện làm mất record đã được ACK mà không cần bật unclean election.
6. **Dự đoán (chưa chạy trong lab):** lab K16, sau khi b2 và b3 đều dừng, b1 cũng bị kill. Khởi động lại chỉ b2. Partition có leader không?
7. **Phát biểu sai:** "Bật `unclean.leader.election.enable` thì partition offline có leader lại ngay." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K17, nếu b3 không bị đóng băng mà chỉ có đĩa rất chậm (vẫn gửi heartbeat) thì độ trễ ghi lớn nhất khoảng bao nhiêu?

**Sai câu nào thì đọc lại:** câu 1 → mục 3; câu 2, 3 → mục 5; câu 4, 6 → mục 6; câu 5, 7 → mục 7; câu 8 → mục 5.1.

??? note "Đáp án"
    1. Ba người chép cùng một sổ; vạch HW là dòng cuối mà **cả ba** đã chép. Người đọc chỉ được đọc tới vạch đó, vì nếu người đang cầm bút chính bỏ đi, ai lên thay cũng có đủ tới vạch. *(Cơ chế.)*
    2. Chờ cả ba (mọi ISR). ISR = {1,2}: chờ hai, vẫn ≥ min ISR nên nhận ghi. *(Cơ chế; lab K16: 100/100 ở cả hai bước.)*
    3. ISR = {1} nhỏ hơn min ISR 2: leader nhận và ACK `acks=1`, nhưng không tăng HW (strict min ISR), consumer chỉ đọc tới HW. *(Đo được: lab K16, consumer thấy 200 trong khi đĩa leader có thêm 20.)*
    4. b2 rời ISR đúng lúc ISR tụt dưới min ISR, từ đó HW đứng yên nên b2 có đủ mọi record dưới HW. b3 rời khi ISR còn {1,2} ≥ 2, HW tiếp tục tiến sau đó, b3 có thể thiếu. *(Đo được cột Elr ở lab K16; lý giải theo KIP-966.)*
    5. Follower b2 chậm, bị loại khỏi ISR; ISR = {1} ≥ min ISR 1 nên `acks=all` vẫn được ACK chỉ với một bản; đĩa b1 hỏng vĩnh viễn. Record ghi trong khoảng đó mất. *(Cơ chế; lab K19 bước 2 cho thấy ghi thành công khi chỉ còn b1.)*
    6. Có thể có: b2 nằm trong ELR (vào lúc ISR tụt dưới 2), chưa bị fence sau khi đăng ký lại, nên controller bầu nó mà không cần unclean. Điều kiện: b2 đã dừng sạch như trong K16. Nếu b2 bị kill (tắt không sạch), theo KIP-966 nó bị loại khỏi ELR khi đăng ký lại, và partition chỉ có leader qua unclean election. *(Suy luận từ thứ tự bầu ELR và KIP-966; chưa đo.)*
    7. Trong KRaft, controller chỉ quét partition không leader mỗi `unclean.leader.election.interval.ms` (5 phút) hoặc khi một broker đăng ký lại; muốn ngay phải chạy `kafka-leader-election --election-type unclean`. *(Đo được: lab K19, vẫn `Leader: none` 20 giây sau khi bật.)*
    8. Tới gần `replica.lag.time.max.ms` (30 giây): b3 không bị fence vì còn heartbeat, chỉ bị loại khi không bắt kịp trong 30 giây. *(Suy luận từ cơ chế; lab K17 đo trường hợp đóng băng hẳn.)*

**Sau khi đối chiếu:** nếu sai câu 3 hoặc 4, chạy lại K16 và tự đọc cột `Isr`/`Elr` của từng lần `describe` trong `result.json`.

## 17. Thử trên máy

```bash
python docs/kafka/labs/run_cluster_lab.py --run --only K16,K17,K19 --output artifacts/runs/<run-id>
```

Thử đổi `min.insync.replicas` của K16 thành 3 để xem bước nào bắt đầu từ chối ghi, hoặc đổi K17 từ `pause` sang `stop` để so thời gian ISR co lại.

!!! note "Kafka 3.x khác gì"
    - Cụm ZooKeeper (tới 3.9): controller là một broker được bầu qua ZooKeeper; phát hiện broker chết theo ZooKeeper session thay vì `broker.session.timeout.ms`.
    - ELR không có trước 4.0; bầu leader khi ISR rỗng chỉ có "chờ replica trong ISR quay lại" hoặc unclean.
    - Strict min ISR (HW không tiến khi ISR < min ISR) có từ 3.7, như bước chuẩn bị cho KIP-966 (`Partition.scala` @3.7.0). Ở 3.6 trở về trước HW vẫn tiến theo ISR dù ISR nhỏ hơn min ISR, nên dữ liệu `acks=1` hiển thị ngay.
    - `acks` mặc định đổi từ `1` sang `all` ở 3.0 (cùng lúc idempotence bật mặc định).

<span id="ghi-chu-chu-e-tiep-theo"></span>

<span id="tai-lieu-apache-kafka-chinh-thuc"></span>

## Học tiếp

- [Cluster operations](../operations/cluster_operations.md): restart, reassignment, quota, rack.
- [Production](../operations/production.md): cấu hình broker và giám sát ở production.
- [Storage](storage.md): HW và log start offset nhìn từ phía đĩa.
