---
title: "ClickHouse Functions — state, merge và nghĩa của phép tính"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Aggregate/combinator tham chiếu 25.8; avg state S03 đã chạy trên 25.8.1.5101; mọi hàm/kiểu/ví dụ còn cần kiểm tra riêng"
source_count: 11
---

# ClickHouse Functions & Aggregate Combinators

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [SQL/types](clickhouse_sql.md), [query pipeline](clickhouse_query_execution.md).

Bài I02, I04, I06–I08 giải thích một phép tổng hợp lưu gì giữa lúc đọc và trả kết quả. **State** là thông tin trung gian phải giữ để xử lý tiếp; không phải lúc nào cũng bằng số cuối cùng. Với điểm 10,20,30, average cần phân biệt nhóm có ba quan sát với một nhóm chỉ có giá trị 20.

## 1. Vì sao function quan trọng

Hàm scalar nhận giá trị/cột và trả kết quả theo dòng; aggregate kết hợp nhiều dòng thành state rồi finalize; window giữ nghĩa theo partition/frame của dòng kết quả. Một tên hàm giống nhau không chứng minh phép tính có cùng semantics khi đổi NULL, kiểu, thứ tự, duplicate hoặc frame. Các biểu diễn cột và pipeline được giải thích tại [query execution](clickhouse_query_execution.md).

Lần tay average: `(sum=0,n=0) → (10,1) → (30,2) → (60,3) → 20`. Nếu chia đầu vào thành `[10]` và `[20,30]`, merge `(10,1)+(50,2)=(60,3)`. Lấy trung bình hai kết quả `10` và `25` cho `17.5`, sai vì mất trọng số. Đây là phép tính minh họa, không benchmark.

## 2. Aggregate Combinators

