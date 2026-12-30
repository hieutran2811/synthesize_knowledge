---
title: "ksqlDB & Stream Processing SQL – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "ksqlDB in Confluent Platform 8.4.1 (built on Kafka 4.4), interactive mode, JSON values; Confluent recommends Flink for new stream processing workloads"
source_count: 6
---
# ksqlDB & Stream Processing SQL – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Kafka Streams](../streams/kafka_streams.md) (mục 2, 4, 7: stream/table, repartition, stream time) · **Học tiếp:** [Event-driven architecture](../patterns/event_driven_architecture.md), [Schema Registry](schema_registry.md)

**Bài này dành cho ai:** người đang vận hành hoặc phải quyết định có tiếp tục dùng ksqlDB, và người muốn hiểu một câu SQL trên Kafka thực sự chạy thế nào.

**Học xong bạn làm được:**

1. Nói một câu `CREATE TABLE ... AS SELECT` tạo ra những gì trên Kafka (query, topic, state store) và chúng sống sót qua restart ra sao.
2. Phân biệt push query, pull query, persistent query, và tránh cái bẫy "query không thấy dữ liệu cũ".
3. Quyết định giữa ksqlDB, Kafka Streams và Flink cho một bài toán mới.

**Nguồn:** [ksqlDB overview (Confluent Platform)](https://docs.confluent.io/platform/current/ksqldb/overview.html), [How ksqlDB works](https://docs.confluent.io/platform/current/ksqldb/operate-and-deploy/how-it-works.html), [Queries](https://docs.confluent.io/platform/current/ksqldb/concepts/queries.html), [Pull query reference](https://docs.confluent.io/platform/current/ksqldb/developer-guide/ksqldb-reference/select-pull-query.html), [Time and windows](https://docs.confluent.io/platform/current/ksqldb/concepts/time-and-windows-in-ksqldb-queries.html), [Partition data to enable joins](https://docs.confluent.io/platform/current/ksqldb/developer-guide/joins/partition-data.html), lab K36, K37 (`artifacts/runs/t03-eco-2026-12-30-r2`).

<span id="what-ksqldb-la-gi"></span>

## 1. ksqlDB là gì, và đang ở đâu

**ksqlDB** là một server nhận câu lệnh SQL và biến mỗi câu lệnh chạy liên tục thành một ứng dụng [Kafka Streams](../streams/kafka_streams.md) chạy bên trong server. Bạn viết:

```sql
CREATE TABLE orders_per_region AS
  SELECT region, COUNT(*) AS cnt FROM orders GROUP BY region EMIT CHANGES;
```

và ksqlDB dựng đúng topology mà bài Kafka Streams đã viết bằng Java: đổi key sang `region`, repartition, đếm vào state store, ghi kết quả ra topic.

<span id="why-tai-sao-dung-ksqldb"></span>

**Vị trí hiện nay (cần biết trước khi chọn):** tài liệu Confluent Platform 8.4 ghi rõ: với workload xử lý luồng **mới**, Confluent Platform for Apache Flink là engine được khuyến nghị; ksqlDB vẫn được hỗ trợ đầy đủ cho các ứng dụng **hiện có**. Bản cộng đồng độc lập (`confluentinc/ksqldb-server`) dừng ở 0.29.0. ksqlDB vẫn đáng hiểu vì nhiều hệ thống đang chạy nó, và vì nó là cách nhanh nhất để thấy các khái niệm của Kafka Streams bằng SQL.

Lợi ích khi dùng: không phải viết và triển khai ứng dụng Java; người biết SQL làm được lọc, đếm, join, cửa sổ thời gian trên Kafka. Cái giá: một cụm server phải vận hành, logic khó diễn đạt bằng SQL thì phải viết UDF Java, và mọi câu hỏi về key, partition, grace, trạng thái vẫn y như Kafka Streams.

## 2. Một câu SQL thành một ứng dụng Kafka Streams

```text
CLI / REST ──câu lệnh──► ksqlDB server ──ghi──► command topic (_confluent-ksql-<service.id>_command_topic)
                              │                    ▲ mọi server cùng service.id đọc lại từ đầu khi khởi động
                              └── dựng topology Kafka Streams ──► topic repartition, changelog, topic đích
```

- Mọi server cùng `ksql.service.id` là một cụm. Câu lệnh tạo/xóa được ghi vào **command topic**; mỗi server đọc command topic và chạy cùng các query.
- Khởi động lại, server đọc lại command topic từ đầu và dựng lại mọi persistent query; Kafka Streams bên trong tiếp tục từ offset đã commit và khôi phục state từ changelog.

Lab K37 khởi động lại server ksqlDB: REST trả lời lại sau 4,6 s; `SHOW QUERIES` cho đúng ba query như trước, cùng ID, cùng trạng thái RUNNING. Nhưng pull query đầu tiên trả lỗi `Materialized data for key ['r1'] ... is not available yet. Please try again later.`; phải khoảng 30 s sau khi REST đã trả lời, kết quả `r1 = 250` mới quay lại. Query RUNNING không có nghĩa state đã khôi phục xong. Command topic thật tên `_confluent-ksql-lab__command_topic` (service id `lab_` nối với `_command_topic`), `cleanup.policy=delete` với `retention.ms=-1`: giữ mãi, không compact.

Command topic là nguồn sự thật duy nhất của cụm. Mất nó là mất mọi định nghĩa query; nó phải có RF 3 ở production (`ksql.internal.topic.replicas`). **Headless mode** (chạy từ file SQL cố định, tắt REST tạo query) dùng cho production khi muốn mọi thay đổi đi qua quy trình triển khai.

<span id="components-streams-vs-tables"></span>

## 3. STREAM và TABLE

Hai cách đọc một topic, đúng như KStream và KTable:

```sql
-- mỗi record là một sự kiện
CREATE STREAM clicks (user_id VARCHAR KEY, region VARCHAR, amount INT)
  WITH (KAFKA_TOPIC='clicks', VALUE_FORMAT='JSON');

-- mỗi record là trạng thái mới nhất của một key
CREATE TABLE users (user_id VARCHAR PRIMARY KEY, name VARCHAR)
  WITH (KAFKA_TOPIC='users', VALUE_FORMAT='JSON');
```

Cột `KEY`/`PRIMARY KEY` đọc từ **key** của record Kafka, các cột khác đọc từ value. Khai sai cột key (ví dụ coi một trường trong value là key) là lỗi phổ biến nhất: join và group sẽ không như mong đợi. Với `VALUE_FORMAT='AVRO'` hoặc `'PROTOBUF'`, ksqlDB tự suy cột từ [Schema Registry](schema_registry.md).

<span id="how-push-query-vs-pull-query"></span>

## 4. Ba loại query

| Loại | Câu lệnh | Kết thúc khi | Tạo gì trên Kafka |
|---|---|---|---|
| **Push query** | `SELECT ... EMIT CHANGES` | Client ngắt, hoặc đủ `LIMIT` | Một ứng dụng Streams tạm thời, không topic đích |
| **Pull query** | `SELECT ... FROM <table> WHERE key = ...` (không `EMIT CHANGES`) | Trả xong kết quả hiện có | Không gì: đọc state store sẵn có |
| **Persistent query** | `CREATE STREAM/TABLE ... AS SELECT` | Khi bị `TERMINATE` | Query chạy mãi, topic đích, topic nội bộ |

### 4.1 Query bắt đầu từ "bây giờ"

Push query và persistent query mặc định đọc từ **cuối** topic (`auto.offset.reset=latest`), không thấy dữ liệu đã có. Lab K36 (topic `clicks` đã có 1000 record):

| Thử | Kết quả |
|---|---|
| `SELECT * FROM clicks EMIT CHANGES LIMIT 5;` mặc định | 0 dòng; kết nối treo tới khi client tự ngắt sau 15 s |
| Cùng câu, với `'auto.offset.reset'='earliest'` | 5 dòng rồi kết thúc |
| `CREATE TABLE by_region_latest AS ... GROUP BY region` mặc định, rồi pull query `region='r1'` | 0 dòng: không có gì được đếm |
| Cùng CTAS với `earliest`, rồi pull query | `r1 = 250` (1000 record chia đều 4 khu vực) |

Cả `by_region_latest` lẫn `by_region` đều RUNNING trong `SHOW QUERIES`; không có gì báo rằng bảng thứ nhất bỏ qua toàn bộ dữ liệu sẵn có. Đây là lỗi dễ gặp nhất khi mới dùng ksqlDB.

```sql
SET 'auto.offset.reset' = 'earliest';   -- trong CLI, trước khi tạo query
```

Qua REST thì gửi `"streamsProperties": {"ksql.streams.auto.offset.reset": "earliest"}` cùng câu lệnh.

<span id="how-persistent-query-csas-ctas"></span>

### 4.2 Pull query: tra cứu trạng thái hiện tại

Pull query đọc state store của một table đã được materialize (kết quả CTAS có `GROUP BY`), lý tưởng là tra theo key. Lab K36: `SELECT * FROM by_user WHERE user_id='k1';` trả `k1 = 20`. Pull query trên stream thì quét cả topic: `SELECT * FROM clicks WHERE user_id='k1';` trả đủ 20 dòng của `k1`.

Pull query không phải OLAP: nó trả lời nhanh khi tra theo key, quét bảng thì chậm và tốn tài nguyên. Trong lúc rebalance hoặc khôi phục, store có thể chưa sẵn sàng; `ksql.query.pull.enable.standby.reads` cho đọc từ standby, đổi lại có thể nhận giá trị cũ.

`SHOW QUERIES;` liệt kê persistent query; `TERMINATE <id>;` dừng một query. Dừng query không xóa topic đích; `DROP TABLE ... DELETE TOPIC` mới xóa.

<span id="how-key-partitioning-repartition"></span>

## 5. Key, partition, repartition

`GROUP BY` một cột **không phải key** buộc phải chia lại partition, y như `selectKey` + `groupByKey` trong Kafka Streams. `GROUP BY` chính cột key thì không. Lab K36 tạo ba table:

| CTAS | `GROUP BY` | Topic repartition | Topic changelog |
|---|---|---|---|
| `by_region_latest` | `region` (cột value) | 1 | 1 |
| `by_region` | `region` (cột value) | 1 | 1 |
| `by_user` | `user_id` (cột key) | 0 | 1 |

Topic nội bộ mang tên `_confluent-ksql-<service.id>query_<ID query>-...`, ví dụ `_confluent-ksql-lab_query_CTAS_BY_REGION_3-Aggregate-GroupBy-repartition` và `..._CTAS_BY_REGION_3-Aggregate-Aggregate-Materialize-changelog`.

`PARTITION BY` đổi key của một stream (ghi ra topic mới). Sau `PARTITION BY`, cột đó thành key; muốn giữ nó cả trong value thì dùng `AS_VALUE(...)`. Record có key `NULL` sau khi đổi key bị bỏ khỏi aggregation và join; lọc hoặc `COALESCE` trước.

<span id="how-windowing-aggregations"></span>

## 6. Cửa sổ thời gian

```sql
CREATE TABLE orders_per_min AS
  SELECT product_id, COUNT(*) AS cnt
  FROM orders
  WINDOW TUMBLING (SIZE 1 MINUTE, RETENTION 2 HOURS, GRACE PERIOD 30 SECONDS)
  GROUP BY product_id
  EMIT CHANGES;          -- EMIT FINAL: chỉ một kết quả khi cửa sổ đóng
```

`ROWTIME` (timestamp của record) quyết định record vào cửa sổ nào; cửa sổ đóng theo stream time, như [Kafka Streams mục 7](../streams/kafka_streams.md). Khác biệt quan trọng: **không khai `GRACE PERIOD` thì ksqlDB dùng 24 giờ**, nghĩa là store giữ mọi cửa sổ một ngày và `EMIT FINAL` chỉ ra kết quả sau một ngày. Luôn khai rõ.

`EMIT FINAL` tương ứng `suppress(untilWindowCloses)`: cửa sổ cuối của luồng thưa có thể không bao giờ được phát nếu không có record mới đẩy stream time. `RETENTION` phải lớn hơn `SIZE + GRACE PERIOD`. Có thêm `WINDOW HOPPING (SIZE ..., ADVANCE BY ...)` và `WINDOW SESSION (khoảng nghỉ)`.

<span id="how-joins"></span>

## 7. Join

| Join | Cần | Ghi chú |
|---|---|---|
| Stream–table | Co-partition | Tra bảng tại thời điểm record stream tới; cập nhật bảng không phát lại kết quả cũ |
| Stream–stream | Co-partition + `WITHIN` | Ghép hai sự kiện trong một khoảng thời gian |
| Table–table theo key | Co-partition | Kết quả cập nhật khi một trong hai bên đổi |
| Table–table theo khóa ngoại | Không cần co-partition | ksqlDB tự repartition |

**Co-partition** nghĩa là hai topic cùng số partition và cùng cách chia key. ksqlDB tự repartition **stream** khi key không khớp, nhưng không thể tự sửa số partition của **table**. Lab K37 join stream `clicks` (3 partition) với table `users` (2 partition): HTTP 400, `Can't join `C` with `U` since the number of partitions don't match. `C` partitions = 3; `U` partitions = 2. Please repartition either one so that the number of partitions match.` ksqlDB từ chối ngay lúc tạo query, không như Kafka Streams (xem [Kafka Streams mục 8.2](../streams/kafka_streams.md)).

Sửa: tạo lại topic của table với cùng số partition, hoặc `CREATE STREAM ... AS SELECT * FROM clicks PARTITION BY ...` ra một topic có số partition khớp table (`WITH (PARTITIONS=2)`).

<span id="how-udfudaf-connectors"></span>

## 8. UDF và connector

- **UDF** (hàm trên từng record), **UDAF** (hàm aggregate giữ trạng thái), **UDTF** (một record thành nhiều): viết bằng Java với `@UdfDescription`/`@Udf`, đặt jar vào `ksql.extension.dir`. Hàm chạy bên trong task, có thể chạy lại khi xử lý lại: phải deterministic, thread-safe, không gọi API hay database bên ngoài theo cách có tác dụng phụ.
- `CREATE SOURCE CONNECTOR` / `CREATE SINK CONNECTOR` tạo connector trên một cụm [Kafka Connect](../streams/connect.md) (nhúng trong server hoặc riêng). Câu lệnh chỉ là cách khai báo; vận hành connector (lỗi, DLQ, offset) vẫn như Connect.

<span id="compare-ksqldb-vs-kafka-streams-vs-flink"></span>

## 9. ksqlDB, Kafka Streams hay Flink

| | ksqlDB | Kafka Streams | Flink (SQL hoặc API) |
|---|---|---|---|
| Viết bằng | SQL (+ UDF Java) | Java | SQL, Java, Python |
| Chạy ở | Cụm ksqlDB | Trong ứng dụng của bạn | Cụm Flink |
| Nguồn | Kafka | Kafka | Kafka, file, CDC, JDBC, object storage |
| Trạng thái sao lưu | Changelog trong Kafka | Changelog trong Kafka | Checkpoint ra object storage |
| Đổi query đang chạy | Thường phải tạo query mới, xử lý lại | Đổi code; tên nội bộ phải ổn định | Savepoint + đổi job, có ràng buộc tương thích state |
| Tình trạng ở Confluent | Hỗ trợ cho ứng dụng hiện có | Thư viện Apache Kafka, phát triển tiếp | Khuyến nghị cho workload mới |

Chọn cho bài toán **mới**: logic nằm trong một dịch vụ JVM và dữ liệu chỉ ở Kafka thì Kafka Streams; cần SQL cho nhiều người dùng, nhiều nguồn, hoặc state rất lớn thì Flink. ksqlDB hợp khi đã có cụm ksqlDB và đội quen nó, cho các pipeline lọc/làm giàu/đếm đơn giản.

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| SQL biên dịch thành Kafka Streams | Dùng lại toàn bộ cơ chế state, changelog, EOS của Streams | Mang theo mọi giới hạn của Streams (co-partition, stream time) |
| Câu lệnh lưu trong command topic | Server vô trạng thái; restart dựng lại mọi query (lab K37) | Command topic là điểm hỏng duy nhất của cụm |
| Mặc định đọc từ `latest` | Query mới không xử lý lại cả lịch sử topic | Query "không thấy dữ liệu" gây nhầm (lab K36) |
| Grace mặc định 24 giờ | Ít mất sự kiện trễ | Store lớn, `EMIT FINAL` trễ một ngày |

<span id="trade-offs"></span>

## 11. Chọn cấu hình

| Mục tiêu | Cấu hình | Cái giá |
|---|---|---|
| Query mới xử lý cả dữ liệu cũ | `auto.offset.reset=earliest` khi tạo | Xử lý lại toàn bộ topic |
| Thay đổi có kiểm soát ở production | Headless mode với file SQL trong git | Không tạo query tương tác được |
| Không trùng ở topic đích | `processing.guarantee=exactly_once_v2` | Như Kafka Streams; consumer phải `read_committed` |
| Kết quả cửa sổ đúng hạn | `GRACE PERIOD` khai rõ, `RETENTION` > size + grace | Sự kiện trễ hơn grace bị bỏ |
| Pull query khi rebalance | `ksql.query.pull.enable.standby.reads` + standby | Giá trị có thể cũ |

<span id="real-world"></span>

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Push query không trả dòng nào | Đọc từ `latest`, topic không có record mới | `auto.offset.reset` |
| Table tạo xong nhưng pull query rỗng | CTAS tạo với `latest` | Tạo lại với `earliest` |
| Join báo khác số partition | Table và stream khác số partition | `DESCRIBE ... EXTENDED`, số partition topic |
| Join ra `null` dù bảng có dữ liệu | Cột key khai sai, hoặc kiểu key khác (`KEY_FORMAT`) | `PRINT '<topic>'` xem key thật |
| `EMIT FINAL` không ra kết quả | Grace 24 giờ mặc định; hoặc không có record mới | `GRACE PERIOD`; stream time |
| Query ở trạng thái `ERROR` | Record không giải mã được, lỗi UDF | Processing log (`ksql.logging.processing`) |
| Server khởi động lại mà mất query | Command topic bị xóa hoặc đổi `service.id` | Topic `_confluent-ksql-<id>_command_topic` |

Lệnh hữu ích: `SHOW QUERIES EXTENDED;`, `DESCRIBE <tên> EXTENDED;`, `EXPLAIN <query id>;` (in topology Kafka Streams), `PRINT '<topic>' FROM BEGINNING LIMIT 5;`.

## 13. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới câu `CREATE TABLE ... AS SELECT ... GROUP BY region` tạo ra những gì.
2. Vì sao `GROUP BY user_id` (cột key) không tạo topic repartition còn `GROUP BY region` thì có?
3. Lab K36: vì sao table `by_region_latest` rỗng dù topic có 1000 record?
4. Khởi động lại server ksqlDB thì query lấy lại định nghĩa từ đâu, state từ đâu?
5. Một cửa sổ `TUMBLING (SIZE 1 MINUTE)` với `EMIT FINAL`, không khai grace. Kết quả cửa sổ 10:00 ra lúc nào?
6. **Dự đoán (chưa chạy trong lab):** đổi `ksql.service.id` rồi khởi động server trên cùng cụm Kafka. Còn thấy các query cũ không?
7. **Phát biểu sai:** "Pull query là cách thay database để truy vấn tùy ý dữ liệu trên Kafka." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K37, nếu `users` là một STREAM (không phải TABLE) 2 partition và join stream–stream có `WITHIN`, ksqlDB có tự sửa được không?

**Sai câu nào thì đọc lại:** câu 1, 4, 6 → mục 2; câu 2 → mục 5; câu 3 → mục 4.1; câu 5 → mục 6; câu 7 → mục 4.2; câu 8 → mục 7.

??? note "Đáp án"
    1. Một persistent query chạy mãi (một ứng dụng Kafka Streams trong server), một topic repartition (vì đổi key sang `region`), một state store đếm có topic changelog, một topic đích chứa kết quả, và một dòng trong command topic. *(Đo được: lab K36.)*
    2. Record đã được chia partition theo `user_id`, mọi record cùng user đã ở cùng partition; `region` thì không nên phải chia lại. *(Đo được: lab K36, 0 topic repartition cho `by_user`.)*
    3. CTAS mặc định đọc từ cuối topic; 1000 record đã có trước khi query chạy nên không được đếm. *(Đo được: lab K36.)*
    4. Định nghĩa từ command topic (đọc lại từ đầu); state từ changelog và offset đã commit của từng query. *(Đo được: lab K37, danh sách query và kết quả pull query như trước khi restart.)*
    5. Sau 24 giờ grace mặc định, và chỉ khi có record mới đẩy stream time qua 10:01 + 24 giờ. *(Cơ chế; tài liệu ksqlDB ghi grace mặc định 24 giờ.)*
    6. Không: server mới đọc command topic theo `service.id` mới (rỗng), nên là một cụm khác; query cũ vẫn chạy nếu cụm cũ còn server. *(Suy luận từ cách đặt tên command topic; chưa đo.)*
    7. Pull query đọc state store của một table đã materialize, nhanh khi tra theo key; nó không có index phụ, không tối ưu quét hay join tùy ý như database. *(Cơ chế.)*
    8. Có: ksqlDB repartition được **stream** để khớp bên kia; giới hạn chỉ nằm ở việc không repartition được **table**. *(Suy luận từ tài liệu co-partition; lab K37 chỉ đo stream–table.)*

**Sau khi đối chiếu:** nếu sai câu 3, chạy lại K36 và so `pull_by_region` với `pull_by_region_latest` trong `result.json`.

## 14. Thử trên máy

```bash
python docs/kafka/labs/run_eco_lab.py --run --only K36,K37 --output artifacts/runs/<run-id>
```

Thử thêm một CTAS có `WINDOW TUMBLING (SIZE 10 SECONDS, GRACE PERIOD 5 SECONDS)` và `EMIT FINAL` vào K36 để so với kết quả `suppress` ở K30.

!!! note "Bản cũ khác gì"
    - Bản cộng đồng độc lập dừng ở ksqlDB 0.29.0; Confluent Platform 8.x tiếp tục kèm ksqlDB (`cp-ksqldb-server`), dựng trên Kafka tương ứng (8.4 trên Kafka 4.4).
    - Tài liệu Confluent Platform 8.4 khuyến nghị Flink cho workload xử lý luồng mới; ksqlDB vẫn được hỗ trợ cho ứng dụng hiện có.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [Event-driven architecture](../patterns/event_driven_architecture.md): thiết kế topic, key, sự kiện.
- [Kafka Streams](../streams/kafka_streams.md): cùng các cơ chế, bằng Java.
- [Schema Registry](schema_registry.md): kiểu dữ liệu cho `VALUE_FORMAT='AVRO'`.
