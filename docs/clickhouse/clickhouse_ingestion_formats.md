---
title: "ClickHouse ingestion — batch, format, lỗi parse và schema"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Self-managed 25.8; default đối chiếu source v25.8.1.5101-lts; đường JDBC/HTTP của pipeline người dùng chưa có manifest driver/runtime"
source_count: 13
---

# ClickHouse Data Ingestion & Formats

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [write path](clickhouse_write_consistency.md), [SQL/types](clickhouse_sql.md).

**Bài này dành cho ai:** người xây pipeline đưa dữ liệu vào ClickHouse (từ app, Kafka, Flink hay file), cần chọn kích thước batch, format, và cách xử lý dữ liệu lỗi mà không mất hay đổi nghĩa dữ liệu.

**Học xong bạn làm được:**

1. Tính độ trễ mà batch thêm vào, và chọn ngưỡng theo cả **số dòng** lẫn **tuổi tối đa**.
2. Chọn format theo tốc độ, khả năng debug và độ an toàn kiểu dữ liệu.
3. Nhận ra các default **lặng lẽ đổi hoặc bỏ dữ liệu** khi nạp, và cấu hình lại cho dữ liệu nghiệp vụ.

Bài chịu trách nhiệm I05, I08, I10, I11, I15 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts** ([Settings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/Settings.cpp), [FormatFactorySettings.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Core/FormatFactorySettings.h)).

Ba đơn vị dễ lẫn:

| Đơn vị | Ở đâu | Là gì |
|---|---|---|
| **Batch** | Phía client | Nhóm dòng client gửi trong một request |
| **Block** | Trong server | Khối cột server xử lý; một batch lớn bị chia thành nhiều block khoảng 1 triệu dòng |
| **Part** | Trên đĩa | Mỗi block × mỗi partition tạo một part |

## 1. Write path & vì sao batch quan trọng

<span id="how-moi-insert-tao-mot-part"></span>
<span id="why-too-many-parts-la-anti-pattern-1"></span>

```text
App / Flink: gom batch trong buffer
   → driver (JDBC) serialize theo format
   → HTTP POST tới cổng 8123   (hoặc native TCP 9000)
ClickHouse: parse format → chuyển kiểu → block → chia partition → sort → part → trả OK
```

