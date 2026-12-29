---
title: "Concurrency nâng cao: ForkJoin, lock-free và các mẫu an toàn"
topic: java
level: advanced
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JDK 21 (Eclipse Temurin 21.0.13.1+2, container 4 CPU cho số đo); javadoc java.util.concurrent SE 21; khung \"Java 11 khác gì\""
source_count: 6
---

# Concurrency nâng cao: ForkJoin, lock-free và các mẫu an toàn

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Concurrency](concurrency.md), [Java Memory Model](../jvm/java_memory_model.md) · Học tiếp: [Virtual threads](../modern/virtual_threads.md), [Performance tuning](performance_tuning.md).

**Bài này dành cho ai:** người đã dùng thành thạo `ExecutorService` và khóa, giờ cần hiểu những gì bên dưới: CAS và vì sao `LongAdder` nhanh hơn `AtomicLong`, ForkJoin và `parallelStream`, `ThreadLocal` rò bộ nhớ ra sao, và cách thiết kế để khỏi cần khóa.

**Học xong bạn làm được:**

1. Giải thích compare-and-swap, vòng thử lại, và vấn đề ABA.
2. Chọn giữa `AtomicLong`, `LongAdder` và khóa dựa trên mức tranh chấp, có số đo.
3. Dùng ForkJoin và `parallelStream` đúng chỗ, và tránh rò bộ nhớ qua `ThreadLocal` trong pool.

Số đo lấy từ lab **J8** và **J9** (Temurin 21.0.13.1+2, container 4 CPU).

<span id="concurrency-advanced-forkjoin-lock-free-patterns"></span>
<span id="what-advanced-concurrency-giai-quyet-ieu-gi"></span>

## 1. Ba cách để nhiều thread cùng sửa một thứ

| Cách | Ý tưởng | Khi tranh chấp cao |
|---|---|---|
| Khóa | Chỉ một thread vào vùng găng, các thread khác chờ | Thread chờ, có thể bị đưa ra khỏi CPU |
| Lock-free (CAS) | Ai cũng thử sửa; ai thua thì thử lại | Nhiều lần thử lại, CPU tốn cho việc vô ích |
| Chia nhỏ (striping) | Mỗi thread sửa một ô riêng, gộp lại khi đọc | Gần như không tranh chấp |
| Không chia sẻ | Dữ liệu bất biến, hoặc mỗi thread giữ phần của mình | Không có tranh chấp |

<span id="how-lock-free-programming-lap-trinh-khong-dung-khoa-loai-tru"></span>
<span id="cas-compare-and-swap-so-sanh-va-hoan-oi-pattern"></span>

## 2. Compare-and-swap

CAS là một lệnh nguyên tử của CPU: "nếu giá trị hiện tại bằng `expected` thì đặt thành `new`, trả về thành công; nếu không thì không làm gì". Các phép cập nhật tùy ý (`updateAndGet`, `accumulateAndGet`, hay code tự viết bằng `compareAndSet`) dùng CAS trong một vòng thử lại:

```java
long cur, next;
do {
    cur = value.get();               // đọc
    next = f(cur);                   // tính
} while (!value.compareAndSet(cur, next));   // thua (ai đó đã đổi) thì đọc lại, thử lại
```

Riêng phép cộng thì không cần vòng: `AtomicLong.incrementAndGet()` gọi `Unsafe.getAndAddLong`, một method `@IntrinsicCandidate` ([AtomicLong.java](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/concurrent/atomic/AtomicLong.java)): JIT thay nó bằng lệnh cộng nguyên tử của CPU: trên x86 (như lab) là một lệnh `lock xadd`, không bao giờ "thất bại"; trên ARM có phần mở rộng LSE cũng là một lệnh, còn ARMv8.0 không có LSE thì là một vòng load-linked/store-conditional có thể thử lại. Dù vậy, khi nhiều thread cùng sửa **một ô nhớ**, mỗi lệnh nguyên tử phải giành quyền sở hữu độc quyền dòng cache (*cache line*: khối bộ nhớ nhỏ, thường 64 byte, mà CPU chép vào cache riêng của mỗi nhân) chứa ô đó. Dòng cache bị chuyền qua lại giữa các nhân, và mỗi lần chuyền chậm hơn nhiều so với cộng vào cache riêng. Đó là cái giá đo được ở §3, chứ không phải số lần thử lại.

