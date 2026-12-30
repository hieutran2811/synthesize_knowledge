---
title: "Vận hành Kafka Cluster nâng cao (Day-2 Operations) – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0 (KRaft, dedicated controllers); Apache Kafka tools only, managed services and Confluent features named but not covered; Kafka 3.x differences are marked"
source_count: 9
---
# Vận hành Kafka Cluster nâng cao (Day-2 Operations) – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Storage](../internals/storage.md), [Replication](../internals/replication.md) · **Học tiếp:** [Production](production.md)

**Bài này dành cho ai:** người vận hành một cụm Kafka đang chạy: thêm bớt broker, chuyển dữ liệu, nâng cấp, chia tài nguyên giữa nhiều ứng dụng, chuẩn bị cho mất một AZ hoặc cả cụm.

**Học xong bạn làm được:**

1. Chuyển replica giữa các broker có giới hạn tốc độ, biết khi nào xong và dọn đúng thứ tool để lại.
2. Nâng cấp và khởi động lại broker theo vòng mà client không mất ghi, giải thích được vì sao "tắt sạch" khác "kill".
3. Đặt quota, rack và follower fetching, và tính được cái giá thật của từng lựa chọn.

**Nguồn:** [basic operations 4.4](https://kafka.apache.org/44/operations/basic-kafka-operations/), [datacenters 4.4](https://kafka.apache.org/44/operations/datacenters/), [geo-replication 4.4](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [multi-tenancy 4.4](https://kafka.apache.org/44/operations/multi-tenancy/), [KRaft operations 4.4](https://kafka.apache.org/44/operations/kraft/), [upgrade notes 4.4](https://kafka.apache.org/44/getting-started/upgrade/), [`ReplicationConfigs.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/server/src/main/java/org/apache/kafka/server/config/ReplicationConfigs.java), [`MirrorCheckpointConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/connect/mirror/src/main/java/org/apache/kafka/connect/mirror/MirrorCheckpointConfig.java), [`QuotaConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/server-common/src/main/java/org/apache/kafka/server/config/QuotaConfig.java), lab K20, K21, K23 (`artifacts/runs/t03-cluster-2026-12-30-r1`), K18 (`-r2`), K22 (`-r3`).

<span id="what-day-2-operations-la-gi"></span>

## 1. Day-2 operations là gì

Dựng cụm là ngày 1. Mọi thứ sau đó là ngày 2: thêm broker khi tải tăng, gỡ broker hỏng, chuyển dữ liệu cho đều, nâng cấp phiên bản, giới hạn ứng dụng tham lam, chuẩn bị cho mất một AZ.

Điểm chung của các việc này: **chúng chạy trên một cụm đang phục vụ**. Chuyển một replica 500 GB nghĩa là 500 GB đi qua cùng đĩa và cùng card mạng đang phục vụ producer và consumer. Thao tác đúng về chức năng vẫn có thể làm hỏng dịch vụ vì nó ăn mất tài nguyên.

<span id="why-vi-sao-cac-thao-tac-van-hanh-de-gay-su-co"></span>

## 2. Vì sao thao tác vận hành dễ gây sự cố

Một thay đổi đúng có thể vẫn gây:

- đĩa hoặc mạng bão hòa, độ trễ produce tăng, client timeout dây chuyền;
- partition under-replicated kéo dài, hoặc dưới `min.insync.replicas` làm producer `acks=all` bị từ chối;
- broker đích đầy đĩa giữa chừng;
- leader dồn về vài broker sau một vòng restart (lab K20).

Nguyên tắc chung: **đo trước → xem trước (dry run) → giới hạn tốc độ → làm theo đợt nhỏ → xác nhận rồi mới làm tiếp**. Mỗi bước có tiêu chí dừng viết sẵn.

<span id="components-nhung-tin-hieu-phai-theo-doi"></span>

## 3. Những tín hiệu phải theo dõi

| Nhóm | Tín hiệu | Nói gì |
|---|---|---|
| Replication | `UnderReplicatedPartitions`, `UnderMinIsrPartitionCount`, `OfflinePartitionsCount`, `IsrShrinksPerSec` / `IsrExpandsPerSec` | Replica có theo kịp không, partition còn ghi được không |
| Leader | số leader mỗi broker, `LeaderElectionRateAndTimeMs` | Leader có lệch sau restart không |
| Reassignment | `kafka-reassign-partitions --list`, `ReassigningPartitions`, `ReplicationBytesInPerSec` | Tiến độ chuyển dữ liệu |
| Đĩa | dung lượng trống, độ trễ I/O, thư mục log offline | Broker đích còn chỗ không |
| Mạng | bytes in/out theo broker, request queue | Chuyển dữ liệu có lấn traffic ứng dụng không |
| Client | độ trễ và lỗi produce/fetch, `produce-throttle-time-avg` | Người dùng có thấy không |
| Controller | active controller, độ trễ của metadata log (`kafka-metadata-quorum describe --replication`) | Control plane có ổn không |

Không kết luận từ một metric: `UnderReplicatedPartitions` = 0 không chứng minh đĩa còn chỗ, đĩa còn chỗ không chứng minh mạng đủ để phục hồi kịp.

<span id="how-partition-reassignment-va-throttle"></span>

## 4. Chuyển replica giữa broker (reassignment) và throttle

Kafka **không tự chuyển** partition đã có sang broker mới thêm vào. Broker mới chỉ nhận partition của topic tạo sau đó. Muốn cân lại, người vận hành chạy reassignment: thêm replica mới vào danh sách, chờ nó bắt kịp, rồi bỏ replica cũ. Dữ liệu được chép bằng chính cơ chế follower fetch.

Lab K21: partition `k21` (1 replica trên b1, 60,6 MB) được chuyển sang b2 với `--throttle 5000000` (5 MB/s), rồi chuyển về b1 không throttle:

| | Thời gian tới khi `--list` báo xong | Throttle còn sau khi xong | Throttle sau `--verify` |
|---|---|---|---|
| Có `--throttle 5 MB/s` | 13,7 s (60,6 MB / 5 MB/s ≈ 12,1 s cộng thời gian khởi động) | **Còn**: `leader.` và `follower.replication.throttled.rate=5000000` trên broker | Hết (`Clearing broker-level throttles on brokers 1,2,3`) |
| Không throttle | 4,8 s | — | — |

Điều quan trọng nhất trong bảng: **throttle không tự gỡ khi dữ liệu chuyển xong**. Tool đặt `leader.replication.throttled.rate` và `follower.replication.throttled.rate` ở broker (cùng danh sách replica bị throttle ở topic); chúng chỉ bị xóa khi ai đó chạy `--verify` sau khi reassignment hoàn tất. Quên bước đó, lần follower phải bắt kịp sau một sự cố sau này sẽ bị bóp ở 5 MB/s mà không ai hiểu vì sao.

<span id="quy-trinh-an-toan"></span>

### 4.1 Quy trình an toàn

```bash
# 1. Đề xuất kế hoạch (chỉ đọc). Lưu assignment hiện tại tool in ra: đó là kế hoạch rollback.
kafka-reassign-partitions.sh --bootstrap-server b1:9092 \
  --topics-to-move-json-file topics.json --broker-list "1,2,3,4" --generate

# 2. Thực thi có throttle (byte/giây, áp cho cả leader gửi và follower nhận)
kafka-reassign-partitions.sh --bootstrap-server b1:9092 \
  --reassignment-json-file plan.json --execute --throttle 50000000

# 3. Theo dõi mà không đụng gì
kafka-reassign-partitions.sh --bootstrap-server b1:9092 --list

# 4. Khi xong: --verify để xác nhận VÀ gỡ throttle
kafka-reassign-partitions.sh --bootstrap-server b1:9092 \
  --reassignment-json-file plan.json --verify
```

Muốn đổi tốc độ giữa chừng, chạy lại `--execute` với `--throttle` mới và `--additional`. Muốn hủy, `--cancel` đưa partition về assignment ban đầu (dữ liệu đã chép bị bỏ).

Chọn throttle bằng phép tính: throttle phải **lớn hơn tốc độ ghi mới** vào partition đang chuyển, nếu không replica mới không bao giờ bắt kịp. Ví dụ partition nhận 8 MB/s thì throttle 5 MB/s nghĩa là không bao giờ xong. Thời gian chuyển ≈ dữ liệu / (throttle − tốc độ ghi).

<span id="checklist-truoc-va-sau-reassignment"></span>

### 4.2 Trước và sau

Trước: lưu assignment cũ; kiểm tra đĩa đích còn chỗ cho dữ liệu + headroom; chia kế hoạch lớn thành đợt; không chạy đồng thời với việc bảo trì khác; viết ngưỡng dừng (độ trễ produce, URP, % đĩa).

Sau: `--verify` tới khi mọi partition hoàn tất và throttle đã gỡ; URP = 0; so phân bố đĩa, leader và traffic trước/sau; chạy preferred leader election nếu leader lệch (mục 5).

## 5. Leader sau khi restart và preferred leader election

Mỗi partition có một **preferred leader**: replica đầu tiên trong danh sách assignment. Khi một broker dừng, leader của nó chuyển sang replica khác. Khi broker quay lại, nó trở thành follower, **không lấy lại leader ngay**.

Lab K20: topic 6 partition, RF 3. Leader ban đầu: b1 có 2, b2 có 1, b3 có 3 (lệch sẵn vì rack lệch, xem mục 9). Dừng sạch b1: b2 có 1, b3 có 5. Khởi động lại b1, đợi ISR đủ cả 3 rồi thêm 5 giây: **b1 vẫn 0 leader**, b3 vẫn gánh 5. Chạy `kafka-leader-election --election-type preferred --all-topic-partitions`: trở về 2 / 1 / 3. Lệnh này chạy cho **mọi** partition của cụm: output liệt kê cả partition của các topic khác chưa ở preferred leader.

Controller tự làm việc này nếu `auto.leader.rebalance.enable` = true (mặc định), kiểm tra mỗi `leader.imbalance.check.interval.seconds` = 300 giây và chỉ hành động khi một broker có hơn `leader.imbalance.per.broker.percentage` = 10% partition không ở preferred leader. Sau một vòng restart, có thể có tới 5 phút một broker gánh gấp đôi leader. Trong rolling restart, chạy preferred election sau mỗi broker (khi ISR đã đủ) thay vì đợi.

Preferred election chỉ đổi **ai làm leader** trong các replica đã có, không chuyển dữ liệu. Nếu assignment lệch (một broker giữ quá nhiều replica), cần reassignment.

<span id="how-scaling-broker"></span>

## 6. Thêm và gỡ broker

<span id="them-broker"></span>

### 6.1 Thêm broker

1. Cấp `node.id` mới (từ 4.4, `broker.id` bị deprecated), đúng `cluster.id`, listener, bảo mật và `broker.rack`.
2. Format thư mục bằng `kafka-storage format` **cùng phiên bản** với broker (từ 4.4 thư mục do tool mới format không mở được bằng broker cũ hơn, KIP-1170), khởi động, kiểm tra broker đã đăng ký (`kafka-cluster.sh api-versions` hoặc `kafka-topics --describe`).
3. Tính assignment đích theo dung lượng thật, không chia đều số partition một cách mù quáng.
4. Reassign theo đợt có throttle (mục 4), rồi preferred leader election.

<span id="go-broker"></span>

### 6.2 Gỡ broker

1. Cordon các thư mục log của broker (`cordoned.log.dirs=*`, từ 4.3, KIP-1066) để nó không nhận replica mới.
2. Tạo kế hoạch chuyển **mọi** replica khỏi broker, kể cả `__consumer_offsets` và `__transaction_state`; `--generate` không tự loại một broker khỏi đích, phải tự sửa JSON.
3. Chờ reassignment xong, ISR ổn định, `--verify`.
4. Kiểm tra broker không còn replica hay leader nào, tắt sạch.
5. `kafka-cluster.sh unregister --id <id>` để xóa đăng ký.

```bash
kafka-configs.sh --bootstrap-server b1:9092 --alter --entity-type brokers --entity-name 4 \
  --add-config 'cordoned.log.dirs=*'
kafka-cluster.sh unregister --bootstrap-server b1:9092 --id 4
```

<span id="scale-controller-kraft-la-bai-toan-khac"></span>

### 6.3 Controller KRaft là bài toán khác

Broker giữ dữ liệu; **controller quorum** giữ metadata (broker nào sống, ai là leader, ISR, cấu hình). Thêm broker không cần thêm controller. Quorum thường có 3 hoặc 5 voter để chịu mất 1 hoặc 2 node; giữ số lẻ và đặt mỗi voter ở một miền lỗi riêng.

Có hai kiểu quorum, xem bằng `kafka-features.sh describe` (feature `kraft.version`):

- **Tĩnh** (`kraft.version` = 0): thành viên nằm trong `controller.quorum.voters` của mọi node. Không thêm/bớt trực tiếp được. Cụm của lab là kiểu này.
- **Động** (`kraft.version` = 1): dùng `controller.quorum.bootstrap.servers`; thành viên nằm trong metadata log và đổi bằng `kafka-metadata-quorum add-controller` / `remove-controller`. Từ 4.1 có thể nâng cụm tĩnh lên động.

Thêm controller vào quorum động: format node mới với `--no-initial-controllers`, khởi động để nó theo như **observer**, chờ `describe --replication` cho thấy nó bắt kịp, rồi `add-controller`. Gỡ: `remove-controller` trước (từ 4.4 thêm `--unregister`, hoặc `kafka-cluster.sh unregister-controller`), xác nhận quorum vẫn commit, rồi mới tắt máy. Không đổi thành viên khi quorum đang mất đa số hoặc có voter tụt hậu.

```bash
kafka-metadata-quorum.sh --bootstrap-controller c1:9093 describe --status
kafka-metadata-quorum.sh --bootstrap-controller c1:9093 describe --replication
```

<span id="how-cruise-control-va-balancer-tu-ong"></span>

## 7. Cruise Control và balancer tự động

Apache Kafka không có balancer tự động. **Cruise Control** (mã nguồn mở, do LinkedIn khởi xướng, dự án riêng) thu metric từ broker, dựng mô hình tải (đĩa, mạng, CPU, số replica, số leader), tìm kế hoạch thỏa một danh sách mục tiêu có thứ tự ưu tiên (rack trước, rồi capacity, rồi phân bố), và có thể tự thực thi reassignment có throttle.

Bắt đầu ở chế độ chỉ đề xuất: kiểm tra mô hình capacity, thứ tự mục tiêu, danh sách broker/topic loại trừ, giới hạn số partition chuyển đồng thời, rồi mới cho thực thi. Bật tự chữa (auto-healing) ngay ngày đầu trên một mô hình capacity sai là cách nhanh nhất để nó tự chuyển hàng TB dữ liệu theo hướng sai.

<span id="phan-biet-voi-confluent-self-balancing"></span>

### 7.1 Không nhầm với Confluent Self-Balancing

Self-Balancing Clusters là tính năng thương mại của Confluent Platform, tích hợp vào broker. Nó không có trong Apache Kafka; cụm Apache Kafka thuần dùng reassignment thủ công hoặc Cruise Control.

<span id="when-chon-reassignment-thu-cong-hay-balancer"></span>

### 7.2 Chọn thủ công hay balancer

| Bối cảnh | Hợp lý |
|---|---|
| Cụm nhỏ, ít thay đổi, tải dễ đoán | Kế hoạch thủ công, review JSON, chạy theo đợt có throttle |
| Cụm lớn, nhiều partition, tải đổi thường xuyên | Cruise Control, ban đầu chỉ đề xuất |
| Dịch vụ managed | Cơ chế rebalance của nhà cung cấp |
| Đang có sự cố, metric chưa tin được | Kế hoạch nhỏ có người review; không bật automation mới giữa sự cố |

<span id="how-client-quotas"></span>

## 8. Quota: giới hạn ứng dụng tham lam

| Quota | Đơn vị | Chống |
|---|---|---|
| `producer_byte_rate` | byte/giây, **mỗi broker** | Producer bơm quá nhiều |
| `consumer_byte_rate` | byte/giây, mỗi broker | Consumer (thường là backfill) chiếm băng thông |
| `request_percentage` | % thời gian thread network + I/O, mỗi broker | Bão request nhỏ |
| `controller_mutation_rate` | số partition tạo/xóa mỗi giây | Tạo topic hàng loạt |

Quota gán cho user, client-id, cặp user + client-id, hoặc mặc định; quy tắc cụ thể hơn thắng. Vượt quota, broker **không trả lỗi** mà trì hoãn phản hồi (và tạm ngừng đọc từ kết nối đó) đúng khoảng cần để kéo tốc độ về hạn mức; client thấy độ trễ tăng và metric `produce-throttle-time-avg` > 0.

Lab K22: quota `producer_byte_rate` = 1 MB/s cho client-id `slow`, gửi 12.000 record × 1.000 byte:

| Topic | client-id `slow` | client-id `fast` (không quota) |
|---|---|---|
| 1 partition (leader b1) | **1,23 MB/s** (5 giây đầu: 2,34 MB/s) | 20 MB/s (giới hạn do lab đặt), không bị throttle |
| 3 partition (leader b1, b2, b3) | **3,51 MB/s** (5 giây đầu: 7,03 MB/s) | 20 MB/s, không bị throttle |

Client `slow` không nhận lỗi nào; metric `produce-throttle-time-max` của nó là khoảng 1.060 ms. Số byte được xác nhận mỗi giây có dạng răng cưa: một đợt khoảng 10 MB rồi gần như im lặng khoảng 11 giây, lặp lại. Broker tính tốc độ trên một cửa sổ khoảng 11 giây (`quota.window.num` = 11 mẫu × `quota.window.size.seconds` = 1), nên client mới được ghi "trước" khoảng một cửa sổ dữ liệu rồi mới bị giữ lại; tốc độ trên là trung bình từ đợt này tới đợt kia, bỏ đợt đầu. Hệ quả: một bài test quota chỉ chạy vài giây sẽ thấy quota "không có tác dụng" (lần chạy r1 của lab gặp đúng điều này).

Quota tính **theo từng broker**: client ghi vào 3 leader trên 3 broker được khoảng 3 lần hạn mức. Một ứng dụng đặt quota "10 MB/s" trên cụm 12 broker có thể thực tế ghi 120 MB/s nếu partition của nó trải đều. Muốn giới hạn tổng, chia hạn mức cho số broker mà client chạm tới, hoặc dùng `ClientQuotaCallback` tùy biến.

```bash
kafka-configs.sh --bootstrap-server b1:9092 --alter --entity-type users --entity-name analytics \
  --add-config 'producer_byte_rate=10485760,consumer_byte_rate=10485760'
kafka-configs.sh --bootstrap-server b1:9092 --describe --entity-type users --entity-name analytics
```

<span id="how-rackaz-awareness"></span>

## 9. Rack/AZ: đặt replica theo miền lỗi

Đặt `broker.rack` cho mỗi broker (thường là tên AZ). Khi tạo topic, Kafka xếp replica của mỗi partition sang các rack khác nhau trước khi lặp lại một rack.

Lab K23 cố tình làm rack lệch: b1 và b2 ở `az1`, chỉ b3 ở `az2`. Topic 6 partition, RF 2, không chỉ định assignment. Kafka xếp replica `3,1` / `2,3` / `3,1` / `2,3` / `3,1` / `2,3`: **b3 có mặt trong 6/6 partition**, mỗi partition trải cả hai rack. Kafka đúng là bảo vệ được mất một AZ, nhưng broker đơn độc trong `az2` giữ 6 replica trong khi b1, b2 mỗi broker giữ 3; leader cũng lệch: b3 dẫn 3 partition, b2 dẫn 3, **b1 không dẫn partition nào**. Rack lệch số broker thì tải lệch theo.

Những điều phải nhớ:

- RF 3 chịu mất một AZ chỉ khi ba replica thật sự ở ba AZ và hai AZ còn lại đủ sức gánh.
- Số broker mỗi rack nên bằng nhau.
- Đổi `broker.rack` không chuyển replica đã có; cần reassignment.
- Controller quorum cũng phải trải AZ: 3 voter ở 3 AZ.

<span id="follower-fetching-va-chi-phi-lien-az"></span>

### 9.1 Đọc từ follower cùng AZ

Mặc định consumer đọc từ leader, dù leader ở AZ khác (trên cloud, traffic liên AZ tính tiền). KIP-392 cho consumer đọc từ replica cùng rack: broker đặt `replica.selector.class=org.apache.kafka.common.replica.RackAwareReplicaSelector`, consumer đặt `client.rack`.

Lab K23 đo số byte consumer nhận từ mỗi broker khi đọc ≈ 5 MB từ partition có leader b1 (`az1`) và follower b2 (`az1`), b3 (`az2`):

| `client.rack` | Byte từ b1 (leader, `az1`) | Byte từ b2 (`az1`) | Byte từ b3 (`az2`) |
|---|---|---|---|
| không đặt | **5.116.828** | 1.045 | 0 |
| `az2` | 1.005 | 880 | **5.116.902** |
| `az1` | **5.116.828** | 880 | 1.045 |

Vài trăm byte còn lại là request metadata. Consumer `az1` vẫn đọc từ leader vì leader đã ở cùng rack: selector chỉ chuyển sang follower khi leader khác rack.

Ba điều kèm theo:

- Thiếu một trong hai cấu hình (broker hoặc client) thì vẫn đọc từ leader, không báo gì.
- Follower chỉ trả tới high watermark **nó biết**, cập nhật qua fetch response tiếp theo, nên dữ liệu mới tới consumer chậm hơn một chút so với đọc từ leader.
- Follower fetching không giảm traffic replication liên AZ (follower vẫn phải kéo từ leader), chỉ giảm traffic consumer.

<span id="how-rolling-upgrade-khong-gian-oan-co-ieu-kien"></span>

## 10. Rolling restart và rolling upgrade

**Rolling** nghĩa là lần lượt từng node: dừng, thay binary hoặc cấu hình, khởi động, chờ khỏe, rồi mới tới node tiếp. "Không gián đoạn" chỉ đúng khi mọi partition có RF ≥ 3 (hoặc ít nhất ISR còn ≥ `min.insync.replicas` khi một broker vắng) và client có retry.

### 10.1 Tắt sạch khác kill thế nào

Lab K18: producer gửi đều 50 record/giây với `acks=all` vào partition có leader b1, RF 3. Ở giây thứ 10, b1 bị **kill** (`docker kill`, như máy mất điện) trong một lần chạy và **dừng sạch** (`docker stop`, SIGTERM) trong lần chạy kia:

| | Leader mới sau | Giây có lỗi hoặc độ trễ > 1 s | Độ trễ lớn nhất | Record lỗi |
|---|---|---|---|---|
| Kill | 9,7 s | record gửi từ 0,04 s tới 29,8 s sau lúc kill đều chậm | **30,3 s** | 0 |
| Dừng sạch | 0,07 s | không có | 0,195 s | 0 |

Hai điều khác nhau ở dòng "Kill": controller bầu leader mới sau 9,7 s, nhưng producer đứng tới 30 s. Độ trễ lớn nhất đo được (30,3 s) khớp với `request.timeout.ms` (30 giây mặc định), và không record nào lỗi. Cách giải thích phù hợp nhất: request đã gửi tới b1 trước khi nó chết không được trả lời, producer chờ hết `request.timeout.ms` mới bỏ request đó, làm mới metadata và gửi lại tới leader mới. Lab **không** ghi log của client (ví dụ dòng ngắt kết nối vì request timeout của `NetworkClient`) hay gói tin mạng, nên cơ chế này chưa được xác nhận; chạy lại K18 với log DEBUG của client là phép kiểm tra cần làm. Điều dùng được ngay: kill một broker có thể làm producer đứng tới cỡ `request.timeout.ms`, dài hơn nhiều so với thời gian bầu leader. Giảm `request.timeout.ms` có thể rút ngắn khoảng đứng nhưng làm request chậm hợp lệ (broker đang bận, `acks=all` chờ follower) bị coi là lỗi và gửi lại.

Khi dừng sạch, broker gửi yêu cầu **controlled shutdown** cho controller; controller chuyển leader của mọi partition trên broker đó sang replica khác **trước khi** broker tắt. Khi bị kill, controller chỉ biết broker chết sau khi không nhận heartbeat trong `broker.session.timeout.ms` (9 giây mặc định; broker gửi heartbeat mỗi 2 giây); trong khoảng đó partition vẫn chỉ tới leader đã chết. Vì vậy công cụ triển khai phải gửi SIGTERM và chờ đủ lâu (Kubernetes: `terminationGracePeriodSeconds` lớn hơn thời gian controlled shutdown) thay vì kill.

<span id="truoc-khi-nang-cap"></span>

### 10.2 Trước khi nâng cấp

1. Đọc upgrade notes của **đúng** phiên bản đích. Tới 4.4: nâng được từ bất kỳ 3.3.x tới 4.3.0, cụm phải đang chạy KRaft (ZooKeeper bị bỏ ở 4.0; cụm ZooKeeper phải migrate sang KRaft trên 3.9 trước).
2. Kiểm tra Java: broker, Connect và tool cần Java 17 từ 4.0; client và Streams cần Java 11.
3. Cụm khỏe: không partition offline, URP = 0, đĩa còn headroom, quorum ổn.
4. Đọc các thay đổi ngầm ảnh hưởng client: ví dụ `linger.ms` mặc định 5 (4.0), `message.timestamp.after.max.ms` 1 giờ (4.0), OAUTHBEARER fail-fast khi thiếu audience/issuer (4.4).
5. Thử trên môi trường giống production, hoặc một broker ít rủi ro trước.

<span id="trong-khi-nang-cap"></span>

### 10.3 Trong khi nâng cấp

```text
Với từng controller (giữ đa số sống), rồi với từng broker:
  1. SIGTERM, chờ controlled shutdown xong
  2. thay binary/cấu hình, khởi động
  3. chờ broker đăng ký lại, ISR đủ, độ trễ về baseline
  4. preferred leader election (mục 5)
  5. đạt tiêu chí sức khỏe mới chuyển node tiếp
Sau khi mọi node chạy binary mới và đã chạy ổn đủ lâu:
  kafka-features.sh upgrade --release-version 4.4
```

Bước cuối nâng **metadata version** và feature level. Trước bước này có thể quay về binary cũ; sau bước này, việc hạ metadata version có thể không được hỗ trợ, tùy phiên bản (xem upgrade notes). Đừng gộp bước này vào cùng change window với việc thay binary.

<span id="how-capacity-planning-va-headroom"></span>

## 11. Lập kế hoạch dung lượng và headroom

<span id="uoc-luong-storage"></span>

### 11.1 Ước lượng

```text
dữ liệu gốc       ≈ tốc độ ghi sau nén × retention
dữ liệu cụm       ≈ dữ liệu gốc × RF × hệ số overhead (segment, index, compaction, lệch)
mỗi broker        ≈ dữ liệu cụm / số broker, cộng phần lệch do rack (mục 9)
thời gian dựng lại ≈ dữ liệu một broker / (tốc độ replication hiệu dụng − tốc độ ghi mới)
```

Chi tiết cho đĩa ở [Storage mục 11.1](../internals/storage.md). Tốc độ replication hiệu dụng phải đo khi cụm đang phục vụ tải đỉnh và chịu throttle, không lấy tốc độ đọc tuần tự của đĩa.

<span id="cac-chieu-capacity"></span>

### 11.2 Các chiều

| Chiều | Tính gì |
|---|---|
| Đĩa (dung lượng) | retention, RF, lệch, compaction, headroom phục hồi |
| Đĩa (tốc độ) | produce + fetch + replication + cleaner + reassignment cùng lúc |
| Mạng | client vào/ra, replication × (RF − 1), liên AZ, mirror sang cụm khác |
| CPU | nén lại (khi codec khác), TLS, số request |
| RAM | heap JVM nhỏ (vài GB) và phần lớn còn lại cho page cache |
| Partition | chi phí metadata, file handle, thời gian phục hồi |
| Dự phòng | tải khi mất một broker hoặc một AZ, trong lúc đang dựng lại replica |

Kiểm tra ba kịch bản: tải đỉnh bình thường; mất một broker/AZ (leader dồn sang phần còn lại mà vẫn giữ SLO và min ISR); đang phục hồi (vừa phục vụ đỉnh vừa dựng lại replica trong thời gian RTO).

<span id="compare-mirrormaker-2-cluster-linking-va-stretch-cluster"></span>

## 12. Nhiều cụm: MirrorMaker 2, Cluster Linking, stretch cluster

| Tiêu chí | MirrorMaker 2 | Cluster Linking (Confluent) | Stretch cluster |
|---|---|---|---|
| Bản chất | Kafka Connect đọc từ cụm nguồn, ghi vào cụm đích | Broker đích kéo trực tiếp, tạo mirror topic | Một cụm trải nhiều AZ/DC |
| Offset của record | Khác giữa hai cụm; checkpoint dịch offset group | Giữ nguyên byte và offset | Chỉ có một cụm |
| Sao chép | Bất đồng bộ | Bất đồng bộ | Giao thức replication nội cụm; `acks=all` chịu độ trễ liên vùng |
| Chuyển đổi khi sự cố | Runbook: chuyển client, dịch offset | Promote mirror topic | Bầu leader nội cụm |
| Cô lập sự cố | Tốt: hai cụm độc lập | Tốt | Kém hơn: chung control plane |

<span id="mirrormaker-2"></span>

### 12.1 MirrorMaker 2

MM2 gồm ba connector: source (chép dữ liệu, topic đích mặc định có tiền tố tên cụm nguồn, vd `primary.orders`, theo `DefaultReplicationPolicy`), checkpoint (ghi bảng dịch offset group, `emit.checkpoints.enabled` = true, mỗi 60 giây) và heartbeat. Đồng bộ offset group sang cụm đích để consumer chuyển sang tiếp tục được là **tắt** mặc định (`sync.group.offsets.enabled` = false). Vì sao chép bất đồng bộ, khi chuyển sang cụm DR sẽ mất phần chưa kịp chép và consumer có thể xử lý lại một đoạn: thiết kế consumer idempotent.

<span id="cluster-linking"></span>

### 12.2 Cluster Linking

Tính năng thương mại của Confluent: cụm đích kéo dữ liệu như follower, mirror topic giữ nguyên offset nên consumer chuyển cụm không cần dịch offset. Không có trong Apache Kafka.

<span id="stretch-cluster"></span>

### 12.3 Stretch cluster

Một cụm trải nhiều AZ gần nhau. Đơn giản cho client (một namespace, một offset) nhưng độ trễ và mất gói giữa AZ đi thẳng vào ISR và độ trễ `acks=all`. Hợp với các AZ trong cùng region (vài ms); không hợp với hai DC xa nhau. Controller quorum cần đa số: với hai DC, DC có đa số voter mất thì cả cụm không đổi được leader.

<span id="active-passive-hay-active-active"></span>

### 12.4 Active-passive hay active-active

```text
Active-passive: Primary ── sao chép bất đồng bộ ──► DR; client chỉ chạy ở Primary tới khi chuyển
Active-active:  A ◄── sao chép có chọn lọc ──► B; cả hai nhận ghi
```

Active-passive dễ đúng hơn. Active-active cần quy định topic nào thuộc cụm nào, tránh vòng lặp sao chép (MM2 dùng tiền tố tên cụm để tránh), và xử lý cùng một thực thể bị sửa ở hai nơi.

<span id="trade-offs"></span>

## 13. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| Không tự chuyển partition sang broker mới | Không có traffic bất ngờ | Người vận hành phải chủ động cân lại |
| Throttle tồn tại tới khi `--verify` | Tool không cần chạy liên tục | Dễ quên, để lại giới hạn ngầm |
| Leader không tự quay về ngay | Không đổi leader dồn dập khi broker chập chờn | Lệch leader tới 5 phút sau restart |
| Quota tính theo broker | Broker tự quyết, không cần phối hợp | Hạn mức tổng phụ thuộc số broker client chạm tới |
| Rack-aware placement ưu tiên rải rack | Chịu mất một AZ | Rack ít broker gánh nhiều hơn |
| Controlled shutdown | Chuyển leader trước khi tắt | Cần chờ; kill làm mất lợi ích này |

<span id="real-world-runbook-mau"></span>

## 14. Runbook mẫu

<span id="broker-sap-ay-disk"></span>

### 14.1 Broker sắp đầy đĩa

1. Xác định partition lớn nhất trên broker (`kafka-log-dirs --describe`), kiểm tra topic nào có `retention.bytes` = -1 hoặc compaction không chạy.
2. Giảm tạm `retention.ms` của topic không quan trọng nếu chủ sở hữu đồng ý; nhớ đĩa trả lại chậm khoảng một phút (`file.delete.delay.ms`).
3. Chuyển một vài partition lớn sang broker còn chỗ, có throttle; `--verify` khi xong.
4. Sau sự cố: alert ở 70–75%, không đợi 90%.

<span id="rolling-upgrade"></span>

### 14.2 Rolling upgrade

Theo mục 10.3. Tiêu chí dừng: URP không về 0 trong N phút sau khi broker quay lại; độ trễ produce p99 vượt ngưỡng; bất kỳ partition offline nào.

<span id="dr-drill"></span>

### 14.3 Diễn tập DR

1. Ghi lại lag sao chép hiện tại (RPO thật), dừng producer ở primary (hoặc giả lập primary chết).
2. Chuyển consumer sang DR, dùng offset đã dịch bởi checkpoint; đo thời gian tới khi xử lý lại bình thường (RTO thật) và số record xử lý lặp.
3. Chuyển producer, kiểm tra tên topic (tiền tố) và ACL ở DR.
4. Chuyển ngược lại theo runbook riêng; ghi lại mọi bước tay.

## 15. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Follower bắt kịp rất chậm sau sự cố, không rõ lý do | Throttle cũ còn sót từ một reassignment chưa `--verify` | `kafka-configs --describe --entity-type brokers` tìm `*.replication.throttled.rate` |
| Reassignment không bao giờ xong | Throttle nhỏ hơn tốc độ ghi mới | So throttle với bytes in của partition |
| Sau rolling restart một broker CPU cao, broker khác rảnh | Leader dồn về broker restart sớm nhất | Đếm leader mỗi broker, chạy preferred election |
| Producer chậm bất thường, không có lỗi | Bị quota throttle | `produce-throttle-time-avg`, quota của user/client-id |
| Quota "10 MB/s" nhưng client ghi 50 MB/s | Quota theo broker | Số broker có leader của topic đó |
| Một broker đầy đĩa nhanh hơn hẳn | Rack lệch số broker | `broker.rack` và số replica mỗi broker |
| Consumer vẫn đọc từ leader khác AZ | Thiếu `replica.selector.class` ở broker hoặc `client.rack` ở consumer | Cấu hình cả hai phía |
| Mỗi lần deploy producer đứng tới khoảng 30 giây (không lỗi) | Broker bị kill thay vì dừng sạch; request đã gửi tới broker chết chờ tới `request.timeout.ms` | Grace period đủ dài, log "controlled shutdown"; lab K18 |

## 16. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới vì sao thêm 3 broker vào cụm không làm cụm nhẹ đi ngay.
2. Partition 400 GB nhận 6 MB/s ghi mới. Throttle 10 MB/s thì reassignment mất bao lâu? Throttle 5 MB/s thì sao?
3. Sau một rolling restart 3 broker theo thứ tự b1, b2, b3, không chạy preferred election, leader nằm đâu?
4. Vì sao công cụ triển khai nên gửi SIGTERM và chờ, thay vì kill broker?
5. Ứng dụng có quota `producer_byte_rate` = 5 MB/s, topic 24 partition trên 6 broker. Nó ghi được tối đa bao nhiêu?
6. **Dự đoán (chưa chạy trong lab):** quorum tĩnh 3 controller, hai controller ở AZ-a, một ở AZ-b. Mất AZ-a thì broker ở AZ-b còn phục vụ ghi được không?
7. **Phát biểu sai:** "Đặt `client.rack` cho consumer là đủ để đọc từ replica cùng AZ." Sai ở đâu?
8. **Đổi một dữ kiện:** câu 2, nếu reassignment xong mà quên `--verify` thì ba tháng sau chuyện gì có thể xảy ra?

**Sai câu nào thì đọc lại:** câu 1, 2, 8 → mục 4; câu 3 → mục 5; câu 4 → mục 10.1; câu 5 → mục 8; câu 6 → mục 6.3, 12.3; câu 7 → mục 9.1.

??? note "Đáp án"
    1. Kafka không tự chuyển partition đã có; broker mới chỉ nhận partition của topic tạo sau. Phải reassignment. *(Cơ chế.)*
    2. 400 GB / (10 − 6) MB/s ≈ 100.000 giây ≈ 28 giờ. Với 5 MB/s không bao giờ xong vì dữ liệu mới vào nhanh hơn tốc độ chép. *(Suy luận từ cơ chế throttle; lab K21 đo tốc độ chép bị giới hạn khi không có ghi mới.)*
    3. b1 restart đầu, mất leader rồi quay lại không có leader; khi b2 rồi b3 restart, leader của chúng dồn sang các broker còn sống, trong đó có b1. Kết quả lệch, phụ thuộc thứ tự, cho tới khi auto rebalance (tới 5 phút) hoặc preferred election. *(Đo được dạng một broker: lab K20.)*
    4. SIGTERM kích hoạt controlled shutdown: controller chuyển leader trước khi broker tắt. Kill thì controller chỉ biết sau `broker.session.timeout.ms`, trong khoảng đó client gửi tới leader đã chết. *(Đo được: lab K18.)*
    5. Tối đa khoảng 6 × 5 = 30 MB/s nếu nó có leader trên cả 6 broker. *(Đo được dạng 1 và 3 broker: lab K22.)*
    6. Không ổn định được: còn 1/3 voter, không đủ đa số, controller không commit được metadata mới. Broker còn chạy với metadata cũ có thể vẫn nhận ghi cho partition có leader và ISR đủ ở AZ-b, nhưng không có thay đổi leader/ISR nào được nữa, nên mọi partition cần bầu leader mới sẽ offline. *(Suy luận từ cơ chế Raft; chưa đo.)*
    7. Broker cũng phải đặt `replica.selector.class=RackAwareReplicaSelector`; thiếu thì broker luôn chỉ leader, client không báo gì. *(Cơ chế KIP-392; lab K23 đo khi cả hai phía đã cấu hình.)*
    8. Throttle vẫn nằm ở broker. Lần một follower phải bắt kịp nhiều dữ liệu (sau sự cố, sau khi thay đĩa) sẽ bị giới hạn ở mức cũ, URP kéo dài bất thường. *(Đo được: lab K21, throttle còn sau khi hoàn tất, chỉ mất sau `--verify`.)*

**Sau khi đối chiếu:** nếu sai câu 4, đọc lại bảng K18 và giải thích vì sao cột "leader mới sau" khác nhau giữa hai dòng.

## 17. Thử trên máy

```bash
python docs/kafka/labs/run_cluster_lab.py --run --only K18,K20,K21,K22,K23 --output artifacts/runs/<run-id>
```

Thử đổi `--throttle` của K21, hoặc đặt cả ba broker cùng một rack trong `BROKERS` của `run_cluster_lab.py` để xem K23 đặt replica khác đi thế nào.

!!! note "Kafka 3.x khác gì"
    - ZooKeeper còn được hỗ trợ tới 3.9; cụm ZooKeeper phải migrate sang KRaft trên 3.9 trước khi lên 4.x.
    - Quorum KRaft động (`kraft.version` = 1) có từ 3.9; nâng cụm tĩnh lên động từ 4.1.
    - Cordon thư mục log (KIP-1066) chỉ có từ 4.3; `kafka-cluster.sh unregister-controller` từ 4.4.
    - Broker 3.x chạy được trên Java 11; 4.x cần Java 17.

<span id="nguon-chinh-thuc-va-upstream"></span>

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Production](production.md): JVM, OS, giám sát, bảo mật và DR ở mức cấu hình.
- [Replication](../internals/replication.md): ISR, high watermark và vì sao các thao tác ở đây an toàn hoặc không.
