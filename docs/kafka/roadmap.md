---
title: "Kafka Knowledge Roadmap"
topic: kafka
level: mixed
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0 (KRaft), client 4.4.0 trên Java 21; Debezium 3.8.0, Confluent Platform 8.4.1 (Schema Registry, ksqlDB); mỗi bài có khung Kafka 3.x khác gì (Schema Registry và ksqlDB có khung phiên bản tương đương); số đo lab K1–K41"
source_count: 1
---
# Kafka Knowledge Roadmap

> Thuật ngữ: [Glossary](glossary.md) · Tổng quan: [Tổng hợp kiến thức](kafka_knowledge.md) · Luyện ra quyết định: [Tình huống suy luận](kafka_reasoning_cases.md)

Trang này có ba phần: **đường học** (đọc theo thứ tự nào, tự kiểm thế nào), **trạng thái từng bài** của topic, và **bằng chứng** (lab, review) ở cuối cho người bảo trì.

<span id="bo-sung-2026-06-lap-gap-chuyen-gia-4-cum"></span>
<span id="observability-chuyen-sau"></span>
<span id="learning-path"></span>

## 1. Đường học

Mỗi bài ghim Apache Kafka 4.4.0 (KRaft), có số đo lab và phần tự giải thích kiểu Feynman. Trả lời được câu tự kiểm thì qua mốc. Không cần kiến thức Kafka trước; nên biết dùng Docker và đọc được Java cơ bản (client trong lab viết bằng Java).

**Chặng 1: producer, broker, consumer.**

| Mốc | Bài | Tự kiểm: trả lời được thì qua |
|---|---|---|
| 1 | [Architecture](fundamentals/architecture.md) | Tăng từ 6 lên 12 partition thì khoảng bao nhiêu key đổi partition, và vì sao record mới của một khách có thể được đọc trước record cũ? |
| 2 | [Producer](fundamentals/producers.md) | Cấu hình nào âm thầm tắt idempotence? Vì sao `linger.ms` gần như không đổi gì khi tải dồn dập? |
| 3 | [Consumer](fundamentals/consumers.md) | Commit đặt ở đâu thì mất, ở đâu thì lặp? Vì sao một nhóm consumer mới không đọc được dữ liệu đã có? |

**Chặng 2: dữ liệu nằm ở đâu, sống sót thế nào.**

| Mốc | Bài | Tự kiểm |
|---|---|---|
| 4 | [Storage](internals/storage.md) | Vì sao giới hạn `retention.bytes` 1 MB vẫn giữ gần 2 MB? Active segment có bị retention theo thời gian xóa không? |
| 5 | [Replication](internals/replication.md) | RF 3, `min.insync.replicas=2`, chỉ còn một broker sống: `acks=all` và `acks=1` khác nhau thế nào, và consumer thấy gì? |
| 6 | [Cluster operations](operations/cluster_operations.md) | Vì sao throttle của reassignment vẫn còn trên broker sau khi chuyển xong? Quota `producer_byte_rate` tính theo broker hay theo cụm? |

**Chặng 3: tích hợp và xử lý luồng.**

| Mốc | Bài | Tự kiểm |
|---|---|---|
| 7 | [Kafka Connect](streams/connect.md) | Worker chết giữa hai lần flush offset thì gửi lại những gì? Vì sao connector Debezium dừng lại làm Postgres tốn đĩa? |
| 8 | [Schema Registry](ecosystem/schema_registry.md) | `BACKWARD` cho phép thay đổi nào, và vì sao cần `BACKWARD_TRANSITIVE`? Hard delete một schema còn dữ liệu dùng thì consumer gặp gì? |
| 9 | [Kafka Streams](streams/kafka_streams.md) | Vì sao thêm một bước `filter` có thể làm aggregation bắt đầu lại từ 0? Kết quả `suppress` của cửa sổ cuối cùng khi nào mới ra? |
| 10 | [ksqlDB](ecosystem/ksqldb.md) | Query mới mặc định đọc từ đâu? Khi nào chọn ksqlDB, Kafka Streams hay Flink? |

