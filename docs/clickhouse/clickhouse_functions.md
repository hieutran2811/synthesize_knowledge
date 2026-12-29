---
title: "ClickHouse Functions & Aggregate Combinators — state, mergeability và độ chính xác"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Aggregate/combinator semantics dòng 25.8; thuật toán đối chiếu source v25.8.1.5101-lts; S03 avgState/avgMerge đã chạy; ví dụ inline chưa chạy riêng"
source_count: 14
---

# ClickHouse Functions & Aggregate Combinators

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [SQL/types](clickhouse_sql.md), [query execution](clickhouse_query_execution.md).

**Bài này dành cho ai:** người viết query tổng hợp hoặc materialized view, cần biết một hàm aggregate giữ gì trong RAM, gộp được không, và chính xác tới đâu.

**Học xong bạn làm được:**

1. Giải thích một aggregate state là gì, và vì sao `avg` phải lưu `(tổng, số lượng)` chứ không lưu số trung bình.
2. Chọn hàm đếm phân biệt và phân vị theo yêu cầu độ chính xác và RAM: `uniq`, `uniqExact`, `quantile`, `quantileExact`.
3. Phân biệt **gộp được** (mergeable) với **chạy lại vẫn đúng** (idempotent), và thiết kế MV chịu được replay.

Bài chịu trách nhiệm I02, I04, I06–I08 trong [ma trận roadmap](roadmap.md). Thuật toán được đối chiếu với source **v25.8.1.5101-lts**.

## 1. Vì sao function quan trọng

Có ba loại hàm, khác nhau ở **đơn vị dòng** đầu vào và đầu ra:

