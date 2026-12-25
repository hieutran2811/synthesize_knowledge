---
title: "Pattern Matching (Java 16 → 21)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §14.11, §14.30, §15.20.2; JEP 361 (Java 14), 394 (16), 440 và 441 (21), 443 (preview 21), 456 (22); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J18, J19; khung \"Java 11 khác gì\""
source_count: 15
---

# Pattern Matching (Java 16 → 21)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Records](records.md), [Sealed classes](sealed_classes.md) · Học tiếp: [Collections internals](../core/collections_internals.md).

**Bài này dành cho ai:** người đã viết chuỗi `if (x instanceof A) { A a = (A) x; ... } else if ...` và muốn biết Java 21 thay nó bằng gì, các luật mà trình biên dịch kiểm, và những chỗ vẫn có thể ném lỗi lúc chạy.

**Học xong bạn làm được:**

1. Viết `instanceof` và `switch` có pattern, kể cả mở record và thêm điều kiện `when`.
2. Hiểu ba luật trình biên dịch kiểm: phạm vi biến pattern, thứ tự nhãn (dominance) và tính đầy đủ.
3. Xử lý `null` đúng cách, và biết khi nào dùng `switch` thay vì method đa hình.

Đặc tả: [JLS SE 21 §14.30](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.30) (pattern), [JEP 441](https://openjdk.org/jeps/441), [JEP 440](https://openjdk.org/jeps/440). Số đo lấy từ lab **J18** (`docs/java/labs/java/ModernLab.java`) và **J19**, lần chạy `t11-lab-2026-12-25-r9`.

<span id="what-pattern-matching-la-gi"></span>

## 1. Một pattern là "kiểm tra + lấy ra"

Code kiểu cũ làm ba việc cho mỗi loại: kiểm kiểu, ép kiểu, đặt tên.

```java
if (shape instanceof Circle) {
    Circle c = (Circle) shape;          // ép kiểu lặp lại điều vừa kiểm
    return Math.PI * c.r() * c.r();
}
```

Một **pattern** gộp cả ba: "nếu giá trị khớp hình dạng này thì đặt tên cho các phần của nó". Java có hai loại pattern:

- **Type pattern:** `Circle c`: khớp nếu giá trị là `Circle`, rồi gán vào `c`.
- **Record pattern:** `Point(int x, int y)`: khớp nếu là `Point`, rồi lấy luôn các thành phần ra `x`, `y` (§4).

Pattern dùng được ở hai chỗ: sau `instanceof` (§2) và làm nhãn của `switch` (§3).

<span id="how-instanceof-pattern-java-16"></span>
<span id="truoc-java-16"></span>
<span id="java-16-pattern-variable"></span>
<span id="scope-cua-pattern-variable"></span>

## 2. `instanceof` có pattern (Java 16)

```java
if (shape instanceof Circle c) {
    return Math.PI * c.r() * c.r();
}
```

Biến `c` chỉ tồn tại ở những chỗ chắc chắn đã khớp. Luật đó dựa vào luồng điều khiển ([JLS §6.3.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-6.html#jls-6.3.1) cho biểu thức, [§6.3.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-6.html#jls-6.3.2) cho câu lệnh như `if (!(x instanceof String s)) return;`), nên các dạng sau đều hợp lệ:

```java
if (obj instanceof String s && !s.isEmpty()) { ... }   // vế phải của && chỉ chạy khi vế trái đúng
if (!(obj instanceof String s)) return;
System.out.println(s.length());                         // tới đây chắc chắn obj là String
```

Còn `obj instanceof String s || s.isEmpty()` là lỗi biên dịch: vế phải chạy đúng lúc **không** khớp, khi `s` chưa có giá trị.

**Dễ nhầm:** `x instanceof Circle c` với `x` là `null` cho `false`, không ném lỗi: `instanceof` không bao giờ khớp `null`.

<span id="how-switch-expression-java-14-standard"></span>
<span id="arrow-syntax-khong-fall-through"></span>
<span id="how-switch-pattern-matching-java-21"></span>
<span id="type-patterns-trong-switch"></span>
<span id="guarded-patterns-when-clause"></span>
<span id="ordering-cua-patterns"></span>

## 3. Pattern trong `switch` (Java 21)

### 3.1 Nền tảng: switch expression (Java 14)

Từ Java 14 ([JEP 361](https://openjdk.org/jeps/361)), `switch` có thể là một **biểu thức** trả về giá trị, với nhãn mũi tên `->` không rơi xuống nhãn sau (không *fall-through*):

```java
int days = switch (month) {
    case FEBRUARY -> 28;
    case APRIL, JUNE, SEPTEMBER, NOVEMBER -> 30;
    default -> {
        log.debug("tháng dài");
        yield 31;                         // khối nhiều lệnh dùng yield để trả giá trị
    }
};
```

`switch` dạng cũ với `case X:` vẫn rơi xuống nhãn sau nếu thiếu `break`; nên dùng dạng mũi tên cho code mới.

### 3.2 Nhãn là pattern

Java 21 ([JEP 441](https://openjdk.org/jeps/441)) cho `switch` trên **bất kỳ kiểu tham chiếu** nào, với nhãn là pattern và điều kiện `when`:

```java
static String describe(Object o) {
    return switch (o) {
        case null -> "null";
        case Point(int x, int y) when x == y -> "diagonal point " + x;
        case Point(int x, int y) -> "point " + x + "," + y;
        case String s -> "string of " + s.length();
        default -> "other";
    };
}
```

**Lab J18** gọi hàm này với năm giá trị:

```text
pattern|diagonal point 3|point 1,2|string of 3|null|other
```

`new Point(3, 3)` khớp nhãn có `when x == y`; `new Point(1, 2)` không thỏa `when` nên đi tiếp tới nhãn `Point` thứ hai; `null` vào `case null`; `4.2` rơi vào `default`.

### 3.3 Ba luật trình biên dịch kiểm

**1. Nhãn được thử theo thứ tự viết**, và một nhãn không được bị nhãn đứng trước "che" hoàn toàn (*dominance*). Lab J19:

```java
case CharSequence cs -> "chars";
case String s -> "string";          // String luôn là CharSequence: không bao giờ tới được
```

```text
Dominated.java:6: error: this case label is dominated by a preceding case label
```

Quy tắc thực dụng: nhãn cụ thể trước, nhãn tổng quát sau; nhãn có `when` trước nhãn cùng kiểu không có `when`.

**2. `switch` với pattern phải đầy đủ**: mọi giá trị có thể có của biểu thức đều phải khớp một nhãn. Trên `Object` thì cần `default` hoặc một nhãn bắt mọi giá trị như `case Object o`; trên sealed interface thì đủ nhãn cho mọi lớp con là được ([Sealed classes §4](sealed_classes.md#4-switch-ay-u-trinh-bien-dich-em-ho-ban), lab J19 `SealedMissing.java`).

**3. Nhãn có `when` không tính vào tính đầy đủ** (trừ trường hợp vô nghĩa khi điều kiện là hằng `true`). Trình biên dịch không suy luận được nội dung điều kiện, nên `case Point p when p.x() > 0` cộng `case Point p when p.x() <= 0` vẫn chưa đủ: cần một nhãn `Point p` không điều kiện, hoặc `default`.

<span id="how-record-deconstruction-pattern-java-21"></span>
<span id="deconstruction-voi-var"></span>

## 4. Record pattern: mở record ngay trong điều kiện

Record công khai các thành phần của nó ([Records §5](records.md#5-record-va-pattern-matching)), nên pattern có thể lấy chúng ra trực tiếp, và lồng nhau được ([JEP 440](https://openjdk.org/jeps/440)):

```java
record Point(int x, int y) {}
record Line(Point from, Point to) {}

static boolean isVertical(Object o) {
    return o instanceof Line(Point(var x1, var y1), Point(var x2, var y2)) && x1 == x2;
}
```

`var` để trình biên dịch tự suy kiểu thành phần. Record pattern gọi **accessor** của record để lấy giá trị, nên nếu bạn ghi đè accessor và nó ném exception, việc khớp pattern ném `MatchException` bọc exception đó (theo JEP 441; lab chưa thử).

**Dễ nhầm:** một record pattern không bao giờ khớp `null` (chính record là `null`), nhưng **thành phần** bên trong có thể là `null`, và việc nó có khớp hay không tùy pattern lồng. Lab J18 thử với `record Box(Object o)` và `record SBox(CharSequence c)`, cả hai chứa thành phần `null`:

| Pattern | Khớp? | Vì sao |
|---|---|---|
| `Box(Object o)`, `SBox(CharSequence c)` | Có, với `o`/`c` là `null` | Pattern lồng bao trọn kiểu khai báo của thành phần |
| `Box(var o)` | Có | `var` luôn bao trọn |
| `Box(String x)`, `SBox(String x)` | **Không** | Pattern lồng thu hẹp kiểu, phải kiểm kiểu, và `null` không qua được kiểm tra đó |

Hệ quả: `case Line(Point from, Point to) -> to.x()` có thể nhận `to == null` và ném `NullPointerException` trong thân nhãn, vì `Point to` bao trọn kiểu thành phần `Point`. Nếu thành phần có thể `null`, kiểm nó trong `when` hoặc trong thân.

<span id="how-null-handling-trong-switch-java-21"></span>

## 5. `null` trong `switch`

`switch` truyền thống ném `NullPointerException` khi giá trị là `null`, và `switch` với pattern giữ hành vi đó trừ khi có `case null`. **Lab J18:** `switch` đầy đủ trên sealed `Shape` nhưng không có `case null`, gọi với `null`:

```text
switch|null_without_case_null=NullPointerException
```

Có `case null` (như `describe` ở §3.2) thì `null` được xử lý như mọi giá trị khác. Có thể gộp: `case null, default -> "khác"`.

Lựa chọn đúng tùy ý đồ: nếu `null` không bao giờ hợp lệ ở đó, để `NullPointerException` nổ sớm là đúng; nếu `null` mang nghĩa ("chưa có"), viết `case null` để nghĩa đó hiện rõ trong code.

<span id="how-unnamed-pattern-_-java-22-preview"></span>
<span id="components-pattern-types-tom-tat"></span>

## 6. Biến không tên `_`

Khi không cần một thành phần, Java 22 cho viết `_` ([JEP 456](https://openjdk.org/jeps/456)): `case Line(Point(var x, _), _) -> x`. Trên **Java 21**, đây là tính năng preview ([JEP 443](https://openjdk.org/jeps/443)), cần `--enable-preview` khi biên dịch và chạy; không nên dùng trong code production chạy trên 21.

Tóm tắt các loại pattern trên Java 21:

| Pattern | Ví dụ | Khớp `null`? |
|---|---|---|
| Type pattern | `String s` | Không |
| Record pattern | `Point(int x, int y)` | Không |
| Pattern lồng bao trọn kiểu thành phần (`var`, hoặc đúng kiểu khai báo) | `Point(var x, var y)`, `Box(Object o)` | Thành phần: có (lab J18, §4) |
| Pattern lồng thu hẹp kiểu | `Box(String x)` | Thành phần: không |
| `case null` | `case null ->` | Chỉ `null` |
| `default` | `default ->` | Không (trừ khi viết `case null, default`) |

<span id="why-tai-sao-pattern-matching-quan-trong"></span>
<span id="when-khi-nao-dung-pattern-matching"></span>
<span id="compare-pattern-matching-vs-visitor-pattern"></span>
<span id="trade-offs"></span>

## 7. `switch` với pattern hay method đa hình

Pattern matching không thay đa hình. Hai cách tổ chức code ngược chiều nhau:

| | Method đa hình (`shape.area()`) | `switch` với pattern |
|---|---|---|
| Code cho một thao tác | Rải trong mỗi lớp | Một chỗ |
| Thêm loại mới | Viết một lớp, không chạm code cũ | Sửa mọi `switch` (trình biên dịch chỉ chỗ, nếu sealed) |
| Thêm thao tác mới | Sửa mọi lớp | Viết một method, không chạm lớp nào |
| Hợp với | Hành vi thuộc về đối tượng, cây kế thừa mở | Dữ liệu đơn giản (record), tập loại đóng (sealed), thao tác nằm ngoài miền (định dạng, ánh xạ, xuất báo cáo) |

Quy tắc thực dụng: nếu thao tác là "bản chất" của đối tượng (hình tính diện tích), để nó là method; nếu thao tác là việc của tầng khác nhìn vào dữ liệu (chuyển sự kiện thành JSON, ánh xạ kết quả sang HTTP status), dùng `switch`.

<span id="real-world-usage-production"></span>
<span id="1-domain-event-processing"></span>
<span id="2-jsonconfig-parsing"></span>
<span id="3-error-handling-pipeline"></span>

Ba chỗ dùng thường gặp: xử lý sự kiện miền (`switch` trên sealed `OrderEvent`), ánh xạ kết quả thành phản hồi HTTP (`case Approved a -> 200; case Declined d -> 402; ...`), và duyệt cây dữ liệu đã parse (JSON, cấu hình) mà các nút là record.

## 8. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Phạm vi biến pattern theo luồng điều khiển | JLS §6.3.1, §6.3.2 | Dùng được `!(x instanceof T t)` rồi return sớm | Luật phạm vi khó đoán hơn khối `{}` |
| `switch` pattern phải đầy đủ | JEP 441 | Không có nhánh bị quên lặng lẽ | Phải viết `default` khi switch trên kiểu mở |
| Giữ `NullPointerException` khi không có `case null` | JEP 441 | Tương thích với `switch` cũ; `null` không lọt vào `default` | Phải nhớ viết `case null` khi `null` hợp lệ |
| Kiểm tra dominance | JEP 441 | Nhãn chết là lỗi biên dịch (lab J19) | Thứ tự nhãn trở thành có nghĩa |
| Record pattern dùng accessor | JEP 440 | Mở được record mà không lộ field | Accessor ném lỗi thì khớp pattern ném `MatchException` |

## 9. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| "this case label is dominated by a preceding case label" | Nhãn tổng quát đứng trước nhãn cụ thể | Lab J19; đảo thứ tự |
| "the switch expression does not cover all possible input values" | Thiếu nhãn, hoặc chỉ có nhãn kèm `when` | Thêm nhãn không điều kiện hoặc `default` |
| `NullPointerException` ở dòng `switch` | Không có `case null` | Lab J18 |
| "cannot find symbol" cho biến pattern ngay sau `\|\|` | Phạm vi biến pattern | Đổi điều kiện, hoặc tách `if` |
| `MatchException` | Lớp con mới của sealed chưa được biên dịch lại, hoặc accessor ném lỗi | Biên dịch lại; xem `getCause()` |
| "patterns in switch statements are not supported in -source 17" | Đang biên dịch với `--release` dưới 21 | Lab J19; nâng `--release` |

## 10. Tự giải thích theo Feynman

1. Trong lab J18, vì sao `new Point(1, 2)` không vào nhãn `diagonal point` mà vào nhãn `point`?
2. Vì sao `case CharSequence cs` đứng trước `case String s` là lỗi biên dịch, còn đảo lại thì được?
3. `if (!(obj instanceof String s)) return; s.length();` hợp lệ. Giải thích vì sao trình biên dịch cho dùng `s` ở dòng sau.
4. Bạn có hai nhãn `case Point p when p.x() >= 0` và `case Point p when p.x() < 0`. Về toán thì đã đủ, vì sao javac vẫn báo thiếu?
5. Một phát biểu sai: "pattern matching thay được hết đa hình". Khi nào method đa hình vẫn tốt hơn?
6. **Dự đoán:** `switch (obj) { case String s -> "s"; case Object o -> "o"; }` không có `case null`, và `obj` là `null`. Kết quả là `"o"` hay một exception? Ghi dự đoán trước khi đọc đáp án.
7. **Đổi một dữ kiện:** biên dịch một `switch` có `case String s ->` với `--release 17` thay vì 21. Kết quả ra sao?

**Sai câu nào thì đọc lại:** câu 1 → §3.2 · câu 2 → §3.3 · câu 3 → §2 · câu 4 → §3.3 · câu 5 → §7 · câu 6 → §5 · câu 7 → §3.

??? note "Đáp án"
    1. Nhãn được thử theo thứ tự. Nhãn đầu là `Point(int x, int y) when x == y`: `Point(1, 2)` khớp hình dạng nhưng `when` sai, nên đi tiếp tới nhãn `Point(int x, int y)` không điều kiện.
    2. Mọi `String` đều là `CharSequence`, nên nhãn `String s` đứng sau không bao giờ tới được: nó bị nhãn trước che hoàn toàn (lab J19: "dominated by a preceding case label"). Đảo lại thì `String` được bắt trước, các `CharSequence` khác rơi xuống nhãn sau.
    3. Phạm vi biến pattern theo luồng điều khiển: nếu không khớp thì method đã `return`, nên ở dòng sau chắc chắn đã khớp và `s` đã có giá trị.
    4. Nhãn có `when` không tính vào tính đầy đủ, vì trình biên dịch không suy luận nội dung điều kiện. Thêm một nhãn `case Point p` không điều kiện (hoặc đổi nhãn thứ hai thành không điều kiện).
    5. Khi thao tác là bản chất của đối tượng và cây kế thừa còn mở: thêm loại mới chỉ cần thêm một lớp, không phải sửa mọi `switch`. `switch` hợp với thao tác nằm ngoài đối tượng trên một tập loại đóng.
    6. `NullPointerException`. Một `switch` không có `case null` ném NPE khi giá trị là `null`, kể cả khi có nhãn bắt mọi giá trị như `case Object o`: nhãn đó không khớp `null` ([JEP 441](https://openjdk.org/jeps/441)). Lab J18 đo hành vi này trên sealed interface (§5). Muốn xử lý `null` thì thêm `case null` hoặc `case null, default`.
    7. Lỗi biên dịch, đúng như lab J19 ghi: "patterns in switch statements are not supported in -source 17". Pattern trong `switch` chỉ chính thức từ Java 21; trên 17 nó là tính năng preview.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (phiên bản Java, thứ tự nhãn, có hay không `when`, giá trị `null`) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 11. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r9`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J18,J19
```

- **J18** chạy `describe` với năm giá trị, kiểm `NullPointerException` khi thiếu `case null`, và năm phép khớp thành phần `null` ở §4.
- **J19** biên dịch `Dominated.java` (nhãn bị che) và `SwitchPatternOn17.java` với `--release 17` (bị từ chối) và với 21 (biên dịch được).

Tự thử thêm (chưa chạy trong lab): viết một record ghi đè accessor để ném exception, khớp nó bằng record pattern và in `getCause()` của `MatchException`.

!!! note "Java 11 khác gì"
    Trên Java 11 không có tính năng nào trong bài: switch expression chính thức từ 14 ([JEP 361](https://openjdk.org/jeps/361)), `instanceof` có pattern từ 16 ([JEP 394](https://openjdk.org/jeps/394)), pattern trong `switch` và record pattern từ 21 ([JEP 441](https://openjdk.org/jeps/441), [JEP 440](https://openjdk.org/jeps/440)). Lab J19 xác nhận mốc 21: cùng một `switch` có pattern bị javac từ chối với `--release 17` và biên dịch được với 21. Trên Java 11, dùng `instanceof` kèm ép kiểu, hoặc mẫu Visitor ([Sealed classes §5](sealed_classes.md#5-thay-cho-mau-visitor)).

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 12. Học tiếp

- [Sealed classes](sealed_classes.md): tập loại đóng làm `switch` đầy đủ.
- [Records](records.md): kiểu dữ liệu mà record pattern mở ra.
