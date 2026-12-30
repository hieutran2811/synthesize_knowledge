---
title: "Kafka Producers – Config & Guarantees – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "kafka-clients 4.4.0 against Apache Kafka 4.4.0 (KRaft); Kafka 3.x differences are marked"
source_count: 10
---
# Kafka Producers – Config & Guarantees – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Architecture](architecture.md) (mục 2) · **Học tiếp:** [Consumer](consumers.md), [Replication](../internals/replication.md)

**Bài này dành cho ai:** lập trình viên viết code gửi sự kiện vào Kafka, và người phải chọn cấu hình producer cho một hệ thống thật (độ trễ, thông lượng, độ bền).

**Học xong bạn làm được:**

1. Giải thích từng bước bên trong `KafkaProducer` (accumulator, sender thread, in-flight request) và biết record đang ở đâu khi có lỗi.
2. Chọn `linger.ms`, `batch.size`, nén, `acks` cho một tải cụ thể và ước lượng được cái giá về độ trễ.
3. Biết cấu hình nào âm thầm tắt idempotence, cấu hình nào bị từ chối, và transaction của Kafka bảo vệ được tới đâu.

**Nguồn:** [producer configs 4.4](https://kafka.apache.org/44/configuration/producer-configs/), [design: producer](https://kafka.apache.org/44/design/design/), [`ProducerConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/producer/ProducerConfig.java), [`KafkaProducer.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/clients/src/main/java/org/apache/kafka/clients/producer/KafkaProducer.java), lab K1–K6 (`artifacts/runs/t03-lab-2026-12-29-r5`).

<span id="what-kafka-producer-la-gi"></span>

## 1. Producer làm gì

Producer nhận record từ ứng dụng và đưa tới đúng broker. Nghe đơn giản, nhưng nếu gửi từng record một bằng một request mạng thì mỗi record trả giá một vòng mạng (vài trăm micro giây tới vài mili giây). 10.000 record mỗi giây sẽ thành 10.000 request mỗi giây cho mỗi partition.

Vì vậy producer làm ba việc chính:

1. **Gom** record thành **batch** theo từng partition, rồi gửi cả batch trong một request.
2. **Gửi lại** khi gặp lỗi tạm thời (leader đổi, mạng chập chờn) mà không tạo bản sao (idempotence).
3. **Báo kết quả** cho ứng dụng qua `Future` hoặc callback.

<span id="components-producer-internals"></span>

## 2. Bên trong `KafkaProducer`

```text
luồng ứng dụng                                       sender thread (chạy nền)
send(record)
  → serializer (key, value thành byte)
  → partitioner (chọn partition)
  → RecordAccumulator: một hàng đợi batch cho mỗi partition ──► drain các batch "sẵn sàng"
                                                                 → gom theo broker leader
                                                                 → NetworkClient gửi ProduceRequest
                                                                 ← phản hồi: hoàn tất Future, gọi callback
```

- **`RecordAccumulator`**: bộ đệm trong RAM, tổng dung lượng `buffer.memory` (mặc định 32 MB). Mỗi partition có một hàng đợi các `ProducerBatch`, mỗi batch tối đa `batch.size` (mặc định 16.384 byte).
- **Batch "sẵn sàng" gửi** khi: đầy `batch.size`, hoặc đã chờ đủ `linger.ms` (mặc định 5 ms), hoặc ứng dụng gọi `flush()`/`close()`, hoặc bộ đệm sắp đầy.
- **Sender thread** gom các batch sẵn sàng theo broker leader, gửi một `ProduceRequest` cho mỗi broker. Mỗi kết nối được có tối đa `max.in.flight.requests.per.connection` request chưa có phản hồi (mặc định 5).
- **Metadata**: producer cần biết leader của từng partition. Lần đầu gửi tới một topic, nó phải lấy metadata; đây là lúc `send()` có thể chặn.

`KafkaProducer` an toàn khi dùng chung giữa nhiều thread. Nên dùng **một producer cho cả ứng dụng** (hoặc cho mỗi `transactional.id`), không tạo producer cho mỗi request: mỗi producer có kết nối, bộ đệm và sender thread riêng, và batch của các producer khác nhau không gom được với nhau.

<span id="send-fire-and-forget-callback-synchronous"></span>

## 3. Ba cách gọi `send()`

```java
// 1. Bắn rồi quên: không biết gửi được hay không
producer.send(new ProducerRecord<>("orders", orderId, json));

// 2. Callback: không chặn, nhận kết quả khi có
producer.send(record, (meta, ex) -> {
    if (ex != null) log.error("gửi thất bại {}", orderId, ex);   // ghi lại, đưa vào bảng chờ gửi lại...
});

// 3. Đồng bộ: chặn tới khi có ACK, mỗi record một vòng mạng
RecordMetadata meta = producer.send(record).get();
```

Cách 3 giết thông lượng vì mỗi record phải chờ phản hồi xong mới gửi record tiếp theo, batch không bao giờ gom được quá 1 record. Lab K1 đo một `send().get()`: trung vị **1,5 ms** với `linger.ms=0`, **6,5 ms** với mặc định 5 ms, **51,4 ms** với `linger.ms=50`. Gửi tuần tự 1.000 record kiểu này với mặc định sẽ mất khoảng 6,5 giây.

Callback chạy trên **sender thread**. Code chậm trong callback làm chậm mọi lần gửi của producer đó. Từ 4.1, gọi `flush()` bên trong callback bị cấm vì có thể tự khóa chết.

<span id="how-batching-throughput-tuning"></span>

## 4. Batch: `linger.ms` và `batch.size`

Lab K1 làm rõ một điều nhiều người hiểu ngược: **khi tải dồn dập, batch tự đầy; `linger.ms` chỉ có tác dụng khi tải thưa.**

| Tình huống (1 partition, record 100 byte) | `linger.ms=0` | `linger.ms=5` (mặc định) | `linger.ms=50` |
|---|---|---|---|
| Dồn 20.000 record: byte trung bình mỗi batch | 15.278 | 16.056 | 16.056 |
| Dồn 20.000 record: số request | 149 | 141 | 141 |
| Đều 1 record/ms trong 3 giây: record mỗi request | **1,0** | **6,0** | **50,0** |
| Đều 1 record/ms: số request | 2.991 | 505 | 64 |
| Đều 1 record/ms: thời gian record chờ trong bộ đệm | 0,0 ms | 5,0 ms | 49,9 ms |

Đọc bảng:

- **Dồn dập:** sender không kịp gửi, record tích lại, batch đầy 16 KB trước khi hết thời gian chờ. `linger.ms` gần như không đổi gì; giới hạn là `batch.size`. Tăng `batch.size` lên 128 KB (cùng `linger.ms=50`): batch trung bình 122.224 byte, chỉ còn **22 request** thay vì 141.
- **Đều đặn, thưa:** mỗi record đến khi sender đang rảnh. Với `linger.ms=0`, mỗi record thành một request riêng. Chờ thêm vài mili giây gom được nhiều record hơn, đổi lại mỗi record trễ thêm đúng khoảng đó.

Kafka 4.0 đổi mặc định `linger.ms` từ 0 thành 5 vì lý do này: với đa số tải, batch lớn hơn làm broker đỡ việc, nên độ trễ tổng thể không tăng hoặc còn giảm ([upgrade notes 4.0](https://kafka.apache.org/44/getting-started/upgrade/)). Khi nâng client từ 3.x lên 4.x, độ trễ của một `send().get()` đơn lẻ tăng thêm khoảng 5 ms là chuyện bình thường.

Cách chọn:

| Mục tiêu | Cấu hình gợi ý | Lý do |
|---|---|---|
| Độ trễ thấp nhất cho từng sự kiện | `linger.ms=0..5`, `batch.size` mặc định | Không chờ gom |
| Thông lượng cao, chịu trễ vài chục ms | `linger.ms=10..50`, `batch.size=65536..262144`, nén `lz4` hoặc `zstd` | Batch lớn, ít request, nén tốt hơn |
| Nhiều partition, tải mỗi partition thấp | Cân nhắc giảm số partition hoặc tăng `linger.ms` | Mỗi partition có batch riêng nên batch bé |

`buffer.memory` phải đủ chứa batch của mọi partition đang gửi. Khi đầy, `send()` chặn tối đa `max.block.ms` (mặc định 60 s) rồi ném `TimeoutException`.

<span id="how-compression"></span>

## 5. Nén

Nén làm ở producer, trên **cả batch** (không phải từng record), và broker lưu nguyên dạng nén. Consumer tự giải nén. Batch càng lớn thì nén càng tốt vì có nhiều chuỗi lặp lại.

Lab K5: 50.000 record JSON đơn hàng (7,6 MB dữ liệu thô), byte lưu trên broker:

| Codec | Byte trên broker | Tỷ lệ so với `none` | Thời gian gửi |
|---|---|---|---|
| none | 8.119.834 | 100% | 93 ms |
| snappy | 1.981.820 | 24% | 163 ms |
| lz4 | 1.947.504 | 24% | 151 ms |
| gzip | 1.165.932 | 14% | 247 ms |
| zstd | 1.161.285 | 14% | 136 ms |

`none` lớn hơn dữ liệu thô (8,1 MB so với 7,6 MB) vì mỗi record và batch có header. Đọc file log bằng `kafka-dump-log` còn thấy batch zstd chứa trung bình 255 record so với 100 của `none`: khi xếp record vào batch, producer ước lượng kích thước **sau nén** để so với `batch.size`, nên một batch nén chứa được nhiều record hơn.

Chọn nhanh: `lz4` khi cần ít CPU; `zstd` khi băng thông, đĩa hoặc chi phí lưu trữ quan trọng hơn. Với dữ liệu đã nén sẵn (ảnh, file zip), nén thêm không có ích.

!!! warning "Dễ nhầm"
    Topic có thể đặt `compression.type` khác với producer. Nếu topic đặt `zstd` mà producer gửi `lz4`, broker phải giải nén rồi nén lại, tốn CPU broker. Mặc định của topic là `producer`: giữ nguyên codec của producer.

<span id="how-acks-delivery-guarantees"></span>

## 6. `acks`: khi nào producer nhận được "OK"

| `acks` | Leader trả lời khi | Mất dữ liệu khi |
|---|---|---|
| `0` | Không trả lời | Bất kỳ lỗi nào; producer không biết |
| `1` | Leader đã nối vào log của nó | Leader sập trước khi follower chép kịp |
| `all` (mặc định từ 3.0) | Mọi replica trong ISR đã có batch | Chỉ khi ISR co lại còn 1 replica rồi replica đó cũng mất |

`acks=all` chỉ an toàn thật khi đi cùng `min.insync.replicas` của topic: với replication factor 3 và `min.insync.replicas=2`, leader từ chối ghi (`NotEnoughReplicasException`) khi ISR còn dưới 2. Mặc định broker là `min.insync.replicas=1`, tức `acks=all` vẫn có thể chỉ có leader giữ dữ liệu. Chi tiết ở [Replication](../internals/replication.md).

<span id="how-retry-va-cac-timeout-lien-quan"></span>

## 7. Retry và các mốc thời gian

Producer tự gửi lại khi gặp lỗi tạm thời (`NotLeaderOrFollowerException`, timeout mạng, `NotEnoughReplicasException`). `retries` mặc định là `Integer.MAX_VALUE`: giới hạn thật là **thời gian**, không phải số lần.

```text
send() ──max.block.ms──► record vào bộ đệm ──────────── delivery.timeout.ms ─────────────────► thất bại
         (chờ metadata,      │ linger.ms │ request.timeout.ms │ retry.backoff │ request ... │
          chờ chỗ trống)
```

| Cấu hình | Mặc định 4.4 | Ý nghĩa |
|---|---|---|
| `max.block.ms` | 60.000 | Thời gian tối đa `send()` được chặn luồng gọi (chờ metadata hoặc chỗ trong bộ đệm) |
| `delivery.timeout.ms` | 120.000 | Tổng thời gian từ khi record vào bộ đệm tới khi có kết quả cuối cùng, gồm cả mọi lần retry |
| `request.timeout.ms` | 30.000 | Thời gian chờ phản hồi cho một request |
| `retry.backoff.ms` / `retry.backoff.max.ms` | 100 / 1.000 | Khoảng chờ giữa các lần retry, tăng theo cấp số nhân tới mức trần |

Quy tắc ràng buộc: `delivery.timeout.ms` phải ≥ `linger.ms` + `request.timeout.ms`. Đặt sai một cách tường minh thì producer **không khởi tạo được** (`ConfigException`); lab gặp đúng lỗi này khi đặt `delivery.timeout.ms=30000` với `request.timeout.ms` mặc định 30.000 và `linger.ms` 5.

Lab K4: gửi tới topic không tồn tại khi broker tắt auto-create, `max.block.ms=3000`. `send()` chặn luồng gọi **3.002 ms**, rồi `Future` thất bại với `TimeoutException: Topic k4-missing-topic not present in metadata after 3000 ms`. Trong một web request, đây là 3 giây (hoặc 60 giây với mặc định) người dùng phải chờ.

!!! warning "Dễ nhầm"
    Các mốc thời gian của client được tính bằng đồng hồ hệ thống (wall clock). Trong lab, VM của Docker Desktop thỉnh thoảng chỉnh đồng hồ nhảy khoảng 1 giây; một lần đo K4 khi đó cho thấy `send()` trả về sau 2.572 ms dù thông báo vẫn ghi "after 3000 ms". Đồng hồ máy chủ bị chỉnh đột ngột có thể làm timeout đến sớm hoặc muộn.

<span id="how-idempotent-producer"></span>

## 8. Idempotence: retry mà không tạo bản sao

Không có idempotence, retry có thể tạo bản sao: leader đã ghi batch nhưng phản hồi bị mất trên mạng; producer gửi lại; leader ghi lần hai.

Producer idempotent (mặc định từ 3.0) giải quyết như sau:

1. Khi khởi tạo, producer xin broker một **producer ID** (PID) và một epoch.
2. Mỗi batch gửi tới một partition mang PID và một **sequence number** tăng dần theo partition.
3. Leader nhớ 5 batch gần nhất của mỗi PID trên mỗi partition. Gặp batch trùng sequence thì trả lời thành công mà không ghi lại; gặp sequence nhảy cóc thì báo lỗi.

Vì broker chỉ nhớ 5 batch, idempotence đòi hỏi `max.in.flight.requests.per.connection ≤ 5`, và giữ được **thứ tự** kể cả khi có tới 5 request chưa phản hồi.

**Cấu hình nào tắt idempotence?** Lab K2 tạo `ProducerConfig` với từng cấu hình và đọc giá trị cuối cùng, rồi đọc file log để xem PID:

| Cấu hình đặt vào | Kết quả |
|---|---|
| Không đặt gì | Idempotence bật, `acks=all`; PID trên log ≥ 0 (lần r5: 10; con số tùy lần chạy) |
| Chỉ `acks=1` | **Producer vẫn tạo được, idempotence âm thầm tắt**; PID trên log = **-1** |
| Chỉ `retries=0` | Producer tạo được, idempotence âm thầm tắt |
| Chỉ `max.in.flight.requests.per.connection=10` | **Bị từ chối**: `ConfigException: ... must be set to at most 5` |
| `acks=1` cùng `enable.idempotence=true` | Bị từ chối: `Must set acks to all ...` |
| `max.in.flight=10` cùng `enable.idempotence=false` | Tạo được; không còn bảo vệ thứ tự khi retry |

Quy tắc trong source (`postProcessAndValidateIdempotenceConfigs`): nếu bạn **không tự đặt** `enable.idempotence`, xung đột với `acks` hoặc `retries` chỉ làm nó tắt kèm một dòng log mức INFO; nếu bạn **đặt tường minh** `enable.idempotence=true` thì xung đột làm producer không khởi tạo được.

!!! warning "Dễ nhầm"
    Ai đó "tối ưu độ trễ" bằng cách đặt `acks=1` sẽ đồng thời tắt idempotence mà không có lỗi nào. Từ đó, retry có thể tạo bản sao và đảo thứ tự. Nếu cần đảm bảo này, hãy đặt `enable.idempotence=true` tường minh để cấu hình sai bị chặn ngay lúc khởi động.

Idempotence chỉ chống trùng **trong một phiên của một producer**. Ứng dụng khởi động lại có PID mới; nếu ứng dụng tự gửi lại một record (vì trước khi sập nó chưa biết record đã gửi được chưa) thì broker không nhận ra là trùng. Muốn chống trùng xuyên phiên, dùng transaction với `transactional.id` cố định, hoặc để consumer tự chống trùng theo khóa nghiệp vụ.

<span id="how-transactions-exactly-once-semantics"></span>

## 9. Transaction

Transaction cho phép một nhóm ghi (nhiều partition, nhiều topic, cả offset của consumer) có hiệu lực cùng nhau hoặc không có hiệu lực.

```java
props.put("transactional.id", "payment-processor-1");     // cố định qua các lần khởi động
producer.initTransactions();                               // fence producer cũ cùng id
while (true) {
    var records = consumer.poll(Duration.ofMillis(500));
    producer.beginTransaction();
    try {
        for (var r : records) producer.send(new ProducerRecord<>("ledger", r.key(), process(r.value())));
        producer.sendOffsetsToTransaction(offsets(records), consumer.groupMetadata());
        producer.commitTransaction();
    } catch (ProducerFencedException e) {
        producer.close(); throw e;                          // đã có instance mới cùng id: dừng lại
    } catch (KafkaException e) {
        producer.abortTransaction();                        // ghi và offset đều bị hủy, đọc lại từ offset cũ
    }
}
```

Cơ chế, ngắn gọn:

1. **Transaction coordinator** (một broker) giữ trạng thái transaction trong topic `__transaction_state`.
2. `initTransactions()` tăng epoch của `transactional.id`. Producer cũ còn sống với epoch nhỏ hơn bị **fence**: mọi ghi của nó bị từ chối. Đây là cách chống "zombie" sau khi một pod bị coi là chết nhưng thật ra chỉ bị treo.
3. Khi commit hoặc abort, coordinator ghi một **control marker** (COMMIT hoặc ABORT) vào mỗi partition tham gia.
4. Consumer `read_committed` chỉ đọc tới **last stable offset (LSO)**: offset đầu tiên của transaction còn đang mở. Record của transaction bị abort được lọc bỏ.

Lab K6 cho thấy cả bốn điểm:

- 3 transaction × 10 record (commit, abort, commit): `read_uncommitted` thấy 30 record, `read_committed` thấy 20; offset cuối là 33 vì 3 control marker; `kafka-dump-log` thấy đúng 3 batch có `isControl: true`.
- Một transaction **mở mà chưa kết thúc**, sau đó 5 record ghi bình thường không qua transaction: `read_uncommitted` thấy 10, `read_committed` thấy **0**, kể cả 5 record không liên quan gì tới transaction. Sau khi abort, `read_committed` thấy đủ 5 record thường.

!!! warning "Dễ nhầm"
    Một transaction treo (producer bị treo giữa chừng) chặn **mọi** consumer `read_committed` trên partition đó, không chỉ chặn record của nó, cho tới khi transaction bị abort do quá `transaction.timeout.ms` (mặc định 60 s). Đặt timeout này quá lớn là đặt độ trễ tối đa của cả pipeline.

Từ 4.0 (KIP-890), producer client 4.x tăng epoch ở **mỗi** transaction, để một request trễ của transaction trước không lọt vào transaction sau ([transaction protocol](https://kafka.apache.org/44/operations/transaction-protocol/)).

Transaction chỉ bao trùm dữ liệu trong Kafka. Nếu `process()` ở ví dụ trên ghi vào database, lần đọc lại sau một lần abort sẽ ghi database lần hai.

<span id="how-partitioning-strategies"></span>

## 10. Chọn partition

Thứ tự ưu tiên trong producer 4.4:

1. Record chỉ định `partition` tường minh: dùng partition đó.
2. Có `partitioner.class` tùy chỉnh: gọi nó.
3. Record có key (và `partitioner.ignore.keys=false`, mặc định): `murmur2(key) % số partition`.
4. Record không có key: partitioner **sticky** gom vào một partition, đủ khoảng `batch.size` byte rồi mới chuyển. Với `partitioner.adaptive.partitioning.enable=true` (mặc định), partition có hàng đợi ngắn hơn được chọn nhiều hơn, nên broker chậm nhận ít hơn.

Lab K3:

- Cùng key gửi 20 lần: 1 partition.
- Tăng partition 6 → 12: **531/1.000** key đổi partition.
- 6.000 record không key, chạy riêng K3 (lần r6): 5.779 được xác nhận, phân bổ `[905, 888, 1252, 740, 514, 1480]` theo 19 đoạn liên tiếp (trung bình 304 record mỗi đoạn); 221 record hết hạn ở partition 0. Lần chạy đầy đủ r5 cho cùng hình dạng (17 đoạn) nhưng chỉ 4.816 record được xác nhận, 1.184 hết hạn ở partition 3. Kết luận dùng được: record không key đi thành từng đoạn dài, không chia đều từng record. Con số phân bổ chỉ mang tính minh họa.

!!! warning "Dễ nhầm"
    "Không có key thì round-robin từng record" là hành vi của client cũ trước 2.4. Từ 3.3 (KIP-794) client dùng sticky thích nghi; 4.0 đã gỡ hai lớp cũ `DefaultPartitioner` và `UniformStickyPartitioner`. Ai cần chia đều tuyệt đối từng record phải tự viết partitioner, và sẽ trả giá bằng batch nhỏ.

Chọn key: dùng khóa của thực thể cần giữ thứ tự (`customerId`, `accountId`). Key có độ phân bố lệch (một khách hàng chiếm 30% sự kiện) tạo **partition nóng** mà thêm partition cũng không giải quyết được.

Ghi chú lab: trong phần không key, batch của **một** partition không được gửi đi cho tới khi hết `delivery.timeout.ms` (đặt 35 s cho phép đo này). Hiện tượng gặp ở các lần chạy đầy đủ r2, r3, r5 và ở lần chạy riêng K3 r6; một lần thử riêng trước đó (smoke6) không gặp. Chưa xác định được nguyên nhân, nên số đoạn và phân bổ ở trên chỉ tính record được xác nhận và không dùng làm bằng chứng cho tỉ lệ chia giữa các partition.

<span id="how-producer-configuration"></span>

## 11. Cấu hình tham chiếu cho production

```properties
bootstrap.servers=b1:9092,b2:9092,b3:9092
enable.idempotence=true          # đặt tường minh: cấu hình mâu thuẫn sẽ bị chặn lúc khởi động
acks=all
linger.ms=10
batch.size=65536
compression.type=zstd
delivery.timeout.ms=120000       # đặt theo thời gian bạn chấp nhận được trước khi báo lỗi cho người dùng
max.block.ms=5000                # đừng để luồng web chờ 60 s khi Kafka mất kết nối
client.id=payment-service
```

Kèm với topic: `replication.factor=3`, `min.insync.replicas=2`.

<span id="why-producer-design-choices"></span>

## 12. Vì sao thiết kế như vậy

| Quyết định | Lý do | Cái giá |
|---|---|---|
| `send()` bất đồng bộ, có bộ đệm | Ứng dụng không chờ mạng; gom được batch | Record trong bộ đệm mất khi tiến trình chết; `send()` vẫn chặn khi thiếu metadata |
| Batch theo partition | Một request mang nhiều record, nén tốt | Nhiều partition thì batch nhỏ |
| Giới hạn bằng thời gian, retry vô hạn trong khung đó | Người dùng nghĩ theo thời gian ("báo lỗi sau 2 phút"), không theo số lần | Cấu hình các timeout phải nhất quán, sai thì producer không khởi tạo |
| Idempotence bằng PID + sequence, nhớ 5 batch | Chống trùng và giữ thứ tự với chi phí nhỏ trên broker | Giới hạn 5 in-flight; không chống trùng xuyên phiên |
| Transaction bằng control marker và LSO | Không phải khóa hay sửa log; consumer tự lọc | Transaction treo chặn mọi consumer `read_committed`; mỗi transaction thêm marker |

<span id="trade-offs"></span>

## 13. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Thông lượng thấp, CPU broker cao, nhiều request nhỏ | Batch nhỏ: `linger.ms=0`, quá nhiều partition, hoặc gửi đồng bộ | Metric `records-per-request-avg`, `batch-size-avg` (lab K1: 1,0 record mỗi request với `linger.ms=0` khi tải thưa) |
| Độ trễ mỗi `send().get()` khoảng 5 ms sau khi lên client 4.x | `linger.ms` mặc định đổi từ 0 thành 5 | Đặt `linger.ms=0` nếu thật sự cần, hoặc bỏ gửi đồng bộ |
| Luồng web treo 60 s khi Kafka có sự cố | `max.block.ms` mặc định 60 s | Giảm `max.block.ms`; giám sát `bufferpool-wait-time-ns-total` |
| Bản ghi trùng hoặc đảo thứ tự sau sự cố mạng | Idempotence bị tắt do `acks=1` hoặc `retries=0` | Log INFO `Idempotence will be disabled because ...`; `kafka-dump-log` thấy `producerId: -1` |
| `ConfigException` lúc khởi động về `delivery.timeout.ms` | `delivery.timeout.ms` < `linger.ms` + `request.timeout.ms` | Sửa cho đúng ràng buộc |
| `TimeoutException: Expiring N record(s) ... since batch creation` | Không gửi được trong `delivery.timeout.ms`: broker quá tải, ISR thiếu, mạng | Metric `record-error-rate`, trạng thái ISR của partition |
| Consumer `read_committed` đứng yên | Transaction treo | `kafka-transactions.sh list` / `describe`; abort transaction treo |
| `ProducerFencedException` | Hai instance cùng `transactional.id` | Mỗi instance cần một id riêng, cố định |

<span id="real-world"></span>

## 14. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới: vì sao producer không gửi từng record ngay lập tức, và cái giá của việc chờ là gì?
2. Một service gửi 200 sự kiện mỗi giây vào một topic 1 partition, `linger.ms` mặc định. Ước lượng số record trong mỗi request.
3. Vì sao `send()` "bất đồng bộ" vẫn có thể làm treo một web request?
4. Producer idempotent chống được bản sao trong trường hợp nào, và không chống được trường hợp nào?
5. Một transaction bị treo 50 giây. Consumer `read_committed` và `read_uncommitted` mỗi bên thấy gì trong 50 giây đó?
6. **Dự đoán (chưa chạy trong lab):** producer đặt `acks=all`, topic có replication factor 3 và `min.insync.replicas=2`, hai follower cùng chết. `send()` thất bại ngay hay sau bao lâu, với exception gì?
7. **Phát biểu sai:** "Đặt `acks=1` chỉ làm giảm độ bền một chút, mọi thứ khác giữ nguyên." Sai ở đâu?
8. **Đổi một dữ kiện:** câu 2, nếu tải là 20.000 sự kiện mỗi giây thì tăng `linger.ms` lên 50 có làm request ít đi nhiều không? Nên chỉnh gì thay vào đó?

**Sai câu nào thì đọc lại:** câu 1, 2, 8 → mục 4; câu 3 → mục 7; câu 4, 7 → mục 8; câu 5 → mục 9; câu 6 → mục 6, 7.

??? note "Đáp án"
    1. Mỗi request có chi phí cố định (vòng mạng, xử lý ở broker). Gom nhiều record vào một request chia nhỏ chi phí đó. Cái giá là mỗi record chờ thêm tối đa `linger.ms`. *(Đo được: lab K1, tải thưa `linger.ms=50` gom 50 record mỗi request và mỗi record chờ 49,9 ms.)*
    2. 200 sự kiện mỗi giây là 1 sự kiện mỗi 5 ms; với `linger.ms=5`, mỗi request khoảng 1–2 record. *(Suy luận từ lab K1: tải 1 record/ms cho 6,0 record mỗi request với `linger.ms=5`.)*
    3. `send()` chặn khi chưa có metadata của topic hoặc khi bộ đệm đầy, tối đa `max.block.ms` (mặc định 60 s). *(Đo được: lab K4, chặn 3.002 ms với `max.block.ms=3000`.)*
    4. Chống được bản sao do producer tự retry trong cùng một phiên (cùng PID). Không chống được khi ứng dụng khởi động lại và tự gửi lại, vì PID mới. *(Cơ chế, theo tài liệu design và source `TransactionManager`.)*
    5. `read_uncommitted` thấy mọi record, kể cả của transaction treo. `read_committed` dừng ở LSO: không thấy gì ghi sau điểm bắt đầu transaction đó, kể cả record ghi bình thường. *(Đo được: lab K6, 10 so với 0 record.)*
    6. Leader trả `NotEnoughReplicasException` (lỗi tạm thời), producer retry cho tới hết `delivery.timeout.ms` (120 s mặc định) rồi callback nhận `TimeoutException`. Không thất bại ngay. *(Đo được kết quả cuối: lab K16 ở [Replication §5](../internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr), `acks=all` khi ISR còn 1 nhận `TimeoutException` sau `delivery.timeout.ms` (15 s trong lab). Các lần retry ở giữa là cơ chế; lab không ghi log từng lần retry.)*
    7. `acks=1` (khi không đặt tường minh `enable.idempotence`) còn âm thầm tắt idempotence, nên retry có thể tạo bản sao và đảo thứ tự. *(Đo được: lab K2, `producerId: -1` trên log.)*
    8. Không nhiều: ở tải đó batch đã đầy `batch.size` trước khi hết thời gian chờ. Nên tăng `batch.size` và bật nén. *(Đo được: lab K1, tải dồn dập cho 141 request ở cả `linger.ms=5` và `50`; `batch.size=128 KB` còn 22 request.)*

**Sau khi đối chiếu:** nếu sai câu 7, hãy mở lại bảng K2 ở mục 8 và đọc kỹ cột "Kết quả".

## 15. Thử trên máy

```bash
python docs/kafka/labs/run_lab.py --run --only K1,K2,K4,K5,K6 --output artifacts/runs/<run-id>
```

Code của các thí nghiệm nằm trong `docs/kafka/labs/kafkaapp/src/main/java/lab/KafkaLab.java`. Thử đổi `batch.size`, `compression.type` hoặc thời gian `Thread.sleep` của phần "steady" rồi so sánh metric `records-per-request-avg`.

!!! note "Kafka 3.x khác gì"
    - `linger.ms` mặc định 0 ở 3.x, 5 từ 4.0.
    - `enable.idempotence=true` và `acks=all` là mặc định từ 3.0; client 2.x mặc định `acks=1` và không idempotent.
    - Partitioner sticky thích nghi từ 3.3; `DefaultPartitioner`, `UniformStickyPartitioner` bị gỡ ở 4.0.
    - `retry.backoff.max.ms` (backoff tăng dần) có từ 3.7.
    - Epoch tăng sau mỗi transaction (KIP-890) chỉ có với broker và client 4.0+.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Consumer](consumers.md): phía bên kia của transaction (`read_committed`) và commit offset.
- [Replication](../internals/replication.md): ISR, high watermark và vì sao `min.insync.replicas` quan trọng với `acks=all`.

<span id="tai-lieu-apache-kafka-chinh-thuc"></span>

**Tài liệu chính thức:** [producer configs](https://kafka.apache.org/44/configuration/producer-configs/), [message format](https://kafka.apache.org/44/implementation/message-format/), [KIP-890](https://cwiki.apache.org/confluence/x/B40ODg), [KIP-794](https://cwiki.apache.org/confluence/display/KAFKA/KIP-794%3A+Strictly+Uniform+Sticky+Partitioner).
