---
title: "Virtual Threads – Project Loom (Java 21)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JDK 21 (Eclipse Temurin 21.0.13.1+2, Linux x64, container 2 CPU / 2 GB); JEP 444; hành vi pinning theo JDK 21, đã đổi ở JDK 24 (JEP 491); Spring Boot 3.2+"
source_count: 6
---

# Virtual Threads – Project Loom (Java 21)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Concurrency](../core/concurrency.md), [Runtime Data Areas §2](../jvm/runtime_data_areas.md#2-stack-moi-loi-goi-method-la-mot-frame) · Học tiếp: [Concurrency nâng cao](../core/concurrency_advanced.md), [JDBC](../data/jdbc.md).

**Bài này dành cho ai:** người đang chạy dịch vụ "một request một thread" (Spring MVC, JDBC) và cân nhắc bật virtual thread, hoặc đã bật và thấy throughput không tăng như kỳ vọng.

**Học xong bạn làm được:**

1. Giải thích virtual thread khác platform thread ở đâu, và vì sao nó chỉ giúp code **chờ** (I/O), không giúp code **tính**.
2. Nhận ra pinning trên JDK 21 và sửa nó.
3. Quyết định bật virtual thread cho một dịch vụ cụ thể, biết phải đổi gì đi kèm (pool kết nối, `ThreadLocal`, giới hạn đồng thời).

