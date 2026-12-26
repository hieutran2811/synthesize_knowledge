---
title: "Design Patterns – Creational (Khởi tạo)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JDK 21 (Temurin 21.0.13.1), JLS SE 21, Java Object Serialization Specification 21; Spring Framework 7.1 (scope bean); số đo lab J46, J35, J9; khung \"Java 11 khác gì\""
source_count: 14
---

# Design Patterns – Creational (Khởi tạo)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Encapsulation](../oop/encapsulation.md), [Serialization](../core/serialization.md) · Học tiếp: [Structural](structural.md), [Patterns với Java hiện đại](patterns_modern_java.md).

**Bài này dành cho ai:** người phải quyết định "tạo object này thế nào" trong code thật: một instance hay nhiều, constructor hay builder, `new` hay factory; và người đọc code cũ đầy singleton tự viết.

**Học xong bạn làm được:**

1. Chọn đúng cách tạo một singleton và biết cách nào bị reflection hay serialization phá.
2. Phân biệt builder, static factory, factory method và abstract factory theo vấn đề mỗi cái giải.
3. Giải thích vì sao `clone()` thường sai và dùng gì thay thế.

Nguồn: [JLS §8.9 (enum)](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.9), [Java Object Serialization: đọc object](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/input.html) (`readResolve`), [Javadoc `Constructor`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/reflect/Constructor.html), [`Integer`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html), [value-based classes](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/doc-files/ValueBased.html), [`Object.clone`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html), [Spring: bean scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html). Số đo lấy từ lab **J46** (`docs/java/labs/java/CreationalLab.java`), lần chạy `t11-lab-2026-12-26-r30`.

<span id="what-creational-patterns-la-gi"></span>

## 1. Vì sao cần pattern cho việc tạo object

`new Order(...)` buộc chặt ba quyết định vào chỗ gọi: **lớp cụ thể nào**, **bao nhiêu instance**, và **truyền tham số theo thứ tự nào**. Nhóm creational gỡ từng quyết định ra:

| Pattern | Gỡ quyết định nào | Một câu |
|---|---|---|
| Singleton | Bao nhiêu instance | Cả ứng dụng dùng chung một object |
| Builder | Truyền tham số thế nào | Đặt từng tham số theo tên, kiểm tra một lần khi `build()` |
| Static factory | Lớp nào, có tạo mới không | Method `of(...)` thay constructor, được phép trả object có sẵn |
| Factory method / Abstract factory | Lớp nào | Lớp con hay một đối tượng factory chọn lớp cụ thể |
| Prototype | Tạo từ đâu | Sao chép một object mẫu |

Trong ứng dụng Spring, container đã làm phần lớn việc này: mỗi bean mặc định là một singleton trong context, và container quyết định lớp cụ thể qua cấu hình. Pattern vẫn cần cho phần code không phải bean (value object, thư viện, cấu hình tĩnh) và để đọc hiểu code cũ.

<span id="1-singleton"></span>
<span id="what"></span>
<span id="how-cac-cach-implement"></span>

## 2. Singleton: năm cách viết, hai cách phá

| Cách | Khởi tạo khi nào | An toàn nhiều thread | Reflection tạo bản thứ hai? | Deserialize tạo bản thứ hai? |
|---|---|---|---|---|
| Field `static final` tạo sẵn | Khi lớp được khởi tạo | Có (JVM khóa quá trình khởi tạo lớp) | Có | Có, nếu `Serializable` |
| Double-checked locking | Lần gọi đầu | Chỉ khi field là `volatile` | Có | Có |
| Holder (lớp lồng `static`) | Lần gọi `get()` đầu | Có | **Có** (lab J46) | **Có** (lab J46) |
| Holder + chặn trong constructor + `readResolve` | Lần gọi đầu | Có | Bị chặn (lab J46) | Không (lab J46) |
| `enum` một phần tử | Khi enum được khởi tạo | Có | **Không thể** (lab J46) | **Không** (lab J46) |

<span id="cach-1-eager-initialization"></span>
<span id="cach-3-initialization-on-demand-holder-best-practice"></span>

