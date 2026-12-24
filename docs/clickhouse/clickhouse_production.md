---
title: "ClickHouse production — thiết kế đầu-cuối, CDC, chi phí và nhiều tenant"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Self-managed 25.8; pipeline SQL Server→CDC→Kafka→Flink→JDBC/HTTP chưa có manifest phiên bản; số liệu trong bài là giả định minh họa, không phải benchmark"
source_count: 12
---

# ClickHouse Production Patterns

<span id="muc-luc"></span>
<span id="ghi-chu-keywords"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [engines](clickhouse_engines.md), [lifecycle](clickhouse_lifecycle_internals.md), [cluster](clickhouse_cluster_internals.md), [ingestion](clickhouse_ingestion_formats.md).

**Bài này dành cho ai:** người đã học các bài cơ chế và giờ phải ghép chúng thành một hệ thống chạy thật. Đây là **bài tổng hợp**: mỗi mục chỉ ra cơ chế nào ở bài nào quyết định lựa chọn.

**Học xong bạn làm được:**

1. Thiết kế bộ bảng cho một luồng CDC: bảng thô, bảng trạng thái mới nhất, bảng tổng hợp. Mỗi bảng trả lời đúng một câu hỏi.
2. Lập ngân sách độ trễ cho mục tiêu "p95 từ commit tới query thấy ≤ 10 giây", và biết đo nó thế nào.
3. Ước lượng thời gian bắt kịp sau sự cố, chi phí lưu trữ, và chọn mô hình nhiều tenant.

Bài chịu trách nhiệm I01, I08–I15 trong [ma trận roadmap](roadmap.md). Số liệu trong bài là **giả định để minh họa** cách tính, không phải số đo.

**Câu hỏi đầu tiên luôn là: số liệu này có nghĩa gì?** Có bốn loại nghĩa khác nhau:

| Nghĩa | Ví dụ câu hỏi | Bảng phù hợp |
|---|---|---|
| Lịch sử thay đổi (audit) | "Đơn 7 đã đổi trạng thái những lần nào?" | Bảng thô, append-only |
| Trạng thái hiện tại | "Đơn 7 đang ở trạng thái gì?" | `ReplacingMergeTree` |
| Số liệu tại thời điểm xảy ra | "Doanh thu tháng 11 theo tên khách **lúc đó**" | Bảng thô + dimension tại thời điểm |
| Số liệu theo dimension mới nhất | "Doanh thu theo tên khách **hiện tại**" | JOIN hoặc dictionary lúc đọc |

Dùng một bảng cho mọi nghĩa rồi tối ưu cho tới khi nó chạy nhanh là cách chắc chắn ra số sai.

## 1. Schema Design – Wide Table vs Star Schema

### 1.1 Wide (Denormalized) Table – ClickHouse Best Practice

**Bảng rộng** chép thuộc tính dimension (tên khách, khu vực) vào từng dòng fact lúc ghi.

| Được | Mất |
|---|---|
| Không cần JOIN khi đọc, nên query nhanh và RAM thấp | Lưu trữ tăng (giảm nhiều nhờ nén và `LowCardinality`) |
| Giữ đúng giá trị **tại thời điểm** sự kiện | Khách đổi tên thì dòng cũ vẫn giữ tên cũ: đúng cho audit, sai cho báo cáo "theo tên hiện tại" |
| | Sửa dimension hàng loạt thì phải viết lại fact (mutation, backfill) |

