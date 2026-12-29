---
title: "Polymorphism (Đa Hình)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §8.4.8, §15.12.2–15.12.4; JVMS SE 21 §6.5 (invokevirtual, invokeinterface); HotSpot JDK 21 (Temurin 21.0.13.1+2): vtable/itable, type profile, C2 inlining; số đo lab J29; khung \"Java 11 khác gì\""
source_count: 10
---

# Polymorphism (Đa Hình)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Inheritance](inheritance.md) · Học tiếp: [Abstraction](abstraction.md), [JIT compiler](../jvm/jit_compiler.md).

**Bài này dành cho ai:** người đã viết `List<Shape> shapes` rồi gọi `shape.area()`, nhưng chưa chắc **ai** chọn method nào chạy, chọn **lúc nào**, và việc chọn đó tốn bao nhiêu.

**Học xong bạn làm được:**

1. Đoán đúng method nào chạy trong một lời gọi có overload, field trùng tên, method `static` hoặc `private`.
2. Giải thích một lời gọi `shape.area()` được JVM thực hiện ra sao, và vì sao JIT có thể biến nó thành code không còn lời gọi nào.
3. Biết khi nào chi phí của đa hình đáng để ý (vòng lặp nóng gọi hàng triệu lần) và khi nào không.

Đặc tả: [JLS SE 21 §15.12](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.12) (chọn method khi gọi), [JLS §8.4.8](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.4.8) (kế thừa, override, che giấu), [JVMS §6.5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5) (lệnh `invokevirtual`, `invokeinterface`). Số đo lấy từ lab **J29** (`docs/java/labs/java/DispatchLab.java`), lần chạy `t11-lab-2026-12-26-r18`, container 2 CPU.

<span id="what-polymorphism-la-gi"></span>

## 1. Một lời gọi, nhiều cách chạy

Hình dung nút "Phát" trên điều khiển. Bạn bấm cùng một nút; tivi phát kênh, đầu đĩa phát đĩa, loa phát nhạc. Người bấm không cần biết thiết bị nào đang nghe.

Trong Java, "nút" là một method khai báo ở kiểu cha (`Shape.area()`), "thiết bị" là object thật lúc chạy (`Circle`, `Square`). Code gọi chỉ biết `Shape`:

```java
double total(List<Shape> shapes) {
    double t = 0;
    for (Shape s : shapes) t += s.area();   // chạy area() của Circle, Square... tùy object
    return t;
}
```

Thêm `Triangle` sau này không phải sửa `total`. Đó là giá trị chính của đa hình: **code gọi ổn định khi tập loại thay đổi**.

Java có hai cơ chế mang tên "đa hình", và chúng khác nhau ở **ai quyết định** và **lúc nào**:

| Cơ chế | Ai chọn method | Lúc nào | Dựa vào |
|---|---|---|---|
| Overload (nhiều method cùng tên, khác tham số) | javac | Biên dịch | **Kiểu khai báo** của đối số |
| Override (lớp con định nghĩa lại method của lớp cha) | JVM | Mỗi lần gọi | **Lớp thật** của object nhận lời gọi (receiver) |

Hầu hết các bất ngờ về đa hình đến từ việc nhầm hai cột này.

<span id="how-compile-time-polymorphism-method-overloading"></span>
<span id="inh-nghia"></span>
<span id="quy-tac-overloading-compiler-chon-method-nao"></span>

## 2. Overload: javac chọn từ kiểu khai báo

Với overload, javac nhìn **kiểu khai báo** của từng đối số và chọn một method, rồi ghi cố định method đó vào bytecode. Lúc chạy không có lựa chọn nào nữa.

**Lab J29:**

```java
static String f(Object o) { return "Object"; }
static String f(String s) { return "String"; }
Object o = "x";
f(o);      // ?
f(null);   // ?
```

```text
overload|static_type_object=Object|null_arg=String|int_to_long_or_Integer=long|int_to_Object_or_varargs=Object
```

- `f(o)` chạy bản `Object`, dù `o` thực chất là một `String`. javac chỉ thấy kiểu khai báo `Object`.
- `f(null)` chạy bản `String`: cả hai đều nhận được `null`, javac chọn bản **cụ thể nhất** (`String` là kiểu con của `Object`).

