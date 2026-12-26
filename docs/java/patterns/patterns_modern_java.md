---
title: "Design Patterns với Modern Java (Java 16–21)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 (Temurin 21.0.13.1); JEP 395 (record), JEP 409 (sealed), JEP 441 (pattern matching cho switch), JEP 440 (record pattern); java.util.concurrent.Flow; số đo lab J16, J18, J19, J46, J47, J48; khung \"Java 11 khác gì\""
source_count: 11
---

# Design Patterns với Modern Java (Java 16–21)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Records](../modern/records.md), [Sealed classes](../modern/sealed_classes.md), [Pattern matching](../modern/pattern_matching.md), [Lambda](../core/lambda.md) · Học tiếp: [Behavioral](behavioral.md), [Enterprise patterns](patterns_enterprise.md).

**Bài này dành cho ai:** người đã biết các pattern cổ điển và muốn biết record, sealed type, pattern matching và lambda làm pattern nào ngắn lại, pattern nào biến mất, và chỗ nào cách mới có cái giá riêng.

**Học xong bạn làm được:**

1. Viết lại strategy, command, visitor, state bằng tính năng của Java 21 và nói được mỗi bản mới được gì, mất gì.
2. Biết khi nào record thay được builder, khi nào vẫn cần builder.
3. Dùng trình biên dịch làm người kiểm tra: thêm một loại mới thì mọi chỗ thiếu xử lý không biên dịch được.

