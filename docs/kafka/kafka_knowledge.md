---
title: "Tổng Hợp Kiến Thức Apache Kafka – Thực Chiến"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0 (image apache/kafka:4.4.0, client 4.4.0) làm chuẩn, mỗi bài có khung \"Kafka 3.x khác gì\" hoặc khung phiên bản tương đương; Debezium 3.8.0, Confluent Platform 8.4.1 cho Schema Registry và ksqlDB; số đo từ lab K1–K41 của topic"
source_count: 7
---
# Tổng Hợp Kiến Thức Apache Kafka – Thực Chiến

> Thuật ngữ: [Glossary](glossary.md) · Lộ trình: [Roadmap](roadmap.md) · Bắt đầu: [Architecture](fundamentals/architecture.md) · Luyện ra quyết định: [Tình huống suy luận](kafka_reasoning_cases.md)

**Bài này dành cho ai:** người mới vào topic Kafka của repo này, hoặc người đã dùng Kafka nhưng muốn một bức tranh có hệ thống về những gì xảy ra bên dưới `send()` và `poll()`, để ra quyết định kỹ thuật: chọn key và số partition, đặt `acks` và `min.insync.replicas`, chọn chỗ commit offset, biết khi nào cần transaction, Connect, Streams hay chỉ một consumer bình thường.

**Học xong bạn làm được:**

1. Lần theo một sự kiện từ producer qua broker tới consumer, và chỉ ra ở mỗi chặng dữ liệu có thể mất hay lặp ra sao, thuộc bài nào.
2. Kể mười điều quan trọng nhất về Kafka, mỗi điều kèm một số đo lab.
3. Biết lên Kafka 4.4 từ 3.x được gì, phải kiểm gì.

