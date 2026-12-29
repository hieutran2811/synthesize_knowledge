---
title: "Nested & Inner Classes (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §8.1.3, §15.9.2; JEP 181 (nestmates, Java 11); JDK-8271623, JDK-8277965 (javac 18); Java Object Serialization Specification SE 21; javac 11 (Temurin 11.0.33.1+1) và javac 21 (Temurin 21.0.13.1+2); số đo lab J33; khung \"Java 11 khác gì\""
source_count: 11
---

# Nested & Inner Classes (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Encapsulation](../oop/encapsulation.md) · Học tiếp: [Lambda](lambda.md), [Enums](enums.md).

**Bài này dành cho ai:** người đã viết `new Runnable() { ... }` hay một lớp `Builder` bên trong lớp khác, và muốn biết vì sao một object nhỏ có thể giữ cả một object lớn khác không cho GC thu hồi.

**Học xong bạn làm được:**

1. Nói đúng javac sinh gì cho từng loại lớp lồng: file `.class` nào, field ẩn nào.
2. Tìm và sửa lỗi rò bộ nhớ do lớp lồng giữ object bên ngoài, và biết javac 21 khác javac 11 ở điểm này.
3. Chọn đúng giữa static nested class, inner class, lớp vô danh và lambda.

Đặc tả: [JLS SE 21 §8.1.3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.1.3) (inner class và object bao ngoài), [JEP 181](https://openjdk.org/jeps/181) (nestmates). Thay đổi javac: [JDK-8271623](https://bugs.openjdk.org/browse/JDK-8271623) (bỏ field object bao ngoài khi không dùng, JDK 18) và [JDK-8277965](https://bugs.openjdk.org/browse/JDK-8277965) (ảnh hưởng tới serialization). Số đo lấy từ lab **J33** (`docs/java/labs/java11/InnerLeakLab.java` và `nest/NestAccess.java`), lần chạy `t11-lab-2026-12-26-r23`.

<span id="what-nested-class-la-gi"></span>
<span id="how-4-loai-chi-tiet"></span>
<span id="1-static-nested-class"></span>
<span id="2-member-inner-class-non-static"></span>
<span id="3-local-inner-class"></span>
<span id="4-anonymous-inner-class"></span>

## 1. Bốn loại lớp lồng

```java
class Outer {
    static class StaticNested { }                         // 1. không gắn với object Outer nào
    class Inner { }                                       // 2. mỗi object Inner gắn với một object Outer
    void method() {
        class Local { }                                   // 3. chỉ dùng trong method này
        Runnable r = new Runnable() { public void run() { } };   // 4. vô danh: khai báo và tạo cùng lúc
    }
}
```

| Loại | Cần object `Outer` để tạo? | Đọc được field instance của `Outer`? | Ví dụ trong JDK |
|---|---|---|---|
| Static nested | Không | Không (chỉ field `static`) | `HashMap.Node`, các `Builder` |
| Inner (member) | Có: `outer.new Inner()` | Có | Iterator `Itr` bên trong `ArrayList` |
| Local | Có, nếu khai báo trong method instance | Có, cộng biến local "effectively final" | Hiếm dùng |
| Anonymous | Như local | Như local | Listener, callback trước Java 8 |

Ba loại sau gọi chung là **inner class**: object của chúng có thể gắn với một object bao ngoài.

<span id="how-co-che-hoat-ong-compiler-bytecode"></span>
<span id="synthetic-field-this0"></span>
<span id="capture-bien-local-tai-sao-phai-effectively-final"></span>

## 2. JVM không biết "lớp lồng": javac dịch thành lớp thường

JVM chỉ biết các lớp riêng lẻ. javac biến mỗi lớp lồng thành một file `.class` riêng (`Outer$Inner.class`, `Outer$1.class` cho lớp vô danh đầu tiên) và thêm những thứ cần để giả lập "lồng nhau":

1. **Tham chiếu tới object bao ngoài:** một field ẩn tên `this$0`, được gán từ một tham số ẩn của constructor. Khi code của `Inner` viết `counter`, javac dịch thành `this$0.counter`.
2. **Biến local bị bắt:** lớp local/vô danh dùng biến local `name` của method thì javac **sao chép** giá trị vào một field ẩn `val$name` lúc tạo object.

Vì là **bản sao**, Java yêu cầu biến đó là `final` hoặc "effectively final" (không gán lại sau khi khởi tạo). Nếu cho gán lại, bản sao trong object và biến gốc sẽ khác nhau mà không ai biết. javac báo lỗi khi vi phạm (lab J19, `EffectivelyFinal.java`).

**Lab J33** in các field ẩn bằng reflection (đánh dấu `synthetic`), biên dịch bằng javac 21:

```text
fields|UsesOuter=[this$0(synthetic)]|IgnoresOuter=[]|SerializableIgnores=[this$0(synthetic)]|StaticNested=[]|anonymous_ignoring=[]|anonymous_capturing=[val$name(synthetic)]
```

<span id="how-memory-leak-kinh-ien-tu-inner-class"></span>

## 3. Lớp lồng giữ object bao ngoài: rò bộ nhớ

Field `this$0` là một tham chiếu mạnh. Chừng nào object inner còn sống, object bao ngoài không bị GC thu hồi, kể cả khi không còn ai khác dùng nó.

**Lab J33** tạo object `Outer` chứa mảng 64 MB, tạo một object lồng từ nó, bỏ mọi tham chiếu tới `Outer`, gọi GC, rồi kiểm `Outer` còn hay đã bị thu hồi (qua `WeakReference`), trong khi object lồng vẫn đang được dùng. Cùng một mã nguồn, biên dịch theo ba cách:

| Object lồng được giữ lại | javac 11 | javac 21 | javac 21 `--release 11` |
|---|---|---|---|
| Inner class **có** dùng field của `Outer` | Giữ `Outer` | Giữ `Outer` | Giữ `Outer` |
| Inner class **không** dùng gì của `Outer` | **Giữ `Outer`** | Thu hồi được | **Giữ `Outer`** |
| Inner class không dùng `Outer`, nhưng `implements Serializable` | Giữ `Outer` | **Giữ `Outer`** | Giữ `Outer` |
| Lớp vô danh không dùng gì của `Outer` | **Giữ `Outer`** | Thu hồi được | **Giữ `Outer`** |
| Static nested class | Thu hồi được | Thu hồi được | Thu hồi được |
| Lambda không dùng `this` | Thu hồi được | Thu hồi được | Thu hồi được |
| Lambda có dùng field của `Outer` | Giữ `Outer` | Giữ `Outer` | Giữ `Outer` |

Javac 11 thêm `this$0` vào **mọi** inner class trong ngữ cảnh instance, kể cả khi không dùng: lab J33 thấy `IgnoresOuter=[this$0(synthetic)]`. Từ JDK 18, javac bỏ field này khi inner class không dùng tới object bao ngoài ([JDK-8271623](https://bugs.openjdk.org/browse/JDK-8271623)), **trừ** lớp serializable: lab J33 thấy lớp `SerializableIgnores` (không khai báo `serialVersionUID`) vẫn có `this$0` trên javac 21 và vẫn giữ `Outer`. Lý do nằm ở [JDK-8277965](https://bugs.openjdk.org/browse/JDK-8277965): bỏ field ẩn làm thay đổi dạng tuần tự hóa của lớp.

Cột thứ ba cho thấy điều quyết định là **phiên bản đích** khi biên dịch, không phải phiên bản javac: javac 21 với `--release 11` vẫn thêm `this$0` thừa và vẫn giữ `Outer`, giống hệt javac 11. Lần chạy `r31` đo thêm ngưỡng: `--release 17` vẫn có `this$0` và vẫn giữ `Outer`; `--release 18` thì không. Mã nguồn javac khớp với kết quả đó (`Target.optimizeOuterThis()` chỉ bật từ đích 18). Lớp `Serializable` giữ `this$0` ngay cả khi khai báo `serialVersionUID` (lab J33, r31: lớp `SerialWithUid` có cả `serialVersionUID` lẫn `this$0`), vì javac giữ field cho mọi lớp serializable.

Rò bộ nhớ kiểu này hay gặp ở đâu:

- Một listener vô danh đăng ký vào một bộ phát sự kiện sống suốt đời ứng dụng (một singleton, một `static` registry): listener giữ object bao ngoài, kể cả khi object đó đã "đóng".
- Một tác vụ inner class gửi vào thread pool hoặc scheduler, chạy lâu hơn object tạo ra nó.
- Một object inner được cache trong một `static Map`.

!!! warning "Dễ nhầm"
    "Lớp vô danh của tôi không dùng field nào của lớp ngoài, nên không giữ nó." Chỉ đúng khi biên dịch cho đích 18 trở lên (lab J33: javac 21 mặc định và `--release 18`). **Sai** với code biên dịch bằng javac 11, **sai** cả với javac 21 khi dùng `--release 11` hay `--release 17` (lab J33, r31), và sai với lớp `Serializable` ở mọi cấu hình đã đo, kể cả khi có `serialVersionUID`. Thư viện cũ trong classpath vẫn mang `this$0`. Cách chắc chắn: dùng static nested class hoặc lambda.

<span id="truy-cap-private-bridgesynthetic-accessor-truoc-java-11"></span>

## 4. Truy cập `private` giữa các lớp lồng: từ `access$000` tới nestmates

Theo ngôn ngữ, inner class đọc được field `private` của lớp bao ngoài. Nhưng với JVM đó là hai lớp khác nhau, và trước Java 11 JVM không cho lớp này đọc `private` của lớp kia. javac lách bằng cách sinh method `static` package-private tên `access$000` trong lớp bao ngoài, để inner class gọi qua.

Java 11 ([JEP 181](https://openjdk.org/jeps/181)) thêm khái niệm **nest**: lớp ngoài cùng ghi danh sách thành viên (`NestMembers`), mỗi thành viên ghi lớp chủ (`NestHost`), và JVM cho phép truy cập `private` trong cùng một nest. **Lab J33** biên dịch cùng một lớp (inner class đọc field `private secret`) theo hai cách:

```text
access|release8=1|release21=0
NestMembers:
  NestAccess$Inner
```

Với `--release 8`, javac sinh 1 method `access$`; với javac 21 mặc định thì không có method nào, thay vào đó là thuộc tính `NestMembers`. Lợi ích: không còn method phụ "lộ" ra ở mức package, ít method hơn trong lớp, và reflection trên field `private` giữa các thành viên của cùng nest cũng chạy.

<span id="compare-anonymous-class-vs-lambda"></span>

## 5. Lớp vô danh và lambda khác nhau ở đâu

| | Lớp vô danh | Lambda |
|---|---|---|
| File `.class` lúc biên dịch | Có, mỗi chỗ khai báo một file (`Outer$1.class`) | Không: lab J33 chỉ thấy `InnerLeakLab$1..3` của ba lớp vô danh, không có file nào cho lambda |
| Lớp tạo ra khi nào | Lúc biên dịch | Lúc chạy, lần đầu gọi tới (`invokedynamic` và `LambdaMetafactory`, xem [Lambda](lambda.md)) |
| `this` bên trong | Chính object vô danh (lab: `in_anonymous=InnerLeakLab$3`) | Object bao ngoài (lab: `in_lambda=InnerLeakLab`) |
| Giữ object bao ngoài | Theo §3 (javac 11 luôn giữ) | Chỉ khi thân lambda dùng `this` hoặc field instance |
| Cài được | Mọi interface và lớp trừu tượng, nhiều method | Chỉ functional interface (một method abstract) |
| Có field riêng | Có | Không |

Từ Java 8, với functional interface, hãy dùng lambda hoặc method reference. Lớp vô danh chỉ còn hợp lý khi cần nhiều method, cần trạng thái riêng, hoặc cần kế thừa một lớp trừu tượng.

<span id="compare-so-sanh-4-loai"></span>
<span id="when-khi-nao-dung-loai-nao"></span>
<span id="trade-offs"></span>

## 6. Chọn loại nào

Quy tắc mặc định: **bắt đầu bằng static nested class**. Chỉ bỏ `static` khi object lồng thật sự cần đọc trạng thái của một object bao ngoài cụ thể.

| Cần | Chọn | Vì sao |
|---|---|---|
| Lớp phụ trợ chỉ lớp này dùng (Builder, node của cấu trúc dữ liệu, DTO nội bộ) | Static nested | Không giữ object bao ngoài, không field ẩn |
| Object gắn với trạng thái của một object bao ngoài (iterator duyệt chính list đó) | Inner class | Cần `this$0` thật |
| Một hành vi nhỏ truyền đi (callback, comparator) | Lambda | Gọn; chỉ giữ `this` khi dùng |
| Callback có nhiều method hoặc có trạng thái riêng | Lớp vô danh, hoặc lớp được đặt tên | Lambda không làm được |

<span id="real-world-usage"></span>
<span id="iterator-vi-du-kinh-ien-cua-member-inner-class"></span>
<span id="builder-static-nested-class"></span>
<span id="anonymous-callbacklistener-legacy-framework"></span>

Ba ví dụ thực tế:

- **Iterator là inner class:** iterator của `ArrayList` phải đọc mảng và bộ đếm sửa đổi (`modCount`) của **chính list đó** để phát hiện sửa đổi trong lúc duyệt ([Collections internals](collections_internals.md)). Đây là lý do chính đáng để dùng inner class.
- **Builder là static nested:** `Order.builder()...build()`. Builder không cần object `Order` nào tồn tại trước nó.
- **Listener vô danh trong framework cũ:** mẫu `button.addActionListener(new ActionListener() { ... })`. Thay bằng lambda khi có thể, và luôn hủy đăng ký khi object bao ngoài kết thúc vòng đời.

**Serialization:** đặc tả serialization của Java ghi rằng tuần tự hóa inner class "is strongly discouraged", vì field ẩn kéo theo tuần tự hóa cả object bao ngoài, và tên, dạng của field ẩn phụ thuộc trình biên dịch ([Java Object Serialization Specification](https://docs.oracle.com/en/java/javase/21/docs/specs/serialization/serial-arch.html)). Lab J33 là ví dụ cụ thể: cùng một lớp, javac 11 và 21 cho bộ field khác nhau.

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Lớp lồng dịch thành lớp riêng | JLS §8.1.3, JVMS | JVM không phải biết khái niệm mới | Field và method ẩn; tên lớp `$` trong stack trace |
| Bắt biến local bằng cách sao chép | JLS §8.1.3, §15.27.2 | Object lồng sống lâu hơn method vẫn có giá trị | Biến phải effectively final |
| Nestmates thay `access$000` | JEP 181 (Java 11) | Không còn method phụ lộ ra; truy cập `private` trực tiếp | Lớp biên dịch cho Java 8 vẫn mang `access$` |
| Bỏ `this$0` khi không dùng | JDK-8271623 (javac 18) | Hết rò bộ nhớ do field thừa (lab J33) | Lớp serializable được loại trừ (JDK-8277965); biên dịch với `--release 11` vẫn có field (lab J33) |

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Heap dump: object lớn được giữ bởi một `Outer$1` hay `Outer$Inner` | Field `this$0` của object lồng còn sống | Trong heap dump, theo đường giữ (path to GC roots) tới field `this$0`; lab J33 |
| Rò bộ nhớ chỉ xảy ra với bản build cũ, một thư viện cũ, hoặc bản build nhắm Java 11 | Lớp đó biên dịch bằng javac cũ hoặc với `--release` cũ nên có `this$0` thừa | `javap -p 'Outer$1.class'` tìm `this$0` |
| "local variables referenced from an inner class must be final or effectively final" | Gán lại biến bị bắt | Lab J19; tạo biến `final` mới trước khi bắt |
| Stack trace có `access$000` | Lớp biên dịch với target Java 8 | Biên dịch với `--release 11` trở lên |
| `this.toString()` trong callback in ra tên lạ `Outer$2` | Đang ở trong lớp vô danh, `this` là object vô danh | Lab J33; dùng `Outer.this` hoặc lambda |

## 9. Tự giải thích theo Feynman

1. JVM không có khái niệm "lớp lồng". Vậy làm sao một inner class đọc được field của object bao ngoài?
2. Vì sao biến local bị lớp vô danh dùng phải effectively final? Trả lời bằng chữ "bản sao".
3. Lab J33: cùng mã nguồn `IgnoresOuter`, vì sao bản javac 11 giữ `Outer` 64 MB còn bản javac 21 thì không?
4. Trước Java 11, inner class đọc field `private` của lớp ngoài bằng cách nào? Java 11 thay bằng gì?
5. Kể ba khác biệt giữa lớp vô danh và lambda, mỗi khác biệt kèm một kết quả lab J33.
6. **Dự đoán (chưa chạy trong lab):** một lớp vô danh được tạo bên trong một method `static` của `InnerLeakLab`, biên dịch bằng javac 11. Lớp đó có `this$0` không, và có giữ object `InnerLeakLab` nào không?
7. **Phát biểu sai:** "lambda luôn giữ object bao ngoài vì nó được tạo trong method instance". Sửa lại bằng hai dòng của bảng ở §3.
8. **Đổi một dữ kiện:** đổi `class IgnoresOuter` trong lab J33 thành `record IgnoresOuter()` lồng trong `InnerLeakLab`, rồi biên dịch bằng javac 21 với `--release 17` (đích vẫn thêm `this$0` cho inner class thường). Record đó có `this$0` không, và có giữ object bao ngoài không?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §5 · câu 6 → §3 · câu 7 → §3, §5 · câu 8 → §3.

??? note "Đáp án"
    1. javac thêm vào inner class một field ẩn `this$0` trỏ tới object bao ngoài, gán qua một tham số ẩn của constructor, và dịch `counter` thành `this$0.counter` (lab J33: `UsesOuter=[this$0(synthetic)]`).
    2. Object lồng nhận một **bản sao** giá trị vào field `val$name` lúc được tạo. Nếu biến gốc được gán lại sau đó, bản sao và biến gốc khác nhau mà không ai biết; nên Java cấm gán lại.
    3. javac 11 luôn thêm `this$0` cho inner class trong ngữ cảnh instance; javac 21 biên dịch cho đích 21 bỏ field này khi lớp không dùng object bao ngoài (JDK-8271623, có từ javac 18). Không có `this$0` thì không còn tham chiếu nào tới `Outer`, nên GC thu hồi được (lab J33: javac 11 `retained`, javac 21 `collected`).
    4. Trước Java 11: javac sinh method `static` package-private `access$000` trong lớp ngoài để inner class gọi (lab J33: `release8=1`). Java 11: nestmates, JVM cho truy cập `private` trong cùng nest, ghi bằng `NestHost`/`NestMembers` (lab: `release21=0`).
    5. File `.class`: lớp vô danh có (`InnerLeakLab$1..3`), lambda không. `this`: lớp vô danh là chính nó (`InnerLeakLab$3`), lambda là object ngoài (`InnerLeakLab`). Giữ object ngoài: lambda không dùng `this` thì không giữ (`collected`) trên cả javac 11 và 21, lớp vô danh trên javac 11 thì giữ.
    6. Không có `this$0` và không giữ object nào, kể cả với javac 11: trong ngữ cảnh `static` không có object bao ngoài nào để giữ, nên lớp vô danh không có "immediately enclosing instance" ([JLS §15.9.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.9.2)). Tối ưu của javac 18+ chỉ liên quan tới ngữ cảnh instance. (Suy luận từ JLS; lab J33 chỉ đo lớp vô danh trong method instance.)
    7. Lab J33: lambda không dùng `this` được thu hồi (`lambda_ignoring=collected`); lambda dùng field của `Outer` thì giữ (`lambda_using=retained`). Lambda chỉ bắt `this` khi thân nó cần.
    8. Không có `this$0` và không giữ object bao ngoài, dù `--release 17` vẫn thêm `this$0` cho inner class thường (lab J33, r31): record lồng luôn ngầm là `static` ([JLS §8.10](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.10)), nên không có object bao ngoài để giữ. (Suy luận từ JLS; lab chưa chạy biến thể record.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (javac 11 hay 21, có dùng field ngoài không, serializable hay không, lambda hay lớp vô danh) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r23`, phần `--release 17`, `--release 18` và `SerialWithUid` ở `r31`; lần `r22` có một kiểm tra viết theo dự đoán sai về `--release 11`, được giữ lại làm bằng chứng):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J33
```

- `java11/InnerLeakLab.java` được biên dịch và chạy trên JDK 11 và JDK 21; mỗi lần in field ẩn, `this` trong lambda/lớp vô danh, và kết quả giữ/thu hồi của từng loại object lồng.
- `nest/NestAccess.java` được biên dịch với `--release 8` và mặc định trên JDK 21, rồi đếm method `access$` và đọc thuộc tính `NestMembers`.

Tự thử thêm (chưa chạy trong lab): câu 6.

!!! note "Java 11 khác gì"
    Java 11 đã có nestmates ([JEP 181](https://openjdk.org/jeps/181)), nên javac 11 cũng không sinh `access$000`. Khác biệt đo được nằm ở `this$0`: khi đích biên dịch dưới 18 (javac 11, **hoặc** javac 21 với `--release 11` hay `--release 17`), mọi inner class và lớp vô danh trong ngữ cảnh instance đều có `this$0`, kể cả khi không dùng (lab J33, r23 và r31). Vì vậy dự án còn phải chạy trên JVM 11 không hưởng được tối ưu này, dù build bằng JDK mới: hãy dùng static nested class hoặc lambda ở những chỗ object lồng sống lâu.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Lambda](lambda.md): `invokedynamic`, lambda không bắt biến dùng chung một object.
- [Enums](enums.md): thân riêng của từng hằng là lớp vô danh.
- [GC](../jvm/gc.md) và [Errors](errors.md): đọc heap dump để tìm đường giữ object.
