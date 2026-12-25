---
title: "Stream API (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "javadoc java.util.stream, Collectors, Optional SE 21; HotSpot JDK 21 (Temurin 21.0.13.1+2), container 4 CPU; số đo lab J14, J17, J19; khung \"Java 11 khác gì\""
source_count: 4
---

# Stream API (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Lambda](lambda.md), [Generics](generics.md) · Học tiếp: [Concurrency nâng cao §4.1](concurrency_advanced.md#41-parallelstream-chay-tren-common-pool), [Collections internals](collections_internals.md).

**Bài này dành cho ai:** người dùng `stream().map().filter().collect()` hằng ngày và muốn biết stream thực sự chạy thế nào: khi nào nó dừng sớm, khi nào nó tốn bộ nhớ, và vì sao `parallel()` có thể làm chậm đi hoặc làm mất dữ liệu.

**Học xong bạn làm được:**

1. Đoán được một pipeline sẽ xử lý bao nhiêu phần tử, nhờ hiểu tính lười và các thao tác "chặn".
2. Chọn collector đúng và tránh các lỗi lúc chạy của `toMap`, `toList`.
3. Quyết định khi nào dùng primitive stream và khi nào `parallel()` đáng dùng.

Đặc tả: [javadoc gói `java.util.stream`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/package-summary.html). Số đo lấy từ lab **J17** (`docs/java/labs/java/StreamLab.java`, container 4 CPU), lần chạy `t11-lab-2026-12-25-r9`; nơi parallel stream chạy lấy từ lab **J14** (run r7).

<span id="what-stream-api-la-gi"></span>
<span id="how-stream-creation-nguon-tao-stream"></span>

## 1. Stream là một dây chuyền, không phải một collection

Một stream gồm ba phần: **nguồn** (collection, mảng, file, dãy số), không hoặc nhiều **thao tác trung gian** (`map`, `filter`, `sorted`), và đúng một **thao tác kết thúc** (`collect`, `sum`, `findFirst`, `forEach`).

```java
List<String> vipNames = orders.stream()            // nguồn
        .filter(o -> o.total() > 1_000_000)          // trung gian
        .map(Order::customerName)                    // trung gian
        .distinct()                                  // trung gian
        .toList();                                   // kết thúc
```

Ba tính chất cần nhớ:

- Stream **không chứa** dữ liệu; nó mô tả cách lấy dữ liệu từ nguồn.
- Stream **dùng một lần**: gọi thao tác kết thúc thứ hai trên cùng stream ném `IllegalStateException`.
- Stream **không sửa nguồn**; `map` tạo giá trị mới.

Nguồn hay dùng: `collection.stream()`, `Stream.of(a, b)`, `Arrays.stream(arr)`, `IntStream.range(0, n)`, `Files.lines(path)` (phải đóng, dùng `try-with-resources`), `Stream.iterate(seed, next)`, `Stream.generate(supplier)` (vô hạn, cần `limit`).

<span id="how-lazy-evaluation-quan-trong"></span>

## 2. Tính lười: không có thao tác kết thúc thì không có gì chạy

Thao tác trung gian chỉ **xếp việc**. Chỉ khi gọi thao tác kết thúc, stream mới kéo từng phần tử qua cả dây chuyền, **từng phần tử một**, không phải xong bước này mới tới bước sau.

**Lab J17:** dãy 1.000.000 số, đếm số lần `map` được gọi:

```java
IntStream.range(0, 1_000_000).boxed()
        .map(x -> { calls++; return x * 2; })
        .filter(x -> x > 10)
        .findFirst();
```

| Pipeline | Số lần `map` chạy | Kết quả |
|---|---|---|
| `map` → `filter` → `findFirst` | **7** | 12 |
| `map` → **`sorted`** → `filter` → `findFirst` | **1.000.000** | 12 |

Với pipeline thứ nhất, các giá trị 0 tới 5 lần lượt đi qua `map` (thành 0 tới 10) rồi bị `filter` loại; giá trị 6 (lần `map` thứ 7) thành 12, qua được `filter`, `findFirst` có kết quả và dừng cả dây chuyền. Một triệu phần tử nhưng chỉ 7 lần `map`.

Pipeline thứ hai cùng kết quả nhưng chạy `map` cho **mọi** phần tử: `sorted` không thể trả phần tử đầu tiên trước khi thấy hết, nên nó là một **rào chặn**: gom toàn bộ phần tử trước khi cho phần tử nào đi tiếp.

