---
title: "Records (Java 16)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §8.10; JEP 395 (Java 16); javadoc java.lang.Record và Java Object Serialization Specification SE 21; javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J18, J19; khung \"Java 11 khác gì\""
source_count: 9
---

# Records (Java 16)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Collections internals §1.3](../core/collections_internals.md#13-bucket-thanh-cay) (vì sao `equals`/`hashCode` quan trọng) · Học tiếp: [Sealed classes](sealed_classes.md), [Pattern matching](pattern_matching.md).

**Bài này dành cho ai:** người đã viết nhiều class chỉ để chứa dữ liệu (DTO, giá trị, sự kiện) kèm `equals`, `hashCode`, `toString`, và muốn biết record thay được những gì, không thay được những gì.

**Học xong bạn làm được:**

1. Khai báo record với kiểm tra dữ liệu đúng chỗ (compact constructor).
2. Biết chính xác record sinh ra gì, và vì sao record chứa mảng hay list vẫn không thật sự bất biến.
3. Quyết định dùng record, class thường hay Lombok cho một kiểu dữ liệu cụ thể, kể cả trường hợp entity JPA.

Đặc tả: [JLS SE 21 §8.10](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.10), [JEP 395](https://openjdk.org/jeps/395). Số đo lấy từ lab **J18** (`docs/java/labs/java/ModernLab.java`) và **J19**, lần chạy `t11-lab-2026-12-25-r9`.

<span id="what-record-la-gi"></span>
<span id="how-cu-phap-ay-u"></span>
<span id="khai-bao-co-ban"></span>

## 1. Một dòng khai báo, năm thứ được sinh ra

```java
record Point(int x, int y) {}
```

Danh sách `(int x, int y)` gọi là các **thành phần** (component). Từ đó trình biên dịch sinh ([JLS §8.10](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.10)):

| Được sinh | Cụ thể |
|---|---|
| Field | `private final int x; private final int y;` |
| Constructor chuẩn (canonical) | `Point(int x, int y)` gán đủ các field |
| Accessor | `x()` và `y()`, không có tiền tố `get` |
| `equals` và `hashCode` | Dựa trên **mọi** thành phần |
| `toString` | `Point[x=1, y=2]` |

Ngoài ra record ngầm là `final` và kế thừa `java.lang.Record`. **Lab J18** quan sát:

```text
record|equals=true|same_hash=true|toString=Point[x=1, y=2]
reflect|components=[int x, int y]|is_final=true|super=Record
```

Hai `new Point(1, 2)` bằng nhau và cùng `hashCode`, nên dùng được ngay làm khóa của `HashMap` hay phần tử của `HashSet`, thứ mà class tự viết hay làm sai ([Collections internals §1.3](../core/collections_internals.md#13-bucket-thanh-cay)).

JEP 395 nói rõ mục tiêu: một cấu trúc biểu diễn "một tập giá trị đơn giản" và giúp lập trình viên tập trung mô hình hóa **dữ liệu bất biến** thay vì hành vi mở rộng được. Nó cũng nói rõ điều không phải mục tiêu: "tuyên chiến với code thừa" (boilerplate). Record là một kiểu dữ liệu có ngữ nghĩa, không phải công cụ sinh code.

<span id="canonical-constructor-validation"></span>
<span id="custom-constructor-non-canonical"></span>

## 2. Kiểm tra dữ liệu: compact constructor

Kiểm tra và chuẩn hóa dữ liệu đặt trong **compact constructor**, dạng constructor chuẩn không ghi danh sách tham số:

```java
record Range(int lo, int hi) {
    Range {                                   // compact: tham số ngầm là lo, hi
        if (lo > hi) throw new IllegalArgumentException("lo > hi: " + lo + " > " + hi);
    }
}
record Email(String value) {
    Email {
        value = value.strip().toLowerCase(Locale.ROOT);  // chuẩn hóa: gán lại tham số, field nhận giá trị mới
    }
}
```

Lab J18: `new Range(5, 1)` ném `IllegalArgumentException: lo > hi: 5 > 1`. Vì mọi đường tạo record đều đi qua constructor chuẩn, một `Range` sai không bao giờ tồn tại.

!!! warning "Dễ nhầm"
    "Trong compact constructor, gán `this.value = ...` để chuẩn hóa." Đó là lỗi biên dịch: compact constructor không được gán field ([JLS §8.10.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.10.4)); field được gán tự động bằng giá trị của tham số ở cuối constructor. Muốn chuẩn hóa thì gán lại **tham số**, như `Email` ở trên. Và chuẩn hóa chữ thường luôn truyền `Locale.ROOT`, vì `toLowerCase()` không tham số phụ thuộc locale của máy ([String §5.3](../core/strings.md#53-chu-hoa-phu-thuoc-ngon-ngu)).

Constructor khác (không chuẩn) được phép, nhưng phải gọi sang constructor chuẩn bằng `this(...)`:

```java
record Range(int lo, int hi) {
    Range { if (lo > hi) throw new IllegalArgumentException(); }
    Range(int single) { this(single, single); }       // phải ủy quyền
    static Range of(int a, int b) { return new Range(Math.min(a, b), Math.max(a, b)); }   // factory tĩnh: thường rõ hơn
}
```

<span id="custom-methods"></span>
<span id="record-implement-interface"></span>
<span id="generic-record"></span>
<span id="how-gioi-han-cua-record"></span>

## 3. Những gì record không cho làm, và bất biến "nông"

Record được có method riêng, method tĩnh, field tĩnh, cài interface, và là generic (`record Pair<A, B>(A first, B second)`). Nhưng:

- **Không có field instance ngoài các thành phần.** Lab J19, javac 21: `private int cache;` trong record báo `error: field declaration must be static`.
- **Không kế thừa class khác** (đã kế thừa `Record`) và **không bị kế thừa** (ngầm `final`).
- **Field luôn `final`**: không có setter.

Bất biến của record là **nông**: field không gán lại được, nhưng object mà field trỏ tới thì có thể thay đổi. **Lab J18** với `record Tags(String[] values)`:

```text
record_array|equals=false|arrays_equal=true          ← hai Tags cùng nội dung mảng nhưng không bằng nhau
record_array|mutated_through_accessor=changed         ← sửa mảng qua accessor values()[0] = "changed"
```

Dòng đầu: `equals` sinh sẵn so thành phần kiểu tham chiếu bằng `Objects.equals` ([javadoc `Record.equals`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Record.html)), và `Objects.equals` với mảng là so **địa chỉ**, không so nội dung. Dòng hai: accessor trả về chính mảng bên trong, ai cầm nó cũng sửa được record.

Cách làm đúng với thành phần là collection:

```java
record Order(String id, List<Line> lines) {
    Order { lines = List.copyOf(lines); }     // bản sao không sửa được; List.equals so nội dung
}
```

Với mảng: chép trong constructor và trong accessor (ghi đè `values()` trả `values.clone()`), đồng thời ghi đè `equals`/`hashCode` bằng `Arrays.equals`/`Arrays.hashCode`. Thường đổi sang `List` gọn hơn.

<span id="how-record-va-serialization"></span>

## 4. Serialization: đi qua constructor chuẩn

Với class thường, giải tuần tự hóa (`ObjectInputStream`) tạo object **không qua constructor**, nên kiểm tra trong constructor bị bỏ qua và dữ liệu giả mạo trong luồng byte có thể tạo object sai. Với record, đặc tả serialization quy định: object được tạo bằng cách **gọi constructor chuẩn** với các giá trị thành phần đọc từ luồng ([Java Object Serialization Specification, §1.13](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/serial-arch.html)).

**Lab J18:** đếm số lần compact constructor của `Range` chạy quanh một lần ghi rồi đọc:

```text
record_serial|ctor_calls_write_then_read=2|back=Range[lo=1, hi=5]
```

Một lần khi tạo `new Range(1, 5)` để ghi, một lần khi đọc lại: giải tuần tự hóa đã chạy kiểm tra `lo <= hi`. Một luồng byte chứa `lo > hi` sẽ bị từ chối: constructor ném `IllegalArgumentException`, và `readObject` bọc nó lại, ném `InvalidObjectException` với nguyên nhân (cause) là exception đó (mã nguồn `ObjectInputStream.readRecord`, tag jdk-21.0.13+9). (Lab chưa thử luồng byte giả mạo; kết luận dựa trên đặc tả và số lần constructor chạy.)

Đây là một lý do để chọn record cho dữ liệu đi qua serialization, dù chính serialization Java nên tránh khi có lựa chọn khác như JSON ([Serialization](../core/serialization.md)).

<span id="how-record-voi-pattern-matching-java-21"></span>

## 5. Record và pattern matching

Vì record công khai các thành phần, Java 21 cho "mở" nó ngay trong `instanceof` và `switch` (record pattern, [JEP 440](https://openjdk.org/jeps/440)):

```java
if (obj instanceof Point(int x, int y) && x == y) { ... }
```

Chi tiết ở [Pattern matching §4](pattern_matching.md#4-record-pattern-mo-record-ngay-trong-ieu-kien). Đây là lý do record, sealed interface và pattern matching thường đi cùng nhau ([Sealed classes](sealed_classes.md)).

<span id="why-tai-sao-can-record"></span>
<span id="when-khi-nao-dung-record"></span>
<span id="compare-record-vs-class-vs-lombok"></span>
<span id="trade-offs"></span>

## 6. Record, class thường hay Lombok

| | Record | Class thường | Lombok `@Value` / `@Data` |
|---|---|---|---|
| Là một phần của ngôn ngữ | Có (Java 16+) | Có | Không, cần annotation processor |
| Bất biến | Nông, bắt buộc | Tùy bạn | `@Value`: nông; `@Data`: có setter |
| Kế thừa | Không | Có | `@Value`: không (class thành `final`); `@Data`: có |
| Field ngoài thành phần | Không | Có | Có |
| Giải tuần tự hóa qua constructor | Có (§4) | Không | Không |
| Dùng được trong record pattern | Có | Không | Không |
| Accessor | `x()` | Tùy | `getX()` |

**Không dùng record làm entity JPA.** Jakarta Persistence yêu cầu entity có constructor không tham số, không được `final`, và field persistent không được `final` ([Jakarta Persistence 3.1 §2.1](https://jakarta.ee/specifications/persistence/3.1/jakarta-persistence-spec-3.1.html)); record vi phạm cả ba. Record vẫn hợp làm DTO, kết quả truy vấn chỉ đọc (`select new OrderView(...)`, [JPA/Hibernate §4](../data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot)) và giá trị nhúng.

<span id="real-world-usage-production"></span>
<span id="1-requestresponse-dto"></span>
<span id="2-domain-value-object"></span>
<span id="3-event-domain-event-spring-event"></span>
<span id="4-projection-spring-data-jpa"></span>
<span id="5-ket-hop-voi-stream"></span>

## 7. Dùng record ở đâu trong code thật

- **DTO của API:** request, response. Jackson từ 2.12 đọc và ghi record qua constructor chuẩn (nên kiểm tra phiên bản thư viện bạn dùng).
- **Giá trị miền:** `Money(long cents, String currency)`, `Email`, `Range`, với kiểm tra trong compact constructor.
- **Sự kiện:** `OrderPlaced(String orderId, Instant at)`: bất biến và có `equals` sẵn là đúng thứ sự kiện cần.
- **Khóa ghép:** `record Key(long tenantId, String code)` làm khóa `HashMap` thay cho chuỗi nối `tenantId + ":" + code`.
- **Kết quả trung gian trong stream:** `record Total(String customer, long amount)` thay cho `Map.Entry` hay `Object[]`.

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Hai record "giống nhau" không bằng nhau, `HashSet` chứa trùng | Thành phần là mảng (so địa chỉ) | Lab J18; đổi sang `List` hoặc ghi đè `equals`/`hashCode` |
| Record "bất biến" bị đổi giá trị | Thành phần là collection hay mảng sửa được | Chép bằng `List.copyOf` trong compact constructor |
| "field declaration must be static" | Thêm field instance vào record | Chuyển thành thành phần, hoặc dùng class |
| Hibernate báo lỗi khi dùng record làm entity | Entity cần constructor không tham số, không `final` | Dùng class cho entity, record cho DTO |
| Thư viện JSON không tạo được record | Thư viện cũ chỉ biết setter | Kiểm tra phiên bản hỗ trợ record |

## 9. Tự giải thích theo Feynman

1. Liệt kê năm thứ trình biên dịch sinh cho `record Point(int x, int y)`.
2. Trong lab J18, vì sao hai `Tags` cùng nội dung mảng lại không bằng nhau? Sửa thế nào?
3. Vì sao record an toàn hơn class thường khi giải tuần tự hóa?
4. Đồng nghiệp muốn đổi entity `Customer` sang record cho gọn. Bạn trả lời gì?
5. Một phát biểu sai: "record là bất biến, nên chia sẻ giữa các thread thoải mái". Đúng tới đâu?
6. **Dự đoán:** với `record Money(BigDecimal amount)`, `new Money(new BigDecimal("1.0")).equals(new Money(new BigDecimal("1.00")))` trả gì? Ghi dự đoán trước khi đọc đáp án.
7. **Đổi một dữ kiện:** đổi thành phần của `Tags` từ `String[]` sang `List<String>`, nhưng compact constructor không sao chép (record giữ đúng list được truyền vào). `equals` giữa hai `Tags` cùng nội dung giờ trả gì, và người ngoài còn sửa được record không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §3 · câu 3 → §4 · câu 4 → §6 · câu 5 → §3 · câu 6 → §1, §3 · câu 7 → §2, §3.

??? note "Đáp án"
    1. Hai field `private final`, constructor chuẩn, hai accessor `x()` và `y()`, `equals`/`hashCode` theo mọi thành phần, `toString` dạng `Point[x=1, y=2]`; ngoài ra record ngầm `final` và kế thừa `Record` (lab J18).
    2. `equals` sinh sẵn dùng `Objects.equals` cho thành phần kiểu tham chiếu, với mảng là so địa chỉ. Đổi thành phần sang `List` (kèm `List.copyOf`), hoặc ghi đè `equals`/`hashCode` bằng `Arrays.equals`/`Arrays.hashCode`.
    3. Đặc tả serialization quy định record được tạo bằng constructor chuẩn khi đọc, nên kiểm tra trong compact constructor vẫn chạy (lab J18: constructor chạy 2 lần quanh một lần ghi rồi đọc). Class thường được tạo không qua constructor.
    4. Không được: Jakarta Persistence yêu cầu entity có constructor không tham số, không `final`, field persistent không `final`; record vi phạm cả ba. Giữ entity là class, dùng record cho DTO hoặc kết quả truy vấn chỉ đọc.
    5. Đúng với các field của record: chúng `final`, nên một record được tạo xong rồi công bố cho thread khác thấy đủ giá trị ([Java Memory Model §6](../jvm/java_memory_model.md#6-field-final)). Nhưng bất biến chỉ nông: nếu thành phần là `ArrayList` hay mảng, các thread vẫn có thể sửa và đọc chung object đó mà không có đồng bộ.
    6. `false`. `equals` của record gọi `equals` của từng thành phần, và `BigDecimal.equals` so cả giá trị lẫn số chữ số thập phân (scale): lab J21 đo `1.0` và `1.00` cho `equals` là `false` dù `compareTo` bằng 0 ([Object methods §4.2](../core/object_methods.md#42-nhat-quan-voi-equals)). Record không "thông minh" hơn thành phần của nó. Muốn so theo giá trị, chuẩn hóa trong compact constructor (`amount = amount.stripTrailingZeros()`) hoặc lưu số nguyên theo đơn vị nhỏ nhất. (Suy luận từ lab J21; chưa chạy với record.)
    7. `equals` trả `true`, vì `List.equals` so nội dung. Nhưng người ngoài vẫn sửa được: ai còn giữ list gốc gọi `add` là record đổi theo, và `hashCode` của record đổi theo, nên một `Tags` nằm trong `HashSet` có thể "biến mất" ([Object methods §3.2](../core/object_methods.md#32-khoa-bi-oi-sau-khi-a-vao-hashset)). Sửa: `values = List.copyOf(values);` trong compact constructor, vừa sao chép vừa cho list không sửa được.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (kiểu của thành phần, có hay không sao chép, cách tạo object) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r9`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J18,J19
```

- **J18** in `equals`/`toString`, lỗi của compact constructor, hai bất ngờ với thành phần mảng, số lần constructor chạy quanh serialization, và thông tin reflection.
- **J19** kiểm `RecordField.java` (field instance) và `RecordOn11.java` (biên dịch với `--release 11`).

Tự thử thêm (chưa chạy trong lab): ghi một `Range(1, 5)` ra file, sửa byte của `hi` thành giá trị nhỏ hơn `lo`, rồi đọc lại để thấy `InvalidObjectException` với cause là `IllegalArgumentException`.

!!! note "Java 11 khác gì"
    Java 11 **không có** record: lab J19 biên dịch một record với `--release 11` và javac báo `records are not supported in -source 11`. Record là preview ở Java 14–15 và chính thức từ Java 16 ([JEP 395](https://openjdk.org/jeps/395)). Trên Java 11, viết class `final` với field `final` và tự sinh `equals`/`hashCode`/`toString` (IDE hoặc Lombok `@Value`); không có ngữ nghĩa giải tuần tự hóa qua constructor như §4.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Sealed classes](sealed_classes.md): giới hạn tập con của một interface, thường gồm các record.
- [Pattern matching](pattern_matching.md): mở record ngay trong `switch`.
- [Java Memory Model §6](../jvm/java_memory_model.md#6-field-final): field `final` và công bố an toàn.