Nguồn: [JEP 395](https://openjdk.org/jeps/395), [JEP 409](https://openjdk.org/jeps/409), [JEP 441](https://openjdk.org/jeps/441), [JEP 440](https://openjdk.org/jeps/440), [Javadoc `SwitchBootstraps`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/runtime/SwitchBootstraps.html), [Javadoc `Flow`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Flow.html). Bài này tổng hợp các số đo đã có ở lab **J16** (lambda), **J18** (record), **J19** (kiểm tra lúc biên dịch), **J46–J48** (lần chạy `t11-lab-2026-12-26-r30`); không có lab riêng.

<span id="tai-sao-can-reimagine-gof-voi-modern-java"></span>

## 1. Vì sao pattern cổ điển cần viết lại

Nhiều pattern trong sách GoF (1994) tồn tại vì ngôn ngữ thời đó thiếu ba thứ: **hàm là giá trị**, **kiểu dữ liệu thuần** gọn, và **tập kiểu đóng** mà trình biên dịch biết hết các trường hợp. Java 8–21 thêm đúng ba thứ đó:

| Tính năng | Có từ | Pattern bị ảnh hưởng |
|---|---|---|
| Lambda, method reference | Java 8 | Strategy, command, observer, decorator, template method |
| Default method trong interface | Java 8 | Template method |
| Record | Java 16 ([JEP 395](https://openjdk.org/jeps/395)) | Builder, prototype, command, value object |
| Sealed interface/class | Java 17 ([JEP 409](https://openjdk.org/jeps/409)) | Visitor, state, kết quả có nhiều dạng |
| `switch` có pattern, record pattern | Java 21 ([JEP 441](https://openjdk.org/jeps/441), [JEP 440](https://openjdk.org/jeps/440)) | Visitor, state, interpreter |

Mục tiêu không phải "bỏ pattern", mà là pattern còn lại phần **ý tưởng**, phần **thủ tục** thì ngôn ngữ lo.

<span id="1-strategy-pattern-functional-interface"></span>
<span id="cach-cu-class-hierarchy"></span>
<span id="modern-java-lambda-method-reference"></span>

## 2. Strategy: interface hàm và lambda

```java
// Cách cũ: một interface, mỗi chiến lược một lớp
class TenPercent implements Discount { public BigDecimal apply(BigDecimal p) { return p.multiply(new BigDecimal("0.9")); } }

// Java 8+: interface hàm, chiến lược là giá trị
Map<String, UnaryOperator<BigDecimal>> discounts = Map.of(
        "NONE",  p -> p,
        "TEN",   p -> p.multiply(new BigDecimal("0.9")),
        "VIP",   PriceRules::vipDiscount);                   // method reference tới logic dài
```

Lambda **không capture** biến nào là một instance dùng chung: JVM tạo nó một lần. Lambda **có capture** tạo object mới mỗi lần đánh giá; lab J16 đo 16.000.000 byte cho 1 triệu lần khi object thoát ra ngoài, và 0 byte khi chỉ dùng tại chỗ nhờ escape analysis ([Lambda](../core/lambda.md)). Strategy lưu trong `Map` là không capture, nên không có chi phí này.

Giữ lớp riêng khi chiến lược có **trạng thái**, **nhiều method**, hoặc cần **tên để debug và đọc log**: stack trace của lambda là tên sinh tự động, khó đọc hơn tên lớp.

<span id="2-command-pattern-records-sealed-classes"></span>
<span id="cach-cu"></span>
<span id="modern-java-sealed-records"></span>

## 3. Command: record + sealed interface

```java
sealed interface InvoiceCommand permits Issue, Cancel, Adjust { }
record Issue(String invoiceId, Instant at) implements InvoiceCommand { }
record Cancel(String invoiceId, String reason) implements InvoiceCommand { }
record Adjust(String invoiceId, BigDecimal delta) implements InvoiceCommand { }

void handle(InvoiceCommand c) {
    switch (c) {
        case Issue i  -> issue(i.invoiceId(), i.at());
        case Cancel x -> cancel(x.invoiceId(), x.reason());
        case Adjust a -> adjust(a.invoiceId(), a.delta());
    }   // thiếu một case là lỗi biên dịch
}
```

Command thành **dữ liệu thuần** (record: bất biến, `equals` theo giá trị, `toString` dễ đọc trong log), còn hành vi nằm ở một handler. Tách như vậy dễ serialize command ra JSON để xếp hàng hoặc gửi qua broker ([Messaging](../core/messaging.md)). Record tạo lại qua constructor chuẩn khi deserialize, nên kiểm tra trong compact constructor vẫn chạy ([Records](../modern/records.md), lab J18).

<span id="3-visitor-pattern-sealed-classes-pattern-matching"></span>
<span id="cach-cu-double-dispatch-verbose"></span>
<span id="modern-java-sealed-switch-expression"></span>

## 4. Visitor: `switch` trên sealed type

Visitor cổ điển cần một interface visitor với một method cho mỗi kiểu, và một `accept` trong mỗi kiểu để gọi lại đúng method (double dispatch). Với sealed type, một `switch` làm cùng việc:

```java
sealed interface Tax permits Vat, Excise, Exempt { }
record Vat(BigDecimal rate) implements Tax { }
record Excise(BigDecimal rate, BigDecimal cap) implements Tax { }
record Exempt(String reason) implements Tax { }

BigDecimal amount(Tax t, BigDecimal base) {
    return switch (t) {
        case Vat(var rate)            -> base.multiply(rate);
        case Excise(var rate, var cap) -> base.multiply(rate).min(cap);
        case Exempt e                 -> BigDecimal.ZERO;
    };
}
```

Thêm `record Environmental(...)` vào `permits`, mọi `switch` không có nhánh cho nó **không biên dịch được** ([Pattern matching](../modern/pattern_matching.md), lab J19). Visitor cũng cho tính chất này qua interface, nhưng với nhiều code hơn.

Bên dưới, `switch` có pattern được biên dịch thành `invokedynamic` tới `SwitchBootstraps.typeSwitch` (lab J48 thấy lệnh này bằng `javap`). Lab J48 đo nhánh càng về sau càng tốn hơn khi dữ liệu chỉ có một kiểu (0,32 so với 1,14 ns), và với dữ liệu trộn thì `switch` không chậm hơn method ảo (7,49 so với 11,65 ns; cột method ảo của J48 không phải phép đo sạch, xem Behavioral §8) ([Behavioral §8](behavioral.md)).

!!! warning "Dễ nhầm"
    "Sealed type + `switch` luôn an toàn khi thêm kiểu mới". Kiểm tra đủ nhánh xảy ra **lúc biên dịch**. Nếu thư viện chứa sealed interface được nâng cấp mà code gọi **không biên dịch lại**, kiểu mới tới một `switch` cũ lúc chạy sẽ gây `MatchException` trên Java 21 ([Enums](../core/enums.md) đo hiện tượng tương tự với enum, lab J32). Kiểm tra biên dịch chỉ bảo vệ những gì được biên dịch cùng nhau.

<span id="4-builder-pattern-records-wither-methods"></span>
<span id="records-voi-compact-canonical-constructor"></span>
<span id="khi-nao-van-dung-builder-class"></span>

## 5. Builder: record và method `with`

Record cho constructor chuẩn, accessor, `equals`/`hashCode`/`toString` từ một dòng khai báo, và compact constructor là chỗ kiểm tra ([Records](../modern/records.md)):

```java
record Money(BigDecimal amount, String currency) {
    Money {                                                  // compact constructor: chạy trước khi gán field
        Objects.requireNonNull(currency);
        if (amount.scale() > 2) throw new IllegalArgumentException("scale > 2");
    }
    Money withAmount(BigDecimal a) { return new Money(a, currency); }   // "wither": bản sao có một field khác
}
```

| Tình huống | Chọn |
|---|---|
| Ít field (khoảng 2–5), đều bắt buộc | Record |
| Cần bản sao với một field khác | Record + method `withX` |
| Nhiều field tùy chọn | Builder (có thể là builder lồng trong record) |
| Ràng buộc giữa nhiều field phải kiểm tra một lần | Compact constructor của record, hoặc `build()` của builder |

Record là bất biến **nông**: một thành phần `List` hay mảng vẫn sửa được bên trong, và thành phần mảng bị so sánh theo địa chỉ (lab J18: hai record cùng nội dung mảng không bằng nhau). Chép phòng thủ trong compact constructor (`List.copyOf`).

<span id="7-prototype-pattern-records-va-phuong-thuc-tao-ban-sao"></span>

**Prototype** cũng gọn lại: record bất biến không cần sao chép, vì dùng chung là an toàn; cần biến thể thì gọi `withX`. Đó là lý do tránh `clone()` ở [Creational §6](creational.md) (lab J46: `clone()` dùng chung list với bản gốc).

<span id="5-state-pattern-sealed-classes"></span>
<span id="modern-java-fsm"></span>

## 6. State: trạng thái mang dữ liệu riêng

Khi trạng thái không mang dữ liệu, enum là đủ ([Behavioral §7](behavioral.md)). Khi mỗi trạng thái mang dữ liệu khác nhau, sealed interface + record mô tả chính xác "trạng thái nào có trường nào":

```java
sealed interface Payment permits Pending, Paid, Refunded { }
record Pending(Instant createdAt) implements Payment { }
record Paid(Instant at, String txId) implements Payment { }
record Refunded(Instant at, String txId, BigDecimal amount) implements Payment { }

Payment refund(Payment p, BigDecimal amount) {
    return switch (p) {
        case Paid(var at, var tx) -> new Refunded(Instant.now(), tx, amount);
        case Pending x  -> throw new IllegalStateException("cannot refund " + p);
        case Refunded x -> throw new IllegalStateException("already refunded " + p);
    };   // Java 21 không cho gộp "case Pending x, Refunded x": hai pattern cùng khai báo biến (Java 22 cho dùng _)
}
```

Không còn field `txId` có thể `null` khi đơn chưa thanh toán: trạng thái `Pending` đơn giản là không có field đó. Lỗi "đọc `txId` của đơn chưa thanh toán" thành lỗi biên dịch thay vì `NullPointerException`.

<span id="6-observer-pattern-functional-reactive"></span>
<span id="cach-cu_1"></span>
<span id="modern-type-safe-event-bus-voi-generics-lambdas"></span>
<span id="reactive-voi-flow-api"></span>

## 7. Observer: lambda, sự kiện kiểu record, `Flow`

Listener là `Consumer<E>`; sự kiện là record; bus giữ `Map<Class<?>, List<Consumer<?>>>`. Gọn hơn nhiều so với interface listener riêng cho mỗi loại sự kiện, nhưng mang theo **đúng các rủi ro** của observer: danh sách listener giữ tham chiếu mạnh, và lambda giữ yếu thì bị GC thu (lab J48: 50/50 màn hình sống khi quên hủy đăng ký; còn 0 listener sau GC khi bus giữ yếu). Lambda càng gọn thì càng dễ quên rằng nó giữ object bên ngoài.

Khi sự kiện đến nhanh hơn bên nhận xử lý được, cần **backpressure**. JDK có sẵn bộ interface `java.util.concurrent.Flow` (`Publisher`, `Subscriber`, `Subscription.request(n)`) và một cài đặt `SubmissionPublisher` ([Javadoc `Flow`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Flow.html)). Thư viện như Reactor cài đặt cùng hợp đồng đó với nhiều toán tử hơn ([Reactive](../core/reactive.md)).

<span id="8-decorator-pattern-functional-composition"></span>
<span id="traditional-decorator-io-streams-style"></span>
<span id="generic-decorator-voi-functional-interface"></span>

## 8. Decorator: ghép hàm

Với interface hàm, decorator là `andThen` và `compose`:

```java
Function<String, String> normalize = String::strip;
Function<String, String> pipeline = normalize.andThen(String::toUpperCase).andThen(s -> "[" + s + "]");
```

Lab J47 cho thấy thứ tự ghép đổi kết quả (`[VAT]` so với `[  vat ]`), và `compose` chạy tham số trước ([Structural §3](structural.md)). Decorator kiểu lớp (như `java.io`) vẫn cần khi interface có nhiều method hoặc decorator giữ trạng thái (bộ đệm, đếm byte).

<span id="9-singleton-holder-pattern-enum"></span>
<span id="spring-context-singleton-la-mac-inh"></span>

## 9. Singleton và template method

**Singleton:** `enum` một phần tử vẫn là cách gọn nhất chống được cả reflection lẫn serialization (lab J46). Trong ứng dụng Spring, bean mặc định đã là singleton theo container, nên hiếm khi cần tự viết ([Creational §2](creational.md)).

<span id="10-template-method-default-methods-functional"></span>
<span id="interface-voi-default-methods-partial-template"></span>

**Template method:** default method cho interface mang được phần khung chung, còn bước thay đổi là method abstract. Nhưng default method không có field: khung nào cần trạng thái thì vẫn là lớp trừu tượng, hoặc chuyển sang kiểu callback truyền lambda vào (như `JdbcTemplate`, [Behavioral §4](behavioral.md)). Thêm default method vào interface đã phát hành là an toàn hơn thêm method abstract, vì lớp cài đặt cũ không phải biên dịch lại ([Abstraction](../oop/abstraction.md), lab J30).

<span id="pattern-combinations-trong-modern-java"></span>
<span id="result-monad-sealed-records"></span>

## 10. Kết hợp: kết quả nhiều dạng và sự kiện

**Kết quả thành công hoặc lỗi** mà không dùng exception cho luồng nghiệp vụ bình thường:

```java
sealed interface Result<T> permits Ok, Err { }
record Ok<T>(T value) implements Result<T> { }
record Err<T>(String code, String message) implements Result<T> { }

String render(Result<Invoice> r) {
    return switch (r) {
        case Ok<Invoice>(var inv)        -> "Đã xuất " + inv.number();
        case Err<Invoice>(var code, var m) -> "Lỗi " + code + ": " + m;
    };
}
```

Cách này hợp cho lỗi **nghiệp vụ dự kiến** (khách hàng không tồn tại, số dư không đủ), nơi bên gọi buộc phải xử lý cả hai nhánh. Lỗi hệ thống (mất kết nối DB) vẫn nên là exception ([Errors](../core/errors.md)).

<span id="event-sourcing-voi-sealed-events"></span>

**Sự kiện cho event sourcing** là một sealed interface các record; trạng thái được dựng bằng một `switch` cộng dồn từng sự kiện ([Enterprise patterns §5](patterns_enterprise.md)). Trình biên dịch nhắc nếu thêm loại sự kiện mà quên cập nhật hàm dựng trạng thái. Nhớ lưu ý ở §4: sự kiện cũ nằm trong database mãi, còn kiểm tra biên dịch chỉ bảo vệ code.

## 11. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Lambda không capture dùng chung instance | `LambdaMetafactory` | Strategy bằng lambda gần như miễn phí | Lambda có capture tạo object mỗi lần (lab J16) |
| Record bất biến nông | JEP 395 | Gọn, `equals` theo giá trị | Thành phần mảng so sánh theo địa chỉ (lab J18) |
| Sealed + `switch` kiểm đủ nhánh | JEP 409, JEP 441 | Thêm kiểu là lỗi biên dịch ở mọi chỗ thiếu (lab J19) | Chỉ bảo vệ code biên dịch cùng nhau; lúc chạy có `MatchException` |
| `switch` pattern qua `typeSwitch` | `SwitchBootstraps` | Chọn nhánh lúc chạy, không cần `accept` trong mỗi lớp | Nhánh sau tốn hơn nhánh trước với dữ liệu một kiểu (lab J48) |
| Default method | Java 8 | Mở rộng interface mà không phá lớp cũ (lab J30) | Không có trạng thái, không thay được lớp trừu tượng |

<span id="ghi-chu"></span>

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `MatchException` lúc chạy | Sealed type có kiểu mới, code gọi chưa biên dịch lại | Lab J32 (cơ chế tương tự với enum); biên dịch lại cùng phiên bản |
| Hai record "giống nhau" mà `equals` sai | Thành phần là mảng | Lab J18; dùng `List` hoặc tự viết `equals` |
| Sửa được nội dung một record "bất biến" | Thành phần là collection có thể sửa | Lab J18; `List.copyOf` trong compact constructor |
| Cấp phát tăng ở đoạn dùng lambda | Lambda có capture được lưu lại | Lab J16; JFR allocation profiling |
| Stack trace khó đọc tên chiến lược | Strategy viết bằng lambda | Dùng method reference tới method có tên, hoặc lớp riêng |
| Thêm một loại mà quên xử lý | `if/instanceof` hoặc `default` nuốt kiểu mới | Chuyển sang `switch` trên sealed type không có `default` (lab J19) |

## 13. Tự giải thích theo Feynman

1. Ba tính năng nào của Java hiện đại làm nhiều pattern GoF ngắn lại? Mỗi tính năng ảnh hưởng pattern nào?
2. Khi nào strategy bằng lambda có chi phí cấp phát, khi nào không? Dùng số đo lab J16.
3. Vì sao `switch` trên sealed type an toàn hơn chuỗi `if/instanceof` khi thêm kiểu mới, và giới hạn của sự an toàn đó là gì?
4. Khi nào record thay được builder, khi nào không?
5. Sealed interface + record giúp gì cho state pattern mà enum không làm được?
6. **Dự đoán (chưa chạy trong lab):** `switch` trong §4 có thêm nhánh `default -> BigDecimal.ZERO`. Thêm `record Environmental(...)` vào `permits` rồi biên dịch lại. Chuyện gì xảy ra, và vì sao đó là điều xấu?
7. **Phát biểu sai:** "Record là bất biến, nên dùng làm khóa của `HashMap` luôn an toàn". Sửa lại.
8. **Đổi một dữ kiện:** strategy trong §2 được viết lại thành `p -> p.multiply(rate)`, với `rate` là tham số của method tạo strategy, gọi mỗi khi tính giá. Chi phí cấp phát thay đổi thế nào so với bản trong `Map`?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §4 · câu 4 → §5 · câu 5 → §6 · câu 6 → §4 · câu 7 → §5 · câu 8 → §2.

??? note "Đáp án"
    1. Lambda/method reference (strategy, command, observer, decorator, template method), record (builder, prototype, command, value object), sealed type + `switch` có pattern (visitor, state). Default method cũng ảnh hưởng template method.
    2. Lambda không capture được JVM tạo một lần và dùng chung, nên không cấp phát mỗi lần dùng. Lambda có capture tạo object mới mỗi lần đánh giá: lab J16 đo 16.000.000 byte cho 1 triệu lần khi object thoát ra ngoài, 0 byte khi chỉ dùng tại chỗ (escape analysis).
    3. Không có `default` thì trình biên dịch kiểm đủ nhánh: thêm kiểu vào `permits` là mọi `switch` thiếu nhánh không biên dịch được (lab J19). Giới hạn: chỉ đúng với code biên dịch cùng phiên bản. Code cũ không biên dịch lại gặp kiểu mới lúc chạy sẽ ném `MatchException`.
    4. Thay được khi ít field, đều bắt buộc, và kiểm tra nằm gọn trong compact constructor. Không thay được khi nhiều field tùy chọn, hoặc khi việc tạo cần nhiều bước; lúc đó dùng builder (có thể lồng trong record).
    5. Mỗi trạng thái mang đúng các field của nó (`Paid` có `txId`, `Pending` thì không), nên đọc field không hợp lệ với trạng thái thành lỗi biên dịch thay vì `NullPointerException`. Enum chỉ có một bộ field chung cho mọi hằng.
    6. Biên dịch thành công: `Environmental` rơi vào `default` và thuế bằng 0, không có cảnh báo nào. `default` tắt kiểm tra đủ nhánh, nên lỗi nghiệp vụ (bỏ sót một loại thuế) không bị phát hiện. (Suy luận từ quy tắc kiểm đủ nhánh của JEP 441 và lab J19, vốn chỉ đo ca không có `default`.)
    7. Record bất biến **nông**: thành phần `List` có thể sửa được bên trong, làm `hashCode` đổi sau khi đã đưa vào `HashMap`, và khóa đó không tìm lại được. Thành phần mảng thì `equals`/`hashCode` theo địa chỉ (lab J18). Dùng thành phần bất biến thật (`List.copyOf`, chuỗi, số).
    8. Lambda capture `rate` nên mỗi lần gọi method tạo strategy sinh một object mới (16 byte theo lab J16 nếu object thoát ra ngoài), trừ khi JIT loại được nhờ escape analysis. Bản trong `Map` không capture nên được tạo một lần. (Suy luận từ cơ chế đo ở lab J16.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (có `default` hay không, có capture hay không, thành phần mảng hay `List`) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Bài này không có lab riêng. Các số đo được dẫn từ:

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J16,J18,J19,J46,J47,J48
```

J16, J18 và J19 nằm ở các bài [Lambda](../core/lambda.md), [Records](../modern/records.md), [Pattern matching](../modern/pattern_matching.md); J46–J48 chạy ở lần `t11-lab-2026-12-26-r30`.

Tự thử thêm (chưa chạy trong lab): câu 6; một thư viện chứa sealed interface được nâng cấp mà code gọi không biên dịch lại, để thấy `MatchException`.

!!! note "Java 11 khác gì"
    Java 11 có lambda và default method, nên §2, §7 (trừ record), §8 và phần template method của §9 dùng được. Record cần Java 16, sealed type Java 17, `switch` có pattern và record pattern Java 21: phần lớn §3–§6 và §10 không có trên Java 11. Trên Java 11, thay record bằng lớp `final` (hoặc Lombok `@Value`), thay sealed + `switch` bằng visitor hay enum, và chấp nhận rằng trình biên dịch không kiểm đủ nhánh cho bạn ([Pattern matching](../modern/pattern_matching.md), lab J19 đo lỗi biên dịch với `--release 11`).

## 15. Học tiếp

- [Behavioral](behavioral.md): các pattern hành vi ở dạng đầy đủ.
- [Creational](creational.md): singleton, builder và prototype.
- [Enterprise patterns](patterns_enterprise.md): event sourcing và saga.
- [Anti-patterns](antipatterns.md): khi pattern bị dùng sai chỗ.