<span id="how-intermediate-operations"></span>
<span id="stateless-thu-tu-phan-tu-khong-anh-huong-ket-qua"></span>
<span id="stateful-can-xem-nhieutat-ca-phan-tu"></span>
<span id="flatmap-quan-trong"></span>
<span id="how-terminal-operations"></span>

## 3. Các loại thao tác

| Loại | Ví dụ | Đặc điểm |
|---|---|---|
| Trung gian, **không trạng thái** | `map`, `filter`, `flatMap`, `peek`, `mapToInt` | Xử lý từng phần tử độc lập, đi tiếp ngay |
| Trung gian, **có trạng thái** | `sorted`, `distinct`, `limit`, `skip` | Phải nhớ phần tử đã thấy; `sorted` gom hết (rào chặn), `distinct` giữ tập đã thấy; `limit` còn là thao tác trung gian **ngắt sớm**: nó cho một stream vô hạn kết thúc |
| Kết thúc, **ngắt sớm** | `findFirst`, `findAny`, `anyMatch`, `allMatch`, `noneMatch` | Dừng khi đã có câu trả lời; chạy được trên stream vô hạn |
| Kết thúc, **đi hết** | `collect`, `reduce`, `count`, `forEach`, `sum` | Xử lý mọi phần tử |

**`flatMap`** biến mỗi phần tử thành một stream rồi nối các stream đó lại: `orders.stream().flatMap(o -> o.lines().stream())` cho stream mọi dòng của mọi đơn.

**Dễ nhầm:** `peek` chỉ để quan sát khi gỡ lỗi. Nó chỉ chạy cho những phần tử thực sự đi qua; với pipeline ngắt sớm hay khi JDK tối ưu bỏ bước (ví dụ `count()` trên nguồn biết trước kích thước), `peek` có thể không chạy đủ hoặc không chạy. Đừng đặt logic nghiệp vụ vào `peek`.

<span id="how-collectors-deep-dive"></span>
<span id="basic-collectors"></span>
<span id="groupingby-pho-bien-nhat"></span>
<span id="partitioningby-2-nhom-truefalse"></span>
<span id="tomap-tao-map-tu-stream"></span>
<span id="teeing-java-12-collect-vao-2-collector-ong-thoi"></span>

## 4. Collectors: gom kết quả, và các hợp đồng cần biết

```java
Map<Status, List<Order>> byStatus = orders.stream().collect(Collectors.groupingBy(Order::status));
Map<Status, Long> countByStatus = orders.stream().collect(Collectors.groupingBy(Order::status, Collectors.counting()));
Map<Boolean, List<Order>> bigOrNot = orders.stream().collect(Collectors.partitioningBy(o -> o.total() > 1_000_000));
String csv = names.stream().collect(Collectors.joining(","));
var minMax = prices.stream().collect(Collectors.teeing(            // Java 12+: hai collector một lượt
        Collectors.minBy(Comparator.naturalOrder()), Collectors.maxBy(Comparator.naturalOrder()), Range::of));
```

Ba hợp đồng gây lỗi lúc chạy hay gặp nhất:

**1. `toMap` ném lỗi khi khóa trùng.** Lab J17, `Stream.of("a", "b", "a").collect(toMap(s -> s, s -> 1))`:

```text
IllegalStateException: Duplicate key a (attempted merging values 1 and 1)
```

Javadoc ghi rõ hành vi này ([`Collectors`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/Collectors.html)). Nếu khóa có thể trùng, truyền hàm gộp: `toMap(k, v, (a, b) -> a)`. Code chạy đúng với dữ liệu thử rồi nổ trên production vì một khóa trùng là lỗi rất điển hình.

**2. `Stream.toList()` trả list không sửa được.** Lab J17: `Stream.of("a").toList().add("b")` ném `UnsupportedOperationException`; javadoc của `Stream.toList` nói list trả về là unmodifiable. Còn `Collectors.toList()` trong lab trả về `ArrayList`, nhưng javadoc **không bảo đảm** kiểu hay khả năng sửa của nó. Cần list sửa được thì nói rõ: `Collectors.toCollection(ArrayList::new)`.

