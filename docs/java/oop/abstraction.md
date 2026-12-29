---
title: "Abstraction (Trừu Tượng)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §8.1.1.1, §9.4, §13.5.4, §13.5.7; JDK 21 API (AbstractList, ServiceLoader); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); Spring Boot 4.2 (proxy AOP); số đo lab J29, J30; khung \"Java 11 khác gì\""
source_count: 8
---

# Abstraction (Trừu Tượng)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Inheritance](inheritance.md), [Polymorphism](polymorphism.md) · Học tiếp: [Encapsulation](encapsulation.md), [SOLID](solid.md).

**Bài này dành cho ai:** người đã thấy dự án có `OrderService` và `OrderServiceImpl` cho mọi class, và muốn biết khi nào một interface thật sự giúp ích, khi nào chỉ thêm một file.

**Học xong bạn làm được:**

1. Chọn giữa interface và abstract class cho một tình huống cụ thể, và giải thích bằng những gì mỗi loại cho phép.
2. Thêm method vào một interface đã có người cài đặt mà không làm hỏng họ, và biết cái gì sẽ hỏng nếu làm sai.
3. Nhận ra một abstraction thừa (chỉ có một cài đặt, không ai cần thay) và bỏ nó.

Đặc tả: [JLS SE 21 §9.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.4) (method của interface), [JLS §13.5.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-13.html#jls-13.5.4) và [§13.5.7](https://docs.oracle.com/javase/specs/jls/se21/html/jls-13.html#jls-13.5.7) (thay đổi interface có làm hỏng code đã biên dịch không). Số đo lấy từ lab **J29** (lần chạy `t11-lab-2026-12-26-r18`) và **J30** (lần chạy `t11-lab-2026-12-26-r21`).

<span id="what-abstraction-la-gi"></span>

## 1. Trừu tượng là chọn cái người dùng cần biết

Lái xe chỉ cần vô lăng, chân ga, chân phanh. Bạn không cần biết xe chạy xăng hay điện. Vô lăng là một **hợp đồng**: xoay trái thì xe rẽ trái, ở mọi loại xe.

Trong code, trừu tượng là đặt một hợp đồng giữa **người gọi** và **người cài đặt**:

- Người gọi chỉ phụ thuộc vào hợp đồng (`PaymentGateway.charge(amount)`).
- Người cài đặt tự do thay đổi phần bên trong (gọi ngân hàng A hay ví B), miễn giữ đúng hợp đồng.

Java có hai công cụ cho hợp đồng: **interface** và **abstract class**. Cả hai đều không tạo object trực tiếp được; khác nhau ở chỗ chúng được phép chứa gì.

<span id="how-abstract-class"></span>
<span id="ac-iem-cot-loi"></span>
<span id="template-method-pattern-dung-tu-nhien-voi-abstract-class"></span>

## 2. Abstract class: hợp đồng kèm một phần cài đặt

Một abstract class là một lớp bình thường, chỉ thêm hai điều: không `new` được, và có thể có method `abstract` (không thân) mà lớp con buộc phải cài ([JLS §8.1.1.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.1.1.1)). Vì là lớp, nó có:

- **field instance** (trạng thái chung),
- **constructor** (lớp con gọi qua `super(...)`),
- method ở mọi mức truy cập, kể cả `protected` cho riêng lớp con.

Cách dùng tự nhiên nhất là **Template Method**: lớp cha giữ khung xử lý, lớp con điền các bước.

```java
abstract class HttpCall<T> {
    public final T execute() {                    // final: lớp con không đổi được khung
        for (int attempt = 1; ; attempt++) {
            try { return parse(send()); }
            catch (IOException e) { if (attempt == 3) throw new UncheckedIOException(e); }
        }
    }
    protected abstract String send() throws IOException;   // bước lớp con phải cài
    protected abstract T parse(String body);
}
```

Khung `execute` là `final`: lớp con chỉ điền đúng các bước được mở, nên không phá được logic thử lại. Đây là cách tránh vấn đề lớp cha mong manh ở [Inheritance §7](inheritance.md): lớp cha nói rõ nó gọi method nào của lớp con.

<span id="how-interface"></span>
<span id="evolution-qua-cac-phien-ban-java"></span>

## 3. Interface: hợp đồng thuần, cài được nhiều cái

Interface không có field instance, không có constructor. Một lớp cài được nhiều interface. Những gì một interface được chứa đã tăng dần qua các phiên bản:

| Phiên bản | Thêm gì | Để làm gì |
|---|---|---|
| Java 1.0 | Method abstract, hằng số `static final` | Hợp đồng thuần |
| Java 8 | `default` method, `static` method | Thêm method vào interface đã có người cài mà không bắt họ sửa (ví dụ `Collection.stream()`, `removeIf`) |
| Java 9 | `private` method | Dùng chung code giữa các default method |
| Java 17 | `sealed` interface | Giới hạn ai được cài ([Sealed classes](../modern/sealed_classes.md)) |

<span id="diamond-problem-voi-default-methods"></span>

### 3.1 Thêm method vào interface đã phát hành

Đây là lý do default method tồn tại. **Lab J30** mô phỏng đúng tình huống: `OldPlugin` được biên dịch với `Plugin` phiên bản 1 (chỉ có `name()`). Phiên bản 2 thêm một method abstract `version()` và một default method `describe()`. Ứng dụng được biên dịch với phiên bản 2 và chạy cùng `OldPlugin` cũ, không biên dịch lại:

```text
evolve|name=old|describe=old (default describe)
evolve|version=AbstractMethodError
```

- Default method `describe()` chạy được trên lớp cũ: JVM lấy phần thân từ interface.
- Method abstract `version()` không có ở lớp cũ: JVM nạp lớp bình thường (JLS §13.5.4 nói thêm method abstract "does not break compatibility with pre-existing binaries", tức không lỗi lúc liên kết), nhưng **lúc gọi** thì ném `AbstractMethodError`.

Vậy với interface mà người khác cài đặt (thư viện, plugin), thêm method abstract là thay đổi phá vỡ; thêm default method thì không. Khi hai interface cùng thêm default method trùng chữ ký, lớp cài cả hai sẽ lỗi biên dịch (lab J30, `DefaultDiamond.java`), và với code đã biên dịch thì có thể gặp `IncompatibleClassChangeError` lúc gọi ([JLS §13.5.7](https://docs.oracle.com/javase/specs/jls/se21/html/jls-13.html#jls-13.5.7)). Luật chọn bản nào chạy (lớp thắng interface) nằm ở [Inheritance §6](inheritance.md).

!!! warning "Dễ nhầm"
    "Default method biến interface thành abstract class." Không: interface vẫn không có field instance và constructor, nên default method chỉ làm việc qua các method khác của interface. Nó là công cụ để **tiến hóa** một hợp đồng, không phải chỗ để đặt trạng thái hay logic chính.

<span id="marker-interface-vs-annotation"></span>
<span id="functional-interface"></span>

### 3.2 Marker interface và functional interface

- **Marker interface** không có method nào, chỉ gắn một "nhãn" vào lớp. `Serializable` là ví dụ: `ObjectOutputStream` kiểm nhãn đó lúc chạy. Ưu điểm so với annotation: nhãn là một **kiểu**, dùng được trong chữ ký method. Nhược điểm: không mang tham số. `Serializable` cũng cho thấy giới hạn: `writeObject(Object)` nhận mọi object, nên quên nhãn chỉ lộ ra lúc chạy (xem [Serialization](../core/serialization.md)).
- **Functional interface** có đúng một method abstract (`Runnable`, `Function<T,R>`), nên một lambda có thể đứng thay cho nó. `@FunctionalInterface` nhờ javac kiểm điều kiện "đúng một method". Cơ chế lambda ở [Lambda](../core/lambda.md).

<span id="components-abstract-class-vs-interface-decision-matrix"></span>
<span id="khi-nao-chon-cai-nao"></span>

## 4. Chọn interface hay abstract class

| Câu hỏi | Interface | Abstract class |
|---|---|---|
| Cần trạng thái chung (field) hoặc constructor? | Không có | Có |
| Một lớp cần đóng vai nhiều hợp đồng? | Cài được nhiều | Chỉ kế thừa một |
| Lớp bên ngoài (đã có lớp cha) cần cài? | Được | Không: nó đã có lớp cha |
| Cần khung xử lý cố định, lớp con điền bước? | Khó (default method không giữ được trạng thái) | Tự nhiên (Template Method, §2) |
| Lambda đứng thay được? | Có, nếu là functional interface | Không |

Cách làm phổ biến trong JDK là **dùng cả hai**: một interface làm hợp đồng, và một abstract class "khung" cài sẵn phần lớn method. `List` là interface; `AbstractList` cài sẵn `iterator`, `indexOf`, `equals`, `hashCode`... từ hai method bạn cung cấp là `get(int)` và `size()` ([`AbstractList`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/AbstractList.html)). Người dùng phụ thuộc vào `List`; người cài đặt kế thừa `AbstractList` để đỡ việc, hoặc tự cài `List` từ đầu nếu đã có lớp cha khác.

<span id="compare-abstraction-levels"></span>
<span id="level-1-interface-contract"></span>
<span id="level-2-abstract-base-interface"></span>
<span id="level-3-concrete-implementation"></span>

Ba tầng đó (hợp đồng → khung → cài đặt cụ thể) là hình mẫu chung: `Collection` → `AbstractCollection` → `ArrayList`.

## 5. Abstraction tốn gì lúc chạy

Gọi qua interface hay abstract class là lời gọi ảo, với đủ các quy tắc ở [Polymorphism §4](polymorphism.md). Lab J29:

- Khi chỗ gọi chỉ thấy 1–2 lớp, JIT inline và chi phí gần như bằng gọi trực tiếp (0,6–0,8 ns mỗi lời gọi).
- Khi thấy từ 3 lớp, lời gọi đi qua bảng: khoảng 1,5–1,6 ns. Qua interface chậm hơn qua abstract class khoảng 7–9%.

Chênh lệch này chỉ có nghĩa trong vòng lặp hàng chục triệu lần. Chọn interface hay abstract class theo bảng ở §4, không theo hiệu năng.

<span id="why-tai-sao-can-abstraction"></span>
<span id="when-khi-nao-thiet-ke-abstraction"></span>

## 6. Khi nào **không** nên thêm abstraction

Một interface có giá trị khi có ít nhất một trong các lý do:

1. Có (hoặc chắc chắn sẽ có) **từ hai cài đặt** trở lên: hai cổng thanh toán, bản thật và bản giả lập cho môi trường test.
2. Ranh giới giữa hai đội hoặc hai module: hợp đồng ổn định hơn phần cài đặt.
3. Bạn cần thay phần cài đặt mà không biên dịch lại người gọi (plugin, `ServiceLoader`).

Nếu không có lý do nào, `FooService` + `FooServiceImpl` chỉ thêm một file và một bước nhảy khi đọc code. Hai lý do hay được nêu nhưng thường không còn đúng:

- **"Để mock trong test"**: Mockito tạo mock cho lớp thường (từ Mockito 5, cả lớp `final`, xem [Testing](../core/testing.md)).
- **"Spring cần interface để tạo proxy"**: Spring Boot mặc định tạo proxy bằng lớp con (CGLib); chỉ khi đặt `spring.aop.proxy-target-class=false` thì mới dùng proxy JDK cần interface ([Spring Boot AOP](https://docs.spring.io/spring-boot/reference/features/aop.html)).

Thêm interface sau này rất rẻ (IDE có thao tác "Extract interface"). Gỡ một abstraction sai đã có nhiều người dùng thì đắt.

<span id="trade-offs"></span>

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Interface không có field instance | JLS §9.3 | Cài nhiều interface không gây xung đột trạng thái | Không giữ được dữ liệu chung |
| Default method (Java 8) | JLS §9.4 | Thêm method mà lớp cũ vẫn chạy (lab J30) | Xung đột khi hai interface cùng thêm method trùng chữ ký |
| Method abstract mới không lỗi lúc liên kết | JLS §13.5.4 | Lớp cũ vẫn nạp được | Lỗi chuyển sang lúc gọi: `AbstractMethodError` (lab J30) |
| Abstract class có constructor và trạng thái | JLS §8.1.1.1 | Template Method với khung `final` | Chỉ kế thừa được một lớp |

<span id="real-world-usage-production"></span>
<span id="1-repository-pattern-spring-data"></span>
<span id="2-service-layer-abstract-concrete"></span>
<span id="3-plugin-architecture-voi-interface"></span>
<span id="4-abstract-class-cho-http-client-retry"></span>

Ví dụ thực tế:

- **Spring Data repository:** bạn chỉ viết interface (`interface OrderRepository extends JpaRepository<Order, Long>`); Spring tạo lớp cài đặt lúc chạy. Đây là trường hợp interface có giá trị rõ: phần cài đặt do framework sinh ra ([Spring Data JPA](../data/spring_data_jpa.md)).
- **Plugin qua `ServiceLoader`:** ứng dụng khai báo interface; mỗi plugin là một jar chứa lớp cài đặt và file `META-INF/services/<tên interface>`. [`ServiceLoader`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ServiceLoader.html) đọc file đó và tạo object, nên thêm plugin không phải sửa ứng dụng.
- **HTTP client có thử lại:** abstract class với khung `final` như ở §2.

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `AbstractMethodError` sau khi nâng phiên bản thư viện | Interface thêm method abstract, lớp cài đặt cũ chưa biên dịch lại | Lab J30; biên dịch lại lớp cài đặt, hoặc thư viện nên dùng default method |
| `inherits unrelated defaults` | Hai interface cùng có default method trùng chữ ký | Override và gọi `A.super.m()` ([Inheritance §6](inheritance.md)) |
| `IncompatibleClassChangeError` khi gọi một default method | Hai interface đã biên dịch cùng thêm default trùng chữ ký | JLS §13.5.7; biên dịch lại để javac báo lỗi rõ hơn |
| Mỗi lớp có một interface chỉ một cài đặt | Abstraction "phòng xa" | Đếm số lớp cài; nếu chỉ một và không ai cần thay, gộp lại |
| Lớp con phá logic của lớp cha khi override | Lớp cha không khóa khung xử lý | Đánh dấu khung `final`, chỉ mở các bước `protected abstract` |

## 9. Tự giải thích theo Feynman

1. Dùng ví dụ vô lăng, giải thích "hợp đồng" giữa người gọi và người cài đặt là gì.
2. Kể ba thứ abstract class có mà interface không có, và một thứ interface làm được mà abstract class không làm được.
3. Vì sao Java 8 cần default method? Lấy một method của `Collection` làm ví dụ.
4. Lab J30: lớp `OldPlugin` cũ gặp gì khi gọi `describe()` (default mới) và `version()` (abstract mới)? Vì sao lỗi không xảy ra lúc nạp lớp?
5. Kể hai lý do hay được dùng để thêm interface nhưng không còn đúng với Mockito 5 và Spring Boot.
6. **Dự đoán (chưa chạy trong lab):** trong lab J30, thay vì thêm `version()` abstract, phiên bản 2 thêm `default String version() { return "unknown"; }`. Ứng dụng gọi `version()` trên `OldPlugin` cũ thì ra gì? Còn nếu `OldPlugin` đã có sẵn một method `version()` riêng trả `"1.0"`?
7. **Phát biểu sai:** "nên luôn viết interface trước để code linh hoạt". Sửa lại thành một quy tắc có điều kiện.
8. **Đổi một dữ kiện:** một interface `Shape` chỉ có đúng một lớp cài trong toàn ứng dụng. Gọi `shape.area()` trong vòng lặp nóng tốn khoảng bao nhiêu so với gọi trực tiếp, và vì sao?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2, §4 · câu 3 → §3 · câu 4 → §3.1 · câu 5 → §6 · câu 6 → §3.1 · câu 7 → §6 · câu 8 → §5.

??? note "Đáp án"
    1. Vô lăng hứa "xoay trái thì rẽ trái" ở mọi xe. Người lái (người gọi) chỉ dựa vào lời hứa đó; nhà sản xuất (người cài đặt) đổi động cơ thoải mái miễn giữ lời hứa. Trong code, lời hứa là chữ ký method và mô tả hành vi của interface. (Phép so sánh minh họa, không đo.)
    2. Field instance, constructor, method `protected`/không `public` dùng riêng cho lớp con. Interface thì một lớp cài được nhiều cái, kể cả lớp đã có lớp cha; và functional interface cho lambda đứng thay. (Tóm tắt §2–§4, không đo.)
    3. Để thêm method vào interface đã có hàng nghìn lớp cài mà không bắt họ sửa. `Collection.stream()` và `removeIf` thêm ở Java 8 là default method; nếu là abstract thì mọi lớp `Collection` ngoài JDK phải cài thêm. (Đọc từ Javadoc `Collection`; lab J30 đo riêng ca thêm method abstract và default.)
    4. `describe()` chạy, dùng phần thân trong interface (`old (default describe)`); `version()` ném `AbstractMethodError` (lab J30). JLS §13.5.4 coi việc thêm method abstract là tương thích lúc liên kết, nên JVM chỉ phát hiện thiếu khi thật sự gọi.
    5. "Để mock trong test" (Mockito 5 mock được cả lớp `final`) và "Spring cần interface để tạo proxy" (Spring Boot mặc định dùng proxy CGLib). (Theo tài liệu Mockito 5 và Spring Boot; lab J27 đo việc mock lớp `final`.)
    6. Ra `"unknown"`: lớp cũ không có `version()`, nên default được dùng. Nếu `OldPlugin` đã có `version()` trả `"1.0"` thì ra `"1.0"`: method của lớp thắng default method ([Inheritance §6](inheritance.md), lab J30 `class_method_wins`). (Suy luận từ lab J30 và luật của JLS; lab chưa chạy hai biến thể này.)
    7. "Thêm interface khi có từ hai cài đặt, khi đó là ranh giới giữa các module/đội, hoặc khi cần thay cài đặt mà không biên dịch lại người gọi. Nếu không, viết lớp cụ thể; tách interface sau khi cần." (Lập luận từ §6, không đo.)
    8. Gần như bằng gọi trực tiếp: khi chỉ một lớp cài được nạp, JIT inline nhờ phân tích cây lớp hoặc type profile một lớp (lab J29: khoảng 0,6 ns mỗi lời gọi, dòng 1 lớp). Chi phí chỉ tăng nếu sau này có thêm lớp cài khác được dùng ở cùng chỗ gọi.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (method abstract hay default, lớp cũ có hay không có method trùng tên, một hay nhiều cài đặt) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy:

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J29,J30
```

- **J30** (lần chạy `t11-lab-2026-12-26-r21`) biên dịch `iface_evolution/`: `OldPlugin` với `Plugin` bản 1, rồi `App` với bản 2, và chạy chung; sau đó chạy phần kế thừa và các file `compile_fail/`.
- **J29** (lần chạy `t11-lab-2026-12-26-r18`) đo chi phí gọi qua interface và abstract class.

Tự thử thêm (chưa chạy trong lab): hai biến thể ở câu 6.

!!! note "Java 11 khác gì"
    Java 11 đã có default, static và private method trong interface (Java 8 và 9). Khác biệt: `sealed` interface cần Java 17, và pattern matching trên interface cần Java 16/21 ([Pattern matching](../modern/pattern_matching.md)). Spring Boot 2.x trên Java 11 cũng mặc định dùng proxy CGLib, nên lý do "cần interface cho proxy" đã không đúng từ đó.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Encapsulation](encapsulation.md): giữ hợp đồng không bị phá từ bên trong.
- [SOLID](solid.md): Interface Segregation và Dependency Inversion là hai nguyên lý về hợp đồng.
- [Composition over Inheritance](composition.md): dùng interface để ghép hành vi thay cho kế thừa.
