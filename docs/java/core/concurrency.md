---
title: "Concurrency & Multithreading (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JDK 21 (Eclipse Temurin 21.0.13.1+2, container 2–4 CPU); java.util.concurrent theo javadoc SE 21 và mã nguồn tag jdk-21.0.13+9; khung \"Java 11 khác gì\""
source_count: 5
---

# Concurrency & Multithreading (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Java Memory Model](../jvm/java_memory_model.md) · Học tiếp: [Concurrency nâng cao](concurrency_advanced.md), [Virtual threads](../modern/virtual_threads.md).

**Bài này dành cho ai:** người cần chạy việc song song trong Java (gọi nhiều API cùng lúc, xử lý hàng đợi, job nền) và muốn tránh ba lỗi kinh điển: dữ liệu sai, thread treo, và pool không chạy như mình nghĩ.

**Học xong bạn làm được:**

1. Chọn đúng công cụ: `ExecutorService`, `CompletableFuture`, khóa, atomic hay concurrent collection.
2. Cấu hình `ThreadPoolExecutor` mà không mắc bẫy "max không bao giờ đạt", và chọn chính sách khi pool đầy.
3. Nhận diện race condition, deadlock và lấy được bằng chứng khi chúng xảy ra.

Số đo lấy từ lab **J2** (mất cập nhật), **J8** (thread pool) và **J9** (tranh chấp, deadlock), Temurin 21.0.13.1+2, container 4 CPU cho J8/J9.

<span id="what-concurrency-multithreading-la-gi"></span>

## 1. Hai lý do để dùng nhiều thread

| Lý do | Ví dụ | Giới hạn |
|---|---|---|
| **Chờ song song** | Gọi 3 API, mỗi API 100 ms: tuần tự 300 ms, song song khoảng 100 ms | Số kết nối, giới hạn của bên được gọi |
| **Tính song song** | Chia 1 triệu bản ghi cho 4 CPU | Số CPU; thêm thread quá số CPU không nhanh hơn |

Phân biệt hai trường hợp này quyết định gần như mọi cấu hình về sau: pool cho việc chờ có thể lớn (hoặc dùng [virtual thread](../modern/virtual_threads.md)); pool cho việc tính nên xấp xỉ số CPU.

Cái giá của nhiều thread: dữ liệu dùng chung phải được bảo vệ ([Java Memory Model](../jvm/java_memory_model.md)), và lỗi phụ thuộc thời điểm rất khó tái hiện.

<span id="how-tao-thread"></span>
<span id="cach-1-extends-thread-han-che-dung"></span>
<span id="cach-2-implement-runnable-preferred-on-gian"></span>
<span id="cach-3-callable-tac-vu-tra-ket-qua-future-ket-qua-se-co"></span>
<span id="cach-4-executorservice-production-standard"></span>

## 2. Từ `Thread` tới `ExecutorService`

| Cách | Dùng khi |
|---|---|
| `new Thread(runnable).start()` | Thử nghiệm, một thread sống suốt đời ứng dụng |
| `Runnable` / `Callable<T>` | Mô tả **việc cần làm**; `Callable` trả kết quả hoặc ném exception |
| `ExecutorService` | Mọi thứ còn lại: tái sử dụng thread, giới hạn số lượng, tắt có kiểm soát |

```java
ExecutorService ex = Executors.newFixedThreadPool(8);
Future<Price> f = ex.submit(() -> priceService.get(id));   // Callable
Price p = f.get(2, TimeUnit.SECONDS);                        // luôn đặt timeout
...
ex.shutdown();                                               // khi ứng dụng tắt
```

Từ JDK 19, `ExecutorService` là `AutoCloseable`: `try (var ex = ...) { ... }` chờ mọi tác vụ xong khi thoát khối.

<span id="how-thread-lifecycle"></span>

### 2.1 Vòng đời của thread

`NEW` → `RUNNABLE` (đang chạy hoặc sẵn sàng) → `BLOCKED` (chờ vào `synchronized`) / `WAITING`, `TIMED_WAITING` (chờ `join`, `sleep`, `park`, `wait`) → `TERMINATED`. Thread dump (`jcmd <pid> Thread.print`) in trạng thái này cho mọi thread: nhiều thread `BLOCKED` trên cùng một monitor là dấu hiệu tranh chấp khóa.

<span id="interruption-ngat-co-hop-tac-yeu-cau-dung"></span>

