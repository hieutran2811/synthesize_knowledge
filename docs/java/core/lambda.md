---
title: "Lambda & Functional Interface (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §9.8, §15.13, §15.27; javadoc java.util.function và LambdaMetafactory SE 21; HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J16, J19; khung \"Java 11 khác gì\""
source_count: 9
---

# Lambda & Functional Interface (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Generics](generics.md), [JIT §3.2](../jvm/jit_compiler.md#32-escape-analysis-object-khong-thoat-thi-khong-can-cap-phat) · Học tiếp: [Stream API](streams.md).

**Bài này dành cho ai:** người đã viết `list.forEach(x -> ...)` và muốn biết lambda thực sự là gì lúc chạy: nó có tạo object không, vì sao biến bên ngoài phải "effectively final", và khi nào hai lambda giống nhau lại không bằng nhau.

**Học xong bạn làm được:**

1. Đọc và viết lambda, method reference, và chọn đúng interface trong `java.util.function`.
2. Giải thích JVM biến một lambda thành object như thế nào, và khi nào việc đó tốn cấp phát.
3. Tránh ba bẫy: dựa vào danh tính của lambda, sửa biến bị capture, và nhầm nghĩa của `this`.

Đặc tả: [JLS SE 21 §15.27](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.27). Số đo lấy từ lab **J16** (`docs/java/labs/java/LambdaLab.java`) và **J19**, lần chạy `t11-lab-2026-12-25-r9`.

<span id="what-lambda-functional-interface-la-gi"></span>

## 1. Lambda là một giá trị có thể gọi

Lambda là cách viết ngắn cho "một đoạn code được truyền đi như dữ liệu". Thay vì tạo một class chỉ để chứa một method:

```java
Comparator<String> byLength = new Comparator<String>() { // trước Java 8: lớp vô danh
    @Override public int compare(String a, String b) { return Integer.compare(a.length(), b.length()); }
};
Comparator<String> byLength2 = (a, b) -> Integer.compare(a.length(), b.length());   // lambda
```

Một lambda luôn có **kiểu đích** là một **functional interface**: interface có đúng **một** method trừu tượng ([JLS §9.8](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.8)). Method `default` và `static` không tính, và các method public của `Object` được khai báo lại cũng không tính: `Comparator` khai báo `boolean equals(Object)` trừu tượng mà vẫn là functional interface. Thân lambda trở thành phần cài đặt của method trừu tượng đó. Cùng một lambda `x -> x.isEmpty()` có thể là `Predicate<String>` hay `Function<String, Boolean>` tùy chỗ gán.

`@FunctionalInterface` không bắt buộc. Nó nhờ trình biên dịch báo lỗi nếu ai đó thêm method trừu tượng thứ hai và vô tình phá mọi lambda đang dùng interface.

<span id="how-cu-phap-lambda"></span>
<span id="how-method-references-4-loai"></span>
<span id="1-static-method-reference-classnamestaticmethod"></span>
<span id="2-instance-method-cua-particular-object-instancemethod"></span>
<span id="3-instance-method-cua-arbitrary-object-of-type-classnameinstancemethod"></span>
<span id="4-constructor-reference-classnamenew"></span>

## 2. Cú pháp và method reference

```java
Runnable r = () -> System.out.println("hi");          // không tham số
Function<String, Integer> len = s -> s.length();       // một tham số, bỏ được ngoặc
BinaryOperator<Integer> add = (a, b) -> a + b;          // nhiều tham số
Function<String, String> trim = (String s) -> {         // ghi kiểu, thân nhiều lệnh
    String t = s.strip();
    return t.isEmpty() ? null : t;
};
```

**Method reference** là lambda chỉ gọi một method có sẵn ([JLS §15.13](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.13)). Có bốn dạng:

| Dạng | Ví dụ | Tương đương |
|---|---|---|
| Method static | `Integer::parseInt` | `s -> Integer.parseInt(s)` |
| Method của một object cụ thể | `System.out::println` | `x -> System.out.println(x)` |
| Method của object là tham số đầu | `String::toUpperCase` | `s -> s.toUpperCase()` |
| Constructor | `ArrayList::new` | `() -> new ArrayList<>()` |

**Dễ nhầm:** `System.out::println` đánh giá `System.out` **một lần**, lúc tạo reference; lambda `x -> System.out.println(x)` đọc `System.out` mỗi lần gọi. Khác biệt chỉ lộ ra khi biểu thức bên trái thay đổi hoặc là `null`: `obj::method` với `obj` null ném `NullPointerException` ngay khi tạo, không đợi tới lúc gọi.

