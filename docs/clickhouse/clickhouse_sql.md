---
title: "ClickHouse SQL & Data Types — biểu diễn, NULL, cardinality và thời gian"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL/type semantics dòng 25.8; default đối chiếu source v25.8.1.5101-lts; fixture S01–S06 đã chạy 25.8.1.5101; ví dụ type/JSON inline và driver round-trip chưa nghiệm thu"
source_count: 19
---

# ClickHouse SQL & Data Types

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [fundamentals](clickhouse_fundamentals.md).

**Bài này dành cho ai:** người viết `CREATE TABLE` và query đầu tiên, cần chọn kiểu dữ liệu sao cho vừa đúng nghĩa vừa rẻ, và tránh những chỗ SQL của ClickHouse khác PostgreSQL hay MySQL.

**Học xong bạn làm được:**

1. Chọn kiểu cho tiền, thời gian, ID, chuỗi lặp và dữ liệu bán cấu trúc, kèm lý do theo cách lưu trữ.
2. Dự đoán số dòng kết quả khi có `ARRAY JOIN`, `JOIN` với khóa trùng, hay `GROUP BY ... WITH ROLLUP`, để tránh cộng trùng.
3. Nhận ra những default có thể **lặng lẽ đổi nghĩa dữ liệu**: NULL thành 0, field lạ bị bỏ, số nguyên tràn.

Bài chịu trách nhiệm I02, I04, I06, I08, I15 trong [ma trận roadmap](roadmap.md). Default lấy từ source **v25.8.1.5101-lts**.

**Nguyên tắc:** kiểu dữ liệu phải giữ được **nghĩa** của nguồn trước đã (miền giá trị, NULL, độ chính xác, múi giờ), rồi mới tới nhỏ và nhanh. Ví dụ: số tiền 10,10 đi qua `Float64` rồi mới ép về `Decimal` thì không còn là số gốc.

## 1. Data Types Đặc Trưng

### 1.1 LowCardinality – Dictionary Encoding

```text
Cột String thường:        ['view','view','buy','view','buy']   → lưu 5 chuỗi
LowCardinality(String):   từ điển {0:'view', 1:'buy'} + mã [0,0,1,0,1]
```