**Interrupt là yêu cầu, không phải lệnh giết.** `t.interrupt()` đặt cờ; các method chặn (`sleep`, `wait`, `take`) ném `InterruptedException`. Code bắt exception này phải hoặc thoát, hoặc gọi lại `Thread.currentThread().interrupt()` để không nuốt mất yêu cầu dừng.

<span id="1-threadpoolexecutor-tuy-chinh"></span>

## 3. `ThreadPoolExecutor`: pool không chạy như tên gọi

`ThreadPoolExecutor(core, max, keepAlive, unit, queue)` nhận tác vụ theo đúng ba bước (mã nguồn [`ThreadPoolExecutor.execute`](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/concurrent/ThreadPoolExecutor.java), [javadoc](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html)):

1. Ít hơn `core` thread đang chạy: tạo thread mới.
2. Nếu không: **đưa vào hàng đợi**.
3. Chỉ khi hàng đợi **từ chối** (đầy): tạo thêm thread tới `max`; quá `max` thì từ chối tác vụ.

**Lab J8,** core 2, max 10, 50 tác vụ mỗi tác vụ 200 ms:

| Hàng đợi | Số thread lớn nhất | Bị từ chối | Thời gian |
|---|---|---|---|
| `LinkedBlockingQueue` không giới hạn | **2** | 0 | **5.005 ms** |
| `ArrayBlockingQueue(10)` | 10 | 30 | 402 ms |
| `SynchronousQueue` (không chứa gì) | 10 | 40 | 201 ms |

Với hàng đợi không giới hạn, bước 3 không bao giờ xảy ra: pool **không bao giờ vượt core**, `max = 10` vô nghĩa, và 50 tác vụ chạy 2 cái một lúc (25 lượt × 200 ms). Đây cũng là cấu hình của `Executors.newFixedThreadPool(n)`: hàng đợi không giới hạn, nên khi tác vụ đến nhanh hơn xử lý, hàng đợi lớn mãi cho tới hết heap.

**Cấu hình nên dùng cho production:** hàng đợi **có giới hạn**, đặt tên thread, và chọn rõ chính sách khi đầy:

```java
var ex = new ThreadPoolExecutor(8, 8, 0, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(500),
        Thread.ofPlatform().name("report-", 0).factory(),
        new ThreadPoolExecutor.CallerRunsPolicy());     // đầy thì thread gọi tự chạy: tự giảm tốc phía gửi
```

| Chính sách khi đầy | Hành vi | Hợp với |
|---|---|---|
| `AbortPolicy` (mặc định) | Ném `RejectedExecutionException` | Khi phía gọi biết xử lý lỗi (trả 503) |
| `CallerRunsPolicy` | Thread gọi chạy luôn tác vụ | Tự tạo áp lực ngược lên phía gửi |
| `DiscardPolicy` / `DiscardOldestPolicy` | Bỏ tác vụ, im lặng | Hiếm khi đúng: mất việc không ai biết |

**Chọn kích thước:** việc tính toán, khoảng số CPU. Việc chờ: theo tài nguyên phía sau (số kết nối DB, giới hạn của API), không theo công thức. Đo thời gian chờ trong hàng đợi và độ dài hàng đợi; đó là tín hiệu pool thiếu.

<span id="how-completablefuture-java-8"></span>
<span id="2-async-service-voi-completablefuture"></span>

## 4. `CompletableFuture`: ghép các việc bất đồng bộ

```java
CompletableFuture<Price> price = CompletableFuture.supplyAsync(() -> priceApi.get(id), ioPool);
CompletableFuture<Stock> stock = CompletableFuture.supplyAsync(() -> stockApi.get(id), ioPool);
ProductView view = price.thenCombine(stock, ProductView::new)
                        .orTimeout(2, TimeUnit.SECONDS)
                        .join();
```

**Bẫy mặc định:** không truyền executor thì `supplyAsync`/`runAsync` chọn nơi chạy theo số thread của common pool ([`CompletableFuture`](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/concurrent/CompletableFuture.java), dòng 430–445): nếu common pool có hơn 1 thread thì chạy trên common pool; nếu không thì **tạo một thread mới cho mỗi tác vụ**. Common pool có số CPU trừ 1 thread, tối thiểu 1 ([mã nguồn ForkJoinPool](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/concurrent/ForkJoinPool.java)). **Lab J14,** 20 tác vụ `runAsync` mỗi tác vụ 200 ms:

