---
title: "Kafka Storage – Log, Retention & Compaction – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0 (KRaft), local storage; tiered storage only at the level of what it changes; Kafka 3.x differences are marked"
source_count: 8
---
# Kafka Storage – Log, Retention & Compaction – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Architecture](../fundamentals/architecture.md), [Consumer](../fundamentals/consumers.md) (mục 1 về offset) · **Học tiếp:** [Replication](replication.md), [Cluster operations](../operations/cluster_operations.md)

**Bài này dành cho ai:** người cần biết dữ liệu Kafka thật sự nằm ở đâu trên đĩa, vì sao nó còn hoặc đã mất, và người phải trả lời câu "đặt retention bao nhiêu, đĩa cần bao nhiêu".

**Học xong bạn làm được:**

1. Mở thư mục của một partition và giải thích từng file: segment, index, time index, snapshot, checkpoint.
2. Dự đoán chính xác khi nào retention xóa dữ liệu và khi nào compaction dọn một key, kể cả các trường hợp ngược trực giác.
3. Chọn `segment.bytes`, `retention.*`, cấu hình compaction và tính dung lượng đĩa cho một topic thật.

**Nguồn:** [design 4.4](https://kafka.apache.org/44/design/design/), [log implementation 4.4](https://kafka.apache.org/44/implementation/log/), [topic configs 4.4](https://kafka.apache.org/44/configuration/topic-configs/), [broker configs 4.4](https://kafka.apache.org/44/configuration/broker-configs/), [tiered storage 4.4](https://kafka.apache.org/44/operations/tiered-storage/), [`UnifiedLog.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/storage/src/main/java/org/apache/kafka/storage/internals/log/UnifiedLog.java), [`CleanerConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/storage/src/main/java/org/apache/kafka/storage/internals/log/CleanerConfig.java), [`SkimpyOffsetMap.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/storage/src/main/java/org/apache/kafka/storage/internals/log/SkimpyOffsetMap.java), lab K13–K15 (`artifacts/runs/t03-cluster-2026-12-30-r1`; K15 chạy lại ở `-r2` với kiểm tra đã sửa, cùng kết quả).

<span id="what-kafka-storage-model"></span>

## 1. Bài toán: một quyển sổ chỉ viết thêm, dài vô tận

Mỗi partition là một **log**: dãy record đánh số liên tục (offset), chỉ ghi nối vào cuối, không sửa giữa chừng. Ba việc phải làm nhanh trên dãy đó:

1. **Ghi** vào cuối, hàng trăm MB/s.
2. **Đọc từ một offset bất kỳ**: consumer mới đọc từ đầu, consumer bình thường đọc gần cuối.
3. **Bỏ dữ liệu cũ** khi hết hạn, mà không phải viết lại phần còn lại.

Nếu cả partition là một file khổng lồ, việc thứ ba là không thể: không hệ điều hành nào cắt được đầu một file mà không chép lại phần sau. Kafka giải bằng cách cắt log thành nhiều file nối tiếp gọi là **segment**. Bỏ dữ liệu cũ = xóa nguyên file segment cũ nhất. Ghi luôn vào segment cuối, gọi là **active segment**. Đọc từ offset X = tìm segment chứa X rồi tìm vị trí trong segment đó nhờ một **index thưa**.

Toàn bộ bài này chỉ là ba ý đó, cộng với các cái giá đi kèm.

<span id="components-log-segments"></span>

## 2. Nhìn vào thư mục của một partition

Lab K13 tạo topic `k13` (1 partition, `segment.bytes` = 1 MB) và ghi 5.000 record mỗi record 1.000 byte. Thư mục `k13-0` trên broker:

| File | Kích thước | Là gì |
|---|---|---|
| `00000000000000000000.log` | 1.042.154 B | Segment đầu: record offset 0–1.023, đúng định dạng batch producer gửi |
| `00000000000000000000.index` | 504 B | Offset index của segment đầu: 63 entry × 8 byte |
| `00000000000000000000.timeindex` | 192 B | Time index: 16 entry × 12 byte |
| `00000000000000001024.log` … `…3072.log` | 1.043.264 B mỗi file | Ba segment đã đóng |
| `00000000000000001024.snapshot` … | 10 B | Snapshot trạng thái producer (idempotence) tại điểm roll |
| `00000000000000004096.log` | 921.037 B | **Active segment**, đang được ghi |
| `00000000000000004096.index` | **10.485.760 B** | Index của active segment, cấp sẵn 10 MB |
| `00000000000000004096.timeindex` | 10.485.756 B | Time index của active segment, cấp sẵn |
| `leader-epoch-checkpoint` | 8 B | Leader epoch → offset đầu tiên của epoch đó (dùng khi truncate sau failover, xem [Replication](replication.md)) |
| `partition.metadata` | 43 B | Topic ID, chống nhầm topic cùng tên đã xóa rồi tạo lại |

Ba điều đọc được từ bảng:

- **Tên file là offset đầu tiên của segment**, viết đủ 20 chữ số. Muốn biết offset 2.500 nằm đâu: tìm file có tên lớn nhất mà ≤ 2.500, tức `…2048.log`. Broker giữ danh sách segment trong một map sắp xếp nên bước này là tra cứu O(log số segment).
- **Index của active segment được cấp sẵn** 10 MB (`segment.index.bytes`). Khi segment được roll, file index bị cắt về đúng kích thước dùng (504 byte). Thấy hàng nghìn file `.index` 10 MB trên đĩa thường là vì có hàng nghìn partition, mỗi partition một active segment.
- **Một segment chứa nguyên batch**, nên segment không dừng đúng ở 1.048.576 byte: batch kế tiếp không vừa thì segment mới được mở.

### 2.1 Khi nào Kafka roll sang segment mới

Segment đang ghi được đóng và mở segment mới khi xảy ra **một trong các điều kiện** sau, kiểm tra lúc có batch mới được ghi:

| Điều kiện | Cấu hình (mặc định 4.4) |
|---|---|
| Segment đầy | `segment.bytes` = 1 GiB (tối thiểu 1 MB từ 4.0, trước đó 14 byte) |
| Segment đủ tuổi (tính từ record đầu tiên của segment) | `segment.ms` = 7 ngày, cộng ngẫu nhiên tới `segment.jitter.ms` (0) |
| Index đầy | `segment.index.bytes` = 10 MiB |
| Offset tương đối không còn vừa 4 byte | (hiếm, khi một segment chứa hơn 2³¹ offset) |

!!! warning "Dễ nhầm"
    Roll theo thời gian chỉ được kiểm tra **khi có record mới đến**. Một topic không ai ghi nữa giữ active segment mãi, dù `segment.ms` đã qua. Retention theo thời gian có cách riêng để xử lý segment đó (mục 5.1); compaction thì không bao giờ dọn active segment (mục 7).

<span id="index-files"></span>

## 3. Index thưa: vì sao 1.024 record chỉ cần 63 entry

Offset index ánh xạ **offset → vị trí byte trong file `.log`**. Nó không có một entry cho mỗi record. Broker chỉ thêm entry khi đã ghi thêm hơn `index.interval.bytes` (4.096 byte) kể từ entry trước. Đơn vị ghi là batch, nên mỗi batch lớn hơn 4 KB sinh đúng một entry.

Lab K13: segment đầu có 1.024 record trong **64 batch** (16 record × 1.000 byte, vừa một batch 16 KB mặc định), và index có **63 entry**: một entry cho mỗi batch trừ batch đầu (vị trí 0 không cần ghi). Mỗi entry 8 byte: 4 byte offset tương đối so với tên segment, 4 byte vị trí.

Tìm offset X trong segment: tìm nhị phân trong index để ra entry lớn nhất ≤ X, nhảy tới vị trí đó trong `.log`, rồi đọc tuần tự tối đa vài KB tới đúng batch chứa X. Index nhỏ tới mức nằm gọn trong page cache, và broker mmap nó.

**Time index** ánh xạ **timestamp → offset**, phục vụ `offsetsForTimes()` ("đọc lại từ 9 giờ sáng hôm qua") và retention. Entry chỉ được thêm khi timestamp lớn nhất tăng lên, nên lab K13 có 16 entry so với 63 entry offset: các batch ghi trong cùng một mili giây không tạo entry mới.

Một file thứ ba, `.txnindex`, chỉ xuất hiện khi có transaction bị abort: nó ghi các khoảng offset bị abort để consumer `read_committed` lọc ra (xem [Producer mục 9](../fundamentals/producers.md)).

<span id="how-write-path"></span>

## 4. Đường ghi: page cache, không fsync, và chuyện gì xảy ra khi mất điện

Khi leader nhận một batch:

1. Kiểm tra batch (CRC, kích thước ≤ `max.message.bytes`, timestamp không vượt quá `message.timestamp.after.max.ms` = 1 giờ trong tương lai), gán offset.
2. Ghi nối batch vào cuối active segment. Lệnh ghi đi vào **page cache** của hệ điều hành; Kafka không gọi `fsync` cho từng batch (`flush.messages` và `flush.ms` mặc định là `Long.MAX_VALUE`).
3. Thêm entry index nếu đã qua 4 KB.
4. Follower kéo batch về (xem [Replication](replication.md)); khi đủ ISR có batch, high watermark tiến lên và producer `acks=all` nhận ACK.

Như vậy **ACK không có nghĩa là dữ liệu đã nằm trên đĩa vật lý**. Nó nghĩa là batch đã vào page cache của leader và của các follower trong ISR. Độ bền đến từ việc có nhiều bản trên nhiều máy, không đến từ fsync. Mất điện cùng lúc mọi replica trước khi hệ điều hành ghi page cache xuống đĩa (thường vài chục giây) là kịch bản mất dữ liệu mà replication không che được; các replica nên nằm ở các nguồn điện, rack hoặc AZ khác nhau.

Khi broker khởi động sau khi tắt không sạch, nó **phục hồi** (recovery) các segment chưa chắc chắn: đọc lại từ điểm đã flush cuối, kiểm tra CRC từng batch, cắt phần đuôi hỏng, dựng lại index. Việc này chạy song song theo `num.recovery.threads.per.data.dir` (mặc định 2 từ 4.0, trước đó 1). Với đĩa nhiều TB, recovery có thể mất hàng chục phút; đó là một lý do để tắt broker sạch (SIGTERM, chờ controlled shutdown) thay vì kill.

<span id="how-retention-policies"></span>

## 5. Retention: xóa cả segment, và xóa lúc nào

`cleanup.policy=delete` (mặc định) bỏ dữ liệu cũ theo hai giới hạn, giới hạn nào chạm trước thì áp dụng:

- `retention.ms` = 7 ngày: segment bị xóa khi **timestamp lớn nhất trong segment** cũ hơn `retention.ms`.
- `retention.bytes` = -1 (không giới hạn): khi tổng kích thước **một partition** vượt ngưỡng, xóa segment cũ nhất cho tới khi không xóa thêm được mà vẫn trên ngưỡng.

Ba quy tắc quyết định khi nào dữ liệu thật sự biến mất:

1. **Đơn vị xóa là segment.** Một record cũ nằm chung segment với record mới sống cùng record mới nhất.
2. **Kiểm tra định kỳ**, mỗi `log.retention.check.interval.ms` (5 phút mặc định; lab đặt 5 giây), bắt đầu 30 giây sau khi broker khởi động.
3. **Không xóa vượt high watermark**: segment chứa record chưa commit không bị xóa.

Khi một segment bị chọn, **log start offset tăng ngay**: consumer không đọc được phần đó nữa. File được đổi tên thành `.deleted` và chỉ bị xóa khỏi đĩa sau `file.delete.delay.ms` (60 giây). Đĩa vì vậy được trả lại chậm hơn dữ liệu biến mất khỏi góc nhìn consumer khoảng một phút.

### 5.1 Active segment cũng bị retention theo thời gian xóa

Lab K14a: topic `retention.ms` = 15 giây, ghi 100 record (tất cả nằm trong active segment, vì segment chưa đầy và `segment.ms` là 7 ngày). Trước khi chờ: log start offset 0, log end offset 100. Sau 40 giây: **log start offset 100, log end offset 100**: cả 100 record đã bị xóa, dù chúng chưa bao giờ rời active segment. Thư mục lúc đó có `00000000000000000000.log.deleted` (11.387 byte, chờ xóa khỏi đĩa) và một segment mới rỗng `00000000000000000100.log` (0 byte).

Cơ chế, theo `UnifiedLog.deleteSegments`: nếu mọi segment, kể cả active segment, đều quá hạn, broker roll một segment rỗng mới rồi mới xóa các segment cũ. Partition không bao giờ còn 0 segment, nhưng có thể còn 0 record. Offset không quay lại 0: record tiếp theo vẫn được offset 100.

!!! warning "Dễ nhầm"
    "Active segment không bao giờ bị xóa" là phát biểu sai với retention theo thời gian. Nó chỉ đúng với **compaction**. Hệ quả thực tế: topic có `retention.ms` ngắn mà producer ngừng ghi lâu hơn khoảng đó sẽ **trống hẳn**; consumer mới vào không còn gì để đọc.

### 5.2 retention.bytes giữ nhiều hơn ngưỡng

Lab K14b: `retention.bytes` = 1 MB, `segment.bytes` = 1 MB, ghi khoảng 5 MB. Sau khi retention chạy, partition còn **≈1,96 MB** trong 2 segment, log start offset 3.072.

Thuật toán (cũng trong `UnifiedLog`): tính phần vượt = kích thước log (kể cả active segment) − `retention.bytes`, rồi đi từ segment cũ nhất, xóa segment nếu kích thước của nó ≤ phần vượt còn lại. Trong K14b, partition có 4 segment khoảng 1,04 MB và active segment 921.037 byte. Sau khi xóa 3 segment cũ, phần vượt còn lại là 915.725 byte (1.964.301 − 1.048.576), nhỏ hơn segment thứ tư (1.043.264 byte), nên segment đó được giữ cùng active segment.

Vì vậy **ngay sau một lượt retention**, partition giữ dưới `retention.bytes` + một segment: với mặc định 1 GiB segment là thêm tới khoảng 1 GiB mỗi partition-replica. **Giữa hai lượt** kiểm tra (`log.retention.check.interval.ms`, 5 phút), partition còn lớn thêm theo tốc độ ghi: một partition nhận 10 MB/s có thể vượt thêm khoảng 3 GB trước lượt kế tiếp. Tốc độ ghi cao thì phần này lớn hơn phần segment.

`retention.bytes` tính **cho từng partition, từng replica**. Topic 12 partition, RF 3, `retention.bytes` = 10 GB dùng tới khoảng 12 × 3 × (10 + 1) GB ≈ 396 GB trên toàn cụm ngay sau mỗi lượt retention, cộng phần ghi thêm giữa hai lượt.

### 5.3 Timestamp tương lai chặn retention

`retention.ms` dùng timestamp lớn nhất trong segment. Một record mang timestamp năm 2030 (đồng hồ client sai, hoặc ghi `CreateTime` từ dữ liệu nguồn) giữ cả segment của nó tới năm 2030. Kafka 4.0 đổi mặc định `message.timestamp.after.max.ms` từ vô hạn xuống 1 giờ, nên broker từ chối record có timestamp quá 1 giờ trong tương lai. Cụm nâng cấp từ 3.x có thể đã chứa segment như vậy; broker ghi cảnh báo "contains future timestamp(s)" trong log.

<span id="how-log-boundaries-va-__consumer_offsets"></span>

## 6. Các mốc offset và `__consumer_offsets`

```text
log start offset       high watermark        log end offset
        │                     │                     │
        ▼                     ▼                     ▼
      [120] ... [150] ... [175] [176] ... [181] (chỗ ghi tiếp)
                  ▲               └─ đã ghi ở leader, chưa đủ ISR: consumer chưa thấy
                  └─ committed offset của một group = 150
```

- **Log start offset:** offset nhỏ nhất còn đọc được. Retention, compaction (khi xóa hết record đầu) hoặc `kafka-delete-records` đẩy nó lên.
- **High watermark (HW):** offset đầu tiên chưa được commit trên đủ ISR. Consumer `read_uncommitted` đọc tới HW, consumer `read_committed` đọc tới last stable offset (≤ HW).
- **Log end offset (LEO):** vị trí sẽ ghi record tiếp theo, không phải offset của record cuối.
- **Committed offset:** do consumer group lưu, là record tiếp theo cần xử lý.

Committed offset nằm trong topic nội bộ `__consumer_offsets`, compacted, 50 partition (`offsets.topic.num.partitions`, không nên đổi sau khi cụm chạy vì nó quyết định group nào thuộc coordinator nào), RF 3, segment 100 MB. Key là (group, topic, partition), value là offset và metadata. Compaction giữ bản mới nhất; tombstone dọn offset của group đã hết hạn sau `offsets.retention.minutes` (7 ngày) tính từ lúc group trống.

Khi committed offset nhỏ hơn log start offset (dữ liệu đã bị retention xóa trong lúc consumer dừng), consumer gặp *offset out of range* và áp `auto.offset.reset`: `earliest` đọc từ record cũ nhất còn lại, `latest` nhảy tới cuối (lab K11 trong [Consumer](../fundamentals/consumers.md) cho thấy cái giá), `none` ném lỗi để người vận hành quyết định. Dữ liệu đã xóa thì không khôi phục được bằng cách nào.

<span id="how-log-compaction"></span>

## 7. Compaction: giữ giá trị cuối cùng của mỗi key

`cleanup.policy=compact` biến topic thành bảng "key → giá trị mới nhất": một tiến trình nền (log cleaner) chép lại các segment cũ, bỏ những record đã có bản mới hơn cùng key. Dùng cho trạng thái: profile người dùng, changelog của Kafka Streams, bản sao bảng CDC, chính `__consumer_offsets`.

**Tombstone** là record có key và value `null`: "key này đã bị xóa". Cleaner giữ tombstone thêm `delete.retention.ms` (1 ngày) để consumer đang dựng lại trạng thái kịp thấy lệnh xóa, rồi mới bỏ.

Lab K15 ghi vào topic compacted (`segment.bytes` 1 MB, `min.cleanable.dirty.ratio` 0,01 để cleaner chạy sớm):

1. 3 vòng × 2.000 key `a-0` … `a-1999` (6.000 record);
2. 200 tombstone cho `a-0` … `a-199`;
3. 2.000 record key `b-*` để đẩy phần trên ra khỏi active segment.

Sau 45 giây, đọc từ đầu topic `k15a` (`delete.retention.ms` mặc định):

| Đại lượng | Kết quả | Giải thích |
|---|---|---|
| Record đọc được | 4.000 (trên 8.200 đã ghi) | 1.800 giá trị `a-*` + 200 tombstone + 2.000 `b-*` |
| Key `a-*` còn lại | 2.000, mỗi key đúng 1 record | Bản cuối (vòng 3) hoặc tombstone |
| Tombstone | 200 | Vẫn còn, vì chưa qua 1 ngày |
| Record đầu tiên | offset **4.200**, trong khi log start offset vẫn là **0** | Offset **không được đánh lại**: 4.200 offset đầu thành một lỗ |

Vòng 1, 2 của mọi key và vòng 3 của 200 key bị tombstone đều nằm ở các offset đầu (0–4.199) nên toàn bộ phần đó bị bỏ; các record sống sót tình cờ liền nhau từ 4.200 tới 8.199. Consumer đọc từ offset 0 nhảy thẳng tới 4.200; consumer không được giả định "offset kế tiếp = offset trước + 1".

Topic `k15b` giống hệt nhưng `delete.retention.ms` = 0. Ngay sau lần dọn đầu, tombstone **vẫn còn** (200). Sau khi ghi thêm 2.000 record `c-*` và chờ thêm 45 giây, đọc lại: tombstone **0**, key `a-*` còn 1.800, và xuất hiện thêm một lỗ giữa offset 5.999 và 6.200 (chỗ 200 tombstone từng nằm). `k15a` lúc đó vẫn giữ 200 tombstone.

Lý do cần hai lần dọn: lần dọn đầu tiên gặp tombstone chỉ đóng dấu cho nó một "hạn xóa" = thời điểm dọn + `delete.retention.ms` (KIP-534). Tombstone chỉ bị bỏ ở một lần dọn sau mốc đó, và lần dọn sau chỉ xảy ra khi có dữ liệu bẩn mới. Một topic compacted không ai ghi thêm có thể giữ tombstone mãi.

!!! warning "Dễ nhầm"
    - Compaction **không** đảm bảo consumer chỉ thấy một giá trị mỗi key. Phần chưa dọn (và toàn bộ active segment) vẫn có nhiều bản. Consumer dựng trạng thái phải xử lý "ghi đè": giá trị sau thay giá trị trước.
    - Compaction không xóa theo thời gian. Muốn vừa giữ bản cuối vừa bỏ key cũ quá 30 ngày, dùng `cleanup.policy=compact,delete`.
    - Record key `null` không thể compact; producer gửi key `null` vào topic compacted bị broker từ chối.

<span id="how-compaction-internals"></span>

## 8. Bên trong log cleaner

Log của một partition compacted chia làm hai phần: **clean** (đã dọn, mỗi key tối đa một bản) và **dirty** (ghi thêm kể từ lần dọn trước). Mỗi lượt, một cleaner thread:

1. Chọn partition có **tỷ lệ bẩn** (dirty / tổng) cao nhất, nếu tỷ lệ đó ≥ `min.cleanable.dirty.ratio` (0,5) và phần bẩn cũ hơn `min.compaction.lag.ms` (0). Partition có record bẩn cũ hơn `max.compaction.lag.ms` (vô hạn) được chọn bất kể tỷ lệ.
2. Quét phần dirty, dựng một **offset map**: hash MD5 (16 byte) của key → offset lớn nhất của key đó (8 byte). Mỗi key tốn 24 byte.
3. Chép lại các segment, từ đầu log tới hết phần dirty đã quét, chỉ giữ record nào có offset bằng offset trong map (hoặc key không có trong map), rồi thay segment cũ bằng segment mới. Các segment nhỏ được gộp lại.
4. Không có gì để dọn thì ngủ `log.cleaner.backoff.ms` (15 giây).

Offset map có `log.cleaner.dedupe.buffer.size` = 128 MiB **chia cho mọi cleaner thread** (`log.cleaner.threads` = 1), dùng tối đa 90% (`log.cleaner.io.buffer.load.factor`). Một lượt dọn được tối đa khoảng 128 MiB × 0,9 / 24 ≈ **5 triệu key khác nhau**; phần dirty có nhiều key hơn thì phải dọn qua nhiều lượt. *(Suy luận từ `SkimpyOffsetMap`: `bytesPerEntry = hashSize + 8`.)*

Cleaner chép lại dữ liệu nên tốn I/O và tạm thời tốn thêm chỗ đĩa cho segment mới trước khi xóa segment cũ. `log.cleaner.io.max.bytes.per.second` (mặc định không giới hạn) dùng để kìm nó trên đĩa yếu. Nếu cleaner thread chết vì lỗi (ví dụ record hỏng), compaction dừng **lặng lẽ** cho mọi partition và đĩa đầy dần: theo dõi metric `kafka.log:type=LogCleanerManager,name=time-since-last-run-ms` và `max-dirty-percent`.

`log.cleaner.enable` bị deprecated từ 4.1 (KIP-1148): đừng tắt cleaner, vì `__consumer_offsets` cần nó.

<span id="how-tiered-storage-luu-phan-tang-kafka-43"></span>

## 9. Tiered storage: đẩy segment cũ sang object storage

Tiered storage (KIP-405) cho broker upload segment đã đóng lên một kho từ xa (S3, GCS…) và xóa bản local sớm hơn. Mỗi topic có hai cặp giới hạn: `local.retention.ms/bytes` (giữ ở đĩa broker) và `retention.ms/bytes` (tổng vòng đời, cả local và remote). Consumer đọc dữ liệu cũ vẫn đi qua broker; broker tải segment từ remote về.

Những điều cần biết trước khi bật, theo tài liệu 4.4:

- Apache Kafka **không kèm** implementation `RemoteStorageManager` cho production; `LocalTieredStorage` chỉ để thử. Phải dùng plugin của nhà cung cấp.
- **Không hỗ trợ topic compacted.**
- Từ 4.4 có `remote.copy.lag.ms` / `remote.copy.lag.bytes` (KIP-1241) để hoãn upload, tránh giữ hai bản (local và remote) của phần dữ liệu mới nhất.
- Đọc dữ liệu cũ từ remote có độ trễ và chi phí request khác hẳn đọc đuôi log từ page cache; một consumer backfill có thể tạo hóa đơn object storage lớn.

Với retention theo thời gian, tiered storage thay đổi một chi tiết ở mục 5.1: active segment quá hạn được roll để upload trước rồi mới xóa local.

<span id="why-kafkas-storage-design-choices"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| Log chỉ ghi nối, cắt thành segment | Ghi tuần tự; xóa dữ liệu cũ = xóa file, O(1) | Không sửa/xóa được một record cụ thể (trừ compaction, bất đồng bộ) |
| Dựa vào page cache, không fsync từng batch | Ghi nhanh; consumer đọc đuôi log trúng cache; heap JVM nhỏ | ACK ≠ đã xuống đĩa; độ bền phụ thuộc replication và phân bố nguồn điện |
| Index thưa, mmap | Index nhỏ, nằm gọn trong RAM | Mỗi lần tìm phải đọc tuần tự thêm tới một batch |
| `sendfile` (zero-copy) khi gửi cho consumer | Byte đi từ page cache ra socket không qua JVM | Mất tác dụng khi bật TLS (phải mã hóa trong JVM) |
| Giữ nguyên batch producer trên đĩa | Broker không giải nén/nén lại (khi codec khớp), đọc trả nguyên khối | Segment không dừng đúng ở `segment.bytes`; index theo batch |
| Retention theo segment | Rẻ, đơn giản | Dữ liệu sống lâu hơn ngưỡng tới một segment |
| Compaction bất đồng bộ | Không làm chậm đường ghi | Consumer vẫn thấy bản cũ; tốn I/O và chỗ đĩa tạm |

<span id="trade-offs"></span>

## 11. Chọn cấu hình

| Câu hỏi | Gợi ý | Cái giá |
|---|---|---|
| `segment.bytes` nhỏ (vd 100 MB) | Retention/compaction sát ngưỡng hơn | Nhiều file hơn: mỗi segment tốn 3–4 file handle và mmap; recovery quét nhiều file |
| `segment.bytes` lớn (1 GiB, mặc định) | Ít file | Dữ liệu sống quá hạn tới 1 GiB mỗi partition |
| `segment.ms` ngắn trên topic ít ghi | Retention/compaction không bị kẹt chờ segment đầy | Nhiều segment nhỏ |
| `retention.ms` ngắn | Đĩa nhỏ | Producer ngừng lâu hơn ngưỡng → topic trống (mục 5.1); consumer dừng lâu hơn ngưỡng → offset out of range |
| `cleanup.policy=compact,delete` | Trạng thái mới nhất nhưng có giới hạn tuổi | Key không cập nhật trong `retention.ms` biến mất hẳn |
| Ép `fsync` (`flush.messages=1`) | Bền với mất điện toàn cụm | Độ trễ ghi tăng theo tốc độ fsync của đĩa; thường không đáng nếu replica phân tán đúng |

<span id="disk-sizing"></span>

### 11.1 Tính dung lượng đĩa

```text
đĩa cụm ≈ tốc độ ghi sau nén (byte/s) × retention (s) × RF
          + mỗi partition-replica: tới 1 segment (mục 5.2) + index
          + phần ghi thêm giữa hai lượt kiểm tra retention (tốc độ ghi × 5 phút)
          + chỗ trống cho cleaner chép lại, cho reassignment, cho một broker hỏng dồn sang
```

Ví dụ: 20 MB/s sau nén, 3 ngày, RF 3 → 20 × 259.200 × 3 ≈ 15,6 TB. Thêm 300 partition-replica × 1 GiB ≈ 0,3 TB và 20 MB/s × 300 s × 3 ≈ 18 GB ghi thêm giữa hai lượt. Chia cho 6 broker ≈ 2,7 TB mỗi broker trước headroom; với đích dùng tối đa 60–70% đĩa, cần khoảng 4 TB mỗi broker. Tốc độ "sau nén" phải đo trên dữ liệu thật (lab K5 trong [Producer](../fundamentals/producers.md) cho thấy tỷ lệ nén khác nhau rất xa giữa các codec).

<span id="disk-failure-va-log-directories"></span>

### 11.2 Nhiều thư mục log và đĩa hỏng

`log.dirs` có thể liệt kê nhiều đĩa; mỗi replica nằm trọn trên một đĩa. Đây là **chia chỗ**, không phải bản sao: đĩa hỏng thì replica trên đó mất, bản sao nằm ở broker khác. Khi gặp lỗi I/O, broker đánh dấu thư mục đó offline, các partition trên đó chuyển leader sang broker khác, broker vẫn phục vụ phần còn lại (JBOD trên KRaft được hỗ trợ từ 3.7).

Từ 4.3 có thể **cordon** một thư mục (`cordoned.log.dirs`, KIP-1066) để nó không nhận replica mới trước khi thay đĩa; replica hiện có vẫn phải được chuyển đi bằng reassignment. Không bao giờ chép hoặc xóa file segment bằng tay khi broker đang chạy.

<span id="real-world"></span>

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Đĩa đầy dù `retention.ms` ngắn | Topic compacted không có `delete`; cleaner chết; timestamp tương lai; `retention.bytes` tính theo partition-replica | `kafka-log-dirs --describe`, metric cleaner, log broker "future timestamp" |
| Dữ liệu còn lâu hơn retention | Segment chưa roll (topic ít ghi, segment 1 GiB); chưa tới lượt kiểm tra 5 phút | `ls` thư mục partition: tên active segment, tuổi file |
| Topic đột nhiên trống | `retention.ms` ngắn và producer ngừng ghi lâu hơn ngưỡng: active segment bị xóa | log start = log end offset |
| Đĩa không giảm ngay sau khi giảm retention | File `.deleted` chờ `file.delete.delay.ms` | `ls *.deleted` |
| Consumer báo offset out of range rồi đọc lại từ đầu / bỏ qua | Committed offset < log start offset | So committed offset với `kafka-get-offsets --time earliest` |
| Topic compacted vẫn có nhiều bản mỗi key | Phần dirty chưa đủ `min.cleanable.dirty.ratio`; active segment chưa roll | metric `max-dirty-percent`, `segment.ms` |
| Tombstone không bao giờ biến mất | Không có dữ liệu bẩn mới để kích hoạt lần dọn thứ hai | Ghi thêm, hoặc chấp nhận |
| Broker khởi động lại mất hàng chục phút | Recovery sau tắt không sạch trên nhiều segment | Log "Recovering unflushed segment", `num.recovery.threads.per.data.dir` |

```bash
# segment và index của một partition
kafka-dump-log.sh --files /data/kafka/orders-0/00000000000000000000.log
kafka-dump-log.sh --files /data/kafka/orders-0/00000000000000000000.index
# kích thước theo partition và thư mục
kafka-log-dirs.sh --bootstrap-server b1:9092 --describe --topic-list orders
# mốc offset
kafka-get-offsets.sh --bootstrap-server b1:9092 --topic orders --time earliest
```

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới vì sao Kafka chia partition thành nhiều file thay vì một file lớn, chỉ bằng ví dụ quyển sổ.
2. Offset 2.500 trong topic của lab K13 nằm ở file nào, và broker tìm byte đầu tiên của nó bằng những bước nào?
3. Topic có `retention.ms` = 1 giờ, producer ngừng ghi lúc 9 giờ. Lúc 11 giờ một consumer group mới đăng ký với `auto.offset.reset=earliest`. Nó đọc được bao nhiêu record?
4. Partition có `retention.bytes` = 10 GB, `segment.bytes` = 1 GiB. Kích thước lớn nhất có thể thấy trên đĩa của một replica là bao nhiêu, và vì sao?
5. Vì sao một consumer đọc topic compacted vẫn có thể thấy ba giá trị cho cùng một key?
6. **Dự đoán (chưa chạy trong lab):** topic compacted 10 triệu key khác nhau, dirty ratio 60%, cấu hình cleaner mặc định. Một lượt dọn có xử lý hết phần dirty không?
7. **Phát biểu sai:** "Producer nhận ACK với `acks=all` nghĩa là record đã được ghi xuống đĩa trên ba máy." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K15b, nếu sau lần dọn đầu không ai ghi thêm record nào vào topic thì tombstone còn tới khi nào?

**Sai câu nào thì đọc lại:** câu 1, 2 → mục 1–3; câu 3, 4 → mục 5; câu 5, 6, 8 → mục 7–8; câu 7 → mục 4.

??? note "Đáp án"
    1. Một quyển sổ dài vô tận không xé được trang đầu mà không chép lại cả quyển. Chia thành nhiều cuốn mỏng thì bỏ dữ liệu cũ = vứt cuốn cũ nhất, viết luôn vào cuốn cuối. *(Cơ chế.)*
    2. File `00000000000000002048.log` (tên lớn nhất ≤ 2.500). Tìm nhị phân trong `…2048.index` theo offset tương đối 452 để ra vị trí batch gần nhất phía trước, đọc tuần tự tới batch chứa 2.500. *(Đo được tên segment ở lab K13; cách tìm theo cơ chế.)*
    3. Không record nào. Khoảng 10 giờ (cộng tối đa một chu kỳ kiểm tra 5 phút), cả active segment quá hạn và bị xóa; log start offset bằng log end offset. *(Đo được dạng thu nhỏ: lab K14a, 100 record mất hết sau 40 giây với retention 15 giây.)*
    4. Ngay sau một lượt retention: dưới 10 GB + 1 GiB (segment cũ nhất không vừa phần vượt còn lại, active segment đã tính trong 10 GB), tức gần 11 GB, cộng index. Giữa hai lượt (5 phút) còn cộng thêm phần ghi mới: tốc độ ghi của partition × 300 s. *(Đo được dạng thu nhỏ: lab K14b giữ 1.964.301 byte với ngưỡng 1.048.576, phần vượt 915.725 byte nhỏ hơn một segment; phần ghi giữa hai lượt là suy luận từ cơ chế.)*
    5. Các bản nằm trong phần dirty chưa được dọn, hoặc trong active segment không bao giờ được dọn, hoặc cleaner chưa tới lượt. *(Cơ chế. Lab K15 chỉ cho thấy active segment không bị dọn (segment `…6200` còn nguyên); các key trong đó tình cờ không trùng nhau nên lab chưa đo cảnh ba giá trị.)*
    6. Không. 128 MiB × 0,9 / 24 byte ≈ 5 triệu key mỗi lượt; phần dirty có khoảng 6 triệu key khác nhau nên cần ít nhất hai lượt. *(Suy luận từ `SkimpyOffsetMap` và `CleanerConfig`; chưa đo.)*
    7. ACK nghĩa là batch đã vào page cache của leader và các follower trong ISR, không phải đã fsync. Ba máy mất điện cùng lúc trước khi hệ điều hành ghi xuống đĩa thì mất. *(Cơ chế; `flush.messages` mặc định `Long.MAX_VALUE`.)*
    8. Còn mãi, cho tới khi có dữ liệu bẩn mới kích hoạt một lần dọn sau mốc hạn xóa. *(Suy luận từ KIP-534 và kết quả lab K15b: lần dọn đầu không bỏ tombstone.)*

**Sau khi đối chiếu:** nếu sai câu 3, chạy lại K14 với `retention.ms` khác và tự giải thích vì sao log start offset nhảy thẳng tới log end offset.

## 14. Thử trên máy

```bash
python docs/kafka/labs/run_cluster_lab.py --run --only K13,K14,K15 --output artifacts/runs/<run-id>
```

Thử đổi `segment.bytes` của K13 lên 4 MB và đếm lại số entry index; hoặc đặt `min.cleanable.dirty.ratio` của K15 về 0,5 (mặc định) để xem cleaner có chạy không với cùng lượng dữ liệu.

!!! note "Kafka 3.x khác gì"
    - `segment.bytes` tối thiểu là 14 byte (4.0 nâng lên 1 MB, KIP-1030).
    - `message.timestamp.after.max.ms` mặc định vô hạn (4.0 đổi thành 1 giờ), nên timestamp tương lai giữ segment lâu hơn rất phổ biến.
    - `num.recovery.threads.per.data.dir` mặc định 1 (4.0 đổi thành 2).
    - JBOD (nhiều `log.dirs`) trên KRaft có từ 3.7; trước đó chỉ chạy với ZooKeeper.
    - Tiered storage: early access ở 3.6, sẵn sàng production từ 3.9; `remote.copy.lag.*` chỉ có từ 4.4.

<span id="nguon-tham-khao-chinh-thuc"></span>

## Học tiếp

- [Replication](replication.md): high watermark tiến lên thế nào, và vì sao record ghi rồi vẫn có thể biến mất.
- [Cluster operations](../operations/cluster_operations.md): chuyển replica giữa broker, quota, rack.
- [Kafka Streams](../streams/kafka_streams.md): changelog topic là ứng dụng lớn nhất của compaction.
