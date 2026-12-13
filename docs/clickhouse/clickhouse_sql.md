---
title: "ClickHouse SQL & Data Types — biểu diễn, NULL, cardinality và thời gian"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "SQL/type semantics tham chiếu dòng 25.8; fixture S01–S06 đã chạy 25.8.1.5101; toàn bộ ví dụ type/JSON và driver round-trip chưa nghiệm thu"
source_count: 18
---

# ClickHouse SQL & Data Types

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [fundamentals](clickhouse_fundamentals.md).

Bài I02, I04, I06, I08, I15 nối kiểu dữ liệu với tính đúng và chi phí. Đừng chọn kiểu chỉ vì “nhỏ hơn”: nó phải giữ được miền giá trị, nullability, precision, timezone và identity từ nguồn. Ví dụ tiền 10.10 không được phép thành một số gần đúng rồi mới ép về Decimal và gọi là khớp nguồn.

## 1. Data Types Đặc Trưng

### 1.1 LowCardinality – Dictionary Encoding

Cột lưu từ điển giá trị và các mã tham chiếu, tạo cơ hội giảm dữ liệu lặp; từ điển/layout có phạm vi implementation riêng, không là một ID global ổn định. Ít giá trị lặp thường có lợi, cardinality cao hoặc string quá ngắn có thể đổi trade-off. Không đặt ngưỡng tuyệt đối cho mọi workload; so bytes, insert và query trên cùng dữ liệu. Nguồn: [LowCardinality](https://clickhouse.com/docs/reference/data-types/lowcardinality).

### 1.2 Nullable – Use Sparingly

`Nullable(T)` cần biểu diễn tính có/không bên cạnh giá trị, ảnh hưởng lưu trữ và phép toán. NULL có nghĩa khác số 0/chuỗi rỗng; bỏ NULL chỉ để nhanh có thể phá schema nguồn. Aggregate, JOIN và các hàm có quy tắc riêng khi gặp NULL; xác định bằng case nhỏ. Nguồn: [Nullable](https://clickhouse.com/docs/reference/data-types/nullable), [aggregate NULL processing](https://clickhouse.com/docs/reference/functions/aggregate-functions).

```sql
SELECT count(), count(x), sum(x)
FROM (SELECT arrayJoin([toNullable(1), NULL, toNullable(2)]) AS x);
-- Dự đoán theo input: 3 row, 2 giá trị x có mặt, tổng 3.
```

### 1.3 Numeric Types

| Dữ liệu | Cần chốt | Sai lầm dễ gặp |
|---|---|---|
| ID/order | Miền có dấu/không dấu, độ rộng, encoding | UInt64 không chứa mọi tuple LSN; hash không giữ thứ tự |
| Tiền | Precision/scale, phép toán trung gian, overflow | Tạo float trước rồi ép Decimal không phục hồi số gốc |
| Số đo | Sai số Float32/64 chấp nhận được | So bằng tuyệt đối hoặc cộng vô điều kiện theo thứ tự phân tán |
| Dấu delta | Cần âm để retract | UInt underflow/ép kiểu không biến -100 thành delta hợp lệ |

```sql
SELECT toDecimal64('10.10', 2) + toDecimal64('0.20', 2);
```

Miền/precision và quy tắc overflow nằm trong [integer types](https://clickhouse.com/docs/reference/data-types/int-uint), [Decimal](https://clickhouse.com/docs/reference/data-types/decimal), [Float](https://clickhouse.com/docs/reference/data-types/float). Chọn kiểu trung gian đủ rộng và kiểm tra driver round-trip; kiểu tồn tại trong SELECT không chứng minh engine chấp nhận nó làm version.

### 1.4 Date/Time Types

Date là ngày lịch; DateTime/DateTime64 biểu diễn thời điểm với precision/timezone cần nêu rõ. Timestamp nguồn không có offset phải được gán quy ước, không đoán theo timezone máy ingest. Timezone ảnh hưởng parse/format/bucket, không thêm lại các chữ số precision đã mất. Nguồn: [DateTime64](https://clickhouse.com/docs/reference/data-types/datetime64).

```sql
SELECT toDateTime64('2026-12-01 00:00:00.123', 3, 'UTC');
```

SQL Server `rowversion` không là timestamp; `datetime2`, `datetimeoffset` và source commit time có nghĩa khác nhau. Xem [schema pipeline](../data_pipeline/schema_state_evolution.md) trước khi dùng thời gian làm version hoặc đo SLO.

## 2. Arrays – Mảng

Array giữ nhiều phần tử trong một dòng; hàm array xử lý bên trong row, `ARRAY JOIN` nở row. Với order có hai tags, sum(amount) sau ARRAY JOIN sẽ có hai đóng góp nếu không điều chỉnh. Ước lượng cost theo số phần tử sau mở, không chỉ số order. Nguồn: [ARRAY JOIN](https://clickhouse.com/docs/reference/statements/select/array-join).

```sql
SELECT tag, count()
FROM (SELECT ['a','b'] AS tags)
ARRAY JOIN tags AS tag
GROUP BY tag;
```

## 3. Maps & Tuples & Nested

<span id="31-map"></span>
<span id="32-tuple"></span>
<span id="33-nested"></span>


Map là các cặp key/value, lookup thiếu key có thể trả default của kiểu; dùng `mapContains` khi phải phân biệt “không có” và “có giá trị 0”. Không giả định key unique hoặc map lookup là hash index O(1) cho mọi layout. Tuple nhóm giá trị có kiểu, hữu ích để giữ một row trong `argMax`. Nested biểu diễn nhóm trường lặp liên hệ nhau; representation/flatten phụ thuộc setting, phải giữ alignment khi ingest. Nguồn: [Map](https://clickhouse.com/docs/reference/data-types/map), [Tuple](https://clickhouse.com/docs/reference/data-types/tuple), [Nested](https://clickhouse.com/docs/reference/data-types/nested-data-structures/nested).

```sql
SELECT m['missing'], mapContains(m, 'missing')
FROM (SELECT map('present', toUInt64(0)) AS m);
```

## 4. JSON Handling

<span id="41-jsonextract-functions"></span>
<span id="42-json-data-type-v226"></span>


String + `JSONExtract...` parse theo hàm/đường dẫn; typed `JSON` có cơ chế subcolumn/dynamic path riêng. Không nhầm kiểu JSON hiện tại với ví dụ `Object('json')`/experimental của release cũ. Path thiếu, null JSON, parse fail và giá trị default phải có test; schema inference không là hợp đồng kiểu ổn định cho CDC. Nguồn: [JSON type](https://clickhouse.com/docs/reference/data-types/newjson), [JSON functions](https://clickhouse.com/docs/reference/functions/regular-functions/json-functions).

Chọn cột typed cho field thường lọc/tổng hợp; giữ raw khi cần audit/reprocess, với chi phí lưu trữ và quyền PII. Nhiều path không giới hạn có thể tăng metadata/công việc; so với schema cố định và overflow/shared representation của build, không gọi mọi JSON đều scan nguyên chuỗi.

## 5. Window Functions

Window tính theo một partition và frame mà vẫn giữ dòng kết quả. Cần phân biệt `PARTITION BY` trong window với partition lưu trữ của MergeTree. Thứ tự bằng nhau cần tie-breaker để kết quả theo dòng tái lập được.

```sql
SELECT number,
       sum(number) OVER (ORDER BY number ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS rolling
FROM numbers(4)
ORDER BY number;
-- Dự đoán rolling: 0,1,3,5; frame đã ghi tường minh.
```

`ROWS` và `RANGE` không thay nhau tùy ý khi có peers; sort/buffer làm RAM tăng theo dạng window. Nguồn: [window functions](https://clickhouse.com/docs/reference/functions/window-functions).

## 6. CTEs & Subqueries

CTE thông thường là cách đặt tên biểu thức/subquery, không được mặc định là cache kết quả đã materialize. Tham chiếu nhiều lần có thể thực thi lại; nguồn nondeterministic có thể cho dữ liệu khác. Scalar alias cũng cần xét name resolution; không dùng nó như transaction snapshot. Nguồn: [WITH](https://clickhouse.com/docs/reference/statements/select/with).

Trước khi “tối ưu bằng CTE”, xem EXPLAIN và query log; nếu cần reuse có lifetime/snapshot rõ, chọn bảng tạm/materialization phù hợp rồi tính chi phí tạo/đọc/cleanup. Không suy tất cả feature WITH của tài liệu online mới đều có ở baseline 25.8.

## 7. JOIN Types & Algorithms

<span id="71-join-types"></span>
<span id="72-join-algorithms"></span>


`ALL` giữ các kết hợp khớp; `ANY` giới hạn cách lấy match theo strictness nhưng không bảo đảm chọn phiên bản mới nhất. `LEFT` giữ phía trái với biểu diễn unmatched tùy `join_use_nulls`/kiểu. `SEMI/ANTI` phục vụ tồn tại/không tồn tại; ASOF cần điều kiện equality/time đúng và data layout thích hợp. Nguồn: [JOIN clause](https://clickhouse.com/docs/reference/statements/select/join).

Ví dụ một order amount=100 JOIN hai dòng dimension cùng id có thể tạo tổng 200. Cải thiện RAM hash table không sửa lỗi grain này. Algorithm hash/grace hash/sort merge/direct được phân tích tại [query execution](clickhouse_query_execution.md) và [performance](clickhouse_performance.md); chọn semantics trước setting.

## 8. Advanced GROUP BY

State theo group là đơn vị chi phối RAM, không chỉ số row trả ra. ROLLUP/CUBE/GROUPING SETS tạo nhiều mức tổng; dùng `GROUPING` và quy ước default/null để phân biệt subtotal với key thực. `WITH TOTALS` có output semantics riêng, không tự là một row gộp cùng bảng cho mọi format. Nguồn: [GROUP BY](https://clickhouse.com/docs/reference/statements/select/group-by).

Với tenant có id=0 thật, không nhìn giá trị 0 ở subtotal để suy đó là tenant 0. Cần giữ dấu mức tổng và test qua client/format thực tế.

## 9. SAMPLE – Approximate Queries

SAMPLE chọn vùng theo sampling expression trong key; không là LIMIT ngẫu nhiên và `SAMPLE 100000` không hứa đúng 100000 row. Cùng user có thể cùng mẫu nếu hash user là sampling key; điều này ảnh hưởng phân bố/ước lượng. Nguồn: [SAMPLE](https://clickhouse.com/docs/reference/statements/select/sample).

```sql
CREATE TABLE sampled_events (uid UInt64, ts DateTime('UTC'))
ENGINE = MergeTree
ORDER BY (intHash32(uid), uid, ts)
SAMPLE BY intHash32(uid);
```

Không nhân mọi aggregate với 1/tỷ lệ: sum/count có thể cần scale theo hợp đồng mẫu, average/quantile/distinct có semantics khác. Phân biệt sampling error và algorithm approximation của aggregate; phải nêu yêu cầu độ sai trước khi chọn.

## 10. Useful Functions

Catalog và cơ chế canonical ở [functions/combinators](clickhouse_functions.md): scalar/array/time/string/conditional, distinct/quantile/state/funnel. Đọc `toTypeName`, check boundary/NULL/empty/tie trước dữ liệu thật. Hash phục vụ routing/lookup có xác suất collision, không là version comparator hay cơ chế mã hóa bí mật.

## 11. Tự giảng và phép kiểm chứng

Tự giảng vì sao hai tags có thể nhân tổng một order. Ghi chỗ chưa hiểu, đọc mục 2/7. Dự đoán NULL trong count(x), bác bỏ “SAMPLE n lấy đúng n row”, rồi đổi JOIN từ ALL sang ANY và giải thích còn rủi ro nào.

??? note "Đối chiếu sau khi tự làm"

    Count(x) bỏ giá trị NULL theo hợp đồng aggregate, count() đếm row. SAMPLE chịu layout và expression, không là đúng n. ANY có thể tránh nở match nhưng không tự chọn dimension latest hoặc historical đúng thời điểm. Viết lại mô hình row cardinality và thử biến thể có dimension trùng version hoặc order không có tag.

Bài toán chuyển giao: nguồn đổi scale tiền từ 2 sang 4 và timestamp từ millisecond sang microsecond. So hai phương án migrate trực tiếp/backfill sang bảng mới; nêu precision, compatibility, đối soát và điều kiện cutover. Xem [production](clickhouse_production.md), không chỉ thay DDL rồi gọi migration hoàn tất.