| Loại | Đầu vào → đầu ra | Ví dụ |
|---|---|---|
| Scalar | 1 dòng → 1 giá trị | `toDate(ts)`, `lower(s)` |
| Aggregate | N dòng → 1 giá trị (mỗi nhóm) | `sum`, `uniq`, `quantile` |
| Window | N dòng → N giá trị | `sum(x) OVER (...)` ([SQL mục 5](clickhouse_sql.md#5-window-functions)) |

Aggregate là loại quyết định RAM và khả năng tính trước. Mỗi aggregate có ba thao tác:

```text
add(state, giá trị)      thêm một dòng vào state
merge(state1, state2)    gộp hai state (từ hai luồng, hai shard, hai part)
finalize(state)          state → kết quả hiển thị
```

Lần tay với `avg` trên `[10, 20, 30]`:

```text
(sum=0, n=0) → add 10 → (10, 1) → add 20 → (30, 2) → add 30 → (60, 3) → finalize → 20

Chia hai luồng:  luồng 1: [10] → (10, 1)     luồng 2: [20, 30] → (50, 2)
merge:  (10+50, 1+2) = (60, 3) → 20  ✓
Trung bình hai kết quả: (10 + 25) / 2 = 17,5  ✗  (mất trọng số)
```

Mọi thứ trong bài đều đi từ mô hình `add`/`merge`/`finalize` này.

## 2. Aggregate Combinators

Combinator là **hậu tố** đổi cách một aggregate hoạt động. Nguồn: [combinators](https://clickhouse.com/docs/reference/functions/aggregate-functions/combinators).

| Biểu thức | Làm gì | Bẫy |
|---|---|---|
| `sumIf(amount, status = 'paid')` | Chỉ `add` dòng thỏa điều kiện | Nhanh hơn `sum(if(...))` và rõ nghĩa hơn |
| `uniqArray(ids)` | `add` từng **phần tử** của mảng | Đếm phần tử phân biệt trên mọi mảng, không phải số mảng |
| `uniqArrayIf(ids, ok)` | Mảng + điều kiện | Thứ tự hậu tố có nghĩa: `Array` trước `If` |
| `avgState(x)` | Trả **state** thay vì kết quả | Kiểu là `AggregateFunction(avg, ...)`, không hiển thị được |
| `avgMerge(s)` | `merge` các state rồi `finalize` | Đầu vào phải là state cùng hàm và cùng kiểu |
| `avgMergeState(s)` | `merge` các state, vẫn trả state | Dùng cho MV nhiều tầng |
| `sumOrNull(x)` | Trả NULL thay vì 0 khi không có dòng | Phân biệt "không có dữ liệu" với "tổng bằng 0" |
| `sumForEach(arr)` | Cộng theo từng vị trí của mảng | `[1,2] + [3,4]` thành `[4,6]` |

Ví dụ phân biệt: hai mảng `[1,1]` và `[1,2]` có 4 phần tử nhưng chỉ 2 giá trị phân biệt (1 và 2). `uniqArray` trả **2**. Đổi thành `[1,1]` và `[1,1]` thì trả 1.

## 3. Mô hình -State / -Merge

<span id="what-aggregatefunction"></span>
<span id="how-ket-hop-voi-materialized-view-aggregatingmergetree"></span>

### 3.1 State là một giá trị lưu được

```sql
-- Ba giá trị 1, 2, 3 chia thành hai nhóm theo chẵn/lẻ, rồi gộp lại
SELECT avgMerge(s)
FROM
(
    SELECT avgState(toFloat64(number + 1)) AS s
    FROM numbers(3)
    GROUP BY number % 2
);
-- nhóm lẻ: (1+3, 2) ; nhóm chẵn: (2, 1) → merge (6, 3) → 2
```

`avgState` trả giá trị kiểu `AggregateFunction(avg, Float64)`: một chuỗi byte biểu diễn `(tổng, số lượng)`. Giá trị này **lưu được vào bảng**, gộp được về sau, và chỉ `avgMerge` mới đọc được. Nguồn: [AggregateFunction](https://clickhouse.com/docs/reference/data-types/aggregatefunction).

### 3.2 Kết hợp với MV và AggregatingMergeTree

```text
INSERT block → MV: avgState(...) GROUP BY key → bảng đích (AggregatingMergeTree)
              → merge nền: merge state cùng key
              → SELECT: avgMerge(state) GROUP BY key → finalize
```

Ví dụ SQL đầy đủ ở [engines mục 5](clickhouse_engines.md#5-aggregatingmergetree-luu-trang-thai-tong-hop). [Lab S03](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) chạy trên 25.8.1.5101 ra `avgMerge = 20`.

Ba điều phải khớp:

1. **Kiểu state ở bảng đích khớp với SELECT của MV:** `avgState(amount)` với `amount Decimal(18,2)` cho state khác với `avgState(toFloat64(amount))`. Kiểm tra bằng `toTypeName(avgState(...))`.
2. **Tham số khớp:** state của `quantile(0.95)` không gộp được với `quantile(0.99)`.
3. **Khóa GROUP BY của MV khớp `ORDER BY` của bảng đích.** Sai thì merge gộp nhầm nhóm.

State được serialize theo định dạng của từng hàm. Khi nâng cấp phiên bản, phải thử backup, restore và đọc state cũ trên bản mới. Không copy blob state giữa các hàm hay kiểu khác nhau.

### 3.3 Mergeable không có nghĩa là idempotent

| Tính chất | Nghĩa | Ví dụ |
|---|---|---|
| **Mergeable** | Chia dữ liệu kiểu gì rồi gộp lại cũng ra cùng kết quả | `sum`, `avg`, `uniq`: đều mergeable |
| **Idempotent** | Thêm **cùng dữ liệu hai lần** vẫn ra cùng kết quả | `max`, `min`, `uniq`, `uniqExact`: có. `sum`, `count`, `avg`: **không** |

Replay một block vào MV: `uniqState(user_id)` không đổi (user đã đếm rồi), nhưng `sumState(amount)` **cộng thêm**. Cùng một MV có cả hai thì cột `uniq` trông đúng còn cột `sum` sai. Đừng lấy cột đúng để kết luận replay an toàn. Chống trùng phải làm ở đường ghi ([write path mục 5](clickhouse_write_consistency.md#5-timeout-retry-va-insert-deduplication)).

## 4. Catalog hàm aggregate

<span id="em-distinct-cardinality-chon-theo-o-chinh-xactoc-o"></span>
<span id="quantile-percentile"></span>
<span id="top-n-arg-group"></span>

### 4.1 Đếm phân biệt

| Hàm | Thuật toán | Chính xác | RAM mỗi nhóm |
|---|---|---|---|
| `uniqExact` | Hash set chứa mọi giá trị | Chính xác | Tỉ lệ với số giá trị phân biệt; 100 triệu user là vài GB |
| `uniq` | Adaptive sampling: giữ tối đa 65.536 hash, vượt thì chỉ giữ hash thỏa một điều kiện bit rồi nhân lại | Xấp xỉ, **tất định** (cùng dữ liệu ra cùng kết quả) | Chặn trên khoảng vài trăm KB |
| `uniqCombined` | Mảng → hash table → HyperLogLog theo kích thước; precision mặc định 17 | Xấp xỉ, sai số nhỏ hơn `uniq` khi cardinality lớn | Chặn trên khoảng 96 KiB |
| `uniqHLL12` | HyperLogLog 2^12 ô | Kém chính xác hơn | Nhỏ, cố định |

Giới hạn 65.536 lấy từ [UniquesHashSet.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/AggregateFunctions/UniquesHashSet.h). Nguồn: [uniq](https://clickhouse.com/docs/reference/functions/aggregate-functions/uniq), [uniqExact](https://clickhouse.com/docs/reference/functions/aggregate-functions/uniqexact). `count(DISTINCT x)` mặc định chạy bằng `uniqExact` (`count_distinct_implementation`).

**Số đo** ([E5](clickhouse_measurements.md#e5-em-phan-biet-chinh-xac-hay-xap-xi), 5 triệu giá trị phân biệt): `uniq` sai +0,41%, tốn khoảng 3 MB; `uniqCombined` sai +0,38%, tốn dưới 1 MB; `uniqExact` chính xác nhưng tốn 280–518 MB (trung vị 373 MB) và chậm khoảng 8 lần.

**Chọn:** đếm cho dashboard với hàng triệu giá trị thì dùng `uniq` hoặc `uniqCombined`. Đếm để thanh toán, đối soát thì dùng `uniqExact`, và tính trước RAM.

### 4.2 Phân vị (percentile)

| Hàm | Cách làm | Tất định? | RAM |
|---|---|---|---|
| `quantile` | Reservoir sampling, giữ tối đa **8.192** mẫu | **Không**: hai lần chạy có thể khác | Cố định, nhỏ |
| `quantileDeterministic(x, seed)` | Như trên nhưng chọn mẫu theo hash của seed | Có | Cố định |
| `quantileTDigest` | Cấu trúc t-digest | Gần tất định | Nhỏ; chính xác ở đuôi (p99) |
| `quantileTiming` | Tối ưu cho thời gian tính bằng ms | Có | Nhỏ; chỉ đúng với miền giá trị nhất định |
| `quantileExact` | Giữ **mọi** giá trị rồi sắp | Có, chính xác | Tỉ lệ với số dòng |

Giới hạn 8.192 lấy từ [ReservoirSampler.h](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/AggregateFunctions/ReservoirSampler.h). Nguồn: [quantile](https://clickhouse.com/docs/reference/functions/aggregate-functions/quantile), [quantileExact](https://clickhouse.com/docs/reference/functions/aggregate-functions/quantileexact).

**Bẫy p95 của p95:** shard A có p95 = 10 ms trên 1 triệu request, shard B có p95 = 900 ms trên 100 request. Trung bình hai p95 là 455 ms, và **sai**: p95 toàn hệ thống gần 10 ms vì B gần như không có trọng lượng. Muốn phân vị toàn tập phải gộp **state** (`quantileMerge`), không gộp **kết quả**.

### 4.3 Chọn dòng, top N, gom giá trị

| Hàm | Làm gì | Bẫy |
|---|---|---|
| `argMax(val, ver)` | Giá trị `val` ở dòng có `ver` lớn nhất | `ver` bằng nhau thì dòng được chọn không xác định. Nhiều cột phải gói `tuple(...)`, nếu không mỗi cột có thể lấy từ một dòng khác |
| `any(x)` | Một giá trị bất kỳ | Không phải "đầu tiên" hay "mới nhất" |
| `topK(N)(x)` | N giá trị phổ biến nhất, thuật toán Filtered Space-Saving | **Xấp xỉ**; báo cáo cần chính xác thì dùng `GROUP BY ... ORDER BY count() DESC LIMIT N` |
| `groupArray(x)` | Gom mọi giá trị thành mảng | State tỉ lệ số dòng; **thứ tự không bảo đảm** khi chạy song song |
| `groupUniqArray(x)` | Gom giá trị phân biệt | Như trên |

Nguồn: [argMax](https://clickhouse.com/docs/reference/functions/aggregate-functions/argmax). Cần mảng theo thứ tự thời gian thì dùng `arraySort` với mảng tuple `(ts, value)`, hoặc `groupArraySorted`.

### 4.4 Thống kê

`varPop`/`varSamp`, `stddevPop`/`stddevSamp` và `corr`. Phân biệt population (chia n) với sample (chia n-1). Với dữ liệu lớn có giá trị gần nhau, các bản `...Stable` ổn định số học hơn nhưng chậm hơn.

## 5. Funnel & Sequence analytics

```sql
SELECT user_id,
       windowFunnel(3600)(ts, event = 'view', event = 'cart', event = 'pay') AS buoc
FROM events
GROUP BY user_id;
-- buoc = số bước liên tiếp đạt được trong cửa sổ 3600 giây tính từ bước đầu
```

Lần tay: user xem lúc t=0, thêm giỏ lúc t=600, trả tiền lúc t=4000. Cửa sổ 3600 giây cho `buoc = 2`, vì trả tiền nằm ngoài cửa sổ. Đổi cửa sổ thành 5000 thì `buoc = 3`.

Trước khi tin kết quả, phải chốt:

- Cùng user hay cùng session?
- Hai event **cùng timestamp** thì thứ tự nào? Hàm có các chế độ như `'strict_order'`, `'strict_deduplication'`, và kết quả phụ thuộc vào chế độ.
- Dùng **event time** (lúc xảy ra), không dùng processing time (lúc ghi).

Nguồn: [parametric aggregate functions](https://clickhouse.com/docs/reference/functions/aggregate-functions/parametric-functions).

## 6. Higher-order Array Functions

<span id="array-tien-ich"></span>

Hàm bậc cao nhận một **lambda** và áp dụng lên từng phần tử của mảng, **trong cùng một dòng**, không làm đổi số dòng:

```sql
SELECT arrayMap(x -> x * 2, [1, 2, 3])          AS nhan_doi,   -- [2, 4, 6]
       arrayFilter(x -> x > 1, [1, 2, 3])       AS loc,        -- [2, 3]
       arraySum(x -> x.2, [('a', 10), ('b', 20)]) AS tong,     -- 30
       arrayExists(x -> x = 'sale', ['gift', 'sale']) AS co_sale; -- 1
```

| Muốn | Dùng | Không làm đổi số dòng? |
|---|---|---|
| Biến đổi từng phần tử | `arrayMap`, `arrayFilter` | Đúng |
| Gộp mảng thành một số | `arraySum`, `arrayCount`, `arrayExists` | Đúng |
| Biến mỗi phần tử thành một dòng | `ARRAY JOIN` / `arrayJoin()` | **Không**: số dòng tăng |

Nguyên tắc tránh nhân trùng ([SQL mục 2](clickhouse_sql.md#2-arrays-mang)): tính trong mảng bằng hàm bậc cao khi có thể. Chỉ dùng `ARRAY JOIN` khi thật sự cần grain theo phần tử. Nguồn: [array functions](https://clickhouse.com/docs/reference/functions/regular-functions/array-functions).

## 7. Date/Time functions

| Hàm | Câu hỏi | Bẫy |
|---|---|---|
| `toStartOfHour(ts)`, `toStartOfDay(ts, tz)` | Thuộc giờ/ngày nào? | Kết quả phụ thuộc múi giờ; luôn truyền `tz` khi báo cáo theo giờ địa phương |
| `toStartOfInterval(ts, INTERVAL 5 MINUTE)` | Bucket 5 phút | Bucket căn theo mốc cố định, không theo dòng đầu tiên |
| `dateDiff('day', a, b)` | Cách nhau mấy ranh giới ngày? | Đếm **ranh giới** đã vượt qua: từ 23:59 tới 00:01 hôm sau là 1 ngày |
| `now()` | Thời gian hiện tại | Không dùng làm thời gian sự kiện khi nạp dữ liệu |

Múi giờ có giờ mùa hè (DST) thì "một ngày" có thể dài 23 hoặc 25 giờ. Việt Nam không có DST, nhưng dữ liệu đa quốc gia thì có. Nguồn: [date/time functions](https://clickhouse.com/docs/reference/functions/regular-functions/date-time-functions).

## 8. String, Conditional & Type conversion

<span id="string"></span>
<span id="conditional"></span>
<span id="type-conversion"></span>

**String.** `length('Việt')` trả **6** (đếm byte), còn `lengthUTF8('Việt')` trả **4** (đếm ký tự). Tương tự, `substring` cắt theo byte, `substringUTF8` cắt theo ký tự. Với tiếng Việt luôn dùng bản `UTF8`, nếu không có thể cắt giữa một ký tự.

**Conditional.** Vì xử lý theo khối (vectorized), cách đơn giản nhất là tính **cả hai nhánh** trên toàn khối rồi chọn. Như vậy một nhánh có thể lỗi (chia cho 0, parse lỗi) ngay cả khi điều kiện không chọn nó. Để tránh, default `short_circuit_function_evaluation = 'enable'` cho `if`, `multiIf`, `and` và `or` **chỉ tính nhánh được chọn** với những hàm có thể lỗi hoặc tốn nặng. Hàm rẻ, không lỗi vẫn có thể được tính trên cả khối. Đặt `'force_enable'` thì áp dụng cho mọi hàm.

**Type conversion.** Có ba họ hàm với ba cách xử lý giá trị không hợp lệ:

| Hàm | Gặp `'abc'` | Dùng khi |
|---|---|---|
| `toInt32('abc')` | **Lỗi**, query dừng | Dữ liệu phải sạch; lỗi là tín hiệu cần sửa |
| `toInt32OrZero('abc')` | 0 | Chấp nhận 0 là "không biết", nhưng không phân biệt được với 0 thật |
| `toInt32OrNull('abc')` | NULL | Cần biết dòng nào parse lỗi để đếm hoặc đẩy vào DLQ |

`toInt32OrZero` trên dữ liệu nghiệp vụ dễ **giấu lỗi**: tổng tiền thiếu mà không ai biết. Ưu tiên `OrNull`, rồi đếm số NULL. Nguồn: [type conversion](https://clickhouse.com/docs/reference/functions/regular-functions/type-conversion-functions), [JSON functions](https://clickhouse.com/docs/reference/functions/regular-functions/json-functions).

## 9. Trade-offs

| Tính lúc | Được | Mất |
|---|---|---|
| **Đọc** (query trên dữ liệu thô) | Linh hoạt; luôn đúng với dữ liệu hiện tại | Scan lớn và state lớn mỗi lần |
| **Ghi** (MV + state) | Đọc rất nhanh | Ghi chậm hơn; phải backfill; không tự sửa khi nguồn sửa hay replay |

| Giảm RAM aggregate bằng | Đổi lại |
|---|---|
| Hàm xấp xỉ (`uniq` thay `uniqExact`) | Sai số; phải được chấp nhận trong yêu cầu |
| Ít nhóm hơn (grain thô hơn) | Mất chi tiết |
| Spill ra đĩa | Chậm hơn; tốn đĩa tạm |

## 10. Tự giảng, tìm lỗ hổng và chuyển giao

**Bước 1.** Đóng bài. Giải thích cho đồng nghiệp vì sao `avg` phải lưu `(tổng, số lượng)`, dùng mô hình `add`/`merge`/`finalize`.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. State ở mục 1 và 3, đếm phân biệt và phân vị ở mục 4, mảng ở mục 6.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** gộp state `avg` của `[1, 1, 100]` với state của `[2]`. Kết quả là gì?
2. **Bác bỏ:** "Aggregate state gộp được, nên MV dùng AggregatingMergeTree chịu được replay."
3. **Đổi điều kiện:** MV có cả `uniqState(user_id)` và `sumState(amount)`. Một block bị insert hai lần. Cột nào sai?
4. **Dự đoán:** chạy `quantile(0.95)(latency)` hai lần trên cùng dữ liệu 10 triệu dòng. Hai kết quả có giống nhau không? Nếu báo cáo SLA cần lặp lại được thì sao?
5. **Thiết kế:** dashboard cần "số user phân biệt theo ngày" và "theo tháng", có 50 triệu user mỗi tháng. Lưu gì trong MV để có cả hai?

??? note "Đối chiếu sau khi tự làm"

    1. State thứ nhất là `(102, 3)`, state thứ hai là `(2, 1)`. Gộp lại được `(104, 4)`, và avg = **26**. Trung bình hai kết quả `(34 + 2) / 2 = 18` là sai.
    2. **Sai.** Mergeable chỉ bảo đảm chia dữ liệu kiểu nào cũng ra cùng kết quả. Thêm cùng dữ liệu **hai lần** vẫn là hai đóng góp: `sumState`, `countState` và `avgState` đều sai. Chỉ các hàm idempotent (`max`, `min`, `uniq*`) mới không đổi khi replay.
    3. Cột `uniq` **đúng** (user đã đếm rồi), cột `sum` **sai** (cộng thêm một lần). Nguy hiểm là ai kiểm tra cột `uniq` sẽ tưởng không có replay. Kiểm tra replay phải dùng chỉ số không idempotent, như `count()` so với nguồn.
    4. **Có thể khác**, vì `quantile` dùng reservoir sampling ngẫu nhiên với 8.192 mẫu. Báo cáo SLA cần lặp lại được thì dùng `quantileDeterministic(latency, seed_column)`, `quantileTDigest`, hoặc `quantileExact` nếu RAM cho phép. Ghi rõ hàm và sai số chấp nhận được trong định nghĩa SLA.
    5. Lưu **`uniqState(user_id)`** theo ngày trong `AggregatingMergeTree`. Theo tháng thì `uniqMerge` các state của 30 ngày. Kết quả đúng vì gộp state chứ không cộng 30 con số (cộng thì user hoạt động nhiều ngày bị đếm nhiều lần). Nếu cần chính xác tuyệt đối thì `uniqExactState`, nhưng 50 triệu user là vài GB mỗi state tháng. Cân nhắc `uniqCombined`. Nếu lưu sẵn kết quả `uniq` dạng số theo ngày thì **không** tính được tháng.

    **Bước 4.** Viết lại lời giải thích ở Bước 1. Sau đó thêm biến thể: thêm NULL vào dữ liệu, hoặc thêm một nhóm mới. Dự đoán `avg`, `count` và `uniq` thay đổi thế nào rồi kiểm chứng bằng query nhỏ.

Thực hành: [MV/version](labs/02_mv_versions.sql) và [lifecycle](labs/03_lifecycle.sql). Trạng thái chạy ghi ở [lab](clickhouse_internals_lab.md).