**Holder hoạt động thế nào.** JVM chỉ khởi tạo một lớp khi lớp đó được dùng thật sự lần đầu, và việc khởi tạo được JVM khóa ([JLS §12.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html#jls-12.4)). Lab J46 ghi thứ tự sự kiện: gọi một method static khác của lớp ngoài chỉ in `Holder.touch`; lần gọi `get()` đầu tiên mới in `Inner.<clinit>` rồi `Holder()`. Không cần `synchronized` hay `volatile`.

```java
final class Config {
    private Config() { }
    private static class Holder { static final Config INSTANCE = new Config(); } // tạo khi get() chạy lần đầu
    static Config get() { return Holder.INSTANCE; }
}
```

<span id="cach-2-double-checked-locking-dcl"></span>

**Double-checked locking** kiểm tra `instance == null` hai lần, lần hai trong `synchronized`. Thiếu `volatile` thì một thread khác có thể thấy tham chiếu tới object trước khi constructor ghi xong các field của nó: mô hình bộ nhớ không cấm việc sắp xếp lại đó ([JMM](../jvm/java_memory_model.md)). Holder cho cùng kết quả mà không có rủi ro này; hiếm khi có lý do để tự viết DCL.

<span id="cach-4-enum-singleton-effective-java-joshua-bloch"></span>

**Hai cách phá, đo ở lab J46:**

| Tấn công | Holder thường | Holder có chặn | `enum` |
|---|---|---|---|
| `getDeclaredConstructor()` + `setAccessible(true)` + `newInstance()` | Tạo được **bản thứ hai** | Constructor ném `IllegalStateException` | `IllegalArgumentException: Cannot reflectively create enum objects` |
| Ghi ra byte rồi đọc lại (Java serialization) | Object **mới**, khác bản gốc | `readResolve()` trả lại bản gốc | Cùng một object |

Enum được bảo vệ ở hai tầng do ngôn ngữ đặt ra: [JLS §8.9](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.9) cấm tạo instance enum bằng reflection (Javadoc của `Constructor.newInstance` ghi rõ ngoại lệ này), và serialization ghi enum bằng **tên** rồi đọc lại bằng `valueOf` ([đặc tả serialization](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/input.html)). Lớp thường phải tự viết `readResolve()` và tự chặn trong constructor.

<span id="cach-5-spring-singleton-bean-thuc-te-nhat"></span>

**Trong Spring.** Bean mặc định có scope `singleton`: một instance **cho mỗi container**, không phải cho cả JVM ([bean scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html)). Hai context (hai test, hai module) là hai instance. Đó thường là điều bạn muốn: test thay được bean, còn singleton tự viết thì không.

<span id="why"></span>
<span id="when-khi-nao-khong-nen-dung-singleton"></span>
<span id="trade-offs"></span>

!!! warning "Dễ nhầm"
    "Singleton là cách tốt để chia sẻ trạng thái". Singleton giữ trạng thái **toàn cục**: mọi chỗ trong ứng dụng đọc và sửa được, test này để lại dữ liệu cho test sau, và không thay được bằng bản giả. Dùng singleton cho thứ **không có trạng thái thay đổi** (cấu hình đọc một lần, bộ đệm thuần túy), còn lại để container quản lý và truyền vào qua constructor ([Anti-patterns §5](antipatterns.md)).

<span id="2-builder"></span>
<span id="what_1"></span>
<span id="how-builder-pattern"></span>

## 3. Builder: đặt tham số theo tên

Một constructor `new Invoice("C01", "VND", 3, true, null, false)` không cho người đọc biết `true` là gì, và đổi chỗ hai tham số cùng kiểu thì vẫn biên dịch. Builder đặt từng tham số theo tên và kiểm tra **một lần** khi `build()`:

```java
Invoice inv = Invoice.builder()
        .customerId("C01").currency("VND").lines(3).vatIncluded(true)
        .build();                      // kiểm các ràng buộc giữa các field ở đây, rồi tạo object bất biến
```

Lợi ích thật nằm ở chỗ object tạo ra **bất biến** và **luôn hợp lệ**: không có giai đoạn "mới set một nửa" mà thread khác nhìn thấy được.

<span id="how-lombok-builder-production-shortcut"></span>
<span id="how-builder-cho-http-request"></span>
<span id="trade-offs_1"></span>

- **Lombok `@Builder`** sinh builder lúc biên dịch. Nó không tự kiểm tra ràng buộc nào; muốn kiểm thì viết constructor hoặc dùng Bean Validation ([Bean Validation](../core/bean_validation.md)).
- **Record** (JDK 16+) thay được builder khi số field ít và mọi field đều bắt buộc; compact constructor là chỗ kiểm tra ([Records](../modern/records.md), [Patterns với Java hiện đại §4](patterns_modern_java.md)).
- **JDK dùng builder** ở những API nhiều tham số tùy chọn: `HttpClient.newBuilder()`, `HttpRequest.newBuilder()` ([Networking & HTTP §4](../core/networking_http.md)).

Builder có giá: thêm một lớp, thêm một object mỗi lần tạo, và lỗi "quên gọi `.currency(...)`" chỉ lộ lúc chạy, không lúc biên dịch.

<span id="3-factory-method"></span>
<span id="what_2"></span>
<span id="how"></span>
<span id="how-static-factory-method-effective-java-pattern"></span>

## 4. Static factory và factory method

**Static factory** là một method static trả object, thay cho constructor: `List.of(...)`, `Integer.valueOf(...)`, `Optional.empty()`, `Duration.ofSeconds(...)`. So với constructor, nó có tên (nói được ý định) và **không bắt buộc tạo object mới**. Lab J46 đo:

| Biểu thức | Cùng một object? |
|---|---|
| `Integer` 127 và 127 (autoboxing gọi `Integer.valueOf`) | **Có** |
| `Integer` 128 và 128 | **Không** |
| `List.of()` và `List.of()` | Có |
| `Collections.emptyList()` hai lần | Có |
| `Optional.empty()` hai lần | Có |
| `new ArrayList<>()` hai lần | Không (constructor luôn tạo mới) |

[Javadoc `Integer.valueOf`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html) cam kết cache các giá trị từ −128 tới 127. Vì vậy `a == b` giữa hai `Integer` cho kết quả **đúng với số nhỏ và sai với số lớn**: lỗi chỉ lộ khi mã đơn hàng vượt 127. Với `List.of()`, `Optional`... việc trùng object chỉ là cách cài đặt hiện tại: các lớp này là **value-based**, đặc tả cấm dựa vào `==` hay đồng bộ trên chúng ([value-based classes](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/doc-files/ValueBased.html)). So sánh bằng `equals`.

**Factory method** là phiên bản dùng kế thừa: lớp cha khai báo `protected abstract Parser createParser()`, lớp con quyết định lớp cụ thể. Ngày nay hay gặp dưới dạng một interface hàm truyền vào (`Supplier<Parser>`) hơn là lớp con.

<span id="4-abstract-factory"></span>
<span id="what_3"></span>
<span id="how_1"></span>
<span id="real-world-jdbc-drivermanager"></span>

## 5. Abstract factory: một họ object đi cùng nhau

Abstract factory tạo **nhiều loại object có liên quan**, bảo đảm chúng cùng một "họ". JDBC là ví dụ thật: `Connection` là một factory cho `Statement`, `PreparedStatement`, `Blob`... Code chỉ biết interface; driver SQL Server hay PostgreSQL cung cấp cả họ lớp cài đặt. `DriverManager.getConnection(url)` chọn driver theo URL nhờ `ServiceLoader`, nên code không có `new SQLServerConnection(...)` nào ([JDBC](../data/jdbc.md)).

Trong ứng dụng Spring, nhu cầu "đổi cả họ cài đặt theo môi trường" thường được giải bằng cấu hình bean và `@Profile`, không cần tự viết lớp factory.

<span id="5-prototype"></span>
<span id="what_4"></span>
<span id="how_2"></span>
<span id="shallow-vs-deep-clone"></span>

## 6. Prototype và vì sao `clone()` thường sai

Prototype tạo object mới bằng cách sao chép một object mẫu. Java có sẵn `Object.clone()`, nhưng nó **sao chép nông**: field tham chiếu được chép tham chiếu, không chép object được trỏ tới ([Javadoc `Object.clone`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html)). Lab J46:

| Cách sao chép | Hai object dùng chung list `items`? | Thêm `"b"` vào bản sao thì bản gốc thành |
|---|---|---|
| `super.clone()` | **Có** | `[a, b]`: bản gốc bị sửa theo |
| Constructor sao chép `new Order(other)` với `new ArrayList<>(other.items)` | Không | Giữ nguyên `[a]` |

`Cloneable` còn có những điểm khó chịu khác: interface không khai báo method `clone()`, `clone()` bỏ qua constructor (nên bỏ qua kiểm tra trong constructor), và không làm việc được với field `final` cần chép sâu. Thay bằng **constructor sao chép** hoặc **static factory sao chép** (`Order.copyOf(other)`); với record thì tạo record mới từ các thành phần.

<span id="compare-creational-patterns"></span>
<span id="real-world-usage-summary"></span>

## 7. Chọn pattern nào

| Tình huống | Chọn | Ghi chú |
|---|---|---|
| Một service, repository dùng chung | Bean Spring (scope singleton) | Không tự viết singleton |
| Một object toàn JVM, không phải bean | `enum` một phần tử hoặc holder | Enum nếu có `Serializable` hay sợ reflection |
| Object bất biến, ít field, đều bắt buộc | Record hoặc constructor | Kiểm tra trong compact constructor |
| Nhiều tham số tùy chọn | Builder | Kiểm tra ràng buộc ở `build()` |
| Muốn tên rõ nghĩa hoặc trả object có sẵn | Static factory (`of`, `from`, `valueOf`) | Không so sánh kết quả bằng `==` |
| Đổi cả họ cài đặt | Interface + cấu hình bean | Abstract factory tự viết hiếm khi cần |
| Sao chép | Constructor sao chép | Tránh `clone()` |

## 8. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| JVM khóa việc khởi tạo lớp | JLS §12.4 | Holder an toàn mà không cần khóa | Lỗi trong khởi tạo static làm lớp dùng không được nữa ([Errors](../core/errors.md)) |
| Enum không tạo được bằng reflection | JLS §8.9 | Singleton enum không bị nhân bản | Enum không có lớp con, không khởi tạo lười theo từng phần |
| Serialization tạo object không qua constructor | Đặc tả serialization | Đọc được object mà không cần constructor không tham số | Phá singleton nếu thiếu `readResolve` (lab J46) |
| `Integer.valueOf` cache −128..127 | Javadoc `Integer` | Đỡ cấp phát cho số nhỏ ([Structural §6](structural.md)) | `==` đúng với số nhỏ, sai với số lớn (lab J46) |
| `clone()` sao chép nông | Javadoc `Object.clone` | Nhanh, không cần biết cấu trúc lớp | Bản sao và bản gốc dùng chung trạng thái (lab J46) |

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 9. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Hai instance của một "singleton" | Reflection (framework, thư viện test) hoặc deserialize | Lab J46; chuyển sang `enum` hoặc thêm chặn + `readResolve` |
| So sánh mã đơn hàng đúng với số nhỏ, sai với số lớn | `==` giữa hai `Integer` | Lab J46 (127 có, 128 không); dùng `equals` |
| Sửa bản sao làm bản gốc đổi theo | `clone()` sao chép nông | Lab J46; dùng constructor sao chép |
| Test chạy riêng thì đúng, chạy chung thì sai | Singleton giữ trạng thái giữa các test | Chạy test đổi thứ tự; chuyển sang bean |
| `NullPointerException` ngẫu nhiên khi đọc singleton tự viết | DCL thiếu `volatile` | Đọc code; thay bằng holder |
| Object "nửa vời", thiếu field bắt buộc | Setter thay cho builder hay constructor | Chuyển sang builder có kiểm tra ở `build()` |

## 10. Tự giải thích theo Feynman

1. Vì sao holder không cần `synchronized` mà vẫn an toàn nhiều thread? Dùng thứ tự log của lab J46 để giải thích "lười".
2. Kể hai cách tạo bản thứ hai của một singleton holder thường. `enum` chặn từng cách bằng cơ chế nào?
3. Builder giải vấn đề gì mà constructor không giải được? Cái giá của nó là gì?
4. Vì sao `Integer a = 128, b = 128; a == b` là `false` còn với 127 lại là `true`?
5. `clone()` sai ở đâu, và bạn thay bằng gì?
6. **Dự đoán (chưa chạy trong lab):** chạy JVM với `-XX:AutoBoxCacheMax=1000` rồi so `Integer` 128 với 128 bằng `==`. Kết quả gì, và vì sao vẫn không nên dựa vào nó?
7. **Phát biểu sai:** "Bean Spring scope singleton là một instance duy nhất trong JVM". Sửa lại.
8. **Đổi một dữ kiện:** trong lab J46, lớp `Guarded` bỏ method `readResolve()` nhưng vẫn giữ kiểm tra trong constructor. Đọc lại object đã serialize thì có ném `IllegalStateException` không?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §6 · câu 6 → §4 · câu 7 → §2 · câu 8 → §2, §6.

??? note "Đáp án"
    1. JVM chỉ khởi tạo lớp `Holder` khi `get()` đọc `Holder.INSTANCE` lần đầu, và tự khóa quá trình khởi tạo lớp (JLS §12.4). Lab J46: gọi method khác của lớp ngoài chỉ in `Holder.touch`; lần `get()` đầu mới in `Inner.<clinit>` và `Holder()`.
    2. Reflection (`setAccessible` rồi `newInstance`) và deserialize (lab J46: cả hai đều tạo object mới). Enum: JLS §8.9 cấm tạo bằng reflection (`IllegalArgumentException: Cannot reflectively create enum objects`), và serialization đọc enum bằng tên nên trả về đúng hằng có sẵn.
    3. Đặt tham số theo tên thay vì theo vị trí, cho phép tham số tùy chọn, và kiểm tra ràng buộc một lần rồi tạo object bất biến. Giá: thêm một lớp, thêm cấp phát, và lỗi quên đặt field bắt buộc chỉ lộ lúc chạy.
    4. Autoboxing gọi `Integer.valueOf`, vốn trả object có sẵn trong cache cho −128..127 (Javadoc). 127 lấy cùng object; 128 tạo hai object khác nhau (lab J46). `==` so sánh tham chiếu.
    5. `clone()` chép nông nên bản sao dùng chung các object con (lab J46: list `items` dùng chung, bản gốc thành `[a, b]`), lại bỏ qua constructor. Thay bằng constructor sao chép hoặc static factory sao chép.
    6. `==` giữa hai 128 thành `true`, vì cache được nới tới 1000. Javadoc chỉ cam kết −128..127, cờ này là của HotSpot, và code chạy ở môi trường khác cấu hình sẽ sai trở lại. (Suy luận từ Javadoc `Integer` và tên cờ; lab J46 chỉ chạy cấu hình mặc định.)
    7. Một instance cho mỗi container (`ApplicationContext`). Hai context, ví dụ hai cấu hình test, là hai instance; còn một singleton `static` thì một cho mỗi class loader.
    8. Không ném. Deserialize không gọi constructor của lớp `Serializable`, nên kiểm tra trong constructor không chạy; kết quả là một object thứ hai, giống holder thường ở lab J46. (Suy luận từ cách serialization dựng object không qua constructor, đã đo ở [Serialization](../core/serialization.md); lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện (holder hay enum, `==` hay `equals`, `clone()` hay constructor sao chép) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 11. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r30`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J46
```

`CreationalLab` ghi log từ constructor và khối khởi tạo static để thấy thứ tự khởi tạo, thử tạo bản thứ hai bằng reflection và bằng serialization cho ba loại singleton, rồi so tham chiếu của các object trả về từ static factory.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8.

!!! note "Java 11 khác gì"
    Mọi cơ chế ở bài này (khởi tạo lớp, enum, serialization, cache của `Integer.valueOf`, `clone()`) giống nhau trên Java 11; lab J46 chạy trên JDK 21. Khác biệt duy nhất đáng kể: record không có trên Java 11 (cần JDK 16), nên dòng "record thay builder" ở §3 và §7 không áp dụng; dự án Java 11 thường dùng Lombok `@Value` + `@Builder` hoặc constructor.

## 12. Học tiếp

- [Structural](structural.md): proxy, decorator và flyweight.
- [Patterns với Java hiện đại](patterns_modern_java.md): record, sealed type và lambda thay đổi các pattern cũ thế nào.
- [Anti-patterns](antipatterns.md): khi singleton và service locator gây hại.
- [Serialization](../core/serialization.md): vì sao deserialize tạo object mà không qua constructor.