Khi có nhiều ứng viên, javac thử theo ba vòng ([JLS §15.12.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.12.2)) và dừng ở vòng đầu tiên tìm được method:

1. Chỉ cho phép nới kiểu (`int` → `long`), không boxing, không varargs.
2. Cho phép boxing (`int` → `Integer`).
3. Cho phép varargs (`int...`).

Vì vậy với `g(long)` và `g(Integer)`, lời gọi `g(1)` chọn `long` (vòng 1). Với `h(Object)` và `h(int...)`, lời gọi `h(1)` chọn `Object` (vòng 2: boxing `int` → `Integer` → `Object`), không bao giờ tới varargs. Lab J29 in đúng `long` và `Object`.

**Dễ nhầm:** overload **không** đa hình theo object. Một method `log(Object)` và `log(Order)`, gọi với biến khai báo `Object x = order`, luôn chạy `log(Object)`. Muốn hành vi theo lớp thật thì dùng override hoặc pattern matching (§6).

<span id="how-runtime-polymorphism-method-overriding"></span>
<span id="inh-nghia_1"></span>
<span id="dynamic-dispatch-co-che-runtime"></span>

## 3. Override: JVM chọn theo lớp thật của object

Với override, javac chỉ ghi vào bytecode "gọi method `area()` có chữ ký `()D` được khai báo ở `Shape`". Lớp nào cung cấp phần thân được quyết định **mỗi lần chạy lệnh**, theo lớp thật của receiver ([JVMS §6.5 `invokevirtual`](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-6.html#jvms-6.5.invokevirtual)).

### 3.1 Bảng method ảo (vtable)

HotSpot làm việc đó nhanh bằng một bảng cho mỗi lớp:

1. Mỗi lớp có một **vtable**: mảng địa chỉ code của các method có thể override, theo thứ tự cố định.
2. Lớp con chép vtable của lớp cha, rồi **ghi đè ô** của những method nó override, và thêm ô mới cho method mới.
3. Cùng một method luôn nằm ở **cùng số ô** trong mọi lớp của cây kế thừa.

Một lời gọi `s.area()` khi chưa được tối ưu là: đọc con trỏ lớp từ header của object `s`, lấy ô số *k* trong vtable của lớp đó, nhảy tới địa chỉ trong ô. Ba bước, không tìm kiếm theo tên.

Interface phức tạp hơn một chút: một lớp có thể cài nhiều interface, nên vị trí của method interface không cố định giữa các lớp. HotSpot dùng **itable** (bảng theo từng interface mà lớp cài) và phải tìm đúng interface trước khi lấy ô. Lab J29 đo được chênh lệch nhỏ: ở 3–4 lớp (lúc lời gọi thật sự đi qua bảng), qua interface chậm hơn qua abstract class khoảng 7–9% (§4).

### 3.2 Những gì **không** đa hình

Chỉ method instance, không `private`, không `static`, mới được chọn theo receiver. **Lab J29** (`Parent p = new Child()`):

```text
fields|field_via_parent_ref=parent|field_via_child_ref=child|method_via_parent_ref=child
static|who_via_parent_ref=Parent.who|private_called_from_parent=Parent.secret
```

| Thành phần | Qua biến `Parent p` trỏ tới `Child` | Vì sao |
|---|---|---|
| Method instance `getName()` | Bản của `Child` | Override, chọn theo receiver |
| Field `name` | Field của `Parent` | Field không override được; `Child.name` là **field thứ hai** che field cha ([JLS §8.3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.3)) |
| Method `static who()` | `Parent.who` | Method static gắn với kiểu khai báo; lớp con chỉ **che giấu** (hiding), không override |
| Method `private secret()` | `Parent.secret` | Method private không được kế thừa; method cùng tên ở lớp con là method khác |

<span id="toan-bo-quy-tac-overriding"></span>
<span id="static-method-hiding-khac-voi-overriding"></span>

### 3.3 Luật override mà javac kiểm

Một method ở lớp con override method ở lớp cha khi cùng tên, cùng danh sách kiểu tham số (sau erasure). Thêm vào đó ([JLS §8.4.8.3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.4.8.3)):

- Kiểu trả về giống hệt hoặc là kiểu con (covariant return). javac thêm một **bridge method** để code cũ gọi theo kiểu trả về cha vẫn chạy: lab J29 thấy `Child` có 2 method `copy`, một là bridge trả về `Parent`.
- Không được thu hẹp quyền truy cập (`public` → `protected` là lỗi: lab J30, `WeakerAccess.java`).
- Không được ném thêm checked exception rộng hơn.
- Method `final` không override được.

`@Override` không bắt buộc, nhưng biến lỗi gõ nhầm thành lỗi biên dịch: `equals(Money other)` là overload chứ không override `equals(Object)` (lab J30, `OverrideTypo.java`).

!!! warning "Dễ nhầm"
    "Gọi method override trong constructor là an toàn vì object đã được tạo." Không: constructor của lớp cha chạy **trước** khi các field của lớp con được gán giá trị. Lab J29: `Parent()` gọi `init()`, bản override trong `Child` đọc field `items` và thấy `null`, dù khai báo là `List<String> items = new ArrayList<>()`. Sau khi constructor xong, `items` mới là `[]`. Đừng gọi method có thể override từ constructor.

## 4. JIT biến lời gọi ảo thành code thẳng

Ba bước của vtable rẻ, nhưng cái đắt hơn là **mất cơ hội inline**: khi không biết method nào sẽ chạy, JIT không chép được thân method vào chỗ gọi, nên cũng không tối ưu được các bước sau đó (ví dụ loại bỏ cấp phát nhờ escape analysis, xem [JIT compiler](../jvm/jit_compiler.md)).

HotSpot giải quyết bằng cách **quan sát** trước khi biên dịch:

1. Khi chạy ở trình thông dịch và C1, JVM ghi lại tại mỗi chỗ gọi các lớp receiver đã gặp (**type profile**). Mặc định nó nhớ tối đa 2 lớp (`TypeProfileWidth = 2`; lab J29 đọc bằng `-XX:+PrintFlagsFinal` trên JDK 21 và 11 ở lần chạy `r31`).
2. C2 dựa vào profile để chọn:
   - **1 lớp (monomorphic):** inline thân method, kèm một phép kiểm "lớp có đúng là `Square` không"; nếu sai thì quay lại trình thông dịch (deoptimize).
   - **2 lớp (bimorphic):** inline cả hai, kèm hai phép kiểm.
   - **Từ 3 lớp (megamorphic):** gọi qua vtable/itable, không inline. Ngoại lệ: nếu một lớp chiếm từ 90% số lần gọi trở lên (`TypeProfileMajorReceiverPercent = 90`), C2 inline riêng lớp đó và để phần còn lại đi đường gọi ảo.
3. Nếu cả JVM mới chỉ nạp **một** lớp cài interface, phân tích cây lớp (class hierarchy analysis, CHA) cho phép inline mà không cần profile; nạp thêm lớp thứ hai thì code đó bị hủy và biên dịch lại.

**Lab J29** in quyết định inline của chỗ gọi `s.area()` (`-XX:+PrintInlining`) và đo thời gian mỗi lời gọi, trung vị của 3 lần chạy, mỗi lần một JVM mới:

| Số lớp receiver | Quyết định của C2 | ns/lời gọi (interface) | ns/lời gọi (abstract class) |
|---|---|---|---|
| 1 | `Sq::area inline` | 0,66 | 0,60 |
| 2 | `Ci::area inline (hot)` và `Sq::area inline (hot)` | 0,81 | 0,72 |
| 3 | `Shape::area virtual call` | 1,62 | 1,51 |
| 4 | `Shape::area virtual call` | 1,63 | 1,50 |

Đọc bảng này thế nào:

- Bước nhảy nằm giữa **2 và 3 lớp**, đúng chỗ C2 thôi inline. Từ 3 lên 4 lớp gần như không đổi: khi đã gọi ảo thì số lớp không còn quan trọng.
- Chênh lệch tuyệt đối khoảng **1 ns mỗi lời gọi**. Một vòng lặp gọi 100 triệu lần mất thêm khoảng 0,1 giây; một request web gọi vài nghìn lần thì không đo được.
- Thân method ở đây rất nhỏ (một phép nhân). Thân method lớn hơn thì phần trăm chênh lệch nhỏ hơn. Đây là số đo không dùng JMH: tin vào **thứ tự độ lớn và chỗ có bước nhảy**, không tin vào chữ số thập phân.

**Hệ quả thực tế:** viết code đa hình để dễ đọc và dễ mở rộng; chỉ khi profiler chỉ ra một chỗ gọi megamorphic trong vòng lặp nóng thì mới cân nhắc tách vòng lặp theo loại, hoặc dùng `switch` trên sealed type để JIT thấy các nhánh cụ thể.

<span id="how-upcasting-downcasting"></span>
<span id="upcasting-ngam-inh-luon-an-toan"></span>
<span id="downcasting-tuong-minh-co-the-nem-classcastexception"></span>
<span id="instanceof-kiem-tra-truoc-khi-cast"></span>

## 5. Upcast, downcast và `instanceof`

- **Upcast** (`Shape s = new Circle(1)`): luôn an toàn, không cần viết ép kiểu, không tốn gì lúc chạy.
- **Downcast** (`Circle c = (Circle) s`): javac chấp nhận, JVM kiểm lúc chạy (lệnh `checkcast`). Sai lớp thì ném `ClassCastException`.
- **`instanceof`**: hỏi trước khi ép. Từ Java 16 viết gọn bằng pattern ([JEP 394](https://openjdk.org/jeps/394)):

```java
if (s instanceof Circle c && c.r() > 10) { ... }   // c chỉ có giá trị trong nhánh này
```

Một chuỗi `if (x instanceof A) ... else if (x instanceof B) ...` rải khắp code là dấu hiệu nên dùng override hoặc sealed type: thêm loại mới thì không ai nhắc bạn sửa các chuỗi đó.

<span id="components-polymorphism-voi-interface"></span>
<span id="components-sealed-classes-java-17-polymorphism"></span>

## 6. Ba cách đạt đa hình, và khi nào chọn cách nào

| Cách | Thêm **loại** mới | Thêm **thao tác** mới | Trình biên dịch nhắc khi thiếu |
|---|---|---|---|
| Override (method trong mỗi lớp) | Dễ: viết lớp mới | Khó: sửa mọi lớp | Có, nếu method `abstract` |
| `switch` trên sealed type ([Sealed classes](../modern/sealed_classes.md)) | Khó: sửa mọi `switch` | Dễ: viết `switch` mới | Có, `switch` thiếu nhãn là lỗi biên dịch |
| Lambda/strategy (truyền hành vi như giá trị) | Dễ | Tùy | Không |

Hai hàng đầu là hai mặt của cùng một bài toán (thường gọi là "expression problem"): cách nào cũng làm một hướng thay đổi rẻ và hướng kia đắt. Chọn theo hướng bạn dự đoán sẽ thay đổi nhiều hơn.

<span id="real-world-usage-production"></span>
<span id="1-spring-mvc-handler-polymorphism"></span>
<span id="2-strategy-pattern-voi-lambda"></span>
<span id="3-jackson-deserialization-polymorphism"></span>
<span id="4-visitor-pattern-double-dispatch"></span>

Ví dụ thực tế:

- **Strategy bằng lambda:** `Map<PaymentType, Function<Order, Fee>>`. Mỗi lambda là một object cài interface hàm, nên chỗ gọi `fee.apply(order)` cũng là lời gọi interface với đủ các quy tắc ở §4.
- **Framework gọi code của bạn qua interface:** Spring gọi các bean qua interface, servlet container gọi filter qua `Filter.doFilter`. Một chỗ gọi trong framework thường thấy rất nhiều lớp khác nhau, nên thường là megamorphic; đó là lý do tối ưu nằm ở việc giảm số lần gọi, không phải ở từng lời gọi.
- **Đọc JSON vào kiểu đa hình:** thư viện phải biết lớp cụ thể của mỗi object, nên dữ liệu phải mang một trường chỉ loại (xem [Jackson](../core/json_jackson.md)). Dùng tên logic do bạn liệt kê, đừng để dữ liệu đầu vào chọn tên class bất kỳ.
- **Double dispatch (Visitor):** chọn hành vi theo lớp thật của **hai** object. Java chỉ dispatch theo receiver, nên Visitor dùng hai lời gọi ảo liên tiếp. Từ Java 21, `switch` với record pattern trên sealed type thường thay được Visitor.

<span id="why-tai-sao-polymorphism-quan-trong"></span>
<span id="when-khi-nao-dung-loai-nao"></span>
<span id="compare-overloading-vs-overriding"></span>
<span id="trade-offs"></span>

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Overload chọn lúc biên dịch theo kiểu khai báo | JLS §15.12.2 | Không tốn gì lúc chạy; lỗi mơ hồ bị bắt sớm | Bất ngờ khi kiểu khai báo khác lớp thật (§2) |
| Override chọn lúc chạy theo receiver | JVMS §6.5 | Code gọi không đổi khi thêm lớp con | Mỗi lời gọi cần tra bảng nếu JIT không inline được |
| Field, `static`, `private` không đa hình | JLS §8.3, §8.4.8 | Truy cập field và gọi `static` luôn rẻ, đoán trước được | Field trùng tên ở lớp con gây nhầm lẫn (§3.2) |
| Type profile 2 lớp, inline có điều kiện | HotSpot (`TypeProfileWidth`, lab J29) | Code đa hình chạy nhanh như code thẳng khi chỉ có 1–2 lớp | Chỗ gọi thấy nhiều lớp mất inline; thêm lớp lúc chạy có thể gây deoptimize |

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Gọi method nhưng bản của lớp cha chạy | Đây là overload hoặc method `static`/`private`, không phải override | Thêm `@Override`: javac báo lỗi nếu không override gì |
| Field trả giá trị "sai" khi đọc qua biến kiểu cha | Lớp con khai báo field trùng tên (che giấu) | Đổi tên field; truy cập qua getter |
| `NullPointerException` trong method lớp con, gọi từ constructor lớp cha | Field lớp con chưa được khởi tạo (§3.3) | Lab J29; bỏ lời gọi method override khỏi constructor |
| `ClassCastException` | Downcast sai lớp | Dùng `instanceof` pattern; xem lại thiết kế (§5) |
| Một vòng lặp gọi interface chậm bất thường trong profiler | Chỗ gọi megamorphic, không inline được | `-XX:+UnlockDiagnosticVMOptions -XX:+PrintInlining`, tìm `virtual call` (lab J29) |
| Thêm một lớp con làm code cũ chạy chậm đi một chút | Chỗ gọi từ 2 lớp thành 3 lớp, hoặc CHA bị hủy | Như trên; so log JIT trước và sau |

## 9. Tự giải thích theo Feynman

1. Một bạn mới hỏi: "overload và override khác nhau thế nào?". Trả lời bằng đúng hai câu, mỗi câu nói ai chọn và lúc nào.
2. `Object o = "x"; f(o);` với `f(Object)` và `f(String)`. Bản nào chạy, và vì sao javac không "nhìn" giá trị thật?
3. Mô tả ba bước của một lời gọi qua vtable, rồi giải thích vì sao interface cần thêm một bước.
4. Vì sao từ 2 lên 3 lớp receiver thì thời gian mỗi lời gọi tăng gấp đôi, còn từ 3 lên 4 thì không đổi?
5. Field `name` ở cả `Parent` và `Child`. `Parent p = new Child(); p.name` ra gì, và `p.getName()` (đã override) ra gì?
6. **Dự đoán (chưa chạy trong lab):** một chỗ gọi `shape.area()` gặp 4 lớp, nhưng `Square` chiếm 95% số lần gọi. C2 làm gì với chỗ gọi đó, và thời gian mỗi lời gọi gần với dòng nào trong bảng ở §4?
7. **Phát biểu sai:** "đa hình làm code chậm, nên tránh interface trong code hiệu năng cao". Chỉ ra chỗ sai bằng số đo của lab J29.
8. **Đổi một dữ kiện:** chương trình ở §4 với 1 lớp, nhưng sau khi đã chạy nóng thì tạo thêm một object lớp thứ hai và gọi `area()` trên nó. Chuyện gì xảy ra với code C2 đã biên dịch?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §3.1 · câu 4 → §4 · câu 5 → §3.2 · câu 6 → §4 · câu 7 → §4 · câu 8 → §4.

??? note "Đáp án"
    1. Overload: javac chọn lúc biên dịch, dựa vào kiểu khai báo của đối số. Override: JVM chọn mỗi lần gọi, dựa vào lớp thật của object nhận lời gọi.
    2. Bản `Object` (lab J29: `static_type_object=Object`). javac chọn method khi biên dịch, lúc đó chưa có giá trị nào; nó chỉ có kiểu khai báo `Object`.
    3. Đọc con trỏ lớp trong header của object, lấy ô số cố định trong vtable của lớp đó, nhảy tới địa chỉ trong ô. Với interface, vị trí ô không cố định giữa các lớp (mỗi lớp cài các interface khác nhau), nên phải tìm bảng của đúng interface đó trong itable trước rồi mới lấy ô. (Cơ chế HotSpot; ở 3–4 lớp, lab đo lời gọi qua interface chậm hơn qua abstract class khoảng 7–9%.)
    4. C2 inline tối đa 2 lớp theo type profile (`TypeProfileWidth = 2`). Ở 3 lớp, lab J29 thấy `virtual call` thay cho `inline`, thời gian từ 0,81 lên 1,62 ns. Khi đã gọi ảo, số lớp thêm không đổi cách gọi, nên 4 lớp vẫn 1,63 ns. (Đo.)
    5. `p.name` ra `"parent"` vì field được chọn theo kiểu khai báo; `p.getName()` ra `"child"` vì method override được chọn theo lớp thật (lab J29).
    6. Theo `TypeProfileMajorReceiverPercent = 90`, C2 inline riêng `Square` kèm phép kiểm lớp, phần 5% còn lại đi đường gọi ảo. Thời gian trung bình nên gần dòng 1 lớp (khoảng 0,7 ns), cộng thêm một ít cho 5% lời gọi ảo. (Suy luận từ cờ HotSpot; lab chưa chạy ca phân bố lệch.)
    7. Với 1–2 lớp, C2 inline và chênh lệch so với gọi trực tiếp gần như bằng 0. Kể cả megamorphic, lab đo khoảng 1 ns mỗi lời gọi: chỉ đáng kể trong vòng lặp hàng chục triệu lần. Tránh interface vì lý do này là tối ưu sai chỗ.
    8. Code C2 có phép kiểm "lớp có đúng là `Sq` không" (hoặc dựa vào CHA). Lớp mới làm phép kiểm thất bại (hoặc làm CHA không còn đúng), nên JVM deoptimize: bỏ code đã biên dịch, quay về trình thông dịch, thu profile mới rồi biên dịch lại với 2 lớp. Chương trình vẫn đúng, chỉ chậm một lúc. (Suy luận từ cơ chế ở §4; xem `made not entrant` trong `-XX:+PrintCompilation`.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (kiểu khai báo của biến, số lớp receiver, method `static` hay instance) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r18`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J29
```

- Phần đầu in các dòng `overload`, `fields`, `static`, `ctor`, `bridge` ở §2–§3.
- Phần sau chạy `java DispatchLab dispatch K KIND` với K = 1–4, mỗi lần một JVM mới, ba lần lặp; rồi chạy lại với `-XX:+PrintInlining` để lấy quyết định inline.

Tự thử thêm (chưa chạy trong lab): sửa `dispatch` để 95% phần tử là `Sq` và 5% chia đều cho ba lớp còn lại, rồi kiểm dự đoán ở câu 6.

!!! note "Java 11 khác gì"
    Cơ chế overload, override, vtable/itable và type profile giống nhau trên Java 11 (lab J29, lần chạy `r31`, đọc `TypeProfileWidth = 2`, `TypeProfileMajorReceiverPercent = 90` trên cả hai bản). Khác ở cú pháp: pattern trong `instanceof` cần Java 16 ([JEP 394](https://openjdk.org/jeps/394)) và `switch` với pattern cần Java 21 ([JEP 441](https://openjdk.org/jeps/441)); trên Java 11 phải viết `if (s instanceof Circle) { Circle c = (Circle) s; ... }`.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Inheritance](inheritance.md): lớp con phụ thuộc vào cách lớp cha được viết, không chỉ vào điều nó hứa.
- [Abstraction](abstraction.md): interface hay abstract class, và default method.
- [JIT compiler](../jvm/jit_compiler.md): inline, escape analysis, deoptimize.
- [Sealed classes](../modern/sealed_classes.md) và [Pattern matching](../modern/pattern_matching.md): đa hình bằng `switch` có kiểm tra đầy đủ.