Mỗi INSERT tạo **ít nhất một part** ([storage mục 5](clickhouse_storage_internals.md#5-tu-insert-en-part-ma-reader-nhin-thay)). Part nhiều thì merge nhiều, và khi một partition vượt 1.000 part thì INSERT bị làm chậm, vượt 3.000 thì bị từ chối (`Too many parts`). Thêm một giới hạn hay gặp: một block chạm hơn `max_partitions_per_insert_block` = **100** partition thì INSERT lỗi. Đây thường là dấu hiệu partition quá vụn, hoặc dữ liệu lịch sử bị trộn vào batch live.

Theo [insert strategy](https://clickhouse.com/docs/best-practices/selecting-an-insert-strategy), ClickHouse khuyến nghị mỗi lần insert ít nhất **1.000 dòng**, lý tưởng **10.000–100.000 dòng**. Đường HTTP mô tả ở [HTTP interface](https://clickhouse.com/docs/interfaces/http). Khi mất response, xem [sink protocol](../data_pipeline/sink_protocol_storage.md).

## 2. Batch insert

### 2.1 Hai ngưỡng: số dòng và tuổi

Batch gửi khi đạt **một trong hai** ngưỡng:

- **B**: đủ số dòng (hoặc số byte).
- **T**: dòng đầu tiên trong buffer đã chờ T giây.

Với tốc độ đến λ dòng/giây, thời gian chờ để đủ B dòng là B/λ. Dòng đầu batch chờ lâu nhất, tối đa `min(B/λ, T)`.

| Tải | λ | B = 10.000 | T = 1 giây | Batch gửi khi | Dòng đầu chờ tối đa |
|---|---|---|---|---|---|
| Cao | 50.000 dòng/s | 0,2 s | 1 s | Đủ dòng | 0,2 s |
| Thấp | 100 dòng/s | 100 s | 1 s | Hết tuổi | **1 s** (batch 100 dòng) |
| Không có T | 100 dòng/s | 100 s | — | Đủ dòng | **100 s** |

Hàng cuối là lỗi thường gặp: chỉ đặt ngưỡng số dòng thì lúc tải thấp, dữ liệu trễ rất lâu. **Luôn có ngưỡng tuổi.**

### 2.2 Độ trễ cộng dồn qua nhiều tầng

Pipeline có nhiều buffer nối tiếp thì độ trễ xấu nhất **cộng lại**:

```text
Debezium poll (≤1 s) + Kafka linger + Flink buffer (T=3 s) + async insert (≤0,2 s) + replica fetch
```

Bốn tầng, mỗi tầng 3 giây, đã có thể vượt mục tiêu 10 giây từ lúc commit tới lúc query thấy. Đo theo nhóm sự kiện từ lúc commit ở nguồn tới lúc query thấy được ([operations pipeline](../data_pipeline/operations_recovery.md)), không đo riêng từng tầng.

### 2.3 Hợp đồng của một batch

Một batch sink đúng nghĩa cần nêu rõ:

| Mục | Câu hỏi |
|---|---|
| Ngưỡng | B dòng / byte, T giây |
| Song song | Bao nhiêu batch gửi cùng lúc? (mỗi batch là một part) |
| Timeout và retry | Retry cùng nội dung? Bao nhiêu lần? Có `insert_deduplication_token` không? |
| Flush khi dừng | Checkpoint của Flink, tắt app: buffer có được flush hay mất? |
| Lỗi | Lỗi một dòng làm hỏng cả batch, hay đẩy dòng đó vào DLQ? |

## 3. Async Insert

Server gom hộ thay vì client gom. Cơ chế, ngưỡng flush (10 MiB, 450 query, 200 ms có điều chỉnh) và ý nghĩa của `wait_for_async_insert` nằm ở [write path mục 4](clickhouse_write_consistency.md#4-async-insert-server-gom-batch-ho). Nguồn: [async inserts](https://clickhouse.com/docs/optimize/asynchronous-inserts).

| Chọn | Khi |
|---|---|
| Client gom batch | Client kiểm soát được (Flink, service có state); muốn ACK rõ nghĩa và dedup theo batch |
| Async insert, `wait=1` | Nhiều client nhỏ không gom được (thiết bị IoT, nhiều pod gửi lẻ) |
| Async insert, `wait=0` | Chỉ khi chấp nhận **mất dữ liệu đã nhận OK** (metric, log không quan trọng) |

Không bật `wait_for_async_insert = 0` chỉ để giảm thời gian chờ của JDBC rồi báo là freshness đã tốt hơn. OK đến sớm hơn không có nghĩa dữ liệu được thấy sớm hơn. Nếu cả client lẫn server cùng gom thì độ trễ cộng cả hai tầng.

## 4. Các cách INSERT

| Đường ghi | Phù hợp | Cần kiểm tra |
|---|---|---|
| `INSERT ... VALUES` | Thử nghiệm, lượng nhỏ | Parse SQL chậm với batch lớn |
| `INSERT ... FORMAT <fmt>` qua HTTP | App, Flink JDBC | Mã HTTP, lỗi trong body, timeout |
| `INSERT ... SELECT` | Chuyển dữ liệu giữa bảng, backfill | Chia block; MV chạy trên từng block |
| JDBC `executeBatch` | Ứng dụng Java | Phiên bản driver, ánh xạ kiểu, cách driver gom và gửi |
| Kafka engine + MV | Đọc thẳng từ Kafka | Offset commit sau khi ghi, nên replay có thể tạo trùng ([engines mục 7](clickhouse_engines.md#7-integration-engines)) |
| `s3()` / `file()` + `INSERT SELECT` | Nạp file lớn | Danh tính file, schema, nạp lại khi lỗi |

**HTTP và lỗi:** với INSERT, server đọc hết dữ liệu, ghi, rồi mới trả mã. 200 nghĩa là thành công. Lỗi trả mã 4xx/5xx kèm thông báo trong body, nhưng block **đã commit trước đó** trong cùng request vẫn còn ([write path mục 3.2](clickhouse_write_consistency.md#32-pham-vi-atomic)). Với SELECT trả dữ liệu dạng luồng, lỗi xảy ra **sau khi đã gửi header 200** sẽ chỉ xuất hiện ở cuối body. Client phải đọc hết body, hoặc dùng `wait_end_of_query=1` để server đệm kết quả trước khi gửi.

Đường của dự án là **Flink JDBC qua HTTP 8123**. Hợp đồng của Kafka engine không áp dụng cho đường này. Chi tiết nằm ở [pipeline sink](../data_pipeline/clickhouse_sink.md).

## 5. Input/Output Formats

| Format | Dạng | Tốc độ parse | Debug | Bẫy |
|---|---|---|---|---|
| `Native` | Cột, nhị phân, đúng cách ClickHouse lưu trong RAM | Nhanh nhất | Khó | Client và server phải hiểu cùng kiểu |
| `RowBinary` | Dòng, nhị phân | Nhanh | Khó | Sai thứ tự hay độ rộng một cột là lệch toàn bộ phần sau |
| `JSONEachRow` | Mỗi dòng một object JSON | Chậm hơn | Dễ | NULL, field thiếu, số lớn, định dạng thời gian |
| `CSV` / `TSV` | Text | Trung bình | Dễ | Escape, dấu phân cách, header, biểu diễn NULL |
| `Parquet` / `Arrow` | Cột, file | Nhanh | Trung bình | Ánh xạ kiểu logic (decimal, timestamp) |

Nguồn: [formats](https://clickhouse.com/docs/interfaces/formats), [JSONEachRow](https://clickhouse.com/docs/interfaces/formats/JSONEachRow).

**Bẫy số lớn khi xuất JSON:** `output_format_json_quote_64bit_integers = false` (default) xuất `UInt64` thành **số**, không có ngoặc kép. JavaScript chỉ giữ chính xác số nguyên tới 2^53, nên ID như `9007199254740993` bị làm tròn ở dashboard web. Bật setting này lên hoặc xuất ID dạng chuỗi.

## 6. Format settings & error tolerance

### 6.1 Các default lặng lẽ thay đổi dữ liệu

| Setting | Default 25.8 | Hành vi | Rủi ro |
|---|---|---|---|
| `input_format_null_as_default` | `true` | NULL vào cột **không** Nullable thành giá trị mặc định (0, '') | "Không biết" thành "bằng 0". Với JSON và cột số nguyên/số thực, tắt setting cũng **không** chặn được (xem dưới) |
| `input_format_skip_unknown_fields` | `true` | Field lạ trong JSON/TSKV bị **bỏ qua**, không báo | Nguồn đổi tên field thì cột mới nhận default, không ai biết |
| `input_format_defaults_for_omitted_fields` | `true` | Field thiếu thì lấy biểu thức `DEFAULT` của cột | Nguồn quên gửi field cũng không bị phát hiện |
| `date_time_input_format` | `basic` | Chỉ nhận vài định dạng cơ bản | Chuỗi ISO 8601 có offset (`+07:00`) có thể lỗi; `best_effort` nhận được nhiều dạng hơn |
| `input_format_allow_errors_num` / `_ratio` | 0 / 0 | Một dòng lỗi thì cả INSERT lỗi | An toàn: đây là default nên giữ |

Ba dòng đầu thuận tiện cho log và metric, nhưng **nguy hiểm cho dữ liệu nghiệp vụ**. Với bảng tài chính hay CDC, đặt `input_format_skip_unknown_fields = 0` trong profile của user ghi, để field bị đổi tên ở nguồn làm INSERT **lỗi rõ ràng** (`Unknown field found`) thay vì lặng lẽ thành 0. Nguồn: [format settings](https://clickhouse.com/docs/operations/settings/formats).

**`input_format_null_as_default = 0` không chặn được mọi NULL.** Đo trên 25.8.1.5101 ([số đo tham chiếu, E8](clickhouse_measurements.md#e8-null-va-field-la-khi-nap)):

| Định dạng, kiểu cột | `null` khi setting = 1 | `null` khi setting = 0 |
|---|---|---|
| JSON, `Int32` | 0 | **vẫn 0, không lỗi** |
| JSON, `Float64` | 0 | **NaN, không lỗi** |
| JSON, `Decimal`, `String`, `DateTime` | giá trị mặc định | lỗi |
| CSV `\N`, `Int32` | 0 | lỗi |
| Cột `Nullable(...)` | NULL | NULL |

Nguyên nhân nằm ở code: hàm đọc **số** từ JSON tự nhận chữ `null` và trả về 0 (hoặc NaN), trước khi setting kịp can thiệp ([SerializationNumber.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/DataTypes/Serializations/SerializationNumber.cpp), hàm `deserializeTextJSONImpl`). Vậy với cột số mà NULL có nghĩa (giảm giá, số lượng chưa biết), cách đáng tin là khai báo `Nullable`, hoặc kiểm tra ở pipeline trước khi ghi. Đừng dựa vào setting.

### 6.2 Chấp nhận lỗi một cách có kiểm soát

Bật `input_format_allow_errors_num = 10` cho phép bỏ tối đa 10 dòng lỗi. Đó là **quyết định bỏ dữ liệu**, nên phải đi kèm:

- Đếm số dòng bị bỏ, và biết dòng nào (ID, lý do).
- Đẩy dòng lỗi vào DLQ (dead letter queue) để xử lý lại.
- Đối soát số dòng nguồn với đích.

Dashboard "không còn exception" không chứng minh không mất dòng nào. Khả năng hỗ trợ bỏ lỗi khác nhau giữa các format, nên phải thử với đúng format đang dùng.

**Kiểm tra bằng fixture:** trước khi đưa pipeline lên production, gửi một file có đủ các trường hợp: field thiếu, `null`, chuỗi rỗng, số tràn, thời gian có và không có múi giờ, ký tự UTF-8, field lạ. Ghi lại hành vi thực tế của từng trường hợp.

## 7. clickhouse-client & clickhouse-local

- **`clickhouse-client`**: kết nối tới server qua native TCP (9000). Dùng cho thao tác tay, script và nạp file: `clickhouse-client --query "INSERT INTO t FORMAT CSV" < data.csv`.
- **`clickhouse-local`**: chạy engine ClickHouse **không cần server**, đọc file trực tiếp. Rất hợp để khám phá file hay chuyển format: `clickhouse-local --query "SELECT * FROM file('data.parquet') LIMIT 10"`. Nó không có replica, Keeper hay HTTP, nên không dùng làm bằng chứng về độ bền dữ liệu.

Nguồn: [client](https://clickhouse.com/docs/interfaces/cli), [clickhouse-local](https://clickhouse.com/docs/operations/utilities/clickhouse-local).

```sql
-- Xem settings đang hiệu lực của phiên (không thay đổi gì)
SELECT name, value, changed FROM system.settings
WHERE name IN ('async_insert', 'wait_for_async_insert', 'insert_deduplicate',
               'input_format_null_as_default', 'input_format_skip_unknown_fields');
```

Settings của bảng MergeTree nằm ở `system.merge_tree_settings` và trong DDL, không nằm trong `system.settings`.

## 8. Insert deduplication

Cơ chế (`block_id` là hash nội dung, cửa sổ 1.000 block / 7 ngày, `MergeTree` thường mặc định không dedup) nằm ở [write path mục 5](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication). Quy tắc cho pipeline:

| Làm | Không làm |
|---|---|
| Retry **đúng** batch cũ: cùng tập dòng, cùng ranh giới batch | Gom lại batch khác khi retry (hash đổi, dedup mất tác dụng) |
| Dùng `insert_deduplication_token` từ danh tính ổn định, ví dụ `topic-partition-offsetĐầu-offsetCuối` | Dùng một token cho hai nội dung khác nhau (batch thứ hai bị bỏ oan) |
| Đối soát theo business ID khi retry có thể vượt cửa sổ | Tạo token mới mỗi lần retry (không chặn được trùng) |

Nguồn: [deduplicating inserts on retries](https://clickhouse.com/docs/guides/developer/deduplicating-inserts-on-retries). Nếu bảng có MV, kiểm tra cả bảng đích. `ReplacingMergeTree` ở nguồn không hoàn tác những gì MV đã ghi.

## 9. Schema inference & DEFAULT columns

<span id="schema-inference-tu-oan-schema-tu-file"></span>
<span id="cot-tinh-toan-luc-insert"></span>

### 9.1 Schema inference

```sql
DESCRIBE file('events.jsonl');   -- ClickHouse đoán kiểu từ dữ liệu
```

ClickHouse đọc tối đa `input_format_max_rows_to_read_for_schema_inference` = **25.000** dòng đầu để đoán kiểu. File hôm nay toàn số nguyên không có nghĩa là ngày mai không có số thập phân hay `null`. Field JSON chỉ toàn `null` trong 25.000 dòng đầu được đoán là `String` (`input_format_json_infer_incomplete_types_as_strings = true`).

**Dùng inference để khám phá, không dùng làm schema production.** Bảng production phải có DDL viết tay, khớp với hợp đồng schema của nguồn.

### 9.2 Cột tính lúc insert

| Kiểu cột | Khi nào tính | Lưu trên đĩa? | Ví dụ |
|---|---|---|---|
| `DEFAULT expr` | Khi INSERT không có giá trị cho cột | Có | `created_date Date DEFAULT toDate(created_at)` |
| `MATERIALIZED expr` | **Luôn** tính khi INSERT; không nhận giá trị từ INSERT | Có | `domain String MATERIALIZED domain(url)` |
| `ALIAS expr` | Mỗi lần SELECT | Không | `amount_vnd Decimal ALIAS amount * rate` |
| `EPHEMERAL` | Chỉ dùng làm đầu vào cho cột khác khi INSERT | Không | Nhận JSON gốc để tách ra các cột |

Đổi biểu thức `DEFAULT` hay `MATERIALIZED` **không** tự tính lại dữ liệu cũ. Phải chạy `ALTER TABLE ... MATERIALIZE COLUMN`, tức một mutation. `MATERIALIZED` không xuất hiện trong `SELECT *`. Nguồn: [CREATE TABLE columns](https://clickhouse.com/docs/reference/statements/create/table).

Không dùng `DEFAULT now()` làm thời gian commit của nguồn. Đó là thời gian nạp, không phải thời gian sự kiện. Quy trình đổi schema (expand, migrate, contract) nằm ở [production](clickhouse_production.md).

## 10. Trade-offs & Best Practices

<span id="best-practices"></span>
<span id="trade-offs"></span>

### Best practices

1. **Batch có hai ngưỡng:** 10.000–100.000 dòng **và** tuổi tối đa khoảng 1 giây (theo yêu cầu freshness).
2. **Mỗi batch nằm trong ít partition**, lý tưởng là một.
3. **Retry đúng batch cũ**, có token ổn định.
4. **Tắt các default lặng lẽ** (`null_as_default`, `skip_unknown_fields`) cho dữ liệu nghiệp vụ.
5. **Format:** `Native` hoặc `RowBinary` cho throughput; `JSONEachRow` khi cần debug dễ.
6. **Đo end-to-end** từ commit ở nguồn tới lúc query thấy, không đo thời gian trả OK.

### Trade-offs

| Tăng | Được | Mất |
|---|---|---|
| Kích thước batch | Ít part, ít request | Trễ hơn; buffer RAM lớn hơn; retry tốn hơn |
| Ngưỡng tuổi T | Batch to hơn lúc tải thấp | Freshness kém hơn |
| Số batch song song | Throughput cao hơn | Nhiều part hơn cùng lúc |
| Khả năng chịu lỗi parse | Pipeline không dừng | Mất dòng; cần DLQ và đối soát |

**Triệu chứng "OK nhanh nhưng query thấy chậm"** có ít nhất ba giả thuyết: dữ liệu còn nằm trong buffer server (async `wait=0`), replica đọc bị trễ, hoặc query hay cache sai. Lần theo **một sự kiện cụ thể** qua từng tầng trước khi giảm timeout. Nếu retry do timeout đang tăng, giảm timeout có thể tạo thêm trùng lặp và thêm tải, làm tình hình tệ hơn.

## 11. Vòng Feynman

**Bước 1.** Đóng bài. Giải thích ba đơn vị batch, block và part, và vì sao 1 batch có thể thành 5 part.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Batch ở mục 2, format ở mục 5, default lặng lẽ ở mục 6, schema ở mục 9.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** sink Flink chỉ có ngưỡng 50.000 dòng, không có ngưỡng tuổi. Ban ngày 20.000 dòng/s, ban đêm 50 dòng/s. Freshness ban đêm ra sao?
2. **Bác bỏ:** "HTTP timeout chứng minh server chưa ghi."
3. **Đổi điều kiện:** team nguồn đổi tên field `amount` thành `total_amount` trong JSON, không báo trước. Với default 25.8, chuyện gì xảy ra ở ClickHouse?
4. **Đổi điều kiện:** đặt `wait_for_async_insert = 0` làm thời gian JDBC giảm từ 150 ms xuống 5 ms. Có kết luận được p95 từ commit tới query đã giảm không?
5. **Thiết kế:** nạp lại file CSV lịch sử 3 năm (dữ liệu nhiều tháng trộn lẫn) vào bảng partition theo tháng. Cách nạp nào để không bị lỗi partition và không tạo quá nhiều part?

??? note "Đối chiếu sau khi tự làm"

    1. Ban đêm cần 50.000 / 50 = **1.000 giây** (khoảng 17 phút) mới đủ một batch, nên dashboard trễ tới 17 phút. Ban ngày chỉ 2,5 giây. Sửa: thêm ngưỡng tuổi (ví dụ 1 giây). Ban đêm khi đó mỗi giây gửi một batch 50 dòng, và 50 dòng một lần vẫn chấp nhận được với 1 part mỗi giây.
    2. **Sai.** Server có thể đã commit, chỉ có response bị mất ([write path mục 5.1](clickhouse_write_consistency.md#51-van-e-ket-qua-khong-xac-inh)). Timeout là trạng thái **không xác định**. Phải retry đúng batch cũ (để dedup) hoặc đối soát trước.
    3. `input_format_skip_unknown_fields = true` nên `total_amount` bị **bỏ qua** không báo. `input_format_defaults_for_omitted_fields = true` nên cột `amount` nhận giá trị mặc định là **0**. Mọi đơn hàng mới có tiền bằng 0, INSERT vẫn thành công, và không có lỗi nào. Sửa: đặt `input_format_skip_unknown_fields = 0` cho user ghi, để INSERT lỗi ngay khi schema đổi. Thêm cảnh báo khi tổng tiền theo giờ giảm bất thường.
    4. **Không.** OK đến sớm hơn vì dữ liệu mới vào **buffer** (mốc M1), chưa thành part. Thời điểm query thấy được vẫn phụ thuộc flush (tới 200 ms) và replication. Còn rủi ro mới: node crash trước flush thì mất dữ liệu đã OK, và lỗi flush không về tới client. Phải đo từ commit tới lúc query thấy được, không đo thời gian JDBC.
    5. Nạp thẳng sẽ có block chạm hơn 100 tháng (`max_partitions_per_insert_block`) hoặc tạo hàng nghìn part nhỏ. Cách tốt: nạp file vào **bảng staging** không partition (hoặc dùng `clickhouse-local`/`s3()` đọc trực tiếp), rồi `INSERT INTO target SELECT ... WHERE toYYYYMM(ts) = 202301` **lần lượt từng tháng**. Mỗi lần chỉ chạm một partition, tạo ít part lớn, và có thể đối soát số dòng theo tháng. Nếu đích có MV, tính cả tác dụng của backfill lên bảng đích ([lifecycle mục 2](clickhouse_lifecycle_internals.md#2-backfill-dung-bang-ich-cho-du-lieu-a-co)).

    **Bước 4.** Viết lại lời giải thích ở Bước 1. Sau đó thiết kế bộ fixture kiểm tra cho pipeline của bạn theo mục 6.2, và ghi dự đoán cho từng trường hợp trước khi chạy.