<span id="aba-problem-van-e-trang-thai-oi-roi-quay-lai-gia-tri-cu"></span>

**Vấn đề ABA:** thread 1 đọc A; thread 2 đổi A→B→A; thread 1 CAS thành công vì giá trị "vẫn là A", dù trạng thái đã đổi giữa chừng. Với số đếm thì vô hại; với cấu trúc dữ liệu liên kết (stack lock-free, tái dùng node) thì sai. Cách chữa: kèm số phiên bản (`AtomicStampedReference`), hoặc không tái dùng node.

<span id="lock-free-stack-implementation"></span>

Viết cấu trúc lock-free đúng là việc của chuyên gia và cần kiểm thử bằng công cụ như jcstress ([JMM §11](../jvm/java_memory_model.md#11-kiem-thu-code-a-luong)). Mã ứng dụng nên dùng các lớp có sẵn: `ConcurrentHashMap`, `ConcurrentLinkedQueue`, `Atomic*`, `LongAdder`.

## 3. `LongAdder`: chia nhỏ để hết tranh chấp

`LongAdder` giữ một nhóm ô đếm; dưới tranh chấp, mỗi thread cộng vào một ô khác nhau, `sum()` cộng các ô lại ([`LongAdder`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html)).

**Lab J9,** 8 thread, mỗi thread tăng 5 triệu lần (tổng 40 triệu), container 4 CPU, ba lần đo:

| Bộ đếm | Lần 1 | Lần 2 | Lần 3 |
|---|---|---|---|
| `AtomicLong` | 697 ms | 539 ms | 519 ms |
| **`LongAdder`** | **221 ms** | **184 ms** | **185 ms** |
| `synchronized` | 1.662 ms | 1.491 ms | 358 ms |

Cả ba đều cho đúng 40 triệu. `LongAdder` nhanh khoảng 3 lần so với `AtomicLong` ở cả ba lần. Cột `synchronized` dao động mạnh (lần 3 nhanh hơn hẳn): kết quả của khóa phụ thuộc nhiều vào cách lập lịch thread trong lần chạy, nên chỉ đọc nó như "thường chậm nhất và khó đoán". Đây là phép đo không dùng JMH, chỉ đọc như tỉ lệ ([JIT §5](../jvm/jit_compiler.md#5-o-hieu-nang-java-cho-ung)).

| Dùng | Khi |
|---|---|
| `LongAdder` | Nhiều thread cùng cộng, ít khi đọc (metric, bộ đếm request) |
| `AtomicLong` | Cần giá trị chính xác ngay sau mỗi lần cộng, hoặc cần CAS (sinh ID tuần tự) |
| Khóa | Cập nhật nhiều biến phải nhất quán với nhau |

**Dễ nhầm:** `LongAdder.sum()` không phải ảnh chụp nguyên tử: nếu các thread vẫn đang cộng, tổng trả về có thể chưa gồm những lần cộng đang diễn ra. Đủ cho metric, không đủ cho "cấp số thứ tự duy nhất".

<span id="how-forkjoin-framework-java-7"></span>
<span id="work-stealing-algorithm-thuat-toan-anh-cap-cong-viec"></span>
<span id="recursivetask-co-ket-qua"></span>
<span id="recursiveaction-khong-co-ket-qua"></span>
<span id="1-forkjoin-parallel-report-generation"></span>

## 4. ForkJoin và work stealing

`ForkJoinPool` dành cho việc **tính toán** chia đôi được: một tác vụ lớn tự chia thành hai, đẩy một nửa vào hàng đợi của mình, làm nửa kia, rồi gộp. Mỗi worker có hàng đợi riêng; worker rảnh **lấy trộm** việc từ đuôi hàng đợi của worker khác. Nhờ vậy tải tự cân bằng mà không cần một hàng đợi trung tâm bị tranh chấp ([`ForkJoinPool`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ForkJoinPool.html)).

```java
class Sum extends RecursiveTask<Long> {
    final long[] a; final int lo, hi;
    Sum(long[] a, int lo, int hi) { this.a = a; this.lo = lo; this.hi = hi; }
    protected Long compute() {
        if (hi - lo <= 10_000) { long s = 0; for (int i = lo; i < hi; i++) s += a[i]; return s; }  // đủ nhỏ: làm luôn
        int mid = (lo + hi) >>> 1;
        Sum left = new Sum(a, lo, mid); left.fork();            // đẩy nửa trái cho người khác lấy
        return new Sum(a, mid, hi).compute() + left.join();     // tự làm nửa phải, rồi chờ nửa trái
    }
}
```

`RecursiveTask` trả kết quả, `RecursiveAction` thì không. Ngưỡng "đủ nhỏ" quyết định hiệu năng: quá nhỏ thì chi phí chia vượt lợi ích.

<span id="parallel-stream-dung-forkjoinpool"></span>

### 4.1 `parallelStream()` chạy trên common pool

`parallelStream()` dùng `ForkJoinPool.commonPool()` (mặc định số CPU trừ 1 thread, tối thiểu 1) **cộng với chính thread gọi**: thread gọi cũng nhận việc. **Lab J14,** 20 phần tử, mỗi phần tử 200 ms:

| Container | Thread tham gia | Thời gian |
|---|---|---|
| 1 CPU | 2 (`main` + 1 worker) | 2.002 ms |
| 2 CPU | 2 (`main` + 1 worker) | 2.002 ms |
| 4 CPU | 4 (`main` + 3 worker) | 1.001 ms |

Hệ quả:

- Trên container 2 CPU, `parallelStream` chạy 2 luồng song song, tức dùng được cả 2 CPU; trên 1 CPU thì 2 luồng tranh 1 CPU.
- Từ 3 CPU, `parallelStream` và `CompletableFuture.supplyAsync` không truyền executor dùng chung pool này; một thao tác chặn I/O trong `parallelStream` làm chậm tất cả. (Trên 1–2 CPU, `supplyAsync` không dùng common pool mà tạo một thread mỗi tác vụ, [Concurrency §4](concurrency.md#4-completablefuture-ghep-cac-viec-bat-ong-bo).)
- `parallelStream` đáng dùng khi dữ liệu lớn, phép tính nặng CPU, không chặn, và nguồn dữ liệu chia đôi dễ (`ArrayList`, mảng; `LinkedList` chia rất kém).

<span id="how-threadlocal-deep-dive"></span>
<span id="2-threadlocal-cho-request-context"></span>
<span id="memory-leak-trong-thread-pool"></span>
<span id="inheritablethreadlocal"></span>

## 5. `ThreadLocal`

`ThreadLocal<T>` cho mỗi thread một bản giá trị riêng; giá trị được lưu trong chính object `Thread` ([`ThreadLocal`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ThreadLocal.html)). Dùng cho ngữ cảnh request (tenant, user, trace id) hay object không an toàn với thread như `SimpleDateFormat`.

**Rò bộ nhớ trong pool:** thread trong pool sống suốt đời ứng dụng, nên giá trị `ThreadLocal` không bao giờ được dọn trừ khi gọi `remove()`. Tệ hơn, request sau chạy trên cùng thread sẽ **thấy ngữ cảnh của request trước** (tenant của khách khác) nếu code quên đặt lại. Luôn dọn trong `finally`:

```java
TENANT.set(tenantId);
try { handle(request); }
finally { TENANT.remove(); }
```

`InheritableThreadLocal` sao giá trị sang thread con **lúc tạo thread**. Với pool, thread được tạo trước khi request đến, nên giá trị "kế thừa" là của request đầu tiên tạo ra thread đó: gần như luôn sai. Truyền ngữ cảnh qua tham số, hoặc bọc tác vụ để đặt và dọn ngữ cảnh. Với virtual thread, xem [Virtual threads §5](../modern/virtual_threads.md#5-threadlocal-va-virtual-thread).

<span id="how-thread-safety-patterns"></span>
<span id="1-immutable-object-safest"></span>
<span id="2-thread-confinement"></span>
<span id="3-safe-publication-patterns"></span>
<span id="4-immutable-object-volatile-reference-pattern"></span>

## 6. Thiết kế để khỏi cần khóa

| Mẫu | Ý tưởng | Ví dụ |
|---|---|---|
| **Bất biến** | Object không đổi sau khi tạo, mọi field `final` | `record`, `List.of(...)`, `String` |
| **Giam trong thread** | Chỉ một thread chạm vào dữ liệu | Biến cục bộ; một consumer duy nhất của hàng đợi |
| **Bất biến + tham chiếu volatile** | Thay cả object khi cần đổi, công bố bằng `volatile`/`AtomicReference` | Cấu hình được nạp lại: `config.set(newConfig)` |
| **Công bố an toàn** | Năm cách ở [JMM §5](../jvm/java_memory_model.md#5-cong-bo-an-toan-mot-object) | |

Mẫu thứ ba rất hữu ích: người đọc luôn thấy một cấu hình **trọn vẹn** (cũ hoặc mới), không bao giờ thấy nửa này nửa kia, và không cần khóa khi đọc.

<span id="how-advanced-completablefuture"></span>

## 7. `CompletableFuture` nâng cao

| Cần | API |
|---|---|
| Chạy nhiều việc, chờ tất cả | `CompletableFuture.allOf(a, b, c)` |
| Lấy kết quả đầu tiên | `anyOf` |
| Xử lý lỗi | `exceptionally`, `handle`, `whenComplete` |
| Giới hạn thời gian | `orTimeout`, `completeOnTimeout` (từ JDK 9) |

Ba lỗi hay gặp: quên truyền executor (chạy trên common pool từ 3 CPU, hoặc mỗi tác vụ một thread mới trên 1–2 CPU, §4.1); gọi `join()` trong callback (chặn thread của pool); và exception bị bọc trong `CompletionException`, nên `catch` sai kiểu không bắt được ([`CompletableFuture`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html)).

<span id="how-phaser-java-7"></span>
<span id="how-exchanger"></span>
<span id="how-flow-api-reactive-streams-java-9"></span>
<span id="components-concurrency-tools-summary"></span>
<span id="internals"></span>

## 8. Công cụ ít gặp

| Công cụ | Dùng khi |
|---|---|
| `Phaser` | Như `CyclicBarrier` nhưng số bên tham gia thay đổi theo thời gian |
| `Exchanger` | Hai thread đổi buffer cho nhau (đầy lấy rỗng) |
| `Flow` (JDK 9) | Các interface Reactive Streams chuẩn (`Publisher`, `Subscriber`) có backpressure; thư viện reactive cài đặt chúng |

<span id="how-deadlock-prevention-strategies"></span>
<span id="3-rate-limiter-voi-semaphore"></span>

## 9. Phòng deadlock và giới hạn tài nguyên

- **Thứ tự khóa cố định**, **không gọi code lạ khi giữ khóa**, **`tryLock` với timeout** ([Concurrency §8](concurrency.md#8-deadlock-livelock-starvation)). Lab J9 cho thấy deadlock của `synchronized` được `ThreadMXBean.findDeadlockedThreads()` phát hiện (2 thread); deadlock giữa các `ReentrantLock` cũng được phát hiện qua cùng API (method này bao cả *ownable synchronizers*, [`ThreadMXBean`](https://docs.oracle.com/en/java/javase/21/docs/api/java.management/java/lang/management/ThreadMXBean.html)).
- **Giới hạn số lời gọi đồng thời** tới một tài nguyên bằng `Semaphore`:

```java
private final Semaphore permits = new Semaphore(20);
Response call(Request r) throws InterruptedException {
    if (!permits.tryAcquire(500, TimeUnit.MILLISECONDS)) throw new Busy();   // từ chối nhanh thay vì xếp hàng vô hạn
    try { return client.send(r); } finally { permits.release(); }
}
```

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy, và trade-off

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| `LongAdder` tách khỏi `AtomicLong` | Javadoc: thông lượng cao hơn dưới tranh chấp, tốn thêm bộ nhớ | Đổi tính nhất quán tức thời của `sum()` lấy tốc độ ghi |
| Common pool dùng chung | Javadoc `ForkJoinPool`: pool tĩnh cho mọi tác vụ không chỉ định pool | Tiện, nhưng biến một thao tác chặn thành vấn đề toàn ứng dụng |
| `ThreadLocal` lưu trong `Thread` | Javadoc | Đọc nhanh, không khóa; cái giá là vòng đời gắn với thread, rò trong pool |

<span id="real-world-usage-production"></span>

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Hướng xử lý |
|---|---|---|
| CPU cao, bộ đếm metric là điểm nóng trong profile | `AtomicLong` bị tranh chấp | `LongAdder` (lab J9: nhanh khoảng 3 lần) |
| Request thấy dữ liệu của tenant khác | `ThreadLocal` không được `remove()` trong pool | Dọn trong `finally` |
| Heap tăng theo số thread của pool | Giá trị lớn trong `ThreadLocal` | Như trên |
| `parallelStream` nhanh hơn ít trên production | Container ít CPU: chỉ thread gọi + (số CPU − 1) worker (lab J14: 2 luồng trên 2 CPU) | Kiểm số CPU; đo trước khi dùng |
| Mọi việc bất đồng bộ cùng chậm | I/O chặn trên common pool | Executor riêng cho I/O |

!!! note "Java 11 khác gì"
    Các lớp trong bài đều có từ Java 8 hoặc 9 nên giống nhau trên 11 và 21. Khác biệt đáng nhớ: trên Java 21, việc chờ I/O hàng loạt nên giao cho virtual thread thay vì pool lớn; và `ThreadLocal` trên virtual thread có ngữ nghĩa giống nhưng chi phí khác (mỗi tác vụ một bản).

## 12. Tự giải thích theo Feynman

1. Vì sao 8 thread cùng `incrementAndGet()` trên một `AtomicLong` chậm hơn `LongAdder`, dù cả hai đều lock-free?
2. Có thể dùng `LongAdder` để cấp mã đơn hàng tăng dần duy nhất không?
3. Một `parallelStream()` gọi REST API cho mỗi phần tử. Điều gì xảy ra trên container 2 CPU?
4. Sau khi deploy, thỉnh thoảng người dùng thấy dữ liệu của công ty khác. Ứng dụng lưu tenant trong `ThreadLocal`. Lỗi có thể nằm ở đâu?
5. Cấu hình được nạp lại mỗi phút từ file. Thiết kế thế nào để người đọc không bao giờ thấy cấu hình "nửa cũ nửa mới" mà không cần khóa khi đọc?

**Sai câu nào thì đọc lại:** câu 1 → §2, §3 · câu 2 → §3 · câu 3 → §4.1 · câu 4 → §5 · câu 5 → §6.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Cả 8 thread cộng nguyên tử vào **cùng một ô nhớ**: mỗi lệnh phải giành dòng cache chứa ô đó về nhân của mình, nên dòng cache bị chuyền qua lại giữa các nhân (trên x86, `incrementAndGet` là một lệnh `lock xadd`, không có vòng thử lại). `LongAdder` cho mỗi thread cộng vào một ô khác nhau, gần như không xung đột (lab J9: 184–221 ms so với 519–697 ms).

??? note "Đáp án 2"

    **Không.** `LongAdder` không có thao tác "cộng rồi trả về giá trị mới" nguyên tử, và `sum()` không phải ảnh chụp nguyên tử. Cấp số tăng dần duy nhất dùng `AtomicLong.incrementAndGet()` hoặc sequence của database.

??? note "Đáp án 3"

    Common pool có 1 worker (2 CPU trừ 1) và thread gọi cũng tham gia, nên chỉ 2 lời gọi REST chạy song song (lab J14: 20 tác vụ 200 ms mất khoảng 2 giây). Lời gọi chặn chiếm chỗ của việc tính toán: `parallelStream` dành cho việc CPU, không cho I/O. Dùng executor riêng có kích thước theo giới hạn của API, hoặc virtual thread.

??? note "Đáp án 4"

    Thread trong pool được dùng lại cho request sau. Nếu một nhánh code (thường là nhánh lỗi) không gọi `TENANT.remove()`, request sau trên cùng thread đọc được tenant cũ. Dọn trong `finally`, và kiểm thử nhánh lỗi. Nếu có `InheritableThreadLocal` với pool thì giá trị kế thừa từ request tạo ra thread, càng sai.

??? note "Đáp án 5"

    Làm cấu hình bất biến (record, mọi field `final`). Khi nạp lại, dựng **object mới hoàn chỉnh** rồi thay tham chiếu bằng một lần ghi vào `AtomicReference`/field `volatile`. Người đọc lấy tham chiếu một lần và dùng object đó, nên luôn thấy một bản trọn vẹn.

## 13. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J8,J9
```

## 14. Học tiếp

- [Virtual threads](../modern/virtual_threads.md)
- [Performance tuning](performance_tuning.md): tìm điểm nóng tranh chấp bằng JFR.

<span id="ghi-chu-chu-e-lien-quan"></span>