Nguồn: [denormalization](https://clickhouse.com/docs/data-modeling/denormalization). Bảng rộng là lựa chọn mặc định tốt cho ClickHouse **khi** dimension ít đổi, hoặc khi cần giá trị tại thời điểm sự kiện.

### 1.2 Star Schema (when JOINs are acceptable)

Fact chỉ giữ khóa (`customer_id`). Dimension nằm ở bảng riêng, JOIN hoặc tra lúc đọc.

| Cách tra dimension | Độ mới | Chi phí | Bẫy |
|---|---|---|---|
| `JOIN` | Luôn mới nhất | Hash table của dimension trong RAM mỗi query | Khóa dimension trùng làm nhân dòng fact |
| **Dictionary** + `dictGet` | Trễ theo chu kỳ làm mới (`LIFETIME`) | Dimension nằm sẵn trong RAM, tra rất nhanh | Không phải snapshot nhất quán với fact |
| `ASOF JOIN` theo thời gian | Đúng tại thời điểm sự kiện | Phải giữ lịch sử dimension | Cần thiết kế bảng lịch sử (SCD) |

Nguồn: [dictionaries](https://clickhouse.com/docs/concepts/dictionaries), [query execution mục 4](clickhouse_query_execution.md#4-join).

### 1.3 Column Design Best Practices

| Quyết định | Theo | Bài chính |
|---|---|---|
| `ORDER BY` | Query quan trọng nhất; cột luôn có trong WHERE đặt trước | [performance mục 1](clickhouse_performance.md#1-primary-key-cong-cu-manh-nhat-chi-chon-uoc-mot-lan) |
| `PARTITION BY` | Retention và thao tác quản lý (thường theo tháng) | [performance mục 3](clickhouse_performance.md#3-partitioning-strategy) |
| Kiểu dữ liệu | Giữ nghĩa nguồn: Decimal cho tiền, `DateTime64` có múi giờ, `Nullable` khi NULL có nghĩa | [SQL/types](clickhouse_sql.md) |
| `LowCardinality` | Chuỗi dưới khoảng 10.000 giá trị | [SQL mục 1.1](clickhouse_sql.md#11-lowcardinality-dictionary-encoding) |
| Codec | `Delta`/`DoubleDelta` + `ZSTD` cho thời gian và số tăng dần; đo trước | [storage mục 3.5](clickhouse_storage_internals.md#35-codec-bien-oi-truoc-khi-nen) |

## 2. Deduplication Strategies

<span id="21-exactly-once-ingestion"></span>

### 2.1 Replay-safe ingestion và phạm vi bảo đảm

"Exactly-once" ở mức hệ thống nghĩa là **tác dụng** của mỗi thay đổi nguồn xuất hiện đúng một lần trong **kết quả query**. Nó không có nghĩa là mỗi batch chỉ được gửi một lần. Retry là bình thường. Có ba tầng chống trùng, mỗi tầng một phạm vi:

| Tầng | Cơ chế | Phạm vi | Bài |
|---|---|---|---|
| Ghi | Insert dedup theo hash hoặc token | Retry y hệt, trong 1.000 block / 7 ngày | [write path mục 5](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication) |
| Bảng | `ReplacingMergeTree(lsn, is_deleted)` | Mọi bản trùng của cùng khóa, không giới hạn thời gian; phải đọc `FINAL` | [engines mục 3](clickhouse_engines.md#3-replacingmergetree-giu-phien-ban-moi-nhat) |
| Pipeline | Flink giữ state đã thấy | Trong thời gian sống của state | Mục 2.2 |

**Bẫy sổ ghi riêng (dedup ledger):** ghi "đã xử lý batch X" vào một bảng khác, rồi ghi dữ liệu. Hai bước này không atomic. Crash sau khi ghi dữ liệu mà trước khi ghi sổ thì retry tạo trùng. Crash sau khi ghi sổ mà trước khi ghi dữ liệu thì dữ liệu mất. Timeline lỗi chi tiết ở [sink protocol](../data_pipeline/sink_protocol_storage.md).

### 2.2 Pre-deduplication in Pipeline

Flink có thể giữ state "LSN lớn nhất đã thấy theo khóa" và bỏ bản cũ hoặc bản trùng trước khi ghi. Nhưng:

- State có thời gian sống (TTL). Bản cũ đến sau khi state đã quên thì lọt qua.
- Restore Flink từ checkpoint cũ thì phát lại các bản đã ghi.
- Rescale đổi phân bố state.

Vì vậy dedup ở Flink là **tối ưu**, không phải bảo đảm. Bảo đảm cuối cùng phải nằm ở bảng đích: version theo LSN nguồn cộng với `ReplacingMergeTree`.

**Hai hướng thiết kế cho số liệu tổng hợp từ CDC:**

| | A. Latest-state tại đích | B. Delta có rút lại |
|---|---|---|
| Cách làm | Bảng `ReplacingMergeTree`; tổng hợp tính từ bảng này (`FINAL`) theo lịch | Flink giữ giá trị cũ, phát `-cũ, +mới` vào `SummingMergeTree` |
| Đúng khi replay | Có: version quyết định | Chỉ khi chống được delta trùng |
| Độ trễ tổng hợp | Bằng chu kỳ tính lại | Gần thời gian thực |
| Gánh nặng | Query hay job tính lại | State và giao thức ở Flink |

MV cộng thẳng mọi bản insert **không** là phương án nào trong hai cái trên ([lifecycle mục 1](clickhouse_lifecycle_internals.md#1-incremental-mv-chi-nhin-thay-block-moi)).

## 3. Kafka → ClickHouse Pipeline

### 3.1 Production Architecture

Kiến trúc tham chiếu cho dự án:

```text
SQL Server 2022 ─CDC─→ Debezium ─→ Kafka ─→ Flink ─JDBC/HTTP 8123─→ ClickHouse
                                                                      │
  ┌───────────────────────────────────────────────────────────────────┤
  ▼                                ▼                                  ▼
orders_raw                     orders_latest                    revenue_daily
MergeTree                      ReplacingMergeTree(lsn, deleted) AggregatingMergeTree
mọi thay đổi, có lsn, op       ORDER BY (tenant_id, order_id)   tính từ orders_latest
TTL 90 ngày (audit, rebuild)   đọc FINAL                        (refreshable MV)
```

| Bảng | Trả lời câu hỏi | Vì sao chọn engine này |
|---|---|---|
| `orders_raw` | Lịch sử, đối soát, dựng lại hai bảng kia | Append-only; nguồn để rebuild |
| `orders_latest` | Trạng thái hiện tại | Version = LSN nguồn: replay hay đến sai thứ tự vẫn đúng |
| `revenue_daily` | Dashboard tổng hợp | Tính từ bảng latest, nên không cộng trùng các bản update |

Phiên bản và JAR của pipeline chưa được ghim. Manifest và mục tiêu nằm ở [roadmap pipeline](../data_pipeline/roadmap.md).

### 3.2 Ngân sách độ trễ cho p95 ≤ 10 giây

Độ trễ từ commit tới lúc query thấy là **tổng** các tầng. Lập ngân sách trước, đo sau:

| Tầng | Ngân sách giả định | Phụ thuộc vào |
|---|---|---|
| SQL Server commit → bảng CDC | 1–5 s | Chu kỳ của capture job |
| Debezium poll → Kafka | ≤ 1 s | `poll.interval.ms` |
| Flink buffer → INSERT | ≤ 1 s | Ngưỡng tuổi của batch ([ingestion mục 2](clickhouse_ingestion_formats.md#2-batch-insert)) |
| INSERT → part commit | ≤ 0,5 s | Kích thước batch, số partition |
| Replica fetch (nếu đọc replica khác) | ≤ 1 s | Mạng, tải merge |
| **Tổng xấu nhất** | **≈ 8,5 s** | Còn khoảng 1,5 s dự phòng |

Hai điều rút ra: ngân sách **rất chật**, và tầng CDC của SQL Server thường chiếm phần lớn. Đo thật bằng **probe**: định kỳ ghi một dòng đánh dấu vào SQL Server, ghi thời điểm commit, rồi poll ClickHouse cho tới khi thấy dòng đó. Không dùng thời gian JDBC trả OK, hay `absolute_delay` của replica, làm số đo thay thế.

### 3.3 Production Kafka Integration

| Đường | Ai giữ tiến độ | Khi chọn |
|---|---|---|
| Flink JDBC → HTTP (dự án đang dùng) | Flink checkpoint | Cần biến đổi, dedup hay giữ state phức tạp |
| Kafka table engine + MV | ClickHouse consumer group | Ánh xạ đơn giản, không cần thêm hệ thống |
| Kafka Connect sink | Connect offset | Đã có hạ tầng Connect |

Mỗi đường có giao thức ghi và replay khác nhau. Không chuyển bảo đảm của đường này sang đường kia chỉ vì cùng tên "Kafka". Nguồn: [Kafka engine](https://clickhouse.com/docs/reference/engines/table-engines/integrations/kafka), [JDBC](https://clickhouse.com/docs/integrations/java/jdbc-v2).

### 3.4 Error Handling

**DLQ** (dead letter queue) giữ bản ghi không xử lý được. Mỗi bản ghi trong DLQ cần: khóa, vị trí nguồn (LSN, offset), phiên bản schema, lý do lỗi, payload (theo quyền truy cập dữ liệu).

Khi xử lý lại DLQ: bản ghi giữ **LSN gốc**. Đừng gán thời gian hay version mới, nếu không bản cũ sẽ đè bản mới hơn. Đối soát sau đó phải kiểm tra **thiếu, thừa, trạng thái mới nhất, dòng đã xóa và tổng theo nhóm**. Số dòng bằng nhau chưa chứng minh dữ liệu giống nhau.

## 4. S3 Tiered Storage & Data Lake

### 4.1 Hot-Cold-Archive Tiering

```sql
-- storage_policy 'tiered' được định nghĩa trong config: volume 'hot' (SSD) và 'cold' (S3 disk)
CREATE TABLE events (...) ENGINE = MergeTree
ORDER BY (tenant_id, event_time)
TTL event_time + INTERVAL 30 DAY TO VOLUME 'cold',
    event_time + INTERVAL 2 YEAR DELETE
SETTINGS storage_policy = 'tiered';
```

Part cũ hơn 30 ngày được chuyển sang S3 ở nền. Query đọc part trên S3 **trong suốt**, nhưng chậm hơn và tốn phí request. Cấu hình cache cục bộ cho S3 disk để giảm phí và độ trễ cho lần đọc lặp lại.

| Được | Trả giá |
|---|---|
| Giá mỗi GB thấp hơn nhiều | Phí mỗi request GET/PUT; đọc chậm hơn; merge trên S3 tốn request |
| Dung lượng gần như vô hạn | Phụ thuộc mạng; cần quyền bucket, lifecycle rule và khóa |

So sánh chi phí phải tính cả **request** và **truyền dữ liệu**, không chỉ giá lưu trữ. Nguồn: [storage](https://clickhouse.com/docs/operations/storing-data).

### 4.2 S3 as Data Lake (external tables)

```sql
SELECT count() FROM s3('https://bucket.s3.amazonaws.com/lake/events/*.parquet', 'Parquet');
```

Đọc file Parquet trên S3 bằng table function **khác hẳn** S3 disk. Ở đây ClickHouse chỉ đọc file, không quản lý part, không có index thưa, không merge. Dùng để khám phá, nạp vào bảng MergeTree, hay query thỉnh thoảng. Không đặt access key trong câu query, vì sẽ vào log. Dùng **named collection** để giữ credential. Nguồn: [S3 table function](https://clickhouse.com/docs/reference/functions/table-functions/s3), [named collections](https://clickhouse.com/docs/operations/named-collections).

## 5. Integration – dbt, Superset, Spark

<span id="51-dbt-clickhouse"></span>
<span id="52-apache-superset"></span>
<span id="53-spark-clickhouse"></span>

| Công cụ | Điểm cần kiểm tra | Bẫy hay gặp |
|---|---|---|
| **dbt** | Chiến lược incremental, cách xử lý `unique_key`, full refresh | `unique_key` không tạo ràng buộc duy nhất trong ClickHouse; incremental có thể tạo trùng nếu không dùng engine thay thế |
| **Superset / BI** | Driver, múi giờ, cache, user và row policy, timeout | Dùng một service user cho mọi tenant thì cách ly bằng row policy mất tác dụng ([security mục 4.2](clickhouse_security.md#42-bay-lon-nhat-user-khong-co-policy-thay-moi-dong)) |
| **Spark** | Batch ghi, retry task, speculation, ánh xạ decimal và thời gian | Task bị retry hoặc chạy speculation ghi hai lần; cần dedup ở đích |

Nguồn: [dbt](https://clickhouse.com/docs/integrations/dbt), [Superset](https://clickhouse.com/docs/integrations/superset), [Spark](https://clickhouse.com/docs/integrations/apache-spark). Với mỗi tích hợp, viết test "retry rồi đếm" thay vì chỉ kiểm tra job báo thành công.

## 6. Multi-tenancy Patterns

### 6.1 Schema-per-Tenant vs Shared Table

So sánh đầy đủ ba mô hình (bảng chung + row policy, database riêng, cluster riêng) và bộ deny test nằm ở [security mục 11](clickhouse_security.md#11-trade-offs-best-practices). Từ góc độ storage:

- **Bảng chung:** `tenant_id` đứng đầu `ORDER BY`, nên query của một tenant đọc ít. **Không** partition theo tenant.
- **Bảng riêng mỗi tenant:** 1.000 tenant × 12 tháng = 12.000 partition, mỗi partition có nhiều part. Merge và metadata tăng theo số bảng, nên mô hình này hợp với hàng chục tới hàng trăm tenant, không hợp hàng nghìn.

### 6.2 Quota & Resource Limits

| Công cụ | Chặn được | Không chặn được |
|---|---|---|
| `max_memory_usage`, `max_execution_time` (profile) | Một query quá lớn | Nhiều query vừa phải chạy cùng lúc |
| Quota theo giờ | Tổng sử dụng của một tenant | Một tenant chiếm CPU trong lúc còn quota |
| `max_concurrent_queries_for_user` | Số query đồng thời | Một query nặng |
| Workload scheduling (resource, workload) | Chia CPU và I/O theo trọng số | Cần cấu hình riêng; thử trên phiên bản đang chạy |

Tách ingest và query lên replica khác nhau (ghi vào một replica, dashboard đọc replica kia) là cách thô nhưng hiệu quả để query nặng không làm chậm ghi.

## 7. Cost Optimization

### 7.1 Storage Optimization

```sql
SELECT table,
       formatReadableSize(sum(data_compressed_bytes))   AS compressed,
       formatReadableSize(sum(data_uncompressed_bytes)) AS raw,
       round(sum(data_uncompressed_bytes) / sum(data_compressed_bytes), 1) AS ratio
FROM system.parts WHERE active GROUP BY table ORDER BY sum(data_compressed_bytes) DESC;
```

Dung lượng thật = (bảng + projection + bảng MV) × số replica + backup. Các đòn bẩy theo thứ tự thường hiệu quả: (1) retention đúng nhu cầu (TTL, `DROP PARTITION`); (2) kiểu dữ liệu hẹp hơn và `LowCardinality`; (3) codec cho cột lớn; (4) tầng S3 cho dữ liệu lạnh; (5) bỏ projection hay MV không ai dùng.

**Đừng xóa bảng thô trước khi chứng minh mọi bảng dẫn xuất dựng lại được** trong RPO/RTO yêu cầu. Bảng thô là đường lui duy nhất khi phát hiện MV sai.

### 7.2 Compute Optimization

**Mô hình bắt kịp sau sự cố.** Pipeline dừng 1 giờ, tốc độ đến λ = 10.000 dòng/s, nên tồn đọng 36 triệu dòng. Năng lực xử lý tối đa μ = 15.000 dòng/s.

```text
Thời gian bắt kịp = tồn đọng / (μ − λ) = 36.000.000 / 5.000 = 7.200 s = 2 giờ
```

Nếu μ chỉ là 11.000 dòng/s thì mất 10 giờ. Nếu μ ≤ λ thì **không bao giờ** bắt kịp. Hai bài học: (1) dự phòng năng lực ghi (μ/λ) quyết định thời gian phục hồi; (2) trong lúc bắt kịp, batch lớn hơn nên số part ít hơn, nhưng merge vẫn phải xử lý thêm lượng dữ liệu tồn đọng. Đây là mô hình để ước lượng, không thay cho phép đo.

Chi phí compute bền vững = query + ingest + **merge và mutation nền** + bắt kịp + backup. Đo cả phần nền, không chỉ query.

## 8. Real-world Use Cases

<span id="81-web-analytics-yandexmetrica-style"></span>
<span id="82-log-analytics-elasticsearch-alternative"></span>
<span id="83-time-series-metrics"></span>
<span id="84-fraud-detection"></span>

| Bài toán | Thiết kế điển hình | Câu hỏi quyết định |
|---|---|---|
| **Web analytics** | Bảng event rộng, `ORDER BY (site_id, toDate(ts), user_id)`, MV tổng hợp theo giờ, `uniq` cho số user | Event trùng (retry của SDK) có làm tăng đếm không? Funnel xử lý event cùng timestamp thế nào? |
| **Log analytics** | `ORDER BY (service, ts)`, `tokenbf_v1` cho message, TTL 30 ngày, tầng S3 | Từ khóa hay tìm có hiếm không (bloom chỉ có ích với giá trị hiếm)? Log có PII không? |
| **Time-series metrics** | `ORDER BY (metric, tags_hash, ts)`, codec `DoubleDelta`/`Gorilla`, TTL rollup | Dữ liệu đến muộn có được tính lại không? Bucket theo múi giờ nào? |
| **Fraud gần thời gian thực** | Feature từ MV, dictionary cho danh sách đen | Độ trễ có đủ cho quyết định chặn không? Hay ClickHouse chỉ phục vụ phân tích sau? |

Đây là điểm xuất phát, không phải công thức. Mỗi dự án phải tự lập workload và ràng buộc, rồi bảo vệ lựa chọn bằng phép thử ([tình huống phân tích](clickhouse_reasoning_cases.md)).

## Trade-offs Summary

Mọi thay đổi lớn (schema, engine, nâng cấp, backfill) theo một khuôn:

```text
1. Kết quả đúng nào KHÔNG được vi phạm?
2. Ít nhất hai phương án; mỗi phương án chuyển chi phí đi đâu?
3. Dự đoán tác động; phép đo nào sẽ BÁC BỎ dự đoán?
4. Thử ở phạm vi nhỏ; tiêu chí đạt và tiêu chí dừng
5. Đường lui: rollback cấu hình KHÔNG sửa được dữ liệu đã ghi sai → cần đối soát hoặc rebuild
6. Điều kiện nào khiến phải xem lại quyết định?
```

Sau mọi thay đổi, đối soát cả reader cũ và mới, và mọi bảng dẫn xuất (MV, dictionary, cache) còn giữ trạng thái cũ.

## 9. Feynman và capstone

**Bước 1.** Đóng bài. Vẽ kiến trúc ở mục 3.1 và giải thích cho đồng nghiệp vì sao cần **ba** bảng chứ không phải một.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Nghĩa dữ liệu ở đầu bài, dedup ở mục 2, ngân sách độ trễ ở mục 3.2, chi phí ở mục 7.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** khách hàng đổi tên. Báo cáo doanh thu tháng trước dùng bảng rộng (tên đã chép vào fact) hiển thị tên nào? Dùng dictionary thì sao?
2. **Bác bỏ:** "Có 3 replica rồi, không cần giữ bảng thô `orders_raw`."
3. **Đổi điều kiện:** TTL của `orders_raw` là 7 ngày. Phát hiện MV `revenue_daily` sai từ 30 ngày trước. Sửa được không?
4. **Ước lượng:** Kafka giữ 3 ngày. Flink chết 6 giờ vào cuối tuần, λ = 8.000 dòng/s, μ = 12.000 dòng/s. Bao lâu bắt kịp? Có mất dữ liệu không?
5. **Capstone:** thiết kế hệ thống báo cáo cho bảng `payments` của SQL Server: (a) trạng thái từng giao dịch, (b) doanh thu theo giờ, (c) đối soát với ngân hàng hằng ngày, (d) p95 ≤ 10 giây, (e) khách hàng chỉ xem dữ liệu của mình.

??? note "Đối chiếu sau khi tự làm"

    1. **Bảng rộng:** tên **cũ**, tức tên lúc giao dịch xảy ra. **Dictionary:** tên **mới** (sau chu kỳ làm mới). Không cái nào "đúng" sẵn: kế toán thường cần tên lúc giao dịch, còn CRM cần tên hiện tại. Chốt nghĩa với người dùng báo cáo rồi mới chọn.
    2. **Sai.** Replica bảo vệ khỏi mất máy, không bảo vệ khỏi **logic sai**. Phát hiện MV hay bảng latest sai thì chỉ có bảng thô (hoặc replay từ Kafka nếu còn trong retention) mới dựng lại được. Replica sao chép cả lỗi ([operations mục 4.4](clickhouse_operations.md#44-replica-khong-phai-backup)).
    3. **Không, chỉ từ ClickHouse.** Dữ liệu thô 30 ngày trước đã bị TTL xóa. Lựa chọn: replay từ Kafka (nếu retention ≥ 30 ngày), dựng lại từ SQL Server (snapshot mới cộng đối soát), hoặc chấp nhận sai và ghi nhận. Bài học: retention của bảng thô phải ≥ **thời gian tối đa để phát hiện lỗi** cộng thời gian sửa.
    4. Tồn đọng = 8.000 × 6 × 3.600 = 172,8 triệu dòng. Bắt kịp = 172.800.000 / (12.000 − 8.000) = 43.200 s = **12 giờ**. Không mất dữ liệu, vì 6 giờ dừng cộng 12 giờ bắt kịp vẫn trong 3 ngày retention của Kafka. Nhưng dashboard trễ dần trong suốt 12 giờ đó, và merge phải xử lý thêm tải. Nếu Flink dừng 2 ngày thì tổng thời gian vượt retention, và mất dữ liệu. Cần cảnh báo sớm khi consumer lag tăng.
    5. Gợi ý: **(a)** `payments_latest` là `ReplacingMergeTree(lsn, is_deleted)`, `ORDER BY (merchant_id, payment_id)`, đọc `FINAL`. **(b)** `revenue_hourly` là refreshable MV mỗi 1–5 phút tính từ `payments_latest`; nếu cần dưới 10 giây thì dùng delta có state ở Flink, đổi lại phải chống trùng delta. **(c)** `payments_raw` (MergeTree, giữ ≥ 90 ngày) làm nguồn đối soát, so tổng theo ngày với file ngân hàng. **(d)** Ngân sách độ trễ như mục 3.2, probe đo end-to-end, batch Flink có ngưỡng tuổi 1 giây, `insert_quorum` nếu không được mất giao dịch đã ghi. **(e)** Row policy theo `merchant_id` trên **cả ba** bảng, `users_without_row_policies_can_read_rows = false`, bộ deny test ([security mục 11](clickhouse_security.md#11-trade-offs-best-practices)). **(d) còn thiếu một điều kiện:** `insert_quorum` chỉ có ở bảng replicated, nên phải dùng `ReplicatedMergeTree`.

    **Điều kiện đổi thiết kế:** nếu (b) cần dưới 10 giây **và** không giữ được state ở Flink, thì phải tổng hợp **lúc đọc** trên `payments_latest` bằng `FINAL`. Đừng định tăng tốc bằng projection: projection **không được dùng** khi query có `FINAL` ([projectionsCommon.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/Optimizations/projectionsCommon.cpp#L46)), còn bỏ `FINAL` thì aggregate projection tính trên từng part và **cộng cả version cũ**. Ngoài ra, tạo projection trên `ReplacingMergeTree` mặc định bị từ chối (`deduplicate_merge_projection_mode = throw`). Các cách tăng tốc đúng: giới hạn phạm vi `FINAL` bằng partition và điều kiện trên key (ví dụ chỉ hôm nay), rồi đo chi phí; hoặc thêm một bảng `AggregatingMergeTree` theo `payment_id`, giữ `argMaxState(tuple(amount, is_deleted, event_hour), lsn)`. Khi đọc: `argMaxMerge` theo `payment_id` để lấy **bản mới nhất**, lọc `is_deleted = 0`, **rồi** mới `sum(amount)` theo giờ. Phải giữ `is_deleted` trong tuple: nếu chỉ giữ `amount`, bản ghi xóa (có `lsn` lớn nhất) vẫn bị cộng vào doanh thu. Chi phí: mỗi lần đọc vẫn phải gộp một dòng cho mỗi payment, nên chỉ nhanh hơn `FINAL` khi bảng này nhỏ hơn hẳn bảng gốc (ít cột hơn, đã gộp bớt version).

    **Bước 4.** Viết lại thiết kế capstone của bạn theo khuôn ở mục "Trade-offs Summary". Sau đó giảm RTO yêu cầu xuống một nửa, và tìm xem phần nào của thiết kế phải đổi.
