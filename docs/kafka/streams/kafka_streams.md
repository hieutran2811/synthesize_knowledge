---
title: "Kafka Streams – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka Streams 4.4.0 with the classic rebalance protocol (the client default); the streams protocol (KIP-1071) is described, not measured; Kafka 3.x differences are marked"
source_count: 11
---
# Kafka Streams – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Consumer](../fundamentals/consumers.md) (group, rebalance), [Producer](../fundamentals/producers.md) (transaction), [Storage](../internals/storage.md) (mục 7 về compaction) · **Học tiếp:** [ksqlDB](../ecosystem/ksqldb.md), [Event-driven architecture](../patterns/event_driven_architecture.md)

**Bài này dành cho ai:** lập trình viên JVM viết ứng dụng đọc Kafka, tính toán (lọc, đếm, join, cửa sổ thời gian) rồi ghi lại Kafka, và cần biết khi nào kết quả bị trùng, bị thiếu, hoặc trạng thái bị mất khi đổi code.

**Học xong bạn làm được:**

1. Đọc một topology và nói nó tạo những topic nội bộ nào, task nào, và vì sao.
2. Dự đoán kết quả của window và join khi dữ liệu đến trễ hoặc sai thứ tự, dựa vào stream time.
3. Chọn at-least-once hay exactly-once, đặt tên tài nguyên nội bộ, và ước lượng thời gian phục hồi trạng thái.