| Container | Common pool | Tác vụ chạy trên | Thời gian |
|---|---|---|---|
| 1 CPU, JDK 21 | 1 thread | **20 thread mới** (`Thread-N`) | 206 ms |
| 2 CPU, JDK 21 | 1 thread | **20 thread mới** | 205 ms |
| 2 CPU, JDK 11 | 1 thread | **20 thread mới** | 210 ms |
| 4 CPU, JDK 21 | 3 thread | 3 worker của common pool | 1.405 ms |

Hai kiểu hỏng khác nhau tùy số CPU. Trên 1–2 CPU, mỗi lời gọi tạo một platform thread mới, không giới hạn: một đợt tải lớn có thể tạo hàng nghìn thread. Trên 3 CPU trở lên, mọi tác vụ chen vào common pool dùng chung với `parallelStream()` của toàn ứng dụng: vài lời gọi HTTP chặn trên đó là đủ làm việc khác xếp hàng. Cả hai trường hợp cùng một cách chữa: luôn truyền executor riêng (có giới hạn, hoặc virtual thread) cho việc chờ I/O.

<span id="how-synchronization"></span>
<span id="intrinsic-lock-khoa-noi-tai-synchronized"></span>
<span id="volatile-visibility-guarantee"></span>
<span id="atomic-classes-javautilconcurrentatomic"></span>

## 5. Bảo vệ dữ liệu dùng chung