<span id="how-built-in-functional-interfaces-javautilfunction"></span>
<span id="core-4"></span>
<span id="variants"></span>
<span id="how-composing-functions"></span>
<span id="function-composition"></span>
<span id="predicate-composition"></span>
<span id="consumer-chaining"></span>

## 3. Các interface có sẵn trong `java.util.function`

Gói [`java.util.function`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/function/package-summary.html) có 43 interface. Chỉ cần nhớ bốn interface gốc, phần còn lại là biến thể:

| Interface | Method | Nhận → trả | Dùng cho |
|---|---|---|---|
| `Supplier<T>` | `get()` | () → T | Tạo giá trị khi cần (lazy) |
| `Consumer<T>` | `accept(T)` | T → () | Làm gì đó với giá trị |
| `Function<T, R>` | `apply(T)` | T → R | Biến đổi |
| `Predicate<T>` | `test(T)` | T → boolean | Điều kiện |

Biến thể theo ba hướng:

- **Hai tham số:** `BiFunction<T, U, R>`, `BiConsumer`, `BiPredicate`.
- **Cùng kiểu vào ra:** `UnaryOperator<T>` (là `Function<T, T>`), `BinaryOperator<T>`.
- **Kiểu nguyên thủy:** `IntPredicate`, `ToLongFunction<T>`, `IntUnaryOperator`... Chúng tồn tại vì generics không nhận `int` ([Generics §5.1](generics.md#51-nhung-gi-erasure-khong-cho-lam)): `Function<Integer, Integer>` phải đóng gói mỗi giá trị thành object, `IntUnaryOperator` thì không.

**Ghép hàm:** các method `default` cho phép nối lambda mà không viết lambda mới.

```java
Function<String, String> clean = String::strip;
Function<String, Integer> lengthAfterClean = clean.andThen(String::length);   // strip rồi length
Predicate<String> blank = String::isBlank;
Predicate<String> hasText = blank.negate();
Predicate<Order> big = o -> o.total() > 1_000_000;
Predicate<Order> urgent = big.and(o -> o.dueInDays() < 2);
```

`f.andThen(g)` là "f trước, g sau"; `f.compose(g)` là "g trước, f sau".

<span id="how-lambda-vs-anonymous-class"></span>

## 4. Bên trong: lambda thành object như thế nào

Lambda không được biên dịch thành một file `.class` riêng như lớp vô danh. Javac làm hai việc:

1. Chuyển thân lambda thành một method `private static` (hoặc instance, nếu dùng `this`) trong chính class đó.
2. Ở chỗ lambda xuất hiện, sinh lệnh **`invokedynamic`**. Lần đầu lệnh đó chạy, JVM gọi [`LambdaMetafactory`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/invoke/LambdaMetafactory.html) để sinh **lúc chạy** một class cài functional interface và gọi sang method ở bước 1. Từ JDK 15, class đó là một *hidden class* ([JEP 371](https://openjdk.org/jeps/371)).

**Lab J16** quan sát kết quả:

```text
identity|noncapturing_same=true|capturing_same=false
class|hidden=true|synthetic=true|name_has_lambda=true
```

- Lambda **không capture** gì (`() -> "x"`) được đánh giá hai lần trả về **cùng một object**: JVM tạo một instance rồi dùng lại.
- Lambda **có capture** (`() -> v`, với `v` là tham số) trả về **object mới** mỗi lần: mỗi object giữ giá trị `v` riêng của nó.

### 4.1 Cái giá cấp phát, và escape analysis

Lab J16 đếm byte cấp phát cho một triệu lần đánh giá, sau warmup:

| Trường hợp | Byte mỗi triệu lần (mặc định) | Với `-XX:-DoEscapeAnalysis` |
|---|---|---|
| Không capture, object thoát ra ngoài (gán vào field) | **0** | 0 |
| Có capture, object thoát ra ngoài | **16.000.000** (16 byte mỗi lần) | 16.000.000 |
| Có capture, chỉ dùng tại chỗ (`capturing(k).getAsInt()`) | **0** | 16.000.000 |

16 byte là một object nhỏ: header 12 byte cộng một `int` 4 byte ([Runtime Data Areas §5.2](../jvm/runtime_data_areas.md#52-mot-object-ton-bao-nhieu-byte)). Dòng cuối là escape analysis ([JIT §3.2](../jvm/jit_compiler.md#32-escape-analysis-object-khong-thoat-thi-khong-can-cap-phat)): khi lambda được tạo và gọi ngay mà không thoát, C2 bỏ hẳn việc tạo object; tắt tối ưu đó thì cấp phát quay lại. Ở vòng đo đầu tiên (chưa warmup), trường hợp cuối vẫn cấp phát khoảng 1,7 MB.

Bài học thực tế: lambda không capture gần như miễn phí; lambda capture trong vòng lặp nóng có thể tốn cấp phát nếu nó được lưu lại (vào list, field, hàng đợi). Đừng tối ưu sớm: chỉ đáng để ý khi profiler cấp phát (JFR, [Performance tuning §2](performance_tuning.md#2-jfr-hop-en-co-san-trong-jdk)) chỉ vào đó.

### 4.2 Đừng dựa vào danh tính của lambda

Đặc tả nói rõ: đánh giá một lambda có thể tạo object mới **hoặc** dùng lại object cũ, nên danh tính của kết quả "không đoán trước được" ([JLS §15.27.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.27.4)). Lab J16 cho thấy cả hai khả năng cùng xảy ra trong một chương trình.

Hậu quả hay gặp:

```java
bus.register(event -> log(event));
bus.unregister(event -> log(event));   // lambda khác, object khác: không gỡ được gì
```

Cần gỡ đăng ký thì giữ tham chiếu: `Consumer<Event> h = this::log; bus.register(h); ... bus.unregister(h);`. Tương tự, không dùng lambda làm khóa của `synchronized` hay phần tử của `Set` dựa trên danh tính.

### 4.3 Lambda khác lớp vô danh ở đâu

| | Lambda | Lớp vô danh |
|---|---|---|
| `this` | Là object của class bao quanh | Là chính object của lớp vô danh |
| Biến cùng tên với biến bên ngoài | Lỗi biên dịch | Được phép, che biến ngoài |
| Class | Sinh lúc chạy (hidden class), không có file `.class` | Một file `Outer$1.class` lúc biên dịch |
| Object mỗi lần đánh giá | Không capture: dùng lại; có capture: mới (lab J16) | Luôn mới |
| Interface có nhiều method trừu tượng, hoặc class trừu tượng | Không được | Được |

<span id="how-closure-effectively-final"></span>

## 5. Capture và "effectively final"

Lambda dùng được biến cục bộ của method bao quanh, với điều kiện biến đó **final hoặc effectively final** (không bị gán lại sau khi khởi tạo). Lab J19, javac 21:

```java
int count = 0;
count++;
return () -> count;
```

```text
EffectivelyFinal.java:7: error: local variables referenced from a lambda expression must be final or effectively final
```

Lý do nằm ở §4: lambda capture **giá trị** của biến lúc tạo, chép vào object của nó, không giữ tham chiếu tới biến. Biến cục bộ sống trên stack của thread gọi và biến mất khi method trả về ([Runtime Data Areas §2](../jvm/runtime_data_areas.md#2-stack-moi-loi-goi-method-la-mot-frame)), trong khi lambda có thể sống lâu hơn và chạy ở thread khác. Nếu cho phép sửa biến, người đọc code sẽ tưởng lambda thấy giá trị mới.

Field của object thì không bị giới hạn này: lambda truy cập field qua `this`, nên luôn thấy giá trị hiện tại.

**Dễ nhầm:** "lách" bằng mảng một phần tử hay `AtomicInteger` biên dịch được, nhưng nếu lambda chạy ở thread khác (trong parallel stream, `CompletableFuture`), bạn vừa tạo dữ liệu dùng chung giữa các thread. Mảng không có bảo đảm nhìn thấy ([Java Memory Model §1](../jvm/java_memory_model.md#1-van-e-mot-thread-ghi-thread-khac-co-thay-khong)); `AtomicInteger` thì có, nhưng thường cách đúng hơn là trả về kết quả thay vì sửa biến bên ngoài.

**Exception kiểm tra trong lambda:** method trong `java.util.function` không khai báo `throws`, nên lambda gọi code ném checked exception không biên dịch được. Cách xử lý ở [Exceptions §9](exceptions.md#9-exception-trong-lambda-va-stream).

<span id="how-currying-partial-application"></span>
<span id="why-tai-sao-dung-lambda-functional-interface"></span>
<span id="when-khi-nao-dung-lambda-khi-nao-dung-anonymous-class"></span>
<span id="real-world-usage-production"></span>
<span id="1-event-handling-spring"></span>
<span id="2-retry-logic-voi-function-composition"></span>
<span id="3-validation-chain"></span>
<span id="4-configuration-voi-consumer"></span>

## 6. Dùng lambda trong code thật

Ba mẫu thường gặp:

```java
// 1. Truyền hành vi thay vì kế thừa: retry chung cho mọi thao tác
static <T> T withRetry(int attempts, Supplier<T> action) {
    if (attempts < 1) throw new IllegalArgumentException("attempts must be >= 1");
    RuntimeException last = null;
    for (int i = 0; i < attempts; i++) {
        try { return action.get(); } catch (RuntimeException e) { last = e; }
    }
    throw last;
}
Order o = withRetry(3, () -> client.fetchOrder(id));

// 2. Tạo giá trị khi cần: java.util.logging chỉ gọi Supplier nếu mức FINE được bật
logger.fine(() -> "state = " + expensiveDump());

// 3. Cấu hình bằng Consumer (build là method của bạn, nhận Consumer<HttpClient.Builder>)
HttpClient client = build(b -> b.connectTimeout(Duration.ofSeconds(2)).followRedirects(HttpClient.Redirect.NORMAL));
```

Áp dụng một phần tham số (*partial application*) cũng chỉ là lambda trả về lambda: `Function<Integer, IntUnaryOperator> plus = a -> b -> a + b;`. Dùng được, nhưng trong code nghiệp vụ Java nó thường khó đọc hơn một method có tên.

Khi nào **không** dùng lambda: thân dài quá vài dòng (đặt thành method có tên rồi dùng method reference), cần trạng thái riêng (dùng class), hoặc cần `this` là chính object đó (lớp vô danh).

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Lambda có kiểu là functional interface, không có kiểu hàm riêng | JLS §9.8, §15.27 | Dùng ngay với API sẵn có (`Runnable`, `Comparator`) mà không đổi hệ thống kiểu | Cần nhiều interface cho từng hình dạng, kể cả biến thể kiểu nguyên thủy (43 interface) |
| Sinh class lúc chạy qua `invokedynamic` + `LambdaMetafactory` | Javadoc của `LambdaMetafactory` mô tả nó là bootstrap method cho lambda | Không có file `.class` cho mỗi lambda; lambda không capture dùng chung một instance (lab J16) | Lần chạy đầu tiên ở mỗi chỗ có lambda tốn thêm bước liên kết |
| Danh tính kết quả không xác định | JLS §15.27.4 | JVM tự do dùng lại hay tạo mới để tối ưu | Không dùng được `==`, `synchronized`, gỡ listener bằng lambda mới |
| Chỉ capture biến effectively final | JLS §15.27.2 | Không có câu hỏi "lambda thấy giá trị nào" | Phải viết lại code muốn cộng dồn vào biến ngoài |

Dòng thứ hai có phần suy luận: lợi ích "không cần file `.class`" là điều quan sát được (lab J16 thấy hidden class), còn chi phí liên kết lần đầu là hệ quả của `invokedynamic`, lab chưa đo.

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Listener không gỡ được, vẫn nhận sự kiện | Gỡ bằng một lambda mới (danh tính khác) | So `==` giữa lambda đăng ký và lambda gỡ |
| "local variables referenced from a lambda expression must be final or effectively final" | Biến bị gán lại sau khi khởi tạo | Đưa giá trị vào biến mới trước lambda, hoặc trả về kết quả |
| `NullPointerException` ngay ở dòng tạo method reference | `obj::method` với `obj` null | Stack trace chỉ vào dòng tạo, không phải dòng gọi |
| Profiler cấp phát chỉ vào class tên `...$$Lambda...` | Lambda capture được lưu lại trong vòng lặp nóng | JFR `jdk.ObjectAllocationSample` (JDK 16 trở lên); đưa lambda ra ngoài vòng lặp nếu giá trị capture không đổi |
| `this` trong lambda không phải thứ bạn nghĩ | `this` là object bao quanh | Dùng lớp vô danh nếu cần `this` riêng |

## 9. Tự giải thích theo Feynman

1. Vì sao `() -> "x"` đánh giá hai lần cho cùng một object, còn `() -> v` thì không?
2. Một lambda capture được tạo một triệu lần trong vòng lặp. Khi nào nó tốn 16 MB, khi nào tốn 0 byte?
3. Vì sao Java bắt biến bị capture phải effectively final, trong khi field thì không?
4. Đồng nghiệp viết `button.removeListener(e -> handle(e))` và thấy listener vẫn chạy. Giải thích và sửa.
5. Một phát biểu sai: "lambda chỉ là cú pháp ngắn của lớp vô danh". Chỉ ra hai điểm khác nhau có hậu quả thật.
6. **Dự đoán (chưa chạy trong lab):** một lambda không dùng biến cục bộ nào nhưng đọc một field của object, `() -> this.count`. Đánh giá nó hai lần có ra cùng một object như `() -> "x"` không? Ghi dự đoán trước khi đọc đáp án.
7. **Đổi một dữ kiện:** chạy trường hợp "có capture, chỉ dùng tại chỗ" của lab J16 với `-Xint` (chỉ thông dịch, không có JIT). Một triệu lần đánh giá cấp phát bao nhiêu byte?

**Sai câu nào thì đọc lại:** câu 1 → §4 · câu 2 → §4.1 · câu 3 → §5 · câu 4 → §4.2 · câu 5 → §4.3 · câu 6 → §4, §5 · câu 7 → §4.1.

??? note "Đáp án"
    1. Lambda không capture không giữ trạng thái nào, nên JVM tạo một instance rồi dùng lại. Lambda capture phải giữ giá trị `v` riêng, nên mỗi lần đánh giá là một object mới (lab J16: `noncapturing_same=true`, `capturing_same=false`).
    2. Tốn 16 MB (16 byte mỗi object) khi object thoát ra ngoài, ví dụ được lưu vào field hay list. Tốn 0 byte khi lambda được tạo rồi gọi ngay tại chỗ, sau warmup, vì escape analysis của C2 bỏ việc tạo object; tắt escape analysis thì lại 16 MB (lab J16).
    3. Lambda chép giá trị biến cục bộ vào object của nó; biến cục bộ nằm trên stack và có thể đã biến mất khi lambda chạy, có khi ở thread khác. Cho phép sửa sẽ khiến người đọc tưởng lambda thấy giá trị mới. Field được truy cập qua `this`, nên lambda luôn đọc giá trị hiện tại của field.
    4. `e -> handle(e)` ở dòng gỡ là một object khác với lambda đã đăng ký, và danh tính của lambda không xác định theo JLS §15.27.4. Giữ tham chiếu: `Consumer<Event> h = this::handle;` dùng cho cả đăng ký lẫn gỡ.
    5. Ví dụ: `this` trong lambda là object bao quanh, trong lớp vô danh là chính nó; lambda không capture được dùng lại, lớp vô danh luôn tạo object mới; lambda không cài được interface nhiều method trừu tượng.
    6. Không. Đọc field nghĩa là lambda dùng `this`, và `this` là một giá trị bị capture như mọi biến khác: mỗi lần đánh giá phải tạo object mới giữ tham chiếu tới object bao quanh. Chỉ lambda không capture gì, kể cả `this`, mới được dùng lại. Đây là suy luận từ cơ chế ở §4; lab J16 chỉ đo lambda capture một tham số.
    7. Khoảng 16.000.000 byte, như khi tắt escape analysis. Bỏ cấp phát là việc của C2; với `-Xint` không có C2, nên mỗi lần đánh giá đều tạo object 16 byte. (Suy luận, chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (có hay không capture, JIT bật hay tắt, object thoát hay không) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r9`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J16,J19
```

- **J16** chạy `LambdaLab` hai lần, mặc định và với `-XX:-DoEscapeAnalysis`, in danh tính, loại class và byte cấp phát theo từng vòng.
- **J19** biên dịch `EffectivelyFinal.java` và kiểm thông báo lỗi ở §5.

Tự thử thêm (chưa chạy trong lab): chạy `java -Djdk.invoke.LambdaMetafactory.dumpProxyClassFiles` hoặc `-Xlog:class+load` với một chương trình có vài lambda để thấy các class được sinh lúc chạy.

!!! note "Java 11 khác gì"
    Cú pháp lambda và `java.util.function` giống nhau. Hidden class có từ JDK 15 ([JEP 371](https://openjdk.org/jeps/371)), và JEP đó nêu `LambdaMetafactory` là một nơi dùng nó; trên JDK 11, class của lambda được sinh bằng cơ chế cũ hơn. Lab J16 chỉ chạy trên JDK 21, nên kết quả "hidden class" và phần đo cấp phát ở §4.1 chưa được kiểm trên 11. `var` cho tham số lambda (`(var x) -> ...`) có từ Java 11 ([JEP 323](https://openjdk.org/jeps/323)). JFR trên JDK 11 chưa có sự kiện `jdk.ObjectAllocationSample` (có từ JDK 16); dùng `jdk.ObjectAllocationInNewTLAB` và `jdk.ObjectAllocationOutsideTLAB`.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Stream API](streams.md): lambda là đối số của mọi thao tác stream; ở đó cái giá boxing lớn hơn nhiều.
- [Exceptions §9](exceptions.md#9-exception-trong-lambda-va-stream): checked exception trong lambda.
- [Concurrency §4](concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo): lambda chạy ở thread khác.
