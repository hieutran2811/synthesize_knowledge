---
title: "Java Error – Deep Dive"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §12.4.2, §14.10; javadoc OutOfMemoryError, StackOverflowError, LinkageError SE 21; mã nguồn HotSpot tag jdk-21.0.13+9 (gc_globals.hpp, g1CollectedHeap.cpp, heapRegionBounds.hpp); HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J25 (run r14; r17 thêm kích thước vùng G1, phép đối chứng `-Xint`, tác vụ định kỳ), J24 (run r12), J6; khung \"Java 11 khác gì\""
source_count: 11
---

# Java Error – Deep Dive

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Exceptions](exceptions.md), [JVM: các vùng nhớ](../jvm/runtime_data_areas.md) · Học tiếp: [GC](../jvm/gc.md), [Performance tuning](performance_tuning.md).

**Bài này dành cho ai:** người đã gặp `OutOfMemoryError`, `StackOverflowError`, `NoClassDefFoundError` trong log production và cần biết: lỗi này nói vùng nhớ hay bước nào hỏng, JVM còn chạy được không, và nên cấu hình để lần sau có đủ bằng chứng.

**Học xong bạn làm được:**

1. Đọc thông báo của `OutOfMemoryError` và biết nó chỉ vào vùng nhớ nào.
2. Biết JVM làm gì sau một `Error`, và cấu hình để service không chạy tiếp ở trạng thái "nửa sống nửa chết".
3. Lần ra nguyên nhân thật của `NoClassDefFoundError` và `NoSuchMethodError`.
4. Biết khi nào được bắt `Error`, và chỗ nào lỗi bị nuốt mà không ai thấy.

Đặc tả: javadoc [`Error`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Error.html), [`OutOfMemoryError`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/OutOfMemoryError.html), [`LinkageError`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/LinkageError.html); [JLS SE 21 chương 12](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html) (khởi tạo class) và [chương 14](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html) (`assert`). Số đo lấy từ lab **J25** (`docs/java/labs/java/ErrorLab.java` và `docs/java/labs/linkage/`), lần chạy `t11-lab-2026-12-25-r14`, container 2 CPU, 2 GB.

<span id="what-error-la-gi"></span>
<span id="how-error-hierarchy-chi-tiet"></span>
<span id="why-tai-sao-phan-biet-error-va-exception"></span>
<span id="compare-error-vs-exception"></span>

## 1. `Error` khác `Exception` ở đâu

