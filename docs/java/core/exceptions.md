---
title: "Exception Handling (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 chương 11 và §14.20; javadoc Throwable SE 21; số đo lab J6 trên HotSpot JDK 21 (Temurin 21.0.13.1+2); khung \"Java 11 khác gì\""
source_count: 7
---

# Exception Handling (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Runtime Data Areas §6](../jvm/runtime_data_areas.md#6-oc-stack-trace) · Học tiếp: [Errors](errors.md), [Logging](logging.md).

**Bài này dành cho ai:** người viết service Java và muốn exception thực sự giúp được lúc sự cố: biết ném gì, bắt ở đâu, bọc thế nào, và không làm mất nguyên nhân gốc hay tài nguyên.

**Học xong bạn làm được:**

1. Phân biệt checked và unchecked exception, và quyết định dùng loại nào cho một lỗi cụ thể.
2. Viết `try-with-resources` đúng, đọc được suppressed exception và chuỗi `Caused by`.
3. Biết exception tốn bao nhiêu và phần nào tốn, để không dùng nó làm luồng điều khiển thông thường.

Đặc tả: [JLS SE 21 chương 11](https://docs.oracle.com/javase/specs/jls/se21/html/jls-11.html). Số đo lấy từ lab **J6** (`docs/java/labs/java/ExceptionLab.java`, Temurin 21.0.13.1+2).

<span id="what-exception-handling-la-gi"></span>

## 1. Exception là gì, và khi nào dùng

Exception là cách một method nói "tôi không làm được việc đã hứa" mà không phải trả mã lỗi qua giá trị trả về. Khi ném, JVM bỏ dần các frame trên stack cho tới khi gặp `catch` phù hợp ([Runtime Data Areas §2](../jvm/runtime_data_areas.md#2-stack-moi-loi-goi-method-la-mot-frame)).

Quy tắc dùng: exception cho **tình huống bất thường**, không cho luồng nghiệp vụ dự kiến. "Không tìm thấy khách hàng theo ID người dùng gõ vào" thường là kết quả bình thường (trả `Optional`); "không kết nối được database" là bất thường (exception).

<span id="how-exception-hierarchy"></span>

## 2. Cây kế thừa

```text
Throwable
├── Error                      lỗi của JVM hoặc môi trường: OutOfMemoryError, StackOverflowError
│                              → thường không bắt (trừ để log rồi thoát)
└── Exception                  checked: compiler buộc khai báo hoặc bắt (IOException, SQLException)
    └── RuntimeException       unchecked: lỗi lập trình hoặc lỗi không cứu được tại chỗ
                               (NullPointerException, IllegalArgumentException, IllegalStateException)
```

<span id="how-checked-vs-unchecked"></span>
<span id="checked-exception-ngoai-le-uoc-compiler-kiem-tra"></span>
<span id="unchecked-exception-ngoai-le-khong-bi-compiler-bat-buoc-xu-ly-runtimeexception"></span>
<span id="when-checked-hay-unchecked"></span>

## 3. Checked hay unchecked

Theo [JLS §11.1.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-11.html#jls-11.1.1), *checked exception* là mọi lớp con của `Throwable` trừ `RuntimeException`, `Error` và các lớp con của chúng; compiler buộc method khai báo `throws` hoặc bắt chúng.

| | Checked | Unchecked |
|---|---|---|
| Compiler kiểm tra | Có | Không |
| Ý nghĩa | Phía gọi **có thể làm gì đó** khi lỗi (thử lại, dùng nguồn khác) | Lỗi lập trình, hoặc phía gọi gần nhất không cứu được |
| Ví dụ | `FileNotFoundException` khi người dùng chọn file | `IllegalArgumentException` khi tham số sai |
| Nhược điểm | Lan `throws` qua mọi tầng; không dùng được trong lambda của Stream | Dễ quên xử lý |

Thực tế ở tầng ứng dụng (Spring, service web): phần lớn lỗi được ném dạng unchecked và xử lý tập trung ở rìa (handler trả HTTP 4xx/5xx). Checked có giá trị khi phía gọi trực tiếp thực sự có lựa chọn khác.

<span id="how-try-catch-finally"></span>
<span id="5-finally-va-return"></span>

## 4. `try`, `catch`, `finally`

`finally` luôn chạy, dù khối `try` kết thúc bình thường, `return` hay ném exception. Hai cái bẫy:

```java
int f() {
    try { throw new IllegalStateException("x"); }
    finally { return 1; }          // nuốt mất exception: f() trả 1, không ai biết đã có lỗi
}
```

- `return` (hoặc `throw`) trong `finally` **thay thế** kết quả của `try`, kể cả exception đang bay ([JLS §14.20.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.20.2)). Không bao giờ `return` trong `finally`.
- Exception ném ra từ `finally` (ví dụ `close()` lỗi) cũng thay thế exception gốc. Đó là lý do có `try-with-resources`.

<span id="how-multi-catch-java-7"></span>

**Multi-catch** (`catch (IOException | SQLException e)`) gộp các nhánh xử lý giống nhau; biến `e` là `final` ngầm định.

<span id="how-try-with-resources-java-7"></span>
<span id="compare-finally-vs-try-with-resources"></span>
<span id="suppressed-exceptions-ngoai-le-bi-inh-kem"></span>

## 5. `try-with-resources` và suppressed exception

```java
try (Connection c = ds.getConnection();
     PreparedStatement ps = c.prepareStatement(sql)) {
    ...
}   // đóng ps rồi mới đóng c, theo thứ tự NGƯỢC với lúc mở
```

Theo [JLS §14.20.3](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.20.3), tài nguyên (mọi `AutoCloseable`) được đóng tự động theo thứ tự ngược lúc khai báo, kể cả khi khối ném exception. Nếu khối ném exception A **và** `close()` ném exception B, thì A được ném ra, còn B được gắn vào A dưới dạng **suppressed**, đọc bằng `A.getSuppressed()` ([`Throwable`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Throwable.html)). Trong stack trace, B hiện ở mục `Suppressed:`.

| | `finally` tự viết | `try-with-resources` |
|---|---|---|
| Đóng nhiều tài nguyên | Phải lồng nhau, dễ quên | Tự đóng theo thứ tự ngược |
| `close()` lỗi khi khối đã lỗi | Lỗi của `close()` **che** lỗi gốc | Lỗi gốc giữ nguyên, lỗi `close()` thành suppressed |

<span id="how-exception-chaining-wrapping"></span>

## 6. Bọc exception mà không mất nguyên nhân

Khi chuyển lỗi qua ranh giới tầng (DAO → service), bọc lại bằng exception có ý nghĩa ở tầng trên **và truyền nguyên nhân**:

```java
try { return jdbc.query(...); }
catch (SQLException e) {
    throw new OrderRepositoryException("load order " + id, e);   // e thành "Caused by:"
}
```

Mất tham số `e` là mất stack trace gốc: log chỉ còn "load order 42" mà không biết vì sao. Khi đọc log, nguyên nhân thật thường ở khối `Caused by:` **cuối cùng** ([Runtime Data Areas §6](../jvm/runtime_data_areas.md#6-oc-stack-trace)).

<span id="how-custom-exception-best-practices"></span>

## 7. Exception tự định nghĩa

- Đặt tên theo **chuyện gì đã sai** (`InsufficientStockException`), không theo nơi xảy ra.
- Mang dữ liệu cần để xử lý hoặc chẩn đoán (mã sản phẩm, số lượng yêu cầu, số lượng còn), không chỉ một chuỗi.
- Có constructor nhận `cause`.
- Không tạo một lớp cho mỗi lỗi nhỏ; một lớp với mã lỗi thường đủ cho rìa HTTP.

## 8. Exception tốn bao nhiêu

Phần đắt nhất của một exception là **chụp stack trace** (`fillInStackTrace`), không phải lệnh `throw`. **Lab J6,** ném rồi bắt từ độ sâu 50 frame, 200.000 lần mỗi kiểu, ba lần đo:

| Kiểu exception | ns mỗi lần (3 lần đo) |
|---|---|
| `RuntimeException` thường (có stack trace) | 2.331 / 2.265 / 2.263 |
| Exception tạo với `writableStackTrace = false` | 839 / 868 / 895 |

Chụp stack trace làm mỗi lần ném đắt khoảng **2,6 lần** ở độ sâu này; số frame càng nhiều càng đắt. Constructor `Throwable(String, Throwable, boolean enableSuppression, boolean writableStackTrace)` cho phép tắt việc chụp ([`Throwable`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Throwable.html)); chỉ đáng làm cho exception dùng ở đường nóng mà bạn chắc không cần stack trace.

Bài học thực tế: vài micro giây mỗi lần là không đáng kể cho lỗi thật, nhưng **đáng kể** khi exception thành luồng điều khiển (parse số bằng cách bắt `NumberFormatException` cho mỗi dòng của file triệu dòng, kiểm tra tồn tại bằng cách bắt exception).

**JVM tự tối ưu một số exception:** khi cùng một chỗ ném `NullPointerException` hay `ArithmeticException` đủ nhiều lần, HotSpot ném exception dựng sẵn **không có stack trace** (`OmitStackTraceInFastThrow`). Lab J6: 142.658 trên 200.000 lần NPE không có stack trace; lần đầu không có stack trace là lần thứ 3.073 (run r1 in chỉ số đếm từ 0: `first_empty_at=3072`); sau đó phần lớn (không phải tất cả) lần ném không có stack trace ([Runtime Data Areas §6](../jvm/runtime_data_areas.md#6-oc-stack-trace)).

<span id="how-exception-trong-lambda-stream"></span>

## 9. Exception trong lambda và Stream

`Function`, `Consumer` không khai báo `throws`, nên lambda trong Stream không ném được checked exception. Ba cách, theo thứ tự nên dùng:

1. Tách việc có thể lỗi ra khỏi Stream (vòng `for` thường khi cần xử lý lỗi từng phần tử).
2. Bọc thành unchecked **kèm nguyên nhân** (`UncheckedIOException` có sẵn cho `IOException`).
3. Trả kết quả kiểu "thành công hoặc lỗi" cho từng phần tử, rồi xử lý sau.

<span id="components-anti-patterns"></span>
<span id="1-exception-swallowing-nuot-exception"></span>
<span id="2-pokemon-exception-catch-em-all"></span>
<span id="3-return-null-thay-vi-throw"></span>
<span id="4-log-va-re-throw-double-logging"></span>

## 10. Anti-pattern

| Anti-pattern | Hậu quả | Thay bằng |
|---|---|---|
| `catch (Exception e) {}` (nuốt) | Lỗi biến mất, dữ liệu sai lặng lẽ | Xử lý thật, hoặc ném tiếp |
| `catch (Exception e)` cho mọi thứ | Bắt cả lỗi lập trình (NPE) lẫn `InterruptedException` | Bắt đúng kiểu cần xử lý |
| `return null` thay vì ném | NPE ở chỗ khác, xa nguyên nhân | `Optional` cho "không có", exception cho lỗi |
| Log rồi ném lại ở mọi tầng | Một lỗi in ra năm lần trong log | Log **một lần**, ở nơi xử lý cuối cùng |
| `return` trong `finally` | Nuốt exception (§4) | Không bao giờ làm |
| Bắt `InterruptedException` rồi bỏ qua | Mất yêu cầu dừng thread | Gọi lại `Thread.currentThread().interrupt()` ([Concurrency §2.1](concurrency.md#21-vong-oi-cua-thread)) |

<span id="trade-offs"></span>

## 11. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Có checked exception | JLS §11: compiler bảo đảm lỗi có thể xảy ra được xử lý hoặc khai báo | Hợp với lỗi phía gọi có thể phản ứng; gây lan `throws` khi lạm dụng |
| Suppressed exception (Java 7) | Javadoc `Throwable`: giữ exception từ việc đóng tài nguyên mà không mất exception chính | Sửa đúng lỗi kinh điển của `finally` |
| Stack trace chụp lúc tạo | Javadoc `Throwable.fillInStackTrace` | Có thông tin chẩn đoán đầy đủ, đổi lại chi phí (lab J6) |

<span id="real-world-usage-production"></span>
<span id="1-global-exception-handler-spring"></span>
<span id="2-resilient-service-voi-retry"></span>

## 12. Trong production

- **Xử lý tập trung ở rìa:** một handler chung (trong Spring là `@RestControllerAdvice`) đổi exception thành phản hồi HTTP và log đúng một lần, kèm mã tương quan của request.
- **Phân loại để retry:** chỉ thử lại lỗi tạm thời (timeout, mất kết nối, deadlock của database) và chỉ khi thao tác **lặp lại được an toàn**; không thử lại lỗi dữ liệu (`IllegalArgumentException`).
- **Đọc log đúng cách:** tìm lần xuất hiện **đầu tiên** của một lỗi (stack trace đầy đủ, trước khi `OmitStackTraceInFastThrow` tác động), và đọc khối `Caused by:` cuối cùng.

!!! note "Java 11 khác gì"
    Cơ chế exception giống nhau. Khác biệt dễ thấy nhất là *helpful NullPointerExceptions* ([JEP 358](https://openjdk.org/jeps/358)). Lab J0 (run r7) đo trong container: JDK 21 có `ShowCodeDetailsInExceptionMessages = true` và in `Cannot invoke "String.length()" because "<local1>" is null`; JDK 11 chỉ in `java.lang.NullPointerException`, phải suy từ số dòng. Tên biến hiện thành `<local1>` khi class được biên dịch không kèm bảng tên biến cục bộ (`javac` không có `-g`); build có thông tin debug thì thấy tên thật.

## 13. Tự giải thích theo Feynman

1. Một method `finally { return 0; }` và khối `try` ném `IllegalStateException`. Phía gọi nhận được gì?
2. Khối `try-with-resources` ném `SQLException` A, rồi `close()` ném B. Exception nào bay ra, B ở đâu?
3. Vì sao bọc `throw new ServiceException("failed")` mà không truyền `e` là sai?
4. Code parse một file CSV 10 triệu dòng, mỗi dòng lỗi định dạng thì bắt `NumberFormatException`. File có 30% dòng lỗi và chạy rất chậm. Vì sao?
5. Log production có hàng nghìn dòng `java.lang.NullPointerException` không kèm stack trace. Giải thích và cách tìm chỗ lỗi.

**Sai câu nào thì đọc lại:** câu 1 → §4 · câu 2 → §5 · câu 3 → §6 · câu 4 → §8 · câu 5 → §8, §12.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Nhận **0**, không có exception nào. `return` trong `finally` thay thế mọi kết quả của `try`, kể cả exception đang bay (JLS §14.20.2). Lỗi biến mất hoàn toàn.

??? note "Đáp án 2"

    **A** bay ra. B được gắn vào A dưới dạng suppressed, đọc bằng `A.getSuppressed()`, và hiện ở mục `Suppressed:` trong stack trace (JLS §14.20.3).

??? note "Đáp án 3"

    Mất nguyên nhân: stack trace gốc (tên bảng, lỗi SQL, dòng code thật) không còn, log chỉ có "failed". Luôn truyền `e` làm `cause`, để log có khối `Caused by:`.

??? note "Đáp án 4"

    3 triệu lần tạo exception, mỗi lần chụp stack trace (lab J6: khoảng 2,3 µs ở độ sâu 50 frame, còn tùy độ sâu thật), cộng chi phí unwind. Exception đang được dùng làm luồng điều khiển cho một tình huống **dự kiến**. Kiểm tra định dạng trước khi parse (regex, `Character.isDigit`), hoặc dùng API trả kết quả thay vì ném.

??? note "Đáp án 5"

    `OmitStackTraceInFastThrow`: sau khi chỗ ném đã nóng, HotSpot ném NPE dựng sẵn không có stack trace (lab J6: lần đầu ở lần thứ 3.073, sau đó phần lớn các lần ném). Tìm lần xuất hiện đầu tiên trong log (còn stack trace đầy đủ), hoặc tạm chạy với `-XX:-OmitStackTraceInFastThrow`.

## 14. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J6
```

## 15. Học tiếp

- [Errors](errors.md): `Error` và các lỗi của JVM.
- [Logging](logging.md): log exception một lần, đủ ngữ cảnh.
- [Concurrency](concurrency.md): `InterruptedException` và dừng thread đúng cách.

<span id="ghi-chu-chu-e-lien-quan"></span>