Combinator thay giao diện của một aggregate. Xem [combinators](https://clickhouse.com/docs/reference/functions/aggregate-functions/combinators) để kiểm tra thứ tự hậu tố và hàm được hỗ trợ.

| Biểu thức | Việc làm | Bẫy |
|---|---|---|
| `sumIf(amount, ok)` | Chỉ thêm dòng thỏa điều kiện | Không đồng nghĩa NULL và 0 là cùng một nghĩa |
| `uniqArray(ids)` | Đếm giá trị phần tử phân biệt trên mọi mảng đầu vào | Không phải số mảng hoặc tổng số phần tử kể cả trùng |
| `uniqArrayIf(ids, ok)` | Mảng + điều kiện theo dòng | `Array` đứng trước `If`; không gắn hậu tố tùy ý |
| `avgState(x)` | Trả state thay kết quả cuối | State có kiểu hàm/tham số/argument |
| `avgMerge(s)` | Merge state rồi finalize | Không nhận một Float64 trung bình thông thường |
| `avgMergeState(s)` | Merge và vẫn trả state | Chưa phải số để hiển thị |
| `sumSimpleState(x)` | Biểu diễn simple-state nếu được hỗ trợ | Không mở rộng thành `avgSimpleState` tùy ý |

Điều kiện để chuyển tính toán sang ghi là có thể merge các state tương thích mà vẫn bảo toàn nghĩa. **Mergeable không đồng nghĩa idempotent:** thêm cùng state sum hai lần sẽ nhân đóng góp; distinct có thể không đổi số distinct nhưng các phép khác trong cùng MV vẫn sai.

Phản ví dụ để phân biệt: hai mảng `[1,1]` và `[1,2]` có tổng cộng 4 phần tử nhưng chỉ 2 giá trị phân biệt; `uniqArray` cho nghĩa thứ hai. Đây là dự đoán theo hợp đồng hàm, chưa phải output server đã chạy. Đổi thành hai mảng `[1,1]`, `[1,1]` rồi tự dự đoán lại để tránh nhầm số mảng với cardinality.

## 3. Mô hình -State / -Merge

<span id="what-aggregatefunction"></span>
<span id="how-ket-hop-voi-materialized-view-aggregatingmergetree"></span>

```sql
-- Độc lập với bảng: ba quan sát, chia thành hai nhóm trung gian.
SELECT avgMerge(s)
FROM
(
    SELECT avgState(toFloat64(number + 1)) AS s
    FROM numbers(3)
    GROUP BY number % 2
);
-- Dự đoán: 2; chưa phải output đã chạy trong repository này.
```

`AggregateFunction(avg, Float64)` chứa state của avg(Float64). Target MV phải nhận đúng kiểu state từ SELECT, không khai báo Float32 rồi tạo state bằng literal Float64. Kiểm tra `toTypeName(...)`, DDL và các tham số, nhất là quantile. Nguồn: [AggregateFunction](https://clickhouse.com/docs/reference/data-types/aggregatefunction).

Đường đi: insert block → aggregate state theo group → target part → merge state nền hoặc khi SELECT → finalize. Nguồn không tự thông báo “trừ lại” khi nó bị mutation, TTL hoặc replacement; xem [lifecycle](clickhouse_lifecycle_internals.md). Thay version/serialization của state cần thử backup/restore/upgrade, không copy blob state giữa các kiểu/build tùy ý.

## 4. Catalog hàm aggregate

<span id="em-distinct-cardinality-chon-theo-o-chinh-xactoc-o"></span>
<span id="quantile-percentile"></span>
<span id="top-n-arg-group"></span>

| Nhu cầu | Họ hàm | Tính đúng và tài nguyên |
|---|---|---|
| Số giá trị khác nhau chính xác | `uniqExact` | State tăng theo cardinality; không cấp RAM vô hạn |
| Distinct xấp xỉ | `uniq`, `uniqHLL12`, `uniqCombined` | Thuật toán/độ sai và kiểu state khác nhau; `uniq` không được gọi chung là HyperLogLog |
| Percentile | `quantile`, `quantileExact`, `quantileTDigest` | Chọn mô hình sai số và RAM theo yêu cầu; p95 của p95 các shard không là p95 toàn tập |
| Dòng theo version/điểm | `argMax(tuple(...), version)` | Tie cần chính sách; không lấy từng cột rồi mặc định cùng row |
| Top phổ biến | `topK`, `topKWeighted` | Xấp xỉ, không thay `GROUP BY ... ORDER BY count() LIMIT` chính xác |
| Giữ phần tử | `groupArray`, `groupUniqArray` | Kích thước state; thứ tự không là timeline được bảo đảm |
| Thống kê | `corr`, `varPop`, `stddevPop` | Kiểu số, ổn định số học và ý nghĩa population/sample |

Nguồn theo từng thuật toán: [uniq](https://clickhouse.com/docs/reference/functions/aggregate-functions/uniq), [uniqExact](https://clickhouse.com/docs/reference/functions/aggregate-functions/uniqexact), [quantileExact](https://clickhouse.com/docs/reference/functions/aggregate-functions/quantileexact), [argMax](https://clickhouse.com/docs/reference/functions/aggregate-functions/argmax). Không giữ hàm `uniqApprox` không thuộc ví dụ được kiểm chứng, không gán sai số “1%” chung cho mọi distinct.

Phản ví dụ p95: nhóm A có 99 giá trị 1, nhóm B có một giá trị 1000. Average hai p95 hoặc merge hai số p95 làm mất phân bố/trọng số. Muốn phân vị toàn tập phải giữ dữ liệu hoặc state mergeable đúng phép.

## 5. Funnel & Sequence analytics

`windowFunnel` và `sequenceMatch` xét điều kiện/sự kiện trong quan hệ thời gian; duplicate, timestamp bằng nhau và thứ tự event có thể thay kết quả. Trước khi gọi hàm, chốt “cùng user/session”, bước nào cho phép lặp, cửa sổ và tie. Không suy mọi row có thể được sort theo processing time để thay event time. Nguồn: [parametric aggregate functions](https://clickhouse.com/docs/reference/functions/aggregate-functions/parametric-functions).

Ví dụ tự dựng: user xem hàng ở t=0, thanh toán t=20; cửa sổ 10 chỉ thấy bước đầu. Đổi cửa sổ thành 30 hoặc thêm hai event cùng timestamp: giải thích hợp đồng trước khi dự đoán. Đừng viết “funnel tăng” khi chưa nêu event order/tie của hàm.

## 6. Higher-order Array Functions

<span id="array-tien-ich"></span>

Lambda như `arrayMap(x -> x*2, [1,2])` biến đổi phần tử trong một dòng; `arrayFilter` loại phần tử; `arrayJoin` nở thành nhiều dòng. Với `[1,2]` và amount=10, `arrayJoin` có thể khiến một phép sum sau đó thấy hai dòng amount=10. Đó là thay đổi cardinality, không phải lỗi của sum. Nguồn: [array functions](https://clickhouse.com/docs/reference/functions/regular-functions/array-functions).

```sql
SELECT arrayMap(x -> x * 2, [1, 2]) AS doubled,
       arrayFilter(x -> x > 1, [1, 2]) AS selected;
```

Đổi empty array hoặc NULL: cần xác định giữ row hay mất row theo phép JOIN/mở mảng; không tự chuyển mọi trường hợp về mảng một phần tử 0.

## 7. Date/Time functions

`toStartOfHour`, `toStartOfInterval`, `dateDiff` và chuyển timezone phục vụ các câu hỏi khác nhau: bucket theo lịch, khoảng cách theo đơn vị và hiển thị thời gian. Múi giờ/DST có thể làm “một ngày” khác 24 giờ tuyệt đối. Dùng event timestamp có precision/timezone rõ và kiểm tra biên bucket; [date/time functions](https://clickhouse.com/docs/reference/functions/regular-functions/date-time-functions) là nguồn semantics.

## 8. String, Conditional & Type conversion

<span id="string"></span>
<span id="conditional"></span>
<span id="type-conversion"></span>

`length` đo byte, `lengthUTF8` có hợp đồng UTF-8 riêng; `JSONExtract...` thiếu field không nhất thiết khác được field có giá trị mặc định. `toInt32OrZero('bad')` tạo số 0 chứ không chứng minh nguồn có giá trị 0. Dùng `...OrNull`/cột lỗi + DLQ khi nghiệp vụ cần phân biệt parse fail, null và 0. Nguồn: [type conversion](https://clickhouse.com/docs/reference/functions/regular-functions/type-conversion-functions), [JSON functions](https://clickhouse.com/docs/reference/functions/regular-functions/json-functions).

## 9. Trade-offs

Tính tại đọc giữ linh hoạt và tránh duy trì nhiều dạng tổng hợp nhưng tốn scan/state khi query. Tính tại ghi giảm công việc query, đổi lại tăng insert latency, storage, replay/backfill và sửa sai. Với state lớn, giảm số group, approximate theo hợp đồng hoặc spill là các phương án cạnh tranh; cần đo RAM/IO và độ sai, không chỉ latency.

## 10. Tự giảng, tìm lỗ hổng và chuyển giao

Tự giảng vì sao average cần `(sum,n)`; ghi thuật ngữ chưa giải thích được, đọc lại mục 1–3. Dự đoán: merge state của `[1,1,100]` với `[2]` ra sao? Bác bỏ “aggregate state merge được nên replay an toàn”. Biến thể: thay avg bằng uniqExact rồi hỏi cả `sum(amount)` trong cùng MV có được bảo vệ không?

??? note "Đối chiếu sau khi tự làm"

    Tổng là 104 và n=4 nên avg=26. Mergeability bảo toàn cách phân chia, không bỏ đóng góp lặp. Distinct có thể giữ nguyên khi lặp cùng ID, sum vẫn tăng; cần hợp đồng riêng cho replay. Viết lại mô hình bằng lời mình, rồi thêm NULL/tie hoặc một group mới và thiết kế phép kiểm tra có thể bác bỏ dự đoán.

Thực hành [MV/version](labs/02_mv_versions.sql) và [lifecycle](labs/03_lifecycle.sql); trạng thái chạy ghi ở [lab](clickhouse_internals_lab.md).