Cả hai đều là `Throwable` ([Exceptions §2](exceptions.md#2-cay-ke-thua)). Khác nhau ở **ai có lỗi** và **chữa được không**:

| | `Exception` | `Error` |
|---|---|---|
| Nghĩa | Điều kiện mà chương trình có thể lường trước và xử lý (file không có, mạng đứt, dữ liệu sai) | JVM hoặc môi trường không thể tiếp tục bình thường (hết bộ nhớ, class hỏng, stack đầy) |
| Code ứng dụng có nên bắt? | Có, ở đúng chỗ xử lý được | Gần như không; chỉ ở tầng ngoài cùng để ghi log rồi dừng |
| Ví dụ | `IOException`, `IllegalArgumentException` | `OutOfMemoryError`, `StackOverflowError`, `NoClassDefFoundError` |

Ba họ `Error` hay gặp:

- **`VirtualMachineError`:** JVM hết tài nguyên (`OutOfMemoryError`, `StackOverflowError`).
- **`LinkageError`:** class không nạp, không liên kết hay không khởi tạo được (`NoClassDefFoundError`, `NoSuchMethodError`, `ExceptionInInitializerError`).
- **`AssertionError`:** một điều kiện `assert` hay một assertion của test sai.

Tách `Error` khỏi `Exception` để `catch (Exception e)`, cách bắt lỗi rộng phổ biến nhất, **không** vô tình nuốt mất các tình trạng mà JVM không thể tự phục hồi.

<span id="how-outofmemoryerror-chi-tiet-nhat"></span>

## 2. `OutOfMemoryError`: mỗi thông báo là một vùng nhớ khác nhau

`OutOfMemoryError` không phải một lỗi; nó là một nhóm lỗi, phân biệt bằng **thông báo**. Lab J25 gây ra từng loại trong JDK 21:

<span id="1-java-heap-space"></span>
<span id="2-metaspace-java-8"></span>
<span id="4-unable-to-create-native-thread"></span>
<span id="5-direct-buffer-memory"></span>

| Thông báo (lab J25, J24) | Vùng nhớ | Cách lab gây ra | Thường do |
|---|---|---|---|
| `Java heap space` | Heap | Giữ mảng 1 MB trong list với `-Xmx32m` | Cache không giới hạn, collection tĩnh lớn dần, đọc cả file lớn vào bộ nhớ |
| `Metaspace` | Metadata của class | Nạp 16.180 hidden class với `-XX:MaxMetaspaceSize=32m` | Sinh class động không thu hồi (proxy, script engine), classloader bị giữ khi redeploy |
| `Requested array size exceeds VM limit` | Giới hạn kích thước mảng | `new int[Integer.MAX_VALUE]` | Tính sai kích thước buffer |
| `unable to create native thread: possibly out of memory or process/resource limits reached` | Thread của hệ điều hành | 181 thread rồi gãy, container giới hạn 200 tiến trình | Tạo thread không giới hạn, pool không có trần, giới hạn `pids` của container |
| `Cannot reserve ... bytes of direct buffer memory` | Bộ nhớ ngoài heap | Direct buffer vượt `-Xmx` (lab J24) | Netty, client HTTP giữ buffer; xem [I/O §7.2](io_nio.md#72-direct-buffer-nam-ngoai-heap-va-co-gioi-han-rieng) |

Đọc thông báo trước khi tăng `-Xmx`: tăng heap không chữa được `Metaspace`, thread hay direct buffer, và với `unable to create native thread`, heap lớn hơn còn để lại **ít** chỗ hơn cho stack của thread.

<span id="3-gc-overhead-limit-exceeded"></span>

**`GC overhead limit exceeded`.** Thông báo này xuất hiện khi JVM đã dành phần lớn thời gian cho GC mà thu hồi được rất ít. Mã nguồn HotSpot JDK 21.0.13 ([`gc_globals.hpp`](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/hotspot/share/gc/shared/gc_globals.hpp)) định nghĩa ngưỡng: trên 98% thời gian (`GCTimeLimit`) và dưới 2% heap trống sau full GC (`GCHeapFreeLimit`), lặp lại nhiều lần liên tiếp; Parallel GC có kiểm tra này từ lâu; G1 chỉ có từ bản 21.0.12 (đọc `g1CollectedHeap.cpp` ở ba tag: 21.0.11+10 chưa có, 21.0.12+7 và 21.0.13+9 có), và G1 của JDK 11 không có. Lab J25 chạy một kịch bản (một `HashMap` lớn dần) trên Parallel và trên G1; cả hai lần đều kết thúc bằng `Java heap space` (r14, lặp lại ở r17). Điều kiện kích hoạt hẹp: trong thực tế bạn thường gặp `Java heap space` trước. Nếu gặp `GC overhead limit exceeded`, chẩn đoán y như heap đầy.

### 2.1 Heap còn trống mà vẫn OOM: object "humongous" của G1

G1 chia heap thành các vùng bằng nhau; với heap nhỏ, mỗi vùng là 1 MB (mã nguồn: `MIN_REGION_SIZE` trong [`heapRegionBounds.hpp`](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13%2B9/src/hotspot/share/gc/g1/heapRegionBounds.hpp); lần chạy r17 bật `-Xlog:gc+init` và in `Heap Region Size: 1M`). Một object từ nửa vùng trở lên là **humongous**: nó được cấp trên trọn một hoặc nhiều vùng liền nhau, và phần dư của vùng cuối bị bỏ trống. Lab J25 lấp đầy heap 32 MB:

| Cấu hình | Dữ liệu chứa được trước khi OOM (lab J25) |
|---|---|
| G1, mảng 1 MB (humongous: mỗi mảng chiếm 2 vùng) | 15 MB, **47%** heap |
| G1, mảng 256 KB (dưới nửa vùng: không humongous) | 23 MB; phần còn lại là chỗ G1 giữ cho young generation và phân mảnh, lab không tách riêng từng phần |
| Parallel GC, mảng 1 MB | 28 MB |

Một service cấp nhiều buffer cỡ vài trăm KB tới vài MB (đọc file, ảnh, JSON lớn) trên heap nhỏ có thể hết heap khi `jstat` vẫn báo nhiều chỗ trống. Log GC có dòng `Humongous regions` khi bật `-Xlog:gc+heap` (hoặc `-Xlog:gc*`), không có với `-Xlog:gc` trần; cách chữa là tránh object lớn sống lâu, hoặc tăng kích thước vùng bằng `-XX:G1HeapRegionSize`.

## 3. Sau một `OutOfMemoryError`, JVM làm gì

`OutOfMemoryError` được ném trong **thread đang cấp phát**. Thread đó chết nếu không ai bắt lỗi; **các thread khác chạy tiếp**. Lab J25 cho một worker lấp đầy heap: worker chết, handler lỗi chưa bắt được gọi một lần, rồi thread `main` cấp thêm 8 MB thành công (rác của worker đã thu hồi được), và JVM vẫn chạy.

!!! warning "Dễ nhầm"
    "Thread ném `OutOfMemoryError` là thread gây rò rỉ." Không nhất thiết: lỗi ném ở thread **cấp phát tiếp theo** khi heap đã đầy, thường là một thread vô tội tình cờ xin bộ nhớ đúng lúc. Lab J25 cố ý cho worker vừa lấp đầy heap vừa nhận lỗi; đời thực hiếm khi gọn như vậy. Tìm thủ phạm bằng heap dump, không bằng tên thread trong log.

Nghe như tốt, nhưng với một service đó là trạng thái nguy hiểm: thread xử lý hàng đợi hay thread dọn dẹp đã chết, còn health check vẫn trả lời "sống". Hai cờ JVM nên có trong production:

| Cờ | Lab J25 | Tác dụng |
|---|---|---|
| `-XX:+ExitOnOutOfMemoryError` | Tiến trình thoát với mã **3** ngay lần OOM đầu tiên | Orchestrator (Kubernetes, systemd) khởi động lại từ trạng thái sạch |
| `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps` | Ghi file `.hprof` 19 MB (heap 32 MB) | Có bằng chứng để biết object nào chiếm heap |

Heap dump có kích thước cỡ phần heap đang dùng: heap 8 GB cho file vài GB. `HeapDumpPath` phải trỏ tới volume đủ chỗ và còn lại sau khi container khởi động lại. Heap dump chứa **dữ liệu thật** (mật khẩu trong bộ nhớ, dữ liệu khách hàng): xử lý nó như dữ liệu nhạy cảm.

<span id="how-stackoverflowerror"></span>

## 4. `StackOverflowError`

Mỗi lời gọi method chiếm một frame trên stack của thread (mặc định 1 MB, [JVM: các vùng nhớ §2.1](../jvm/runtime_data_areas.md#21-kich-thuoc-stack-va-stackoverflowerror)). Đệ quy quá sâu làm stack đầy. Lab J25 đệ quy một method rỗng:

| | Độ sâu đạt được (lab J25) |
|---|---|
| Stack mặc định, lần đầu | 21.735 (r14); 22.460 và 22.476 (r17, hai lần) |
| Cùng thread, lần thứ hai | 59.024 (r14); 23.610 (r17, cả hai lần) |
| Stack mặc định, `-Xint` (chỉ thông dịch), lần đầu và lần hai | 10.731 và 10.731 (r17) |
| `-Xss256k`, lần đầu và lần hai | 2.420 và 3.950 (r14); 2.501 và 3.950 (r17) |

Khi có JIT, lần thứ hai luôn sâu hơn, nhưng mức tăng đổi theo lần chạy: gần gấp ba ở r14, chỉ khoảng 5% ở r17. Với `-Xint`, độ sâu chỉ còn khoảng một nửa và hai lần như nhau. Điều đó cho thấy trạng thái JIT ảnh hưởng độ sâu: frame của mã đã biên dịch nhỏ hơn frame của trình thông dịch. Vì sao mức tăng ở lần hai khác nhau giữa các lần chạy (method được biên dịch lúc nào, ở tầng nào) thì lab chưa tách được. Vậy "stack chứa được bao nhiêu tầng" không phải một hằng số: nó phụ thuộc kích thước frame và trạng thái JIT. Lab cũng cho thấy `StackOverflowError` bắt được và thread dùng tiếp được, nhưng đó không phải cách chữa: lỗi gần như luôn là đệ quy không có điểm dừng (hai bean gọi vòng nhau, `toString`/`equals`/`hashCode` của hai entity tham chiếu lẫn nhau, serializer JSON gặp vòng tham chiếu).

<span id="how-noclassdeffounderror-vs-classnotfoundexception"></span>
<span id="compare-noclassdeffounderror-vs-classnotfoundexception"></span>
<span id="how-exceptionininitializererror"></span>
<span id="how-linkageerror-subtypes"></span>

## 5. Lỗi liên kết class: nguyên nhân thật thường nằm ở chỗ khác

### 5.1 `ClassNotFoundException` và `NoClassDefFoundError`

| | `ClassNotFoundException` | `NoClassDefFoundError` |
|---|---|---|
| Loại | Checked exception | `LinkageError` |
| Khi nào | Code **hỏi tên** class lúc chạy: `Class.forName("...")`, `loadClass` | Code đã **biên dịch với** class đó, nhưng lúc chạy không tìm thấy hoặc không khởi tạo được |
| Lab J25 | `Class.forName("NotOnTheClasspath")` | Chạy `App` mà thiếu `Greeter` trên classpath: `NoClassDefFoundError: Greeter` |

### 5.2 Khởi tạo tĩnh thất bại: lỗi thật chỉ xuất hiện một lần

Khi khối `static` hay field `static` của một class ném exception, JVM bọc nó trong `ExceptionInInitializerError` và đánh dấu class ở **trạng thái lỗi**. JLS §12.4.2 quy định: mọi lần dùng class sau đó đều ném `NoClassDefFoundError`. Lab J25 cho class `Bad` với `static final int VALUE = Integer.parseInt(...)` đọc một giá trị không phải số:

| Lần dùng | Lỗi (lab J25) |
|---|---|
| Lần đầu | `ExceptionInInitializerError`, cause: `NumberFormatException` |
| Lần thứ hai | `NoClassDefFoundError: Could not initialize class ErrorLab$Bad` (cause: `ExceptionInInitializerError`) |

Trong log production bạn thường thấy hàng trăm dòng `NoClassDefFoundError: Could not initialize class X` và nghĩ rằng file JAR bị thiếu. Không phải: class có mặt, nhưng khởi tạo đã thất bại **một lần**, ở request đầu tiên. Tìm `ExceptionInInitializerError` đầu tiên trong log (hoặc phần cause), vì đó là chỗ duy nhất ghi lỗi thật. Nguyên nhân hay gặp: field `static` đọc cấu hình hay biến môi trường không có, kết nối tài nguyên trong khối `static`.

<span id="5-nosuchmethoderror-phat-hien-jar-conflict-khi-startup"></span>

### 5.3 `NoSuchMethodError`: hai phiên bản của cùng một thư viện

Lab J25 biên dịch `App` với `Greeter` bản 2 (có `hello()` và `hi()`), rồi chạy với bản 1 (chỉ có `hello()`):

| Classpath khi chạy | Kết quả (lab J25) |
|---|---|
| `Greeter` bản 2 | `hello` và `hi` chạy đúng |
| `Greeter` bản 1 | `App` **khởi động bình thường**, `hello()` chạy, rồi tới dòng gọi `hi()` thì ném `NoSuchMethodError: 'java.lang.String Greeter.hi()'` |

Điểm nguy hiểm: lỗi xuất hiện ở **lần đầu dòng đó chạy**, không phải lúc khởi động. Một đường code hiếm gặp có thể chạy production nhiều tuần trước khi gặp. Nguyên nhân thường là hai thư viện kéo vào hai phiên bản khác nhau của cùng một dependency, và Maven chọn một bản (bản "gần nhất" trong cây dependency) mà không báo gì. Họ hàng của nó: `NoSuchFieldError`, `AbstractMethodError`, `IncompatibleClassChangeError`. Kiểm bằng `mvn dependency:tree -Dverbose`, và chặn từ lúc build bằng quy tắc [`dependencyConvergence`](https://maven.apache.org/enforcer/enforcer-rules/dependencyConvergence.html) của Maven Enforcer.

<span id="how-assertionerror"></span>

## 6. `AssertionError`

Câu lệnh `assert điềuKiện : "thông báo";` ném `AssertionError` khi điều kiện sai, **nếu** assertion đang bật. JLS §14.10 nói assertion có thể bật hay tắt, và vì vậy không được dùng nó để kiểm tham số của method public: hành vi sẽ khác nhau tùy cách chạy. Trình chạy [`java`](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html) tắt assertion theo mặc định; bật bằng `-ea` (Maven Surefire bật sẵn khi chạy test). Dùng `assert` cho bất biến nội bộ "không thể sai"; kiểm dữ liệu vào bằng `Objects.requireNonNull`, `IllegalArgumentException`.

`AssertionError` cũng là lỗi mà JUnit và AssertJ ném khi một assertion của test sai ([Testing](testing.md)).

<span id="how-error-trong-moi-truong-concurrent"></span>

## 7. `Error` trong thread pool: lỗi biến mất

Lab J25 ném `AssertionError` từ ba cách chạy tác vụ bất đồng bộ, với một handler lỗi chưa bắt được đếm số lần được gọi:

| Cách chạy | Handler được gọi (lab J25) | Lỗi đi đâu |
|---|---|---|
| `executor.submit(...)` | 0 | Nằm trong `Future`; chỉ hiện khi ai đó gọi `get()` (ném `ExecutionException` bọc `AssertionError`) |
| `executor.execute(...)` | 1 | Thread của pool chết, handler mặc định in stack trace ra `System.err` |
| `CompletableFuture.runAsync(...)` | 0 | `CompletableFuture` hoàn thành với lỗi; chỉ hiện nếu có `join()`, `exceptionally`, `whenComplete` |

Một tác vụ nền gửi bằng `submit` mà không ai gọi `get()` sẽ thất bại **im lặng**, kể cả với `OutOfMemoryError`. Với tác vụ "bắn rồi quên", bọc thân tác vụ trong `try/catch (Throwable t)` để ghi log, hoặc gắn `whenComplete` ghi lỗi cho `CompletableFuture`.

**Tác vụ định kỳ còn tệ hơn.** Với `scheduleAtFixedRate` và `scheduleWithFixedDelay` của [`ScheduledExecutorService`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ScheduledExecutorService.html), một lần ném lỗi **hủy mọi lần chạy sau**, và không có gì được ghi ra. Lab J25 (r17) cho một tác vụ chạy mỗi 20 ms ném lỗi ở lần thứ 3: trong 500 ms nó chạy đúng 3 lần rồi dừng hẳn, handler được gọi 0 lần; cùng tác vụ bọc `try/catch (Throwable)` chạy 26 lần. Đổi sang `execute()` không giúp gì ở đây, vì pool lập lịch luôn bọc tác vụ vào một `Future`. Cách chắc chắn: bắt `Throwable` bên trong thân tác vụ định kỳ và ghi log.

<span id="when-khi-nao-uoc-phep-catch-error"></span>

## 8. Khi nào được bắt `Error`

<span id="nen-lam-top-level-handler-e-log-truoc-khi-jvm-tat"></span>

**Nên: một handler ở tầng ngoài cùng để ghi lại lỗi.** `Thread.setDefaultUncaughtExceptionHandler` ghi log mọi lỗi làm chết thread; vòng lặp chính của worker bắt `Throwable`, ghi log, rồi quyết định dừng tiến trình nếu đó là `VirtualMachineError`.

<span id="nen-lam-isolate-tenantrequest-trong-frameworkserver"></span>

**Nên (chỉ ở tầng framework): cô lập một đơn vị việc.** Server ứng dụng bắt lỗi của một request để trả 500 thay vì làm sập cả tiến trình. Điều này hợp lý với `StackOverflowError` do một input đệ quy sâu, nhưng **không** với `OutOfMemoryError`: sau OOM, mọi thread đều có thể đang ở trạng thái dở dang.

<span id="khong-lam-nuot-error-va-tiep-tuc"></span>

**Không: nuốt `Error` rồi chạy tiếp.** `catch (Throwable t) { }` hay `catch (Throwable t) { log.warn(...) }` rồi tiếp tục vòng lặp biến một sự cố rõ ràng thành dữ liệu sai âm thầm.

<span id="khong-lam-catch-error-o-business-logic-layer"></span>

**Không: bắt `Error` trong code nghiệp vụ.** Code nghiệp vụ không có cách nào chữa hết bộ nhớ hay class hỏng. `catch (Exception e)` là đủ rộng; `catch (Throwable t)` trong service nghiệp vụ gần như luôn là lỗi thiết kế.

<span id="components-bang-tong-hop"></span>

## 9. Bảng tổng hợp

| Lỗi | Vùng hoặc bước hỏng | Bắt được? | Việc đầu tiên |
|---|---|---|---|
| `OutOfMemoryError: Java heap space` | Heap | Kỹ thuật thì được, không nên | Heap dump, tìm object chiếm heap |
| `OutOfMemoryError: Metaspace` | Metadata class | Không nên | Đếm class đã nạp (`jcmd <pid> VM.classloader_stats`), tìm classloader bị giữ |
| `OutOfMemoryError: unable to create native thread` | Thread hệ điều hành | Không nên | Đếm thread (`jcmd <pid> Thread.print`), kiểm giới hạn `pids` |
| `OutOfMemoryError: ... direct buffer memory` | Ngoài heap | Không nên | `-XX:MaxDirectMemorySize`, Native Memory Tracking |
| `StackOverflowError` | Stack của thread | Được, nhưng hãy sửa đệ quy | Đọc các frame lặp lại trong stack trace |
| `ExceptionInInitializerError` | Khởi tạo tĩnh | Không nên | Đọc cause: đó là lỗi thật |
| `NoClassDefFoundError: Could not initialize class` | Khởi tạo tĩnh đã thất bại trước đó | Không | Tìm `ExceptionInInitializerError` đầu tiên trong log |
| `NoClassDefFoundError: X` | Classpath thiếu | Không | Kiểm đóng gói, scope của dependency |
| `NoSuchMethodError` | Hai phiên bản thư viện | Không | `mvn dependency:tree -Dverbose` |

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| `Error` tách khỏi `Exception` | Javadoc `Error` | `catch (Exception e)` không nuốt tình trạng không phục hồi được | Có người bắt `Throwable` để "chắc ăn" |
| OOM chỉ ném trong thread đang cấp phát, JVM chạy tiếp | Hành vi HotSpot (lab J25) | Một thread hỏng không giết cả tiến trình | Service "nửa sống" nếu không có `ExitOnOutOfMemoryError` |
| Class khởi tạo thất bại ở trạng thái lỗi vĩnh viễn | JLS §12.4.2 | Không chạy lại khối `static` dở dang | Lỗi thật chỉ có ở lần đầu (lab J25) |
| Liên kết method lười, lúc dòng code chạy lần đầu | Đặc tả JVM (liên kết lười) | Khởi động nhanh, không phải kiểm hết mọi tham chiếu | `NoSuchMethodError` xuất hiện muộn, sau khi đã chạy (lab J25) |
| G1 cấp object lớn trên vùng riêng | Mã nguồn G1 (humongous) | Không phải chép object lớn khi dọn | Phí bộ nhớ khi object hơi lớn hơn nửa vùng (lab J25: 47% heap) |
| `assert` tắt theo mặc định | JLS §14.10, trình chạy `java` | Không tốn gì trong production | Code dựa vào `assert` để kiểm dữ liệu sẽ không kiểm gì |

<span id="real-world-usage-production"></span>

## 11. Trong production

<span id="1-cau-hinh-jvm-cho-production-phong-ngua-oom"></span>

**Cấu hình JVM.** `-XX:+ExitOnOutOfMemoryError -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps` (volume đủ chỗ, giữ lại sau khi khởi động lại), đặt `-Xmx` chừa chỗ cho phần ngoài heap ([I/O §7.2](io_nio.md#72-direct-buffer-nam-ngoai-heap-va-co-gioi-han-rieng)), và đặt trần cho mọi thread pool.

<span id="2-phan-tich-oom-heap-dump-voi-eclipse-mat"></span>

**Phân tích heap dump.** Mở `.hprof` bằng [Eclipse MAT](https://eclipse.dev/mat/): "Leak Suspects" cho gợi ý đầu, "Dominator Tree" cho biết object nào giữ phần lớn heap, "Path to GC Roots" cho biết ai đang giữ nó ([GC](../jvm/gc.md)).

<span id="3-monitoring-error-trong-production-micrometer-spring-boot"></span>

**Giám sát.** Theo dõi số lần container khởi động lại và mã thoát (3 là `ExitOnOutOfMemoryError`), số thread, heap sau mỗi lần GC, metaspace. Cảnh báo khi heap sau GC tăng đều qua nhiều giờ: đó là dấu hiệu rò rỉ trước khi thành OOM.

<span id="4-diagnosing-stackoverflowerror-trong-production"></span>

**`StackOverflowError`.** Stack trace dài hàng nghìn dòng lặp lại; tìm đoạn lặp (hai, ba method gọi vòng nhau) chứ đừng đọc từ đầu. Không tăng `-Xss` cho tới khi biết đệ quy có điểm dừng.

**Lỗi liên kết khi khởi động hay khi chạy.** `mvn dependency:tree -Dverbose` để thấy phiên bản bị loại; Maven Enforcer với `dependencyConvergence` để build fail khi có xung đột, thay vì đợi `NoSuchMethodError` trong production.

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Service vẫn trả health check nhưng một phần chức năng ngừng | Một thread chết vì OOM, JVM chạy tiếp | Tìm `OutOfMemoryError` trong log; thêm `ExitOnOutOfMemoryError` |
| OOM dù `jstat` báo heap còn trống | Object humongous của G1 | Log `-Xlog:gc+heap` có `Humongous regions`; kích thước object so với vùng |
| `unable to create native thread` dù RAM còn | Giới hạn `pids`/`ulimit -u`, pool không trần | Đếm thread; kiểm giới hạn của container |
| Hàng trăm dòng `NoClassDefFoundError: Could not initialize class X` | Khởi tạo tĩnh của X đã thất bại ở lần đầu | Tìm `ExceptionInInitializerError` đầu tiên |
| `NoSuchMethodError` sau khi nâng cấp một thư viện | Hai phiên bản của một dependency | `mvn dependency:tree -Dverbose` |
| Tác vụ nền thỉnh thoảng không chạy, không có log lỗi | Lỗi nằm trong `Future` của `submit` hoặc trong `CompletableFuture` | Bọc tác vụ bằng `try/catch (Throwable)` có log |
| `assert` không bao giờ báo lỗi | Assertion tắt theo mặc định | Chạy với `-ea` |

## 13. Tự giải thích theo Feynman

1. Lab J25 cho một worker hết bộ nhớ, mà thread `main` vẫn cấp được 8 MB sau đó. Vì sao, và vì sao đó lại là vấn đề với một service?
2. Heap 32 MB mà chỉ chứa được 15 MB dữ liệu trước khi OOM. Giải thích bằng cách G1 chia heap.
3. Log có 500 dòng `NoClassDefFoundError: Could not initialize class PriceConfig` nhưng file JAR có đủ class. Chuyện gì đã xảy ra, và tìm nguyên nhân ở đâu?
4. Vì sao `NoSuchMethodError` có thể xuất hiện sau nhiều tuần chạy ổn định, chứ không phải lúc khởi động?
5. Một tác vụ dọn dẹp gửi bằng `executor.submit(...)` đã ngừng chạy từ tuần trước mà log không có lỗi nào. Giải thích và sửa.
6. **Dự đoán (chưa chạy trong lab):** chạy lại phần heap của lab J25 với mảng 1 MB, heap 32 MB, nhưng thêm `-XX:G1HeapRegionSize=4m`. Chứa được nhiều hơn hay ít hơn 15 MB? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Bắt `OutOfMemoryError` rồi cho service chạy tiếp làm hệ thống bền hơn."
8. **Đổi một dữ kiện:** tác vụ ở câu 5 được gửi bằng `execute()` thay vì `submit()`. Lỗi có còn im lặng không? Và nếu đó là tác vụ định kỳ `scheduleAtFixedRate` thì sao?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §2.1 · câu 3 → §5.2 · câu 4 → §5.3 · câu 5 → §7 · câu 6 → §2.1 · câu 7 → §3, §8 · câu 8 → §7.

??? note "Đáp án"
    1. `OutOfMemoryError` chỉ ném trong thread đang cấp phát; thread đó chết, rác nó để lại được GC thu hồi, các thread khác chạy tiếp (lab J25). Với service, thread đã chết có thể là thread xử lý hàng đợi hay tác vụ định kỳ, trong khi health check vẫn trả lời "sống". `-XX:+ExitOnOutOfMemoryError` cho tiến trình thoát (mã 3) để được khởi động lại sạch.
    2. G1 với heap nhỏ dùng vùng 1 MB. Mảng 1 MB cộng header lớn hơn một vùng, là object humongous, nên chiếm trọn 2 vùng; gần nửa mỗi cặp vùng bị bỏ trống (lab J25: 15 MB của 32 MB; với mảng 256 KB chứa được 23 MB, Parallel GC chứa 28 MB).
    3. Khởi tạo tĩnh của `PriceConfig` đã ném exception ở lần dùng đầu tiên (`ExceptionInInitializerError`); JVM đánh dấu class ở trạng thái lỗi và mọi lần sau ném `NoClassDefFoundError` (JLS §12.4.2, lab J25). Tìm `ExceptionInInitializerError` đầu tiên trong log, cause của nó là lỗi thật, thường là cấu hình thiếu.
    4. JVM liên kết lời gọi method một cách lười, ở lần đầu dòng đó chạy. Nếu lúc chạy classpath có bản thư viện cũ thiếu method, chỉ đường code gọi method đó mới gãy (lab J25: `hello()` chạy, `hi()` gãy), và đường code hiếm có thể nhiều tuần mới chạy tới.
    5. `submit` bọc mọi lỗi, kể cả `Error`, vào `Future`; không ai gọi `get()` nên lỗi không bao giờ hiện ra (lab J25: handler được gọi 0 lần). Sửa: bọc thân tác vụ bằng `try/catch (Throwable t)` ghi log, hoặc dùng `execute` để lỗi đi tới handler mặc định (chỉ trên pool thường, xem câu 8); với tác vụ định kỳ, thêm cảnh báo khi lần chạy thành công gần nhất đã quá lâu.
    6. Nhiều hơn. Với vùng 4 MB, ngưỡng humongous là 2 MB, nên mảng 1 MB thành object bình thường và được xếp sát nhau thay vì mỗi mảng chiếm trọn 2 vùng. Kết quả nên gần trường hợp mảng 256 KB (23 MB) hoặc hơn, tùy phần G1 giữ cho young generation. Đây là suy luận từ quy tắc ở §2.1; lab chưa chạy cờ này.
    7. Sai trong hầu hết trường hợp. OOM có thể ném ở bất kỳ lần cấp phát nào, kể cả giữa chừng một thao tác cập nhật nhiều object, nên trạng thái để lại có thể nửa vời: một khóa chưa nhả, một cấu trúc dữ liệu sửa dở. Thread bắt được lỗi chưa chắc là thread gây ra (§3), nên thủ phạm vẫn giữ bộ nhớ và lỗi lặp lại ở chỗ khác. Cách bền hơn là `-XX:+ExitOnOutOfMemoryError` kèm heap dump, để orchestrator khởi động lại từ trạng thái sạch; chỉ bắt OOM ở chỗ có thể bỏ trọn một việc cô lập (ví dụ từ chối một ảnh quá lớn trước khi cấp phát cho nó).
    8. Với `execute()` trên một pool thường, lỗi không còn im lặng: thread của pool chết, handler mặc định in stack trace ra `System.err` (lab J25: handler được gọi 1 lần). Với tác vụ định kỳ thì vẫn im lặng: pool lập lịch bọc mọi tác vụ vào `Future`, và một lần lỗi hủy mọi lần chạy sau (lab J25, r17: dừng ở lần thứ 3). Bắt `Throwable` trong thân tác vụ là cách duy nhất chắc chắn.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (bộ thu gom, kích thước vùng, cách gửi tác vụ, cờ JVM) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r14`; lần chạy r17 thêm `-Xlog:gc+init`, phép đối chứng `-Xint` cho `StackOverflowError` và chế độ `scheduled`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J25
```

`ErrorLab` chạy mỗi chế độ trong một JVM riêng với cờ phù hợp: heap với mảng 1 MB và 256 KB (G1) và 1 MB (Parallel), hai lần thử `gc_overhead`, metaspace, mảng quá lớn, worker hết bộ nhớ, `ExitOnOutOfMemoryError`, heap dump, khởi tạo tĩnh thất bại, lỗi trong executor, độ sâu stack với hai kích thước. Runner chạy thêm chế độ `threads` trong container `--pids-limit=200`, và thí nghiệm `linkage/` (biên dịch với `Greeter` bản 2, chạy với bản 2, bản 1 và không có `Greeter`).

Tự thử thêm (chưa chạy trong lab): chạy chế độ `heap 1024` với `-XX:G1HeapRegionSize=4m` để thấy mảng 1 MB hết là humongous và heap chứa được nhiều hơn; và mở file `.hprof` bằng Eclipse MAT.

!!! note "Java 11 khác gì"
    Các thông báo OOM, `ExitOnOutOfMemoryError` (có từ 8u92), `HeapDumpOnOutOfMemoryError`, quy tắc khởi tạo tĩnh và liên kết lười đều có trên Java 11. Khác biệt đáng kể: chế độ metaspace của lab dùng hidden class (Java 15), trên 11 phải sinh class bằng classloader riêng; việc `NoClassDefFoundError` của lần thứ hai mang `ExceptionInInitializerError` làm cause, là hành vi của bản JDK 21 đã đo, chưa kiểm trên JDK 11. Kiểm tra GC overhead của G1 chỉ có từ 21.0.12 (đọc mã nguồn ở ba tag); G1 của JDK 11 không có, chỉ Parallel GC có.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 15. Học tiếp

- [Exceptions](exceptions.md): `Exception`, checked và unchecked, cách bọc lỗi.
- [GC](../jvm/gc.md): log GC, heap dump, chọn bộ thu gom.
- [Performance tuning](performance_tuning.md): cờ JVM và chẩn đoán trong production.