Chuỗi lặp nhiều được thay bằng mã số nhỏ. So sánh, `GROUP BY` và lọc chạy trên mã số thay vì so chuỗi. Theo tài liệu, hiệu quả thường cao khi số giá trị khác nhau **dưới 10.000**. Từ điển được ghi theo part, kích thước tối đa khi ghi là `low_cardinality_max_dictionary_size` = 8.192; vượt mức này thì phần còn lại được ghi theo cách khác và lợi ích giảm. Nguồn: [LowCardinality](https://clickhouse.com/docs/reference/data-types/lowcardinality).

| Cột | Dùng LowCardinality? |
|---|---|
| `event_type`, `country`, `status`, `service_name` | Có |
| `url`, `user_agent` (hàng triệu giá trị) | Thường không: từ điển to, lợi ích mất |
| `user_id`, `order_id` | Không: dùng kiểu số |

LowCardinality là **cách biểu diễn**, không phải codec nén (codec vẫn áp dụng thêm lên trên). Nó cũng không phải mã hóa bảo mật.

### 1.2 Nullable – Use Sparingly

`Nullable(T)` lưu thêm một stream "null map", mỗi dòng một byte cho biết giá trị có phải NULL không ([storage mục 3.4](clickhouse_storage_internals.md#34-mot-cot-co-the-co-nhieu-stream)). Mỗi lần đọc cột phải đọc thêm stream này, và nhiều hàm có đường xử lý riêng cho NULL.

Dùng `Nullable` khi **NULL có nghĩa khác** giá trị mặc định: "chưa đo" khác "đo được 0", "chưa có ngày giao" khác "ngày 1970-01-01". Không bỏ `Nullable` chỉ để nhanh hơn nếu nguồn thật sự có NULL mang nghĩa.

```sql
SELECT count(), count(x), sum(x), avg(x)
FROM (SELECT arrayJoin([toNullable(1), NULL, toNullable(2)]) AS x);
-- count() = 3 (đếm dòng), count(x) = 2 (bỏ NULL), sum = 3, avg = 1.5 (trên 2 giá trị, không phải 3)
```

**Bẫy quan trọng nhất khi nạp dữ liệu:** `input_format_null_as_default = true` là default. Ghi NULL vào cột **không** `Nullable` sẽ không báo lỗi mà **lặng lẽ thành giá trị mặc định**: 0, chuỗi rỗng, `1970-01-01`. Nếu nguồn có NULL mang nghĩa, cột phải là `Nullable`, hoặc phải chặn ở pipeline. Đặt `input_format_null_as_default = 0` làm INSERT lỗi với nhiều kiểu, nhưng **không** với cột số nguyên và số thực trong JSON: `null` vẫn thành 0 (hoặc NaN) vì bộ đọc số của JSON tự xử lý chữ `null` ([ingestion mục 6.1](clickhouse_ingestion_formats.md#61-cac-default-lang-le-thay-oi-du-lieu), [số đo E8](clickhouse_measurements.md#e8-null-va-field-la-khi-nap)). Nguồn: [Nullable](https://clickhouse.com/docs/reference/data-types/nullable).

### 1.3 Numeric Types

| Dữ liệu | Kiểu nên dùng | Bẫy |
|---|---|---|
| ID, đếm | `UInt32`/`UInt64` (không âm), `Int64` (có thể âm) | **Số nguyên tràn không báo lỗi**: phép cộng tự nâng kiểu tới 64 bit, nhưng `toInt64(9223372036854775807) + 1` ra số âm lớn nhất |
| Tiền | `Decimal(P, S)` | Tạo `Float64` trước rồi ép sang `Decimal` thì đã mất số gốc |
| Delta (có thể âm) | `Int64` hoặc `Decimal` | `UInt` không biểu diễn được -100 |
| Số đo khoa học | `Float64` | Không so bằng tuyệt đối; `sum` có thể lệch rất nhỏ giữa các lần chạy vì thứ tự cộng song song khác nhau |

`Decimal` chọn kiểu lưu theo độ chính xác P: P ≤ 9 dùng 4 byte, ≤ 18 dùng 8 byte, ≤ 38 dùng 16 byte, ≤ 76 dùng 32 byte. Phép cộng và nhân Decimal **có** kiểm tra tràn (`decimal_check_overflow = true`), khác với số nguyên. Nguồn: [Decimal](https://clickhouse.com/docs/reference/data-types/decimal), [integer types](https://clickhouse.com/docs/reference/data-types/int-uint), [Float](https://clickhouse.com/docs/reference/data-types/float).

```sql
SELECT toDecimal64('10.10', 2) + toDecimal64('0.20', 2);   -- 10.30 chính xác
SELECT 0.1 + 0.2;                                          -- 0.30000000000000004 (Float64)
```

### 1.4 Date/Time Types

| Kiểu | Lưu trên đĩa | Khoảng giá trị | Dùng cho |
|---|---|---|---|
| `Date` | Số ngày kể từ 1970-01-01, 2 byte | 1970-01-01 → 2149-06-06 | Ngày lịch |
| `Date32` | 4 byte | 1900 → 2299 | Ngày sinh, dữ liệu lịch sử |
| `DateTime` | Số giây Unix (UTC), 4 byte | 1970-01-01 00:00:00 → 2106-02-07 06:28:15 | Thời điểm, độ chính xác giây |
| `DateTime64(P)` | Số đơn vị 10^-P giây, 8 byte | 1900 → 2299 | Thời điểm, ms (P=3) hay µs (P=6) |

**Múi giờ không nằm trong giá trị mà nằm trong kiểu cột.** `DateTime('Asia/Ho_Chi_Minh')` và `DateTime('UTC')` cùng lưu một số giây Unix. Múi giờ chỉ ảnh hưởng tới cách **parse** chuỗi đầu vào, cách **hiển thị**, và các hàm như `toStartOfDay`, `toDate`. Không ghi rõ múi giờ thì dùng múi giờ của **server**. Hai server khác cấu hình sẽ chia ngày khác nhau. Nguồn: [DateTime](https://clickhouse.com/docs/sql-reference/data-types/datetime), [DateTime64](https://clickhouse.com/docs/reference/data-types/datetime64).

```sql
SELECT toDateTime('2026-12-24 23:30:00', 'UTC') AS t,
       toDate(t)                         AS ngay_utc,      -- 2026-12-24
       toDate(t, 'Asia/Ho_Chi_Minh')     AS ngay_vn;       -- 2026-12-25
```

Quy tắc: luôn ghi rõ múi giờ trong kiểu cột (`DateTime('UTC')`). Timestamp nguồn không có offset thì phải thống nhất quy ước, không đoán theo máy ingest. Với SQL Server, `rowversion` **không** phải thời gian; `datetime2`, `datetimeoffset` và thời điểm commit có nghĩa khác nhau. Xem [schema pipeline](../data_pipeline/schema_state_evolution.md).

## 2. Arrays – Mảng

```sql
SELECT order_id, amount, tag
FROM (SELECT 1 AS order_id, 100 AS amount, ['gift', 'sale'] AS tags)
ARRAY JOIN tags AS tag;
-- 2 dòng: (1, 100, 'gift'), (1, 100, 'sale')
```

`ARRAY JOIN` biến **một dòng có mảng n phần tử thành n dòng**. Sau đó `sum(amount)` ra 200 thay vì 100: số tiền bị nhân với số tag. Đây không phải lỗi của `sum`, mà là **đơn vị dòng** (grain) đã đổi từ "đơn hàng" sang "đơn hàng × tag".

- Mảng rỗng: `ARRAY JOIN` **bỏ** dòng đó; `LEFT ARRAY JOIN` giữ lại với giá trị mặc định.
- Muốn đếm theo tag mà vẫn cộng đúng tiền: tính tổng tiền ở grain đơn hàng trước, hoặc dùng hàm mảng không làm nở dòng (`has(tags, 'sale')`, `arrayCount`).

Nguồn: [ARRAY JOIN](https://clickhouse.com/docs/reference/statements/select/array-join). Các hàm `arrayMap`, `arrayFilter` nằm ở [functions mục 6](clickhouse_functions.md#6-higher-order-array-functions).

## 3. Maps & Tuples & Nested

<span id="31-map"></span>
<span id="32-tuple"></span>
<span id="33-nested"></span>

| Kiểu | Là gì | Bẫy |
|---|---|---|
| `Map(K, V)` | Cặp key/value trong một dòng; lưu thành hai mảng `keys` và `values` | Đọc key không tồn tại trả **giá trị mặc định** (0, ''), không phải NULL. Tra key là quét mảng trong dòng, không phải hash index |
| `Tuple(T1, T2, …)` | Nhóm vài giá trị có kiểu | Hữu ích để giữ cả dòng trong `argMax(tuple(a, b), version)` |
| `Nested(...)` | Nhiều mảng song song cùng độ dài | Mảng lệch độ dài khi ingest sẽ lỗi; phải giữ thẳng hàng |

```sql
SELECT m['missing'] AS gia_tri, mapContains(m, 'missing') AS co_key
FROM (SELECT map('present', toUInt64(0)) AS m);
-- gia_tri = 0, co_key = 0  → phải dùng mapContains để phân biệt "không có" với "bằng 0"
```

Nguồn: [Map](https://clickhouse.com/docs/reference/data-types/map), [Tuple](https://clickhouse.com/docs/reference/data-types/tuple), [Nested](https://clickhouse.com/docs/reference/data-types/nested-data-structures/nested).

## 4. JSON Handling

<span id="41-jsonextract-functions"></span>
<span id="42-json-data-type-v226"></span>

Có hai cách lưu JSON:

| | `String` + `JSONExtract*` | Kiểu `JSON` |
|---|---|---|
| Lưu | Nguyên chuỗi | Tách mỗi path thành một **subcolumn** riêng |
| Đọc `payload.user.id` | Parse cả chuỗi ở mọi dòng | Chỉ đọc subcolumn `user.id`, như một cột bình thường |
| Schema thay đổi | Không ảnh hưởng | Path mới tự thành subcolumn |
| Chi phí | Đọc chậm, ghi rẻ | Ghi tốn hơn; nhiều path làm metadata lớn |

Kiểu `JSON` mặc định tách tối đa **1.024 path** thành subcolumn riêng (`max_dynamic_paths`, theo [DataTypeObject.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/DataTypes/DataTypeObject.h)). Path vượt giới hạn được gom vào một vùng lưu chung, đọc chậm hơn. Có thể khai báo kiểu cố định cho path quan trọng: `JSON(user.id UInt64, amount Decimal(18,2))`. Đừng nhầm với kiểu `Object('json')` thử nghiệm của các bản cũ. Nguồn: [JSON type](https://clickhouse.com/docs/reference/data-types/newjson), [JSON functions](https://clickhouse.com/docs/reference/functions/regular-functions/json-functions).

**Lời khuyên thiết kế:** field hay lọc hay tổng hợp nên đưa ra **cột riêng có kiểu**. Giữ JSON gốc nếu cần audit hoặc xử lý lại, nhưng nhớ JSON gốc có thể chứa dữ liệu cá nhân. Viết test cho path thiếu, `null` trong JSON và giá trị sai kiểu.

## 5. Window Functions

Window function tính trên một nhóm dòng liên quan nhưng **giữ nguyên số dòng**, khác `GROUP BY` gộp nhiều dòng thành một.

```sql
SELECT number,
       sum(number) OVER (ORDER BY number ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS rolling
FROM numbers(4)
ORDER BY number;
-- number: 0, 1, 2, 3  → rolling: 0, 1, 3, 5
```

- `PARTITION BY` trong window chia nhóm tính toán; nó **không liên quan** tới `PARTITION BY` lưu trữ của MergeTree.
- `ROWS` đếm theo dòng; `RANGE` gộp các dòng có cùng giá trị `ORDER BY` (peer). Kết quả khác nhau khi có giá trị trùng.
- Thứ tự trùng cần cột phụ để phân định (tie-breaker), nếu không kết quả không lặp lại được giữa các lần chạy.
- Window cần sort và giữ dữ liệu của partition trong RAM, nên partition lớn thì RAM lớn.

Nguồn: [window functions](https://clickhouse.com/docs/reference/functions/window-functions).

## 6. CTEs & Subqueries

`WITH x AS (SELECT ...)` trong ClickHouse là **đặt tên cho một subquery**, không phải lưu kết quả tạm. Tham chiếu `x` ba lần có thể chạy subquery ba lần. Nếu subquery có `rand()` hay `now()`, ba lần có thể ra ba kết quả khác nhau. Nguồn: [WITH](https://clickhouse.com/docs/reference/statements/select/with).

Cần tính một lần rồi dùng nhiều lần thì tạo bảng tạm (`CREATE TEMPORARY TABLE ... AS SELECT`), và tính cả chi phí tạo và dọn. Kiểm tra bằng `EXPLAIN` và `system.query_log` trước khi kết luận CTE làm query nhanh hơn.

## 7. JOIN Types & Algorithms

<span id="71-join-types"></span>
<span id="72-join-algorithms"></span>

| Loại | Kết quả | Bẫy |
|---|---|---|
| `INNER` / `LEFT` / `RIGHT` / `FULL` | Như SQL chuẩn | `LEFT JOIN` không khớp trả **giá trị mặc định** (0, ''), không phải NULL, trừ khi `join_use_nulls = 1` |
| `ALL` (mặc định) | Mọi cặp khớp | Khóa phía phải trùng thì nhân dòng phía trái |
| `ANY` | Một dòng khớp bất kỳ | Không phải dòng mới nhất; chỉ chặn việc nhân dòng |
| `SEMI` / `ANTI` | Có / không có dòng khớp; chỉ trả cột phía trái | Thay cho `IN` / `NOT IN` với điều kiện phức tạp |
| `ASOF` | Khớp dòng gần nhất theo một cột thứ tự (thường là thời gian) | Cần điều kiện bằng cộng một điều kiện `>=`/`<=` |

```text
orders:     (id=1, customer=5, amount=100)
customers:  (id=5, name='A'), (id=5, name='A-renamed')     ← khóa trùng

orders ALL JOIN customers → 2 dòng → sum(amount) = 200       sai
orders ANY JOIN customers → 1 dòng, name có thể là 'A' hoặc 'A-renamed'
```

Sửa lỗi nhân dòng phải sửa **dữ liệu hoặc grain** (dimension phải duy nhất theo khóa, hoặc chọn đúng phiên bản theo thời gian bằng `ASOF`). Đổi thuật toán JOIN không sửa được. Thuật toán và RAM nằm ở [query execution mục 4](clickhouse_query_execution.md#4-join). Nguồn: [JOIN clause](https://clickhouse.com/docs/reference/statements/select/join).

## 8. Advanced GROUP BY

`GROUP BY ... WITH ROLLUP`, `WITH CUBE` và `GROUPING SETS` tạo thêm **dòng tổng phụ**. Trong dòng tổng phụ, cột bị gộp nhận **giá trị mặc định** (0, ''), nên tenant có id 0 thật sẽ trông giống dòng tổng.

```sql
SELECT tenant_id, day, sum(amount), grouping(tenant_id) AS is_total
FROM revenue
GROUP BY ROLLUP(tenant_id, day);
-- is_total = 1 → dòng tổng phụ; đừng dựa vào tenant_id = 0
```

`WITH TOTALS` trả thêm một dòng tổng **tách riêng** trong một số format (JSON có trường `totals`); client có thể không hiển thị nó như một dòng thường. Nguồn: [GROUP BY](https://clickhouse.com/docs/reference/statements/select/group-by).

## 9. SAMPLE – Approximate Queries

```sql
CREATE TABLE sampled_events (uid UInt64, ts DateTime('UTC'))
ENGINE = MergeTree
ORDER BY (intHash32(uid), uid, ts)
SAMPLE BY intHash32(uid);

SELECT count() * 10 FROM sampled_events SAMPLE 0.1;   -- ước lượng tổng từ 10% user
```

`SAMPLE 0.1` chọn những dòng có `intHash32(uid)` nằm trong 10% đầu của miền hash. Vì dữ liệu đã sort theo hash, đây là một **đoạn liền** trong index, nên đọc thật sự chỉ khoảng 10% dữ liệu. Hệ quả:

- Mẫu là **theo user**: một user hoặc nằm trọn trong mẫu, hoặc không. Tốt cho "số user", "hành vi trung bình mỗi user". Cùng user luôn vào cùng mẫu giữa các lần chạy.
- `count` và `sum` nhân với 1/tỉ lệ (dùng `_sample_factor`). `avg`, quantile và tỉ lệ thì không cần nhân. `uniq` cần cách ước lượng riêng.
- `SAMPLE 100000` (số tuyệt đối) **không** trả đúng 100.000 dòng.
- Sampling key phải có trong primary key. Thêm sau khi tạo bảng là không đơn giản, nên phải thiết kế từ đầu.

Nguồn: [SAMPLE](https://clickhouse.com/docs/reference/statements/select/sample).

## 10. Useful Functions

Danh mục hàm và combinator (`-If`, `-State`, `-Merge`) nằm ở [functions](clickhouse_functions.md). Ba thói quen giúp tránh lỗi:

- `SELECT toTypeName(expr)` để biết kiểu thật của một biểu thức.
- Thử trước với biên: NULL, mảng rỗng, chuỗi rỗng, giá trị trùng, số âm.
- Hàm hash (`cityHash64`, `sipHash64`) dùng để chia dữ liệu hay tra cứu, **không** để so thứ tự version, và không để bảo mật.

## 11. Tự giải thích theo Feynman

**Bước 1.** Đóng bài. Giải thích cho đồng nghiệp vì sao `sum(amount)` của một đơn hàng có hai tag lại gấp đôi sau `ARRAY JOIN`, dùng khái niệm "grain".

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. NULL ở mục 1.2, tiền ở mục 1.3, thời gian ở mục 1.4, JOIN ở mục 7.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** cột `discount Decimal(18,2)` (không Nullable). Kafka gửi `{"discount": null}` cho đơn không có giảm giá, và `{"discount": 0}` cho đơn giảm 0đ. Sau khi nạp, phân biệt được hai loại đơn không?
2. **Bác bỏ:** "`DateTime('Asia/Ho_Chi_Minh')` lưu giờ Việt Nam, còn `DateTime('UTC')` lưu giờ UTC, nên đổi múi giờ cột phải convert dữ liệu."
3. **Đổi điều kiện:** `LEFT JOIN customers` để lấy `segment` (kiểu `UInt8`, 0 = khách thường). Đơn có khách không tồn tại thì `segment` ra bao nhiêu? Vì sao nguy hiểm?
4. **Đổi điều kiện:** báo cáo doanh thu theo ngày, server đặt `UTC`, khách hàng ở Việt Nam. Đơn lúc 23:30 UTC ngày 24/12 thuộc ngày nào?
5. **Thiết kế:** nguồn đổi scale tiền từ 2 sang 4 chữ số thập phân, và timestamp từ millisecond sang microsecond. So sửa bảng tại chỗ với tạo bảng mới rồi backfill.

??? note "Đối chiếu sau khi tự làm"

    1. **Không.** `input_format_null_as_default = true` biến `null` thành `0.00`, giống hệt đơn giảm 0đ. Thông tin "không có giảm giá" bị mất lúc nạp, không lấy lại được. Sửa: khai báo `Nullable(Decimal(18,2))`, hoặc thêm cột cờ `has_discount`. Với riêng cột Decimal, đặt `input_format_null_as_default = 0` cũng làm INSERT báo lỗi (đã đo ở E8). Nhưng nếu cột là `Int32` hay `Float64` thì setting này không có tác dụng với JSON, nên `Nullable` là cách an toàn chung. Kiểm tra bằng fixture có cả `null` lẫn `0`.
    2. **Sai.** Cả hai đều lưu số giây Unix (UTC). Múi giờ nằm trong **kiểu cột**, chỉ ảnh hưởng parse, hiển thị và các hàm theo ngày. Đổi múi giờ của kiểu cột không làm đổi số giây Unix đã lưu, chỉ đổi cách hiển thị và cách chia ngày. Nhưng nếu dữ liệu **đã được parse sai múi giờ** lúc nạp thì giá trị đã sai, và đổi kiểu không sửa được.
    3. `segment = 0`, vì `join_use_nulls = 0` nên dòng không khớp nhận giá trị mặc định. Đơn của khách **không tồn tại** bị tính vào nhóm "khách thường", và báo cáo theo segment sai mà không có dấu hiệu gì. Sửa: `SETTINGS join_use_nulls = 1`, hoặc dùng mã khác 0 cho "khách thường", hoặc kiểm tra số đơn không khớp riêng.
    4. Theo `toDate(t)` với server UTC thì là **24/12**; theo giờ Việt Nam (UTC+7) thì đó là 06:30 sáng **25/12**. Báo cáo cho khách Việt Nam phải dùng `toDate(t, 'Asia/Ho_Chi_Minh')`, hoặc khai báo múi giờ trong kiểu cột. Đây cũng là lý do partition `toYYYYMM(event_time)` có thể xếp đơn đêm 31/12 sang tháng khác với báo cáo kế toán.
    5. **Sửa tại chỗ** (`MODIFY COLUMN amount Decimal(18,4)`, `DateTime64(6)`): một mutation viết lại cột trên mọi part. Đơn giản, nhưng tốn I/O, khó rollback, và trong lúc chạy có part cũ lẫn mới. Hơn nữa, dữ liệu cũ **không có** thêm chữ số chính xác: chỉ thêm số 0. **Bảng mới + backfill:** tạo bảng kiểu mới, ghi kép (dual-write) từ thời điểm cắt, backfill dữ liệu cũ, đối soát (tổng tiền, số dòng theo ngày), rồi đổi reader. Tốn công hơn nhưng có đường lui. Kiểm tra cả driver (JDBC có hiểu `DateTime64(6)` không) và mọi MV hay bảng đích phụ thuộc. Xem [production](clickhouse_production.md).

    **Bước 4.** Viết lại giải thích ở Bước 1. Sau đó tự tạo biến thể: đơn hàng có mảng `items` (mỗi item có giá) và mảng `tags`. Viết query tính tổng tiền theo tag mà không bị nhân trùng, rồi dự đoán kết quả trên 2 đơn mẫu.