Đặc tả: [JEP 444](https://openjdk.org/jeps/444) (chính thức từ JDK 21). Số đo lấy từ lab **J5** (`docs/java/labs/java/VthreadLab.java`, Temurin 21.0.13.1+2).

<span id="what-virtual-threads-la-gi"></span>
<span id="why-tai-sao-virtual-threads-thay-oi-java"></span>
<span id="van-e-voi-thread-per-request"></span>

## 1. Vấn đề: thread đắt, mà phần lớn thời gian chỉ ngồi chờ

Một request điển hình: nhận HTTP, gọi database 20 ms, gọi một API khác 50 ms, trả kết quả. CPU thật sự làm việc có lẽ 1–2 ms; phần còn lại thread **đứng chờ** I/O.

Với platform thread (thread của hệ điều hành), mỗi thread giữ một stack 1 MB không gian địa chỉ ([Runtime Data Areas §2.1](../jvm/runtime_data_areas.md#21-kich-thuoc-stack-va-stackoverflowerror)) và tốn chi phí lập lịch của kernel. Pool thường giới hạn ở vài trăm thread. Khi cả pool đang chờ I/O, request mới phải xếp hàng dù CPU rảnh.

**Lab J5:** 10.000 tác vụ, mỗi tác vụ `Thread.sleep(100)` (giả lập chờ I/O):

| Cách chạy | Thời gian |
|---|---|
| Pool 200 platform thread | **5.034 ms** (10.000 / 200 = 50 lượt × 100 ms) |
| `Executors.newVirtualThreadPerTaskExecutor()` | **141 ms** |

Với pool 200 thread, thời gian đúng bằng phép tính "số lượt × 100 ms". Với virtual thread, cả 10.000 tác vụ chờ cùng lúc.

<span id="giai-phap-cu-reactive-programming"></span>
<span id="giai-phap-moi-virtual-threads"></span>

Trước Java 21, cách thoát khỏi giới hạn này là lập trình bất đồng bộ (reactive: WebFlux, `CompletableFuture` chuỗi dài): không giữ thread trong lúc chờ. Hiệu quả, nhưng code khó đọc, stack trace khó theo, và mọi thư viện phải bất đồng bộ. Virtual thread cho cùng lợi ích mà vẫn viết code tuần tự, chặn bình thường.

<span id="how-kien-truc-virtual-thread"></span>
<span id="co-che-mountunmount-continuation"></span>
<span id="components-virtual-thread-vs-platform-thread"></span>
<span id="platform-thread-vs-virtual-thread"></span>

## 2. Cơ chế: mount, unmount, carrier

Virtual thread là một object `Thread` do JVM quản lý, không gắn cố định với thread của hệ điều hành. JVM chạy nó trên một số ít **carrier thread** (platform thread trong một `ForkJoinPool` riêng):

```text
virtual thread V1 chạy code → gọi socket.read() (chặn)
  → JVM chép stack của V1 ra heap, giải phóng carrier          (unmount)
  → carrier chạy virtual thread khác
  → dữ liệu về, V1 được đưa lại vào hàng đợi
  → một carrier bất kỳ chép stack của V1 về và chạy tiếp      (mount)
```

Default của bộ lập lịch (mã nguồn [VirtualThread.java](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/lang/VirtualThread.java)): số carrier = số CPU khả dụng (`jdk.virtualThreadScheduler.parallelism`), tối đa 256 (`maxPoolSize`).

| | Platform thread | Virtual thread |
|---|---|---|
| Ánh xạ | 1 thread Java = 1 thread hệ điều hành | Nhiều virtual thread trên vài carrier |
| Stack | Cố định, mặc định 1 MB | Trên heap, lớn nhỏ theo độ sâu lời gọi |
| Tạo một thread | Đắt, nên dùng pool | Rẻ, tạo mới cho mỗi tác vụ, **không pool** |
| Số lượng hợp lý | Vài trăm tới vài nghìn | Hàng trăm nghìn tới hàng triệu |
| Hợp với | Code tính toán, code giữ khóa lâu | Code chờ I/O |

**Dễ nhầm:** virtual thread **không chạy nhanh hơn**. Một tác vụ tính toán thuần (băm, nén, xử lý ảnh) vẫn cần CPU; 10.000 virtual thread tính toán trên 2 CPU vẫn chỉ chạy 2 việc cùng lúc. Lợi ích chỉ đến khi tác vụ chờ.

<span id="how-tao-virtual-thread"></span>
<span id="cach-1-threadofvirtual"></span>
<span id="cach-2-executorsnewvirtualthreadpertaskexecutor-recommended"></span>
<span id="cach-3-trong-spring-boot-automatic-tu-spring-61-boot-32"></span>

## 3. Tạo virtual thread

```java
Thread.ofVirtual().name("worker-", 0).start(() -> handle(req));     // một thread

try (ExecutorService ex = Executors.newVirtualThreadPerTaskExecutor()) {   // mỗi tác vụ một thread mới
    futures = requests.stream().map(r -> ex.submit(() -> call(r))).toList();
}                                                                   // close() chờ mọi tác vụ xong
```

Spring Boot 3.2 trở lên: đặt `spring.threads.virtual.enabled=true` để Tomcat, `@Async` và scheduler dùng virtual thread trên Java 21 ([Spring Boot 3.2 reference](https://docs.spring.io/spring-boot/docs/3.2.x/reference/html/features.html)).

<span id="how-blocking-la-ok-voi-virtual-threads"></span>

## 4. Chặn là bình thường, trừ khi bị ghim

Với virtual thread, gọi API chặn (`Thread.sleep`, `socket.read`, `BlockingQueue.take`, JDBC) là đúng cách dùng: JVM unmount virtual thread trong lúc chờ.

<span id="how-pinning-van-e-can-biet"></span>

### 4.1 Pinning trên JDK 21

JEP 444 nêu hai trường hợp virtual thread **không unmount được** khi chặn, gọi là bị *ghim* (pinned) vào carrier:

1. Đang chạy trong khối hoặc method `synchronized`.
2. Đang chạy method native hoặc hàm ngoại.

Khi bị ghim mà chặn, carrier (và thread hệ điều hành bên dưới) đứng chờ theo. Bộ lập lịch **không** tạo thêm carrier để bù cho pinning.

**Lab J5,** 2 carrier (`-Djdk.virtualThreadScheduler.parallelism=2`), 200 virtual thread, mỗi thread chặn 100 ms bên trong một khóa riêng của nó (không có tranh chấp, chỉ có pinning):

| Chặn bên trong | Thời gian | Giải thích |
|---|---|---|
| `synchronized` | **10.009 ms** | 2 carrier bị ghim, chạy lần lượt: 200 / 2 × 100 ms = 10 s |
| `ReentrantLock` | **100 ms** | Unmount được, cả 200 chờ cùng lúc |

Chạy với `-Djdk.tracePinnedThreads=short`, JVM in ra stack của chỗ bị ghim (lab thấy dòng `<== monitors` trỏ đúng method có `synchronized`). JFR có sự kiện `jdk.VirtualThreadPinned` cho production.

**Cách sửa trên JDK 21:** đổi khối `synchronized` **bao quanh I/O** sang `ReentrantLock`. `synchronized` quanh một phép tính ngắn không chặn thì vô hại. Thư viện viết trước Java 21 có thể dùng `synchronized` quanh I/O bên trong; tìm bằng `-Djdk.tracePinnedThreads` hoặc JFR rồi kiểm tra bản mới của thư viện đó.

!!! note "Sau JDK 21"
    JDK 24 bỏ phần lớn trường hợp pinning do `synchronized` ([JEP 491](https://openjdk.org/jeps/491)). Trên JDK 21 (LTS mà bài này dùng), pinning vẫn như lab J5 đo được.

<span id="how-threadlocal-voi-virtual-threads"></span>

## 5. `ThreadLocal` và virtual thread

`ThreadLocal` vẫn chạy đúng: mỗi virtual thread có bản riêng. Nhưng thói quen cũ "dùng `ThreadLocal` để cache object đắt (formatter, buffer) theo thread" mất tác dụng: virtual thread không được pool, nên mỗi tác vụ tạo một bản mới rồi bỏ. Một triệu virtual thread là một triệu bản. Cache dùng chung an toàn với thread, hoặc tạo object trong phạm vi tác vụ. Thay thế dài hạn là *scoped values* (preview trên JDK 21, [JEP 446](https://openjdk.org/jeps/446)).

<span id="how-structured-concurrency-java-21-preview"></span>
<span id="shutdownonsuccess-lay-ket-qua-au-tien"></span>

## 6. Structured concurrency (preview trên JDK 21)

`StructuredTaskScope` ([JEP 453](https://openjdk.org/jeps/453), preview trên JDK 21, cần `--enable-preview`) gom các tác vụ con của một request thành một khối: tác vụ con lỗi thì hủy các tác vụ còn lại, hủy request thì hủy cả nhóm. `ShutdownOnFailure` (một con lỗi là dừng tất cả) và `ShutdownOnSuccess` (lấy kết quả đầu tiên) là hai chính sách có sẵn. API còn đổi qua các bản sau; production trên 21 nên dùng `ExecutorService` thường.

<span id="when-khi-nao-virtual-thread-phu-hop"></span>
<span id="compare-virtual-threads-vs-reactive"></span>
<span id="trade-offs"></span>

## 7. Khi nào nên dùng

| Tình huống | Virtual thread | Lý do |
|---|---|---|
| Dịch vụ web gọi DB, API khác, mỗi request một luồng xử lý | **Nên** | Phần lớn thời gian là chờ |
| Tính toán nặng CPU | Không lợi | Vẫn giới hạn bởi số CPU |
| Code giữ `synchronized` quanh I/O (JDK 21) | Sửa trước | Pinning (lab J5) |
| Đã có reactive chạy tốt | Không cần đổi | Lợi ích tương tự, chi phí chuyển đổi lớn |

| | Virtual thread | Reactive |
|---|---|---|
| Cách viết | Tuần tự, chặn bình thường | Chuỗi toán tử, callback |
| Stack trace, debug | Như code thường | Khó theo |
| Backpressure | Tự làm (semaphore, pool giới hạn) | Có sẵn trong mô hình |
| Thư viện | Dùng được thư viện chặn | Cần thư viện bất đồng bộ |

<span id="real-world-usage-production"></span>
<span id="1-spring-boot-32-voi-virtual-threads"></span>
<span id="2-concurrent-api-calls"></span>
<span id="3-high-throughput-job-processor"></span>
<span id="4-migration-tu-platform-thread-pool"></span>

## 8. Bật virtual thread cho một dịch vụ thật: những gì phải đổi

Virtual thread gỡ bỏ giới hạn số thread. Giới hạn đó trước đây vô tình bảo vệ các tài nguyên phía sau. Bỏ nó đi thì phải đặt lại giới hạn ở đúng chỗ:

1. **Pool kết nối database.** Pool 200 platform thread trước đây chỉ gửi tối đa 200 truy vấn cùng lúc. Với virtual thread, 10.000 request đồng thời sẽ xếp hàng chờ ở pool kết nối (HikariCP). Đặt `connectionTimeout` hợp lý và theo dõi thời gian chờ kết nối; đừng tăng pool kết nối theo số virtual thread ([JDBC](../data/jdbc.md)).
2. **Giới hạn đồng thời cho API bên ngoài:** dùng `Semaphore` để không bắn hàng nghìn request cùng lúc vào một dịch vụ khác.
3. **Tìm pinning:** chạy tải thử với `-Djdk.tracePinnedThreads=short` hoặc bật JFR, sửa các khối `synchronized` quanh I/O.
4. **Rà `ThreadLocal`** dùng làm cache (§5).
5. **Đừng pool virtual thread.** `newFixedThreadPool` với virtual thread factory làm mất ý nghĩa; muốn giới hạn thì dùng semaphore.

!!! note "Java 11 khác gì"
    Java 11 không có virtual thread. Ứng dụng Java 11 muốn nhiều tác vụ chờ đồng thời phải dùng pool platform thread lớn (tốn bộ nhớ, như lab J5: 200 thread mất 5 giây cho việc mà virtual thread làm trong 141 ms) hoặc lập trình bất đồng bộ. Nâng lên 21 là điều kiện để dùng; bản thân code `ExecutorService` hiện có chỉ cần đổi factory.

## 9. Tự giải thích theo Feynman

1. Vì sao lab J5 đo được 5.034 ms với pool 200 thread, và vì sao virtual thread chỉ mất 141 ms?
2. Một dịch vụ resize ảnh bật virtual thread mà throughput không đổi. Vì sao?
3. Trên JDK 21, 200 virtual thread chặn 100 ms trong `synchronized`, có 2 carrier. Bao lâu? Đổi sang `ReentrantLock` thì sao?
4. Bật virtual thread xong, database bắt đầu báo "too many connections" hoặc ứng dụng báo timeout lấy kết nối. Chuyện gì đã xảy ra?
5. Vì sao không nên tạo `Executors.newFixedThreadPool(100, Thread.ofVirtual().factory())`?

**Sai câu nào thì đọc lại:** câu 1 → §1, §2 · câu 2 → §2 · câu 3 → §4.1 · câu 4 → §8 · câu 5 → §2, §8.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    Pool 200 thread chạy được 200 tác vụ một lúc; 10.000 tác vụ cần 50 lượt, mỗi lượt 100 ms: khoảng 5.000 ms. Virtual thread unmount khi `sleep`, nên cả 10.000 tác vụ chờ cùng lúc trên vài carrier; tổng thời gian gần bằng một lần chờ 100 ms cộng chi phí tạo và lập lịch.

??? note "Đáp án 2"

    Resize ảnh là việc **tính toán**, không chờ. Số việc chạy cùng lúc vẫn bằng số CPU, dù có bao nhiêu virtual thread. Virtual thread chỉ giúp khi tác vụ dành phần lớn thời gian chờ I/O.

??? note "Đáp án 3"

    Khoảng **10 giây**: virtual thread bị ghim trong `synchronized`, 2 carrier chỉ chạy lần lượt 2 thread một lúc, 200 / 2 × 100 ms (lab J5: 10.009 ms). Với `ReentrantLock`, virtual thread unmount được khi chặn, cả 200 chờ cùng lúc: khoảng **100 ms**.

??? note "Đáp án 4"

    Trước đây pool platform thread giới hạn số request đồng thời, nên số truy vấn đồng thời cũng bị giới hạn. Virtual thread bỏ giới hạn đó: hàng nghìn request cùng xin kết nối. Pool kết nối trở thành điểm nghẽn (timeout) hoặc, nếu ai đó tăng pool lên quá lớn, database quá tải. Giữ pool kết nối theo khả năng của database, đặt timeout và giới hạn đồng thời ở tầng ứng dụng.

??? note "Đáp án 5"

    Virtual thread rẻ, được thiết kế để tạo mới cho mỗi tác vụ. Pool 100 virtual thread lại giới hạn đồng thời ở 100, mất lợi ích chính. Muốn giới hạn tài nguyên phía sau, dùng `Semaphore` quanh đúng lời gọi tài nguyên đó.

## 10. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J5
java -Djdk.tracePinnedThreads=short -jar app.jar     # in stack của chỗ bị ghim
```

## 11. Học tiếp

- [Concurrency](../core/concurrency.md): executor, pool và hàng đợi của platform thread.
- [Concurrency nâng cao](../core/concurrency_advanced.md): `ReentrantLock`, `Semaphore`, `ThreadLocal`.
- [JDBC](../data/jdbc.md): pool kết nối khi số thread không còn là giới hạn.

<span id="ghi-chu-chu-e-tiep-theo"></span>