Ba công cụ, ba mức (chi tiết ở [Java Memory Model §3–4](../jvm/java_memory_model.md#3-volatile-u-cho-co-khong-u-cho-em)):

| Công cụ | Bảo đảm | Ví dụ |
|---|---|---|
| `volatile` | Nhìn thấy, không nguyên tử | Cờ dừng |
| `AtomicInteger`, `AtomicLong`, `LongAdder` | Một thao tác đọc-sửa-ghi nguyên tử | Bộ đếm |
| `synchronized`, `ReentrantLock` | Cả một khối nguyên tử và nhìn thấy | Cập nhật nhiều biến cùng lúc |

<span id="race-condition"></span>
<span id="components-race-conditions-pitfalls"></span>

**Race condition, có số:** lab J2, 4 thread × 1 triệu lần `counter++` trên `int` thường cho 3.986.922–3.993.112 thay vì 4.000.000; dùng `synchronized` hoặc `AtomicInteger` thì đúng mọi lần. Dạng hay gặp hơn trong code thật là **kiểm tra rồi hành động**: `if (!map.containsKey(k)) map.put(k, create())`. Lab J9: 8 thread cùng làm việc này trên một `ConcurrentHashMap` 2.000 khóa tạo ra **3.168–3.861** object thay vì 2.000; `computeIfAbsent` tạo đúng 2.000 (javadoc: "the entire method invocation is performed atomically", [ConcurrentHashMap](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html)).

**Dễ nhầm:** dùng collection an toàn với thread không làm **chuỗi** lời gọi trên nó an toàn. Mỗi lời gọi riêng thì nguyên tử; hai lời gọi liền nhau thì không.

<span id="how-locks-javautilconcurrentlocks"></span>
<span id="reentrantlock-linh-hoat-hon-synchronized"></span>
<span id="readwritelock-toi-uu-read-heavy"></span>
<span id="stampedlock-java-8-optimistic-reading"></span>
<span id="compare-synchronization-approaches"></span>

### 5.1 `synchronized` hay `ReentrantLock`

| | `synchronized` | `ReentrantLock` |
|---|---|---|
| Cú pháp | Gọn, tự nhả khi thoát khối | Phải `unlock()` trong `finally` |
| Chờ có timeout, ngắt được | Không | `tryLock(timeout)`, `lockInterruptibly()` |
| Nhiều điều kiện chờ | Một (`wait`/`notify`) | Nhiều `Condition` |
| Virtual thread trên JDK 21 | Bị ghim nếu chặn bên trong | Không bị ghim ([Virtual threads §4.1](../modern/virtual_threads.md#41-pinning-tren-jdk-21)) |

Mặc định dùng `synchronized` cho khối ngắn không chặn. Dùng `ReentrantLock` khi cần timeout, khi khối bao quanh I/O trong code chạy trên virtual thread, hoặc khi cần nhiều điều kiện. `ReadWriteLock` và `StampedLock` chỉ đáng khi đo được tranh chấp giữa rất nhiều người đọc ([Concurrency nâng cao](concurrency_advanced.md)).

<span id="how-concurrent-collections"></span>

## 6. Collection cho nhiều thread

| Cần | Dùng | Tránh |
|---|---|---|
| Map dùng chung | `ConcurrentHashMap` | `Collections.synchronizedMap`, `Hashtable` (một khóa cho cả map) |
| List đọc nhiều, ghi hiếm | `CopyOnWriteArrayList` | `CopyOnWriteArrayList` khi ghi thường xuyên (mỗi lần ghi chép cả mảng) |
| Hàng đợi giữa producer và consumer | `ArrayBlockingQueue`, `LinkedBlockingQueue` có giới hạn | Hàng đợi không giới hạn khi tốc độ ghi có thể vượt đọc |

<span id="how-synchronization-utilities"></span>
<span id="countdownlatch-mot-chieu-khong-reset"></span>
<span id="cyclicbarrier-tat-ca-cho-nhau-tai-barrier-point"></span>
<span id="semaphore-gioi-han-concurrent-access"></span>

## 7. Công cụ phối hợp

| Công cụ | Ý nghĩa | Ví dụ |
|---|---|---|
| `CountDownLatch` | Chờ N sự kiện, dùng một lần | Chờ 5 cache nạp xong rồi mới nhận request |
| `CyclicBarrier` | N thread chờ nhau tại một điểm, dùng lại được | Mô phỏng theo từng bước |
| `Semaphore` | Giới hạn số người cùng vào | Tối đa 20 lời gọi đồng thời tới một API ngoài |

<span id="deadlock"></span>
<span id="3-phat-hien-deadlock-tai-runtime"></span>

## 8. Deadlock, livelock, starvation

**Deadlock:** thread 1 giữ A chờ B, thread 2 giữ B chờ A. Không ai tự thoát.

**Lab J9:** dựng đúng tình huống trên với hai khối `synchronized`; sau 500 ms cả hai thread ở trạng thái `BLOCKED`, và `ThreadMXBean.findDeadlockedThreads()` trả về **2** thread. Trong production, cùng thông tin này có trong thread dump: `jcmd <pid> Thread.print` in mục *"Found one Java-level deadlock"* kèm hai stack.

Phòng ngừa, theo thứ tự hiệu quả:

1. **Luôn lấy khóa theo một thứ tự cố định** (ví dụ theo ID tài khoản tăng dần khi chuyển tiền).
2. Không gọi code lạ (callback, listener, I/O) khi đang giữ khóa.
3. Dùng `tryLock(timeout)` để có đường lui.

<span id="livelock"></span>
<span id="starvation"></span>

**Livelock:** các thread không chặn nhưng liên tục nhường nhau, không ai tiến (hai người cùng tránh sang một bên). Sửa bằng thời gian chờ ngẫu nhiên trước khi thử lại. **Starvation:** một thread không bao giờ được chạy hay lấy được khóa vì người khác luôn được ưu tiên; khóa công bằng (`new ReentrantLock(true)`) giảm hiện tượng này với cái giá throughput thấp hơn.

<span id="when-chon-cong-cu-nao"></span>
<span id="trade-offs"></span>

## 9. Chọn công cụ nào

| Bài toán | Công cụ |
|---|---|
| Gọi vài API song song rồi gộp kết quả | `CompletableFuture` với executor riêng, hoặc virtual thread |
| Hàng nghìn tác vụ chờ I/O | Virtual thread (JDK 21) |
| Việc tính toán chia nhỏ | Pool cỡ số CPU, hoặc `ForkJoinPool` |
| Bộ đếm, thống kê | `LongAdder` / `AtomicLong` |
| Cập nhật nhiều trường cùng lúc | Khóa |
| Cache dùng chung | `ConcurrentHashMap.computeIfAbsent`, hoặc thư viện cache có giới hạn |

<span id="real-world-usage-production"></span>

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Bằng chứng |
|---|---|---|
| Ứng dụng treo, CPU thấp | Deadlock, hoặc mọi thread chờ một tài nguyên | Thread dump: "Found one Java-level deadlock", hoặc nhiều thread cùng chờ một chỗ |
| Request chậm dần, heap tăng | Hàng đợi không giới hạn của executor đầy dần (lab J8) | Kích thước hàng đợi, `getQueue().size()` |
| Pool "max 50" nhưng chỉ có 10 thread | Hàng đợi không giới hạn (lab J8) | `getLargestPoolSize()` |
| Mọi `parallelStream` và `supplyAsync` cùng chậm (từ 3 CPU) | Common pool bị chặn bởi I/O | Thread dump: các `ForkJoinPool.commonPool-worker` đang chờ mạng |
| Số thread tăng vọt dưới tải trên pod 1–2 CPU | `supplyAsync`/`runAsync` không truyền executor tạo một thread mỗi tác vụ (lab J14) | Thread dump: nhiều thread tên `Thread-N` |
| Bộ đếm, tổng hụt dưới tải | Race condition (lab J2) | Test tải so với kỳ vọng |

!!! note "Java 11 khác gì"
    API `java.util.concurrent` gần như giống nhau. Java 21 thêm: virtual thread, `ExecutorService` là `AutoCloseable` (từ JDK 19), `Thread.ofPlatform()`/`Thread.ofVirtual()` để tạo thread có tên gọn hơn, và structured concurrency ở dạng preview. Lab J14 chạy cả JDK 11 trên 2 CPU: `CompletableFuture` cũng tạo một thread mỗi tác vụ như JDK 21. (Lab J8 về `ThreadPoolExecutor` chỉ chạy trên JDK 21.)

## 11. Tự giải thích theo Feynman

1. `new ThreadPoolExecutor(5, 50, 60, SECONDS, new LinkedBlockingQueue<>())` nhận 1.000 tác vụ chậm. Pool có tối đa bao nhiêu thread? Vì sao?
2. Vì sao `Executors.newFixedThreadPool(10)` có thể gây `OutOfMemoryError`?
3. Dịch vụ dùng `CompletableFuture.supplyAsync(() -> httpCall())` không truyền executor, chạy trong container 2 CPU. Có vấn đề gì?
4. `ConcurrentHashMap` là thread-safe, vậy vì sao `if (m.get(k) == null) m.put(k, v)` vẫn sai?
5. Hai giao dịch chuyển tiền A→B và B→A chạy đồng thời và thỉnh thoảng treo. Sửa thế nào?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §3 · câu 3 → §4 · câu 4 → §5 · câu 5 → §8.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    **5.** Hàng đợi không giới hạn luôn nhận tác vụ, nên bước "hàng đợi từ chối thì tạo thêm thread" không bao giờ xảy ra (lab J8: core 2, max 10, hàng đợi không giới hạn, số thread lớn nhất là 2). Muốn tới 50 thì dùng hàng đợi có giới hạn, hoặc đặt core bằng max.

??? note "Đáp án 2"

    Nó dùng `LinkedBlockingQueue` không giới hạn. Khi tác vụ đến nhanh hơn 10 thread xử lý, hàng đợi lớn mãi, mỗi tác vụ chờ giữ object của nó trên heap. Dùng hàng đợi có giới hạn và chính sách từ chối rõ ràng.

??? note "Đáp án 3"

    Với 2 CPU, common pool chỉ có 1 thread, nên `CompletableFuture` **không** dùng nó mà tạo **một thread mới cho mỗi tác vụ** (lab J14: 20 tác vụ, 20 thread `Thread-N`, trên cả JDK 11 và 21). Dưới tải, số thread tăng không giới hạn theo số request đang chờ HTTP. Trên máy từ 3 CPU, vấn đề lại khác: tác vụ chen vào common pool dùng chung với `parallelStream`. Truyền executor riêng có giới hạn cho I/O, hoặc dùng virtual thread.

??? note "Đáp án 4"

    Mỗi lời gọi `get`, `put` nguyên tử, nhưng **khoảng giữa** hai lời gọi thì không: nhiều thread cùng thấy `null` rồi cùng `put` (lab J9: 3.168–3.861 lần tạo cho 2.000 khóa). Dùng `computeIfAbsent` hoặc `putIfAbsent`.

??? note "Đáp án 5"

    Deadlock do lấy khóa theo thứ tự ngược nhau. Luôn khóa tài khoản theo một thứ tự cố định (ID nhỏ trước), bất kể chiều chuyển. Lấy bằng chứng lần sau bằng thread dump (`jcmd <pid> Thread.print`), mục "Found one Java-level deadlock".

## 12. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J2,J8,J9
jcmd <pid> Thread.print        # thread dump, kèm phát hiện deadlock
```

## 13. Học tiếp

- [Concurrency nâng cao](concurrency_advanced.md): CAS, `LongAdder`, ForkJoin, `ThreadLocal`.
- [Virtual threads](../modern/virtual_threads.md): khi số thread không còn là giới hạn.
- [Java Memory Model](../jvm/java_memory_model.md): vì sao các công cụ trên cần thiết.

<span id="ghi-chu-chu-e-tiep-theo"></span>