**Chặng 4: thiết kế và vận hành.**

| Mốc | Bài | Tự kiểm |
|---|---|---|
| 11 | [Event-driven architecture](patterns/event_driven_architecture.md) | Chọn key thế nào để giữ thứ tự theo đơn hàng mà không tạo key nóng? Outbox giải quyết vấn đề gì, và vẫn gửi trùng ở đâu? |
| 12 | [Production](operations/production.md) | Sửa `server.properties` rồi restart mà giá trị không đổi: vì sao? Consumer có quyền đọc topic vẫn bị từ chối: thiếu quyền gì? |
| 13 | [Tình huống suy luận](kafka_reasoning_cases.md) | Tự giải bốn tình huống A–D trước khi mở phần đối chiếu, đạt các tiêu chí tự đánh giá |

Bức tranh chung và mười điều quan trọng nhất ở [Tổng hợp kiến thức](kafka_knowledge.md). Luồng ứng dụng nối nhiều topic: [SQL Server → CDC/Debezium → Kafka → Flink → ClickHouse](../data_pipeline/roadmap.md). Kafka trong Spring Boot: [Spring Boot Messaging](../springboot/springboot_messaging.md).

## 2. Ma trận kiến thức

Theo [khung chung](../learning_framework.md), mỗi topic phải trả lời 16 câu hỏi I01–I16. Trạng thái theo các mức của khung; "đã chạy" là phép kiểm tra lab có kết quả lưu trong `artifacts/runs`:

