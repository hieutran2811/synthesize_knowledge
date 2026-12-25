---
title: "Java Memory Model (JMM)"
topic: java
level: advanced
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 chương 17 (JMM không đổi từ JSR-133, Java 5); số đo lab J2 trên HotSpot JDK 21 (Temurin 21.0.13.1+2, 2 CPU)"
source_count: 7
---

# Java Memory Model (JMM)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Runtime Data Areas](runtime_data_areas.md), [JIT](jit_compiler.md) · Học tiếp: [Concurrency](../core/concurrency.md), [Concurrency nâng cao](../core/concurrency_advanced.md).

**Bài này dành cho ai:** người viết code nhiều thread và từng gặp lỗi "chạy trên máy dev thì đúng, lên production thỉnh thoảng sai", hoặc muốn biết chính xác khi nào cần `volatile`, `synchronized`, `Atomic*`.

**Học xong bạn làm được:**

1. Giải thích quan hệ *happens-before* bằng lời của mình, và kể các quy tắc tạo ra nó.
2. Chỉ ra trong một đoạn code đâu là *data race*, và chọn công cụ sửa: `volatile`, khóa, atomic hay công bố an toàn.
3. Phân biệt hai lỗi khác nhau: **không thấy** giá trị mới (visibility) và **mất cập nhật** (atomicity).

Đặc tả: [JLS SE 21 chương 17](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html). Mô hình này có từ Java 5 (JSR-133) và không đổi tới Java 21, nên bài áp dụng cho cả Java 11. Số đo lấy từ lab **J2** (`docs/java/labs/java/JmmLab.java`).

<span id="what-java-memory-model-la-gi"></span>

## 1. Vấn đề: một thread ghi, thread khác có thấy không?

Đoạn code này trông vô hại:

```java
static boolean stop;          // KHÔNG volatile

// thread A
while (!stop) { count++; }

// thread B, 500 ms sau
stop = true;
```

**Lab J2,** JDK 21, 2 CPU: thread B gán `stop = true`, chờ 3 giây, thread A **vẫn chạy**. Lặp ba lần, cả ba lần đều vậy. Cùng đoạn code chạy với `-Xint` (chỉ thông dịch, không JIT): A dừng ngay. Thêm `volatile` vào `stop`: A dừng ngay.