**Nguồn:** [Streams core concepts 4.4](https://kafka.apache.org/44/streams/core-concepts/), [Streams architecture 4.4](https://kafka.apache.org/44/streams/architecture/), [Streams DSL 4.4](https://kafka.apache.org/44/streams/developer-guide/dsl-api/), [Configuring a Streams application 4.4](https://kafka.apache.org/44/streams/developer-guide/config-streams/), [Streams Rebalance Protocol 4.4](https://kafka.apache.org/44/streams/developer-guide/streams-rebalance-protocol/), [Streams upgrade guide 4.4](https://kafka.apache.org/44/streams/upgrade-guide/), [KIP-1071](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1071%3A+Streams+Rebalance+Protocol), [KIP-1111](https://cwiki.apache.org/confluence/display/KAFKA/KIP-1111%3A+Enforcing+Explicit+Naming+for+Kafka+Streams+Internal+Topics), [`StreamsConfig.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/streams/src/main/java/org/apache/kafka/streams/StreamsConfig.java), [`KStreamWindowAggregate.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/streams/src/main/java/org/apache/kafka/streams/kstream/internals/KStreamWindowAggregate.java), [`KTableSuppressProcessorSupplier.java` @4.4.0](https://github.com/apache/kafka/blob/4.4.0/streams/src/main/java/org/apache/kafka/streams/kstream/internals/suppress/KTableSuppressProcessorSupplier.java), lab K29, K31 (`artifacts/runs/t03-eco-2026-12-30-r1`), K28 (`-r2`), K30, K32 (`-r3`).

<span id="what-kafka-streams-la-gi"></span>

## 1. Bài toán: tính toán liên tục trên dữ liệu đang chảy

Một consumer bình thường đọc từng record rồi làm gì đó. Bài toán khó hơn khi kết quả phụ thuộc **nhiều** record: đếm đơn theo khu vực, tổng tiền mỗi phút, ghép đơn hàng với thông tin khách. Khi đó chương trình phải nhớ trạng thái (bộ đếm, bảng khách), và trạng thái đó phải sống sót khi chương trình chết, khi chạy thêm bản thứ hai, khi bản thứ hai nhận một nửa việc.

**Kafka Streams** là một thư viện Java giải quyết đúng chuyện đó. Nó không phải một cụm máy riêng như Flink hay Spark: bạn nhúng thư viện vào ứng dụng của mình, chạy bao nhiêu bản tùy ý. Các bản cùng `application.id` tự chia việc với nhau như một consumer group. Trạng thái được giữ cục bộ trên đĩa (RocksDB) và sao lưu liên tục vào Kafka, nên bản nào chết thì bản khác dựng lại được.

| | Kafka Streams | Flink | ksqlDB |
|---|---|---|---|
| Hình thức | Thư viện trong ứng dụng JVM | Cụm riêng (JobManager, TaskManager) | Server SQL chạy Kafka Streams bên trong |
| Nguồn dữ liệu | Kafka | Kafka, file, CDC, JDBC… | Kafka |
| Trạng thái sao lưu ở | Topic changelog trong Kafka | Checkpoint ra object storage | Topic changelog |
| Triển khai | Như mọi microservice | Vận hành cụm Flink | Vận hành cụm ksqlDB |

<span id="components-core-abstractions"></span>

## 2. KStream, KTable, GlobalKTable

Cùng một topic có thể được đọc theo hai cách:

- **KStream**: mỗi record là một sự kiện độc lập. "Khách k1 mua 100k", rồi "khách k1 mua 50k": hai sự kiện, tổng là 150k.
- **KTable**: mỗi record là trạng thái mới nhất của một key. "Số dư k1 = 100k", rồi "số dư k1 = 50k": số dư hiện tại là 50k, bản trước bị thay. Record value `null` (tombstone) nghĩa là key bị xóa.

Đó là **tính hai mặt stream–table**: một bảng là kết quả của việc áp lần lượt các thay đổi; một luồng thay đổi là lịch sử của một bảng. Đếm một KStream theo key cho ra một KTable; `toStream()` biến KTable thành luồng các lần cập nhật.

- **GlobalKTable**: một KTable mà **mọi** bản ứng dụng đều có đủ toàn bộ dữ liệu (không chia partition). Join với nó không cần cùng key, nhưng mỗi bản phải chứa cả bảng và phải đọc lại cả bảng khi khởi động. Chỉ dùng cho bảng nhỏ (danh mục sản phẩm, tỷ giá).

<span id="how-topology-builder-dsl"></span>

## 3. Topology, task và thread

Code DSL dựng một **topology**: đồ thị các bước xử lý từ topic nguồn tới topic đích.

```java
StreamsBuilder b = new StreamsBuilder();
b.stream("orders", Consumed.with(Serdes.String(), Serdes.String()))       // key = mã khách, value = "r2:..."
 .selectKey((k, v) -> v.split(":")[0])                                  // đổi key sang khu vực
 .groupByKey(Grouped.with("by-region", Serdes.String(), Serdes.String()))
 .count(Named.as("count-by-region"),
        Materialized.<String, Long, KeyValueStore<Bytes, byte[]>>as("counts-by-region"))
 .toStream()
 .to("orders-per-region", Produced.with(Serdes.String(), Serdes.Long()));

Properties p = new Properties();
p.put(StreamsConfig.APPLICATION_ID_CONFIG, "order-stats");    // tên group + tiền tố topic nội bộ
p.put(StreamsConfig.BOOTSTRAP_SERVERS_CONFIG, "kafka:9092");
KafkaStreams app = new KafkaStreams(b.build(p), p);
app.start();
```

Topology được cắt thành các **sub-topology** tại mỗi topic trung gian. Mỗi sub-topology nhân lên thành các **task**: một task cho mỗi partition của topic nguồn. Task là đơn vị chia việc: mỗi task gắn với đúng một partition (của mỗi topic nguồn trong sub-topology đó) và có state store riêng. Các task được chia cho các **stream thread** (`num.stream.threads`, mặc định 1) của mọi bản ứng dụng.

Hệ quả: topic nguồn có 6 partition thì có tối đa 6 task cho sub-topology đó; chạy bản thứ 7 hay thread thứ 7 không làm nhanh hơn, chỉ để dự phòng.

`Topology.describe()` in ra cấu trúc này. Đọc nó trước khi triển khai là cách rẻ nhất để biết ứng dụng tạo topic nội bộ nào.

<span id="serdes-schema"></span>

### 3.1 Serde ở mỗi ranh giới

**Serde** (serializer + deserializer) phải khớp ở mọi chỗ byte đi qua: topic nguồn, topic repartition, state store, changelog, topic đích. `default.key.serde`/`default.value.serde` chỉ là dự phòng; khai báo rõ bằng `Consumed.with`, `Grouped.with`, `Materialized.with`, `Produced.with` ở từng chỗ tránh được lỗi `ClassCastException` lúc chạy.

Record không giải mã được thì `deserialization.exception.handler` quyết định. Mặc định là `LogAndFailExceptionHandler`: thread chết, ứng dụng dừng. Đổi sang `LogAndContinueExceptionHandler` là bỏ record đó (metric `dropped-records`); chỉ làm thế khi đã có nơi lưu lại record lỗi.

## 4. Repartition và tên tài nguyên nội bộ

### 4.1 Đổi key thì phải chia lại partition

Đếm theo khu vực cần mọi record của một khu vực đi tới **cùng một task**. Nhưng record trong topic nguồn được chia partition theo key cũ (mã khách). Sau `selectKey`, Kafka Streams không thể đếm tại chỗ; nó ghi các record (với key mới) sang một **topic repartition**, rồi đọc lại từ đó. Producer chia partition theo key mới, nên mọi record của `r2` rơi vào cùng partition, cùng task.

`selectKey` một mình không tạo repartition. Chỉ khi bước sau cần dữ liệu nhóm theo key (`groupByKey`, `groupBy`, join), Streams mới chèn topic repartition. `mapValues` không đổi key nên không bao giờ gây repartition; `map` thì có thể.

Bước đếm giữ một state store, và store được sao lưu vào một **topic changelog**. Lab K28 với topology ở trên (tên tự sinh): hai topic `app28u-KSTREAM-AGGREGATE-STATE-STORE-0000000004-repartition` và `...-0000000004-changelog`. Topic repartition mượn tên của store vì `groupByKey` không được đặt tên.

### 4.2 Tên tự sinh dịch đi khi thêm một bước

Nếu không đặt tên, Streams đánh số mọi node theo thứ tự tạo: `KSTREAM-SOURCE-0000000000`, `KSTREAM-KEY-SELECT-0000000002`, `KSTREAM-AGGREGATE-STATE-STORE-0000000003`… Topic nội bộ lấy tên theo đó: `<application.id>-KSTREAM-AGGREGATE-STATE-STORE-0000000003-changelog`.

Thêm một `filter` ở đầu topology làm mọi số phía sau tăng một. Tên store, tên changelog, tên repartition đều đổi. Lab K28 chạy 1000 record, rồi thêm một `filter` và chạy tiếp 1000 record nữa:

| | Tên tự sinh | Tên đặt rõ |
|---|---|---|
| Topic nội bộ sau lần chạy 2 | 4: cặp `...-0000000004-*` cũ thành mồ côi, thêm cặp `...-0000000005-*` mới | 2: vẫn `app28n-by-region-repartition` và `app28n-counts-by-region-changelog` |
| Tổng bộ đếm ở topic đích sau 2000 record | 1000 (mỗi khu vực 250) | 2000 (mỗi khu vực 500) |

Với tên tự sinh, `filter` mới làm store đổi từ `...-0000000004` thành `...-0000000005`. Streams coi đó là một store mới, rỗng; offset của topic nguồn thì vẫn còn (cùng `application.id`), nên 1000 record đầu không được đọc lại. Bộ đếm chỉ còn phần đếm sau khi đổi code, **không có lỗi hay cảnh báo nào** lúc chạy. Với tên đặt rõ, cùng thay đổi đó không chạm tới store.

Cách chặn từ gốc: đặt `ensure.explicit.internal.resource.naming=true` (Kafka 4.1+, KIP-1111). Lab K28 cho thấy một cái bẫy ở chính cờ này:

| Cách đặt cờ | Topology tên tự sinh | Topology tên rõ |
|---|---|---|
| Chỉ trong `Properties` truyền cho `KafkaStreams` | Vẫn chạy (RUNNING sau 1,2 s), cờ không có tác dụng | Chạy |
| Qua `new StreamsBuilder(new TopologyConfig(new StreamsConfig(props)))` | `build()` ném `TopologyException: Invalid topology: Following changelog topic(s) has not been named: ...` | Chạy |

Lý do (đọc mã nguồn 4.4): kiểm tra nằm trong `InternalStreamsBuilder.buildAndOptimizeTopology()` và đọc cờ từ `TopologyConfig` của builder. `new StreamsBuilder()` không tham số dùng cấu hình mặc định, nên cờ đặt ở chỗ khác không bao giờ tới được đó.

```java
StreamsBuilder b = new StreamsBuilder(new TopologyConfig(new StreamsConfig(props)));   // cờ mới có tác dụng
```

Đặt tên cho: `Grouped.with("tên", …)` (topic repartition), `Materialized.as("tên")` (store và changelog), `Repartitioned.as`, `StreamJoined.withStoreName`, `Suppressed.withName`.

<span id="how-state-stores"></span>

## 5. State store và changelog

Mỗi task có state store riêng, mặc định RocksDB nằm dưới `state.dir` (mặc định `/tmp/kafka-streams`, nên đổi sang ổ bền). Mỗi lần store thay đổi, thay đổi đó cũng được ghi vào topic changelog (compact). Changelog là bản sao lưu: task chuyển sang máy khác thì máy mới đọc changelog để dựng lại store.

Đọc lại bao nhiêu phụ thuộc vào việc máy đó đã có store cũ chưa. Khi đóng sạch, Streams ghi một file **checkpoint** ghi offset changelog đã có trong store; lần sau chỉ cần đọc phần sau offset đó. Lab K31 (200 000 key):

| Lần khởi động | Record đọc lại từ changelog | Thời gian khôi phục | Tới RUNNING |
|---|---|---|---|
| Lần đầu (dựng store, xử lý 200 000 record) | 0 | | 1,0 s |
| Giữ nguyên thư mục state (checkpoint còn) | 0 | khoảng 0,2 s | 42,3 s |
| Xóa thư mục state (`cleanUp()`) | 200 000 | khoảng 0,3 s | 44,2 s |

Hai điều từ bảng. Checkpoint còn thì không phải đọc lại gì. Và với 200 000 key, khôi phục chỉ mất khoảng 0,3 s; gần hết 42–44 s là chờ rebalance: theo mặc định Kafka Streams không rời group khi đóng (để khởi động lại nhanh không gây rebalance), nên group chờ phiên của bản cũ hết hạn (`session.timeout.ms` 45 s) rồi mới giao task. Khôi phục chỉ thành phần chính khi changelog lên hàng GB.

Thời gian khôi phục tăng theo kích thước changelog. Ba cách rút ngắn:

- **Standby replica** (`num.standby.replicas`, mặc định 0): một bản khác giữ sẵn bản sao store và đọc changelog liên tục. Task chuyển sang đó gần như không phải đọc lại.
- **Ổ bền cho `state.dir`**: pod Kubernetes khởi động lại với cùng volume thì giữ được checkpoint.
- **Warmup** (`max.warmup.replicas` 2, `acceptable.recovery.lag` 10 000, `probing.rebalance.interval.ms` 10 phút): bộ chia việc chỉ giao task cho bản có store đủ mới, trong lúc chờ thì làm ấm bản khác.

**Interactive Queries**: `app.store(...)` đọc state store cục bộ. Mỗi bản chỉ có store của task nó giữ, nên trả lời truy vấn "khu vực r2 có bao nhiêu đơn" phải hỏi `queryMetadataForKey` xem bản nào giữ key đó rồi chuyển tiếp qua HTTP (`application.server`). Trong lúc rebalance hoặc khôi phục, store có thể chưa sẵn sàng.

<span id="how-ktable-aggregations"></span>

## 6. Aggregation và record cache

`count`, `reduce`, `aggregate` phát ra một bản cập nhật mỗi khi giá trị của key thay đổi. Nhưng giữa store và topic đích có một **record cache** (`statestore.cache.max.bytes`, mặc định 10 MB cho cả ứng dụng): các cập nhật liên tiếp của cùng key được gộp, chỉ bản cuối được ghi khi cache đầy hoặc khi commit (`commit.interval.ms`, mặc định 30 s).

Lab K30: cùng một chuỗi 8 sự kiện vào cửa sổ 10 giây (grace 5 s), không cache cho ra 7 bản cập nhật, mỗi sự kiện được nhận một bản, gần như tức thì. Cache mặc định với commit 30 s chỉ cho ra 3: `a@0=4` và `a@10=2` cùng lúc ở giây 29,4, rồi `a@40=1` ở giây 59,5. Các giá trị trung gian (`a@0=1`, `a@0=2`, `a@0=3`, `a@10=1`) không bao giờ ra topic.

Cache làm giảm số bản ghi xuống topic đích và changelog, nhưng làm kết quả xuất hiện muộn tới một chu kỳ commit. Muốn mọi cập nhật hiện ngay (ví dụ trong test), đặt cache 0. Muốn **một** kết quả cuối cho mỗi cửa sổ thì cache không đủ; dùng `suppress` (mục 7.2).

<span id="how-windowing"></span>

## 7. Thời gian: event time, stream time, grace

### 7.1 Stream time chỉ tiến khi có record mới

Mỗi record mang một timestamp (mặc định: timestamp producer gán, hoặc do `TimestampExtractor` lấy từ nội dung). Kafka Streams xếp record vào cửa sổ theo **event time** đó, không theo giờ hệ thống.

**Stream time** của một task là timestamp lớn nhất task đã thấy. Nó không lùi và **không tự tiến theo đồng hồ**: không có record mới thì stream time đứng yên, dù đồng hồ đã qua hàng giờ.

Một cửa sổ `[start, end)` **đóng** khi stream time ≥ `end + grace`. Record đến sau khi cửa sổ của nó đóng bị bỏ (metric `dropped-records-total`).

Lab K30 gửi các sự kiện cho key `a` theo thứ tự sau (số là giây event time), cửa sổ tumbling 10 giây:

```text
gửi:          1   2   3   12   4   16   5   (chờ 12 giây đồng hồ)   40
stream time:  1   2   3   12  12   16  16                            40
```

| | `grace` 0 | `grace` 5 s |
|---|---|---|
| Sự kiện `4` (trễ, stream time 12) | Cửa sổ [0,10) đã đóng ở 10 → bỏ | Đóng ở 15 > 12 → nhận, đếm [0,10) = 4 |
| Sự kiện `5` (trễ, stream time 16) | Bỏ | 16 ≥ 15 → bỏ |
| `dropped-records-total` | 2 | 1 |

Từ Kafka 3.0, `TimeWindows.of(size)` (grace mặc định 24 giờ) bị khai tử và tới 4.0 thì bị gỡ; phải chọn rõ `ofSizeWithNoGrace` hoặc `ofSizeAndGrace`. Grace dài thì nhận được nhiều sự kiện trễ hơn nhưng giữ store lâu hơn và kết quả cuối ra muộn hơn.

<span id="phat-ket-qua-cuoi-bang-suppress"></span>

### 7.2 `suppress`: chỉ phát kết quả cuối

`suppress(Suppressed.untilWindowCloses(...))` giữ các bản cập nhật trong bộ nhớ và chỉ phát **một** kết quả cho mỗi cửa sổ, khi cửa sổ đóng. "Đóng" vẫn tính theo stream time.

Lab K30 với grace 5 s và suppress: sau sự kiện `16`, cửa sổ [0,10) đóng và được phát ngay (`a@0=4`). Cửa sổ [10,20) chứa `12` và `16` lẽ ra đóng ở 25, nhưng trong 12 giây đồng hồ chờ không có record nào, stream time đứng ở 16: chỉ 1 kết quả (`a@0=4`) được phát trong lúc chờ. Chỉ khi sự kiện `40` tới, stream time nhảy lên 40, cửa sổ [10,20) mới được phát (`a@10=2`).

!!! warning "Dễ nhầm"
    Cửa sổ cuối cùng của một luồng sẽ **không bao giờ** được phát nếu không còn record nào tới sau nó, dù chờ bao lâu. Với luồng thưa (ít sự kiện), `suppress` có thể giữ kết quả hàng giờ. Cách xử lý thường gặp là định kỳ gửi một record "nhịp tim" vào mọi partition để đẩy stream time.

Buffer của `suppress` nằm trong bộ nhớ (có changelog để khôi phục). `BufferConfig.unbounded()` có thể làm hết heap; `maxBytes(...).shutDownWhenFull()` dừng ứng dụng khi đầy thay vì âm thầm phát sớm; `emitEarlyWhenFull()` thì phát sớm, mất tính "kết quả cuối".

<span id="how-joins"></span>

## 8. Join

| Join | Cần cửa sổ? | Cần cùng partition? | Bên nào kích hoạt kết quả |
|---|---|---|---|
| KStream–KStream | Có (`JoinWindows`) | Có | Cả hai |
| KStream–KTable | Không | Có | Chỉ bên stream |
| KStream–GlobalKTable | Không | Không | Chỉ bên stream |
| KTable–KTable (kể cả theo khóa ngoại) | Không | Có / không (khóa ngoại tự repartition) | Cả hai |

### 8.1 Stream–table join chỉ nhìn bảng tại thời điểm record stream tới

Join KStream–KTable là phép tra cứu: mỗi record của stream tra bảng **tại thời điểm nó được xử lý**. Cập nhật bảng không tự phát kết quả cho các record stream đã qua. Lab K32 gửi lần lượt cho cùng khách `c1`:

| Thứ tự | Record | Inner join | Left join |
|---|---|---|---|
| 1 | đơn `o1` (chưa có khách) | không có | `o1+null` |
| 2 | khách `Alice` | không có (bên bảng không kích hoạt) | không có |
| 3 | đơn `o2` | `o2+Alice` | `o2+Alice` |
| 4 | khách cập nhật `Alice-2` | không có | không có |
| 5 | đơn `o3` | `o3+Alice-2` | `o3+Alice-2` |
| 6 | tombstone khách (xóa) | không có | không có |
| 7 | đơn `o4` | không có | `o4+null` |

Đơn `o1` không bao giờ được ghép với `Alice`, dù `Alice` tới ngay sau đó: join không quay lại các record stream đã qua. Nếu cần "chờ khách tới rồi mới ghép", phải dùng join stream–stream có cửa sổ (cả hai bên kích hoạt) hoặc tự giữ đơn trong state store.

Bảng KTable lấy giá trị theo thứ tự timestamp. Khi bản ghi bảng và bản ghi stream đến gần nhau, Streams chọn record có timestamp nhỏ hơn trước giữa các partition của một task; `max.task.idle.ms` (mặc định 0) cho phép chờ partition chưa có dữ liệu để bớt lệch thứ tự, đổi lại tăng độ trễ.

### 8.2 Co-partitioning: Streams không phải lúc nào cũng kiểm

Join theo key chỉ đúng khi hai topic có **cùng số partition** và cùng cách chia (cùng partitioner, cùng kiểu key). Bản ghi của khách `c7` nằm ở partition `hash(c7) % số partition`; hai topic khác số partition thì cùng một key rơi vào hai số partition khác nhau, tức hai task khác nhau, và không bao giờ gặp nhau.

Kafka Streams có bộ kiểm (`CopartitionedTopicsEnforcer`, ném `TopologyException: Topics not co-partitioned`), nhưng ở 4.4 nó chỉ được gọi khi topology **có topic repartition**: `RepartitionTopics.setup()` ghi log "Skipping the repartition topic validation since there are no repartition topics" và bỏ qua. Một join stream–table đọc thẳng hai topic nguồn thì không có topic repartition nào.

Lab K32 gửi 20 khách rồi 20 đơn (mỗi khách một đơn):

| Topic đơn / topic khách | Ứng dụng | Inner join ghép được |
|---|---|---|
| 2 / 2 partition | RUNNING | 20 / 20 |
| 2 / 3 partition | RUNNING, không lỗi, không cảnh báo | **6 / 20** |

Với 2/3 partition, left join phát 40 bản ghi cho 20 đơn, 34 trong số đó với khách `null`. Số bản ghi gấp đôi chưa được giải thích trong lab này; điều chắc chắn là kết quả sai mà ứng dụng không báo gì.

Cách phòng: kiểm số partition của mọi cặp topic join khi triển khai (hoặc trong test tích hợp), tạo topic cùng số partition, hoặc `repartition(Repartitioned.numberOfPartitions(n))` một bên (khi đó có topic repartition và bộ kiểm chạy), hoặc dùng GlobalKTable nếu bảng nhỏ. [ksqlDB](../ecosystem/ksqldb.md) thì từ chối ngay lúc tạo query (lab K37).

<span id="how-configuration-startup"></span>

## 9. At-least-once và exactly-once

### 9.1 Một lần commit gồm những gì

Theo nhịp `commit.interval.ms`, mỗi task: đẩy cache xuống store, flush producer (record ra topic đích và changelog), rồi commit offset topic nguồn. Ứng dụng chết giữa hai lần commit thì lần sau đọc lại từ offset đã commit: mọi record xử lý sau lần commit cuối được xử lý lần nữa.

- **`at_least_once`** (mặc định): commit mỗi 30 s. Xử lý lại tạo bản trùng ở topic đích.
- **`exactly_once_v2`**: mọi thứ của một lần commit (record đầu ra, changelog, offset nguồn) nằm trong một transaction. Chết giữa chừng thì transaction bị hủy, consumer `read_committed` không thấy phần bị hủy. Mặc định `commit.interval.ms` thành 100 ms. (`exactly_once` và `exactly_once_beta` cũ bị gỡ ở 4.0.)

Lab K29: 20 000 record, ứng dụng vừa chép record sang topic đích vừa đếm theo key; JVM bị dừng đột ngột (`Runtime.halt`) sau 12 000 record, rồi chạy lại tới hết:

| | Commit | Record ở topic đích (`read_committed`) | Bản trùng | Tổng bộ đếm |
|---|---|---|---|---|
| `at_least_once` | 30 000 ms (mặc định) | 31 820 | 11 820 | 20 000 |
| `at_least_once` | 2 000 ms | 20 394 | 394 | 20 000 |
| `exactly_once_v2` | 100 ms (mặc định khi bật EOS) | 20 000 | 0 | 20 000 |

Đọc bảng:

- Commit 30 s: JVM dừng ở khoảng giây thứ 6, trước lần commit đầu, nên lần chạy lại xử lý lại cả 20 000 record. 11 820 record đã ra topic trước khi dừng thành bản trùng (ít hơn 12 000 vì vài trăm record cuối còn trong bộ đệm producer lúc JVM chết).
- Commit 2 s: chỉ phần sau lần commit cuối bị xử lý lại (lần chạy lại xử lý 8 500 record thay vì 8 000), còn 394 bản trùng. Số bản trùng xấp xỉ số record xử lý từ lần commit cuối.
- Bộ đếm trong state store đúng 20 000 ở cả ba dòng. Cache được đẩy xuống store và changelog trong cùng bước commit với offset, nên lần dừng rơi giữa hai commit không làm lệch bộ đếm; bản trùng nằm ở **topic đầu ra**, nơi record đã gửi đi không rút lại được. At-least-once không bảo đảm điều này mọi lúc: dừng đúng giữa bước flush changelog và bước commit offset vẫn có thể đếm trùng.
- `exactly_once_v2`: lần chạy lại xử lý 8 044 record (44 record của transaction dang dở bị hủy rồi xử lý lại), topic đầu ra có đúng 20 000 record.

Cả ba lần chạy lại đều mất khoảng 42 giây mới RUNNING: group chờ phiên của bản đã chết hết hạn (`session.timeout.ms` 45 s) rồi mới chia lại task.

Exactly-once chỉ bao những gì nằm trong Kafka. Ứng dụng gọi REST, ghi database hay gửi email trong `foreach`/`peek` thì những việc đó vẫn có thể lặp lại khi xử lý lại.

### 9.2 Cấu hình đáng đặt rõ

```java
p.put(StreamsConfig.PROCESSING_GUARANTEE_CONFIG, StreamsConfig.EXACTLY_ONCE_V2);
p.put(StreamsConfig.REPLICATION_FACTOR_CONFIG, 3);              // topic nội bộ; mặc định -1 = theo broker
p.put(StreamsConfig.NUM_STANDBY_REPLICAS_CONFIG, 1);            // classic protocol
p.put(StreamsConfig.STATE_DIR_CONFIG, "/var/lib/kafka-streams"); // ổ bền, mỗi bản một thư mục
p.put(StreamsConfig.APPLICATION_SERVER_CONFIG, "host:8080");    // nếu dùng Interactive Queries
p.put("ensure.explicit.internal.resource.naming", true);
// cờ trên chỉ có tác dụng khi builder được dựng với cấu hình này (mục 4.2, lab K28);
// chỉ đưa vào Properties của KafkaStreams thì không kiểm gì
StreamsBuilder b = new StreamsBuilder(new TopologyConfig(new StreamsConfig(p)));
```

| Ranh giới lỗi | Cấu hình | Mặc định |
|---|---|---|
| Byte không giải mã được | `deserialization.exception.handler` | `LogAndFailExceptionHandler` (dừng) |
| Code của bạn ném lỗi | `processing.exception.handler` (Kafka 3.9+) | Dừng |
| Ghi ra topic lỗi | `production.exception.handler` | Dừng |
| Lỗi thoát khỏi thread | `setUncaughtExceptionHandler` | `SHUTDOWN_CLIENT` |

Handler "log rồi chạy tiếp" biến lỗi thành mất dữ liệu trong im lặng. Chỉ dùng khi có nơi ghi lại record lỗi và có người xem.

<span id="streams-rebalance-protocol-kafka-42"></span>

## 10. Rebalance: classic và streams protocol

Mặc định (`group.protocol=classic`), các bản ứng dụng chia task qua giao thức consumer group cũ: một bản làm leader, chạy bộ chia task (`HighAvailabilityTaskAssignor`) ngay trong ứng dụng.

Kafka 4.2 đưa **Streams Rebalance Protocol** (KIP-1071) lên mức production-ready: broker tính việc chia task, rebalance theo từng bước nhỏ thay vì dừng cả group. Phía client vẫn mặc định `classic`; muốn dùng phải đặt `group.protocol=streams`, broker và client đều từ 4.2.

| | `classic` | `streams` |
|---|---|---|
| Ai chia task | Bản leader trong ứng dụng | Group coordinator trên broker |
| Công cụ | `kafka-consumer-groups.sh` | `kafka-streams-groups.sh` |
| `num.standby.replicas`, `session.timeout.ms` | Cấu hình ở client | Cấu hình ở group (`streams.num.standby.replicas`), client bỏ qua |
| Static membership | Có | Từ 4.4 (cần broker và client 4.4+) |
| Chuyển đổi | | Offline: dừng mọi bản, đổi `group.protocol`, chạy lại |

Kafka 4.4 thêm bộ chia task tùy biến phía broker (KIP-1357) và static membership cho streams protocol. Bài này và lab K28–K32 dùng `classic`.

<span id="topology-test-deployment"></span>

## 11. Test và triển khai

`TopologyTestDriver` chạy topology không cần broker, với thời gian giả lập: đẩy record kèm timestamp, đọc đầu ra, kiểm store. Nên có test cho: record trễ và grace, tombstone, đổi key, serde lỗi, và một test so `Topology.describe()` với bản đã duyệt để phát hiện tên nội bộ bị dịch.

Khi triển khai:

- mọi bản cùng ứng dụng dùng cùng `application.id`; đổi `application.id` là tạo ứng dụng mới, đọc lại từ đầu với store rỗng;
- mỗi bản một `state.dir` riêng; hai bản dùng chung thư mục thì một bản không khởi động được (khóa thư mục);
- rolling restart từng bản một, chờ bản đó RUNNING (khôi phục xong) rồi mới sang bản tiếp.

<span id="why-kafka-streams-design-choices"></span>

## 12. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| Thư viện, không phải cụm | Triển khai như mọi ứng dụng; không có hạ tầng riêng | Chỉ đọc/ghi Kafka; mọi bản phải là JVM |
| State cục bộ + changelog trong Kafka | Đọc state nhanh như bộ nhớ/đĩa cục bộ; không cần database ngoài | Khôi phục tỉ lệ với kích thước changelog (lab K31) |
| Repartition qua topic | Chia lại dữ liệu bằng chính Kafka, chịu lỗi sẵn | Thêm một lượt ghi/đọc mỗi lần đổi key (lab K28) |
| Stream time theo dữ liệu | Kết quả xác định, chạy lại cho cùng kết quả | Luồng thưa giữ kết quả cuối vô thời hạn (lab K30) |
| Record cache | Ít bản ghi xuống changelog và topic đích | Kết quả trễ tới một chu kỳ commit (lab K30) |
| Exactly-once bằng transaction | Không trùng với `read_committed` | Độ trễ commit, transaction coordinator, chỉ trong Kafka (lab K29) |

<span id="trade-offs"></span>

## 13. Chọn cấu hình

| Mục tiêu | Cấu hình | Cái giá |
|---|---|---|
| Không trùng ở topic đích | `exactly_once_v2`, consumer `read_committed` | Commit 100 ms nhiều transaction hơn; side effect ngoài Kafka vẫn lặp |
| Ít trùng khi at-least-once | `commit.interval.ms` vài giây | Commit nhiều hơn, cache gộp ít hơn |
| Đổi code không mất state | Đặt tên mọi tài nguyên + `ensure.explicit.internal.resource.naming`, truyền vào `StreamsBuilder` qua `TopologyConfig` (đặt riêng trong Properties thì không có tác dụng, lab K28) | Phải đặt tên khắp nơi |
| Chuyển task nhanh | `num.standby.replicas=1`, `state.dir` trên ổ bền | Gấp đôi đĩa và lưu lượng changelog |
| Nhận sự kiện trễ | `ofSizeAndGrace` với grace bằng độ trễ thực tế | Store giữ lâu hơn, kết quả cuối ra muộn hơn |
| Một kết quả mỗi cửa sổ | `suppress(untilWindowCloses(maxBytes(...).shutDownWhenFull()))` | Cần nhịp tim cho luồng thưa; tốn bộ nhớ |

<span id="real-world"></span>

## 14. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Sau khi deploy, bộ đếm quay về gần 0 | Tên nội bộ tự sinh bị dịch; hoặc đổi `application.id` | So `Topology.describe()` hai bản; topic nội bộ mồ côi |
| Bản ghi trùng ở topic đích sau sự cố | `at_least_once`, chết giữa hai commit | `processing.guarantee`, `commit.interval.ms` |
| Kết quả cửa sổ cuối không bao giờ ra | `suppress` chờ stream time, không có record mới | Thời điểm record cuối; nhịp tim |
| Sự kiện trễ bị mất | Grace quá ngắn | Metric `dropped-records-total` |
| Kết quả ra chậm 30 s | Record cache + commit 30 s | `statestore.cache.max.bytes`, `commit.interval.ms` |
| Join thiếu kết quả, không lỗi gì | Hai topic join khác số partition, topology không có repartition nên không bị kiểm | Số partition các topic nguồn (lab K32) |
| Khởi động lại mất hàng chục phút | Đọc lại cả changelog (mất `state.dir`) | Thư mục state có bền không; standby |
| Join thiếu kết quả dù bảng có dữ liệu | Record stream tới trước bản ghi bảng | Timestamp hai bên; `max.task.idle.ms` |
| Thread chết vì một record hỏng | `LogAndFailExceptionHandler` mặc định | Handler; record lỗi ở offset nào |

## 15. Kiểm tra hiểu bài (Feynman)

1. Giải thích stream–table duality bằng ví dụ sổ ngân hàng.
2. Topic nguồn 4 partition, chạy 3 bản ứng dụng, mỗi bản 2 thread. Có bao nhiêu task, bao nhiêu thread không có việc?
3. Vì sao `selectKey` rồi `groupByKey` tạo một topic repartition, còn `mapValues` rồi `groupByKey` thì không?
4. Lab K28: vì sao thêm một `filter` ở đầu topology làm bộ đếm mất phần đã đếm?
5. Cửa sổ 1 phút, grace 0, `suppress(untilWindowCloses)`. Sự kiện cuối cùng trong ngày lúc 23:59:30. Kết quả cửa sổ 23:59 được phát lúc nào?
6. **Dự đoán (chưa chạy trong lab):** lab K29 `at_least_once` với `commit.interval.ms=30000`, nếu JVM bị dừng sau 70 000 record (35 giây ở 2000 record/s) thay vì 12 000, có khoảng bao nhiêu bản trùng?
7. **Phát biểu sai:** "Bật `exactly_once_v2` thì email gửi trong `foreach` cũng chỉ gửi một lần." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K32, nếu bản ghi khách `Alice` có timestamp **nhỏ hơn** đơn `o1` nhưng được gửi **sau** `o1`, inner join có ra `o1+Alice` không?

**Sai câu nào thì đọc lại:** câu 1 → mục 2; câu 2 → mục 3; câu 3, 4 → mục 4; câu 5 → mục 7; câu 6, 7 → mục 9; câu 8 → mục 8.1.

??? note "Đáp án"
    1. Sổ ghi từng giao dịch là stream; số dư hiện tại là table. Cộng dồn các giao dịch ra số dư; nhìn chuỗi số dư theo thời gian thì thấy lại các thay đổi. *(Cơ chế.)*
    2. 4 task (một mỗi partition), 6 thread; 2 thread không có task. *(Cơ chế.)*
    3. Đếm theo key cần mọi record cùng key ở cùng task. `selectKey` đổi key nên record không còn nằm đúng partition; `mapValues` giữ nguyên key, record đã ở đúng chỗ. *(Đo được: lab K28, topology tạo topic `...-repartition`.)*
    4. Store, changelog và topic repartition mang tên đánh số theo thứ tự node; thêm một node làm tên đổi, Streams coi là store mới rỗng, trong khi offset topic nguồn đã commit nên 1000 record đầu không được đọc lại. *(Đo được: lab K28, tổng 1000 thay vì 2000.)*
    5. Chỉ khi có một record với timestamp ≥ 00:00:00 hôm sau tới partition đó. Nếu không có record nào, kết quả không bao giờ ra. *(Đo được hiện tượng ở lab K30: chỉ 1 kết quả trong 12 giây chờ, cửa sổ [10,20) phải chờ tới khi sự kiện `40` tới.)*
    6. Lần commit đầu ở khoảng giây 30, tức khoảng 60 000 record; dừng ở 70 000 thì xử lý lại khoảng 10 000. Bản trùng xấp xỉ số record xử lý từ lần commit cuối, không phải toàn bộ. *(Suy luận từ cơ chế commit; lab K29 chỉ đo dừng trước lần commit đầu.)*
    7. Transaction của Kafka chỉ bao record ghi vào Kafka và offset. Email gửi trong `foreach` không nằm trong transaction; xử lý lại sau sự cố sẽ gửi lại. Muốn đúng phải ghi yêu cầu gửi email vào một topic rồi để dịch vụ gửi email khử trùng theo khóa. *(Cơ chế.)*
    8. Có thể có: Streams chọn record theo timestamp khi cả hai partition có dữ liệu sẵn; bản ghi khách timestamp nhỏ hơn được xử lý trước nếu nó đã nằm trong buffer lúc chọn. Nếu `o1` được xử lý xong trước khi bản ghi khách tới thì không. Kết quả phụ thuộc thời điểm tới, `max.task.idle.ms` giúp chờ. *(Suy luận; lab K32 chỉ gửi theo thứ tự timestamp tăng dần.)*

**Sau khi đối chiếu:** nếu sai câu 4 hoặc 5, chạy lại K28 hoặc K30 và đọc từng dòng đầu ra trong `result.json`.

## 16. Thử trên máy

```bash
python docs/kafka/labs/run_eco_lab.py --run --only K28,K29,K30,K31,K32 --output artifacts/runs/<run-id>
```

Thử đổi thời điểm dừng ở K29 (ví dụ sau 18 000 record với commit 2 s) để xem số bản trùng tỉ lệ với thời gian từ lần commit cuối, hoặc đổi grace của K30 thành 20 giây.

!!! note "Kafka 3.x khác gì"
    - `exactly_once` (v1) và `exactly_once_beta` bị gỡ ở 4.0; chỉ còn `at_least_once` và `exactly_once_v2`. Mọi API khai tử từ 3.6 trở về trước bị gỡ ở 4.0, trừ `JoinWindows.of()` và `JoinWindows#grace()`; `KStream#transformValues()` bị gỡ, thay bằng `processValues()`.
    - `TimeWindows.of()` (grace ngầm 24 giờ) khai tử từ 3.0, gỡ ở 4.0.
    - `processing.exception.handler` có từ 3.9; `ensure.explicit.internal.resource.naming` từ 4.1; Streams Rebalance Protocol thử nghiệm ở 4.1, production-ready ở 4.2.
    - Ứng dụng Kafka Streams 4.x cần Java 11+.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [ksqlDB](../ecosystem/ksqldb.md): cùng các khái niệm này, viết bằng SQL.
- [Kafka Connect](connect.md): đưa dữ liệu vào và ra Kafka.
- [Event-driven architecture](../patterns/event_driven_architecture.md): thiết kế topic, key và sự kiện.
