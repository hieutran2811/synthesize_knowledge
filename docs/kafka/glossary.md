---
title: "📖 Kafka Glossary – Bảng thuật ngữ Kafka"
topic: kafka
level: mixed
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Thuật ngữ của các bài Kafka đã viết lại (Apache Kafka 4.4.0, Debezium 3.8.0, Confluent Platform 8.4.1); số đo lab K1–K41"
source_count: 0
---
# 📖 Kafka Glossary – Bảng thuật ngữ Kafka

> Đọc cùng: [Tổng hợp kiến thức](kafka_knowledge.md) · [Roadmap](roadmap.md) · [Tình huống suy luận](kafka_reasoning_cases.md).

Mỗi dòng có nghĩa của thuật ngữ, chỗ dễ nhầm (thường kèm số đo lab) và link tới đúng mục giải thích trong các bài của topic. Tổng cộng 160 thuật ngữ, giữ tên tiếng Anh để dễ đối chiếu với cấu hình và tài liệu gốc. Thuật ngữ Spring Kafka (listener container, ack mode, DLT) nằm ở [glossary Spring Boot](../springboot/glossary.md).

## A

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **acks** | Mức xác nhận producer chờ trước khi coi là gửi xong: `0`, `1` hoặc `all` | `acks=1` âm thầm tắt idempotence khi không đặt tường minh `enable.idempotence` (lab K2); mặc định là `all` từ 3.0 | [Producer §6](fundamentals/producers.md#6-acks-khi-nao-producer-nhan-uoc-ok) |
| **ACL (Access Control List)** | Quy tắc cho phép một principal làm một thao tác trên một tài nguyên (topic, group, `transactional.id`) | Bật authorizer thì mặc định là từ chối; consumer cần thêm quyền `Read` trên group, producer transactional cần `Write` trên `transactional.id` (lab K38) | [Production §6.3](operations/production.md#63-acl-mac-inh-la-tu-choi) |
| **Active segment** | Segment đang nhận ghi của một partition | Retention theo thời gian vẫn xóa được nó: broker roll một segment rỗng mới rồi xóa segment cũ (lab K14); compaction thì không đụng tới active segment | [Storage §5.1](internals/storage.md#51-active-segment-cung-bi-retention-theo-thoi-gian-xoa) |
| **Adaptive sticky partitioner** | Cách producer chọn partition cho record không key từ 3.3 (KIP-794): dính một partition cho tới khi đủ batch, né broker chậm | Không phải round-robin từng record: 5.779 record không key được xác nhận rơi thành 19 đoạn liên tiếp (lab K3, lần r6) | [Producer §10](fundamentals/producers.md#10-chon-partition) |
| **application.id** | Tên của một ứng dụng Kafka Streams; thành group id và tiền tố tên topic nội bộ | Đổi tên là mất state và offset: ứng dụng coi như mới hoàn toàn | [Kafka Streams §3](streams/kafka_streams.md#3-topology-task-va-thread) |
| **At-least-once** | Không mất nhưng có thể lặp: xử lý xong mới commit | Lặp tới cả một batch khi sập giữa chừng (lab K7: 100 record); Kafka Streams và Connect mặc định ở mức này (lab K25, K29) | [Architecture §6](fundamentals/architecture.md#6-am-bao-giao-nhan-at-most-at-least-exactly-once), [Consumer §4](fundamentals/consumers.md#4-commit-offset-at-o-au-thi-mat-o-au-thi-lap) |
| **At-most-once** | Không lặp nhưng có thể mất: commit trước khi xử lý | Sập sau commit thì phần đã commit không bao giờ được xử lý (lab K7: 100 record) | [Architecture §6](fundamentals/architecture.md#6-am-bao-giao-nhan-at-most-at-least-exactly-once) |
| **auto.offset.reset** | Chỗ consumer bắt đầu đọc khi group chưa có offset hoặc offset đã hết hạn | Mặc định `latest`: nhóm mới bỏ qua dữ liệu đã có (lab K11: đọc 0/100 record có sẵn) | [Consumer §5](fundamentals/consumers.md#5-bat-au-oc-tu-au-autooffsetreset-va-seek) |
| **Avro** | Định dạng nhị phân có schema, thường dùng cùng Schema Registry | Thêm trường phải có giá trị mặc định mới giữ tương thích `BACKWARD`; bảng tiến hóa đo bằng API của registry (lab K34) | [Schema Registry §6.1](ecosystem/schema_registry.md#61-bang-tien-hoa-avro-o-bang-api-compatibility) |

## B

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **BACKWARD (compatibility)** | Chế độ tương thích mặc định của Schema Registry: schema mới đọc được dữ liệu ghi bằng schema trước | Chỉ so với bản ngay trước; bản 3 có thể qua `BACKWARD` nhưng bị `BACKWARD_TRANSITIVE` từ chối (409) (lab K34) | [Schema Registry §6](ecosystem/schema_registry.md#6-tuong-thich-ai-oc-du-lieu-cua-ai), [Schema Registry §6.2](ecosystem/schema_registry.md#62-vi-sao-can-_transitive) |
| **Batch (record batch)** | Nhóm record cùng partition được gửi, nén và lưu cùng nhau | Nén làm trên cả batch; batch zstd chứa trung bình 255 record so với 100 của `none` vì producer ước lượng kích thước sau nén (lab K5) | [Producer §4](fundamentals/producers.md#4-batch-lingerms-va-batchsize), [Producer §5](fundamentals/producers.md#5-nen) |
| **batch.size** | Giới hạn byte của một batch (mặc định 16 KB) | Khi tải dồn dập, batch đầy trước khi hết `linger.ms`; tăng `batch.size` lên 128 KB mới giảm 141 request còn 22 (lab K1) | [Producer §4](fundamentals/producers.md#4-batch-lingerms-va-batchsize) |
| **Broker** | Tiến trình lưu partition và phục vụ client | Ở KRaft có thể tách riêng vai controller; broker 4.x cần Java 17 | [Architecture §3.3](fundamentals/architecture.md#33-broker-va-controller) |
| **buffer.memory** | Bộ đệm của producer chứa batch chờ gửi (mặc định 32 MB) | Đầy thì `send()` chặn luồng gọi tới `max.block.ms` | [Producer §2](fundamentals/producers.md#2-ben-trong-kafkaproducer) |

## C

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **CDC (Change Data Capture)** | Đọc thay đổi từ log của database (WAL) thay vì quét bảng định kỳ | Bắt được cả xóa và mọi phiên bản trung gian, nhưng giữ WAL trên database khi connector dừng (lab K27) | [Connect §8](streams/connect.md#8-jdbc-polling-va-cdc-hai-cach-oc-database) |
| **Changelog topic** | Topic compact ghi mọi thay đổi của một state store để khôi phục | Còn checkpoint thì không đọc lại gì; mất state thì đọc lại toàn bộ (lab K31: 200.000 record trong khoảng 0,3 s) | [Kafka Streams §5](streams/kafka_streams.md#5-state-store-va-changelog) |
| **Claim check** | Lưu payload lớn ở object storage, record chỉ chứa tham chiếu | Thay cho việc nâng mọi giới hạn kích thước record trên cả chuỗi producer, broker, consumer | [EDA §9](patterns/event_driven_architecture.md#9-record-lon-claim-check) |
| **cleanup.policy** | Cách dọn topic: `delete` (retention), `compact` hoặc cả hai | Topic compact từ chối record không key | [Storage §7](internals/storage.md#7-compaction-giu-gia-tri-cuoi-cung-cua-moi-key) |
| **Client quota** | Giới hạn byte/s hoặc tỉ lệ thời gian request theo user hoặc client id | Tính theo **từng broker** và áp bằng cách trì hoãn phản hồi, không báo lỗi: quota 1 MB/s trên 3 broker cho 3,51 MB/s (lab K22) | [Cluster operations §8](operations/cluster_operations.md#8-quota-gioi-han-ung-dung-tham-lam) |
| **client.rack** | Vùng của consumer, để đọc từ follower cùng vùng (KIP-392) | Chỉ có tác dụng khi broker đặt `replica.selector.class` rack-aware; lab K23 đọc 5,1 MB từ follower cùng vùng | [Replication §9](internals/replication.md#9-consumer-oc-tu-follower-kip-392), [Cluster operations §9](operations/cluster_operations.md#9-rackaz-at-replica-theo-mien-loi) |
| **Cluster Linking** | Tính năng của Confluent sao chép topic giữa cụm ở mức broker, giữ nguyên offset | Không có trong Apache Kafka; MirrorMaker 2 là lựa chọn mã nguồn mở | [Cluster operations §12.2](operations/cluster_operations.md#122-cluster-linking) |
| **Co-partitioning** | Điều kiện để join: hai topic cùng số partition và cùng cách chọn partition | Kafka Streams 4.4 chỉ kiểm khi topology có topic repartition (lab K32: 2 so với 3 partition vẫn chạy, chỉ khớp 6/20); ksqlDB từ chối với HTTP 400 (lab K37) | [Kafka Streams §8.2](streams/kafka_streams.md#82-co-partitioning-streams-khong-phai-luc-nao-cung-kiem), [ksqlDB §7](ecosystem/ksqldb.md#7-join) |
| **Commit (offset)** | Ghi offset đã xử lý của group vào `__consumer_offsets` | Chỗ đặt commit quyết định mất hay lặp (lab K7) | [Consumer §4](fundamentals/consumers.md#4-commit-offset-at-o-au-thi-mat-o-au-thi-lap) |
| **CommitFailedException** | Commit thất bại vì consumer đã bị loại khỏi group (giao thức classic) | Do một lần xử lý lâu hơn `max.poll.interval.ms`, không phải do mạng (lab K8: 50 record xử lý lại) | [Consumer §7](fundamentals/consumers.md#7-khi-xu-ly-lau-hon-maxpollintervalms) |
| **Compaction (log compaction)** | Dọn log, giữ giá trị cuối cùng của mỗi key | Không đánh số lại offset: bản sống sót bắt đầu từ offset 4.200 trong khi log start vẫn là 0 (lab K15) | [Storage §7](internals/storage.md#7-compaction-giu-gia-tri-cuoi-cung-cua-moi-key) |
| **Compression type** | Codec nén ở producer: `none`, `gzip`, `snappy`, `lz4`, `zstd` | Broker lưu nguyên dạng nén; zstd giảm 8,1 MB xuống 1,2 MB (lab K5) | [Producer §5](fundamentals/producers.md#5-nen) |
| **Connector** | Cấu hình một luồng chép dữ liệu (source hoặc sink) trong Kafka Connect | Xóa connector không xóa offset nguồn: tạo lại cùng tên thì đọc tiếp, tên mới thì đọc lại từ đầu (lab K24) | [Connect §4.4](streams/connect.md#44-offset-gan-voi-ten-connector) |
| **Consumer group** | Các consumer cùng `group.id` chia nhau partition | Số consumer có ích tối đa bằng số partition (lab K10: 5 consumer trên 3 partition, hai consumer không có việc) | [Consumer §2](fundamentals/consumers.md#2-consumer-group) |
| **Consumer lag** | Khoảng cách giữa log end offset và offset đã commit của group | Lag theo số record không cho biết dữ liệu đã chờ bao lâu; xem theo partition để thấy key nóng (lab K41) | [Production §5.2](operations/production.md#52-lag-cua-consumer) |
| **Control marker** | Record đặc biệt broker ghi để đánh dấu commit hoặc abort một transaction | Chiếm offset: ba transaction 10 record làm offset cuối là 33 thay vì 30 (lab K6) | [Producer §9](fundamentals/producers.md#9-transaction) |
| **Controller** | Thành phần giữ metadata của cụm và bầu leader cho partition | Ở KRaft là một quorum Raft; mất đa số controller thì cụm không đổi được metadata | [Architecture §3.3](fundamentals/architecture.md#33-broker-va-controller), [Replication §4](internals/replication.md#4-hai-loai-replication-du-lieu-va-metadata) |
| **Converter** | Lớp chuyển giữa dữ liệu của Connect và byte trong Kafka (JSON, Avro...) | JSON không schema biến cột `numeric` thành chuỗi base64 (lab K27) | [Connect §7](streams/connect.md#7-converter-va-smt) |
| **Cooperative rebalancing** | Rebalance chỉ thu hồi partition cần chuyển | Trả 3/6 thay vì 6/6 partition, nhưng mất hai vòng nên lâu hơn eager (lab K9) | [Consumer §6.2](fundamentals/consumers.md#62-classic-cooperative) |
| **CQRS** | Tách mô hình ghi và mô hình đọc; read model dựng từ sự kiện | Read model luôn trễ so với phía ghi; người dùng có thể không thấy ngay thay đổi của chính họ | [EDA §7.2](patterns/event_driven_architecture.md#72-cqrs) |
| **Cruise Control** | Công cụ mã nguồn mở (của LinkedIn) tự cân bằng replica và leader | Không kèm Apache Kafka; khác Self-Balancing của Confluent | [Cluster operations §7](operations/cluster_operations.md#7-cruise-control-va-balancer-tu-ong) |

## D

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Dead letter queue (DLQ)** | Topic nhận record xử lý lỗi để không chặn luồng chính | Trong Connect chỉ có cho sink, RF mặc định 3 nên cụm 1 broker không khởi động được connector (lab K26) | [Connect §6](streams/connect.md#6-loi-va-dead-letter-queue), [EDA §7.4](patterns/event_driven_architecture.md#74-retry-va-dead-letter-queue) |
| **Debezium** | Bộ connector CDC chạy trên Kafka Connect (Postgres, MySQL, SQL Server...) | Event xóa với replica identity mặc định có `before` chứa giá trị rỗng giả, không phải dữ liệu thật (lab K27) | [Connect §9.2](streams/connect.md#92-event-trong-the-nao) |
| **delete.retention.ms** | Thời gian giữ tombstone sau khi compaction đã gặp nó | Consumer đọc chậm hơn khoảng này có thể bỏ lỡ lệnh xóa (lab K15) | [Storage §7](internals/storage.md#7-compaction-giu-gia-tri-cuoi-cung-cua-moi-key) |
| **delivery.timeout.ms** | Tổng thời gian tối đa một record được gửi, kể cả retry (mặc định 120 s) | Phải ≥ `linger.ms` + `request.timeout.ms`; đặt tường minh sai thì producer không khởi tạo được (lab K3, lần chạy r4) | [Producer §7](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian) |
| **Distributed mode (Connect)** | Nhiều worker chia task, trạng thái lưu trong ba topic nội bộ | RF mặc định 3: trên cụm 1 broker worker không tạo được topic nội bộ và lệnh tạo connector bị treo (lab K24) | [Connect §3](streams/connect.md#3-distributed-mode-cum-connect-song-nho-ba-topic) |
| **Dual write** | Ghi database và gửi Kafka như hai việc riêng | Một bên thành công, một bên thất bại là lệch dữ liệu; dùng outbox | [EDA §7.1](patterns/event_driven_architecture.md#71-transactional-outbox) |
| **Dynamic broker config** | Cấu hình broker đổi bằng `kafka-configs`, lưu trong metadata của cụm | Thắng file `server.properties`: thứ tự riêng broker > mặc định cả cụm > tĩnh > mặc định (lab K39) | [Production §4](operations/production.md#4-cau-hinh-ong-gia-tri-nao-ang-thang) |

## E

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Eager rebalancing** | Rebalance bắt mọi thành viên trả hết partition rồi chia lại | Cả nhóm dừng mỗi lần có thành viên vào ra (lab K9: trả 6/6) | [Consumer §6.1](fundamentals/consumers.md#61-classic-eager) |
| **ELR (Eligible Leader Replicas)** | Replica ngoài ISR nhưng chắc chắn có đủ dữ liệu đã commit, nên vẫn được bầu làm leader (KIP-966) | Mặc định cho cụm mới từ 4.1; hiện ở cột `Elr`, `LastKnownElr` của `kafka-topics --describe` (lab K16) | [Replication §6.1](internals/replication.md#61-eligible-leader-replicas-elr) |
| **enable.idempotence** | Bật producer idempotent; mặc định `true` từ 3.0 | Đặt tường minh để cấu hình xung đột bị báo lỗi thay vì âm thầm tắt idempotence (lab K2) | [Producer §8](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao) |
| **Event notification** | Sự kiện chỉ báo "có việc xảy ra", bên nhận tự gọi nguồn lấy chi tiết | Nguồn phải chịu tải gọi lại; trạng thái lúc gọi có thể đã khác lúc sự kiện xảy ra | [EDA §5](patterns/event_driven_architecture.md#5-ba-kieu-su-kien) |
| **Event sourcing** | Lưu chuỗi sự kiện làm nguồn sự thật, trạng thái dựng lại từ chúng | Cần retention vô hạn hoặc snapshot, và mọi phiên bản schema cũ phải còn đọc được | [EDA §5](patterns/event_driven_architecture.md#5-ba-kieu-su-kien) |
| **Event time** | Thời điểm sự kiện xảy ra, theo timestamp trong record | Cửa sổ của Streams và ksqlDB dựa trên nó, không dựa trên đồng hồ máy chạy | [Kafka Streams §7](streams/kafka_streams.md#7-thoi-gian-event-time-stream-time-grace) |
| **Event-carried state transfer** | Sự kiện mang đủ trạng thái để bên nhận không phải gọi lại nguồn | Record lớn hơn, và hợp đồng sự kiện khó đổi hơn | [EDA §5](patterns/event_driven_architecture.md#5-ba-kieu-su-kien) |
| **Exactly-once (EOS)** | Đọc, xử lý, ghi trong Kafka bằng một transaction | Không bao phủ hệ ngoài Kafka; với Streams cho 0 bản trùng khi sập (lab K29) | [Architecture §6](fundamentals/architecture.md#6-am-bao-giao-nhan-at-most-at-least-exactly-once), [Kafka Streams §9](streams/kafka_streams.md#9-at-least-once-va-exactly-once) |
| **Exactly-once source (KIP-618)** | Connect ghi record và offset nguồn trong cùng một transaction | Chỉ đúng với consumer `read_committed`: `read_uncommitted` vẫn thấy 1.092 record bị abort (lab K25) | [Connect §4.3](streams/connect.md#43-exactly-once-source-kip-618) |

## F

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Fencing** | Chặn thực thể cũ (producer, broker) ghi tiếp bằng số epoch | Producer transactional mới cùng `transactional.id` làm producer cũ bị fence | [Producer §9](fundamentals/producers.md#9-transaction) |
| **Fetch from follower (KIP-392)** | Consumer đọc từ replica cùng vùng thay vì leader | Giảm chi phí mạng liên vùng; cần cả `client.rack` lẫn `replica.selector.class` (lab K23) | [Replication §9](internals/replication.md#9-consumer-oc-tu-follower-kip-392) |
| **fetch.max.bytes, max.partition.fetch.bytes** | Giới hạn byte của một lần fetch, toàn bộ và theo partition | Là giới hạn mềm: record lớn hơn vẫn được trả về (lab K40: giới hạn 1 KiB vẫn nhận record 1,5 MB) | [Production §3.2](operations/production.md#32-mot-record-lon-phai-qua-bon-cua) |
| **Follower** | Replica không phải leader, kéo dữ liệu từ leader | Follower đứng hình làm ghi `acks=all` chờ tới khi nó bị loại (lab K17: 8,45 s, ISR bỏ nó sau 8,5 s) | [Replication §5.1](internals/replication.md#51-mot-follower-ung-hinh-ghi-acksall-cho-bao-lau) |

## G

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **GlobalKTable** | Bảng được chép đủ lên mọi instance của ứng dụng Streams | Không cần co-partitioning, nhưng mỗi instance giữ toàn bộ dữ liệu | [Kafka Streams §2](streams/kafka_streams.md#2-kstream-ktable-globalktable) |
| **Grace period** | Thời gian cửa sổ vẫn nhận record trễ sau khi đóng | Grace 0 bỏ 2 record trễ trong lab K30; ksqlDB dùng 24 giờ khi không khai `GRACE PERIOD`, nên `EMIT FINAL` trễ một ngày | [Kafka Streams §7](streams/kafka_streams.md#7-thoi-gian-event-time-stream-time-grace), [ksqlDB §6](ecosystem/ksqldb.md#6-cua-so-thoi-gian) |
| **Group coordinator** | Broker quản lý thành viên và offset của một consumer group | Chọn theo partition của `__consumer_offsets` chứa group đó | [Consumer §2](fundamentals/consumers.md#2-consumer-group) |
| **group.protocol** | `classic` (mặc định) hoặc `consumer` (KIP-848) | `consumer` từ chối `session.timeout.ms`, `heartbeat.interval.ms` và assignor phía client | [Consumer §6.3](fundamentals/consumers.md#63-giao-thuc-consumer-kip-848) |

## H

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Heartbeat** | Tín hiệu còn sống consumer gửi từ thread nền | Không phát hiện xử lý chậm: việc đó là của `max.poll.interval.ms` | [Consumer §7](fundamentals/consumers.md#7-khi-xu-ly-lau-hon-maxpollintervalms) |
| **High watermark** | Offset tới đó dữ liệu đã được chép đủ ISR; consumer chỉ đọc tới đây | Không tiến khi ISR nhỏ hơn `min.insync.replicas` từ 3.7 (lab K16: 220 record trên đĩa, consumer thấy 200) | [Replication §3](internals/replication.md#3-uong-i-cua-mot-record-va-high-watermark), [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr) |
| **Hot partition, hot key** | Một partition nhận phần lớn lưu lượng vì key phân bố lệch | Thêm consumer không giúp: key chiếm 50% làm nhóm 3 consumer mất 19,5 s thay vì 14,4 s (lab K41) | [EDA §4.1](patterns/event_driven_architecture.md#41-key-quyet-inh-partition-partition-quyet-inh-thu-tu) |

## I

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Idempotent consumer** | Consumer xử lý cùng một sự kiện nhiều lần vẫn cho cùng kết quả, thường bằng cách ghi mã sự kiện đã xử lý | Cách duy nhất có "đúng một lần" ở hệ ngoài Kafka | [EDA §6.1](patterns/event_driven_architecture.md#61-consumer-idempotent) |
| **Idempotent producer** | Producer có producer id và số thứ tự theo partition; broker bỏ batch trùng | Broker nhớ 5 batch gần nhất cho mỗi producer mỗi partition; `max.in.flight.requests.per.connection` > 5 bị từ chối | [Producer §8](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao) |
| **Interactive Queries** | Đọc state store của Kafka Streams từ bên ngoài ứng dụng | Mỗi instance chỉ có store của task nó giữ; phải tự định tuyến truy vấn tới đúng instance | [Kafka Streams §5](streams/kafka_streams.md#5-state-store-va-changelog) |
| **isolation.level** | `read_uncommitted` (mặc định) hoặc `read_committed` | Mặc định thấy cả record của transaction đã abort (lab K6: 30 so với 20 record) | [Consumer §8](fundamentals/consumers.md#8-read_committed-va-exactly-once-phia-consumer) |
| **ISR (in-sync replicas)** | Tập replica đang theo kịp leader | Co lại khi follower tụt quá `replica.lag.time.max.ms` hoặc bị fence; ISR quyết định `acks=all` chờ ai | [Replication §2](internals/replication.md#2-isr-ai-ang-theo-kip) |

## J

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **JMX** | Kênh metric của JVM; broker và client Kafka xuất metric qua đây | Lab của topic chưa thu metric JMX; danh sách metric quan trọng theo tài liệu 4.4 | [Production §5.1](operations/production.md#51-metric-quan-trong) |
| **JsonConverter** | Converter JSON của Connect, có hoặc không kèm schema | `schemas.enable=false` làm mất kiểu: `numeric` thành base64 (lab K27) | [Connect §7](streams/connect.md#7-converter-va-smt) |

## K

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Key** | Phần của record quyết định partition | Cùng key thì cùng partition và giữ thứ tự; tăng 6 lên 12 partition làm 531/1.000 key đổi chỗ (lab K3) | [Architecture §7](fundamentals/architecture.md#7-chon-so-partition-va-phan-tai) |
| **KIP** | Kafka Improvement Proposal: đề xuất thay đổi Kafka, số KIP hay được dùng làm tên tính năng | Một KIP có thể qua nhiều bản mới hoàn tất (ví dụ KIP-848 thử nghiệm ở 3.7, GA ở 4.0) | [Tổng hợp §4](kafka_knowledge.md#4-len-kafka-44-tu-3x-uoc-gi-phai-kiem-gi) |
| **KIP-848 (giao thức consumer)** | Giao thức rebalance mới: broker tính phân công, client không cần dừng nhau; GA ở 4.0 | Chỉ trả 3/6 partition nhưng mất 4,9–5,2 s vì đi theo nhịp heartbeat của broker (lab K9) | [Consumer §6.3](fundamentals/consumers.md#63-giao-thuc-consumer-kip-848) |
| **KRaft** | Chế độ quản lý metadata bằng quorum Raft, thay ZooKeeper; là chế độ duy nhất từ 4.0 | Cụm ZooKeeper phải migrate sang KRaft trên 3.9 trước khi lên 4.x | [Architecture §3.4](fundamentals/architecture.md#34-kraft-thay-zookeeper) |
| **KStream** | Luồng sự kiện trong Kafka Streams, mỗi record là một sự kiện độc lập | Khác KTable: hai record cùng key là hai sự kiện, không phải bản ghi đè | [Kafka Streams §2](streams/kafka_streams.md#2-kstream-ktable-globalktable) |
| **KTable** | Bảng thay đổi theo key, record sau ghi đè record trước | Join stream với bảng chỉ nhìn bảng lúc record stream tới; bảng cập nhật về sau không phát lại kết quả (lab K32) | [Kafka Streams §2](streams/kafka_streams.md#2-kstream-ktable-globalktable), [Kafka Streams §8.1](streams/kafka_streams.md#81-streamtable-join-chi-nhin-bang-tai-thoi-iem-record-stream-toi) |

## L

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Last stable offset (LSO)** | Offset ngay trước transaction đang mở sớm nhất; `read_committed` chỉ đọc tới đây | Một transaction treo chặn cả record ghi thường (lab K6: 0 so với 10 record) | [Producer §9](fundamentals/producers.md#9-transaction), [Consumer §8](fundamentals/consumers.md#8-read_committed-va-exactly-once-phia-consumer) |
| **Leader** | Replica nhận ghi và phục vụ đọc của một partition | Leader bị kill: leader mới sau 9,7 s nhưng producer đứng 30,3 s (lab K18) | [Replication §6](internals/replication.md#6-bau-leader-khi-leader-chet) |
| **linger.ms** | Thời gian producer chờ để gom batch; mặc định 5 ms từ 4.0 (0 ở 3.x) | Chỉ có tác dụng khi tải thưa: `send().get()` 1,5 / 6,5 / 51,4 ms với 0 / 5 / 50 (lab K1) | [Producer §4](fundamentals/producers.md#4-batch-lingerms-va-batchsize) |
| **Log cleaner** | Thread làm compaction | Mặc định 1 thread, bộ đệm 128 MiB, khoảng 5 triệu key mỗi lượt | [Storage §8](internals/storage.md#8-ben-trong-log-cleaner) |
| **Log end offset (LEO)** | Offset kế tiếp sẽ được ghi vào partition | Khác high watermark: dữ liệu giữa hai mốc đã nằm trên leader nhưng consumer chưa thấy | [Storage §6](internals/storage.md#6-cac-moc-offset-va-__consumer_offsets) |
| **Log start offset** | Offset nhỏ nhất còn đọc được | Tăng theo cả segment khi retention xóa (lab K14: 3.072) | [Storage §6](internals/storage.md#6-cac-moc-offset-va-__consumer_offsets) |

## M

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **max.block.ms** | Thời gian tối đa `send()` chặn khi thiếu metadata hoặc bộ đệm đầy (mặc định 60 s) | "Bất đồng bộ" vẫn chặn luồng gọi (lab K4: 3.002 ms với 3.000) | [Producer §7](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian) |
| **max.in.flight.requests.per.connection** | Số request chưa có phản hồi trên mỗi kết nối (mặc định 5) | Với idempotence, tới 5 vẫn giữ thứ tự; lớn hơn 5 bị từ chối | [Producer §8](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao) |
| **max.message.bytes, message.max.bytes** | Giới hạn kích thước batch ở topic và broker (khoảng 1 MB) | Một trong bốn cửa của record lớn: record 1,5 MB bị broker từ chối cho tới khi nâng giới hạn của topic (lab K40) | [Production §3.2](operations/production.md#32-mot-record-lon-phai-qua-bon-cua) |
| **max.poll.interval.ms** | Thời gian tối đa giữa hai lần `poll()` (mặc định 5 phút) | Quá thì consumer bị loại khỏi group và commit thất bại (lab K8) | [Consumer §7](fundamentals/consumers.md#7-khi-xu-ly-lau-hon-maxpollintervalms) |
| **max.poll.records** | Số record tối đa một lần `poll()` trả về (mặc định 500) | Giảm khi xử lý từng record chậm để một vòng xong trong `max.poll.interval.ms` | [Consumer §7](fundamentals/consumers.md#7-khi-xu-ly-lau-hon-maxpollintervalms) |
| **max.request.size** | Giới hạn kích thước request của producer (mặc định 1 MB) | Cửa đầu tiên của record lớn: record 1,5 MB bị chính producer từ chối (lab K40) | [Production §3.2](operations/production.md#32-mot-record-lon-phai-qua-bon-cua) |
| **Metadata log** | Log Raft `__cluster_metadata` chứa metadata của cụm KRaft | Nhân bản bằng Raft giữa các controller, khác cơ chế ISR của dữ liệu | [Replication §4](internals/replication.md#4-hai-loai-replication-du-lieu-va-metadata) |
| **min.insync.replicas** | Số replica tối thiểu trong ISR để `acks=all` thành công (mặc định 1) | Không bảo vệ `acks=1`: dữ liệu vẫn được nhận nhưng bị ẩn khi ISR nhỏ hơn ngưỡng (lab K16) | [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr) |
| **MirrorMaker 2** | Sao chép topic giữa cụm, chạy trên Kafka Connect | Mặc định không đồng bộ offset của group (`sync.group.offsets.enabled=false`); offset ở cụm đích khác cụm nguồn | [Cluster operations §12.1](operations/cluster_operations.md#121-mirrormaker-2), [Connect §12](streams/connect.md#12-mirrormaker-2-cung-la-connect) |
| **Murmur2** | Hàm băm partitioner mặc định dùng cho key | Partition = băm(key) chia lấy dư theo số partition, nên đổi số partition là đổi chỗ key | [Architecture §7](fundamentals/architecture.md#7-chon-so-partition-va-phan-tai) |

## N

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Normalization (schema)** | Chuẩn hóa schema trước khi so trùng trong Schema Registry | Không bật thì hai schema chỉ khác thứ tự thuộc tính được coi là hai bản khác nhau | [Schema Registry §5.1](ecosystem/schema_registry.md#51-normalization) |
| **num.partitions** | Số partition mặc định khi broker tự tạo topic (mặc định 1) | Topic tự tạo với 1 partition thì chỉ một consumer làm việc | [Production §3.1](operations/production.md#31-gia-tri-mac-inh-ang-biet-oc-truc-tiep-tu-broker-44) |

## O

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **__consumer_offsets** | Topic nội bộ compact chứa offset đã commit của mọi group | Offset của group không còn thành viên hết hạn sau 7 ngày (`offsets.retention.minutes`), rồi `auto.offset.reset` quyết định | [Storage §6](internals/storage.md#6-cac-moc-offset-va-__consumer_offsets) |
| **Offset** | Số thứ tự của record trong một partition | Không bao giờ được đánh lại, kể cả sau compaction; riêng unclean election làm offset bị dùng lại (lab K19) | [Architecture §3.1](fundamentals/architecture.md#31-topic-partition-offset), [Replication §7](internals/replication.md#7-unclean-leader-election-oi-du-lieu-lay-kha-nang-phuc-vu) |
| **offset.flush.interval.ms** | Chu kỳ Connect ghi offset nguồn (mặc định 60 s) | Worker chết giữa hai lần flush gửi lại mọi thứ từ lần flush trước (lab K25: 3.491.845 record với mặc định) | [Connect §4.1](streams/connect.md#41-offset-uoc-ghi-khi-nao), [Connect §4.2](streams/connect.md#42-worker-chet-giua-hai-lan-flush) |
| **Outbox (transactional outbox)** | Ghi sự kiện vào bảng outbox trong cùng transaction với dữ liệu, rồi một tiến trình đẩy sang Kafka | Vẫn có thể gửi trùng (poller sập sau khi gửi); consumer vẫn phải idempotent | [EDA §7.1](patterns/event_driven_architecture.md#71-transactional-outbox) |

## P

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Page cache** | Bộ nhớ đệm file của hệ điều hành; Kafka ghi vào đây, không `fsync` từng record | ACK không có nghĩa là đã xuống đĩa; độ bền đến từ nhiều replica | [Storage §4](internals/storage.md#4-uong-ghi-page-cache-khong-fsync-va-chuyen-gi-xay-ra-khi-mat-ien) |
| **Partition** | Một phần của topic: đơn vị thứ tự và đơn vị song song | Không giảm được số partition, còn tăng thì làm key đổi chỗ; chọn một lần cho đủ | [Architecture §3.1](fundamentals/architecture.md#31-topic-partition-offset), [EDA §4.2](patterns/event_driven_architecture.md#42-chon-so-partition) |
| **Partition reassignment** | Chuyển replica giữa broker | Throttle vẫn còn trên broker cho tới khi chạy `--verify` (lab K21: 13,7 s có throttle so với 4,8 s không) | [Cluster operations §4](operations/cluster_operations.md#4-chuyen-replica-giua-broker-reassignment-va-throttle) |
| **Plugin isolation** | Mỗi plugin Connect nạp bằng classloader riêng từ `plugin.path` | Đặt jar vào classpath chung làm mất cô lập và dễ xung đột phiên bản | [Connect §10](streams/connect.md#10-plugin-cai-co-lap-nang-cap) |
| **Poll loop** | Vòng `poll()`, xử lý, commit của consumer | Mọi việc chậm trong vòng này đều tính vào `max.poll.interval.ms` | [Consumer §3](fundamentals/consumers.md#3-poll-loop) |
| **Preferred leader** | Replica đầu tiên trong danh sách replica của partition | Broker vừa restart không tự lấy lại leader cho tới preferred election (lab K20) | [Replication §8](internals/replication.md#8-preferred-leader-va-can-bang-leader), [Cluster operations §5](operations/cluster_operations.md#5-leader-sau-khi-restart-va-preferred-leader-election) |
| **Principal** | Danh tính đã xác thực, ví dụ `User:alice` | ACL gán cho principal, không cho địa chỉ IP hay client id | [Production §6](operations/production.md#6-bao-mat-ma-hoa-xac-thuc-phan-quyen) |
| **Producer ID (PID)** | Định danh broker cấp cho producer idempotent | `producerId: -1` trong file log nghĩa là idempotence đã tắt (lab K2) | [Producer §8](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao) |
| **Pull query** | Truy vấn trạng thái hiện tại trong ksqlDB, trả kết quả rồi kết thúc | Sau khi restart server, query đã `RUNNING` nhưng pull query lỗi "not available yet" khoảng 30 s (lab K37) | [ksqlDB §4.2](ecosystem/ksqldb.md#42-pull-query-tra-cuu-trang-thai-hien-tai) |
| **Push query** | Truy vấn liên tục trong ksqlDB, đẩy kết quả khi có thay đổi | Mặc định bắt đầu từ bây giờ: 0 dòng với dữ liệu cũ, 5 dòng khi đặt `earliest` (lab K36) | [ksqlDB §4.1](ecosystem/ksqldb.md#41-query-bat-au-tu-bay-gio) |

## Q

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Quota window** | Cửa sổ thời gian broker dùng để tính tốc độ của client có quota | Khoảng 11 s: client ghi khoảng 10 MB rồi bị giữ khoảng 11 s, nên đo tốc độ phải tính từ đợt này tới đợt kia (lab K22) | [Cluster operations §8](operations/cluster_operations.md#8-quota-gioi-han-ung-dung-tham-lam) |

## R

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Rack awareness** | Đặt replica theo vùng lỗi (`broker.rack`) | Vùng lệch (az1, az1, az2) làm broker ở az2 nằm trong 6/6 partition, một broker khác không dẫn partition nào (lab K23) | [Cluster operations §9](operations/cluster_operations.md#9-rackaz-at-replica-theo-mien-loi) |
| **Rebalance** | Chia lại partition khi thành viên vào, ra hoặc subscription đổi | Kiểu rebalance quyết định cả nhóm dừng hay chỉ phần bị chuyển dừng (lab K9) | [Consumer §6](fundamentals/consumers.md#6-rebalance) |
| **Record** | Đơn vị dữ liệu: key, value, header, timestamp | Timestamp tương lai quá 1 giờ bị broker 4.x từ chối | [Architecture §3.2](fundamentals/architecture.md#32-record) |
| **Record cache (Streams)** | Bộ đệm gộp nhiều cập nhật cùng key trước khi ghi ra | Commit 30 s mặc định làm đầu ra ít hơn số cập nhật (lab K30) | [Kafka Streams §6](streams/kafka_streams.md#6-aggregation-va-record-cache) |
| **Repartition topic** | Topic nội bộ Streams hoặc ksqlDB tạo khi đổi key trước một thao tác có state | `GROUP BY` theo cột không phải key tạo repartition, theo key thì không (lab K36) | [Kafka Streams §4.1](streams/kafka_streams.md#41-oi-key-thi-phai-chia-lai-partition), [ksqlDB §5](ecosystem/ksqldb.md#5-key-partition-repartition) |
| **Replica** | Bản sao của một partition trên một broker | RF 3 trên 3 broker: mỗi broker giữ một bản của mọi partition | [Replication §1](internals/replication.md#1-bai-toan-mot-may-chet-thi-sao) |
| **REPLICA IDENTITY (Postgres)** | Cấu hình Postgres quyết định WAL ghi gì về dòng cũ | `DEFAULT`: `before` của update là `null`, của delete chỉ có khóa chính (lab K27); `FULL` ghi cả dòng nhưng WAL lớn hơn | [Connect §9.2](streams/connect.md#92-event-trong-the-nao) |
| **replica.lag.time.max.ms** | Follower không theo kịp quá thời gian này bị loại khỏi ISR (mặc định 30 s) | Broker đứng hình thì thường bị fence trước theo `broker.session.timeout.ms` (9 s) | [Replication §2](internals/replication.md#2-isr-ai-ang-theo-kip) |
| **Replication factor (RF)** | Số bản sao của mỗi partition | Topic nội bộ của Connect, DLQ, Schema Registry mặc định RF 3 (lab K24, K26, K33) | [Replication §1](internals/replication.md#1-bai-toan-mot-may-chet-thi-sao) |
| **Replication slot (Postgres)** | Vị trí đọc WAL của một consumer logic; Postgres giữ WAL tới khi slot xác nhận | Connector dừng thì WAL tăng (lab K27: 103 MB); bảng ít thay đổi làm slot đứng yên dù connector chạy | [Connect §9.4](streams/connect.md#94-replication-slot-giu-wal-cho-toi-khi-connector-xac-nhan) |
| **request.timeout.ms** | Thời gian client chờ phản hồi của một request (mặc định 30 s) | Leader chết đột ngột: producer đứng đúng khoảng này dù leader mới đã có (lab K18) | [Producer §7](fundamentals/producers.md#7-retry-va-cac-moc-thoi-gian), [Replication §6](internals/replication.md#6-bau-leader-khi-leader-chet) |
| **Retention** | Xóa dữ liệu cũ theo `retention.ms` hoặc `retention.bytes`, theo cả segment | Giới hạn 1 MB giữ 1.964.301 byte vì chỉ xóa nguyên segment (lab K14) | [Storage §5](internals/storage.md#5-retention-xoa-ca-segment-va-xoa-luc-nao), [Storage §5.2](internals/storage.md#52-retentionbytes-giu-nhieu-hon-nguong) |
| **Retry topic** | Topic chờ để thử lại record lỗi sau một khoảng trễ | Thử lại qua topic khác làm mất thứ tự với các record cùng key | [EDA §7.4](patterns/event_driven_architecture.md#74-retry-va-dead-letter-queue) |
| **Rolling restart** | Khởi động lại từng broker một | Phải dừng sạch: leader chuyển trong 0,07 s; kill thì producer đứng 30 s (lab K18) | [Cluster operations §10.1](operations/cluster_operations.md#101-tat-sach-khac-kill-the-nao) |

## S

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Saga** | Chuỗi transaction cục bộ, mỗi bước có hành động bù trừ | Hành động bù không phải rollback (tiền đã thu thì phải hoàn), và cũng có thể thất bại nên phải idempotent | [EDA §7.3](patterns/event_driven_architecture.md#73-saga) |
| **SASL/SCRAM** | Xác thực bằng tên và mật khẩu đã băm, user lưu trong metadata cụm | Sai mật khẩu: `SaslAuthenticationException`; đúng mật khẩu nhưng chưa có ACL: `TopicAuthorizationException` (lab K38) | [Production §6.2](operations/production.md#62-saslscram) |
| **Schema ID** | Số định danh toàn cục của một schema trong registry | Cùng schema đăng ký ở hai subject vẫn dùng chung ID (lab K33) | [Schema Registry §3](ecosystem/schema_registry.md#3-subject-version-schema-id) |
| **Schema Registry** | Dịch vụ lưu schema có version và kiểm tương thích | Lưu mọi thứ trong topic `_schemas` (1 partition, compact); registry sập thì client vẫn chạy nhờ cache | [Schema Registry §2](ecosystem/schema_registry.md#2-registry-luu-moi-thu-trong-mot-topic-kafka) |
| **Segment** | Một file log của partition, kèm file index | Roll theo kích thước (1 GB) hoặc tuổi (7 ngày); retention xóa nguyên segment | [Storage §2](internals/storage.md#2-nhin-vao-thu-muc-cua-mot-partition) |
| **Serde** | Cặp serializer và deserializer trong Kafka Streams | Cần ở mọi ranh giới ghi ra topic, kể cả topic nội bộ | [Kafka Streams §3.1](streams/kafka_streams.md#31-serde-o-moi-ranh-gioi) |
| **session.timeout.ms** | Thời gian không có heartbeat thì consumer bị coi là chết (mặc định 45 s, classic) | Static membership dựa vào nó để thành viên restart nhanh không gây rebalance (lab K12) | [Consumer §6.4](fundamentals/consumers.md#64-static-membership) |
| **Share group** | Nhiều consumer cùng đọc một partition, xác nhận từng record (KIP-932); preview 4.1, production 4.2 | Không giữ thứ tự; hợp hàng đợi công việc, không hợp khi cần thứ tự theo key | [Architecture §8](fundamentals/architecture.md#8-kafka-so-voi-cac-lua-chon-khac) |
| **Sink connector, source connector** | Connector ghi từ Kafka ra hệ ngoài, hoặc đọc từ hệ ngoài vào Kafka | Sink là một consumer group tên `connect-<connector>`; source tự quản lý offset nguồn | [Connect §2](streams/connect.md#2-bon-vai-worker-connector-task-converter), [Connect §5](streams/connect.md#5-sink-mot-consumer-group-ten-connect-connector) |
| **SMT (Single Message Transform)** | Biến đổi từng record trong Connect (đổi tên trường, định tuyến topic...) | Chỉ nhìn một record mỗi lần; việc cần state thuộc về Kafka Streams | [Connect §7](streams/connect.md#7-converter-va-smt) |
| **Snapshot (CDC)** | Debezium đọc toàn bộ bảng trước khi đọc WAL | Event snapshot có `op=r` (lab K27: 100 event) | [Connect §9.1](streams/connect.md#91-snapshot-roi-stream), [Connect §9.5](streams/connect.md#95-cac-che-o-snapshot) |
| **Soft delete, hard delete (schema)** | Xóa mềm ẩn schema khỏi danh sách; xóa cứng xóa hẳn | Phải xóa mềm trước; xóa cứng schema còn dữ liệu làm consumer dừng ngay (`Schema 5 not found`, lab K35) | [Schema Registry §10](ecosystem/schema_registry.md#10-xoa-schema-soft-delete-va-hard-delete) |
| **State store** | Kho trạng thái cục bộ của Kafka Streams (RocksDB mặc định), có changelog | Tên tự sinh dịch đi khi thêm một bước, làm store mới rỗng (lab K28) | [Kafka Streams §5](streams/kafka_streams.md#5-state-store-va-changelog), [Kafka Streams §4.2](streams/kafka_streams.md#42-ten-tu-sinh-dich-i-khi-them-mot-buoc) |
| **Static membership** | Consumer giữ danh tính qua restart bằng `group.instance.id` | Restart trong session timeout: 0 lần thu hồi so với 2 của thành viên động (lab K12) | [Consumer §6.4](fundamentals/consumers.md#64-static-membership) |
| **Stream time** | Đồng hồ của Kafka Streams: timestamp lớn nhất đã thấy | Chỉ tiến khi có record mới; ban đêm ít dữ liệu thì cửa sổ không đóng (lab K30) | [Kafka Streams §7.1](streams/kafka_streams.md#71-stream-time-chi-tien-khi-co-record-moi) |
| **Strict min ISR** | Quy tắc từ 3.7: high watermark không tiến khi ISR nhỏ hơn `min.insync.replicas` | Dữ liệu `acks=1` vẫn được nhận nhưng bị ẩn với consumer (lab K16) | [Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr) |
| **Subject** | Nhóm các version schema trong registry, mặc định `<topic>-value` | Đổi naming strategy là đổi subject: tương thích được kiểm trên subject mới | [Schema Registry §3](ecosystem/schema_registry.md#3-subject-version-schema-id), [Schema Registry §7](ecosystem/schema_registry.md#7-subject-naming-strategy) |
| **Suppress** | Chỉ phát kết quả cuối cùng của mỗi cửa sổ | Kết quả chỉ ra khi stream time vượt cuối cửa sổ cộng grace (lab K30) | [Kafka Streams §7.2](streams/kafka_streams.md#72-suppress-chi-phat-ket-qua-cuoi) |

## T

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Task (Connect)** | Đơn vị làm việc thật của một connector, chạy trên worker | `tasks.max` chỉ là giới hạn trên: FileStreamSource với 4 vẫn tạo 1 task (lab K24) | [Connect §2](streams/connect.md#2-bon-vai-worker-connector-task-converter) |
| **Task (Streams)** | Đơn vị xử lý của Kafka Streams, ứng với một partition của topic đầu vào | Một task cho mỗi partition của topic nguồn: topic 6 partition thì bản hoặc thread thứ 7 chỉ để dự phòng | [Kafka Streams §3](streams/kafka_streams.md#3-topology-task-va-thread) |
| **Throttle (replication)** | Giới hạn băng thông khi chuyển replica | Phải gỡ bằng `--verify`, nếu không nó còn giới hạn cả replication thường (lab K21) | [Cluster operations §4](operations/cluster_operations.md#4-chuyen-replica-giua-broker-reassignment-va-throttle) |
| **Tiered storage** | Đẩy segment cũ sang object storage, giữ phần gần ở đĩa local | Apache Kafka không kèm plugin lưu trữ từ xa; không dùng được cho topic compact | [Storage §9](internals/storage.md#9-tiered-storage-ay-segment-cu-sang-object-storage) |
| **Timestamp (record)** | Thời điểm gắn với record: `CreateTime` của producer hoặc `LogAppendTime` của broker | Timestamp tương lai giữ segment lâu hơn retention; từ 4.0 broker từ chối timestamp quá 1 giờ | [Storage §5.3](internals/storage.md#53-timestamp-tuong-lai-chan-retention) |
| **TLS** | Mã hóa kết nối giữa client và broker | Làm mất zero-copy (`sendfile`); hostname verification bật mặc định | [Production §6.1](operations/production.md#61-tls) |
| **Tombstone** | Record có value `null`, đánh dấu xóa key trong topic compact | Bị dọn sau `delete.retention.ms`, chỉ trong một lượt compaction sau (lab K15) | [Storage §7](internals/storage.md#7-compaction-giu-gia-tri-cuoi-cung-cua-moi-key) |
| **Topic** | Luồng sự kiện có tên, chia thành partition | Sự kiện cần đúng thứ tự với nhau phải cùng topic, cùng key | [Architecture §3.1](fundamentals/architecture.md#31-topic-partition-offset), [EDA §3](patterns/event_driven_architecture.md#3-thiet-ke-topic) |
| **Topology** | Đồ thị xử lý của một ứng dụng Kafka Streams | Đổi topology có thể đổi tên topic và store nội bộ (lab K28) | [Kafka Streams §3](streams/kafka_streams.md#3-topology-task-va-thread) |
| **Transaction** | Ghi nhiều partition và commit offset nguyên tử | Chỉ trong Kafka; transaction treo chặn mọi consumer `read_committed` (lab K6) | [Producer §9](fundamentals/producers.md#9-transaction) |
| **transactional.id** | Định danh ổn định của producer transactional qua các lần khởi động | Cần ACL `Write` trên chính nó, ngoài `Write` trên topic (lab K38) | [Producer §9](fundamentals/producers.md#9-transaction), [Production §6.3](operations/production.md#63-acl-mac-inh-la-tu-choi) |

## U

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **UDF** | Hàm người dùng viết bằng Java cho ksqlDB | Chạy bên trong task và có thể chạy lại khi xử lý lại, nên phải cho cùng kết quả với cùng đầu vào | [ksqlDB §8](ecosystem/ksqldb.md#8-udf-va-connector) |
| **Unclean leader election** | Bầu replica ngoài ISR làm leader khi không còn lựa chọn sạch | Mất dữ liệu đã ACK và offset bị dùng lại (lab K19: 50 record); bật cấu hình không bầu ngay, KRaft quét mỗi 5 phút | [Replication §7](internals/replication.md#7-unclean-leader-election-oi-du-lieu-lay-kha-nang-phuc-vu) |
| **Under-replicated partition (URP)** | Partition có ISR nhỏ hơn RF | Metric cảnh báo đầu tiên khi broker chậm hoặc chết | [Replication §10](internals/replication.md#10-theo-doi-replication) |

## W

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **WAL (Write-Ahead Log)** | Log ghi trước của database, nguồn của CDC | Postgres giữ WAL cho slot chưa xác nhận, có thể đầy đĩa (lab K27) | [Connect §9.4](streams/connect.md#94-replication-slot-giu-wal-cho-toi-khi-connector-xac-nhan) |
| **Window (tumbling, hopping, session)** | Cửa sổ thời gian để tính toán theo nhóm | Đóng theo stream time cộng grace, không theo đồng hồ thật | [Kafka Streams §7](streams/kafka_streams.md#7-thoi-gian-event-time-stream-time-grace), [ksqlDB §6](ecosystem/ksqldb.md#6-cua-so-thoi-gian) |
| **Wire format** | 1 byte magic, 4 byte schema ID, rồi dữ liệu đã tuần tự hóa | Một record Avro nhỏ chỉ 14 byte (lab K33); consumer không có registry thì không đọc được | [Schema Registry §4](ecosystem/schema_registry.md#4-wire-format-5-byte-au-moi-record) |
| **Worker** | Tiến trình JVM của Kafka Connect, chạy connector và task | Worker Connect 4.x cần Java 17 | [Connect §2](streams/connect.md#2-bon-vai-worker-connector-task-converter) |

## Z

| Thuật ngữ | Nghĩa | Dễ nhầm với | Đọc ở |
|---|---|---|---|
| **Zero-copy (sendfile)** | Byte đi thẳng từ page cache ra socket, không qua JVM | Mất tác dụng khi bật TLS | [Storage §10](internals/storage.md#10-vi-sao-thiet-ke-nhu-vay) |
| **ZooKeeper** | Hệ lưu metadata của Kafka trước KRaft | Bị gỡ ở 4.0; cụm cũ phải migrate trên 3.9 | [Architecture §3.4](fundamentals/architecture.md#34-kraft-thay-zookeeper) |