Vì sao? Không có quy tắc nào buộc lần đọc `stop` của A phải thấy lần ghi của B. C2 thấy vòng lặp không tự ghi `stop`, nên được phép **đọc `stop` một lần rồi lặp mãi** ([JIT §3.3](jit_compiler.md#33-cac-toi-uu-khac)). Đó không phải lỗi của JIT: đặc tả cho phép.

<span id="how-reordering-compiler-cpu"></span>
<span id="memory-barriers-fences"></span>
<span id="why-tai-sao-jmm-phuc-tap"></span>

### 1.1 Vì sao ngôn ngữ cho phép điều đó

Để chạy nhanh, cả trình biên dịch lẫn CPU đều sắp xếp lại và cache các thao tác bộ nhớ: giữ giá trị trong thanh ghi, ghi vào store buffer rồi mới đẩy ra bộ nhớ chung, đảo thứ tự hai lệnh không phụ thuộc nhau. Trong **một** thread, kết quả luôn như thể chạy đúng thứ tự (*as-if-serial*). Nhưng thread khác có thể thấy các thao tác đó theo thứ tự khác, hoặc không thấy.

JMM là hợp đồng nói: **chỉ khi có quan hệ happens-before** thì một lần ghi mới chắc chắn được một lần đọc nhìn thấy. Cài đặt bên dưới (memory barrier, fence của CPU) là việc của JVM; người viết Java chỉ cần nghĩ bằng happens-before.

<span id="how-happens-before-hb-relationship"></span>
<span id="happens-before-rules-jsr-133"></span>

## 2. Happens-before: định nghĩa và các quy tắc

**A happens-before B** nghĩa là: mọi thứ A đã ghi đều được B nhìn thấy, và A được coi như xảy ra trước B. Các quy tắc ([JLS §17.4.5](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.4.5)):

| Quy tắc | Ví dụ |
|---|---|
| **Thứ tự chương trình:** trong một thread, lệnh trước happens-before lệnh sau | `x = 1; y = x;` |
| **Khóa:** unlock một monitor happens-before mọi lần lock **cùng monitor** đó về sau | Thoát `synchronized (o)` rồi thread khác vào `synchronized (o)` |
| **volatile:** ghi một biến volatile happens-before mọi lần đọc **cùng biến** đó về sau | `stop = true` (volatile) rồi `while (!stop)` |
| **Khởi động thread:** `t.start()` happens-before mọi việc trong `t` | Dữ liệu chuẩn bị trước `start()` được thread mới thấy |
| **Kết thúc thread:** mọi việc trong `t` happens-before `t.join()` trả về ở thread khác | Đọc kết quả sau `join()` |
| **Bắc cầu:** A hb B và B hb C thì A hb C | Ghi dữ liệu, rồi ghi cờ volatile; bên kia đọc cờ, rồi đọc dữ liệu |

Thư viện `java.util.concurrent` xây trên các quy tắc này và ghi rõ trong javadoc: ví dụ đưa object vào `BlockingQueue` happens-before lấy nó ra ở thread khác ([package `java.util.concurrent`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/package-summary.html)).

**Data race:** hai thread truy cập cùng một biến, ít nhất một bên ghi, và **không có** happens-before giữa chúng. Chương trình có data race có thể thấy giá trị cũ, thấy thứ tự lạ, hay như lab J2, không bao giờ thấy.

Quy tắc bắc cầu là cách dùng thực tế nhất:

```java
int data;                 // thường
volatile boolean ready;   // volatile

// thread A                         // thread B
data = 42;            // (1)        if (ready) {          // (3)
ready = true;         // (2)            use(data);       // (4) chắc chắn thấy 42
                                    }
```

(1) hb (2) theo thứ tự chương trình; (2) hb (3) theo quy tắc volatile; (3) hb (4) theo thứ tự chương trình. Bắc cầu: (1) hb (4). Biến `data` không cần volatile.

<span id="how-visibility-problem"></span>
<span id="how-volatile"></span>
<span id="1-safe-flag-voi-volatile"></span>
<span id="khi-nao-volatile-u"></span>

## 3. `volatile`: đủ cho cờ, không đủ cho đếm

`volatile` cho hai thứ: mọi lần đọc thấy lần ghi gần nhất, và các lần ghi trước nó (trong cùng thread) được nhìn thấy cùng với nó như ví dụ trên. Nó **không** biến một chuỗi thao tác thành nguyên tử.

<span id="volatile-khong-am-bao-atomicity"></span>

**Lab J2,** 4 thread, mỗi thread tăng biến chung 1.000.000 lần (kỳ vọng 4.000.000):

| Cách tăng | Lần 1 | Lần 2 | Lần 3 |
|---|---|---|---|
| `counter++` trên `int` thường | 3.988.993 | 3.986.922 | 3.993.112 |
| Trong method `synchronized` | 4.000.000 | 4.000.000 | 4.000.000 |
| `AtomicInteger.incrementAndGet()` | 4.000.000 | 4.000.000 | 4.000.000 |

`counter++` là ba bước: đọc, cộng, ghi. Hai thread cùng đọc 100, cùng ghi 101: mất một lần tăng. Lab mất khoảng 7.000–13.000 lần mỗi lượt. Đánh dấu `volatile` cũng không cứu được: mỗi bước thấy giá trị mới nhất, nhưng khoảng giữa đọc và ghi vẫn hở.

| Cần | Dùng |
|---|---|
| Một cờ do một thread ghi, nhiều thread đọc | `volatile boolean` |
| Đếm, cộng dồn từ nhiều thread | `AtomicLong`, hoặc `LongAdder` khi rất nhiều thread cùng tăng |
| Đọc rồi ghi phụ thuộc giá trị cũ, nhiều biến cùng lúc | Khóa (`synchronized`, `ReentrantLock`) |

<span id="how-synchronized-monitor-lock"></span>

## 4. `synchronized`: loại trừ lẫn nhau và nhìn thấy

Một khối `synchronized (o)` cho hai bảo đảm cùng lúc: chỉ một thread ở trong khối tại một thời điểm, và mọi thứ thread trước làm trong khối được thread sau nhìn thấy khi vào khối (quy tắc khóa ở §2). **Cả hai phía phải khóa cùng một object.** Ghi trong `synchronized` nhưng đọc ở ngoài thì phía đọc không có bảo đảm gì.

<span id="how-safe-publication"></span>
<span id="5-cach-safe-publication"></span>
<span id="2-publication-voi-atomicreference"></span>

## 5. Công bố an toàn một object

"Công bố" là làm cho thread khác lấy được tham chiếu tới một object. Nếu công bố không có happens-before, thread kia có thể thấy tham chiếu **nhưng thấy field còn giá trị mặc định**, vì việc gán field và việc gán tham chiếu có thể bị đảo thứ tự.

Năm cách công bố an toàn:

1. Khởi tạo trong khối static (`static final Config CONFIG = load();`): JVM bảo đảm khởi tạo class an toàn với thread.
2. Lưu vào field `volatile` hoặc `AtomicReference`.
3. Lưu vào field `final` của một object được công bố đúng (§6).
4. Lưu vào field được khóa bảo vệ, đọc cũng trong khóa đó.
5. Đưa qua một collection an toàn với thread (`ConcurrentHashMap`, `BlockingQueue`).

<span id="how-double-checked-locking-dcl"></span>

### 5.1 Double-checked locking: vì sao cần `volatile`

```java
private static volatile Service instance;     // bỏ volatile là sai
static Service get() {
    Service s = instance;
    if (s == null) {
        synchronized (Service.class) {
            s = instance;
            if (s == null) instance = s = new Service();
        }
    }
    return s;
}
```

Không có `volatile`, lần đọc `instance` đầu tiên (ngoài khóa) không có happens-before với lần ghi: thread khác có thể thấy `instance != null` nhưng các field bên trong `Service` chưa được gán. Đơn giản hơn: dùng holder class (`static class Holder { static final Service I = new Service(); }`) và để cơ chế khởi tạo class lo phần đồng bộ.

<span id="how-final-fields"></span>

## 6. Field `final`

JLS có quy tắc riêng cho field `final` ([JLS §17.5](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.5)): nếu constructor không làm lộ `this` ra ngoài, thì mọi thread thấy tham chiếu tới object sẽ thấy field `final` **đã được gán**, kể cả khi tham chiếu được công bố qua data race. Đây là lý do object bất biến (mọi field `final`, như `String` hay record) dùng chung giữa các thread được mà không cần khóa.

**Dễ nhầm:** bảo đảm chỉ áp cho chính field `final`. `final List<String> items` bảo đảm thấy đúng tham chiếu tới list, không bảo đảm thấy các phần tử được thêm vào list sau đó.

<span id="how-varhandle-java-9"></span>

## 7. VarHandle: kiểm soát mịn hơn

`VarHandle` (Java 9+) cho thao tác nguyên tử và các mức thứ tự nhẹ hơn `volatile` trên field hay phần tử mảng: `compareAndSet`, `getAcquire`/`setRelease`, `getOpaque` ([`VarHandle`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/invoke/VarHandle.html)). Đây là công cụ để viết cấu trúc dữ liệu không khóa; mã ứng dụng hầu như không cần, `Atomic*` và `java.util.concurrent` đã bọc sẵn.

<span id="components-concurrency-primitives-va-jmm"></span>

## 8. Bảng tra: công cụ nào cho bảo đảm gì

| Công cụ | Nhìn thấy | Nguyên tử | Loại trừ lẫn nhau |
|---|---|---|---|
| Biến thường | Không | Đọc/ghi đơn lẻ (trừ `long`/`double` không volatile) | Không |
| `volatile` | Có | Đọc/ghi đơn lẻ | Không |
| `Atomic*` | Có | Thao tác đọc-sửa-ghi của chính nó | Không |
| `synchronized`, `Lock` | Có (cùng khóa) | Cả khối | Có |
| Field `final` (constructor không lộ `this`) | Có, cho chính field | — | — |

Ghi chú hàng đầu: [JLS §17.7](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html#jls-17.7) cho phép ghi một `long` hoặc `double` không volatile thành hai nửa 32-bit; HotSpot 64-bit không làm vậy trong thực tế, nhưng đặc tả không bảo đảm.

<span id="trade-offs"></span>

## 9. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Không bảo đảm nhìn thấy nếu không có happens-before | JLS 17.4: cho phép trình biên dịch và CPU tối ưu | Code đơn luồng chạy nhanh như ngôn ngữ biên dịch; cái giá dồn lên người viết code đa luồng |
| Quy tắc nằm ở mức ngôn ngữ, không theo CPU | JLS: mô hình độc lập phần cứng | Code đúng theo JMM chạy đúng trên x86 lẫn ARM; code "may mắn đúng" trên x86 có thể sai trên ARM |
| Quy tắc riêng cho `final` | JLS 17.5 | Object bất biến dùng chung an toàn mà không cần khóa |

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Sửa |
|---|---|---|
| Thread không dừng khi đã gán cờ | Cờ không `volatile` (lab J2) | `volatile` hoặc `AtomicBoolean` |
| Bộ đếm hụt dưới tải | `++` không nguyên tử (lab J2) | `AtomicLong`, `LongAdder` |
| `NullPointerException` hoặc giá trị 0 lạ trong object vừa tạo | Công bố không an toàn | Một trong năm cách ở §5 |
| Lỗi chỉ xuất hiện trên máy nhiều nhân, ARM, hay sau JIT | Data race | Tìm biến dùng chung không có happens-before |
| Thêm log thì lỗi biến mất | Log đi qua khóa và làm chậm, vô tình tạo happens-before | Đừng tin lần chạy "không lỗi" |

<span id="real-world-usage-production"></span>
<span id="3-custom-readwrite-lock-pattern"></span>
<span id="4-testing-concurrency-tricky"></span>

## 11. Kiểm thử code đa luồng

Test thông thường rất khó bắt data race: lỗi phụ thuộc thời điểm, số nhân, và việc JIT đã chạy chưa (lab J2 chỉ thấy lỗi khi có JIT). Công cụ của OpenJDK cho việc này là [jcstress](https://openjdk.org/projects/code-tools/jcstress/): chạy một đoạn code trên nhiều thread hàng triệu lần và liệt kê mọi kết quả quan sát được. Trong thực tế: ưu tiên dùng cấu trúc có sẵn của `java.util.concurrent` thay vì tự tổng hợp khóa, giữ dữ liệu dùng chung ở dạng bất biến, và review mọi field được nhiều thread chạm tới.

!!! note "Java 11 khác gì"
    Không khác: JMM giữ nguyên từ Java 5. Java 21 thêm virtual thread, nhưng chúng tuân cùng các quy tắc happens-before như platform thread.

## 12. Tự giải thích theo Feynman

1. Vì sao vòng `while (!stop)` ở §1 dừng được khi chạy `-Xint` nhưng không dừng khi có JIT? Kết luận gì về việc "test trên máy dev chạy đúng"?
2. Đánh dấu `counter` là `volatile` có làm bộ đếm 4 thread ra đúng 4.000.000 không?
3. Trong ví dụ `data`/`ready` ở §2, nếu đảo thứ tự hai lệnh của thread A (ghi `ready` trước, `data` sau) thì B có chắc thấy 42 không?
4. Vì sao double-checked locking thiếu `volatile` có thể trả về object "chưa khởi tạo xong"?
5. Một record `Money(long amount, String currency)` được đưa sang thread khác qua một field thường (không volatile). Thread kia có thể thấy `currency == null` không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §3 · câu 3 → §2 · câu 4 → §5.1 · câu 5 → §6.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Không có happens-before giữa lần ghi và các lần đọc, nên JVM được phép không cho A thấy giá trị mới. Trình thông dịch đọc lại biến mỗi vòng nên tình cờ thấy; C2 đọc một lần rồi lặp mãi. Kết luận: một lần chạy đúng không chứng minh code đúng. Tính đúng phải lập luận bằng happens-before.

??? note "Đáp án 2"

    **Không.** `volatile` bảo đảm mỗi lần đọc thấy giá trị mới nhất, nhưng `counter++` vẫn là đọc, cộng, ghi rời nhau; hai thread vẫn có thể ghi đè nhau. Dùng `AtomicInteger`/`LongAdder` hoặc khóa (lab J2: cả hai cho đúng 4.000.000).

??? note "Đáp án 3"

    **Không.** Khi đó lần ghi `data` nằm **sau** lần ghi volatile, nên không còn chuỗi happens-before từ lần ghi `data` tới lần đọc của B. B có thể thấy `ready == true` mà `data` vẫn 0. Quy tắc: ghi dữ liệu trước, ghi cờ volatile sau cùng.

??? note "Đáp án 4"

    Lệnh `instance = new Service()` gồm cấp phát, chạy constructor gán field, rồi gán tham chiếu. Không có `volatile`, việc gán tham chiếu có thể được thread khác thấy **trước** các lần gán field. Thread đó đọc `instance` ngoài khóa, thấy khác `null`, và dùng object có field còn giá trị mặc định.

??? note "Đáp án 5"

    **Không**, nếu constructor không làm lộ `this`. Field của record là `final`, và quy tắc field `final` (JLS 17.5) bảo đảm thread nào thấy tham chiếu cũng thấy field đã gán. Nhưng thread kia có thể **không thấy tham chiếu mới** (vẫn thấy object cũ hoặc `null`), vì bản thân field chứa tham chiếu không volatile.

## 13. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J2
```

## 14. Học tiếp

- [Concurrency](../core/concurrency.md): thread, executor, các công cụ của `java.util.concurrent`.
- [Concurrency nâng cao](../core/concurrency_advanced.md): khóa, atomic, cấu trúc không khóa.
- [Virtual threads](../modern/virtual_threads.md): cùng quy tắc, mô hình thread khác.

<span id="ghi-chu-chu-e-tiep-theo"></span>