**3. `groupingBy` không cam kết kiểu `Map` hay thứ tự** (javadoc không nói; cài đặt hiện tại dùng `HashMap`). Cần thứ tự thì `groupingBy(f, TreeMap::new, toList())`.

<span id="how-primitive-streams"></span>

## 5. Cái giá của boxing, và primitive stream

`Stream<Long>` chứa object `Long`, không chứa số `long`. Mỗi giá trị là một object trên heap ([Runtime Data Areas §5.2](../jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte)), vì tham số kiểu không nhận kiểu nguyên thủy ([Generics §5.1](generics.md#51-nhung-gi-erasure-khong-cho-lam)). `IntStream`, `LongStream`, `DoubleStream` làm việc trực tiếp với số.

**Lab J17:** cộng 10.000.000 số, sau warmup (vòng 1–3):

| Cách | Byte cấp phát | Thời gian |
|---|---|---|
| `Stream.iterate(0L, x -> x + 1).limit(n).reduce(0L, Long::sum)` | **479.996.832** (khoảng 48 byte mỗi phần tử) | 49–61 ms |
| `IntStream.range(0, n).asLongStream().sum()` | **240** | 1–4 ms |
| Vòng `for` | 0 | 2–21 ms |

Cả ba cho cùng kết quả. Stream đóng gói tạo khoảng 480 MB rác cho một phép cộng. Con số byte có thể kiểm bằng tay: 479.996.832 / 10.000.000 ≈ 48 byte mỗi phần tử, tức **hai** object `Long` (một từ `x + 1`, một từ `Long::sum`), mỗi object 24 byte: header 12 byte cộng field `long` 8 byte, làm tròn lên bội số của 8. Thời gian chậm hơn từ khoảng mười lần trở lên (12–61 lần trong r9; một lần chạy lại của reviewer cho 43–50 ms so với 1–4 ms), nhưng hai dây chuyền còn khác nhau ở nguồn: `Stream.iterate(...).limit(n)` không biết trước kích thước, `IntStream.range` thì biết, nên phần chênh thời gian không hoàn toàn do boxing. Trong dịch vụ thật, chỗ đáng lo hơn là việc thêm cho GC ([GC §2.1](../jvm/gc.md#21-the-he-vi-sao-chia-heap-lam-hai)). Phép đo không dùng JMH nên chỉ đọc thời gian như tỉ lệ; số byte là phần đáng tin.

Quy tắc: tính toán trên số thì chuyển sang primitive stream càng sớm càng tốt (`mapToInt`, `mapToLong`), và dùng `sum()`, `average()`, `summaryStatistics()` của chúng.

<span id="how-optional-api"></span>

## 6. Optional: giá trị trả về có thể vắng

`findFirst`, `max`, `min` trả về `Optional<T>` vì có thể không có phần tử nào. Javadoc nói `Optional` "chủ yếu dành làm kiểu trả về của method, khi cần biểu diễn 'không có kết quả' và dùng null dễ gây lỗi" ([`Optional`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Optional.html)).

```java
String name = repo.findById(id)
        .map(Customer::name)
        .orElse("(không rõ)");
Customer c = repo.findById(id).orElseThrow(() -> new NotFoundException(id));
```

**Dễ nhầm:**

- `orElse(x)` **luôn** tính `x`, kể cả khi có giá trị; `orElseGet(() -> x)` chỉ tính khi vắng. `orElse(loadDefaultFromDb())` gọi database mỗi lần.
- Javadoc nói `Optional` "chủ yếu" dành cho kiểu trả về của method. Dùng nó làm field, tham số hay phần tử collection không bị cấm, nhưng là phản mẫu phổ biến: thêm một object và một tầng kiểm tra mà `null` hoặc overload đã làm được.
- `optional.get()` khi vắng ném `NoSuchElementException`; dùng `orElseThrow()` để ý đồ rõ ràng.

<span id="how-parallel-streams"></span>
<span id="khi-nao-parallel-stream-thuc-su-nhanh-hon"></span>

## 7. Parallel stream: khi nào nhanh, khi nào sai

`parallel()` chia nguồn thành nhiều phần và xử lý trên **common ForkJoinPool** dùng chung của cả JVM, cộng với thread gọi ([Concurrency nâng cao §4.1](concurrency_advanced.md#41-parallelstream-chay-tren-common-pool)). Lab J14: trên 1–2 CPU, parallel stream chỉ chạy 2 luồng song song.

### 7.1 Nhanh hơn chỉ khi việc đủ lớn

**Lab J17**, 4 CPU, `IntStream.range(0, n).mapToDouble(Math::sqrt).sum()`, sau warmup:

| Số phần tử | Tuần tự | Song song |
|---|---|---|
| 1.000 | 23–45 µs | **206–241 µs** (chậm hơn khoảng 5–9 lần) |
| 10.000.000 | 42.181–43.344 µs | **11.673–12.103 µs** (nhanh hơn khoảng 3,6 lần) |

Chia việc, phân phát cho các thread rồi gộp kết quả có chi phí cố định. Với 1.000 phần tử, chi phí đó lớn hơn chính phép tính. Với 10 triệu phần tử, 4 CPU cho khoảng 3,6 lần.

Parallel đáng thử khi đồng thời: nhiều phần tử, việc trên mỗi phần tử tốn CPU, nguồn chia đôi được rẻ (`ArrayList`, mảng, `IntStream.range`; `LinkedList` hay `Stream.iterate` chia rất kém, xem [Collections internals §9](collections_internals.md#9-spliterator-thu-quyet-inh-parallelstream-co-chia-uoc-khong)), và không có I/O. Trong dịch vụ web, request đã chạy song song với nhau; thêm parallel stream thường chỉ làm các request tranh nhau common pool.

### 7.2 Side effect trong parallel stream làm mất dữ liệu

Javadoc khuyên tránh side effect trong tham số hành vi của stream vì chúng dễ vi phạm yêu cầu không trạng thái và gây lỗi đa luồng ([gói `java.util.stream`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/package-summary.html)). **Lab J17:** thêm 100.000 số vào một `ArrayList` dùng chung bằng `parallel().forEach(list::add)`, năm lần:

| Lần | `forEach(list::add)` | `.toList()` |
|---|---|---|
| 1 | 39.326 phần tử | 100.000 |
| 2 | **`ArrayIndexOutOfBoundsException`** | 100.000 |
| 3 | 33.813 | 100.000 |
| 4 | 42.899 | 100.000 |
| 5 | 36.664 | 100.000 |

Bốn lần mất 57–66% phần tử **không báo lỗi gì**; một lần nổ exception từ bên trong `ArrayList`. Tỉ lệ mất thay đổi theo từng lần chạy (một lần chạy lại của reviewer mất 63–74% ở cả năm lần, không có exception), nên điều cần nhớ không phải con số mà là: **có mất, và không báo**. `ArrayList` không an toàn cho nhiều thread ([Concurrency §6](concurrency.md#6-collection-cho-nhieu-thread)). Cách đúng là để stream tự gom: `.toList()` hoặc `.collect(...)` cho đúng 100.000 ở cả năm lần.

<span id="compare-stream-vs-for-each-loop"></span>
<span id="trade-offs"></span>

## 8. Stream hay vòng `for`

| Tiêu chí | Stream | Vòng `for` |
|---|---|---|
| Đọc ý đồ (lọc, biến đổi, gom) | Rõ, khai báo | Phải đọc cả thân vòng |
| Thoát sớm, `break` có điều kiện phức tạp | `takeWhile`, `anyMatch`; logic phức tạp thì gượng | Tự nhiên |
| Checked exception | Không ném được từ lambda ([Exceptions §9](exceptions.md#9-exception-trong-lambda-va-stream)) | Bình thường |
| Gỡ lỗi | Stack trace dài, breakpoint trong lambda | Đơn giản |
| Cập nhật nhiều biến cục bộ | Không được (effectively final, [Lambda §5](lambda.md#5-capture-va-effectively-final)) | Được |
| Hiệu năng | Gần vòng `for` với primitive stream; boxing thì chậm hơn nhiều (§5) | Nhanh, không cấp phát |

Không có câu trả lời chung: dùng stream khi pipeline đọc rõ hơn vòng lặp, dùng vòng lặp khi phải vật lộn với giới hạn của lambda.

<span id="real-world-usage-production"></span>
<span id="1-data-transformation-pipeline"></span>
<span id="2-report-generation"></span>
<span id="3-batch-processing-voi-parallel"></span>

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Thao tác trung gian lười, chạy từng phần tử qua cả dây chuyền | Javadoc gói `java.util.stream` (mục Laziness) | Ngắt sớm, chạy được trên stream vô hạn, không tạo collection trung gian (lab J17: 7 lần `map` thay vì 1 triệu) | Khó gỡ lỗi; `peek` không đáng tin |
| Stream dùng một lần | Javadoc `Stream` (quy tắc); lý do ở cột bên là suy luận của bài | Nguồn có thể là thứ chỉ đọc được một lần (file, socket) | Không tái dùng được biến stream |
| Có bản primitive riêng (`IntStream`...) | Hệ quả của generics không nhận kiểu nguyên thủy | Không boxing (lab J17: 240 byte thay vì 480 MB) | Thêm một loạt API song song |
| `parallel()` dùng common pool chung | Cài đặt JDK 21 ([Concurrency nâng cao §4.1](concurrency_advanced.md#41-parallelstream-chay-tren-common-pool); lab J14 đếm được thread gọi cộng các worker, theo số CPU); javadoc gói `java.util.stream` không nêu pool nào | Không phải tự quản lý thread | Mọi parallel stream của ứng dụng tranh một pool |

Bốn mẫu dùng thực tế, đều dựa trên những gì ở trên: biến đổi dữ liệu nhập (đọc file theo dòng, lọc, ánh xạ sang DTO), dựng báo cáo bằng `groupingBy` lồng nhau, tính số liệu bằng primitive stream, và xử lý hàng loạt CPU nặng trên một executor riêng có kích thước rõ ràng (một `ExecutorService`, hay `CompletableFuture` với pool riêng). Mẹo gọi `parallel()` bên trong một tác vụ chạy trên `ForkJoinPool` riêng để stream dùng pool đó chạy được với cài đặt hiện tại, nhưng javadoc không cam kết và lab chưa thử: đừng dựa vào nó cho việc quan trọng.

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `IllegalStateException: Duplicate key` | `toMap` gặp khóa trùng | Thêm hàm gộp, hoặc kiểm vì sao dữ liệu có khóa trùng |
| `UnsupportedOperationException` khi thêm vào list kết quả | `Stream.toList()` trả list không sửa được | Dùng `Collectors.toCollection(ArrayList::new)` |
| `IllegalStateException: stream has already been operated upon or closed` | Dùng một stream hai lần | Tạo stream mới từ nguồn |
| Kết quả thiếu phần tử, không có lỗi, chỉ khi `parallel()` | Side effect vào collection dùng chung | Thay `forEach(list::add)` bằng `collect`/`toList` |
| Pipeline "đơn giản" mà CPU và GC cao | Boxing (`Stream<Integer>`, `reduce(Integer::sum)`) | JFR cấp phát chỉ vào `Integer`/`Long`; đổi sang `mapToInt` |
| `parallel()` chậm hơn tuần tự | Ít phần tử, nguồn chia kém, hoặc common pool đang bận | Đo cả hai; xem số phần tử và loại nguồn |
| `peek` không in gì | Không có thao tác kết thúc, hoặc pipeline ngắt sớm | Kiểm thao tác kết thúc |

## 11. Tự giải thích theo Feynman

1. Trong lab J17, vì sao thêm `sorted()` làm `map` chạy từ 7 lần lên 1.000.000 lần, dù kết quả vẫn là 12?
2. Một đồng nghiệp viết `list.stream().map(...).filter(...)` rồi không gọi gì thêm, và ngạc nhiên vì log trong `map` không in ra. Giải thích.
3. Cộng 10 triệu số bằng `Stream<Long>` tốn khoảng 480 MB cấp phát còn `LongStream` tốn 240 byte. Ở đâu ra chừng ấy byte?
4. Khi nào `parallel()` làm chậm đi? Nêu hai lý do khác nhau.
5. Một phát biểu sai: "`forEach(list::add)` trong parallel stream chỉ sai thứ tự, còn đủ phần tử". Lab nói gì?
6. **Dự đoán (chưa chạy trong lab):** đổi chỗ hai bước trong ví dụ của câu 1, thành `IntStream.rangeClosed(1, 1_000_000).map(...).limit(3).sorted().toArray()`. `map` chạy bao nhiêu lần? Ghi dự đoán trước khi đọc đáp án.
7. **Đổi một dữ kiện:** chạy phép thử `parallel().forEach(list::add)` trong container chỉ có 1 CPU. Còn mất phần tử không?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §2 · câu 3 → §5 · câu 4 → §7.1 · câu 5 → §7.2 · câu 6 → §2, §3 · câu 7 → §7.2.

??? note "Đáp án"
    1. Không có `sorted`, mỗi phần tử đi qua cả dây chuyền rồi tới phần tử sau; phần tử thứ 7 qua được `filter` và `findFirst` dừng tất cả. `sorted` là rào chặn: phải thấy mọi phần tử mới biết phần tử nhỏ nhất, nên `map` phải chạy cho cả triệu phần tử trước khi `filter` nhận được phần tử đầu tiên.
    2. Thao tác trung gian lười: chúng chỉ xếp việc, không có thao tác kết thúc thì không phần tử nào được kéo qua dây chuyền.
    3. Mỗi giá trị trong `Stream<Long>` là một object `Long` trên heap, và các bước `iterate` (`x + 1`) và `reduce` (`Long::sum`) mỗi bước tạo thêm object mới; lab đo khoảng 48 byte mỗi phần tử, tức hai object `Long` 24 byte. `LongStream` cộng trực tiếp các số `long`, không tạo object.
    4. Khi việc quá nhỏ (lab J17: 1.000 phần tử chậm hơn khoảng 5–9 lần vì chi phí chia và gộp), khi nguồn chia kém (`LinkedList`, `iterate`), hoặc khi common pool đang bận với việc khác của ứng dụng. Trên 1–2 CPU, parallel stream cũng chỉ có 2 luồng (lab J14).
    5. Sai: lab J17 mất 57–66% phần tử ở bốn trên năm lần mà không báo lỗi, lần còn lại ném `ArrayIndexOutOfBoundsException` (tỉ lệ đổi theo từng lần chạy). `ArrayList` không an toàn đa luồng; để stream tự gom bằng `toList()`/`collect`.
    6. Ba lần. `limit(3)` đứng trước `sorted` nên ngắt dây chuyền sau ba phần tử; `sorted` chỉ phải sắp xếp ba phần tử đó. Kết quả cũng khác: đây là ba phần tử **đầu tiên** đã sắp xếp, không phải ba phần tử nhỏ nhất. Vị trí của thao tác có trạng thái quyết định cả chi phí lẫn ý nghĩa. (Suy luận từ cơ chế, lab chưa chạy.)
    7. Vẫn có thể mất. Lab J14 cho thấy trên 1–2 CPU, parallel stream vẫn chạy hai luồng: thread gọi và một worker của common pool. Hai luồng ghi vào cùng một `ArrayList` là đủ để có tranh chấp; ít CPU chỉ làm hai luồng xen kẽ ít hơn, nên số phần tử mất có thể nhỏ hơn nhưng không bằng 0 được bảo đảm. (Suy luận, lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, vị trí của thao tác có trạng thái, kiểu nguồn) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r9`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J17
```

`StreamLab` in: số lần `map` với và không có `sorted`, byte cấp phát của ba cách cộng, lỗi của `toMap` và `toList`, năm lần thử side effect song song, và thời gian tuần tự/song song cho hai kích thước.

Tự thử thêm (chưa chạy trong lab): đổi nguồn của phép thử song song từ `IntStream.range` sang `Stream.iterate(0, x -> x + 1).limit(n)` để thấy nguồn chia kém làm `parallel()` mất lợi thế.

!!! note "Java 11 khác gì"
    `Stream.toList()` có từ Java 16: lab J19 biên dịch nó với `--release 11` và javac báo `cannot find symbol`; trên Java 11 dùng `collect(Collectors.toList())` (không bảo đảm sửa được hay không) hoặc `collect(Collectors.toUnmodifiableList())` (Java 10). `takeWhile`, `dropWhile`, `Stream.iterate` có điều kiện dừng (Java 9) và `Collectors.teeing` (Java 12) cũng nằm trong danh sách: `teeing` không có trên 11. Lab J17 chỉ chạy trên JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Concurrency nâng cao §4](concurrency_advanced.md#4-forkjoin-va-work-stealing): ForkJoin và work stealing bên dưới parallel stream.
- [Collections internals §9](collections_internals.md#9-spliterator-thu-quyet-inh-parallelstream-co-chia-uoc-khong): spliterator quyết định nguồn chia được tốt hay không.
- [Performance tuning §5](performance_tuning.md#5-cac-mau-cham-pho-bien-co-so-o): các mẫu chậm phổ biến.