**Nguồn:** [Kafka 4.4 design](https://kafka.apache.org/44/design/design/), [upgrade notes 4.0–4.4](https://kafka.apache.org/44/getting-started/upgrade/), [KRaft](https://kafka.apache.org/44/operations/kraft/), [consumer rebalance protocol](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/), [broker configs 4.4](https://kafka.apache.org/44/configuration/broker-configs/), [producer configs 4.4](https://kafka.apache.org/44/configuration/producer-configs/), cùng các lần chạy lab ghi ở [roadmap §4](roadmap.md#4-lab-va-so-o).

<span id="tong-quan"></span>

## 1. Kafka chạy thế nào: lần theo một sự kiện

**Apache Kafka** là một **log phân tán**: một quyển sổ chỉ viết thêm vào cuối, chia thành nhiều phần (partition), mỗi phần có bản sao trên vài máy (broker). Producer viết thêm vào sổ; consumer đọc theo số thứ tự (offset) và tự nhớ mình đã đọc tới đâu. Sổ không bị xóa khi có người đọc: nhiều nhóm đọc độc lập, đọc lại được, và sổ chỉ được dọn theo thời gian, dung lượng hoặc theo key.

Phép so sánh dễ nhớ: một hàng đợi kiểu RabbitMQ giống hộp thư, thư lấy ra là hết; Kafka giống sổ nhật ký của tòa nhà, ai cũng đọc được, mỗi người kẹp một tờ đánh dấu riêng (offset), và sổ chỉ bị cắt bớt những trang quá cũ.

Theo một sự kiện "đơn hàng 42 đã thanh toán" đi qua hệ thống:

| Chặng | Chuyện gì xảy ra | Có thể sai thế nào | Số đo | Bài |
|---|---|---|---|---|
| 1. `send()` | Producer tuần tự hóa, chọn partition theo key, đưa vào batch trong bộ nhớ | "Bất đồng bộ" vẫn chặn luồng gọi khi chưa có metadata | Chặn đúng `max.block.ms`: 3.002 ms với giá trị 3.000 (K4) | [Producer §7](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian) |
| 2. Batch | Gom record cùng partition, chờ tối đa `linger.ms` (mặc định 5 ms từ 4.0) | Tải thưa: mỗi request chỉ 1 record | `send().get()` trung vị 1,5 / 6,5 / 51,4 ms với `linger.ms` 0 / 5 / 50 (K1) | [Producer §4](fundamentals/producers.md#4-batch-lingerms-va-batchsize) |
| 3. Leader ghi | Broker leader của partition nối batch vào segment, vào page cache, chưa `fsync` | Mất điện cả cụm cùng lúc thì mất phần chưa xuống đĩa | Index thưa: 1.024 record chỉ cần 63 entry (K13) | [Storage §4](internals/storage.md#4-uong-ghi-page-cache-khong-fsync-va-chuyen-gi-xay-ra-khi-mat-ien) |
| 4. Nhân bản | Follower kéo dữ liệu; high watermark tiến khi đủ ISR | ISR nhỏ hơn `min.insync.replicas`: `acks=all` lỗi, `acks=1` được nhận nhưng bị ẩn | 220 record trên đĩa, consumer chỉ thấy 200 (K16) | [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr) |
| 5. ACK | Producer nhận "OK" theo `acks` | Leader chết: producer có thể đứng tới cỡ `request.timeout.ms` | Producer đứng 30,3 s khi leader bị kill; 0,07 s khi dừng sạch (K18) | [Replication §6](internals/replication.md#6-bau-leader-khi-leader-chet) |
| 6. `poll()` | Consumer trong group nhận partition, đọc tới high watermark | Nhóm mới mặc định bắt đầu từ cuối | Nhóm mới đọc 0/100 record có sẵn (K11) | [Consumer §5](fundamentals/consumers.md#5-bat-au-oc-tu-au-autooffsetreset-va-seek) |
| 7. Xử lý và commit | Consumer ghi offset vào `__consumer_offsets` | Commit trước xử lý thì mất, sau thì lặp | Sập trước auto-commit: 100 record xử lý lại (K7) | [Consumer §4](fundamentals/consumers.md#4-commit-offset-at-o-au-thi-mat-o-au-thi-lap) |
| 8. Dọn sổ | Retention xóa cả segment; compaction giữ giá trị cuối của mỗi key | Retention theo dung lượng giữ nhiều hơn ngưỡng | Giới hạn 1 MB giữ 1.964.301 byte (K14) | [Storage §5](internals/storage.md#5-retention-xoa-ca-segment-va-xoa-luc-nao) |

Bức tranh này lặp lại ở mọi tầng phía trên: Kafka Connect là producer và consumer có quản lý offset; Kafka Streams là consumer có state và transaction; ksqlDB là Kafka Streams viết bằng SQL. Hiểu tám chặng trên thì các công cụ kia chỉ là cách sắp xếp lại.

<span id="danh-sach-sub-topics"></span>

## 2. Bản đồ topic

Mỗi bài ghim Kafka 4.4.0, có số đo lab và phần tự giải thích kiểu Feynman. Thứ tự đọc và câu tự kiểm ở [roadmap](roadmap.md#1-uong-hoc).

| Bài | Trả lời câu hỏi | Lab |
|---|---|---|
| [Architecture](fundamentals/architecture.md) | Topic, partition, offset, broker, controller là gì; một record đi qua những đâu | K3, K6, K7, K10 |
| [Producer](fundamentals/producers.md) | Batch, nén, `acks`, retry, idempotence, transaction hoạt động thế nào | K1–K6 |
| [Consumer](fundamentals/consumers.md) | Group, poll loop, commit offset, rebalance, `read_committed` | K6–K12 |
| [Storage](internals/storage.md) | Segment, index thưa, retention, compaction, tiered storage | K13–K15 |
| [Replication](internals/replication.md) | ISR, high watermark, `min.insync.replicas`, bầu leader, ELR, unclean election | K16–K19, K23 |
| [Cluster operations](operations/cluster_operations.md) | Reassignment, preferred leader, quota, rack, rolling upgrade, nhiều cụm | K20–K23 |
| [Kafka Connect](streams/connect.md) | Worker, task, source offset, DLQ, Debezium trên Postgres | K24–K27 |
| [Kafka Streams](streams/kafka_streams.md) | Topology, state store, window, join, at-least-once và exactly-once | K28–K32 |
| [Schema Registry](ecosystem/schema_registry.md) | Wire format, tương thích schema, xóa schema | K33–K35 |
| [ksqlDB](ecosystem/ksqldb.md) | Stream và table bằng SQL, push và pull query, vị trí hiện nay so với Flink | K36, K37 |
| [Production](operations/production.md) | OS và JVM, cấu hình động, giám sát, TLS/SASL/ACL, DR | K38–K41 |
| [Event-driven architecture](patterns/event_driven_architecture.md) | Thiết kế topic và key, ba kiểu sự kiện, outbox, saga, retry/DLQ | Dẫn chiếu K3, K6, K7, K15, K25–K41 |
| [Tình huống suy luận](kafka_reasoning_cases.md) | Từ triệu chứng production tới quyết định có điều kiện | Dẫn chiếu K1–K41 |
| [Messaging & Kafka observability](../prometheus_grafana/observability/messaging_kafka_observability.md) | Nối lag, freshness, tracing với kết quả nghiệp vụ (topic Prometheus/Grafana) | Không thuộc lab của topic này |

## 3. Mười điều quan trọng nhất, mỗi điều một số đo

1. **Key quyết định thứ tự, và tăng partition làm key đổi chỗ.** Cùng key thì cùng partition, nên giữ thứ tự. Tăng 6 lên 12 partition: **531/1.000** key chuyển sang partition khác (K3). Chọn số partition một lần cho đủ dùng. [Architecture §7](fundamentals/architecture.md#7-chon-so-partition-va-phan-tai)
2. **Một key nóng biến cả nhóm consumer thành một consumer.** Key chiếm 50% lưu lượng: một partition nhận 65.257/120.001 record, nhóm 3 consumer mất 19,5 s thay vì 14,4 s, hai consumer ngồi không từ giây thứ 7 (K41). [EDA §4.1](patterns/event_driven_architecture.md#41-key-quyet-inh-partition-partition-quyet-inh-thu-tu)
3. **`acks=1` âm thầm tắt idempotence** khi bạn không đặt tường minh `enable.idempotence`: file log ghi `producerId: -1` (K2). Retry khi đó có thể tạo bản sao và đảo thứ tự. [Producer §8](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao)
4. **Chỗ đặt commit quyết định mất hay lặp.** Xử lý xong mới commit: sập giữa chừng thì xử lý lại cả batch (100 record trong K7). Commit trước: 100 record đó không bao giờ được xử lý. Exactly-once ở hệ ngoài Kafka nghĩa là consumer idempotent. [Consumer §4](fundamentals/consumers.md#4-commit-offset-at-o-au-thi-mat-o-au-thi-lap)
5. **Một transaction treo chặn mọi consumer `read_committed`,** kể cả record ghi thường không qua transaction: 10 record với `read_uncommitted`, 0 với `read_committed` (K6). [Producer §9](fundamentals/producers.md#9-transaction)
6. **`min.insync.replicas` chỉ bảo vệ khi producer dùng `acks=all`.** RF 3, min ISR 2, còn một broker: `acks=all` lỗi sau `delivery.timeout.ms`; `acks=1` được nhận nhưng consumer không thấy (220 trên đĩa, 200 đọc được) cho tới khi follower quay lại (K16). [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr)
7. **Leader chết thì producer đứng lâu hơn thời gian bầu leader.** Leader mới sau 9,7 s nhưng producer đứng 30,3 s, khớp với `request.timeout.ms` (30 s); dừng sạch thì leader chuyển trong 0,07 s (K18). Rolling restart phải dùng dừng sạch. [Replication §6](internals/replication.md#6-bau-leader-khi-leader-chet)
8. **Unclean election đổi dữ liệu đã ACK lấy khả năng phục vụ.** Bật nó và bầu replica tụt hậu: mất 50 record đã được `acks=all` xác nhận, record mới dùng lại đúng các offset đó (K19). [Replication §7](internals/replication.md#7-unclean-leader-election-oi-du-lieu-lay-kha-nang-phuc-vu)
9. **Connect và Streams mặc định là at-least-once, và con số trùng lặp có thể rất lớn.** Worker Connect bị kill giữa chừng gửi lại 3.491.845 record với cấu hình mặc định, 0 với exactly-once source (K25). Kafka Streams sập giữa chừng: 11.820 bản trùng ở topic đầu ra, dù bộ đếm trong state vẫn đúng 20.000 (K29). [Connect §4](streams/connect.md#4-source-offset-vi-sao-connect-gui-trung), [Streams §9](streams/kafka_streams.md#9-at-least-once-va-exactly-once)
10. **Hệ thống quanh Kafka cũng giữ tài nguyên.** Connector Debezium dừng làm Postgres giữ **103 MB WAL** sau 300.000 insert, và slot chỉ nhích khi bảng có thay đổi mới (K27). Bật phân quyền thì mặc định là từ chối: user đã đăng nhập nhưng chưa có ACL bị `TopicAuthorizationException`, consumer còn cần quyền `Read` trên group (K38). [Connect §9.4](streams/connect.md#94-replication-slot-giu-wal-cho-toi-khi-connector-xac-nhan), [Production §6.3](operations/production.md#63-acl-mac-inh-la-tu-choi)

## 4. Lên Kafka 4.4 từ 3.x: được gì, phải kiểm gì

| Thay đổi | Từ bản | Phải kiểm gì | Bài |
|---|---|---|---|
| ZooKeeper bị gỡ, chỉ còn KRaft | 4.0 | Cụm ZooKeeper phải migrate sang KRaft trên 3.9 trước khi lên 4.x | [Architecture §3.4](fundamentals/architecture.md#34-kraft-thay-zookeeper), [Cluster operations §10](operations/cluster_operations.md#10-rolling-restart-va-rolling-upgrade) |
| Broker cần Java 17 (client vẫn chạy Java 11) | 4.0 | Image và JVM của broker, worker Connect | [Production §2](operations/production.md#2-may-chu-ia-page-cache-jvm) |
| `linger.ms` mặc định 5 thay vì 0 | 4.0 | Độ trễ `send().get()` tăng khoảng 5 ms ở tải thưa | [Producer §4](fundamentals/producers.md#4-batch-lingerms-va-batchsize) |
| `DefaultPartitioner`, `UniformStickyPartitioner` bị gỡ | 4.0 | Code cấu hình `partitioner.class` tường minh | [Producer §10](fundamentals/producers.md#10-chon-partition) |
| Giao thức consumer mới (KIP-848) GA | 4.0 | Không còn dùng `session.timeout.ms`, `heartbeat.interval.ms`, assignor phía client; rebalance theo nhịp heartbeat của broker | [Consumer §6.3](fundamentals/consumers.md#63-giao-thuc-consumer-kip-848) |
| Strict min ISR: high watermark không tiến khi ISR < min ISR | 3.7 | Dữ liệu `acks=1` có thể bị ẩn khi ISR co lại | [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr) |
| ELR bật mặc định cho cụm mới | 4.1 | Đọc cột `Elr`, `LastKnownElr` trong `kafka-topics --describe` | [Replication §6.1](internals/replication.md#61-eligible-leader-replicas-elr) |
| `segment.bytes` tối thiểu 1 MB; timestamp tương lai quá 1 giờ bị từ chối | 4.0 | Cấu hình test dùng segment rất nhỏ; producer có đồng hồ lệch | [Storage §5.3](internals/storage.md#53-timestamp-tuong-lai-chan-retention) |
| `exactly_once` v1 và `exactly_once_beta` bị gỡ trong Kafka Streams | 4.0 | Chuyển sang `exactly_once_v2` | [Streams §9](streams/kafka_streams.md#9-at-least-once-va-exactly-once) |
| Share group (nhiều consumer đọc chung một partition) | preview 4.1, production 4.2 | Chỉ hợp khi từng record độc lập, không cần thứ tự | [Consumer](fundamentals/consumers.md#63-giao-thuc-consumer-kip-848), [EDA](patterns/event_driven_architecture.md#2-khi-nao-dung-khi-nao-khong) |

Lên 4.4 được hỗ trợ từ 3.3.x trở lên ([upgrade notes](https://kafka.apache.org/44/getting-started/upgrade/)).

## 5. Khi nào Kafka là lựa chọn tốt

**Hợp:** nhiều hệ thống cần cùng một luồng sự kiện; cần đọc lại lịch sử (dựng lại read model, sửa bug rồi xử lý lại); cần thông lượng cao và thứ tự theo key; đồng bộ database sang nơi khác qua CDC; xử lý luồng có state.

**Không hợp, hoặc cần cân nhắc:**

- Gọi đồng bộ cần trả lời ngay (request/response): dùng HTTP hoặc gRPC.
- Hàng đợi công việc mà mỗi việc độc lập, cần xác nhận từng việc, thử lại riêng từng việc: hàng đợi truyền thống hoặc share group (4.2+) hợp hơn consumer group.
- Ít dữ liệu, một bên ghi một bên đọc: chi phí vận hành một cụm Kafka (3 broker, controller, giám sát, ACL) lớn hơn lợi ích.
- Cần truy vấn tùy ý trên dữ liệu: Kafka không phải database. Đưa dữ liệu sang nơi truy vấn được (ClickHouse, Postgres, Elasticsearch).

Chi tiết và bảng so với RabbitMQ và với bảng outbox trong database ở [Architecture §8](fundamentals/architecture.md#8-kafka-so-voi-cac-lua-chon-khac); khi nào dùng event-driven ở [EDA §2](patterns/event_driven_architecture.md#2-khi-nao-dung-khi-nao-khong).

<span id="learning-path"></span>
<span id="1-nen-tang"></span>
<span id="2-o-ben-va-tich-hop"></span>
<span id="3-xu-ly-luong-va-thiet-ke-he-thong"></span>
<span id="4-production-va-day-2"></span>

## 6. Lộ trình học

Đọc theo bốn chặng; bảng câu tự kiểm từng mốc ở [roadmap §1](roadmap.md#1-uong-hoc).

1. **Nền tảng:** [Architecture](fundamentals/architecture.md) → [Producer](fundamentals/producers.md) → [Consumer](fundamentals/consumers.md). Hiểu partition, offset, group, `acks`, commit trước khi chỉnh bất kỳ cấu hình nào.
2. **Độ bền:** [Storage](internals/storage.md) → [Replication](internals/replication.md) → [Cluster operations](operations/cluster_operations.md). Giải thích được dữ liệu nằm ở đâu, nhân bản thế nào, mất trong trường hợp nào.
3. **Tích hợp và xử lý luồng:** [Kafka Connect](streams/connect.md) → [Schema Registry](ecosystem/schema_registry.md) → [Kafka Streams](streams/kafka_streams.md) → [ksqlDB](ecosystem/ksqldb.md).
4. **Thiết kế và vận hành:** [Event-driven architecture](patterns/event_driven_architecture.md) → [Production](operations/production.md) → [Tình huống suy luận](kafka_reasoning_cases.md).

Luồng ứng dụng cụ thể nối nhiều topic: [SQL Server → CDC/Debezium → Kafka → Flink → ClickHouse](../data_pipeline/roadmap.md).

<span id="chon-bai-theo-van-e-thuc-te"></span>

## 7. Chọn bài theo vấn đề thực tế

| Khi gặp | Nguyên nhân hay gặp | Đọc trước |
|---|---|---|
| Bản ghi trùng, mất thứ tự, producer timeout | Idempotence bị tắt, retry, `delivery.timeout.ms` | [Producer §7–§8](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian) |
| Lag tăng, rebalance liên tục | Xử lý quá `max.poll.interval.ms`, eager rebalance, key nóng | [Consumer §6–§7](fundamentals/consumers.md#6-rebalance), [EDA §4](patterns/event_driven_architecture.md#4-key-va-partition-quyet-inh-kho-sua-nhat) |
| Đĩa đầy, retention hay compaction khó hiểu | Retention xóa cả segment, timestamp tương lai, cleaner thiếu bộ nhớ | [Storage §5–§8](internals/storage.md#5-retention-xoa-ca-segment-va-xoa-luc-nao) |
| ISR co lại, partition offline, broker chết | `min.insync.replicas`, bầu leader, unclean | [Replication §12](internals/replication.md#12-cac-kich-ban-hong) |
| Chuyển replica, nâng cấp, thêm hoặc gỡ broker | Throttle, preferred leader, rolling restart | [Cluster operations](operations/cluster_operations.md) |
| Đồng bộ database sang Kafka | Source offset, slot WAL, snapshot | [Connect §8–§9](streams/connect.md#8-jdbc-polling-va-cdc-hai-cach-oc-database) |
| Đổi schema làm consumer lỗi | Chế độ tương thích, xóa schema | [Schema Registry §6](ecosystem/schema_registry.md#6-tuong-thich-ai-oc-du-lieu-cua-ai) |
| Aggregate, join, cửa sổ thời gian cho kết quả lạ | Stream time, grace, co-partitioning | [Kafka Streams §7–§8](streams/kafka_streams.md#7-thoi-gian-event-time-stream-time-grace) |
| Ghi database rồi gửi sự kiện, saga, retry/DLQ | Dual write, consumer không idempotent | [EDA §6–§7](patterns/event_driven_architecture.md#6-giao-nhan-va-consumer-idempotent) |
| Lỗi xác thực, phân quyền, record quá lớn | ACL mặc định từ chối, chuỗi giới hạn kích thước | [Production §3.2, §6](operations/production.md#32-mot-record-lon-phai-qua-bon-cua) |

## 8. Tự giải thích theo Feynman

1. Giải thích cho người chưa biết Kafka: vì sao Kafka không xóa tin sau khi consumer đọc, và điều đó cho phép làm gì mà hàng đợi truyền thống không làm được?
2. Một dịch vụ cần thứ tự sự kiện của từng khách hàng. Key nên là gì? Điều gì xảy ra với thứ tự nếu sau này tăng số partition?
3. Producer dùng `acks=all`, topic RF 3, `min.insync.replicas=1`. Dữ liệu đã được ACK có thể mất trong kịch bản nào?
4. Consumer xử lý xong rồi mới commit, nhưng vẫn có đơn hàng bị trừ tiền hai lần. Vì sao, và sửa ở đâu?
5. Vì sao `send()` là bất đồng bộ nhưng vẫn có thể chặn một web request vài giây?
6. **Dự đoán (chưa chạy trong lab):** một consumer group 4 consumer đọc topic 8 partition, key đều. Bạn thêm consumer thứ 5 với giao thức classic, assignor cooperative. Có bao nhiêu partition đổi chủ, và consumer nào ngừng xử lý trong lúc rebalance?
7. **Phát biểu sai:** "Bật exactly-once trong Kafka thì mỗi sự kiện chỉ được ghi vào database đích đúng một lần." Sai ở đâu?
8. **Đổi một dữ kiện:** ở câu 3, đổi `min.insync.replicas` thành 2 và giữ `acks=all`. Kịch bản mất dữ liệu đó còn không, và cái giá là gì?

**Sai câu nào thì đọc lại:** câu 1, 2 → [Architecture](fundamentals/architecture.md); câu 3, 8 → [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr); câu 4, 7 → [Consumer §4](fundamentals/consumers.md#4-commit-offset-at-o-au-thi-mat-o-au-thi-lap) và [EDA §6.1](patterns/event_driven_architecture.md#61-consumer-idempotent); câu 5 → [Producer §7](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian); câu 6 → [Consumer §6](fundamentals/consumers.md#6-rebalance).

??? note "Đáp án"

    1. Tin là một dòng trong log, consumer chỉ giữ offset của riêng mình, nên đọc không làm thay đổi log. Nhờ đó nhiều nhóm đọc độc lập cùng một luồng, và đọc lại được lịch sử: dựng lại read model, xử lý lại sau khi sửa bug. Log chỉ bị dọn theo retention hoặc compaction. *(Cơ chế: [Architecture §3.1](fundamentals/architecture.md#31-topic-partition-offset).)*
    2. Key là mã khách hàng: cùng key thì cùng partition, và thứ tự chỉ được đảm bảo trong một partition. Tăng số partition làm khoảng một nửa số key đổi partition; record mới của khách có thể được đọc trước record cũ còn ở partition cũ. *(Đo được: K3, 531/1.000 key đổi chỗ khi 6 lên 12.)*
    3. Với min ISR 1, ISR có thể co còn mỗi leader mà ghi vẫn được ACK. Leader đó chết trước khi follower kịp chép thì dữ liệu đã ACK mất, hoặc nằm trên replica không được bầu lại; nếu bật unclean election thì mất chắc chắn. *(Suy luận từ cơ chế; K19 đo trường hợp unclean: mất 50 record đã ACK.)*
    4. Consumer sập sau khi trừ tiền nhưng trước khi commit, nên batch đó được giao lại; hoặc rebalance thu hồi partition giữa chừng. Commit sau xử lý là at-least-once. Sửa ở phía xử lý: ghi nhận mã sự kiện đã xử lý trong cùng transaction với việc trừ tiền (consumer idempotent). *(Đo được: K7, 100 record xử lý lại; cách sửa ở EDA §6.1.)*
    5. `send()` cần metadata của topic để chọn partition, và cần chỗ trống trong bộ đệm của producer. Thiếu một trong hai, nó chặn luồng gọi tới `max.block.ms` (mặc định 60 s). *(Đo được: K4, chặn 3.002 ms với `max.block.ms=3000`.)*
    6. Chia 8 partition cho 5 consumer là 2, 2, 2, 1, 1, nên chỉ cần **1** partition đổi chủ: một consumer đang giữ 2 nhường 1 cho consumer mới. Assignor cooperative sticky nhắm đúng mức di chuyển tối thiểu đó. Chỉ partition bị chuyển ngừng xử lý (từ lúc chủ cũ trả ở vòng rebalance thứ nhất tới lúc chủ mới nhận ở vòng thứ hai); 7 partition còn lại chạy tiếp. *(Dự đoán từ cơ chế; K9 đo trường hợp 1 lên 2 consumer với 6 partition: cooperative trả 3/6, eager trả 6/6.)*
    7. Exactly-once của Kafka bao phủ "đọc từ Kafka, xử lý, ghi vào Kafka" trong một transaction. Ghi ra database ngoài không nằm trong transaction đó, nên vẫn có thể ghi hai lần khi consumer sập giữa chừng. Muốn đúng một lần ở database thì consumer phải idempotent, hoặc ghi offset cùng transaction với dữ liệu. *(Cơ chế: [Producer §9](fundamentals/producers.md#9-transaction), [EDA §6](patterns/event_driven_architecture.md#6-giao-nhan-va-consumer-idempotent).)*
    8. Không còn: khi ISR chỉ còn leader, `acks=all` bị từ chối thay vì được ACK, nên không có dữ liệu đã ACK nằm trên một bản duy nhất. Cái giá là ghi thất bại khi hai trong ba broker không theo kịp: đổi khả năng ghi lấy độ bền. *(Đo được: K16, `acks=all` lỗi `TimeoutException` khi ISR còn 1.)*

**Sau khi đối chiếu:** nếu sai câu 3 hoặc 8, chạy lại K16 và K19 rồi tự giải thích từng dòng kết quả; nếu sai câu 7, đọc bảng "mắt xích nào gửi trùng bao nhiêu" ở [EDA §6](patterns/event_driven_architecture.md#6-giao-nhan-va-consumer-idempotent).

## 9. Thử trên máy của bạn

Cần Docker (khoảng 4 GB RAM trống) và Python 3. Mỗi runner tự dựng cụm trong container, chạy thí nghiệm, lưu kết quả vào thư mục `--output` rồi dọn container:

```bash
# Producer và consumer (K1–K12): một broker
python docs/kafka/labs/run_lab.py --run --only K3,K7,K11 --output artifacts/runs/<run-id>
# Storage, replication, vận hành cụm (K13–K23): 1 controller + 3 broker
python docs/kafka/labs/run_cluster_lab.py --run --only K16,K18 --output artifacts/runs/<run-id>
# Connect, Debezium, Streams, Schema Registry, ksqlDB (K24–K37)
python docs/kafka/labs/run_eco_lab.py --run --only K25,K29 --output artifacts/runs/<run-id>
# Bảo mật, cấu hình động, record lớn, key nóng (K38–K41)
python docs/kafka/labs/run_ops_lab.py --run --output artifacts/runs/<run-id>
```

Bỏ `--run` để xem kế hoạch mà không chạy gì. Danh sách lần chạy chính thức và lần chạy lỗi được giữ lại ở [roadmap §4](roadmap.md#4-lab-va-so-o).

## Học tiếp

- Bắt đầu từ [Architecture](fundamentals/architecture.md), đọc theo [roadmap](roadmap.md#1-uong-hoc).
- Tra thuật ngữ ở [Glossary](glossary.md).
- Đọc xong chặng 4: luyện [tình huống suy luận](kafka_reasoning_cases.md).
- Kafka trong Spring Boot (KafkaTemplate, listener container, retry, DLT): [Spring Boot Messaging](../springboot/springboot_messaging.md); client Java thuần: [Java messaging](../java/core/messaging.md).
