---
title: "Kafka Production Operations – Performance, Monitoring & Security – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0 (KRaft) on Java 17/21/25; security measured with SASL/SCRAM and the StandardAuthorizer, TLS described; Kafka 3.x differences are marked"
source_count: 13
---
# Kafka Production Operations – Performance, Monitoring & Security – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Replication](../internals/replication.md), [Storage](../internals/storage.md), [Cluster operations](cluster_operations.md) · **Học tiếp:** [Event-driven architecture](../patterns/event_driven_architecture.md)

**Bài này dành cho ai:** người dựng và trực một cụm Kafka thật: chọn máy, đặt cấu hình, viết cảnh báo, bật bảo mật, và cần biết cấu hình nào thật sự đang có hiệu lực.

**Học xong bạn làm được:**

1. Đọc giá trị hiệu lực của một cấu hình broker và biết nó đến từ đâu (mặc định, file, động cho cả cụm, động cho một broker).
2. Viết bộ cảnh báo dựa trên triệu chứng mà người dùng thấy, kèm metric giúp tìm nguyên nhân.
3. Cấp quyền tối thiểu cho producer, consumer, producer transactional, và đoán trước lỗi khi thiếu quyền.

**Nguồn:** [Monitoring 4.4](https://kafka.apache.org/44/operations/monitoring/), [Hardware and OS 4.4](https://kafka.apache.org/44/operations/hardware-and-os/), [Java version 4.4](https://kafka.apache.org/44/operations/java-version/), [Broker configs 4.4](https://kafka.apache.org/44/configuration/broker-configs/), [SSL 4.4](https://kafka.apache.org/44/security/encryption-and-authentication-using-ssl/), [SASL 4.4](https://kafka.apache.org/44/security/authentication-using-sasl/), [Authorization and ACLs 4.4](https://kafka.apache.org/44/security/authorization-and-acls/), [Geo-replication 4.4](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [KIP-679](https://cwiki.apache.org/confluence/display/KAFKA/KIP-679%3A+Producer+will+enable+the+strongest+delivery+guarantee+by+default), [`StandardAuthorizer.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/metadata/src/main/java/org/apache/kafka/metadata/authorizer/StandardAuthorizer.java), [`KafkaApis.scala` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/core/src/main/scala/kafka/server/KafkaApis.scala), lab K38–K41 (`artifacts/runs/t03-ops-2026-12-30-r1`), dẫn chiếu K3, K17, K18, K20–K22 ở các bài trước.

<span id="what-production-operations"></span>

## 1. Bài toán: chạy 24/7 mà không đoán mò

Một cụm Kafka chạy trên máy thật có bốn việc phải làm đúng:

| Việc | Câu hỏi phải trả lời được |
|---|---|
| Máy và cấu hình | Máy đủ đĩa, RAM, file descriptor chưa? Cấu hình nào đang có hiệu lực? |
| Giám sát | Người dùng có đang thấy chậm hay lỗi không? Nếu có thì vì đâu? |
| Bảo mật | Ai đang kết nối? Họ được làm gì? Dữ liệu trên đường truyền có bị đọc trộm không? |
| Sự cố | Mất broker, mất ổ, mất cả trung tâm dữ liệu thì làm gì, mất bao lâu, mất bao nhiêu dữ liệu? |

Các thao tác ngày thứ hai (khởi động lại, chuyển partition, quota, rack) nằm ở [Cluster operations](cluster_operations.md). Bài này lo phần nền: máy, cấu hình, giám sát, bảo mật.

<span id="how-os-jvm-tuning"></span>

## 2. Máy chủ: đĩa, page cache, JVM

Kafka ghi log vào **page cache** của hệ điều hành và để hệ điều hành đẩy xuống đĩa; consumer đọc dữ liệu mới thường lấy thẳng từ page cache ([Storage mục 4](../internals/storage.md)). Vì thế RAM của broker chia hai phần:

- **Heap JVM**: nhỏ, vài GB. Tài liệu Kafka 4.4 đưa ví dụ `-Xms6g -Xmx6g` với G1.
- **Phần còn lại cho page cache**: càng nhiều thì consumer càng ít phải đọc đĩa. Đặt heap 30 GB trên máy 32 GB là tự lấy mất page cache.

```bash
# JVM mẫu trong tài liệu Kafka 4.4 (điểm bắt đầu, đo rồi mới chỉnh)
-Xms6g -Xmx6g -XX:MetaspaceSize=96m -XX:+UseG1GC -XX:MaxGCPauseMillis=20
-XX:InitiatingHeapOccupancyPercent=35 -XX:G1HeapRegionSize=16M
-Xlog:gc*:file=/var/log/kafka/gc.log:time,tags:filecount=10,filesize=100m
```

Kafka 4.4 hỗ trợ đầy đủ Java 17, 21, 25; tài liệu khuyến nghị chạy LTS mới nhất (Java 25), luôn ở bản vá mới nhất. Image `apache/kafka:4.4.0` dùng Java 25. Client và Kafka Streams vẫn chạy được trên Java 11.

Hệ điều hành:

| Thiết lập | Vì sao | Giá trị khởi đầu |
|---|---|---|
| File descriptor (`nofile`) | Mỗi segment (3 file: `.log`, `.index`, `.timeindex`) và mỗi kết nối là một descriptor | Tài liệu khuyến nghị ít nhất 100 000 |
| `vm.max_map_count` | Index được `mmap`; nhiều partition là nhiều vùng map | Theo dõi khi số partition mỗi broker lớn |
| Hệ thống file | XFS hoặc ext4, mount `noatime` | Tránh ghi thêm khi chỉ đọc |
| Swap | JVM bị swap là pause dài | `vm.swappiness` thấp |
| Đĩa | Kafka ghi tuần tự, đọc chủ yếu từ cache | Nhiều `log.dirs` trên nhiều ổ, hoặc RAID 10 |

Ước lượng file descriptor: (số partition × kích thước partition / kích thước segment × 3) cộng số kết nối. 2 000 partition, mỗi partition 50 segment, cộng 10 000 kết nối là khoảng 310 000.

<span id="how-broker-configuration-performance"></span>

## 3. Cấu hình broker và chuỗi giới hạn kích thước

### 3.1 Giá trị mặc định đáng biết (đọc trực tiếp từ broker 4.4)

Lab K39 đọc `kafka-configs --describe --all` của một broker 4.4 chưa chỉnh gì:

| Cấu hình | Mặc định | Ý nghĩa |
|---|---|---|
| `num.network.threads` | 3 | Thread đọc/ghi socket |
| `num.io.threads` | 8 | Thread xử lý request (ghi log, đọc log) |
| `queued.max.requests` | 500 | Hàng đợi request giữa hai nhóm thread trên |
| `socket.request.max.bytes` | 104 857 600 | Request lớn nhất broker nhận |
| `message.max.bytes` | 1 048 588 | Batch lớn nhất (1 MiB + 12 byte phần đầu log) |
| `replica.fetch.max.bytes` | 1 048 576 | Follower kéo mỗi lần (không chặn batch lớn hơn) |
| `log.retention.hours` | 168 | 7 ngày |
| `num.partitions` | 1 | Số partition khi topic được tạo tự động |

Ngoài ra nên đặt rõ (không phải mặc định): `auto.create.topics.enable=false` (topic do người tạo, có RF và cấu hình đúng), `default.replication.factor=3`, `min.insync.replicas=2` ([Replication mục 5](../internals/replication.md)).

`num.io.threads` và `num.network.threads` là thứ cần tăng khi metric `RequestHandlerAvgIdlePercent` và `NetworkProcessorAvgIdlePercent` thấp kéo dài (mục 5.1). Tăng khi chưa thấy bão hòa thì không được gì.

### 3.2 Một record lớn phải qua bốn cửa

Một record đi qua producer, broker (topic), follower, consumer; mỗi chỗ có giới hạn riêng. Lab K40 gửi một record 1 500 000 byte (dữ liệu ngẫu nhiên, không nén được):

| Thử | Kết quả |
|---|---|
| Producer mặc định (`max.request.size` 1 MiB) | `RecordTooLargeException: The message is 1500088 bytes when serialized which is larger than 1048576, which is the value of the max.request.size configuration.` (chặn **ở producer**, không gửi đi) |
| `max.request.size` 5 MiB, topic mặc định | `RecordTooLargeException: The request included a message larger than the max message size the server will accept.` (chặn **ở broker**) |
| Topic `max.message.bytes=5242880` | Ghi thành công |
| Consumer mặc định (`max.partition.fetch.bytes` 1 MiB) | Nhận được record 1 500 000 byte |
| Consumer với `max.partition.fetch.bytes=1024` | Vẫn nhận được |

Hai dòng cuối: giới hạn fetch là "mềm". Nếu batch đầu tiên lớn hơn giới hạn, broker vẫn trả nguyên batch đó để consumer không bị kẹt; follower cũng vậy với `replica.fetch.max.bytes`. Cái phải khớp là producer và topic; consumer và follower tự xoay xở.

Thay vì nâng giới hạn, cân nhắc **claim check**: lưu file lớn vào object storage, chỉ gửi đường dẫn qua Kafka ([Event-driven architecture mục 9](../patterns/event_driven_architecture.md)). Record lớn chiếm bộ nhớ ở producer (`buffer.memory`), broker và consumer, và làm chậm mọi record khác trong cùng partition.

<span id="how-thay-oi-cau-hinh-va-xoay-certificate-an-toan"></span>

## 4. Cấu hình động: giá trị nào đang thắng

Broker 4.4 lấy giá trị một cấu hình theo thứ tự ưu tiên:

```text
động, cho riêng broker này        (kafka-configs --entity-name 1)
  > động, mặc định cho cả cụm     (kafka-configs --entity-default)
    > tĩnh trong server.properties
      > mặc định của Kafka
```

Lab K39 với `log.cleaner.threads` (file tĩnh đặt 4, mặc định Kafka là 1):

| Bước | Giá trị hiệu lực | Nguồn (`synonyms` đầu tiên) |
|---|---|---|
| Ban đầu | 4 | `STATIC_BROKER_CONFIG` |
| Đặt mặc định cả cụm = 2 | 2 | `DYNAMIC_DEFAULT_BROKER_CONFIG` |
| Đặt riêng broker 1 = 3 | 3 | `DYNAMIC_BROKER_CONFIG` |
| Xóa giá trị riêng của broker 1 | 2 | `DYNAMIC_DEFAULT_BROKER_CONFIG` |

Hệ quả: sửa `server.properties` rồi khởi động lại mà broker không đổi thường là vì còn một giá trị động cũ đang thắng. Giá trị động nằm trong metadata của cụm (KRaft), không nằm trong file nào trên máy.

```bash
# luôn xem giá trị hiệu lực và nguồn của nó trước khi đổi
kafka-configs.sh --bootstrap-server b1:9092 --command-config admin.properties \
  --describe --entity-type brokers --entity-name 1 --all | grep log.cleaner.threads
# quay lui một giá trị riêng: xóa nó, đừng đặt lại "giá trị cũ" bằng tay
kafka-configs.sh ... --alter --entity-type brokers --entity-name 1 --delete-config log.cleaner.threads
```

Không phải cấu hình nào cũng đổi động được. Lab K39 thử đổi `auto.create.topics.enable`: `InvalidRequestException: Cannot update these configs dynamically: [auto.create.topics.enable]`; giá trị vẫn `false`. Cột "Update Mode" trong [broker configs](https://kafka.apache.org/44/configuration/broker-configs/) cho biết: `read-only` (phải khởi động lại), `per-broker`, `cluster-wide`.

### 4.1 Xoay certificate

Keystore và truststore của từng listener đổi động được với tiền tố `listener.name.<listener>.ssl.*`. Đổi CA phải qua một giai đoạn tin cả hai:

1. Phát truststore chứa **CA cũ và CA mới** tới mọi broker và client.
2. Thay keystore từng broker bằng certificate ký bởi CA mới (SAN đúng hostname trong `advertised.listeners`).
3. Thay certificate của client.
4. Chỉ sau khi không còn ai dùng CA cũ mới bỏ nó khỏi truststore.

Cảnh báo trước ngày hết hạn certificate: kết nối đang mở vẫn chạy tiếp, chỉ kết nối **mới** thất bại, nên sự cố thường lộ ra lúc một broker khởi động lại.

<span id="how-monitoring-jmx-prometheus"></span>

## 5. Giám sát

Metric của broker phơi qua JMX; thường dùng JMX exporter (Java agent) để Prometheus lấy. Tên metric sau exporter phụ thuộc luật đổi tên của exporter: xem `/metrics` thật trước khi viết cảnh báo. Cổng metric và JMX chỉ mở trong mạng quản trị.

<span id="critical-broker-metrics"></span>

### 5.1 Metric quan trọng

| Metric (JMX) | Bình thường | Bất thường nghĩa là |
|---|---|---|
| `kafka.controller:type=KafkaController,name=ActiveControllerCount` | Tổng cả cụm = 1 | 0: không có controller; metadata không đổi được |
| `...KafkaController,name=OfflinePartitionsCount` | 0 | Partition không có leader: không đọc ghi được |
| `...KafkaController,name=ActiveBrokerCount`, `FencedBrokerCount` | Khớp số broker | Broker bị fence không nhận leadership ([Replication mục 2](../internals/replication.md)) |
| `kafka.server:type=ReplicaManager,name=UnderMinIsrPartitionCount` | 0 | `acks=all` bị từ chối; `acks=1` bị ẩn ([Replication mục 5](../internals/replication.md)) |
| `...ReplicaManager,name=UnderReplicatedPartitions` | 0 | Follower tụt lại; kiểm tra broker, đĩa, mạng |
| `kafka.log:type=LogManager,name=OfflineLogDirectoryCount` | 0 | Một ổ hỏng |
| `kafka.server:type=KafkaRequestHandlerPool,name=RequestHandlerAvgIdlePercent` | Cao | Thấp kéo dài: thread I/O bão hòa |
| `kafka.network:type=SocketServer,name=NetworkProcessorAvgIdlePercent` | Cao | Thấp kéo dài: thread mạng bão hòa |
| `kafka.network:type=RequestMetrics,name=TotalTimeMs,request=Produce` (và `FetchConsumer`) | Ổn định | Độ trễ mà client thấy |
| `kafka.controller:type=KafkaController,name=MetadataErrorCount` | 0 | Lỗi khi xử lý metadata log |

`TotalTimeMs` tách thành các phần, đọc chúng để khoanh vùng:

```text
TotalTimeMs = RequestQueueTimeMs   chờ thread I/O rảnh          → tăng: thread I/O bão hòa
            + LocalTimeMs          leader ghi/đọc log           → tăng: đĩa, nén lại, CPU
            + RemoteTimeMs         chờ follower (acks=all)      → tăng: follower chậm (lab K17)
            + ResponseQueueTimeMs  chờ thread mạng nhận trả lời
            + ResponseSendTimeMs   gửi trả lời
```

<span id="consumer-lag-monitoring"></span>

### 5.2 Lag của consumer

**Lag** = log end offset − offset đã commit, theo từng partition. Ba điều làm con số này gây hiểu lầm:

- Lag tính theo **số record**, không theo thời gian. 10 000 record lag là 1 giây với topic bận, là 3 giờ với topic thưa. Cảnh báo nên dựa vào **thời gian** (tuổi của record cũ nhất chưa xử lý) hoặc tốc độ lag tăng.
- Commit là lúc ứng dụng nói "xong", không phải lúc xử lý xong thật ([Consumer mục 4](../fundamentals/consumers.md)).
- Lag tổng của group che lag dồn vào **một** partition.

Lab K41 minh họa điểm cuối. 120 000 record vào topic 12 partition, một nửa mang cùng key `hot`; một group 3 consumer, mỗi record xử lý 0,2 ms:

| | Record ở partition lớn nhất | Consumer giữ partition đó xong lúc | Hai consumer kia xong lúc | Cả group xong |
|---|---|---|---|---|
| Key `hot` chiếm 50% | 65 257 (partition 6; 11 partition còn lại khoảng 5 000) | 19,0 s | 6,8 s và 6,9 s | 19,5 s |
| Key đều | khoảng 10 000 mỗi partition | | | 14,4 s |

Hai consumer ngồi không 12 giây trong khi một consumer gánh 79 885 record. Thêm consumer không giúp gì: một partition chỉ một consumer trong group. Cảnh báo theo lag tối đa **mỗi partition**, không chỉ tổng; và sửa ở thiết kế key ([Event-driven architecture mục 4](../patterns/event_driven_architecture.md)).

```bash
kafka-consumer-groups.sh --bootstrap-server b1:9092 --command-config admin.properties \
  --describe --group order-processor
```

<span id="alert-theo-slo-va-quy-trinh-triage"></span>

### 5.3 Cảnh báo theo SLO

**SLO** là mục tiêu người dùng cần, ví dụ "99,9% Produce dưới 100 ms trong 30 ngày". Gọi người trực khi **triệu chứng** vi phạm SLO (độ trễ, lỗi, lag theo thời gian); metric **nguyên nhân** (URP, idle thấp, đĩa) để chẩn đoán hoặc tạo ticket.

| Tín hiệu | Mức | Kiểm tra trước khi hành động |
|---|---|---|
| Produce/Fetch p99 hoặc tỉ lệ lỗi vượt SLO | Gọi người trực | Phần nào của `TotalTimeMs` tăng; broker nào; thay đổi gần nhất |
| `OfflinePartitionsCount > 0` | Gọi người trực | Broker nào vắng; leader/ISR/ELR ([Replication mục 6](../internals/replication.md)) |
| `UnderMinIsrPartitionCount > 0` | Gọi người trực | Broker/đĩa/mạng lỗi; đừng hạ `min.insync.replicas` để "chữa" |
| `UnderReplicatedPartitions > 0` kéo dài | Ticket | Đang reassign hay restart? Throttle còn sót ([Cluster operations mục 4](cluster_operations.md))? |
| Đĩa sắp đầy (dự báo theo tốc độ tăng) | Ticket hoặc gọi | Retention, lưu lượng tăng, replica đang chuyển |
| Lag theo thời gian vượt SLO | Gọi chủ consumer | Lỗi ứng dụng, partition lệch (lab K41), độ trễ fetch |

Khi có sự cố: xác nhận tác động và phạm vi; dừng các thay đổi không cần thiết; khoanh vùng bằng `TotalTimeMs`, replication, đĩa/mạng/CPU, metric controller; chỉ làm thao tác có đường lui; không "chữa" bằng tắt durability hay nhảy offset khi chưa ai duyệt việc mất dữ liệu.

<span id="how-security-tls-sasl"></span>

## 6. Bảo mật: mã hóa, xác thực, phân quyền

Ba lớp, mỗi lớp trả lời một câu hỏi khác:

| Lớp | Câu hỏi | Cơ chế |
|---|---|---|
| Mã hóa | Ai đọc trộm được trên đường truyền? | TLS |
| Xác thực | Ai đang kết nối? | mTLS, SASL (SCRAM, OAUTHBEARER, GSSAPI, PLAIN) |
| Phân quyền | Người đó được làm gì? | ACL + `StandardAuthorizer` |

Mỗi listener chọn một giao thức: `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT`, `SASL_SSL`. Production dùng `SASL_SSL` hoặc `SSL` (mTLS) cho client; lab K38 dùng `SASL_PLAINTEXT` chỉ để đo xác thực và phân quyền.

<span id="tls-setup"></span>

### 6.1 TLS

```properties
listeners=SASL_SSL://:9094,CONTROLLER://:9093
advertised.listeners=SASL_SSL://b1.kafka.example.com:9094
ssl.keystore.location=/etc/kafka/certs/b1.keystore.p12
ssl.keystore.password=${file:/etc/kafka/secrets.properties:keystore}
ssl.truststore.location=/etc/kafka/certs/truststore.p12
ssl.client.auth=none                 # required nếu dùng mTLS làm xác thực
ssl.enabled.protocols=TLSv1.3,TLSv1.2
```

`ssl.endpoint.identification.algorithm` mặc định `https`: client kiểm tên máy trong certificate (SAN) khớp tên nó kết nối. Tài liệu Kafka ghi rõ: tắt kiểm tra này (đặt rỗng) thường chỉ là cách nhanh nhất để "chạy cho được", và mở đường cho tấn công xen giữa. Sửa SAN, DNS hoặc `advertised.listeners` thay vì tắt.

<span id="sasl-authentication"></span>

### 6.2 SASL/SCRAM

SCRAM không gửi mật khẩu thô (trao đổi challenge–response), nhưng vẫn cần TLS để chống nghe lén phiên. Credential lưu trong metadata KRaft.

```properties
# broker
sasl.enabled.mechanisms=SCRAM-SHA-512
listener.name.sasl_ssl.scram-sha-512.sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required;
# client
security.protocol=SASL_SSL
sasl.mechanism=SCRAM-SHA-512
sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="app" password="${file:/run/secrets/kafka:password}";
```

```bash
# tạo hoặc đổi mật khẩu user trên cụm đang chạy
kafka-configs.sh --bootstrap-server b1:9094 --command-config admin.properties \
  --alter --entity-type users --entity-name app \
  --add-config 'SCRAM-SHA-512=[iterations=8192,password=...]'
# user cho kết nối giữa broker phải có trước khi broker chạy: kafka-storage.sh format --add-scram
```

Lab K38 tạo ba user bằng lệnh trên rồi kết nối bằng mật khẩu sai: `SaslAuthenticationException: Authentication failed during authentication due to invalid credentials with SASL mechanism SCRAM-SHA-512`.

| Cơ chế | Hợp khi | Chú ý |
|---|---|---|
| SCRAM-SHA-512 | Không có hạ tầng định danh riêng | Mật khẩu mạnh, xoay định kỳ |
| OAUTHBEARER | Đã có IdP (OIDC) | Cấu hình JWKS, issuer, audience; bản mặc định "unsecured" chỉ cho dev |
| GSSAPI (Kerberos) | Tổ chức đã chạy Kerberos/AD | DNS, đồng hồ, keytab phải đúng |
| mTLS | Đã có PKI cho dịch vụ | Principal lấy từ DN của certificate (`ssl.principal.mapping.rules`) |
| PLAIN | Hệ thống cũ | Mật khẩu nằm trong cấu hình broker; chỉ qua TLS |

<span id="acls-authorization"></span>

### 6.3 ACL: mặc định là từ chối

```properties
authorizer.class.name=org.apache.kafka.metadata.authorizer.StandardAuthorizer
super.users=User:admin
# allow.everyone.if.no.acl.found: không đặt = false = từ chối khi không có ACL nào
```

Lab K38 bật `StandardAuthorizer`, chưa có ACL nào, rồi cấp dần:

| Bước | Kết quả |
|---|---|
| `alice` (đã xác thực, chưa có ACL) produce vào `orders` | `TopicAuthorizationException: Not authorized to access topics: [orders]` |
| Cấp `alice` quyền `Write` trên `orders`; producer thường và producer idempotent | Cả hai thành công |
| `alice` dùng producer transactional (`transactional.id=tx-alice`) | `TransactionalIdAuthorizationException` |
| Cấp thêm `Write` trên transactional ID `tx-alice` | Thành công |
| `bob` có `Read` trên `orders`, consume trong group `billing` | `GroupAuthorizationException: Not authorized to access group: billing` |
| Cấp thêm `Read` trên group `billing` | Thành công |
| `bob` (chỉ có `Read`) produce | `TopicAuthorizationException` |
| `carol` có `Write` với tiền tố `logs-` (`--resource-pattern-type prefixed`) | Ghi được `logs-app`, `logs-db`; `orders` bị từ chối |

Bảng quyền tối thiểu:

| Vai | Quyền |
|---|---|
| Producer | `Write` trên topic (idempotent không cần gì thêm: broker chấp nhận `IdempotentWrite` trên cluster **hoặc** `Write` trên bất kỳ topic nào) |
| Producer transactional | Thêm `Write` trên transactional ID |
| Consumer trong group | `Read` trên topic **và** `Read` trên group |
| Consumer gửi offset trong transaction (consume–transform–produce) | Thêm `Read` trên group cho `sendOffsetsToTransaction` |
| Kafka Streams | `Read`/`Write` trên topic nguồn/đích; quyền tạo, đọc, ghi topic nội bộ (tiền tố `<application.id>-`), hoặc tạo sẵn chúng để khỏi cấp quyền tạo; `Read` trên group `<application.id>`; quyền trên transactional ID nếu bật EOS. Streams protocol có bảng quyền riêng ([Streams security 4.4](https://kafka.apache.org/44/streams/developer-guide/security/)) |

```bash
kafka-acls.sh --bootstrap-server b1:9094 --command-config admin.properties \
  --add --allow-principal User:billing --operation Read --topic orders --group billing
kafka-acls.sh ... --add --allow-principal User:logs --operation Write \
  --topic logs- --resource-pattern-type prefixed
kafka-acls.sh ... --list
```

ACL theo tiền tố tiện, nhưng tiền tố quá ngắn (`l`) cấp rộng hơn ý định. Quản lý ACL bằng file trong git và một pipeline áp dụng, không gõ tay.

<span id="how-operational-runbooks"></span>

## 7. Runbook

Mỗi runbook ghi: điều kiện trước, ai duyệt, lệnh quan sát, tiêu chí dừng và quay lui, bằng chứng sau khi làm. Các thao tác thường gặp và số đo của chúng:

| Thao tác | Ở đâu | Điều đã đo |
|---|---|---|
| Khởi động lại broker theo vòng | [Cluster operations mục 10](cluster_operations.md) | Dừng sạch: leader chuyển trong 0,07 s; kill: producer đứng 30 s (lab K18) |
| Bầu lại preferred leader | [Cluster operations mục 5](cluster_operations.md) | Broker khởi động lại không lấy lại leader cho tới khi bầu (lab K20) |
| Chuyển partition có throttle | [Cluster operations mục 4](cluster_operations.md) | Throttle còn sau khi chuyển xong, tới khi `--verify` (lab K21) |
| Tăng số partition | [Producer](../fundamentals/producers.md) | Key đổi partition, thứ tự theo key bị phá (lab K3) |
| Quota | [Cluster operations mục 8](cluster_operations.md) | Quota tính theo từng broker (lab K22) |
| Đổi cấu hình | Mục 4 ở trên | Giá trị động thắng file tĩnh (lab K39) |

<span id="how-disaster-recovery-mirrormaker-2"></span>

## 8. Khôi phục sau thảm họa

Định nghĩa trước **RPO** (mất tối đa bao nhiêu dữ liệu) và **RTO** (ngừng tối đa bao lâu). MirrorMaker 2 chép bất đồng bộ nên RPO lớn hơn 0: bằng độ trễ chép lúc cụm chính chết. Offset của consumer ở cụm đích khác cụm nguồn; MM2 dịch offset qua checkpoint (mặc định mỗi 60 s, `sync.group.offsets.enabled` mặc định `false`).

Chuyển sang cụm dự phòng:

1. Dừng producer và consumer ở cụm chính (tránh hai nơi cùng ghi).
2. Xác nhận độ trễ chép và tuổi checkpoint nằm trong RPO đã duyệt.
3. Kiểm tên topic ở cụm đích (mặc định `<cụm nguồn>.<topic>`), schema ([Schema Registry mục 11](../ecosystem/schema_registry.md)), ACL, offset đã dịch.
4. Chạy consumer với đúng group ID ở cụm đích, rồi chuyển producer.
5. Quay về cụm chính là một lần chuyển đổi riêng, có kế hoạch riêng.

Không dùng `--reset-offsets --to-latest` thay cho dịch offset: nó bỏ qua toàn bộ backlog chưa xử lý. Chi tiết MM2, Cluster Linking, stretch cluster ở [Cluster operations mục 12](cluster_operations.md); MM2 chạy trên Connect ([Connect mục 12](../streams/connect.md)).

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| Dựa vào page cache thay vì cache riêng | Đọc mới không chạm đĩa; heap nhỏ, GC ngắn | Heap quá lớn tự giết hiệu năng |
| Cấu hình động trong metadata KRaft | Đổi không cần khởi động lại, áp cho cả cụm | File tĩnh không còn là nguồn sự thật (lab K39) |
| Giới hạn fetch là mềm | Consumer không bao giờ kẹt vì một batch lớn | Bộ nhớ consumer phải chịu được batch lớn nhất (lab K40) |
| Mặc định từ chối khi bật authorizer | Quên cấp quyền là lỗi rõ ràng, không lộ dữ liệu | Phải cấp đủ quyền cho group, transactional ID (lab K38) |
| Partition là đơn vị song song | Mở rộng tuyến tính khi key đều | Key nóng giới hạn cả group (lab K41) |

<span id="trade-offs"></span>

## 10. Chọn cấu hình

| Mục tiêu | Cấu hình | Cái giá |
|---|---|---|
| Không lộ dữ liệu | `SASL_SSL`/mTLS, hostname verification bật, ACL từ chối mặc định | Vận hành PKI, xoay certificate |
| Ít người được làm nhiều | Quyền tối thiểu theo bảng mục 6.3, ACL trong git | Thêm bước khi có ứng dụng mới |
| Record lớn | Claim check; nếu buộc phải gửi: `max.request.size` (producer) + `max.message.bytes` (topic) | Bộ nhớ ở mọi khâu |
| Thấy sự cố trước người dùng | Cảnh báo triệu chứng + lag theo thời gian mỗi partition | Phải đặt SLO |
| Đổi cấu hình an toàn | Đọc `--describe --all` trước/sau; quay lui bằng `--delete-config` | Thêm bước kiểm tra |
| DR với RPO nhỏ | MM2 hoặc Cluster Linking, đo độ trễ chép, diễn tập | RPO vẫn > 0 |

<span id="real-world-production-checklist"></span>

## 11. Checklist và chẩn đoán

Trước khi lên production:

- Dung lượng: lưu lượng đỉnh và tăng trưởng, số partition, đĩa cho retention, file descriptor.
- Miền lỗi: RF 3, `min.insync.replicas` 2, rack, unclean tắt.
- Client: `acks=all`, idempotence; consumer commit sau khi xử lý, xử lý idempotent.
- Bảo mật: TLS + SASL hoặc mTLS, ACL từ chối mặc định, bí mật không nằm trong git.
- Giám sát: metric mục 5.1, lag theo thời gian mỗi partition, dashboard có nhãn cụm.
- Runbook: khởi động lại, chuyển partition, hỏng đĩa, hết hạn certificate, quay lui.
- DR: RPO/RTO, dịch offset, đã diễn tập.

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Sửa `server.properties` mà broker không đổi | Giá trị động cũ đang thắng | `kafka-configs --describe --all`, cột nguồn (lab K39) |
| `RecordTooLargeException ... max.request.size` | Giới hạn producer | `max.request.size`, claim check (lab K40) |
| `RecordTooLargeException ... server will accept` | Giới hạn topic/broker | `max.message.bytes` của topic (lab K40) |
| `TopicAuthorizationException` | Thiếu `Read`/`Write` trên topic | `kafka-acls --list --topic` (lab K38) |
| `GroupAuthorizationException` | Có quyền topic, thiếu quyền group | ACL trên group (lab K38) |
| `TransactionalIdAuthorizationException` | Thiếu `Write` trên transactional ID | ACL transactional ID (lab K38) |
| `SaslAuthenticationException` | Sai mật khẩu, sai cơ chế, user chưa tạo | `kafka-configs --describe --entity-type users` |
| Lag tổng nhỏ nhưng một consumer chậm mãi | Key nóng | Record mỗi partition (lab K41) |
| Kết nối mới thất bại, kết nối cũ vẫn chạy | Certificate hết hạn | Ngày hết hạn trong keystore |
| `RequestQueueTimeMs` tăng, idle thấp | Thread I/O bão hòa | `num.io.threads`, CPU, đĩa |

## 12. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới vì sao broker Kafka nên có heap nhỏ trên một máy nhiều RAM.
2. Lab K39: vì sao xóa giá trị riêng của broker 1 cho ra 2 chứ không phải 4?
3. Một consumer trong group `billing` có `Read` trên topic `orders` nhưng vẫn lỗi. Thiếu gì?
4. Lab K40: vì sao consumer đặt `max.partition.fetch.bytes=1024` vẫn nhận được record 1,5 MB?
5. Lag tổng của một group là 5 000 và đang giảm. Có thể kết luận mọi thứ ổn không?
6. **Dự đoán (chưa chạy trong lab):** lab K38, nếu đặt `allow.everyone.if.no.acl.found=true` rồi cấp `bob` quyền `Read` trên `orders`, user `alice` (không có ACL nào trên `orders`) còn ghi được vào `orders` không?
7. **Phát biểu sai:** "Bật TLS rồi thì có thể tắt hostname verification cho nhanh, dữ liệu vẫn được mã hóa." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K41, nếu dùng 12 consumer thay vì 3, group xong sau khoảng bao lâu?

**Sai câu nào thì đọc lại:** câu 1 → mục 2; câu 2 → mục 4; câu 3, 6 → mục 6.3; câu 4 → mục 3.2; câu 5, 8 → mục 5.2; câu 7 → mục 6.1.

??? note "Đáp án"
    1. Kafka dựa vào page cache của hệ điều hành để consumer đọc dữ liệu mới mà không chạm đĩa. RAM cho heap là RAM bị lấy khỏi page cache; heap lớn còn làm GC dài hơn. *(Cơ chế; tài liệu Kafka đưa ví dụ heap 6 GB.)*
    2. Thứ tự ưu tiên: riêng broker > mặc định cả cụm > tĩnh. Xóa giá trị riêng thì giá trị mặc định cả cụm (2) còn đó và thắng giá trị tĩnh (4). *(Đo được: lab K39.)*
    3. `Read` trên group `billing`. *(Đo được: lab K38, `GroupAuthorizationException` rồi thành công sau khi cấp.)*
    4. Giới hạn fetch là mềm: nếu batch đầu tiên lớn hơn giới hạn, broker vẫn trả nguyên batch để consumer không kẹt. *(Đo được: lab K40.)*
    5. Không: lag tổng có thể che một partition dồn lag (key nóng), và lag theo số record không cho biết record cũ nhất đã chờ bao lâu. *(Đo được: lab K41, hai consumer xong ở giây 7, một consumer ở giây 19.)*
    6. Không: `allow.everyone.if.no.acl.found` chỉ áp khi tài nguyên **không có ACL nào**. `orders` đã có ACL (của `bob`) nên mọi người không có ACL phù hợp đều bị từ chối. *(Suy luận từ tài liệu authorizer; chưa đo.)*
    7. Mã hóa vẫn còn, nhưng client không kiểm mình đang nói chuyện với ai: kẻ đứng giữa với một certificate hợp lệ bất kỳ có thể giả làm broker và đọc mọi thứ. *(Cơ chế; tài liệu Kafka cảnh báo đúng điều này.)*
    8. Vẫn khoảng 13–14 s: consumer giữ partition 6 phải xử lý 65 257 record × 0,2 ms = 13 s, thêm consumer không chia nhỏ được một partition. *(Suy luận từ số đo K41; chưa đo với 12 consumer.)*

**Sau khi đối chiếu:** nếu sai câu 2 hoặc 3, chạy lại K39 hoặc K38 và đọc từng bước trong `result.json`.

## 13. Thử trên máy

```bash
python docs/kafka/labs/run_ops_lab.py --run --output artifacts/runs/<run-id>
```

Thử thêm một bước vào K38: cấp `alice` quyền `Read` trên `orders` nhưng với `--deny-principal User:alice --operation Read` cùng lúc, để thấy deny thắng allow.

!!! note "Kafka 3.x khác gì"
    - Cụm ZooKeeper (tới 3.9) dùng `AclAuthorizer` (ACL lưu trong ZooKeeper) và tạo user SCRAM qua ZooKeeper; KRaft dùng `StandardAuthorizer` và lưu cả hai trong metadata log. ZooKeeper bị gỡ ở 4.0.
    - Từ 2.8, producer idempotent không còn cần quyền `IdempotentWrite` trên cluster; `Write` trên một topic là đủ (KIP-679). Từ 3.0 idempotence bật mặc định.
    - Kafka 4.0 trở đi broker cần Java 17; client vẫn chạy Java 11.

<span id="nguon-tham-khao-chinh-thuc"></span>

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Event-driven architecture](../patterns/event_driven_architecture.md): thiết kế topic, key và sự kiện.
- [Cluster operations](cluster_operations.md): thao tác ngày thứ hai có số đo.
- [Connect](../streams/connect.md), [Schema Registry](../ecosystem/schema_registry.md): hai thành phần thường chạy cạnh cụm production.