| Mục | Bài chịu trách nhiệm | Bằng chứng | Trạng thái | Khoảng trống còn lại |
|---|---|---|---|---|
| I01 bài toán và ranh giới | [Architecture §1](fundamentals/architecture.md#1-kafka-giai-quyet-bai-toan-gi), [§8](fundamentals/architecture.md#8-kafka-so-voi-cac-lua-chon-khac), [EDA §2](patterns/event_driven_architecture.md#2-khi-nao-dung-khi-nao-khong) | Bảng so với RabbitMQ và bảng outbox; bảng khi nào dùng event-driven | Một phần | Không đo so sánh với hệ khác; chỉ dựa vào tài liệu |
| I02 mô hình và thuật ngữ | [Glossary](glossary.md) | Mỗi thuật ngữ có link tới mục giải thích | Có bài + phép kiểm tra | Không |
| I03 kiến trúc và trách nhiệm | [Architecture §3](fundamentals/architecture.md#3-cac-thanh-phan), [Connect §2](streams/connect.md#2-bon-vai-worker-connector-task-converter), [Streams §3](streams/kafka_streams.md#3-topology-task-va-thread) | Lab K10 (consumer thừa), K24 (topic nội bộ của Connect), K28 (topology) | Có bài + phép kiểm tra (đã chạy: K10, K24, K28) | Không |
| I04 cấu trúc dữ liệu và biểu diễn | [Storage §2–§3](internals/storage.md#2-nhin-vao-thu-muc-cua-mot-partition), [Producer §5](fundamentals/producers.md#5-nen), [Schema Registry §4](ecosystem/schema_registry.md#4-wire-format-5-byte-au-moi-record) | Lab K13 (segment, index), K5 (byte sau nén), K33 (wire format) | Có bài + phép kiểm tra (đã chạy: K5, K13, K33) | Không |
| I05 đường đi của một yêu cầu | [Architecture §2](fundamentals/architecture.md#2-lan-theo-mot-record-tu-send-toi-commit), [Replication §3](internals/replication.md#3-uong-i-cua-mot-record-va-high-watermark), [Schema Registry §5](ecosystem/schema_registry.md#5-uong-i-khi-produce-va-consume) | Lab K4, K7, K16 | Có bài + phép kiểm tra (đã chạy: K4, K7, K16) | Không |
| I06 thuật toán và quyết định | [Producer §10](fundamentals/producers.md#10-chon-partition), [Consumer §6](fundamentals/consumers.md#6-rebalance), [Replication §6](internals/replication.md#6-bau-leader-khi-leader-chet), [Storage §8](internals/storage.md#8-ben-trong-log-cleaner) | Lab K3 (partitioner), K9 (assignor), K19 (bầu leader), K15 (compaction) | Có bài + phép kiểm tra (đã chạy: K3, K9, K15, K19) | Nguyên nhân batch không key bị treo ở một partition trong K3 chưa tìm ra (ghi ở [Producer §10](fundamentals/producers.md#10-chon-partition)) |
| I07 vòng đời và công việc nền | [Storage §5–§8](internals/storage.md#5-retention-xoa-ca-segment-va-xoa-luc-nao), [Streams §5](streams/kafka_streams.md#5-state-store-va-changelog), [Connect §9.4](streams/connect.md#94-replication-slot-giu-wal-cho-toi-khi-connector-xac-nhan) | Lab K14, K15, K27, K31 | Có bài + phép kiểm tra (đã chạy: K14, K15, K27, K31) | Tiered storage chỉ theo tài liệu (Kafka không kèm plugin lưu trữ từ xa) |
| I08 đồng thời và tính đúng | [Producer §8–§9](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao), [Consumer §8](fundamentals/consumers.md#8-read_committed-va-exactly-once-phia-consumer), [Streams §9](streams/kafka_streams.md#9-at-least-once-va-exactly-once), [EDA §6](patterns/event_driven_architecture.md#6-giao-nhan-va-consumer-idempotent) | Lab K2, K6, K25, K29 | Có bài + phép kiểm tra (đã chạy: K2, K6, K25, K29) | Không |
| I09 phân tán và giao tiếp | [Replication](internals/replication.md), [Cluster operations §9, §12](operations/cluster_operations.md#9-rackaz-at-replica-theo-mien-loi) | Lab K16–K19 (ISR, mất leader, unclean), K23 (rack) | Một phần | MirrorMaker 2, Cluster Linking, stretch cluster chưa chạy; controller quorum nhiều node và mất controller chưa đo |
| I10 tài nguyên và hiệu năng | [Producer §4–§5](fundamentals/producers.md#4-batch-lingerms-va-batchsize), [Cluster operations §8, §11](operations/cluster_operations.md#8-quota-gioi-han-ung-dung-tham-lam), [Production §2–§3](operations/production.md#2-may-chu-ia-page-cache-jvm), [EDA §4](patterns/event_driven_architecture.md#4-key-va-partition-quyet-inh-kho-sua-nhat) | Lab K1, K5, K22 (quota), K40 (record lớn), K41 (key nóng) | Một phần | Không có benchmark thông lượng nhiều đĩa, nhiều máy; số đo chạy trong Docker Desktop trên một máy |
| I11 lỗi và khôi phục | [Replication §12](internals/replication.md#12-cac-kich-ban-hong), [Consumer §7](fundamentals/consumers.md#7-khi-xu-ly-lau-hon-maxpollintervalms), [Connect §4, §6](streams/connect.md#4-source-offset-vi-sao-connect-gui-trung), [Streams §9](streams/kafka_streams.md#9-at-least-once-va-exactly-once), [Production §8](operations/production.md#8-khoi-phuc-sau-tham-hoa) | Lab K7, K8, K18, K19, K25, K26, K29, K31, K35 | Có bài + phép kiểm tra (đã chạy: các lab trên) | Mất điện toàn cụm (dữ liệu chưa `fsync`) và failover DR qua MirrorMaker 2 chưa chạy |
| I12 bảo mật và cách ly | [Production §6](operations/production.md#6-bao-mat-ma-hoa-xac-thuc-phan-quyen), [Cluster operations §8](operations/cluster_operations.md#8-quota-gioi-han-ung-dung-tham-lam) | Lab K38 (SCRAM, ACL), K22 (quota) | Có bài + phép kiểm tra (đã chạy: K22, K38) | TLS và mTLS chỉ mô tả, chưa đo; OAuth/OIDC chưa có |
| I13 quan sát và chẩn đoán | [Production §5](operations/production.md#5-giam-sat), [Cluster operations §3](operations/cluster_operations.md#3-nhung-tin-hieu-phai-theo-doi), bảng chẩn đoán cuối mỗi bài | Lab K39 (`kafka-configs --describe` đọc nguồn giá trị), K16 (`kafka-topics --describe`), K41 (lag theo partition) | Một phần | Metric JMX chưa thu trong lab; ngưỡng cảnh báo SLO chỉ theo tài liệu; xem thêm [Messaging & Kafka observability](../prometheus_grafana/observability/messaging_kafka_observability.md) |
| I14 phiên bản và triển khai | Khung "Kafka 3.x khác gì" trong mỗi bài, [Tổng hợp §4](kafka_knowledge.md#4-len-kafka-44-tu-3x-uoc-gi-phai-kiem-gi), [Cluster operations §10](operations/cluster_operations.md#10-rolling-restart-va-rolling-upgrade) | Đối chiếu mã nguồn ở tag 3.6.0, 3.7.0, 3.9.0, 4.4.0 (ví dụ `Partition.scala` cho strict min ISR, `ProducerConfig` cho `linger.ms`) | Có bài + phép kiểm tra (đối chiếu mã nguồn; lab chỉ chạy 4.4.0) | Chưa chạy rolling upgrade 3.9 → 4.4 hay migrate ZooKeeper sang KRaft |
| I15 tích hợp và đánh đổi | Bảng "Vì sao thiết kế như vậy" trong mỗi bài, [EDA §7](patterns/event_driven_architecture.md#7-cac-pattern), [Connect §8](streams/connect.md#8-jdbc-polling-va-cdc-hai-cach-oc-database), [ksqlDB §9](ecosystem/ksqldb.md#9-ksqldb-kafka-streams-hay-flink) | Lab K25–K27 (Connect, Debezium), K34–K35 (tương thích schema), K36–K37 (ksqlDB) | Có bài + phép kiểm tra (đã chạy: các lab trên) | Flink chưa chạy; JDBC connector của Confluent chưa chạy (Connect dùng FileStream và Debezium) |
| I16 thực nghiệm và đọc mã nguồn | Bốn runner ở mục 4, trích dẫn mã nguồn ở tag 4.4.0 trong từng bài | Mục 4 dưới đây | Có bài + phép kiểm tra (đã chạy: K1–K41) | Không |

## 3. Trạng thái từng bài

| Bài | Trạng thái | Lab |
|---|---|---|
| [Architecture](fundamentals/architecture.md) | Đã viết lại (đợt K1) | K3, K4, K6, K7, K10 |
| [Producer](fundamentals/producers.md) | Đã viết lại (đợt K1) | K1–K6 |
| [Consumer](fundamentals/consumers.md) | Đã viết lại (đợt K1) | K6–K12 |
| [Storage](internals/storage.md) | Đã viết lại (đợt K2) | K13–K15 |
| [Replication](internals/replication.md) | Đã viết lại (đợt K2) | K16–K19, K23 |
| [Cluster operations](operations/cluster_operations.md) | Đã viết lại (đợt K2) | K20–K23 |
| [Kafka Connect](streams/connect.md) | Đã viết lại (đợt K3) | K24–K27 |
| [Kafka Streams](streams/kafka_streams.md) | Đã viết lại (đợt K3) | K28–K32 |
| [Schema Registry](ecosystem/schema_registry.md) | Đã viết lại (đợt K3) | K33–K35 |
| [ksqlDB](ecosystem/ksqldb.md) | Đã viết lại (đợt K3) | K36, K37 |
| [Production](operations/production.md) | Đã viết lại (đợt K4) | K38–K41 |
| [Event-driven architecture](patterns/event_driven_architecture.md) | Đã viết lại (đợt K4) | Dẫn chiếu K3, K6, K7, K15, K25–K41 |
| [Tổng hợp kiến thức](kafka_knowledge.md) | Viết lại theo các bài trên | (dẫn chiếu K1–K41) |
| [Tình huống suy luận](kafka_reasoning_cases.md) | Mới | (dẫn chiếu K1–K41) |
| [Glossary](glossary.md) | Viết lại theo các bài trên | |

Mọi bài giữ `review_status: in_review` cho tới khi review độc lập chấp nhận.

**Phiên bản tham chiếu** (theo [upgrade notes 4.4](https://kafka.apache.org/44/getting-started/upgrade/) và khung "Kafka 3.x khác gì" của từng bài):

| Kafka | Thay đổi chính gặp trong các bài |
|---|---|
| 3.0 | Producer mặc định `acks=all` và idempotence; `session.timeout.ms` 45 s |
| 3.3 | Partitioner sticky thích nghi (KIP-794); exactly-once source cho Connect (KIP-618) |
| 3.7 | Strict min ISR; `retry.backoff.max.ms`; JBOD trên KRaft; giao thức consumer mới ở dạng thử nghiệm |
| 3.9 | Bản cuối còn ZooKeeper; tiered storage sẵn sàng production; quorum KRaft động |
| 4.0 | Gỡ ZooKeeper; broker cần Java 17; `linger.ms` 5; KIP-848 GA; `segment.bytes` tối thiểu 1 MB; gỡ `exactly_once` v1 của Streams |
| 4.1 | ELR mặc định cho cụm mới; share group preview; `ensure.explicit.internal.resource.naming` cho Streams |
| 4.2 | Share group và Streams Rebalance Protocol sẵn sàng production |
| 4.3 | Cordon thư mục log (KIP-1066) |
| **4.4** | Bản ghim của topic; `kafka-cluster.sh unregister-controller`; `remote.copy.lag.*` |

Hệ sinh thái ghim cùng: Debezium 3.8.0 (connector Postgres, dựng trên kafka-clients 4.4.0), Confluent Platform 8.4.1 (Schema Registry, ksqlDB; CP 8.4 tương ứng Kafka 4.4), Postgres 17.12.

## 4. Lab và số đo

| Runner | Thí nghiệm | Lần chạy | Điểm chính |
|---|---|---|---|
| [`run_lab.py`](labs/run_lab.py) (một broker) | K1 batch, K2 idempotence, K3 partitioner, K4 `max.block.ms`, K5 nén, K6 transaction, K7 chỗ commit, K8 `max.poll.interval.ms`, K9 rebalance, K10 consumer thừa, K11 `auto.offset.reset`, K12 static membership | `t03-lab-2026-12-29-r5`; K3 phần không key lấy từ `t03-lab-2026-12-30-r6` (chạy riêng K3 sau review r1). Giữ lại: smoke1–smoke6 (phát triển runner), r1 (bước kiểm tra lỗi làm mất output, đã sửa runner), r2–r3 (batch không key bị treo ở K3; một lần đồng hồ nhảy ở K4), r4 (cấu hình timeout sai của tôi, ghi ở [Producer §7](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian)) | `send().get()` 1,5 / 6,5 / 51,4 ms; `acks=1` tắt idempotence; 531/1.000 key đổi partition; transaction mở chặn `read_committed`; nhóm mới đọc 0/100 |
| [`run_cluster_lab.py`](labs/run_cluster_lab.py) (1 controller + 3 broker, rack az1, az1, az2) | K13 segment và index, K14 retention, K15 compaction, K16 min ISR, K17 follower đứng hình, K18 mất leader, K19 unclean, K20 preferred leader, K21 reassignment, K22 quota, K23 rack | r1 (K13, K14, K16, K19, K20, K21, K23), r2 (K15, K17, K18), r3 (K22). Giữ lại: smoke1; r1 có 4 kiểm tra đo sai cách (K15, K17, K18, K22), r2 có client không giới hạn ghi hơn 10 GB | 220 trên đĩa, 200 đọc được; producer đứng 30,3 s khi leader bị kill; unclean mất 50 record đã ACK; quota tính theo từng broker |
| [`run_eco_lab.py`](labs/run_eco_lab.py) (một broker, cộng Connect, Postgres, Schema Registry, ksqlDB theo nhóm) | K24–K27 Connect và Debezium, K28–K32 Kafka Streams, K33–K35 Schema Registry, K36–K37 ksqlDB | r1 (K24, K26, K29, K31, K33–K36), r2 (K25, K28, K36, K37), r3 (K27, K30, K32). Giữ lại: smoke1; r1 không hợp lệ cho K25, K27, K28-strict, K30, K32 (lệnh sửa code bị chặn sau một `grep`) | Gửi lại 3.491.845 record khi worker bị kill; slot giữ 103 MB WAL; 11.820 bản trùng ở Streams at-least-once; hard delete schema làm consumer dừng |
| [`run_ops_lab.py`](labs/run_ops_lab.py) (một broker, listener SASL/SCRAM, `StandardAuthorizer`) | K38 xác thực và ACL, K39 thứ tự ưu tiên cấu hình động, K40 record lớn, K41 key nóng | r1. Giữ lại: smoke1 (broker không khởi động vì thiếu `KAFKA_OPTS`), smoke2 (lặp lại, cùng code) | ACL mặc định từ chối; consumer cần quyền đọc group; thứ tự 4 → 2 → 3 → 2; key nóng 19,5 s so với 14,4 s |

**Phiên bản code của mỗi lần chạy:** từ lần `t03-lab-2026-12-30-r6`, `result.json` ghi khối `environment.code` (commit git, cờ thư mục lab có thay đổi chưa commit, SHA-256 của file runner và của mã nguồn `kafkaapp`). Các lần chạy trước đó không ghi khối này: chúng chạy từ bản làm việc chưa commit ngay trước commit của đợt tương ứng (mục 5), và giữa r1, r2, r3 của cùng một runner, code đã được sửa như cột "Lần chạy" mô tả. Vì vậy số đo của các lần chạy đó gắn với đợt, không gắn được với từng phiên bản file.

Mỗi lần chạy lưu ở `artifacts/runs/<run-id>/result.json` (đường dẫn máy thay bằng `<repo>`, mật khẩu lab sinh ngẫu nhiên mỗi lần và che trong log); worklog từng đợt ở `artifacts/worklogs/T03_kafka/` (`batch1_rewrite_claims.json` tới `batch4_rewrite_claims.json`, `legacy_anchors.json`). Unit test của runner: `scripts/tests/test_kafka_lab.py`, `test_kafka_cluster_lab.py`, `test_kafka_eco_lab.py`, `test_kafka_ops_lab.py`.

Hai quan sát chỉ ghi trong worklog, không dùng làm bằng chứng: đồng hồ của VM Docker Desktop thỉnh thoảng nhảy 1–2 giây (client Kafka tính timeout bằng đồng hồ hệ thống); batch không key của một partition ở K3 không được gửi cho tới hết `delivery.timeout.ms`, gặp ở các lần chạy đầy đủ và cả ở lần chạy riêng K3 r6 (một lần thử riêng trước đó không gặp); số đoạn và phân bổ trích trong bài chỉ tính record được xác nhận.

## 5. Hồ sơ nghiệm thu

- **Đợt K1 (2026-12-29, `5a077fb`):** Architecture, Producer, Consumer; lab K1–K12.
- **Đợt K2 (2026-12-30, `2607d44`):** Storage, Replication, Cluster operations; lab K13–K23.
- **Đợt K3 (2026-12-30, `7762edd`):** Kafka Connect, Kafka Streams, Schema Registry, ksqlDB; lab K24–K37.
- **Đợt K4 (2026-12-30, `f3e335d`):** Production, Event-driven architecture; lab K38–K41.
- Anchor cũ của mọi bài trong topic được giữ (`artifacts/worklogs/T03_kafka/legacy_anchors.json`, 15 file, 272 id).
- **Review độc lập r1 (2026-12-30, `artifacts/reviews/T03_kafka/2026-12-30-r1/`):** `changes_requested` với 1 P1 (giới hạn của `retention.bytes` trong [Storage §5.2](internals/storage.md#52-retentionbytes-giu-nhieu-hon-nguong): đúng là dưới ngưỡng + một segment ngay sau mỗi lượt, cộng phần ghi giữa hai lượt, không phải + hai segment) và 5 P2 (phân bổ K3 lấy từ lần chạy có record hết hạn; giải thích TCP RST cho K18 chưa có bằng chứng; đoạn cấu hình `ensure.explicit.internal.resource.naming` thiếu `TopologyConfig`; `result.json` không ghi phiên bản code; link Confluent dùng `current` thay vì 8.4). Đã sửa cả 6 cùng 6 gợi ý P3, chạy thêm K3 (r6). **Kiểm lại lần 1: `accepted_docs`**, không còn finding chặn; hai gợi ý P3 mới (vị trí `CodeVersionTest`, hai dấu hiệu phân biệt cho H6 của tình huống B) đã sửa trước khi commit.
- **Khóa học tương tác (review r2, 2026-12-30, `artifacts/reviews/T03_kafka/2026-12-30-r2/`):** `interactive/kafka`, 8 chương dựng trên engine dùng chung. `changes_requested` với 8 P2 (tham chiếu mục, điều kiện đo của K1, phạm vi của K2, phần thử tay producer khi tải dồn dập, kết quả `restart_lsn` của K27, đáp án email trong transaction, phần thử tay cho giảm partition, sơ đồ K13), sau kiểm lại lần 1 đạt `accepted_docs`.
- Topic ở mức `accepted_docs`, chưa phải `accepted`. Phần chưa chạy runtime (`runtime_pending` trong hồ sơ review): MirrorMaker 2 và diễn tập DR, Cluster Linking, stretch cluster, mất quorum controller, mất điện toàn cụm, rolling upgrade từ 3.9 và migrate ZooKeeper, tiered storage, TLS, OAuth, metric JMX và benchmark nhiều máy, chạy lại K18 với log DEBUG của client, Flink, JDBC connector.

---

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [ksqlDB & Stream Processing SQL – Deep Dive](ecosystem/ksqldb.md)
- [Schema Registry & Schema Evolution – Deep Dive](ecosystem/schema_registry.md)
- [Kafka Architecture & Core Concepts – Deep Dive](fundamentals/architecture.md)
- [Kafka Consumers & Consumer Groups – Deep Dive](fundamentals/consumers.md)
- [Kafka Producers – Config & Guarantees – Deep Dive](fundamentals/producers.md)
- [📖 Kafka Glossary – Bảng thuật ngữ Kafka](glossary.md)
- [Kafka Replication & Fault Tolerance – Deep Dive](internals/replication.md)
- [Kafka Storage – Log, Retention & Compaction – Deep Dive](internals/storage.md)
- [Tổng Hợp Kiến Thức Apache Kafka – Thực Chiến](kafka_knowledge.md)
- [Kafka — tình huống suy luận và ra quyết định](kafka_reasoning_cases.md)
- [Vận hành Kafka Cluster nâng cao (Day-2 Operations) – Deep Dive](operations/cluster_operations.md)
- [Kafka Production Operations – Performance, Monitoring & Security – Deep Dive](operations/production.md)
- [Event-Driven Architecture & Data Modeling (Kafka-native) – Deep Dive](patterns/event_driven_architecture.md)
- [Kafka Connect & CDC – Deep Dive](streams/connect.md)
- [Kafka Streams – Deep Dive](streams/kafka_streams.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
